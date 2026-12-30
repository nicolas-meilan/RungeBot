import { isBuiltinCommand, isChannelSettingsCommand, isListCommand, ADMIN_COMMANDS } from '../../configuration/builtinCommands';
import { BUILTIN_REQUEST_VARIABLES, isRuntimeVariable, isUserVariableName, RUNTIME_VARIABLES, type RuntimeVariable } from '../../configuration/chatCommandVariables';
import type { Repositories } from '../../domain/ports';
import {
  getChatCommandArgumentNames, rehearseChatTemplate, REHEARSAL_SAMPLE, TEMPLATE_FUNCTION_NAMES,
  type ChatCommandDefinition, type ChatCommandRequest, type TemplateCommandResolver,
} from '../chatCommandExecutor';
import { getEventFields } from './eventFields';
import { isAccountName, MissingFactError, TemplateCheckError, UnknownValueError } from './templateError';
import { findBracketMistake } from './templateRepair';
import { checkTwitchRequest, requireResponseField } from './twitchRequests';

/*
 * Models make up syntax, and the engine writes in the chat what it does not know. So what the helper
 * writes is rehearsed before it is saved: the engine runs the whole template, both sides of each if too,
 * with sample values and without touching anything, and here every name it uses is checked.
 */

/** It writes a request inside a text: how they work has to be read. */
export class RequestInTemplateError extends TemplateCheckError {}

export interface TemplateCheckTarget {
  channelId: number;
  repos: Repositories;
  /** Lists that will be created with it. */
  newLists?: string[];
}

/** What a template does besides writing, found out by the rehearsal. */
export interface TemplateEffects {
  /** The lists it changes, and the commands it does it with. */
  lists: Map<string, Set<string>>;
  /** The lists it reads. */
  reads: Set<string>;
  /** The commands it runs. */
  commands: Set<string>;
}

const newEffects = (): TemplateEffects => ({ lists: new Map(), reads: new Set(), commands: new Set() });

type Where = 'command' | 'subcommand' | 'reaction' | 'event' | 'timer' | 'expiration';

const EVERYWHERE: RuntimeVariable[] = ['BROADCASTER', 'TIMESTAMP', 'STREAM_IS_ONLINE', 'LIST', 'CHATTERS'];
const VARIABLES: Record<Where, RuntimeVariable[]> = {
  command: [...EVERYWHERE, 'USER', 'VALUE', 'DATA', 'MENTIONED_USER'],
  // It has those of whatever calls it.
  subcommand: (Object.keys(RUNTIME_VARIABLES) as RuntimeVariable[]).filter((name) => !name.startsWith('ENDPOINT_')),
  // VALUE is what the message says after the phrase.
  reaction: [...EVERYWHERE, 'USER', 'VALUE'],
  event: [...EVERYWHERE, 'USER', 'VALUE', 'DATA', 'MESSAGE', 'EVENT_NAME', 'EVENT_TYPE'],
  timer: [...EVERYWHERE, 'USER', 'TIMER_NAME'],
  expiration: [...EVERYWHERE, 'ITEM', 'LIST_NAME'],
};

const USER_SAMPLE: Record<string, unknown> = {
  username: 'ana', displayName: 'Ana', id: REHEARSAL_SAMPLE, isMod: false, isVip: false, isSub: false, isBroadcaster: false,
};

/** A single value: a field of it is always empty. */
const WITHOUT_FIELDS: RuntimeVariable[] = ['MENTIONED_USER', 'BROADCASTER', 'TIMESTAMP', 'STREAM_IS_ONLINE', 'VALUE', 'MESSAGE', 'EVENT_NAME', 'EVENT_TYPE', 'TIMER_NAME', 'LIST_NAME'];
/** What other bots call a request, or models make up for one. */
const REQUEST_FUNCTION = /^(?:request|fetch|get|post|http|https|url|urlfetch|customapi|readapi|api|endpoint)$/i;
/** What models make up to show an alert. */
const ALERT_FUNCTION = /^(?:alert|save_?alert|show_?alert|overlay|event)$/i;

/** What models take for the size of a list or a way to pick from it: the engine reads them as fields, always empty. */
const NOT_LIST_FIELDS = new Set(['length', 'count', 'size', 'total', 'random', 'first', 'last', 'items']);

const ARGUMENT_COUNTS: Record<string, [min: number, max: number]> = {
  [ADMIN_COMMANDS.ADD_LIST]: [1, 4],
  [ADMIN_COMMANDS.ADD_LIST_ITEM]: [2, 2],
  [ADMIN_COMMANDS.UPDATE_LIST_ITEM]: [3, 3],
  [ADMIN_COMMANDS.REMOVE_LIST_ITEM]: [2, 2],
};

interface Scope {
  where: Where;
  /** The event or reward it runs on, whose {DATA...} is known. */
  eventKey?: string;
  /** Besides the runtime variables of where it runs. */
  extra?: RuntimeVariable[];
  /** The request whose answer it reads. */
  request?: ChatCommandRequest;
  /** The {lowercase} arguments of the command. */
  argumentNames?: string[];
  /** The command's own names: it cannot call itself. */
  aliases?: string[];
  /** A request's URL, headers, or body, which also have the tokens, IDs, and the streamer's variables. */
  inRequest?: boolean;
}

const requireEventField = (eventKey: string, field: string): void => {
  const fields = getEventFields(eventKey);
  // {DATA.reward} and {DATA.labels.0} are there too.
  if (!field || fields.some((known) => known === field || known.startsWith(`${field}.`) || field.startsWith(`${known}.`))) return;
  throw new TemplateCheckError(`{DATA.${field}} does not exist in ${eventKey}. It has: ${fields.join(', ')}.`);
};

const createRehearsal = async ({ channelId, repos, newLists = [] }: TemplateCheckTarget, scope: Scope, effects: TemplateEffects) => {
  const lists = new Set([...(await repos.chatLists.getChatListDetails(channelId)).map(({ name }) => name), ...newLists]);
  const allowed = [...VARIABLES[scope.where], ...(scope.extra ?? [])];
  const argumentNames = scope.argumentNames ?? [];

  const requireList = (rawName: string): void => {
    const name = rawName.trim().toLowerCase();
    if (!lists.has(name)) throw new TemplateCheckError(`There is no list ${name}${lists.size ? ` (there are: ${[...lists].join(', ')})` : ''}: create it first with save_list.`);
  };

  const listValue = ([name, field, index, ...rest]: string[]): unknown => {
    if (!name || !field) throw new TemplateCheckError('Read a list as {LIST.name.value}, {LIST.name.value.0}, or {LIST.name.find(key).field}.');
    requireList(name);
    effects.reads.add(name.toLowerCase());
    if (field === 'ison' && index === undefined) return true;
    if (NOT_LIST_FIELDS.has(field.toLowerCase()) || rest.length || (index !== undefined && !/^\d+$/.test(index))) {
      throw new TemplateCheckError(`{LIST.${[name, field, index, ...rest].filter(Boolean).join('.')}} does not exist. A list gives {LIST.${name}.value} (all), {LIST.${name}.value.0} (first), {LIST.${name}.ison}, {random=({LIST.${name}.value})} picks one, and {count=({LIST.${name}.value})} counts them.`);
    }
    return index === undefined ? [REHEARSAL_SAMPLE, '2'] : REHEARSAL_SAMPLE;
  };

  /** {DEATHS.total}, when deaths is a list. */
  const requireNoListAsRoot = (path: string): void => {
    if (/^\s*LIST\.\w+\.(?!find\b)\w+\s*\(/.test(path)) {
      throw new TemplateCheckError(`{${path}} does not exist: a template only reads the lists. Leave it out of the text, and put it in the changes of save_command: [{"do","list","key","value","by"}], where do is add, remove, set, increase, or empty.`);
    }
    const root = path.includes('.') ? path.toLowerCase().split(/[.(]/).map((part) => part.trim()).find((part) => lists.has(part)) : undefined;
    if (root) throw new TemplateCheckError(`{${path}} is not a variable. The list ${root} is read as {LIST.${root}.find(key).value}, with the key of the item, or {LIST.${root}.value}, all of it.`);
  };

  const variable = (path: string): unknown => {
    const [root, ...fields] = path.split('.');
    // What a missing value is compared with.
    if (path === 'void') return '';
    if (!fields.length && argumentNames.includes(root)) return REHEARSAL_SAMPLE;
    if (root === 'COUNTER') {
      if (fields.length === 0 && (scope.where === 'command' || scope.where === 'subcommand')) return REHEARSAL_SAMPLE;
      if (fields.length === 1 && repos.chatCommands.getChatCommand(channelId, fields[0])) return REHEARSAL_SAMPLE;
      throw new UnknownValueError(fields.length
        ? `{${path}} does not exist: after COUNTER goes a command of the channel, as {COUNTER.name}.`
        : '{COUNTER} is the counter of a command. Here write {COUNTER.name}, with the name of that command.');
    }
    if (isRuntimeVariable(root)) {
      if (!allowed.includes(root)) {
        const ErrorType = root === 'ENDPOINT_RESPONSE' ? UnknownValueError : TemplateCheckError;
        throw new ErrorType(`{${root}} has no value here. Here there are: ${allowed.join(', ')}.`);
      }
      if (fields.length && WITHOUT_FIELDS.includes(root)) throw new UnknownValueError(`{${path}} does not exist: {${root}} is a single value.`);
      if (root === 'LIST') return listValue(fields);
      if (root === 'USER') {
        if (fields.length !== 1 || !(fields[0] in USER_SAMPLE)) throw new UnknownValueError(`{${path}} does not exist. USER has: ${Object.keys(USER_SAMPLE).join(', ')}.`);
        return USER_SAMPLE[fields[0]];
      }
      if (root === 'CHATTERS') {
        if (path === 'CHATTERS.count') return REHEARSAL_SAMPLE;
        if (path === 'CHATTERS.displayName' || path === 'CHATTERS.username') return [REHEARSAL_SAMPLE, '2'];
        throw new UnknownValueError(`{${path}} does not exist. CHATTERS has: count, displayName, username.`);
      }
      if (root === 'DATA' && scope.eventKey) requireEventField(scope.eventKey, fields.join('.'));
      if (root === 'ENDPOINT_RESPONSE' && scope.request) requireResponseField(scope.request, fields.join('.'));
      if (root === 'STREAM_IS_ONLINE') return true;
      return REHEARSAL_SAMPLE;
    }
    if (scope.inRequest && !fields.length && (isUserVariableName(root) || BUILTIN_REQUEST_VARIABLES.some(({ name }) => name === root))) return REHEARSAL_SAMPLE;
    if (isAccountName(root)) throw new MissingFactError(`{${path}} does not exist, and only the person knows it. Nothing was saved. Ask them for it and wait for their answer.`);
    requireNoListAsRoot(path);
    throw new UnknownValueError(`${path} is not a variable. Variables here: ${allowed.join(', ')}. Quote it if it is a text: "${path}".${scope.request ? ' What the request answers is {ENDPOINT_RESPONSE...}.' : ''}`);
  };

  const unknown = (expression: string): never => {
    const name = /^\s*([A-Za-z_][\w.-]*)\s*=/.exec(expression)?.[1];
    if (name && TEMPLATE_FUNCTION_NAMES.some((known) => known.toLowerCase() === name.toLowerCase())) {
      throw new TemplateCheckError(`{${expression}} is badly written: functions are {${name}=(...)}, with nothing after the parenthesis.`);
    }
    requireNoListAsRoot(expression);
    if (/^\s*LIST\./.test(expression)) throw new TemplateCheckError(`{${expression}} is badly written: {LIST...} only reads, and a field of one item is {LIST.name.find(key).field}. To change a list, leave it out of the text and use the changes of save_command: add, remove, set, increase (for points and counters), or empty.`);
    if (!name) throw new UnknownValueError(`{${expression}} is not a variable or a function.`);
    if (REQUEST_FUNCTION.test(name)) throw new RequestInTemplateError(`There is no function ${name}: a request goes in the request of save_command, and response shows {ENDPOINT_RESPONSE}.`);
    if (ALERT_FUNCTION.test(name)) throw new TemplateCheckError(`There is no function ${name}: an alert shows by itself when its command or event runs. Write here only what the bot says in the chat.`);
    throw new TemplateCheckError(`There is no function ${name}. The only functions are: ${TEMPLATE_FUNCTION_NAMES.join(', ')}. The ones you do not know are in read_reference, topic templates.`);
  };

  const resolver: TemplateCommandResolver = async (alias, rawArguments, renderValue, options) => {
    const command = `!${alias.replace(/^!/, '').toLowerCase()}`;
    if (options?.listArguments) {
      const listArguments = options.listArguments.map((argument) => argument.trim());
      const [min, max] = ARGUMENT_COUNTS[command] ?? [1, 1];
      if (listArguments.length < min || listArguments.length > max || listArguments.some((argument) => !argument)) {
        throw new TemplateCheckError(`${command.slice(1)} takes ${min === max ? min : `${min} to ${max}`} values separated by commas. Quote a value that has a comma.`);
      }
      if (command !== ADMIN_COMMANDS.ADD_LIST) requireList(listArguments[0]);
      const list = listArguments[0].toLowerCase();
      effects.lists.set(list, (effects.lists.get(list) ?? new Set()).add(command));
      for (const argument of listArguments.slice(1)) {
        if (!argument.startsWith('{') || !argument.endsWith('}')) continue;
        try {
          JSON.parse(argument);
        } catch {
          throw new TemplateCheckError(`${command.slice(1)}: ${argument} is not valid JSON.`);
        }
      }
      return 'true';
    }
    if (rawArguments && rawArguments !== '{DATA}') await renderValue(rawArguments);
    if (scope.aliases?.includes(command.slice(1))) throw new TemplateCheckError(`${command} cannot call itself. If it is for its alert, that shows by itself: write only what the bot says in the chat.`);
    const known = isBuiltinCommand(command) ? !isChannelSettingsCommand(command) : !!repos.chatCommands.getChatCommand(channelId, command);
    if (!known) throw new TemplateCheckError(`There is no command ${command}: create it first with save_command.`);
    // A list built-in called as a command separates with /, and its list is the first value.
    if (isListCommand(command) && command !== ADMIN_COMMANDS.ADD_LIST) requireList(rawArguments.split('/')[0]);
    effects.commands.add(command);
    return REHEARSAL_SAMPLE;
  };

  return async (template: string, what: string): Promise<void> => {
    try {
      requireRealValues(template);
      if (!scope.inRequest && /<\/?(?:div|span|style|p|h[1-6]|b|i|br|img|html|body|center|font)\b[^>]*>/i.test(template)) {
        throw new TemplateCheckError('the chat shows HTML as it is written. What is seen on the screen goes in save_alert, with its html and css; here, only the text.');
      }
      const tool = /\b(?:save|read)_(?:command|event|timer|list|alert|channel|reference)\b/.exec(template)?.[0];
      if (tool) throw new TemplateCheckError(`${tool} is one of your tools, and does nothing in a template. Write only the text the bot says.${tool === 'save_list' ? ' What changes a list goes in the changes of save_command: [{"do","list","key","value"}].' : ''}`);
      // Without braces the engine writes it, and it looks done.
      const [, name] = scope.inRequest ? [] : /(?<![\w{?&/.-])([a-z][a-z_]{2,})=\(/i.exec(template) ?? [];
      if (name && !TEMPLATE_FUNCTION_NAMES.some((known) => known.toLowerCase() === name.toLowerCase())) unknown(`${name}=()`);
      if (/\{\s*if\s*=\([^/]*(?:&&|\|\|)/i.test(template)) throw new TemplateCheckError('an if has one comparison, without && or ||.');
      if (!scope.inRequest && showsTimestamp(template)) {
        throw new TemplateCheckError('{TIMESTAMP} is a number of milliseconds nobody can read, and nothing here writes the time or the date. If you needed a schedule, ask the person for it.');
      }
      await rehearseChatTemplate(template, { variable, unknown }, resolver);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // The engine only says that something is open: say where.
      const mistake = error instanceof UnknownValueError ? undefined : findBracketMistake(template);
      const hint = /\{\s*if\b/i.test(template) && (mistake || /^if /.test(message)) ? ' if is {if=(A == B / text when true / text when false)}: no then, no else, no && or ||.' : '';
      if (error instanceof MissingFactError) throw error;
      const ErrorType = error instanceof UnknownValueError ? UnknownValueError : error instanceof RequestInTemplateError ? RequestInTemplateError : TemplateCheckError;
      throw new ErrorType(`${what} would not work: ${mistake ?? message}${hint} Nothing was saved. Fix it and try again.`);
    }
  };
};

/** In the text itself, not inside a function. */
const showsTimestamp = (template: string): boolean => {
  let text = template;
  for (let before = ''; before !== text;) {
    before = text;
    text = text.replace(/\{[^{}]*\}/g, (expression) => (expression === '{TIMESTAMP}' ? '\u0001' : ''));
  }
  return text.includes('\u0001');
};

/** {silent=(...)}, with what it has inside. */
const SILENT = /\{silent=\((?:[^{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*\)\}/g;

/** Made-up values, even in a template that is also badly written: fixing its brackets would be of no use. */
const requireRealValues = (template: string): void => {
  const field = [...template.matchAll(/\bUSER\.(\w+)/g)].map(([, name]) => name).find((name) => !(name in USER_SAMPLE));
  if (field) throw new UnknownValueError(`USER.${field} does not exist. USER has: ${Object.keys(USER_SAMPLE).join(', ')}.`);
  const everyItem = /\bLIST\.(\w+)\.find\(\s*key\s*\)/i.exec(template)?.[1];
  if (everyItem) {
    throw new TemplateCheckError(`{LIST.${everyItem}.find(key)...} looks for one item called "key". All the items: {separator=({LIST.${everyItem}.value}, ", ")}. A ranking of them: {sortlist=({LIST.${everyItem}.key}, {LIST.${everyItem}.value}, " | ", desc, number, numbered)}.`);
  }
  const picks = [...template.matchAll(/\{random=\(\s*(\{LIST\.[\w.]+\})\s*\)\}/gi)].map(([, list]) => list.toLowerCase());
  if (new Set(picks).size < picks.length) throw new TemplateCheckError('each random picks again, so the text would name two different ones: write it once.');
  if (/\bnow\s*\(\s*\)/i.test(template)) {
    throw new UnknownValueError('there is no now(). The time it is now is {TIMESTAMP}, and the time since a date is {compareDate=(date, {TIMESTAMP}, en)}.');
  }
};

const textsOf = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(textsOf) : [];
};

/** Rejects with a TemplateCheckError when some template of the command would fail, or show in the chat as it is written. Says what they do. */
export const checkCommandTemplates = async (
  target: TemplateCheckTarget,
  { aliases, definition, isSubcommand }: { aliases: string[]; definition: ChatCommandDefinition; isSubcommand: boolean },
): Promise<TemplateEffects> => {
  const effects = newEffects();
  const base: Scope = { where: isSubcommand ? 'subcommand' : 'command', aliases, argumentNames: getChatCommandArgumentNames(definition) };
  const { request } = definition;
  const checkResponse = await createRehearsal(target, request ? { ...base, extra: ['ENDPOINT_RESPONSE', 'ENDPOINT_ARGUMENT'], request } : base, effects);
  if (request) checkTwitchRequest(request);
  await checkResponse(definition.response, 'response');
  if (!request) {
    requireSomething(definition.response, effects);
    return effects;
  }
  const shown = definition.response.replace(SILENT, '').trim();
  if (request.method === 'GET' && shown && !shown.includes('{ENDPOINT_RESPONSE')) {
    throw new TemplateCheckError('response does not show what the request answers: it needs {ENDPOINT_RESPONSE...}. The bot asks and answers in one go, when somebody uses the command. Nothing was saved.');
  }
  const checkRequest = await createRehearsal(target, { ...base, inRequest: true }, effects);
  for (const template of textsOf([request.url, request.headers, request.body])) await checkRequest(template, 'request');
  const checkFailure = await createRehearsal(target, { ...base, extra: ['ENDPOINT_ERROR', 'ENDPOINT_ARGUMENT'] }, effects);
  await checkFailure(request.error, 'request.error');
  return effects;
};

/** Neither says nor does anything: it was left as a sketch. */
const requireSomething = (template: string, { lists, commands }: TemplateEffects): void => {
  if (!template.replace(SILENT, '').trim() && !lists.size && !commands.size && !/ENDPOINT_RESPONSE/.test(template)) {
    throw new TemplateCheckError('That writes nothing and does nothing. Write what the bot has to say, outside of silent. Nothing was saved.');
  }
};

/** The same for the action of a reaction, an event (`eventKey`), a timer, or the expiration of a list. */
export const checkActionTemplate = async (target: TemplateCheckTarget, where: 'reaction' | 'event' | 'timer' | 'expiration', action: string, eventKey?: string): Promise<TemplateEffects> => {
  // Stored, it would send the request: only a command can, and the person accepts it.
  if (/^\s*(?:url\s*=|\{\s*")/i.test(action)) {
    throw new TemplateCheckError('An action cannot send a request: save a subcommand with it and call it with {command=(!alias)}.');
  }
  const title = where === 'event' && eventKey?.startsWith('onpowerup') ? /DATA\.reward\.title\}?\s*==\s*["']?([^"'/]+?)["']?\s*\//.exec(action)?.[1] : undefined;
  if (title) throw new TemplateCheckError(`For one reward there is no if: save it with source "reward", event "${title}", and only its text as action. Nothing was saved.`);
  const effects = newEffects();
  await (await createRehearsal(target, { where, eventKey }, effects))(action, 'The action');
  requireSomething(action, effects);
  return effects;
};

const ALERT_VARIABLES = ['USER', 'EVENT', 'DATA', 'MESSAGE', 'VALUE', 'RESPONSE', 'SILENT_RESPONSE', 'ENDPOINT_RESPONSE', 'EVENT_NAME', 'EVENT_TYPE', 'OVERLAY_HOST'];

/** The text of an alert: the overlay fills its variables and has no functions. What shows it is the event or reward `eventKey`, or the command. */
export const checkAlertText = (text: string, { eventKey, command }: { eventKey?: string; command?: ChatCommandDefinition } = {}): void => {
  for (const [expression, inside] of text.matchAll(/\{([^{}]*)\}?/g)) {
    const [root, field, ...rest] = inside.split('.');
    if (!expression.endsWith('}') || !/^[A-Z][A-Z_]*(?:\.[A-Za-z0-9_-]+)*$/.test(inside) || !ALERT_VARIABLES.includes(root)) {
      throw new TemplateCheckError(`${expression} does not work in an alert: it has variables (${ALERT_VARIABLES.join(', ')}) and no functions. Write {RESPONSE}, what the command says, where you put that. Nothing was saved.`);
    }
    if (root === 'DATA' && command && /^[a-z]/.test(field ?? '') && !command.request && !getChatCommandArgumentNames(command).includes(field)) {
      throw new TemplateCheckError(`{${field}} is not an argument of the command, so it would be empty. Show {RESPONSE}, what the bot says. Nothing was saved.`);
    }
    if (root === 'ENDPOINT_RESPONSE' && command) {
      if (!command.request) throw new TemplateCheckError(`${expression} is always empty: the command has no request. Nothing was saved.`);
      requireResponseField(command.request, [field, ...rest].filter(Boolean).join('.'));
    }
    if (root === 'DATA' && eventKey) requireEventField(eventKey, [field, ...rest].filter(Boolean).join('.'));
    if (root === 'USER' && field !== undefined && !(field in USER_SAMPLE)) {
      throw new TemplateCheckError(`${expression} does not exist in an alert: use {USER.displayName} or {USER.username}. Nothing was saved.`);
    }
  }
};

const LINK = /(?:https?:\/\/|www\.)[^\s"'<>|,)]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s"'<>|,)]+/gi;
const MENTION = /(?<![\w@/.])@([a-z0-9_][a-z0-9_.]*)/gi;

/** What tells a link from others: the end of its path (an account, an invitation), or its site. */
const linkIdentity = (link: string): string => {
  const [host, ...path] = link.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '').replace(/[/.!:;]+$/, '').split('/');
  return (path[path.length - 1] ?? host).replace(/^@/, '');
};

/** The links written in a text. */
export const linksOf = (text: string): string[] => [...text.matchAll(LINK)].map(([link]) => link.replace(/[.!:;]+$/, ''));

/** Whether a text has that link, however it is written. */
export const hasLink = (text: string, link: string): boolean => text.toLowerCase().includes(linkIdentity(link));

/**
 * Models fill in links and accounts with made-up ones instead of asking. Each one written out must be in
 * `known`: what the person said, or what the channel already has. Those with variables are not looked at.
 */
export const checkKnownLinks = (text: string, known: string, broadcaster: string): void => {
  // The account of the streamer on another site is not their name here, nor that of who uses the command.
  const [guess] = [...text.matchAll(LINK)].map(([link]) => link).filter((link) => {
    const site = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+)\./i.exec(link)?.[1] ?? '';
    return isAccountName(site) && /\{(?:BROADCASTER|TWITCH_\w+|USER\.\w+)\}/.test(link);
  });
  if (guess) throw new MissingFactError(`${guess} may be the account of somebody else. Nothing was saved. Ask the person for the real one and wait for their answer.`);
  const source = known.toLowerCase();
  const login = broadcaster.toLowerCase();
  for (const [link] of text.matchAll(LINK)) {
    if (link.includes('{') || source.includes(linkIdentity(link)) || /twitch\.tv\//i.test(link) && linkIdentity(link) === login) continue;
    throw new MissingFactError(`The person did not give you ${link}. Nothing was saved. Ask them for the real one and wait for their answer.`);
  }
  for (const [mention, rawName] of text.replace(LINK, ' ').matchAll(MENTION)) {
    const name = rawName.toLowerCase().replace(/\.+$/, '');
    if (name === login || source.includes(name)) continue;
    throw new MissingFactError(`The person did not give you ${mention}. Nothing was saved. Ask them for the real one and wait for their answer.`);
  }
};
