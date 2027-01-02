import { UserRole } from '../../actions/userRoles';
import type { ChatEventSourceType } from '../../configuration/chatEvents';
import { ADMIN_COMMANDS } from '../../configuration/builtinCommands';
import { ChatCommandError, type ChatCommand, type NewChatCommand } from '../../domain/commands';
import { ChatEventError } from '../../domain/events';
import { ChatReactionError, type ChatReaction } from '../../domain/reactions';
import { ChatTimerError } from '../../domain/timers';
import { OverlayError, type OverlayTrigger, type OverlayTriggerRef } from '../../domain/overlay';
import type { Repositories } from '../../domain/ports';
import type { Services } from '../../useCases';
import { normalizeChatAction } from '../../useCases/chatActions';
import { normalizeEventKey } from '../../useCases/events';
import { normalizeChatListItem, validateChatListName } from '../../useCases/lists';
import { normalizeOverlayCooldown, normalizeOverlayElementContent, normalizeOverlayElements, normalizeOverlayTrigger } from '../../useCases/overlay';
import { normalizeChatTimerName, parseChatTimerMinutes } from '../../useCases/timers';
import { normalizeReactionPhrases } from '../../useCases/reactions';
import { getChatCommandArgumentNames, type ChatCommandDefinition, type ChatCommandRequest } from '../chatCommandExecutor';
import { AI_HELPER_REFERENCE, AI_HELPER_TOPICS, type AiHelperTopic } from './prompt';
import { checkActionTemplate, checkAlertText, checkCommandTemplates, checkKnownLinks, RequestInTemplateError, type TemplateEffects } from './templateCheck';
import { TemplateCheckError, UnknownValueError } from './templateError';
import { isLostWhenRepeated, ListChangeError, parseListChanges, writeListChanges, type ListChange } from './listChanges';
import { normalizeReactionText } from '../reactionMatcher';
import { isAccountName, MissingFactError } from './templateError';
import { dropToolCalls, repairTemplate } from './templateRepair';
import { readTwitchFacts, requestErrorFor, requireShownFacts, TWITCH_FACTS_TEXT, writeTwitchFacts } from './twitchFacts';
import { withTwitchHeaders } from './twitchRequests';
import type { AiHelperItem, AiHelperReadyMade, AiHelperResult } from './types';

/*
 * What the helper can do in a channel. Every change goes through the use cases, like the panel's. New
 * things are saved at once, and so are the corrections of what the same answer created; what replaces or
 * removes something else, and every command that sends requests
 * (it may send the channel's tokens), comes back as a change for the person to accept.
 */

/** The channel the helper works on. */
export interface AiHelperChannel {
  id: number;
  repos: Repositories;
  services: Services;
  /** The broadcaster's Twitch login. */
  broadcaster: string;
}

/** The channel while a message is answered. */
interface AiHelperToolChannel extends AiHelperChannel {
  /** What the person wrote in the conversation. */
  said: string;
  /** What this answer created (itemKey): nobody used it yet, so the model may correct it without the person. */
  created: ReadonlySet<string>;
  /** The topics the model read before this step: what it sends now was written knowing them. */
  known: ReadonlySet<AiHelperTopic>;
  /** The new commands that wait for the person, by alias: what uses them waits with them. */
  pending: ReadonlyMap<string, NewChatCommand>;
  /** The events and alerts the panel already has for what the message says. */
  readyMade: readonly AiHelperReadyMade[];
  /** The ready-made ones this answer used (itemKey), when the person did not say a text or a look of their own: they stay. */
  readyKept: ReadonlySet<string>;
  /** The person said a text or a look. */
  saysOwn: boolean;
  /** The person asked for something that moves. */
  wantsMotion: boolean;
  /** The person said that everyone may do it. */
  saysEveryone: boolean;
  /** What this answer already corrected once: the second time it is what the model wants. */
  refused: Set<string>;
}

export interface AiHelperChange {
  item: AiHelperItem;
  change: 'create' | 'replace' | 'remove';
  detail?: string;
  /** The command it saves, when it is a new one. */
  command?: NewChatCommand;
  /** The ready-made command it is (presets.ts). */
  preset?: string;
  /** The commands it uses that also wait for the person, by alias. */
  needs?: string[];
  apply: () => Promise<AiHelperResult>;
}

/** What a tool answers to the model, and what the panel shows of it. */
export interface AiHelperToolOutcome {
  /** For the model. */
  answer: string;
  /** The page of the panel where it is done instead. */
  page?: 'giveaways';
  result?: AiHelperResult;
  /** What had to be created for it. */
  also?: AiHelperResult[];
  /** Not saved until the person answers a question. */
  asks?: boolean;
  /** Waits for the person. */
  change?: AiHelperChange;
  /** An alert whose command is not there yet: it has to be run again when it is. */
  early?: boolean;
  /** Not saved, and nothing is missing. */
  stays?: boolean;
  /** Saved with something corrected: sent the same again, it is what the model means. */
  corrected?: boolean;
  /** It used what the panel had ready-made. */
  ready?: boolean;
  /** The topics this answer has. */
  read?: AiHelperTopic[];
}

export const itemKey = ({ kind, name, source }: AiHelperItem): string => `${kind}/${source ?? ''}/${name}`;

type ToolArguments = Record<string, unknown>;

/** The model asked for something that makes no sense: the message goes back to it. */
class ToolArgumentError extends Error {}

/** The model writes about something it did not read: it gets the text instead, and nothing is saved. */
class UnreadTopicError extends Error {
  /** `hint`: what to do instead of reading. */
  constructor(readonly topics: AiHelperTopic[], readonly hint?: string) {
    super(topics.join(', '));
  }
}

/** A model that guesses gets it wrong, and what it makes up may even be saved: it has to read first. */
const requireTopics = ({ known }: AiHelperToolChannel, topics: AiHelperTopic[], hint?: string): void => {
  const unread = topics.filter((topic) => !known.has(topic));
  if (unread.length) throw new UnreadTopicError(unread, hint);
};

/** Once the ready-made one is saved, some models write another one over it that nobody asked for. */
const requireNotReady = ({ readyKept }: AiHelperToolChannel, item: AiHelperItem): void => {
  if (readyKept.has(itemKey(item))) throw new ReadyMadeStaysError(`The ${item.kind} ${item.name} is the ready-made one, already done, and it stays. If nothing else is missing, answer the person.`);
};

/** What a model that writes its own forgets: the panel has one for that event. */
const readyHint = (channel: AiHelperToolChannel, what: 'action' | 'alert', tool: string, name: string, args: ToolArguments): string | undefined => {
  const eventKey = args.source === 'event' ? toEventKey('event', name) : undefined;
  if (!eventKey || !channel.readyMade.some((entry) => entry.event === eventKey && entry[what])) return undefined;
  requireNotReady(channel, { kind: what === 'alert' ? 'alert' : 'event', name: eventKey, source: eventSource('event', eventKey) });
  return !channel.saysOwn
    ? `there is a ready-made one for ${eventKey}, better than a new one: call ${tool} with only source, the name, and "ready":true. If the person asked for something else, read the topic ${what === 'alert' ? 'alerts' : 'events'} and then write it.`
    : undefined;
};

const distance = (one: string, other: string): number => {
  let row = Array.from({ length: other.length + 1 }, (_, index) => index);
  for (let i = 1; i <= one.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= other.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (one[i - 1] === other[j - 1] ? 0 : 1));
    row = next;
  }
  return row[other.length];
};

/** The only words of a text that are almost those. */
const nearestWords = (text: string, title: string): string | undefined => {
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  const length = title.split(/\s+/).length;
  const near = new Set(words.map((_, index) => words.slice(index, index + length).join(' '))
    .filter((candidate) => distance(candidate, title) <= Math.min(2, Math.floor(title.length / 3))));
  return near.size === 1 ? [...near][0] : undefined;
};

/** Another title is another reward, and what is saved for it never runs. */
const requireRewardTitle = async (channel: AiHelperToolChannel, title: string): Promise<string> => {
  const known = [
    channel.said,
    ...(await channel.repos.chatEvents.getChatEvents(channel.id)).map(({ eventKey }) => eventKey),
  ].map(normalizeReactionText).join('\n');
  const key = `reward/${title}`;
  if (` ${known.replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(` ${normalizeReactionText(title).replace(/[^\p{L}\p{N}]+/gu, ' ')} `) || channel.refused.has(key)) return title;
  // Copied with a letter wrong.
  const near = nearestWords(known, normalizeReactionText(title));
  if (near) return normalizeEventKey(near);
  channel.refused.add(key);
  throw new ToolArgumentError(`The person did not name a reward ${title}. Nothing was saved. Write its title exactly as they did, or ask them for it.`);
};

/** What was asked is already done: nothing is missing. */
class ReadyMadeStaysError extends Error {}

/** An alert that came before its command: it is kept, so the model does not have to write it twice. */
class EarlyAlertError extends Error {}

/** Longest answer of a tool, in characters: more would only spend tokens. */
const MAX_TOOL_ANSWER_LENGTH = 4000;

const ALERT_SECONDS = 8;
const ALERT_STYLE = { preset: 'outline', font: 'sans', size: 64, align: 'center', color: '#ffffff', background: '#000000cc', outline: '#000000' };
/** Where an own design goes: in the middle, with letters that can be read on a stream. */
const ALERT_PAGE_CSS = `* { box-sizing: border-box; }
html { overflow: hidden; }
body { margin: 0; height: 100vh; display: flex; align-items: safe center; justify-content: safe center; font: 32px sans-serif; }`;
/** Written here, never by the model: a long name or text must not be cut. */
const ALERT_FIT_JS = `// Makes the design smaller when it does not fit.
const page = document.documentElement;
const fit = Math.min(1, innerWidth / page.scrollWidth, innerHeight / page.scrollHeight);
if (fit < 1) Object.assign(document.body.style, { zoom: fit * 0.96, height: \`\${100 / (fit * 0.96)}vh\` });`;
const ARGUMENT = /\{([a-z]\w*)\}/g;
const VARIABLE = /\{([A-Z][A-Z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;
const UNKNOWN_KIND = 'kind must be command, reaction, event, timer, list, or alert.';

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const optionalText = (args: ToolArguments, name: string): string | undefined => {
  const value = args[name] ?? undefined;
  if (value !== undefined && typeof value !== 'string') throw new ToolArgumentError(`${name} must be text.`);
  return value;
};

const readText = (args: ToolArguments, name: string): string => {
  const value = optionalText(args, name)?.trim();
  if (!value) throw new ToolArgumentError(`${name} is required.`);
  return value;
};

const optionalTexts = (args: ToolArguments, name: string): string[] | undefined => {
  const value = args[name] ?? undefined;
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) throw new ToolArgumentError(`${name} must be a list of texts.`);
  return value as string[];
};

const optionalNumber = (args: ToolArguments, name: string): number | undefined => {
  const value = args[name] ?? undefined;
  if (value !== undefined && typeof value !== 'number') throw new ToolArgumentError(`${name} must be a number.`);
  return value;
};

const bareAlias = (alias: string): string => alias.trim().toLowerCase().replace(/^!/, '');

/** The command as it is, or as it will be when the person accepts it. */
const findCommand = ({ id, services, pending }: AiHelperToolChannel, alias: string): NewChatCommand | undefined => (
  services.commands.getCommand(id, alias) ?? pending.get(alias)
);

/** Models leave out the on of the event names. */
const toEventKey = (source: unknown, rawName: string): string => {
  const eventKey = normalizeEventKey(rawName);
  return source === 'event' && !eventKey.startsWith('on') ? `on${eventKey}` : eventKey;
};

const eventSource = (value: unknown, eventKey: string): ChatEventSourceType => {
  if (value === 'reward') return 'powerup';
  if (value !== 'event') throw new ToolArgumentError('source must be event or reward.');
  // The overlay's check: an event Twitch never sends would be saved and never run.
  normalizeOverlayTrigger({ sourceType: 'eventsub', eventKey });
  return 'eventsub';
};

type TextPiece = { text: string } | { variable: string };

/** A text with {VARIABLES} as the lines an overlay text stores. */
const toRichText = (text: string): TextPiece[][] => text.split(/\\n|\n/).map((line) => {
  const pieces: TextPiece[] = [];
  let last = 0;
  for (const match of line.matchAll(VARIABLE)) {
    if (match.index > last) pieces.push({ text: line.slice(last, match.index) });
    pieces.push({ variable: match[1] });
    last = match.index + match[0].length;
  }
  if (last < line.length) pieces.push({ text: line.slice(last) });
  return pieces;
});

const isSameTrigger = (trigger: OverlayTriggerRef, ref: OverlayTriggerRef): boolean => {
  if (trigger.sourceType === 'command') return ref.sourceType === 'command' && ref.commandId === trigger.commandId;
  if (trigger.sourceType === 'builtin') return ref.sourceType === 'builtin' && ref.command === trigger.command;
  return ref.sourceType === trigger.sourceType && ref.eventKey === trigger.eventKey;
};

/** The trigger of an alert: the command, event, or reward it names. A command that waits for the person has no `ref` yet. */
const findAlertTrigger = (channel: AiHelperToolChannel, givenSource: unknown, rawName: string): { ref?: OverlayTriggerRef; item: AiHelperItem; command?: NewChatCommand } => {
  const isCommand = () => !!findCommand(channel, bareAlias(rawName));
  const source = givenSource ?? (/^on[a-z]+$/i.test(rawName.trim()) ? 'event' : isCommand() ? 'command' : 'reward');
  if (source === 'command') {
    const alias = bareAlias(rawName);
    const saved = channel.services.commands.getCommand(channel.id, alias);
    const command = saved ?? findCommand(channel, alias);
    if (!command) throw new EarlyAlertError(`there is no command !${alias} yet`);
    return {
      ...(saved ? { ref: { sourceType: 'command', commandId: saved.id } } : {}),
      item: { kind: 'alert', name: command.aliases[0], source: 'command' },
      command,
    };
  }
  const eventKey = toEventKey(source, rawName);
  const sourceType = eventSource(source, eventKey);
  return { ref: { sourceType, eventKey }, item: { kind: 'alert', name: eventKey, source: sourceType } };
};

const findAlert = async (channel: AiHelperChannel, ref: OverlayTriggerRef): Promise<OverlayTrigger | undefined> => (
  (await channel.services.overlay.listTriggers(channel.id)).find((trigger) => isSameTrigger(trigger, ref))
);

/** Rejects links and accounts the model made up. */
const requireKnownLinks = ({ id, repos, broadcaster, said }: AiHelperToolChannel, text: string): void => {
  const commands = repos.chatCommands.getChatCommands(id, { includeSubcommands: true }).map(({ definition }) => definition.response);
  checkKnownLinks(text, [said, ...commands].join('\n'), broadcaster);
};

/** Saves something new now, or leaves the change for the person to accept. */
const saveOrAsk = async (channel: AiHelperToolChannel, { item, exists, detail, alwaysAsk = false, note = '', newLists = [], uses = [], command, save: saveItem }: {
  item: AiHelperItem;
  exists: boolean;
  detail: string;
  alwaysAsk?: boolean;
  /** Something else the model should know. */
  note?: string;
  /** Lists it uses that do not exist yet. */
  newLists?: string[];
  /** The commands it runs, or that show it. */
  uses?: Iterable<string>;
  /** The command it is. */
  command?: NewChatCommand;
  save: () => Promise<unknown>;
}): Promise<AiHelperToolOutcome> => {
  const result: AiHelperResult = { ...item, action: exists ? 'updated' : 'created' };
  const save = async () => {
    for (const list of newLists) await channel.services.lists.saveList(channel.id, list);
    await saveItem();
  };
  const needs = [...uses].map(bareAlias).filter((alias) => channel.pending.has(alias));
  if ((!exists || channel.created.has(itemKey(item))) && !alwaysAsk && !needs.length) {
    await save();
    return {
      answer: `Saved: ${item.kind} ${item.name}.${newLists.length ? ` Created too: list ${newLists.join(', ')}.` : ''}${note}`,
      result,
      also: newLists.map((name) => ({ kind: 'list', name, action: 'created' })),
    };
  }
  return {
    answer: `WAITING: ${item.kind} ${item.name} is right. It is ${exists ? 'changed' : 'saved'} when the person accepts ${
      needs.length && !exists ? `the command ${needs.join(', ')}` : 'it'
    } in the panel; until then it is not.${note}`,
    change: {
      item,
      change: exists ? 'replace' : 'create',
      detail,
      ...(exists ? {} : { command }),
      ...(needs.length ? { needs } : {}),
      apply: async () => {
        await save();
        return result;
      },
    },
  };
};

/**
 * What a template really does, so the model notices when that is not what it meant: the usual mistake is
 * a text that says something happened, and nothing that makes it happen.
 */
const effectsNote = ({ lists, reads, commands }: TemplateEffects): string => [
  ...[...lists].map(([list, functions]) => ` It changes the list ${list}${
    functions.size === 1 && functions.has(ADMIN_COMMANDS.ADD_LIST_ITEM) ? ': it adds items, and an item already there stays as it was' : ''
  }.`),
  commands.size ? ` It runs ${[...commands].join(', ')}.` : '',
  lists.size || commands.size ? '' : reads.size ? ` It shows the list ${[...reads].join(', ')} and changes nothing.` : ' It writes a text and changes nothing.',
].join('');

/** Unless there is a text for who already has one, each one written is kept. */
const readChanges = (args: ToolArguments, otherwise?: string): ListChange[] => parseListChanges(args.changes, validateChatListName)
  .map((change) => (!otherwise && isLostWhenRepeated(change) ? { ...change, key: '{TIMESTAMP}' } : change));

/** What a command, event, or timer writes, with what it does to the lists, as a template. */
const readTemplate = async ({ id, repos }: AiHelperToolChannel, args: ToolArguments, name: 'response' | 'action'): Promise<{ template?: string; otherwise?: string; newLists: string[]; increases?: string }> => {
  const text = optionalText(args, name)?.trim();
  const otherwise = optionalText(args, 'otherwise')?.trim();
  const changes = readChanges(args, otherwise);
  if (!changes.length) return { template: text && repairTemplate(text), otherwise: otherwise && repairTemplate(otherwise), newLists: [] };
  const lists = new Set((await repos.chatLists.getChatListDetails(id)).map((list) => list.name));
  return {
    template: writeListChanges(changes, repairTemplate(dropToolCalls(text ?? '')), otherwise && repairTemplate(otherwise)),
    newLists: [...new Set(changes.map(({ list }) => list))].filter((list) => !lists.has(list)),
    // The one thing the effects do not show, and the default is easy to leave by mistake.
    increases: changes.filter((change) => change.do === 'increase').map(({ list, key, by }) => ` It adds ${by} to ${key}${key.includes('{') ? '' : `, shown with {LIST.${list}.find(${key}).value}`}.`).join(''),
  };
};

const readAction = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<{ action: string; newLists: string[] }> => {
  const { template, newLists } = await readTemplate(channel, args, 'action');
  if (!template) throw new ToolArgumentError('action is required.');
  return { action: normalizeChatAction(channel.repos.chatCommands, channel.id, template), newLists };
};

const REQUEST_FIELDS = ['method', 'url', 'headers', 'body', 'error'];

/** The request of a command. What is missing or left over is said by its name. */
const readRequest = (request: unknown, response: string): ChatCommandRequest => {
  if (!isRecord(request)) throw new ToolArgumentError(`request must be an object with ${REQUEST_FIELDS.join(', ')}.`);
  const unknown = Object.keys(request).filter((name) => !REQUEST_FIELDS.includes(name));
  if (unknown.length) throw new ToolArgumentError(`request has no ${unknown.join(', ')}, only ${REQUEST_FIELDS.join(', ')}. The parameters go in the url.`);
  const error = optionalText(request, 'error')?.trim() || requestErrorFor(response);
  const headers = request.headers ?? {};
  if (!isRecord(headers)) throw new ToolArgumentError('request.headers must be an object.');
  // Models write an empty body for the GETs.
  const body = request.body === '' || (isRecord(request.body) && !Object.keys(request.body).length) ? undefined : request.body ?? undefined;
  // The use case checks the rest.
  return withTwitchHeaders({
    method: (optionalText(request, 'method') ?? 'GET').toUpperCase(),
    url: readText(request, 'url'),
    headers,
    ...(body === undefined ? {} : { body }),
    error,
  } as ChatCommandRequest);
};

/** What the other commands increase, as listChanges.ts writes it. */
const savedCounters = ({ id, repos }: AiHelperToolChannel, except: string[]): Array<{ list: string; key: string }> => (
  repos.chatCommands.getChatCommands(id, { includeSubcommands: true })
    .filter(({ aliases }) => !aliases.some((alias) => except.includes(bareAlias(alias))))
    .flatMap(({ definition }) => [...definition.response.matchAll(/\{updatelistitem=\((\w+), ((?:\{[^{}]*\}|[^{},])+), \{"value":\{math=/g)].map(([, list, key]) => ({ list, key })))
);

/** A counter, a list that is emptied, the winner that leaves it: not the item of who uses it, or of who they name. */
const isSharedChange = ({ do: action, key }: ListChange): boolean => action === 'empty' || (action === 'remove' && key.includes('{random')) || ((action === 'increase' || action === 'set') && !key.includes('{'));

/** Models write the song requests again as a list, though they are already made. Read, it is a list of songs for something else. */
const requireMusicRead = (channel: AiHelperToolChannel, lists: string[]): void => {
  if (lists.some((list) => /song|music|m[uú]sica|canci[oó]n|playlist/i.test(list))) requireTopics(channel, ['music']);
};

/** A new list for a giveaway: they are done in the panel, even when the model insists. The ones the channel has can still be changed. */
const isNewGiveawayList = async ({ id, repos }: AiHelperToolChannel, lists: string[]): Promise<boolean> => {
  const own = lists.filter((list) => /sorte|rifa|giveaway|raffle/i.test(list));
  if (!own.length) return false;
  const saved = new Set((await repos.chatLists.getChatListDetails(id)).map(({ name }) => name));
  return own.some((list) => !saved.has(list));
};
const GIVEAWAY_ANSWER: AiHelperToolOutcome = {
  answer: `NOT SAVED, and nothing else is needed: giveaways are not written with commands or lists. ${AI_HELPER_REFERENCE.giveaways}`, read: ['giveaways'], stays: true, page: 'giveaways',
};

const saveCommand = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  const { id, repos, services } = channel;
  const aliases = [...new Set((optionalTexts(args, 'aliases') ?? []).map(bareAlias))];
  if (!aliases.length) throw new ToolArgumentError('aliases needs at least one name.');
  const owners = aliases.flatMap((alias) => services.commands.getCommand(id, alias) ?? []);
  const saved: ChatCommand | undefined = owners[0];
  // One that waits for the person can be corrected too.
  const existing = saved ?? aliases.flatMap((alias) => channel.pending.get(alias) ?? [])[0];
  if (owners.some((command) => command.id !== saved?.id)) throw new ToolArgumentError('Those aliases belong to different commands.');

  const { template, otherwise, newLists, increases = '' } = await readTemplate(channel, args, 'response');
  const twitch = template === undefined ? undefined : writeTwitchFacts(template, otherwise);
  const response = twitch?.response ?? template ?? existing?.definition.response;
  if (response === undefined) throw new ToolArgumentError('response is required.');
  if (args.request && !twitch) requireTopics(channel, ['requests']);
  const earlierRequest = existing?.definition.request;
  // Told a text that does not show the answer, it no longer asks for anything.
  const isLeftOver = earlierRequest?.method === 'GET' && template !== undefined && !template.includes('{ENDPOINT_RESPONSE');
  const request = twitch?.request ?? (args.request ? readRequest(args.request, response) : isLeftOver ? undefined : earlierRequest);
  const cooldownSeconds = optionalNumber(args, 'cooldownSeconds') ?? existing?.definition.cooldownSeconds;
  const optionalArguments = optionalTexts(args, 'optionalArguments') ?? existing?.definition.optionalArguments;
  const argumentSeparator = optionalText(args, 'argumentSeparator') ?? existing?.definition.argumentSeparator;
  const changes = readChanges(args, otherwise);
  requireMusicRead(channel, changes.map(({ list }) => list));
  if (await isNewGiveawayList(channel, changes.map(({ list }) => list))) return GIVEAWAY_ANSWER;
  const givenRoles = optionalTexts(args, 'allowedRoles') ?? existing?.allowedRoles;
  // One thing for the whole channel, and nobody said who: anyone could spoil it.
  const changesShared = changes.some(isSharedChange);
  const rolesKey = `roles/${aliases[0]}`;
  // Models write the default too. Sent twice, it is what they mean.
  const isShared = changesShared && !existing && (!givenRoles || (givenRoles.includes(UserRole.BASIC) && !channel.saysEveryone && !channel.refused.has(rolesKey)));
  if (isShared) channel.refused.add(rolesKey);
  const counters = [...changes.filter(({ do: action }) => action === 'increase'), ...savedCounters(channel, aliases)];
  const counter = counters.find(({ list }) => response.replace(/\s/g, '').includes(`{count=({LIST.${list}.`));
  if (counter) {
    throw new ToolArgumentError(`count says how many items ${counter.list} has, not the number of one. The number is {LIST.${counter.list}.find(${counter.key}).value}${
      counter.key.includes('{') ? ', of that person. For a single total, first save the command that increases it again, with a fixed word as key' : ''
    }. Nothing was saved.`);
  }
  const command = {
    // Changing a command never takes aliases away: models tend to send only the one they were told.
    aliases: [...new Set([...(existing?.aliases ?? []), ...aliases])],
    definition: {
      response,
      ...(request ? { request } : {}),
      ...(cooldownSeconds === undefined ? {} : { cooldownSeconds }),
      ...(optionalArguments ? { optionalArguments } : {}),
      ...(argumentSeparator ? { argumentSeparator } : {}),
    } as ChatCommandDefinition,
    description: optionalText(args, 'description') ?? existing?.description ?? '',
    allowedRoles: isShared ? [UserRole.MOD] : givenRoles,
    isSubcommand: typeof args.isSubcommand === 'boolean' ? args.isSubcommand : existing?.isSubcommand ?? false,
  };
  // Checked now: the model can fix a mistake, the person who accepts it could not.
  services.commands.checkCommand(command);
  const effects = await checkCommandTemplates({ channelId: id, repos, newLists }, command);
  requireKnownLinks(channel, response);
  // Saved before this one, when nobody could know that the list has numbers.
  const wrongTotals = repos.chatCommands.getChatCommands(id, { includeSubcommands: true })
    .filter(({ aliases: [alias], definition }) => !aliases.includes(bareAlias(alias)) && changes.some(({ do: action, list }) => action === 'increase' && definition.response.replace(/\s/g, '').includes(`{count=({LIST.${list}.`)))
    .map(({ aliases: [alias] }) => bareAlias(alias));
  const argumentNames = getChatCommandArgumentNames(command.definition);
  const account = argumentNames.find(isAccountName);
  if (account && !request) throw new MissingFactError(`{${account}} is something the viewer would have to type. Nothing was saved. If it is the person's account, ask them for it and wait for their answer.`);

  const outcome = await saveOrAsk(channel, {
    item: { kind: 'command', name: command.aliases[0] },
    exists: !!saved,
    detail: request ? `${request.method} ${request.url}\n${response}` : response,
    // The requests written here only read Twitch; the others go where the model says.
    // One the command already had was accepted with it, or is ready-made.
    alwaysAsk: !!request && !twitch && !(saved && request === earlierRequest),
    newLists,
    note: `${request ? '' : effectsNote(effects)}${increases}${wrongTotals.length ? ` But !${wrongTotals.join(', !')} shows how many items that list has, not the number: save it again.` : ''}${isShared ? ' Only the streamer and the moderators use it, because it changes something of the whole channel: tell the person. (For you: if it is for everyone, send it again with allowedRoles ["BASIC"].)' : ''}${
      changes.some(isLostWhenRepeated) ? ' Each person has only one there.' : ''
    }${
      twitch?.mayBeVoid ? ' (For you: it has nothing to show when that is void. If it matters, send it again with otherwise.)' : ''
    }${argumentNames.length ? ` Who uses it must type: ${argumentNames.join(' / ')}.` : ''}`,
    uses: effects.commands,
    command: { ...command, allowedRoles: (command.allowedRoles ?? [UserRole.BASIC]) as UserRole[] },
    save: () => (saved
      // What it posts in Discord is not the helper's to change.
      ? services.commands.updateCommand(id, saved.aliases[0], { ...command, definition: { ...command.definition, discord: saved.definition.discord } })
      : services.commands.addCommand(id, command.aliases, command.definition, command.description, command.allowedRoles, command.isSubcommand)),
  });
  return { ...outcome, corrected: isShared && !!givenRoles };
};

/** What the panel has ready for an event, when the model chose it. Undefined when it writes its own. */
const readReadyMade = <K extends 'action' | 'alert'>(channel: AiHelperToolChannel, args: ToolArguments, what: K, name: unknown): NonNullable<AiHelperReadyMade[K]> | undefined => {
  if (args.ready !== true) return undefined;
  const eventKey = toEventKey('event', String(name));
  const found = args.source === 'event' ? channel.readyMade.find(({ event }) => event === eventKey)?.[what] : undefined;
  if (found && channel.saysOwn && ['action', 'text', 'html'].some((field) => optionalText(args, field)?.trim())) {
    throw new ToolArgumentError('The ready-made one has its own text. To use the one the person said, send it without ready.');
  }
  if (!found) throw new ToolArgumentError(`There is nothing ready-made for that here: send it without ready, with its ${what === 'action' ? 'action' : 'text'}.`);
  return found;
};

const saveEvent = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  const ready = readReadyMade(channel, args, 'action', args.event);
  // A reward needs nothing of it: its title, and a text.
  if (!ready && args.source !== 'reward') requireTopics(channel, ['events'], readyHint(channel, 'action', 'save_event', readText(args, 'event'), args));
  const { id, repos, services } = channel;
  const writtenKey = toEventKey(args.source, readText(args, 'event'));
  const sourceType = eventSource(args.source, writtenKey);
  const eventKey = sourceType === 'powerup' ? await requireRewardTitle(channel, writtenKey) : writtenKey;
  if (!ready) requireNotReady(channel, { kind: 'event', name: eventKey, source: sourceType });
  const { action, newLists } = ready ? { action: normalizeChatAction(repos.chatCommands, id, ready), newLists: [] } : await readAction(channel, args);
  const effects = await checkActionTemplate({ channelId: id, repos, newLists }, 'event', action, eventKey);
  if (!ready) requireKnownLinks(channel, action);
  const existing = (await repos.chatEvents.getChatEvents(id)).find((event) => event.sourceType === sourceType && event.eventKey === eventKey);
  const description = optionalText(args, 'description') ?? existing?.description;
  const outcome = await saveOrAsk(channel, {
    item: { kind: 'event', name: eventKey, source: sourceType },
    exists: !!existing,
    detail: action,
    note: effectsNote(effects),
    newLists,
    uses: effects.commands,
    save: () => services.events.addEvent(id, sourceType, eventKey, action, description),
  });
  return { ...outcome, ready: !!ready };
};

/** A reaction by any of its phrases. */
const findReaction = async ({ id, repos }: AiHelperChannel, phrases: string[]): Promise<ChatReaction | undefined> => {
  const wanted = new Set(phrases.map(normalizeReactionText));
  return (await repos.chatReactions.getChatReactions(id)).find((reaction) => reaction.phrases.some((phrase) => wanted.has(normalizeReactionText(phrase))));
};

const saveReaction = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  const { id, repos, services } = channel;
  const phrases = normalizeReactionPhrases(optionalTexts(args, 'phrases') ?? []);
  const { action, newLists } = await readAction(channel, args);
  const effects = await checkActionTemplate({ channelId: id, repos, newLists }, 'reaction', action);
  requireKnownLinks(channel, action);
  const existing = await findReaction(channel, phrases);
  const reaction = {
    phrases: existing ? [...existing.phrases, ...phrases.filter((phrase) => !existing.phrases.some((other) => normalizeReactionText(other) === normalizeReactionText(phrase)))] : phrases,
    action,
    description: optionalText(args, 'description') ?? existing?.description,
    cooldownSeconds: optionalNumber(args, 'cooldownSeconds') ?? existing?.cooldownSeconds,
  };
  return saveOrAsk(channel, {
    item: { kind: 'reaction', name: reaction.phrases[0] },
    exists: !!existing,
    detail: `${reaction.phrases.join(' / ')}\n${action}`,
    note: `${effectsNote(effects)} It answers the messages that start with that, not those that have it in the middle.`,
    newLists,
    uses: effects.commands,
    save: () => (existing ? services.reactions.updateReaction(id, existing.id, reaction) : services.reactions.addReaction(id, reaction)),
  });
};

const saveTimer = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  const { id, repos, services } = channel;
  const name = normalizeChatTimerName(readText(args, 'name'));
  const minutes = parseChatTimerMinutes(optionalNumber(args, 'minutes') ?? '');
  const { action, newLists } = await readAction(channel, args);
  const effects = await checkActionTemplate({ channelId: id, repos, newLists }, 'timer', action);
  requireKnownLinks(channel, action);
  const existing = (await repos.chatTimers.getChatTimers(id)).find((timer) => timer.name === name);
  const description = optionalText(args, 'description') ?? existing?.description;
  return saveOrAsk(channel, {
    item: { kind: 'timer', name },
    exists: !!existing,
    detail: `${minutes} min\n${action}`,
    note: effectsNote(effects),
    newLists,
    uses: effects.commands,
    save: () => services.timers.addTimer(id, name, minutes, action, description),
  });
};

const saveList = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  requireMusicRead(channel, [readText(args, 'name')]);
  if (await isNewGiveawayList(channel, [readText(args, 'name')])) return GIVEAWAY_ANSWER;
  const { id, repos, services } = channel;
  const name = validateChatListName(readText(args, 'name'));
  const rawItems = args.items ?? [];
  if (!Array.isArray(rawItems)) throw new ToolArgumentError('items must be a list.');
  const items = rawItems.map((item) => normalizeChatListItem(typeof item === 'string' ? { key: item, value: item } : item));
  const empty = items.find(({ value }) => value === '');
  if (empty) throw new ToolArgumentError(`${String(empty.key)} has an empty value. If the person did not give it, ask them for it.`);
  const gap = items.flatMap((item) => Object.values(item).map(String)).find((value) => /\{[A-Za-z][\w.]*\}/.test(value));
  if (gap) throw new MissingFactError(`An item is saved as it is written: ${gap} would not be replaced. Nothing was saved. If only the person knows it, ask them for it and wait for their answer.`);
  requireKnownLinks(channel, items.flatMap((item) => Object.values(item).map(String)).join('\n'));
  // 0 is how models say never.
  const minutes = optionalNumber(args, 'expireAfterMinutes') || undefined;
  const onExpire = minutes === undefined && args.expireAfterMinutes === 0 ? undefined : repairTemplate(optionalText(args, 'onExpire')?.trim() ?? '');
  if (onExpire && minutes === undefined) throw new ToolArgumentError('onExpire needs expireAfterMinutes.');
  if (onExpire) await checkActionTemplate({ channelId: id, repos }, 'expiration', onExpire);
  return saveOrAsk(channel, {
    item: { kind: 'list', name },
    exists: (await repos.chatLists.getChatListDetails(id)).some((list) => list.name === name),
    detail: [
      ...items.map(({ key, value }) => (key === value ? String(key) : `${String(key)}: ${String(value)}`)),
      ...(minutes === undefined ? [] : [`${minutes} min ${onExpire ?? ''}`.trim()]),
    ].join('\n'),
    save: async () => {
      await services.lists.saveList(id, name, minutes === undefined ? {} : { expiration: { minutes, ...(onExpire ? { action: onExpire } : {}) } });
      for (const item of items) await services.lists.addItem(id, name, item);
    },
  });
};

/** Models write the styles inside the html. */
const splitDesign = (written: string, css: string): { html: string; css: string } => {
  const styles = [...written.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(([, style]) => style.trim());
  return { html: written.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '').trim(), css: [css, ...styles].filter(Boolean).join('\n') };
};

/** An alert as the panel makes it. */
const saveReadyAlert = async (channel: AiHelperToolChannel, args: ToolArguments, { elements, cooldownSeconds, queued }: NonNullable<AiHelperReadyMade['alert']>): Promise<AiHelperToolOutcome> => {
  const { ref, item } = findAlertTrigger(channel, 'event', readText(args, 'name'));
  // Checked now: the person who accepts it could not fix it.
  normalizeOverlayElements(elements);
  const existing = ref && await findAlert(channel, ref);
  return saveOrAsk(channel, {
    item,
    exists: !!existing?.elements.length,
    detail: '',
    save: async () => ref && channel.services.overlay.saveTrigger(channel.id, ref, true, elements, cooldownSeconds, queued),
  });
};

const saveAlert = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  const ready = readReadyMade(channel, args, 'alert', args.name);
  if (ready) return { ...await saveReadyAlert(channel, args, ready), ready: true };
  const isReward = args.source === 'reward';
  requireTopics(channel, ['alerts', ...(args.source === 'command' || isReward ? [] : ['events' as const])], readyHint(channel, 'alert', 'save_alert', readText(args, 'name'), args));
  const { id, services } = channel;
  // Models also write the design in text.
  const design = optionalText(args, 'html')?.trim() || [optionalText(args, 'text')?.trim()].find((text) => text && /<\/\w+>/.test(text));
  // An argument of the command is {name} there and {DATA.name} here.
  const { html, css } = splitDesign((design ?? '').replace(ARGUMENT, '{DATA.$1}'), optionalText(args, 'css')?.trim() ?? '');
  const written = html || readText(args, 'text').replace(ARGUMENT, '{DATA.$1}');
  const text = readTwitchFacts(written);
  if (!html && channel.wantsMotion && args.hidden !== true && !channel.refused.has(readText(args, 'name'))) {
    channel.refused.add(readText(args, 'name'));
    throw new ToolArgumentError('The person asked for movement, and a text is still. Send html and css instead of text, with animations of css.');
  }
  if (/<script\b|\son\w+\s*=|javascript:/i.test(text)) throw new ToolArgumentError('html cannot have scripts: animate it with css.');
  // A quote inside another cuts it, and what is left shows nothing.
  if (html && (!html.replace(/<[^>]*(?:>|$)/g, '').trim() || /<[^>]*$/.test(html))) {
    throw new ToolArgumentError('html is cut or has no text. Write it whole, with its closing tags and what it shows, with single quotes in its attributes.');
  }
  const name = readText(args, 'name');
  // What does not depend on the command, before saying that it is not there.
  checkAlertText(text);
  // Not the styles: an @ there is of css.
  requireKnownLinks(channel, text.replace(/<style\b[\s\S]*|@(?:keyframes|media|supports|import|font-face|layer)\b/gi, ' '));
  const found = findAlertTrigger(channel, args.source, name);
  const { ref, item, command } = found.item.source === 'powerup' ? findAlertTrigger(channel, 'reward', await requireRewardTitle(channel, found.item.name)) : found;
  requireNotReady(channel, item);
  requireShownFacts(written, command?.definition);
  checkAlertText(text, { eventKey: ref && 'eventKey' in ref ? ref.eventKey : undefined, command: command?.definition });
  const { width, height } = await services.overlay.getSettings(id);
  const hidden = args.hidden === true;
  const layout = { x: Math.round(width / 8), y: Math.round(height / 10), width: Math.round(width * 0.75), height: Math.round(height / (html ? 2 : 4)) };
  const element = {
    type: html ? 'html' : 'text',
    durationSeconds: optionalNumber(args, 'seconds') ?? ALERT_SECONDS,
    config: html ? { layout, html: text, css: `${ALERT_PAGE_CSS}\n${css}`.trim(), js: ALERT_FIT_JS } : {
      layout,
      content: toRichText(text),
      style: {
        ...ALERT_STYLE,
        preset: optionalText(args, 'style') ?? ALERT_STYLE.preset,
        size: optionalNumber(args, 'size') ?? ALERT_STYLE.size,
        color: optionalText(args, 'color') ?? ALERT_STYLE.color,
      },
      visible: !hidden,
      tts: hidden || args.speak === true,
    },
  };
  normalizeOverlayElementContent(element, false);
  const existing = ref && await findAlert(channel, ref);
  const cooldown = normalizeOverlayCooldown(optionalNumber(args, 'cooldownSeconds') ?? existing?.cooldownSeconds ?? 0);
  return saveOrAsk(channel, {
    item,
    exists: !!existing?.elements.length,
    detail: text,
    note: html ? '' : hidden ? ' It is only read aloud: nothing is seen.' : ` It is a still text${args.speak === true ? ', read aloud' : ', without sound'}. (For you: for movement or effects, send it again with html and css.)`,
    uses: ref ? [] : [item.name],
    save: () => {
      const trigger = ref ?? findAlertTrigger(channel, 'command', item.name).ref;
      if (!trigger) throw new ToolArgumentError(`There is no command !${item.name}.`);
      return services.overlay.saveTrigger(id, trigger, true, [element], cooldown, existing?.queued);
    },
  });
};

const removeItem = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  const { id, repos, services } = channel;
  const rawName = readText(args, 'name');
  const ask = (exists: boolean, item: AiHelperItem, remove: () => Promise<unknown>): AiHelperToolOutcome => {
    if (!exists) throw new ToolArgumentError(`There is no ${item.kind} ${item.name}.`);
    return {
      answer: `WAITING: ${item.kind} ${item.name} is not removed until the person accepts it in the panel.`,
      change: {
        item,
        change: 'remove',
        apply: async () => {
          await remove();
          return { ...item, action: 'removed' };
        },
      },
    };
  };
  switch (args.kind) {
  case 'command': {
    const command = services.commands.getCommand(id, bareAlias(rawName));
    // Removing its last alias removes the command.
    return ask(!!command, { kind: 'command', name: command?.aliases[0] ?? bareAlias(rawName) }, async () => {
      for (const alias of command?.aliases ?? []) await services.commands.removeCommand(id, alias);
    });
  }
  case 'reaction': {
    const reaction = await findReaction(channel, [rawName]);
    return ask(!!reaction, { kind: 'reaction', name: reaction?.phrases[0] ?? rawName }, async () => reaction && services.reactions.removeReaction(id, reaction.id));
  }
  case 'event': {
    const eventKey = toEventKey(args.source, rawName);
    const sourceType = args.source === undefined ? undefined : eventSource(args.source, eventKey);
    const event = (await repos.chatEvents.getChatEvents(id)).find((entry) => (
      entry.eventKey === eventKey && (!sourceType || entry.sourceType === sourceType)
    ));
    const source = event?.sourceType ?? 'eventsub';
    return ask(!!event, { kind: 'event', name: eventKey, source }, () => services.events.removeEvent(id, source, eventKey));
  }
  case 'timer': {
    const name = normalizeChatTimerName(rawName);
    const exists = (await repos.chatTimers.getChatTimers(id)).some((timer) => timer.name === name);
    return ask(exists, { kind: 'timer', name }, () => services.timers.removeTimer(id, name));
  }
  case 'list': {
    const name = validateChatListName(rawName);
    const exists = (await repos.chatLists.getChatListDetails(id)).some((list) => list.name === name);
    return ask(exists, { kind: 'list', name }, () => services.lists.removeList(id, name));
  }
  case 'alert': {
    const { ref, item } = findAlertTrigger(channel, args.source, rawName);
    return ask(!!ref && !!await findAlert(channel, ref), item, async () => ref && services.overlay.removeTrigger(id, ref));
  }
  default:
    throw new ToolArgumentError(UNKNOWN_KIND);
  }
};

/** The trigger of an alert, in the words save_alert and remove take. */
const alertName = ({ id, repos }: AiHelperChannel, trigger: OverlayTrigger): string => {
  switch (trigger.sourceType) {
  case 'command': return `command ${repos.chatCommands.getChatCommands(id, { includeSubcommands: true }).find((command) => command.id === trigger.commandId)?.aliases[0]}`;
  case 'builtin': return `built-in ${trigger.command}`;
  default: return `${trigger.sourceType === 'powerup' ? 'reward' : 'event'} ${trigger.eventKey}`;
  }
};

/**
 * What the channel has. The items of a list stay out (only how many, and their fields): viewers write
 * them, and what the model reads could pass for instructions.
 */
const readChannel = async (channel: AiHelperChannel, args: ToolArguments): Promise<unknown> => {
  const { id, repos, services } = channel;
  const name = optionalText(args, 'name')?.trim().toLowerCase();
  const pick = <T>(entries: T[], nameOf: (entry: T) => string, whole: (entry: T) => unknown = (entry) => entry): unknown => {
    if (!name) return entries.map(nameOf);
    const found = entries.filter((entry) => nameOf(entry).split(' ').includes(name) || nameOf(entry) === name);
    return found.length ? found.map(whole) : `There is no ${String(args.kind)} ${name}.`;
  };
  switch (args.kind) {
  case 'command': {
    const commands = repos.chatCommands.getChatCommands(id, { includeSubcommands: true });
    if (!name) return commands.map(({ aliases, description }) => `${aliases.join(',')}${description ? `: ${description}` : ''}`);
    const command = commands.find(({ aliases }) => aliases.includes(bareAlias(name)));
    if (!command) return `There is no command ${name}.`;
    const { aliases, definition, description, allowedRoles, isSubcommand } = command;
    return { aliases, ...definition, description, allowedRoles, isSubcommand };
  }
  case 'reaction': {
    const reactions = await repos.chatReactions.getChatReactions(id);
    if (!name) return reactions.map(({ phrases }) => phrases.join(' / '));
    return await findReaction(channel, [name]) ?? `There is no reaction ${name}.`;
  }
  case 'event':
    return pick(await repos.chatEvents.getChatEvents(id), ({ eventKey }) => eventKey);
  case 'timer':
    return pick(await repos.chatTimers.getChatTimers(id), (timer) => timer.name);
  case 'list':
    return pick(await repos.chatLists.getChatListDetails(id), (list) => list.name, ({ items, ...list }) => ({
      ...list, items: items.length, fields: [...new Set(items.flatMap(Object.keys))],
    }));
  case 'alert':
    return pick(await services.overlay.listTriggers(id), (trigger) => alertName(channel, trigger), ({ enabled, cooldownSeconds, elements }) => ({
      enabled,
      cooldownSeconds,
      elements: elements.map(({ type, durationSeconds, config }) => ({
        type, durationSeconds, ...(type === 'text' ? { content: config.content, style: config.style } : {}),
      })),
    }));
  default:
    throw new ToolArgumentError(UNKNOWN_KIND);
  }
};

/** How the music of the channel is, for the topic about it. Not its songs: viewers ask for them, and a title could pass for instructions. */
const describeMusic = async ({ id, services }: AiHelperChannel): Promise<string> => {
  const { music } = services;
  const { enabled, separateSource, userLimit, queueLimit, maxDurationSeconds, playlistOnly, cooldownSeconds } = await music.getSettings(id);
  const commands = await music.getCommands(id);
  const shortcuts = await music.getShortcuts(id);
  const off = [...commands.filter((command) => !command.enabled).map(({ name }) => `!songs ${name}`), ...shortcuts.filter((shortcut) => !shortcut.enabled).map(({ name }) => `!${name}`)];
  const taken = [...(music.isNameTaken(id) ? ['songs'] : []), ...shortcuts.filter((shortcut) => shortcut.taken).map(({ name }) => name)];
  return `Now, in this channel: ${JSON.stringify({
    music: enabled ? 'on' : 'off', separateSource, songsPerPerson: userLimit, songsInQueue: queueLimit, longestSongSeconds: maxDurationSeconds, playlistOnly, cooldownSeconds,
    searchByName: await music.hasProviderKey(id, 'youtube'), off, takenByACommand: taken,
  })}`;
};

const parseArguments = (raw: string): ToolArguments => {
  try {
    const parsed: unknown = JSON.parse(raw || '{}');
    if (isRecord(parsed)) return parsed;
  } catch {
    // Answered below.
  }
  throw new ToolArgumentError('The arguments must be a JSON object.');
};

/** Errors that say what is wrong with what was asked; any other is a failure of ours. */
export const isExplainedError = (error: unknown): error is Error => (
  error instanceof ToolArgumentError || error instanceof ListChangeError || error instanceof TemplateCheckError || error instanceof ChatCommandError || error instanceof ChatEventError || error instanceof ChatReactionError
  || error instanceof ChatTimerError || error instanceof OverlayError
);

const toAnswer = (value: unknown): string => {
  const answer = typeof value === 'string' ? value : JSON.stringify(value);
  return answer.length > MAX_TOOL_ANSWER_LENGTH ? `${answer.slice(0, MAX_TOOL_ANSWER_LENGTH)}... (cut)` : answer;
};

const run = async (channel: AiHelperToolChannel, name: string, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  switch (name) {
  case 'read_reference': {
    const topic = AI_HELPER_TOPICS.find((option): option is AiHelperTopic => option === args.topic);
    if (!topic) throw new ToolArgumentError(`topic must be one of ${AI_HELPER_TOPICS.join(', ')}.`);
    const answer = channel.known.has(topic) ? `You already read ${topic}, above: use it.` : AI_HELPER_REFERENCE[topic];
    return { answer: topic === 'music' ? `${answer}\n${await describeMusic(channel)}` : answer, read: [topic] };
  }
  case 'read_channel': return { answer: toAnswer(await readChannel(channel, args)) };
  case 'save_command': return saveCommand(channel, args);
  case 'save_reaction': return saveReaction(channel, args);
  case 'save_event': return saveEvent(channel, args);
  case 'save_timer': return saveTimer(channel, args);
  case 'save_list': return saveList(channel, args);
  case 'save_alert': return saveAlert(channel, args);
  case 'remove': return removeItem(channel, args);
  default: throw new ToolArgumentError(`There is no tool ${name}.`);
  }
};

/** The channel with the commands that wait for the person, so what uses them can be checked. */
const withPending = (channel: AiHelperToolChannel): AiHelperToolChannel => {
  const { id: channelId, repos, pending } = channel;
  if (!pending.size) return channel;
  const { chatCommands } = repos;
  const asStored = (command: NewChatCommand): ChatCommand => ({ ...command, id: 0, channelId, counter: 0 });
  return {
    ...channel,
    repos: {
      ...repos,
      chatCommands: {
        ...chatCommands,
        getChatCommand: (id, alias) => {
          const waiting = pending.get(bareAlias(alias));
          return chatCommands.getChatCommand(id, alias) ?? (waiting && asStored(waiting));
        },
        getChatCommands: (id, options) => [...chatCommands.getChatCommands(id, options), ...[...new Set(pending.values())].map(asStored)],
      },
    },
  };
};

/** Runs a tool the model asked for. What is wrong with the request goes back to the model. */
export const runAiHelperTool = async (channel: AiHelperToolChannel, name: string, rawArguments: string): Promise<AiHelperToolOutcome> => {
  try {
    return await run(withPending(channel), name, parseArguments(rawArguments));
  } catch (error) {
    if (error instanceof EarlyAlertError) {
      return name === 'save_alert'
        ? { answer: `KEPT: ${error.message}. The alert is right, and it is saved by itself with that command: do not send it again, save the command.`, early: true }
        : { answer: `ERROR: ${error.message}.` };
    }
    if (error instanceof ReadyMadeStaysError) return { answer: error.message, stays: true };
    if (error instanceof UnknownValueError) {
      return { answer: `ERROR: ${error.message} From Twitch, in save_command there are: ${TWITCH_FACTS_TEXT}. What a website knows needs a request: the topic requests.` };
    }
    if (error instanceof RequestInTemplateError && !channel.known.has('requests')) {
      return { answer: `ERROR: ${error.message}\n${AI_HELPER_REFERENCE.requests}`, read: ['requests'] };
    }
    if (error instanceof UnreadTopicError && error.hint) return { answer: `NOT SAVED: ${error.hint}` };
    if (error instanceof UnreadTopicError) {
      const reference = error.topics.map((topic) => AI_HELPER_REFERENCE[topic]).join('\n\n');
      return { answer: `NOT SAVED: you had not read how this works. Read it and send it again, written with what it says.\n${reference}`, read: error.topics };
    }
    if (isExplainedError(error)) return { answer: `ERROR: ${error.message}${/^Command !\S+ not found/.test(error.message) ? ' The bot needs no command to speak: write the text itself.' : ''}`, asks: error instanceof MissingFactError };
    throw error;
  }
};
