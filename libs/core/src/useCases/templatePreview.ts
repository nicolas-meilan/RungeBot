/*
 * What the editors of the panel show under a text before it is saved: how it would read in the chat, and what is
 * wrong with it in a way the person can be told. The engine runs it with made-up people, without doing anything.
 */
import { isListCommand } from '../configuration/builtinCommands';
import { isRuntimeVariable, RUNTIME_VARIABLES, type RuntimeVariable } from '../configuration/chatCommandVariables';
import type { Repositories } from '../domain/ports';
import { getEventFields } from '../services/aiHelper/eventFields';
import {
  createCommandSideOutput, getChatCommandArgumentNames, rehearseChatTemplate, renderChatCommandTemplate,
  REHEARSAL_SAMPLE, type TemplateCommandResolver,
} from '../services/chatCommandExecutor';
import type { TemplateCounters } from '../services/commandCounters';
import { sanitizeChatMessageText } from '../utils/chatMessage';

export type TemplateKind = 'command' | 'reaction' | 'event';

export type TemplateProblemCode =
  | 'unknownVariable' | 'unknownFunction' | 'onlyInCommands' | 'noCounter' | 'noEventField' | 'noList' | 'noCommand'
  | 'random' | 'if' | 'brackets' | 'other';

export type TemplatePreview = {
  /** Null when what the bot would say cannot be shown: it asks a website, or it does not work. */
  preview: string | null;
  problem: { code: TemplateProblemCode; name: string } | null;
  /** The whole text with the mistake corrected, when there is only one thing it can mean. */
  fix: string | null;
};

export type TemplatePreviewInput = {
  kind: TemplateKind;
  text: string;
  /** The event or the reward of an event's action. */
  eventKey?: string;
  /** A command with a request: its answer is not known here. */
  hasRequest?: boolean;
  /** An alias of the command being edited, to show its counter. */
  alias?: string;
};

class Problem extends Error {
  constructor(readonly code: TemplateProblemCode, readonly detail = '', readonly fix: string | null = null) {
    super(code);
  }
}

const EVERYWHERE: RuntimeVariable[] = ['BROADCASTER', 'TIMESTAMP', 'STREAM_IS_ONLINE', 'LIST', 'CHATTERS', 'USER', 'VALUE', 'COUNTER'];
const VARIABLES: Record<TemplateKind, ReadonlySet<RuntimeVariable>> = {
  // A subcommand has what calls it, so a command is not told that an event's variables are wrong.
  command: new Set((Object.keys(RUNTIME_VARIABLES) as RuntimeVariable[])),
  reaction: new Set(EVERYWHERE),
  event: new Set<RuntimeVariable>([...EVERYWHERE, 'DATA', 'MESSAGE', 'EVENT_NAME', 'EVENT_TYPE']),
};

const USER_FIELDS = ['username', 'displayName', 'id', 'isMod', 'isVip', 'isSub', 'isBroadcaster'];
const VIEWER = { username: 'lunita', displayName: 'Lunita', id: '1', isMod: false, isVip: false, isSub: true, isBroadcaster: false };
const CHATTERS = { count: 3, username: ['bruno', 'kiara', 'lunita'], displayName: ['Bruno', 'Kiara', 'Lunita'] };
const DATA_SAMPLES: Record<string, string> = {
  user_name: 'Lunita', user_login: 'lunita', from_broadcaster_user_name: 'Kiara', from_broadcaster_user_login: 'kiara',
  viewers: '25', bits: '100', total: '5', cumulative_total: '12', tier: '1000', message: 'Hola a todos', user_input: 'Hola a todos',
  broadcaster_user_name: 'TuCanal', broadcaster_user_login: 'tucanal',
  title: 'Jugando un rato', category_name: 'Just Chatting', 'reward.title': 'Saludo', 'reward.cost': '500', 'reward.prompt': 'Saludo', language: 'es',
};

/** {USER.displayname} or {user} where it has no meaning: the variable they stand for. */
const rightName = (path: string): string | undefined => {
  const [root = '', field, ...rest] = path.split('.');
  const name = Object.keys(RUNTIME_VARIABLES).find((known) => known.toLowerCase() === root.toLowerCase());
  if (!name || rest.length) return undefined;
  if (name === 'USER') {
    const known = USER_FIELDS.find((candidate) => candidate.toLowerCase() === (field ?? 'displayName').toLowerCase());
    return known && `USER.${known}`;
  }
  return field === undefined ? name : `${name}.${field}`;
};

const replaceVariable = (text: string, from: string, to: string): string => text.split(`{${from}}`).join(`{${to}}`);

const BACKWARD_RANGE = /(\{random=\(\s*)(\d+)\s*-\s*(\d+)(\s*\)\})/gi;

/** Which bracket is left open or closes nothing; texts between quotes aside. */
const hasOpenBracket = (text: string): boolean => {
  const open: string[] = [];
  for (const character of text.replace(/"(?:\\.|[^"\\])*"/g, '""')) {
    if (character === '{') open.push('}');
    else if (character === '(' && open.length) open.push(')');
    else if ((character === '}' || character === ')') && open.length && open.pop() !== character) return true;
  }
  return open.length > 0;
};

type Resolver = { repos: Repositories; channelId: number; input: TemplatePreviewInput };

const check = async ({ repos, channelId, input }: Resolver, argumentNames: string[]): Promise<void> => {
  const { kind, text, eventKey, hasRequest } = input;
  if ([...text.matchAll(BACKWARD_RANGE)].length) {
    throw new Problem('random', '', text.replace(BACKWARD_RANGE, '$1$2, $3$4'));
  }
  const lists = new Set((await repos.chatLists.getChatListDetails(channelId)).map(({ name }) => name));

  const unknownName = (path: string): never => {
    const right = rightName(path);
    throw new Problem('unknownVariable', path, right && right !== path ? replaceVariable(text, path, right) : null);
  };

  const variable = (path: string): unknown => {
    const [root = '', ...fields] = path.split('.');
    if (path === 'void') return '';
    if (!fields.length && argumentNames.includes(root)) return REHEARSAL_SAMPLE;
    if (!isRuntimeVariable(root)) return unknownName(path);
    if (root === 'MENTIONED_USER' && kind !== 'command') throw new Problem('onlyInCommands', path);
    if (root === 'COUNTER') {
      if (!fields.length) {
        if (kind !== 'command') throw new Problem('noCounter', path);
      } else if (!repos.chatCommands.getChatCommand(channelId, fields[0]!)) throw new Problem('noCommand', fields[0]!);
      return REHEARSAL_SAMPLE;
    }
    if (!VARIABLES[kind].has(root)) return unknownName(path);
    if (root === 'USER' && (fields.length !== 1 || !USER_FIELDS.includes(fields[0]!))) return unknownName(path);
    if (root === 'LIST') {
      const name = fields[0]?.toLowerCase();
      if (name && !lists.has(name)) throw new Problem('noList', name);
      return fields[2] === undefined ? [REHEARSAL_SAMPLE, '2'] : REHEARSAL_SAMPLE;
    }
    if (root === 'CHATTERS' && fields[0] !== 'count') return [REHEARSAL_SAMPLE, '2'];
    if (root === 'DATA' && kind === 'event' && eventKey && fields.length) {
      const field = fields.join('.');
      if (!getEventFields(eventKey).some((known) => known === field || known.startsWith(`${field}.`) || field.startsWith(`${known}.`))) {
        throw new Problem('noEventField', path);
      }
    }
    return REHEARSAL_SAMPLE;
  };

  const unknown = (expression: string): never => {
    const name = /^\s*([A-Za-z_][\w.-]*)\s*=/.exec(expression)?.[1];
    if (name) throw new Problem('unknownFunction', name);
    throw new Problem('unknownVariable', expression);
  };

  const resolver: TemplateCommandResolver = async (alias, rawArguments, renderValue, options) => {
    if (options?.listArguments) return 'true';
    if (rawArguments && rawArguments !== '{DATA}') await renderValue(rawArguments);
    const command = `!${alias.replace(/^!/, '').toLowerCase()}`;
    // Built-in commands are there too; only a name nobody has is told.
    if (!isListCommand(command) && !repos.chatCommands.getChatCommand(channelId, command)
      && !repos.channelSettings.getBuiltinCommandRequiredRole(channelId, command)) {
      throw new Problem('noCommand', command.slice(1));
    }
    return REHEARSAL_SAMPLE;
  };

  try {
    await rehearseChatTemplate(text, { variable, unknown }, resolver);
  } catch (error) {
    if (error instanceof Problem) throw error;
    // A request's answer can be anything, such as a list the engine cannot add.
    if (hasRequest) return;
    const message = error instanceof Error ? error.message : String(error);
    if (hasOpenBracket(text)) throw new Problem('brackets');
    if (/^if |comparisons/.test(message)) throw new Problem('if');
    if (/random/i.test(message)) throw new Problem('random');
    throw new Problem('other', message);
  }
};

const render = async (
  { repos, channelId, input }: Resolver, broadcaster: string, argumentNames: string[], argumentSample: (name: string) => string,
): Promise<string> => {
  const { kind, text, eventKey } = input;
  const args = Object.fromEntries(argumentNames.map((name) => [name, argumentSample(name)]));
  const data: Record<string, unknown> = {};
  if (kind === 'event' && eventKey) {
    for (const field of getEventFields(eventKey)) {
      const path = field.split('.');
      const last = path.pop()!;
      const parent = path.reduce((target, key) => (target[key] ??= {}) as Record<string, unknown>, data);
      parent[last] ??= DATA_SAMPLES[field] ?? REHEARSAL_SAMPLE;
    }
  }
  const counter = input.alias ? repos.chatCommands.getChatCommand(channelId, input.alias)?.counter ?? 0 : 0;
  const person = kind === 'event' && eventKey === 'onraid' ? { ...VIEWER, username: 'kiara', displayName: 'Kiara' } : VIEWER;
  const context: Record<string, unknown> = {
    ...args,
    USER: person,
    VALUE: kind === 'command' ? Object.values(args).join(' ') : 'a todos',
    MENTIONED_USER: 'Bruno',
    COUNTER: {
      ...(kind === 'command' ? { own: counter + 1 } : {}),
      of: (alias) => repos.chatCommands.getChatCommand(channelId, alias)?.counter,
    } satisfies TemplateCounters,
    BROADCASTER: broadcaster,
    TIMESTAMP: Date.now(),
    STREAM_IS_ONLINE: true,
    LIST: await repos.chatLists.getChatListTemplateData(channelId),
    CHATTERS,
    DATA: data,
    MESSAGE: 'Hola a todos',
  };
  const resolver: TemplateCommandResolver = async (alias, _rawArguments, _renderValue, options) => (
    options?.listArguments ? 'true' : `[!${alias.replace(/^!/, '').toLowerCase()}]`
  );
  const response = await renderChatCommandTemplate(text, context, resolver, createCommandSideOutput());
  return sanitizeChatMessageText(response).trim();
};

export const previewTemplate = async (
  repos: Repositories, { id: channelId, broadcaster }: { id: number; broadcaster: string }, input: TemplatePreviewInput,
): Promise<TemplatePreview> => {
  const text = input.text.trim();
  // A stored request (url=...) is not a text the bot says.
  if (!text || text.startsWith('{"') || /^url\s*=/i.test(text)) return { preview: null, problem: null, fix: null };
  const resolver: Resolver = { repos, channelId, input: { ...input, text } };
  const argumentNames = input.kind === 'command' ? getChatCommandArgumentNames({ response: text }) : [];
  try {
    await check(resolver, argumentNames);
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    // With a request, what it answers is used in ways that only running it can tell.
    return { preview: null, problem: { code: error.code, name: error.detail }, fix: error.fix };
  }
  if (input.hasRequest) return { preview: null, problem: null, fix: null };
  // Made-up values may not fit (a text where a sum wants a number): another try with numbers, or nothing.
  for (const sample of [(name: string) => name, () => REHEARSAL_SAMPLE]) {
    try {
      return { preview: await render(resolver, broadcaster, argumentNames, sample), problem: null, fix: null };
    } catch {
      continue;
    }
  }
  return { preview: null, problem: null, fix: null };
};
