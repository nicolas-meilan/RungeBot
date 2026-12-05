import { ChatCommandError } from './chatCommands';
import { ADMIN_COMMANDS } from '../configuration/builtinCommands';
import { sql, type Kysely } from 'kysely';
import type { Database } from './database';
import type { Tables } from './tables';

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
  const { kysely } = db;

  const getUserId = async (twitchId: string): Promise<number> => {
    const row = await kysely.selectFrom('user').select('id').where('twitch_id', '=', twitchId).executeTakeFirst();
    if (!row) throw new ChatCommandError('The channel profile is not set up.');
    return row.id;
  };

  const findList = (query: Kysely<Tables>, userId: number, name: string): Promise<ListRow | undefined> => (
    query.selectFrom('chat_list').select(['id', 'name', 'is_available']).where('user_id', '=', userId).where('name', '=', name).executeTakeFirst()
  );

  const getItems = (query: Kysely<Tables>, listId: number) => (
    query.selectFrom('chat_list_item').select(['id', 'position', 'data_json']).where('list_id', '=', listId).orderBy('position').execute()
  );

  const insertItem = async (query: Kysely<Tables>, listId: number, position: number, item: ChatListItem): Promise<void> => {
    await query.insertInto('chat_list_item')
      .values({ list_id: listId, position, data_json: JSON.stringify(item), created_at: Date.now() })
      .execute();
  };

  const nextPosition = (rows: { position: number }[]): number => Math.max(-1, ...rows.map(({ position }) => position)) + 1;

  const hasItemKey = (rows: { data_json: string }[], key: unknown): boolean => (
    rows.some(({ data_json }) => String(JSON.parse(data_json).key) === String(key))
  );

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
    return db.transaction(async (trx) => {
      const existing = await findList(trx, userId, name);
      let listId: number;
      if (!existing) {
        const inserted = await trx.insertInto('chat_list')
          .values({
            user_id: userId,
            name,
            created_at: Date.now(),
            expire_after_minutes: expiration?.minutes ?? null,
            on_expire_action: expiration?.action ?? null,
          })
          .executeTakeFirstOrThrow();
        listId = Number(inserted.insertId);
      } else {
        listId = existing.id;
        if (expiration === undefined && !initialItem) return false;
        if (expiration === null) {
          await trx.updateTable('chat_list').set({ expire_after_minutes: null, on_expire_action: null }).where('id', '=', listId).execute();
        } else if (expiration) {
          await trx.updateTable('chat_list')
            .set((eb) => ({
              expire_after_minutes: expiration.minutes,
              on_expire_action: eb.fn.coalesce(eb.val(expiration.action ?? null), eb.ref('on_expire_action')),
            }))
            .where('id', '=', listId)
            .execute();
        }
        if (initialItem && !existing.is_available) {
          throw new ChatCommandError(`The list "${name}" is off and does not accept items.`);
        }
      }
      if (!initialItem) return true;
      const rows = await getItems(trx, listId);
      if (hasItemKey(rows, initialItem.key)) return false;
      await insertItem(trx, listId, nextPosition(rows), initialItem);
      return true;
    });
  };

  const addUniqueChatListItem = async (twitchId: string, rawName: string, rawItem: unknown): Promise<number | false> => {
    const name = normalizeChatListName(rawName);
    const item = normalizeChatListItem(rawItem);
    const userId = await getUserId(twitchId);
    return db.transaction(async (trx) => {
      const list = await findList(trx, userId, name);
      if (!list) throw new ChatCommandError(`The list "${name}" does not exist. Create it first with ${ADMIN_COMMANDS.ADD_LIST}.`);
      if (!list.is_available) throw new ChatCommandError(`The list "${name}" is off and does not accept items.`);
      const rows = await getItems(trx, list.id);
      if (hasItemKey(rows, item.key)) return false;
      const position = nextPosition(rows);
      await insertItem(trx, list.id, position, item);
      return position + 1;
    });
  };

  /** The list of a channel by name, or an error when it does not exist. */
  const requireList = async (twitchId: string, rawName: string): Promise<ListRow> => {
    const userId = await getUserId(twitchId);
    const list = await findList(kysely, userId, normalizeChatListName(rawName));
    if (!list) throw new ChatCommandError(`The list "${normalizeChatListName(rawName)}" does not exist.`);
    return list;
  };

  const findItemByKey = async (listId: number, rawKey: string) => (
    (await getItems(kysely, listId)).find((row) => String(JSON.parse(row.data_json).key) === rawKey)
  );

  const removeChatListItem = async (twitchId: string, rawName: string, rawKey: string): Promise<boolean> => {
    const list = await requireList(twitchId, rawName);
    const found = await findItemByKey(list.id, rawKey);
    if (!found) return false;
    await kysely.deleteFrom('chat_list_item').where('id', '=', found.id).execute();
    return true;
  };

  const removeChatList = async (twitchId: string, rawName: string): Promise<boolean> => {
    const userId = await getUserId(twitchId);
    const { numDeletedRows } = await kysely.deleteFrom('chat_list')
      .where('user_id', '=', userId)
      .where('name', '=', normalizeChatListName(rawName))
      .executeTakeFirst();
    return numDeletedRows > 0;
  };

  const cleanChatList = async (twitchId: string, rawName: string): Promise<number> => {
    const list = await requireList(twitchId, rawName);
    const { numDeletedRows } = await kysely.deleteFrom('chat_list_item').where('list_id', '=', list.id).executeTakeFirst();
    return Number(numDeletedRows);
  };

  const setChatListAvailability = async (twitchId: string, rawName: string, isAvailable: boolean): Promise<boolean> => {
    const userId = await getUserId(twitchId);
    const { numUpdatedRows } = await kysely.updateTable('chat_list')
      .set({ is_available: Number(isAvailable) })
      .where('user_id', '=', userId)
      .where('name', '=', normalizeChatListName(rawName))
      .executeTakeFirst();
    return numUpdatedRows > 0;
  };

  const getChatListAvailability = async (twitchId: string, rawName: string): Promise<boolean | undefined> => {
    const userId = await getUserId(twitchId);
    const list = await findList(kysely, userId, normalizeChatListName(rawName));
    return list ? Boolean(list.is_available) : undefined;
  };

  const getChatListTemplateData = async (twitchId: string): Promise<Record<string, Record<string, unknown>>> => {
    const lists = await getChatLists(twitchId);
    const userId = await getUserId(twitchId);
    const metadata = await kysely.selectFrom('chat_list').select(['name', 'is_available']).where('user_id', '=', userId).orderBy('name').execute();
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
    const list = await requireList(twitchId, rawName);
    const found = await findItemByKey(list.id, rawKey);
    if (!found) return false;
    const current = JSON.parse(found.data_json) as ChatListItem;
    const item = normalizeChatListItem({ ...current, ...rawChanges });
    if (String(item.key) !== String(current.key)) {
      throw new ChatCommandError('The "key" property of an item cannot be changed.');
    }
    await kysely.updateTable('chat_list_item').set({ data_json: JSON.stringify(item) }).where('id', '=', found.id).execute();
    return true;
  };

  const getChatLists = async (twitchId: string): Promise<Record<string, ChatListItem[]>> => {
    const userId = await getUserId(twitchId);
    const lists = await kysely.selectFrom('chat_list').select(['id', 'name']).where('user_id', '=', userId).orderBy('name').execute();
    const result = Object.create(null) as Record<string, ChatListItem[]>;
    for (const list of lists) {
      const items: ItemRow[] = await kysely.selectFrom('chat_list_item')
        .select(['data_json', 'created_at'])
        .where('list_id', '=', list.id)
        .orderBy('position')
        .execute();
      result[list.name] = items.map(withTimestamp);
    }
    return result;
  };

  const getExpiredChatListItems = async (twitchId: string, now = Date.now()): Promise<ExpiredChatListItem[]> => {
    const rows = await kysely.selectFrom('chat_list_item as item')
      .innerJoin('chat_list as list', 'list.id', 'item.list_id')
      .innerJoin('user as owner', 'owner.id', 'list.user_id')
      .select(['item.id', 'list.name', 'list.on_expire_action', 'item.data_json', 'item.created_at'])
      .where('owner.twitch_id', '=', twitchId)
      .where('list.expire_after_minutes', 'is not', null)
      .where(sql<number>`item.created_at + list.expire_after_minutes * 60000`, '<=', now)
      .orderBy('item.created_at')
      .orderBy('item.id')
      .execute();
    return rows.map((row) => ({
      itemId: row.id,
      listName: row.name,
      action: row.on_expire_action,
      item: withTimestamp(row),
    }));
  };

  const removeChatListItemById = async (itemId: number): Promise<void> => {
    await kysely.deleteFrom('chat_list_item').where('id', '=', itemId).execute();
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
