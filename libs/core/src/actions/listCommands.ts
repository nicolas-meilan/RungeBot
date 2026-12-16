import { ADMIN_COMMANDS, ListCommand } from '../configuration/builtinCommands';
import { getUsageMessage } from '../configuration/commandDescriptions';
import { ChannelContext } from '../domain/channel';
import { ChatCommandError } from '../domain/commands';
import { ChatListExpirationChange } from '../domain/lists';
import { COMMAND_DELIMITER, splitTopLevelCommandSections } from '../services/chatCommandExecutor';
import { MAX_LIST_EXPIRATION_MINUTES } from '../useCases/lists';
import logger from '../utils/logger';
import type { ChatPort } from '../domain/chat';
import { runChatListAction } from '../services/chatListExpiration';
import { normalizeChatListName } from '../useCases/lists';

const LIST_EXPIRATION_OFF = 'off';
const LIST_DURATION_UNIT_MINUTES: Record<string, number> = { m: 1, h: 60, d: 24 * 60 };

const parseListDuration = (value: string): number => {
  const match = /^(\d+)\s*([mhd])$/i.exec(value.trim());
  const minutes = match ? Number(match[1]) * LIST_DURATION_UNIT_MINUTES[match[2].toLowerCase()] : NaN;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_LIST_EXPIRATION_MINUTES) {
    throw new ChatCommandError('The duration must be a number followed by m, h, or d (for example 30m, 12h, or 14d), up to 366 days.');
  }
  return minutes;
};

/** name [/ {"key":...}] [/ 14d [/ action]]: the initial item is always JSON. */
const parseAddList = (sections: string[]): {
  name: string;
  initialItem?: unknown;
  expiration?: ChatListExpirationChange;
} => {
  const name = sections[0]?.trim();
  if (!name) throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_LIST));
  const rest = sections.slice(1).map((section) => section.trim());
  let initialItem: unknown;
  if (rest[0]?.startsWith('{')) {
    try { initialItem = JSON.parse(rest.shift()!); } catch { throw new ChatCommandError('The initial item must be a valid JSON object.'); }
  }
  if (rest.length > 2 || rest.some((section) => !section)) {
    throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_LIST));
  }
  const [duration, action] = rest;
  if (duration === undefined) return { name, initialItem };
  if (duration.toLowerCase() === LIST_EXPIRATION_OFF) {
    if (action !== undefined) throw new ChatCommandError('off cannot have an action.');
    return { name, initialItem, expiration: null };
  }
  return { name, initialItem, expiration: { minutes: parseListDuration(duration), action } };
};

/** An item argument is JSON when it starts with { and ends with }; anything else is a text. */
const isJsonObjectText = (text: string): boolean => text.startsWith('{') && text.endsWith('}');

const parseJsonArgument = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new ChatCommandError(`The ${what} must be a valid JSON object.`);
  }
};

/** A JSON item, or a text that is both its key and its value. */
const parseListItemArgument = (text: string): unknown => (
  isJsonObjectText(text) ? parseJsonArgument(text, 'item') : { key: text, value: text }
);

/** JSON changes, or a text that becomes the item's new value. */
const parseListChangesArgument = (text: string): unknown => (
  isJsonObjectText(text) ? parseJsonArgument(text, 'changes') : { value: text }
);

const requireArguments = (command: ListCommand, args: string[], count: number): string[] => {
  const trimmed = args.map((arg) => arg.trim());
  if (trimmed.length !== count || trimmed.some((arg) => !arg)) throw new ChatCommandError(getUsageMessage(command));
  return trimmed;
};

const runListCommand = async (chat: ChatPort, channel: ChannelContext, command: ListCommand, args: string[]): Promise<boolean> => {
  const lists = channel.services.lists;
  switch (command) {
  case ADMIN_COMMANDS.ADD_LIST: {
    const { name, initialItem, expiration } = parseAddList(args);
    const saved = await lists.saveList(channel.id, name, { initialItem, expiration });
    if (saved && initialItem && typeof initialItem === 'object' && !Array.isArray(initialItem)) {
      const normalizedName = normalizeChatListName(name);
      const list = (await channel.repos.chatLists.getChatListDetails(channel.id)).find((candidate) => candidate.name === normalizedName);
      const added = initialItem as Record<string, unknown>;
      const storedItems = (await channel.repos.chatLists.getChatLists(channel.id))[normalizedName] ?? [];
      const storedItem = [...storedItems].reverse().find((candidate) => String(candidate.key) === String(added.key)) ?? added;
      await runChatListAction(chat, channel, list?.onAddAction, normalizedName, storedItem);
    }
    return saved;
  }
  case ADMIN_COMMANDS.REMOVE_LIST:
    return lists.removeList(channel.id, requireArguments(command, args, 1)[0]);
  case ADMIN_COMMANDS.ADD_LIST_ITEM: {
    const [name, item] = requireArguments(command, args, 2);
    const added = parseListItemArgument(item) as Record<string, unknown>;
    const position = await lists.addItem(channel.id, name, added);
    if (position === false) return false;
    const normalizedName = normalizeChatListName(name);
    const list = (await channel.repos.chatLists.getChatListDetails(channel.id)).find((candidate) => candidate.name === normalizedName);
    const storedItems = (await channel.repos.chatLists.getChatLists(channel.id))[normalizedName] ?? [];
    const storedItem = [...storedItems].reverse().find((candidate) => String(candidate.key) === String(added.key)) ?? added;
    await runChatListAction(chat, channel, list?.onAddAction, normalizedName, storedItem);
    return true;
  }
  case ADMIN_COMMANDS.UPDATE_LIST_ITEM: {
    const [name, key, changes] = requireArguments(command, args, 3);
    return lists.updateItem(channel.id, name, key, parseListChangesArgument(changes));
  }
  case ADMIN_COMMANDS.REMOVE_LIST_ITEM: {
    const [name, key] = requireArguments(command, args, 2);
    const normalizedName = normalizeChatListName(name);
    const items = (await channel.repos.chatLists.getChatLists(channel.id))[normalizedName] ?? [];
    const removed = items.find((candidate) => String(candidate.key) === key);
    const success = await lists.removeItem(channel.id, name, key);
    if (success && removed) {
      const list = (await channel.repos.chatLists.getChatListDetails(channel.id)).find((candidate) => candidate.name === normalizedName);
      await runChatListAction(chat, channel, list?.onRemoveAction, normalizedName, removed);
    }
    return success;
  }
  case ADMIN_COMMANDS.CLEAN_LIST: {
    const name = normalizeChatListName(requireArguments(command, args, 1)[0]);
    const items = (await channel.repos.chatLists.getChatLists(channel.id))[name] ?? [];
    const list = (await channel.repos.chatLists.getChatListDetails(channel.id)).find((candidate) => candidate.name === name);
    await lists.cleanList(channel.id, name);
    for (const item of items) await runChatListAction(chat, channel, list?.onRemoveAction, name, item);
    return true;
  }
  case ADMIN_COMMANDS.LIST_ON:
  case ADMIN_COMMANDS.LIST_OFF:
    return lists.setAvailability(channel.id, requireArguments(command, args, 1)[0], command === ADMIN_COMMANDS.LIST_ON);
  }
};

/**
 * Splits off the first count - 1 sections at each /; the last one keeps the rest of the text, slashes
 * included, so an item such as AC/DC or a JSON with a URL arrives whole.
 */
const splitLeadingSections = (value: string, count: number): string[] => {
  const sections: string[] = [];
  let rest = value;
  while (sections.length < count - 1) {
    const index = rest.indexOf(COMMAND_DELIMITER);
    if (index < 0) break;
    sections.push(rest.slice(0, index));
    rest = rest.slice(index + 1);
  }
  return [...sections, rest];
};

const splitChatInput = (command: ListCommand, value: string): string[] => {
  switch (command) {
  case ADMIN_COMMANDS.ADD_LIST: return splitTopLevelCommandSections(value);
  case ADMIN_COMMANDS.ADD_LIST_ITEM:
  case ADMIN_COMMANDS.REMOVE_LIST_ITEM: return splitLeadingSections(value, 2);
  case ADMIN_COMMANDS.UPDATE_LIST_ITEM: return splitLeadingSections(value, 3);
  default: return [value];
  }
};

/** Runs a list command and answers true or false, as the chat and the templates read it. */
const answer = async (command: ListCommand, run: () => Promise<boolean>): Promise<boolean> => {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof ChatCommandError)) logger.error(`Failed to run ${command}:`, error);
    return false;
  }
};

/** A list command typed in the chat or called with {command=(...)}: its arguments separated by /. */
export const runListCommandFromChat = (chat: ChatPort, channel: ChannelContext, command: ListCommand, value: string): Promise<boolean> => (
  answer(command, () => runListCommand(chat, channel, command, splitChatInput(command, value)))
);

/** A list function, such as {addlistitem=(queue, ana)}: its arguments already separated and rendered. */
export const runListCommandFromFunction = (chat: ChatPort, channel: ChannelContext, command: ListCommand, args: string[]): Promise<boolean> => (
  answer(command, () => runListCommand(chat, channel, command, args))
);
