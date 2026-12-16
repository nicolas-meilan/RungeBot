import { ChatCommandError } from '@runge-bot/core/domain/commands';
import {
  CHAT_LIST_TIMESTAMP_FIELD, ChatListDetails, ChatListExpirationChange, ChatListItem, ChatListSettingsChange, ExpiredChatListItem,
} from '@runge-bot/core/domain/lists';
import type { ChatListRepository } from '@runge-bot/core/domain/ports';
import { normalizeChatListItem } from '@runge-bot/core/useCases/lists';
import { ADMIN_COMMANDS } from '@runge-bot/core/configuration/builtinCommands';
import { sql, type Kysely } from 'kysely';
import type { Database } from './database';
import type { Tables } from './tables';

type ListRow = { id: number; name: string; is_available?: number; deny_duplicate_keys?: number; on_add_action?: string | null; on_remove_action?: string | null };

type ItemRow = { data_json: string; created_at: number };

const withTimestamp = ({ data_json, created_at }: ItemRow): ChatListItem => ({
  ...(JSON.parse(data_json) as ChatListItem),
  [CHAT_LIST_TIMESTAMP_FIELD]: created_at,
});

export const createChatListRepository = (db: Database): ChatListRepository => {
  const { kysely } = db;

  const getUserId = async (channelId: number): Promise<number> => {
    const row = await kysely.selectFrom('user').select('id').where('id', '=', channelId).executeTakeFirst();
    if (!row) throw new ChatCommandError('The channel profile is not set up.');
    return row.id;
  };

  const findList = (query: Kysely<Tables>, userId: number, name: string): Promise<ListRow | undefined> => (
    query.selectFrom('chat_list').select(['id', 'name', 'is_available', 'deny_duplicate_keys', 'on_add_action', 'on_remove_action']).where('user_id', '=', userId).where('name', '=', name).executeTakeFirst()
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
    channelId: number,
    name: string,
    { initialItem, expiration, settings }: { initialItem?: ChatListItem; expiration?: ChatListExpirationChange; settings?: ChatListSettingsChange } = {},
  ): Promise<boolean> => {
    const userId = await getUserId(channelId);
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
            deny_duplicate_keys: Number(settings?.denyDuplicateKeys ?? false),
            on_add_action: settings?.onAddAction ?? null,
            on_remove_action: settings?.onRemoveAction ?? null,
          })
          .executeTakeFirstOrThrow();
        listId = Number(inserted.insertId);
      } else {
        listId = existing.id;
        if (expiration === undefined && !initialItem && !settings) return false;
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
        if (settings) await trx.updateTable('chat_list').set({
          ...(settings.denyDuplicateKeys === undefined ? {} : { deny_duplicate_keys: Number(settings.denyDuplicateKeys) }),
          ...(settings.onAddAction === undefined ? {} : { on_add_action: settings.onAddAction || null }),
          ...(settings.onRemoveAction === undefined ? {} : { on_remove_action: settings.onRemoveAction || null }),
        }).where('id', '=', listId).execute();
        if (initialItem && !existing.is_available) {
          throw new ChatCommandError(`The list "${name}" is off and does not accept items.`);
        }
      }
      if (!initialItem) return true;
      const rows = await getItems(trx, listId);
      if ((settings?.denyDuplicateKeys ?? Boolean(existing?.deny_duplicate_keys)) && hasItemKey(rows, initialItem.key)) return false;
      await insertItem(trx, listId, nextPosition(rows), initialItem);
      return true;
    });
  };

  const addUniqueChatListItem = async (channelId: number, name: string, item: ChatListItem): Promise<number | false> => {
    const userId = await getUserId(channelId);
    return db.transaction(async (trx) => {
      const list = await findList(trx, userId, name);
      if (!list) throw new ChatCommandError(`The list "${name}" does not exist. Create it first with ${ADMIN_COMMANDS.ADD_LIST}.`);
      if (!list.is_available) throw new ChatCommandError(`The list "${name}" is off and does not accept items.`);
      const rows = await getItems(trx, list.id);
      if (list.deny_duplicate_keys && hasItemKey(rows, item.key)) return false;
      const position = nextPosition(rows);
      await insertItem(trx, list.id, position, item);
      return position + 1;
    });
  };

  /** The list of a channel by name, or an error when it does not exist. */
  const requireList = async (channelId: number, name: string): Promise<ListRow> => {
    const userId = await getUserId(channelId);
    const list = await findList(kysely, userId, name);
    if (!list) throw new ChatCommandError(`The list "${name}" does not exist.`);
    return list;
  };

  const findItemByKey = async (listId: number, rawKey: string) => (
    (await getItems(kysely, listId)).find((row) => String(JSON.parse(row.data_json).key) === rawKey)
  );

  const removeChatListItem = async (channelId: number, name: string, rawKey: string): Promise<boolean> => {
    const list = await requireList(channelId, name);
    const found = await findItemByKey(list.id, rawKey);
    if (!found) return false;
    await kysely.deleteFrom('chat_list_item').where('id', '=', found.id).execute();
    return true;
  };

  const removeChatList = async (channelId: number, name: string): Promise<boolean> => {
    const userId = await getUserId(channelId);
    const { numDeletedRows } = await kysely.deleteFrom('chat_list')
      .where('user_id', '=', userId)
      .where('name', '=', name)
      .executeTakeFirst();
    return numDeletedRows > 0;
  };

  const cleanChatList = async (channelId: number, name: string): Promise<number> => {
    const list = await requireList(channelId, name);
    const { numDeletedRows } = await kysely.deleteFrom('chat_list_item').where('list_id', '=', list.id).executeTakeFirst();
    return Number(numDeletedRows);
  };

  const setChatListAvailability = async (channelId: number, name: string, isAvailable: boolean): Promise<boolean> => {
    const userId = await getUserId(channelId);
    const { numUpdatedRows } = await kysely.updateTable('chat_list')
      .set({ is_available: Number(isAvailable) })
      .where('user_id', '=', userId)
      .where('name', '=', name)
      .executeTakeFirst();
    return numUpdatedRows > 0;
  };

  const getChatListAvailability = async (channelId: number, name: string): Promise<boolean | undefined> => {
    const userId = await getUserId(channelId);
    const list = await findList(kysely, userId, name);
    return list ? Boolean(list.is_available) : undefined;
  };

  const getChatListTemplateData = async (channelId: number): Promise<Record<string, Record<string, unknown>>> => {
    const lists = await getChatLists(channelId);
    const userId = await getUserId(channelId);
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
    channelId: number,
    name: string,
    rawKey: string,
    changes: ChatListItem,
  ): Promise<boolean> => {
    const list = await requireList(channelId, name);
    const found = await findItemByKey(list.id, rawKey);
    if (!found) return false;
    const current = JSON.parse(found.data_json) as ChatListItem;
    const item = normalizeChatListItem({ ...current, ...changes });
    if (String(item.key) !== String(current.key)) {
      throw new ChatCommandError('The "key" property of an item cannot be changed.');
    }
    await kysely.updateTable('chat_list_item').set({ data_json: JSON.stringify(item) }).where('id', '=', found.id).execute();
    return true;
  };

  const updateChatListItemById = async (channelId: number, itemId: number, changes: ChatListItem): Promise<boolean> => {
    const row = await kysely.selectFrom('chat_list_item as item')
      .innerJoin('chat_list as list', 'list.id', 'item.list_id')
      .select(['item.id', 'item.data_json'])
      .where('list.user_id', '=', channelId).where('item.id', '=', itemId).executeTakeFirst();
    if (!row) return false;
    const current = JSON.parse(row.data_json) as ChatListItem;
    const item = normalizeChatListItem({ ...current, ...changes });
    if (String(item.key) !== String(current.key)) throw new ChatCommandError('The "key" property of an item cannot be changed.');
    await kysely.updateTable('chat_list_item').set({ data_json: JSON.stringify(item) }).where('id', '=', itemId).execute();
    return true;
  };

  const getChatLists = async (channelId: number): Promise<Record<string, ChatListItem[]>> => {
    const userId = await getUserId(channelId);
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

  const getChatListDetails = async (channelId: number): Promise<ChatListDetails[]> => {
    const userId = await getUserId(channelId);
    const lists = await kysely.selectFrom('chat_list')
      .select(['id', 'name', 'is_available', 'deny_duplicate_keys', 'on_add_action', 'on_remove_action', 'expire_after_minutes', 'on_expire_action'])
      .where('user_id', '=', userId)
      .orderBy('name')
      .execute();
    return Promise.all(lists.map(async (list) => {
      const items: Array<ItemRow & { id: number }> = await kysely.selectFrom('chat_list_item')
        .select(['id', 'data_json', 'created_at'])
        .where('list_id', '=', list.id)
        .orderBy('position')
        .execute();
      return {
        name: list.name,
        isAvailable: Boolean(list.is_available),
        denyDuplicateKeys: Boolean(list.deny_duplicate_keys),
        onAddAction: list.on_add_action,
        onRemoveAction: list.on_remove_action,
        expiration: list.expire_after_minutes === null ? null : { minutes: list.expire_after_minutes, action: list.on_expire_action },
        items: items.map(withTimestamp),
        itemIds: items.map(({ id }) => id),
      };
    }));
  };

  const getExpiredChatListItems = async (channelId: number, now = Date.now()): Promise<ExpiredChatListItem[]> => {
    const rows = await kysely.selectFrom('chat_list_item as item')
      .innerJoin('chat_list as list', 'list.id', 'item.list_id')
      .select(['item.id', 'list.name', 'list.on_expire_action', 'item.data_json', 'item.created_at'])
      .where('list.user_id', '=', channelId)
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

  const removeChatListItemById = async (channelId: number, itemId: number): Promise<boolean> => {
    const { numDeletedRows } = await kysely.deleteFrom('chat_list_item')
      .where('id', '=', itemId)
      .where('list_id', 'in', kysely.selectFrom('chat_list').select('id').where('user_id', '=', channelId))
      .executeTakeFirst();
    return numDeletedRows > 0;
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
    updateChatListItemById,
    getChatLists,
    getChatListDetails,
    getExpiredChatListItems,
    removeChatListItemById,
  };
};
