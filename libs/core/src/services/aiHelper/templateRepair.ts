import { findComparison, splitTopLevelCommandSections, TEMPLATE_FUNCTION_NAMES } from '../chatCommandExecutor';

/*
 * Models get the idea of a template right and its punctuation wrong. What can only mean one thing is
 * written the way the engine reads it; for the rest, the model is told where the mistake is.
 */

const NAMES = TEMPLATE_FUNCTION_NAMES.join('|');
const BARE_FUNCTION = new RegExp(`(?<![\\w{.])(?<!\\{\\s+)(?:${NAMES})=\\(`, 'gi');
const VARIABLE_ROOTS = 'LIST|USER|DATA|ITEM|ENDPOINT_RESPONSE|ENDPOINT_ERROR';
const BARE_VARIABLE = new RegExp(`(?<![\\w{.!])(?<!\\{\\s+)(?:${VARIABLE_ROOTS})(?:\\.[\\w-]+)+(\\()?`, 'g');
const IF_START = /\{\s*if\s*=\s*\(/gi;
/** What answers true or false, so comparing it with true is the only thing meant. */
const YES_OR_NO = /^\{\s*(?:(?:add|update|remove)listitem\s*=\s*\(|(?:USER\.is\w+|STREAM_IS_ONLINE|LIST\.\w+\.ison)\s*\})/i;

/** The bracket that closes the one at `start`, texts in double quotes aside; -1 when none does. */
const closingOf = (text: string, start: number): number => {
  const [opening, closing] = text[start] === '(' ? ['(', ')'] : ['{', '}'];
  let depth = 0;
  let quoted = false;
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1;
    else if (text[index] === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (text[index] === opening) depth += 1;
    else if (text[index] === closing) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
};

/** {silent=(save_list(...))} of a command whose changes already say it: only a copy of the call. */
export const dropToolCalls = (template: string): string => {
  const start = template.search(/\{\s*silent\s*=\s*\(\s*\{?\s*save_[a-z]+\b/i);
  const end = start < 0 ? -1 : closingOf(template, start);
  return end < 0 ? template : dropToolCalls(`${template.slice(0, start)}${template.slice(end + 1)}`);
};

/** {"value":{math=(1 + 1)}) : the object of a function ends before its parenthesis does. */
const closeObjects = (template: string): string => {
  const open: string[] = [];
  let quoted = false;
  let text = '';
  for (let index = 0; index < template.length; index += 1) {
    const character = template[index];
    if (character === '"' && open.length) quoted = !quoted;
    else if (!quoted && (character === '{' || (character === '(' && open.length))) {
      open.push(character === '{' && /^\{\s*(?:\{\s*)?"/.test(template.slice(index)) ? 'object' : character);
    } else if (!quoted && open.length && (character === '}' || character === ')')) {
      while (character === ')' && open[open.length - 1] === 'object') {
        open.pop();
        text += '}';
      }
      open.pop();
    }
    text += character;
  }
  return text;
};

/** {LIST.x.find(key).value + 1}: the sum goes outside the braces of the variable. */
const SUM_INSIDE = /\{((?:LIST|USER|DATA|VALUE)[\w.-]*(?:\((?:\{[^{}]*\}|[^{}()])*\)[\w.-]*)?)(\s*[-+*]\s*\d+)\}/g;

const splice = (text: string, start: number, end: number, replacement: string): string => text.slice(0, start) + replacement + text.slice(end);

/** addlistitem=(...) and USER.username, without their braces: from the last one, so the positions of the others hold. */
const addBraces = (template: string): string => {
  let text = template;
  const bare = [
    ...[...text.matchAll(BARE_FUNCTION)].map((match) => ({ match, isFunction: true, opens: true })),
    ...[...text.matchAll(BARE_VARIABLE)].filter(([path, open]) => !open || path.endsWith('.find('))
      .map((match) => ({ match, isFunction: false, opens: !!match[1] })),
  ].sort((left, right) => right.match.index - left.match.index);
  for (const { match: { 0: written, index: start }, isFunction, opens } of bare) {
    let end = start + written.length;
    if (opens) {
      const close = closingOf(text, end - 1);
      if (close < 0) continue;
      end = close + 1;
      if (!isFunction) end += /^(?:\.[\w-]+)*/.exec(text.slice(end))![0].length;
    }
    // LIST.points.value.{...} is another mistake.
    if (text.startsWith('.{', end) || text.startsWith('."', end)) continue;
    text = splice(text, start, end, `{${text.slice(start, end)}}`);
  }
  return text;
};

const repairIf = (template: string): string => {
  let text = template;
  for (const match of [...text.matchAll(IF_START)].reverse()) {
    const open = match.index + match[0].length - 1;
    let brace = closingOf(text, match.index);
    let close = closingOf(text, open);
    if (brace < 0) {
      // Left open at the end: with its three parts there, the last one is the rest of the text.
      const body = close < 0 ? text.slice(open + 1) : `${text.slice(open + 1, close)}${text.slice(close + 1)}`;
      if (splitTopLevelCommandSections(body).length !== 3) continue;
      text = `${text.slice(0, open + 1)}${body})}`;
      brace = text.length - 1;
      close = brace - 1;
    }
    if (close < 0) continue;
    // {if=(condition) / yes / no}: the parenthesis closed too early.
    const after = text.slice(close + 1, brace).trim();
    if (after.startsWith('/')) {
      const inside = `${text.slice(open + 1, close)} ${after.endsWith(')') && closingOf(`(${after}`, 0) === after.length ? after.slice(0, -1) : after}`;
      text = splice(text, open + 1, brace, `${inside})`);
      close = open + 1 + inside.length;
    }
    const [condition, ...values] = splitTopLevelCommandSections(text.slice(open + 1, close));
    const comparison = findComparison(condition)
      ? ''
      : YES_OR_NO.test(condition.trim()) ? ' == true' : /^\{\s*LIST\.\w+\.find\(/.test(condition.trim()) ? ' != void' : undefined;
    if (comparison === undefined || !values.length) continue;
    if (comparison) text = splice(text, open + 1, open + 1 + text.slice(open + 1, close).indexOf(condition.trim()) + condition.trim().length, `${condition.trim()}${comparison}`);
    if (values.length === 1) {
      const end = closingOf(text, open);
      text = splice(text, end, end, ' / ');
    }
  }
  return text;
};

const LIST_CHANGE = /\{\s*(?:(?:add|update|remove)listitem|cleanlist|liston|listoff)\s*=\s*\(/gi;

/** Whether what is at `index` goes to the chat: it is not an argument, nor the condition of an if. */
const isWritten = (text: string, index: number): boolean => {
  let enclosing: { open: number; name: string } | undefined;
  for (const match of text.slice(0, index).matchAll(/\{\s*(\w+)\s*=\s*\(/g)) {
    const open = match.index + match[0].length - 1;
    if (closingOf(text, open) > index) enclosing = { open, name: match[1].toLowerCase() };
  }
  return !enclosing || (enclosing.name === 'if' && splitTopLevelCommandSections(text.slice(enclosing.open + 1, index)).length > 1);
};

/** The functions that change a list write true or false: alone in a text, nobody wants to read it. */
const silenceListChanges = (template: string): string => {
  let text = template;
  for (const { index } of [...text.matchAll(LIST_CHANGE)].reverse()) {
    const end = closingOf(text, index) + 1;
    if (end > 0 && isWritten(text, index)) text = splice(text, index, end, `{silent=(${text.slice(index, end)})}`);
  }
  return text;
};

/** The template with the slips that can only mean one thing written right. */
export const repairTemplate = (template: string): string => silenceListChanges(repairIf(addBraces(closeObjects(
  template
    .replace(/(==|!=)\s*(?:null|undefined|none|nil|""|'')(?=\s*[/)])/gi, '$1 void')
    // Lists cannot be counted, but this only asks whether there is something.
    .replace(/(LIST\.\w+\.\w+)\.(?:length|count|size)(\}?)\s*(>|!=|==)\s*0(?![\d.])/g, (_match, list: string, brace: string, operator: string) => `${list}.0${brace} ${operator === '==' ? '==' : '!='} void`)
    .replace(SUM_INSIDE, '{$1}$2')
    // An item by its key, written as a field.
    .replace(/\{LIST\.(\w+)\.(?!(?:value|key|ison|find|count|length|size|random|first|last)\b)([A-Za-z_]\w*)\.value\}/g, '{LIST.$1.find($2).value}')
    // It is a text, the name itself.
    .replace(/\{BROADCASTER\.(?:displayName|username|name)\}/g, '{BROADCASTER}')
    // An apostrophe opens a quote for the engine: it's, l'amour.
    .replace(/(?<=\p{L})'(?=\p{L})/gu, '’')
    // One item is read by its key: LIST.points.value.{USER.username}
    .replace(/(LIST\.\w+)\.([\w-]+)\.(["']?)(\{[A-Z_]+(?:\.\w+)*\})\3/g, '$1.find($4).$2')
    .replace(/(LIST\.\w+)\.(["']?)(\{[A-Z_]+(?:\.\w+)*\})\2(?:\.(?:0|value)(?![\w.]))?(?=[\s})])/g, '$1.find($3).value')
    .replace(/\.find\(\s*key\s*={1,2}\s*/g, '.find(')
    .replace(/\.find\(\s*(["'])([^"']*)\1\s*\)/g, '.find($2)'),
))));

const near = (text: string, index: number): string => {
  const piece = text.slice(index, index + 30);
  return `"${piece}${index + 30 < text.length ? '...' : ''}"`;
};

/** Where the brackets of a template stop matching; undefined when they do match. */
export const findBracketMistake = (template: string): string | undefined => {
  const open: Array<{ bracket: string; index: number; name: string }> = [];
  let quote = -1;
  for (let index = 0; index < template.length; index += 1) {
    const character = template[index];
    const last = open[open.length - 1];
    if (character === '\\') index += 1;
    else if (character === '"' && last) quote = quote < 0 ? index : -1;
    else if (quote >= 0) continue;
    else if (character === '{' || (character === '(' && last)) {
      open.push({ bracket: character, index, name: character === '(' ? /\{\s*(\w+)\s*=\s*$/.exec(template.slice(0, index))?.[1] ?? '' : '' });
    } else if (character === ')' && last) {
      if (last.bracket === '{') return `a ) closes nothing at ${near(template, index)}.`;
      open.pop();
      const rest = template.slice(index + 1).trimStart();
      if (last.name && !rest.startsWith('}')) {
        return `the parenthesis of {${last.name}=( closes before ${near(rest, 0)}. All its parts go inside it: {${last.name}=(...)}, with } right after ).`;
      }
    } else if (character === '}' && last) {
      if (last.bracket === '(') return `a ) is missing before ${near(template, index)}, to close ${near(template, Math.max(0, last.index - last.name.length - 2))}.`;
      open.pop();
    }
  }
  if (quote >= 0) return `the quote at ${near(template, quote)} is never closed.`;
  const last = open[open.length - 1];
  return last && `${near(template, last.index)} is never closed with ${last.bracket === '{' ? '}' : ')'}.`;
};
