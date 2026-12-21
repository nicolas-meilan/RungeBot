import { FUNCTIONS } from '../../docs/reference';

/*
 * What each part of a template is, for the editor's colors. It follows the engine's rules
 * (chatCommandExecutor): an expression is {...}, its braces and parentheses do not count inside quotes,
 * and a function is name=(...). It only describes the text: the server decides what is valid.
 */

export type TemplateTokenType = 'variable' | 'function' | 'command' | 'string' | 'number' | 'operator' | 'punctuation' | 'property';
export type TemplateErrorType = 'unclosed' | 'unclosedQuote' | 'unknownFunction' | 'afterFunction';

interface Range { from: number; to: number }
export interface TemplateToken extends Range { type: TemplateTokenType }
export interface TemplateError extends Range { type: TemplateErrorType }

export interface TemplateSyntax {
  /** In order, without overlaps. Plain text has no token. */
  tokens: TemplateToken[];
  /** The positions of each opening brace or parenthesis and the one that closes it. */
  pairs: Array<[open: number, close: number]>;
  errors: TemplateError[];
  /** The {...} expressions, nested ones too. */
  expressions: Range[];
}

/** join is the other name of separator, documented with it. */
export const TEMPLATE_FUNCTIONS: string[] = [...FUNCTIONS.map(({ name }) => name), 'join'];

/** What separates the parts of each function; the others separate nothing or use commas. */
const SLASH_FUNCTIONS = new Set(['if', 'truncate', 'delay']);
const COMMAND_FUNCTIONS = new Set(['command', 'withevent']);
/** The functions whose plain text goes to the chat: a comma there is only text. */
const TEXT_FUNCTIONS = new Set([...COMMAND_FUNCTIONS, 'silent', 'username', 'uppercase', 'lowercase', 'math']);
const NUMBER_FUNCTIONS = new Set(['math', 'random', 'truncate']);
const CLOSERS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

const isQuote = (character: string): boolean => character === '"' || character === '\'';

const closingQuote = (source: string, open: number, end: number): number => {
  for (let index = open + 1; index < end; index += 1) {
    if (source[index] === '\\') index += 1;
    else if (source[index] === source[open]) return index;
  }
  return -1;
};

/** Where the delimiter at `open` closes, as the engine finds it: skipping what is in quotes. */
const closingDelimiter = (source: string, open: number, end: number): { index: number; openQuote?: number } => {
  const opening = source[open]!;
  let depth = 0;
  for (let index = open; index < end; index += 1) {
    const character = source[index]!;
    if (isQuote(character)) {
      const close = closingQuote(source, index, end);
      if (close < 0) return { index: -1, openQuote: index };
      index = close;
    } else if (character === opening) {
      depth += 1;
    } else if (character === CLOSERS[opening]) {
      depth -= 1;
      if (depth === 0) return { index };
    }
  }
  return { index: -1 };
};

/** Reads a template: the text of a response or an action, a URL, or a header. */
export const scanTemplate = (source: string, functions: string[] = TEMPLATE_FUNCTIONS): TemplateSyntax => {
  const known = new Set(functions.map((name) => name.toLowerCase()));
  const syntax: TemplateSyntax = { tokens: [], pairs: [], errors: [], expressions: [] };
  const token = (from: number, to: number, type: TemplateTokenType) => { if (to > from) syntax.tokens.push({ from, to, type }); };
  const error = (from: number, to: number, type: TemplateErrorType) => {
    if (!syntax.errors.some((each) => each.from === from && each.to === to)) syntax.errors.push({ from, to, type });
  };

  /** Quoted text, with the expressions in it. */
  const quoted = (from: number, to: number) => {
    let start = from;
    for (let index = from + 1; index < to - 1; index += 1) {
      if (source[index] !== '{' || closingDelimiter(source, index, to - 1).index < 0) continue;
      token(start, index, 'string');
      start = expression(index, to - 1);
      index = start - 1;
    }
    token(start, to, 'string');
  };

  /** What is inside a function's parentheses. */
  const body = (from: number, to: number, name: string) => {
    const open: number[] = [];
    let section = 0;
    let index = from;
    if (COMMAND_FUNCTIONS.has(name)) {
      const alias = /^\s*(![^\s(){}]+)/.exec(source.slice(from, to));
      if (alias) {
        index = from + alias[0].length;
        token(index - alias[1]!.length, index, 'command');
      }
    }
    while (index < to) {
      const character = source[index]!;
      const rest = source.slice(index, to);
      const condition = name === 'if' && section === 0;
      if (isQuote(character)) {
        const close = closingQuote(source, index, to);
        if (close < 0) error(index, index + 1, 'unclosedQuote');
        else quoted(index, close + 1);
        index = close < 0 ? index + 1 : close + 1;
        continue;
      }
      if (character === '{') {
        index = expression(index, to);
        continue;
      }
      if (character === '(' || character === '[') {
        open.push(index);
        if (name === 'math') token(index, index + 1, 'punctuation');
      } else if (character === ')' || character === ']') {
        const opening = open.pop();
        if (opening !== undefined && CLOSERS[source[opening]!] === character) syntax.pairs.push([opening, index]);
        if (name === 'math') token(index, index + 1, 'punctuation');
      } else {
        const operator = condition && open.length === 0 ? /^(?:[=!<>]=|[<>])/.exec(rest) : name === 'math' ? /^[-+*/%]/.exec(rest) : null;
        if (operator) {
          token(index, index + operator[0].length, 'operator');
          index += operator[0].length;
          continue;
        }
        const number = (condition || NUMBER_FUNCTIONS.has(name) || (name === 'delay' && section === 0)) && !/[\w.]/.test(source[index - 1] ?? '')
          ? /^\d+(?:\.\d+)?(?![\w.])/.exec(rest) : null;
        if (number) {
          token(index, index + number[0].length, 'number');
          index += number[0].length;
          continue;
        }
        const separates = SLASH_FUNCTIONS.has(name) ? character === '/' : character === ',' && !TEXT_FUNCTIONS.has(name);
        if (separates && open.length === 0) {
          token(index, index + 1, 'punctuation');
          section += 1;
        }
      }
      index += 1;
    }
  };

  /** A variable's path, which may hold more: LIST.queue.find({USER.username}).value. */
  const variable = (from: number, to: number) => {
    let start = from;
    const flush = (end: number) => {
      const text = source.slice(start, end);
      token(start + text.length - text.trimStart().length, end - (text.length - text.trimEnd().length), 'variable');
    };
    const open: number[] = [];
    let index = from;
    while (index < to) {
      const character = source[index]!;
      const close = isQuote(character) ? closingQuote(source, index, to) : -1;
      if (character === '{' || close >= 0) {
        flush(index);
        if (close >= 0) quoted(index, close + 1);
        index = close >= 0 ? close + 1 : expression(index, to);
        start = index;
        continue;
      }
      if (character === '(' || character === ')') {
        flush(index);
        token(index, index + 1, 'punctuation');
        if (character === '(') open.push(index);
        else if (open.length > 0) syntax.pairs.push([open.pop()!, index]);
        start = index + 1;
      }
      index += 1;
    }
    flush(to);
  };

  /** The expression that opens at `from`; returns where it ends. */
  function expression(from: number, end: number): number {
    const { index: close, openQuote } = closingDelimiter(source, from, end);
    const to = close < 0 ? end : close;
    if (close < 0) {
      error(from, from + 1, 'unclosed');
      if (openQuote !== undefined) error(openQuote, openQuote + 1, 'unclosedQuote');
    } else {
      syntax.pairs.push([from, close]);
      syntax.expressions.push({ from, to: close + 1 });
    }
    token(from, from + 1, 'punctuation');
    const content = source.slice(from + 1, to);
    const call = /^(\s*)([a-z_]\w*)(\s*=\s*)\(/i.exec(content);
    if (call) {
      const nameFrom = from + 1 + call[1]!.length;
      const nameTo = nameFrom + call[2]!.length;
      const open = from + call[0].length;
      const name = call[2]!.toLowerCase();
      if (!known.has(name)) error(nameFrom, nameTo, 'unknownFunction');
      token(nameFrom, nameTo, 'function');
      token(nameTo, open + 1, 'punctuation');
      const parenthesis = closingDelimiter(source, open, to).index;
      body(open + 1, parenthesis < 0 ? to : parenthesis, name);
      if (parenthesis < 0) {
        error(open, open + 1, 'unclosed');
      } else {
        syntax.pairs.push([open, parenthesis]);
        token(parenthesis, parenthesis + 1, 'punctuation');
        const rest = source.slice(parenthesis + 1, to);
        // The engine takes it as a function only when nothing follows its parenthesis.
        if (close >= 0 && rest.trim()) error(parenthesis + 1 + rest.length - rest.trimStart().length, parenthesis + 1 + rest.trimEnd().length, 'afterFunction');
      }
    } else if (/^\s*"/.test(content)) {
      // A JSON object a command receives: {command=(!score {"name": "{VALUE}"})}.
      body(from + 1, to, '');
    } else {
      variable(from + 1, to);
    }
    if (close < 0) return end;
    token(close, close + 1, 'punctuation');
    return close + 1;
  }

  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '{') index = expression(index, source.length) - 1;
  }
  syntax.tokens.sort((a, b) => a.from - b.from);
  return syntax;
};

/** The text of a JSON string (between its quotes) and where each of its characters is in the source. */
const decodeJsonString = (source: string, from: number, to: number): { text: string; positions: number[] } => {
  let text = '';
  const positions: number[] = [];
  for (let index = from; index < to;) {
    const length = source[index] !== '\\' ? 1 : source[index + 1] === 'u' ? 6 : 2;
    const raw = source.slice(index, Math.min(index + length, to));
    let character = raw;
    if (length > 1) {
      // An escape that is not valid JSON counts as a space: the save explains it.
      try { character = JSON.parse(`"${raw}"`) as string; } catch { character = ' '; }
    }
    text += character;
    positions.push(index);
    index += length;
  }
  positions.push(to);
  return { text, positions };
};

/** Reads a JSON body: its own braces are only JSON; the templates are inside its texts. */
export const scanJsonTemplate = (source: string, functions: string[] = TEMPLATE_FUNCTIONS): TemplateSyntax => {
  const syntax: TemplateSyntax = { tokens: [], pairs: [], errors: [], expressions: [] };
  const open: number[] = [];
  let index = 0;
  while (index < source.length) {
    const character = source[index]!;
    if (character === '"') {
      const close = closingQuote(source, index, source.length);
      if (close < 0) {
        syntax.errors.push({ from: index, to: index + 1, type: 'unclosedQuote' });
        break;
      }
      if (/^\s*:/.test(source.slice(close + 1))) {
        syntax.tokens.push({ from: index, to: close + 1, type: 'property' });
      } else {
        const { text, positions } = decodeJsonString(source, index + 1, close);
        const inner = scanTemplate(text, functions);
        const place = <T extends Range>(range: T): T => ({ ...range, from: positions[range.from]!, to: positions[range.to]! });
        let start = index;
        for (const token of inner.tokens.map(place)) {
          if (token.from > start) syntax.tokens.push({ from: start, to: token.from, type: 'string' });
          syntax.tokens.push(token);
          start = token.to;
        }
        syntax.tokens.push({ from: start, to: close + 1, type: 'string' });
        syntax.errors.push(...inner.errors.map(place));
        syntax.expressions.push(...inner.expressions.map(place));
        syntax.pairs.push(...inner.pairs.map(([from, to]): [number, number] => [positions[from]!, positions[to]!]));
      }
      index = close + 1;
      continue;
    }
    if (character === '{' || character === '[') {
      open.push(index);
      syntax.tokens.push({ from: index, to: index + 1, type: 'punctuation' });
    } else if (character === '}' || character === ']') {
      const opening = open.pop();
      if (opening !== undefined && CLOSERS[source[opening]!] === character) syntax.pairs.push([opening, index]);
      else syntax.errors.push({ from: index, to: index + 1, type: 'unclosed' });
      syntax.tokens.push({ from: index, to: index + 1, type: 'punctuation' });
    } else {
      const literal = /^(?:-?\d+(?:\.\d+)?|true|false|null)\b/.exec(source.slice(index));
      if (literal) {
        syntax.tokens.push({ from: index, to: index + literal[0].length, type: 'number' });
        index += literal[0].length;
        continue;
      }
    }
    index += 1;
  }
  syntax.errors.push(...open.map((from): TemplateError => ({ from, to: from + 1, type: 'unclosed' })));
  return syntax;
};
