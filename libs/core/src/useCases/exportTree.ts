import type {
  ExportedCommand, ExportedData, ExportedEvent, ExportedList, ExportedOverlayTrigger, ExportedOverlayTriggerRef, ExportedReaction, ExportedTimer,
} from '../domain/dataTransfer';
import { CHAT_NAME_SOURCE } from '../domain/names';
import { LIST_FUNCTION_NAMES } from '../configuration/builtinCommands';
import { normalizeReactionText } from '../services/reactionMatcher';
import { normalizeChatListName } from './lists';

/**
 * What a partial export starts from: one command (by any of its aliases), one event, one timer, one
 * list, or one overlay alert (a command's alert by any of the command's aliases).
 */
export type ExportRoot =
  | { command: string }
  | { reaction: string }
  | { event: Pick<ExportedEvent, 'sourceType' | 'eventKey'> }
  | { timer: string }
  | { list: string }
  | { overlayTrigger: ExportedOverlayTriggerRef };

const stringsIn = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value && typeof value === 'object') return Object.values(value).flatMap(stringsIn);
  return [];
};

const referencedAliases = (value: unknown): string[] => stringsIn(value).flatMap((text) => (
  [...text.matchAll(new RegExp(`\\{(?:command|withevent)\\s*=\\s*\\(\\s*!(${CHAT_NAME_SOURCE})`, 'gi'))].map((match) => match[1]!.toLowerCase())
));

const LIST_FUNCTION_REFERENCE = new RegExp(`\\{(?:${LIST_FUNCTION_NAMES.join('|')})\\s*=\\s*\\(\\s*([a-z0-9_]+)\\s*[,)]`, 'gi');

/** Lists read with {LIST.name...} or changed with a list function such as {addlistitem=(name, ...)}. */
const referencedLists = (value: unknown): string[] => stringsIn(value).flatMap((text) => [
  ...[...text.matchAll(/\{LIST\.([^.{}]+)\./gi)].map((match) => normalizeChatListName(match[1]!)),
  ...[...text.matchAll(LIST_FUNCTION_REFERENCE)].map((match) => normalizeChatListName(match[1]!)),
]);

const aliasKey = (alias: string): string => alias.replace(/^!/, '').toLowerCase();
const listName = (list: ExportedList): string => normalizeChatListName(list.name);

/**
 * One command, event, timer, list, or overlay alert with everything it needs to work in another
 * channel: the commands and lists it references (transitively, list expiration actions included), the
 * alerts of every included command, an event's own alert, and the overlay files of the included alerts.
 * Undefined when the root is not in the data.
 */
export const exportDataTree = (data: ExportedData, root: ExportRoot): ExportedData | undefined => {
  const commandsByAlias = new Map(data.commands.flatMap((command) => command.aliases.map((alias) => [aliasKey(alias), command] as const)));
  const listsByName = new Map(data.lists.map((list) => [listName(list), list] as const));
  const triggers = data.overlay?.triggers ?? [];
  const triggersOfCommand = new Map<ExportedCommand, ExportedOverlayTrigger[]>();
  for (const trigger of triggers) {
    if (trigger.sourceType !== 'command') continue;
    const owner = commandsByAlias.get(aliasKey(trigger.command));
    if (owner) triggersOfCommand.set(owner, [...triggersOfCommand.get(owner) ?? [], trigger]);
  }

  const includedCommands = new Set<ExportedCommand>();
  const includedLists = new Set<ExportedList>();
  const includedReactions = new Set<ExportedReaction>();
  const includedEvents = new Set<ExportedEvent>();
  const includedTimers = new Set<ExportedTimer>();
  const includedTriggers = new Set<ExportedOverlayTrigger>();
  const pendingCommands: ExportedCommand[] = [];
  const pendingLists: ExportedList[] = [];
  /** Queues what a template (an action, a response, an expiration) calls. */
  const follow = (value: unknown) => {
    for (const alias of referencedAliases(value)) {
      const dependency = commandsByAlias.get(alias);
      if (dependency && !includedCommands.has(dependency)) pendingCommands.push(dependency);
    }
    for (const name of referencedLists(value)) {
      const dependency = listsByName.get(name);
      if (dependency && !includedLists.has(dependency)) pendingLists.push(dependency);
    }
  };

  if ('command' in root) {
    const command = commandsByAlias.get(aliasKey(root.command));
    if (!command) return undefined;
    pendingCommands.push(command);
  } else if ('reaction' in root) {
    const key = normalizeReactionText(root.reaction);
    const reaction = data.reactions.find(({ phrases }) => phrases.some((phrase) => normalizeReactionText(phrase) === key));
    if (!reaction) return undefined;
    includedReactions.add(reaction);
    follow(reaction.action);
  } else if ('event' in root) {
    const event = data.events.find(({ sourceType, eventKey }) => sourceType === root.event.sourceType && eventKey === root.event.eventKey);
    if (!event) return undefined;
    includedEvents.add(event);
    follow(event.action);
    const alert = triggers.find((trigger) => !('command' in trigger) && trigger.sourceType === event.sourceType && trigger.eventKey === event.eventKey);
    if (alert) includedTriggers.add(alert);
  } else if ('timer' in root) {
    const timer = data.timers.find(({ name }) => name.toLowerCase() === root.timer.toLowerCase());
    if (!timer) return undefined;
    includedTimers.add(timer);
    follow(timer.action);
  } else if ('list' in root) {
    const list = listsByName.get(normalizeChatListName(root.list));
    if (!list) return undefined;
    pendingLists.push(list);
  } else {
    const ref = root.overlayTrigger;
    if (ref.sourceType === 'command') {
      // A command's alert goes with its command, which brings the alert along.
      const command = commandsByAlias.get(aliasKey(ref.command));
      if (!command || !triggersOfCommand.has(command)) return undefined;
      pendingCommands.push(command);
    } else {
      const alert = triggers.find((trigger) => ('command' in ref
        ? 'command' in trigger && trigger.sourceType === ref.sourceType && aliasKey(trigger.command) === aliasKey(ref.command)
        : !('command' in trigger) && trigger.sourceType === ref.sourceType && trigger.eventKey === ref.eventKey));
      if (!alert) return undefined;
      includedTriggers.add(alert);
    }
  }

  while (pendingCommands.length || pendingLists.length) {
    const command = pendingCommands.pop();
    if (command) {
      if (includedCommands.has(command)) continue;
      includedCommands.add(command);
      follow(command);
      for (const trigger of triggersOfCommand.get(command) ?? []) includedTriggers.add(trigger);
      continue;
    }
    const list = pendingLists.pop()!;
    if (includedLists.has(list)) continue;
    includedLists.add(list);
    follow(list.onExpire);
  }

  const exported: ExportedData = {
    // A shared command starts its count from where the other channel has it.
    commands: data.commands.filter((command) => includedCommands.has(command)).map((command) => {
      const shared = { ...command };
      delete shared.counter;
      return shared;
    }),
    reactions: data.reactions.filter((reaction) => includedReactions.has(reaction)),
    events: data.events.filter((event) => includedEvents.has(event)),
    timers: data.timers.filter((timer) => includedTimers.has(timer)),
    lists: data.lists.filter((list) => includedLists.has(list)),
  };
  if (data.overlay && includedTriggers.size > 0) {
    const alerts = triggers.filter((trigger) => includedTriggers.has(trigger));
    const files = new Set(alerts.flatMap(({ elements }) => elements.flatMap(({ asset }) => (asset === undefined ? [] : [asset]))));
    exported.overlay = {
      width: data.overlay.width,
      height: data.overlay.height,
      triggers: alerts,
      assets: data.overlay.assets.filter(({ sha256 }) => files.has(sha256)),
    };
  }
  return exported;
};
