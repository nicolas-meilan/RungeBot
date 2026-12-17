import type { ChatEventSourceType } from '../../configuration/chatEvents';
import { ADMIN_COMMANDS } from '../../configuration/builtinCommands';
import { ChatCommandError, type ChatCommand } from '../../domain/commands';
import { ChatEventError } from '../../domain/events';
import { ChatTimerError } from '../../domain/timers';
import { OverlayError, type OverlayTrigger, type OverlayTriggerRef } from '../../domain/overlay';
import type { Repositories } from '../../domain/ports';
import type { Services } from '../../useCases';
import { normalizeChatAction } from '../../useCases/chatActions';
import { normalizeEventKey } from '../../useCases/events';
import { normalizeChatListItem, validateChatListName } from '../../useCases/lists';
import { normalizeOverlayCooldown, normalizeOverlayElementContent, normalizeOverlayTrigger } from '../../useCases/overlay';
import { normalizeChatTimerName, parseChatTimerMinutes } from '../../useCases/timers';
import { getChatCommandArgumentNames, type ChatCommandDefinition } from '../chatCommandExecutor';
import { AI_HELPER_REFERENCE, AI_HELPER_TOPICS, type AiHelperTopic } from './prompt';
import { checkActionTemplate, checkAlertText, checkCommandTemplates, checkKnownLinks, MissingFactError, TemplateCheckError, type TemplateEffects } from './templateCheck';
import { ListChangeError, parseListChanges, writeListChanges } from './listChanges';
import { repairTemplate } from './templateRepair';
import type { AiHelperItem, AiHelperResult } from './types';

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
}

export interface AiHelperChange {
  item: AiHelperItem;
  change: 'create' | 'replace' | 'remove';
  detail?: string;
  apply: () => Promise<AiHelperResult>;
}

/** What a tool answers to the model, and what the panel shows of it. */
export interface AiHelperToolOutcome {
  /** For the model. */
  answer: string;
  result?: AiHelperResult;
  /** What had to be created for it. */
  also?: AiHelperResult[];
  /** Not saved until the person answers a question. */
  asks?: boolean;
  /** Waits for the person. */
  change?: AiHelperChange;
  /** The topics this answer has. */
  read?: AiHelperTopic[];
}

export const itemKey = ({ kind, name, source }: AiHelperItem): string => `${kind}/${source ?? ''}/${name}`;

type ToolArguments = Record<string, unknown>;

/** The model asked for something that makes no sense: the message goes back to it. */
class ToolArgumentError extends Error {}

/** The model writes about something it did not read: it gets the text instead, and nothing is saved. */
class UnreadTopicError extends Error {
  constructor(readonly topics: AiHelperTopic[]) {
    super(topics.join(', '));
  }
}

/** A model that guesses gets it wrong, and what it makes up may even be saved: it has to read first. */
const requireTopics = ({ known }: AiHelperToolChannel, ...topics: AiHelperTopic[]): void => {
  const unread = topics.filter((topic) => !known.has(topic));
  if (unread.length) throw new UnreadTopicError(unread);
};

/** Longest answer of a tool, in characters: more would only spend tokens. */
const MAX_TOOL_ANSWER_LENGTH = 4000;

const ALERT_SECONDS = 8;
const ALERT_STYLE = { preset: 'outline', font: 'sans', size: 64, align: 'center', color: '#ffffff', background: '#000000cc', outline: '#000000' };
const VARIABLE = /\{([A-Z][A-Z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;
const UNKNOWN_KIND = 'kind must be command, event, timer, list, or alert.';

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

/** The trigger of an alert: the command, event, or reward it names. */
const findAlertTrigger = (channel: AiHelperChannel, givenSource: unknown, rawName: string): { ref: OverlayTriggerRef; item: AiHelperItem } => {
  const isCommand = () => !!channel.services.commands.getCommand(channel.id, bareAlias(rawName));
  const source = givenSource ?? (/^on[a-z]+$/i.test(rawName.trim()) ? 'event' : isCommand() ? 'command' : 'reward');
  if (source === 'command') {
    const alias = bareAlias(rawName);
    const command = channel.services.commands.getCommand(channel.id, alias);
    if (!command) throw new ToolArgumentError(`Command !${alias} does not exist.`);
    return { ref: { sourceType: 'command', commandId: command.id }, item: { kind: 'alert', name: command.aliases[0], source: 'command' } };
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
const saveOrAsk = async (channel: AiHelperToolChannel, { item, exists, detail, alwaysAsk = false, note = '', newLists = [], save: saveItem }: {
  item: AiHelperItem;
  exists: boolean;
  detail: string;
  alwaysAsk?: boolean;
  /** Something else the model should know. */
  note?: string;
  /** Lists it uses that do not exist yet. */
  newLists?: string[];
  save: () => Promise<unknown>;
}): Promise<AiHelperToolOutcome> => {
  const result: AiHelperResult = { ...item, action: exists ? 'updated' : 'created' };
  const save = async () => {
    for (const list of newLists) await channel.services.lists.saveList(channel.id, list);
    await saveItem();
  };
  if ((!exists || channel.created.has(itemKey(item))) && !alwaysAsk) {
    await save();
    return {
      answer: `Saved: ${item.kind} ${item.name}.${newLists.length ? ` Created too: list ${newLists.join(', ')}.` : ''}${note}`,
      result,
      also: newLists.map((name) => ({ kind: 'list', name, action: 'created' })),
    };
  }
  return {
    answer: `WAITING: ${item.kind} ${item.name} is not ${exists ? 'changed' : 'saved'} until the person accepts it in the panel.${note}`,
    change: {
      item,
      change: exists ? 'replace' : 'create',
      detail,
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

/** What a command, event, or timer writes, with what it does to the lists, as a template. */
const readTemplate = async ({ id, repos }: AiHelperToolChannel, args: ToolArguments, name: 'response' | 'action'): Promise<{ template?: string; newLists: string[] }> => {
  const text = optionalText(args, name)?.trim();
  const changes = parseListChanges(args.changes, validateChatListName);
  const otherwise = optionalText(args, 'otherwise')?.trim();
  // Without changes there is no otherwise: the response is all there is to say.
  if (!changes.length) return { template: text && repairTemplate(text), newLists: [] };
  const lists = new Set((await repos.chatLists.getChatListDetails(id)).map((list) => list.name));
  return {
    template: writeListChanges(changes, repairTemplate(text ?? ''), otherwise && repairTemplate(otherwise)),
    newLists: [...new Set(changes.map(({ list }) => list))].filter((list) => !lists.has(list)),
  };
};

const readAction = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<{ action: string; newLists: string[] }> => {
  const { template, newLists } = await readTemplate(channel, args, 'action');
  if (!template) throw new ToolArgumentError('action is required.');
  return { action: normalizeChatAction(channel.repos.chatCommands, channel.id, template), newLists };
};

const saveCommand = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  const { id, repos, services } = channel;
  const aliases = [...new Set((optionalTexts(args, 'aliases') ?? []).map(bareAlias))];
  if (!aliases.length) throw new ToolArgumentError('aliases needs at least one name.');
  const owners = aliases.flatMap((alias) => services.commands.getCommand(id, alias) ?? []);
  const existing: ChatCommand | undefined = owners[0];
  if (owners.some((command) => command.id !== existing?.id)) throw new ToolArgumentError('Those aliases belong to different commands.');

  const { template, newLists } = await readTemplate(channel, args, 'response');
  const response = template ?? existing?.definition.response;
  if (response === undefined) throw new ToolArgumentError('response is required.');
  const request = args.request ?? existing?.definition.request;
  if (args.request) requireTopics(channel, 'requests');
  if (request !== undefined && !isRecord(request)) throw new ToolArgumentError('request must be an object.');
  const cooldownSeconds = optionalNumber(args, 'cooldownSeconds') ?? existing?.definition.cooldownSeconds;
  const optionalArguments = optionalTexts(args, 'optionalArguments') ?? existing?.definition.optionalArguments;
  const argumentSeparator = optionalText(args, 'argumentSeparator') ?? existing?.definition.argumentSeparator;
  const command = {
    // Changing a command never takes aliases away: models tend to send only the one they were told.
    aliases: [...new Set([...(existing?.aliases ?? []), ...aliases])],
    definition: {
      response,
      ...(request ? { request: { headers: {}, ...request } } : {}),
      ...(cooldownSeconds === undefined ? {} : { cooldownSeconds }),
      ...(optionalArguments ? { optionalArguments } : {}),
      ...(argumentSeparator ? { argumentSeparator } : {}),
    } as ChatCommandDefinition,
    description: optionalText(args, 'description') ?? existing?.description ?? '',
    allowedRoles: optionalTexts(args, 'allowedRoles') ?? existing?.allowedRoles,
    isSubcommand: typeof args.isSubcommand === 'boolean' ? args.isSubcommand : existing?.isSubcommand ?? false,
  };
  // Checked now: the model can fix a mistake, the person who accepts it could not.
  services.commands.checkCommand(command);
  const effects = await checkCommandTemplates({ channelId: id, repos, newLists }, command);
  requireKnownLinks(channel, response);
  const argumentNames = getChatCommandArgumentNames(command.definition);

  return saveOrAsk(channel, {
    item: { kind: 'command', name: command.aliases[0] },
    exists: !!existing,
    detail: request ? `${String(request.method)} ${String(request.url)}\n${response}` : response,
    alwaysAsk: !!request,
    newLists,
    note: `${request ? '' : effectsNote(effects)}${argumentNames.length ? ` Who uses it must type: ${argumentNames.join(' / ')}.` : ''}`,
    save: () => (existing
      ? services.commands.updateCommand(id, existing.aliases[0], command)
      : services.commands.addCommand(id, command.aliases, command.definition, command.description, command.allowedRoles, command.isSubcommand)),
  });
};

const saveEvent = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  requireTopics(channel, 'events');
  const { id, repos, services } = channel;
  const eventKey = toEventKey(args.source, readText(args, 'event'));
  const sourceType = eventSource(args.source, eventKey);
  const { action, newLists } = await readAction(channel, args);
  const effects = await checkActionTemplate({ channelId: id, repos, newLists }, 'event', action, eventKey);
  requireKnownLinks(channel, action);
  const existing = (await repos.chatEvents.getChatEvents(id)).find((event) => event.sourceType === sourceType && event.eventKey === eventKey);
  const description = optionalText(args, 'description') ?? existing?.description;
  return saveOrAsk(channel, {
    item: { kind: 'event', name: eventKey, source: sourceType },
    exists: !!existing,
    detail: action,
    note: effectsNote(effects),
    newLists,
    save: () => services.events.addEvent(id, sourceType, eventKey, action, description),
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
    save: () => services.timers.addTimer(id, name, minutes, action, description),
  });
};

const saveList = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  const { id, repos, services } = channel;
  const name = validateChatListName(readText(args, 'name'));
  const rawItems = args.items ?? [];
  if (!Array.isArray(rawItems)) throw new ToolArgumentError('items must be a list.');
  const items = rawItems.map((item) => normalizeChatListItem(typeof item === 'string' ? { key: item, value: item } : item));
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

const saveAlert = async (channel: AiHelperToolChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
  requireTopics(channel, 'alerts', ...(args.source === 'command' ? [] : ['events' as const]));
  const { id, services } = channel;
  // Models also write the design in text.
  const html = optionalText(args, 'html')?.trim() || [optionalText(args, 'text')?.trim()].find((text) => text && /<\/\w+>/.test(text));
  const css = optionalText(args, 'css')?.trim() ?? '';
  const text = html || readText(args, 'text');
  if (/<script\b|\son\w+\s*=|javascript:/i.test(text)) throw new ToolArgumentError('html cannot have scripts: animate it with css.');
  const { ref, item } = findAlertTrigger(channel, args.source, readText(args, 'name'));
  checkAlertText(text, 'eventKey' in ref ? ref.eventKey : undefined);
  requireKnownLinks(channel, `${text}\n${css}`);
  const { width, height } = await services.overlay.getSettings(id);
  const hidden = args.hidden === true;
  const layout = { x: Math.round(width / 8), y: Math.round(height / 10), width: Math.round(width * 0.75), height: Math.round(height / (html ? 2 : 4)) };
  const element = {
    type: html ? 'html' : 'text',
    durationSeconds: optionalNumber(args, 'seconds') ?? ALERT_SECONDS,
    config: html ? { layout, html, css, js: '' } : {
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
  const existing = await findAlert(channel, ref);
  const cooldown = normalizeOverlayCooldown(optionalNumber(args, 'cooldownSeconds') ?? existing?.cooldownSeconds ?? 0);
  return saveOrAsk(channel, {
    item,
    exists: !!existing?.elements.length,
    detail: text,
    save: () => services.overlay.saveTrigger(id, ref, true, [element], cooldown),
  });
};

const removeItem = async (channel: AiHelperChannel, args: ToolArguments): Promise<AiHelperToolOutcome> => {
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
    return ask(!!await findAlert(channel, ref), item, () => services.overlay.removeTrigger(id, ref));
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
  error instanceof ToolArgumentError || error instanceof ListChangeError || error instanceof TemplateCheckError || error instanceof ChatCommandError || error instanceof ChatEventError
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
    return { answer: AI_HELPER_REFERENCE[topic], read: [topic] };
  }
  case 'read_channel': return { answer: toAnswer(await readChannel(channel, args)) };
  case 'save_command': return saveCommand(channel, args);
  case 'save_event': return saveEvent(channel, args);
  case 'save_timer': return saveTimer(channel, args);
  case 'save_list': return saveList(channel, args);
  case 'save_alert': return saveAlert(channel, args);
  case 'remove': return removeItem(channel, args);
  default: throw new ToolArgumentError(`There is no tool ${name}.`);
  }
};

/** Runs a tool the model asked for. What is wrong with the request goes back to the model. */
export const runAiHelperTool = async (channel: AiHelperToolChannel, name: string, rawArguments: string): Promise<AiHelperToolOutcome> => {
  try {
    return await run(channel, name, parseArguments(rawArguments));
  } catch (error) {
    if (error instanceof UnreadTopicError) {
      const reference = error.topics.map((topic) => AI_HELPER_REFERENCE[topic]).join('\n\n');
      return { answer: `NOT SAVED: you had not read how this works. Read it and send it again, written with what it says.\n${reference}`, read: error.topics };
    }
    if (isExplainedError(error)) return { answer: `ERROR: ${error.message}`, asks: error instanceof MissingFactError };
    throw error;
  }
};
