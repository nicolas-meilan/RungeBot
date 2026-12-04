import { ChatCommandError } from './chatCommands';
import { ADMIN_COMMANDS } from '../configuration/builtinCommands';
import type { Database } from './database';

export type ChatListItem = Record<string, unknown>;

type ListRow = { id: number; name: string; is_available?: number };

type ItemRow = { data_json: string; created_at: number };

export const CHAT_LIST_TIMESTAMP_FIELD = 'timestamp';

export type ChatListExpirationChange = null | { minutes: number; action?: string };

export type ExpiredChatListItem = {
  itemId: number;
  listName: string;
  action: string | null;
  item: ChatListItem;
};

const withTimestamp = ({ data_json, created_at }: ItemRow): ChatListItem => ({
  ...(JSON.parse(data_json) as ChatListItem),
  [CHAT_LIST_TIMESTAMP_FIELD]: created_at,
});

export const normalizeChatListName = (value: string): string => value.trim().replace(/\s+/g, '_');

export const normalizeChatListItem = (value: unknown): ChatListItem => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ChatCommandError('Each list item must be a JSON object.');
  }
  const entries = Object.entries(value).map(([key, child]) => [key.trim().replace(/\s+/g, '_'), child] as const);
  if (entries.some(([key]) => !key) || new Set(entries.map(([key]) => key)).size !== entries.length) {
    throw new ChatCommandError('Item properties cannot be empty or repeat each other once spaces are normalized.');
  }
  if (entries.some(([key]) => ['__proto__', 'prototype', 'constructor'].includes(key))) {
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
export interface ChatListRepository {
  saveChatList: (twitchId: string, rawName: string, options?: { initialItem?: unknown; expiration?: ChatListExpirationChange }) => Promise<boolean>;
  addUniqueChatListItem: (twitchId: string, rawName: string, rawItem: unknown) => Promise<number | false>;
  removeChatListItem: (twitchId: string, rawName: string, rawKey: string) => Promise<boolean>;
  removeChatList: (twitchId: string, rawName: string) => Promise<boolean>;
  cleanChatList: (twitchId: string, rawName: string) => Promise<number>;
  setChatListAvailability: (twitchId: string, rawName: string, isAvailable: boolean) => Promise<boolean>;
  getChatListAvailability: (twitchId: string, rawName: string) => Promise<boolean | undefined>;
  getChatListTemplateData: (twitchId: string) => Promise<Record<string, Record<string, unknown>>>;
  updateChatListItem: (twitchId: string, rawName: string, rawKey: string, rawChanges: unknown) => Promise<boolean>;
  getChatLists: (twitchId: string) => Promise<Record<string, ChatListItem[]>>;
  getExpiredChatListItems: (twitchId: string, now?: number) => Promise<ExpiredChatListItem[]>;
  removeChatListItemById: (itemId: number) => Promise<void>;
}

export const createChatListRepository = (db: Database): ChatListRepository => {
  const { run, all } = db;

  const getUserId = async (twitchId: string): Promise<number> => {
    const rows = await all<{ id: number }>('SELECT id FROM "user" WHERE twitch_id = ?', [twitchId]);
    if (!rows[0]) throw new ChatCommandError('The channel profile is not set up.');
    return rows[0].id;
  };

  const saveChatList = async (
    twitchId: string,
    rawName: string,
    { initialItem: rawInitialItem, expiration }: { initialItem?: unknown; expiration?: ChatListExpirationChange } = {},
  ): Promise<boolean> => {
    const name = normalizeChatListName(rawName);
    if (!name || name.length > 100) throw new ChatCommandError('The list name must have between 1 and 100 characters.');
    if (['__proto__', 'prototype', 'constructor'].includes(name)) throw new ChatCommandError('That list name is reserved.');
    const initialItem = rawInitialItem === undefined ? undefined : normalizeChatListItem(rawInitialItem);
    const userId = await getUserId(twitchId);
    await run('BEGIN IMMEDIATE');
    try {
      const [existing] = await all<ListRow>('SELECT id, name, is_available FROM chat_list WHERE user_id = ? AND name = ?', [userId, name]);
      let listId: number;
      if (!existing) {
        const inserted = await run(
          'INSERT INTO chat_list (user_id, name, created_at, expire_after_minutes, on_expire_action) VALUES (?, ?, ?, ?, ?)',
          [userId, name, Date.now(), expiration?.minutes ?? null, expiration?.action ?? null],
        );
        listId = inserted.lastID;
      } else {
        listId = existing.id;
        if (expiration === undefined && !initialItem) {
          await run('COMMIT');
          return false;
        }
        if (expiration === null) {
          await run('UPDATE chat_list SET expire_after_minutes = NULL, on_expire_action = NULL WHERE id = ?', [listId]);
        } else if (expiration) {
          await run(
            'UPDATE chat_list SET expire_after_minutes = ?, on_expire_action = COALESCE(?, on_expire_action) WHERE id = ?',
            [expiration.minutes, expiration.action ?? null, listId],
          );
        }
        if (initialItem && !existing.is_available) {
          throw new ChatCommandError(`The list "${name}" is off and does not accept items.`);
        }
      }
      let added = true;
      if (initialItem) {
        const rows = await all<{ position: number; data_json: string }>(
          'SELECT position, data_json FROM chat_list_item WHERE list_id = ?',
          [listId],
        );
        if (rows.some(({ data_json }) => String(JSON.parse(data_json).key) === String(initialItem.key))) {
          added = false;
        } else {
          const position = Math.max(-1, ...rows.map(({ position: current }) => current)) + 1;
          await run('INSERT INTO chat_list_item (list_id, position, data_json, created_at) VALUES (?, ?, ?, ?)', [
            listId, position, JSON.stringify(initialItem), Date.now(),
          ]);
        }
      }
      await run('COMMIT');
      return added;
    } catch (error) {
      await run('ROLLBACK');
      throw error;
    }
  };

  const addUniqueChatListItem = async (twitchId: string, rawName: string, rawItem: unknown): Promise<number | false> => {
    const name = normalizeChatListName(rawName);
    const item = normalizeChatListItem(rawItem);
    const userId = await getUserId(twitchId);
    await run('BEGIN IMMEDIATE');
    try {
      const lists = await all<ListRow>('SELECT id, name, is_available FROM chat_list WHERE user_id = ? AND name = ?', [userId, name]);
      if (!lists[0]) throw new ChatCommandError(`The list "${name}" does not exist. Create it first with ${ADMIN_COMMANDS.ADD_LIST}.`);
      if (!lists[0].is_available) throw new ChatCommandError(`The list "${name}" is off and does not accept items.`);
      const rows = await all<{ position: number; data_json: string }>(
        'SELECT position, data_json FROM chat_list_item WHERE list_id = ? ORDER BY position',
        [lists[0].id],
      );
      if (rows.some(({ data_json }) => String(JSON.parse(data_json).key) === String(item.key))) {
        await run('COMMIT');
        return false;
      }
      const position = Math.max(-1, ...rows.map(({ position: current }) => current)) + 1;
      await run('INSERT INTO chat_list_item (list_id, position, data_json, created_at) VALUES (?, ?, ?, ?)', [
        lists[0].id, position, JSON.stringify(item), Date.now(),
      ]);
      await run('COMMIT');
      return position + 1;
    } catch (error) {
      await run('ROLLBACK');
      throw error;
    }
  };

  const removeChatListItem = async (twitchId: string, rawName: string, rawKey: string): Promise<boolean> => {
    const userId = await getUserId(twitchId);
    const lists = await all<ListRow>('SELECT id, name FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
    if (!lists[0]) throw new ChatCommandError(`The list "${normalizeChatListName(rawName)}" does not exist.`);
    const rows = await all<{ id: number; data_json: string }>(
      'SELECT id, data_json FROM chat_list_item WHERE list_id = ? ORDER BY position',
      [lists[0].id],
    );
    const found = rows.find((row) => String(JSON.parse(row.data_json).key) === rawKey);
    if (!found) return false;
    await run('DELETE FROM chat_list_item WHERE id = ?', [found.id]);
    return true;
  };

  const removeChatList = async (twitchId: string, rawName: string): Promise<boolean> => {
    const userId = await getUserId(twitchId);
    const result = await run('DELETE FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
    return result.changes > 0;
  };

  const cleanChatList = async (twitchId: string, rawName: string): Promise<number> => {
    const userId = await getUserId(twitchId);
    const lists = await all<ListRow>('SELECT id, name FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
    if (!lists[0]) throw new ChatCommandError(`The list "${normalizeChatListName(rawName)}" does not exist.`);
    const result = await run('DELETE FROM chat_list_item WHERE list_id = ?', [lists[0].id]);
    return result.changes;
  };

  const setChatListAvailability = async (twitchId: string, rawName: string, isAvailable: boolean): Promise<boolean> => {
    const userId = await getUserId(twitchId);
    const result = await run('UPDATE chat_list SET is_available = ? WHERE user_id = ? AND name = ?', [Number(isAvailable), userId, normalizeChatListName(rawName)]);
    return result.changes > 0;
  };

  const getChatListAvailability = async (twitchId: string, rawName: string): Promise<boolean | undefined> => {
    const userId = await getUserId(twitchId);
    const rows = await all<{ is_available: number }>('SELECT is_available FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
    return rows[0] ? Boolean(rows[0].is_available) : undefined;
  };

  const getChatListTemplateData = async (twitchId: string): Promise<Record<string, Record<string, unknown>>> => {
    const lists = await getChatLists(twitchId);
    const userId = await getUserId(twitchId);
    const metadata = await all<ListRow>('SELECT id, name, is_available FROM chat_list WHERE user_id = ? ORDER BY name', [userId]);
    const result = Object.create(null) as Record<string, Record<string, unknown>>;
    for (const list of metadata) {
      const projected = Object.create(null) as Record<string, unknown>;
      projected.ison = Boolean(list.is_available);
      const items = lists[list.name] || [];
      const fields = new Set(['key', 'value', ...items.flatMap((item) => Object.keys(item))]);
      for (const field of fields) projected[field] = items.map((item) => item[field] ?? 'void');
      result[list.name] = projected;
    }
    return result;
  };

  /**
   * Merges the given fields into the item whose key matches. The key itself cannot change, and the
   * update works even while the list is off (being off only blocks new items).
   */
  const updateChatListItem = async (
    twitchId: string,
    rawName: string,
    rawKey: string,
    rawChanges: unknown,
  ): Promise<boolean> => {
    if (!rawChanges || typeof rawChanges !== 'object' || Array.isArray(rawChanges)) {
      throw new ChatCommandError('The item changes must be a JSON object.');
    }
    const userId = await getUserId(twitchId);
    const lists = await all<ListRow>('SELECT id, name FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
    if (!lists[0]) throw new ChatCommandError(`The list "${normalizeChatListName(rawName)}" does not exist.`);
    const rows = await all<{ id: number; data_json: string }>(
      'SELECT id, data_json FROM chat_list_item WHERE list_id = ? ORDER BY position',
      [lists[0].id],
    );
    const found = rows.find((row) => String(JSON.parse(row.data_json).key) === rawKey);
    if (!found) return false;
    const current = JSON.parse(found.data_json) as ChatListItem;
    const item = normalizeChatListItem({ ...current, ...rawChanges });
    if (String(item.key) !== String(current.key)) {
      throw new ChatCommandError('The "key" property of an item cannot be changed.');
    }
    await run('UPDATE chat_list_item SET data_json = ? WHERE id = ?', [JSON.stringify(item), found.id]);
    return true;
  };

  const getChatLists = async (twitchId: string): Promise<Record<string, ChatListItem[]>> => {
    const userId = await getUserId(twitchId);
    const lists = await all<ListRow>('SELECT id, name FROM chat_list WHERE user_id = ? ORDER BY name', [userId]);
    const result = Object.create(null) as Record<string, ChatListItem[]>;
    for (const list of lists) {
      const items = await all<ItemRow>('SELECT data_json, created_at FROM chat_list_item WHERE list_id = ? ORDER BY position', [list.id]);
      result[list.name] = items.map(withTimestamp);
    }
    return result;
  };

  const getExpiredChatListItems = async (twitchId: string, now = Date.now()): Promise<ExpiredChatListItem[]> => {
    const rows = await all<ItemRow & { id: number; name: string; on_expire_action: string | null }>(`
      SELECT item.id, list.name, list.on_expire_action, item.data_json, item.created_at
      FROM chat_list_item item
      JOIN chat_list list ON list.id = item.list_id
      JOIN "user" owner ON owner.id = list.user_id
      WHERE owner.twitch_id = ?
        AND list.expire_after_minutes IS NOT NULL
        AND item.created_at + list.expire_after_minutes * 60000 <= ?
      ORDER BY item.created_at, item.id
    `, [twitchId, now]);
    return rows.map((row) => ({
      itemId: row.id,
      listName: row.name,
      action: row.on_expire_action,
      item: withTimestamp(row),
    }));
  };

  const removeChatListItemById = async (itemId: number): Promise<void> => {
    await run('DELETE FROM chat_list_item WHERE id = ?', [itemId]);
  };

  return {
    saveChatList,
    addUniqueChatListItem,
    removeChatListItem,
    removeChatList,
    cleanChatList,
    setChatListAvailability,
    getChatListAvailability,
    getChatListTemplateData,
    updateChatListItem,
    getChatLists,
    getExpiredChatListItems,
    removeChatListItemById,
  };
};
