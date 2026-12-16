import { ChatCommandError } from '../domain/commands';
import { isChatName } from '../domain/names';
import { CHAT_LIST_TIMESTAMP_FIELD, ChatListExpirationChange, ChatListItem, ChatListSettingsChange } from '../domain/lists';
import type { ChatCommandRepository, ChatListRepository } from '../domain/ports';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { normalizeChatAction } from './chatActions';

/** Longest list expiration: 366 days, in minutes. */
export const MAX_LIST_EXPIRATION_MINUTES = 366 * 24 * 60;

const RESERVED_NAMES = ['__proto__', 'prototype', 'constructor'];

/** A list name as typed, the way lists are stored and looked up: lowercase, spaces as underscores. */
export const normalizeChatListName = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, '_');

/**
 * A list name that can be stored: 1 to 100 lowercase letters a-z, numbers, or underscores, like command
 * aliases (spaces become underscores; accents, ñ, and other symbols are refused).
 */
export const validateChatListName = (rawName: string): string => {
  const name = normalizeChatListName(rawName);
  if (!name || name.length > 100) throw new ChatCommandError('The list name must have between 1 and 100 characters.');
  if (!isChatName(name)) throw new ChatCommandError(`The list name "${rawName.trim()}" is not valid: use only letters (a-z), numbers, and _.`);
  if (RESERVED_NAMES.includes(name)) throw new ChatCommandError('That list name is reserved.');
  return name;
};

/** A JSON object with single-value "key" and "value" properties; property names use underscores for spaces. */
export const normalizeChatListItem = (value: unknown): ChatListItem => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ChatCommandError('Each list item must be a JSON object.');
  }
  const entries = Object.entries(value).map(([key, child]) => [key.trim().replace(/\s+/g, '_'), child] as const);
  if (entries.some(([key]) => !key) || new Set(entries.map(([key]) => key)).size !== entries.length) {
    throw new ChatCommandError('Item properties cannot be empty or repeat each other once spaces are normalized.');
  }
  if (entries.some(([key]) => RESERVED_NAMES.includes(key))) {
    throw new ChatCommandError('The item has a reserved property.');
  }
  if (entries.some(([key]) => key === CHAT_LIST_TIMESTAMP_FIELD)) {
    throw new ChatCommandError(`"${CHAT_LIST_TIMESTAMP_FIELD}" is a reserved property: the bot sets it to the time the item was added.`);
  }
  const normalized = Object.fromEntries(entries);
  if (!Object.prototype.hasOwnProperty.call(normalized, 'key') || !Object.prototype.hasOwnProperty.call(normalized, 'value')) {
    throw new ChatCommandError('Each item needs the "key" and "value" properties.');
  }
  if ([normalized.key, normalized.value].some((field) => (
    field === null || (typeof field !== 'string' && typeof field !== 'number' && typeof field !== 'boolean')
  ))) {
    throw new ChatCommandError('The "key" and "value" properties must be single values.');
  }
  return normalized;
};

/** Lists of items that commands read and write. */
export interface ListService {
  /**
   * Creates the list, or changes its expiration and adds the initial item when it exists.
   * Returns false when nothing changed (an existing list without changes, or a repeated key).
   */
  saveList: (channelId: number, rawName: string, options?: { initialItem?: unknown; expiration?: ChatListExpirationChange } & ChatListSettingsChange) => Promise<boolean>;
  /** Returns the 1-based position of the new item, or false when its key is already in the list. */
  addItem: (channelId: number, rawName: string, rawItem: unknown) => Promise<number | false>;
  /** Merges the changes into the item with that key; the key itself cannot change. */
  updateItem: (channelId: number, rawName: string, rawKey: string, rawChanges: unknown) => Promise<boolean>;
  updateItemById: (channelId: number, itemId: number, rawChanges: unknown) => Promise<boolean>;
  removeItem: (channelId: number, rawName: string, rawKey: string) => Promise<boolean>;
  removeItemById: (channelId: number, itemId: number) => Promise<boolean>;
  cleanList: (channelId: number, rawName: string) => Promise<number>;
  removeList: (channelId: number, rawName: string) => Promise<boolean>;
  setAvailability: (channelId: number, rawName: string, isAvailable: boolean) => Promise<boolean>;
  /** Removes an item whose time ran out (ChatListExpiration). */
  removeExpiredItem: (channelId: number, itemId: number) => Promise<void>;
}

export const createListService = ({ chatLists, chatCommands }: {
  chatLists: ChatListRepository;
  chatCommands: ChatCommandRepository;
}): ListService => {
  const normalizeExpiration = (channelId: number, expiration: ChatListExpirationChange | undefined): ChatListExpirationChange | undefined => {
    if (!expiration) return expiration;
    const { minutes, action } = expiration;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_LIST_EXPIRATION_MINUTES) {
      throw new ChatCommandError(`The expiration must be a whole number of minutes between 1 and ${MAX_LIST_EXPIRATION_MINUTES}.`);
    }
    return {
      minutes,
      ...(action === undefined ? {} : { action: normalizeChatAction(chatCommands, channelId, sanitizeChatMessageText(action).trim()) }),
    };
  };

  return {
    saveList: async (channelId, rawName, { initialItem, expiration, ...settings } = {}) => {
      const name = validateChatListName(rawName);
      return chatLists.saveChatList(channelId, name, {
        initialItem: initialItem === undefined ? undefined : normalizeChatListItem(initialItem),
        expiration: normalizeExpiration(channelId, expiration),
        ...(Object.keys(settings).length ? { settings: {
          ...(settings.denyDuplicateKeys === undefined ? {} : { denyDuplicateKeys: settings.denyDuplicateKeys }),
          ...(settings.onAddAction === undefined ? {} : { onAddAction: normalizeChatAction(chatCommands, channelId, sanitizeChatMessageText(settings.onAddAction).trim()) }),
          ...(settings.onRemoveAction === undefined ? {} : { onRemoveAction: normalizeChatAction(chatCommands, channelId, sanitizeChatMessageText(settings.onRemoveAction).trim()) }),
        } } : {}),
      });
    },
    addItem: async (channelId, rawName, rawItem) => {
      const name = normalizeChatListName(rawName);
      return chatLists.addUniqueChatListItem(channelId, name, normalizeChatListItem(rawItem));
    },
    updateItem: async (channelId, rawName, rawKey, rawChanges) => {
      if (!rawChanges || typeof rawChanges !== 'object' || Array.isArray(rawChanges)) {
        throw new ChatCommandError('The item changes must be a JSON object.');
      }
      return chatLists.updateChatListItem(channelId, normalizeChatListName(rawName), rawKey, rawChanges as ChatListItem);
    },
    updateItemById: async (channelId, itemId, rawChanges) => {
      if (!Number.isSafeInteger(itemId) || itemId < 1) throw new ChatCommandError('The item ID is invalid.');
      if (!rawChanges || typeof rawChanges !== 'object' || Array.isArray(rawChanges)) throw new ChatCommandError('The item changes must be a JSON object.');
      return chatLists.updateChatListItemById(channelId, itemId, rawChanges as ChatListItem);
    },
    removeItem: async (channelId, rawName, rawKey) => chatLists.removeChatListItem(channelId, normalizeChatListName(rawName), rawKey),
    removeItemById: async (channelId, itemId) => {
      if (!Number.isSafeInteger(itemId) || itemId < 1) throw new ChatCommandError('The item ID is invalid.');
      return chatLists.removeChatListItemById(channelId, itemId);
    },
    cleanList: async (channelId, rawName) => chatLists.cleanChatList(channelId, normalizeChatListName(rawName)),
    removeList: async (channelId, rawName) => chatLists.removeChatList(channelId, normalizeChatListName(rawName)),
    setAvailability: async (channelId, rawName, isAvailable) => (
      chatLists.setChatListAvailability(channelId, normalizeChatListName(rawName), isAvailable)
    ),
    removeExpiredItem: async (channelId, itemId) => { await chatLists.removeChatListItemById(channelId, itemId); },
  };
};
