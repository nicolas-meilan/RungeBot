import db from './index';
import { ChatCommandError } from './chatCommands';

export type ChatListItem = Record<string, unknown>;
type ListRow = { id: number; name: string; is_available?: number };
type ItemRow = { data_json: string };

const run = (query: string, params: unknown[] = []): Promise<{ lastID: number; changes: number }> => new Promise((resolve, reject) => {
  db.run(query, params, function (error) {
    if (error) reject(error);
    else resolve({ lastID: this.lastID, changes: this.changes });
  });
});
const all = <T>(query: string, params: unknown[] = []): Promise<T[]> => new Promise((resolve, reject) => {
  db.all<T>(query, params, (error, rows) => error ? reject(error) : resolve(rows));
});

export const normalizeChatListName = (value: string): string => value.trim().replace(/\s+/g, '_');

export const normalizeChatListItem = (value: unknown): ChatListItem => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ChatCommandError('Cada elemento de la lista debe ser un objeto JSON.');
  }
  const entries = Object.entries(value).map(([key, child]) => [key.trim().replace(/\s+/g, '_'), child] as const);
  if (entries.some(([key]) => !key) || new Set(entries.map(([key]) => key)).size !== entries.length) {
    throw new ChatCommandError('Las propiedades del elemento no pueden quedar vacías ni repetirse al normalizar espacios.');
  }
  if (entries.some(([key]) => ['__proto__', 'prototype', 'constructor'].includes(key))) {
    throw new ChatCommandError('El elemento contiene una propiedad reservada.');
  }
  const normalized = Object.fromEntries(entries);
  if (!Object.prototype.hasOwnProperty.call(normalized, 'key') || !Object.prototype.hasOwnProperty.call(normalized, 'value')) {
    throw new ChatCommandError('Cada elemento debe incluir las propiedades "key" y "value".');
  }
  if ([normalized.key, normalized.value].some((field) => (
    field === null || (typeof field !== 'string' && typeof field !== 'number' && typeof field !== 'boolean')
  ))) {
    throw new ChatCommandError('Las propiedades "key" y "value" deben ser valores escalares.');
  }
  return normalized;
};

const getUserId = async (twitchId: string): Promise<number> => {
  const rows = await all<{ id: number }>('SELECT id FROM "user" WHERE twitch_id = ?', [twitchId]);
  if (!rows[0]) throw new ChatCommandError('El perfil del canal no está inicializado.');
  return rows[0].id;
};

export const createChatList = async (twitchId: string, rawName: string, rawInitialItem?: unknown): Promise<string> => {
  const name = normalizeChatListName(rawName);
  if (!name || name.length > 100) throw new ChatCommandError('El nombre de la lista debe tener entre 1 y 100 caracteres.');
  if (['__proto__', 'prototype', 'constructor'].includes(name)) throw new ChatCommandError('Ese nombre de lista está reservado.');
  const initialItem = rawInitialItem === undefined ? undefined : normalizeChatListItem(rawInitialItem);
  const userId = await getUserId(twitchId);
  await run('BEGIN IMMEDIATE');
  try {
    const inserted = await run('INSERT INTO chat_list (user_id, name, created_at) VALUES (?, ?, ?)', [userId, name, Date.now()]);
    if (initialItem) {
      await run('INSERT INTO chat_list_item (list_id, position, data_json) VALUES (?, 0, ?)', [inserted.lastID, JSON.stringify(initialItem)]);
    }
    await run('COMMIT');
  } catch (error) {
    await run('ROLLBACK');
    if (String(error).includes('UNIQUE')) throw new ChatCommandError(`La lista "${name}" ya existe.`);
    throw error;
  }
  return name;
};

export const ensureChatList = async (
  twitchId: string,
  rawName: string,
  initialItems: unknown[] = [],
): Promise<boolean> => {
  const name = normalizeChatListName(rawName);
  if (!name || name.length > 100) throw new ChatCommandError('El nombre de la lista debe tener entre 1 y 100 caracteres.');
  const items = initialItems.map(normalizeChatListItem);
  const userId = await getUserId(twitchId);
  await run('BEGIN IMMEDIATE');
  try {
    const inserted = await run(
      'INSERT OR IGNORE INTO chat_list (user_id, name, created_at) VALUES (?, ?, ?)',
      [userId, name, Date.now()],
    );
    if (inserted.changes > 0) {
      const lists = await all<ListRow>('SELECT id, name FROM chat_list WHERE user_id = ? AND name = ?', [userId, name]);
      for (const [position, item] of items.entries()) {
        await run('INSERT INTO chat_list_item (list_id, position, data_json) VALUES (?, ?, ?)', [
          lists[0].id, position, JSON.stringify(item),
        ]);
      }
    }
    await run('COMMIT');
    return inserted.changes > 0;
  } catch (error) {
    await run('ROLLBACK');
    throw error;
  }
};

export const addUniqueChatListItem = async (twitchId: string, rawName: string, rawItem: unknown): Promise<number | false> => {
  const name = normalizeChatListName(rawName);
  const item = normalizeChatListItem(rawItem);
  const userId = await getUserId(twitchId);
  await run('BEGIN IMMEDIATE');
  try {
    const lists = await all<ListRow>('SELECT id, name, is_available FROM chat_list WHERE user_id = ? AND name = ?', [userId, name]);
    if (!lists[0]) throw new ChatCommandError(`No existe la lista "${name}". Creala primero con !addlist.`);
    if (!lists[0].is_available) throw new ChatCommandError(`La lista "${name}" está apagada y no acepta elementos.`);
    const rows = await all<{ position: number; data_json: string }>(
      'SELECT position, data_json FROM chat_list_item WHERE list_id = ? ORDER BY position',
      [lists[0].id],
    );
    if (rows.some(({ data_json }) => String(JSON.parse(data_json).key) === String(item.key))) {
      await run('COMMIT');
      return false;
    }
    const position = Math.max(-1, ...rows.map(({ position: current }) => current)) + 1;
    await run('INSERT INTO chat_list_item (list_id, position, data_json) VALUES (?, ?, ?)', [
      lists[0].id, position, JSON.stringify(item),
    ]);
    await run('COMMIT');
    return position + 1;
  } catch (error) {
    await run('ROLLBACK');
    throw error;
  }
};

export const removeChatListItem = async (twitchId: string, rawName: string, rawKey: string): Promise<boolean> => {
  const userId = await getUserId(twitchId);
  const lists = await all<ListRow>('SELECT id, name FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
  if (!lists[0]) throw new ChatCommandError(`No existe la lista "${normalizeChatListName(rawName)}".`);
  const rows = await all<{ id: number; data_json: string }>(
    'SELECT id, data_json FROM chat_list_item WHERE list_id = ? ORDER BY position',
    [lists[0].id],
  );
  const found = rows.find((row) => String(JSON.parse(row.data_json).key) === rawKey);
  if (!found) return false;
  await run('DELETE FROM chat_list_item WHERE id = ?', [found.id]);
  return true;
};

export const removeChatList = async (twitchId: string, rawName: string): Promise<boolean> => {
  const userId = await getUserId(twitchId);
  const result = await run('DELETE FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
  return result.changes > 0;
};

export const cleanChatList = async (twitchId: string, rawName: string): Promise<number> => {
  const userId = await getUserId(twitchId);
  const lists = await all<ListRow>('SELECT id, name FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
  if (!lists[0]) throw new ChatCommandError(`No existe la lista "${normalizeChatListName(rawName)}".`);
  const result = await run('DELETE FROM chat_list_item WHERE list_id = ?', [lists[0].id]);
  return result.changes;
};

export const setChatListAvailability = async (twitchId: string, rawName: string, isAvailable: boolean): Promise<boolean> => {
  const userId = await getUserId(twitchId);
  const result = await run('UPDATE chat_list SET is_available = ? WHERE user_id = ? AND name = ?', [Number(isAvailable), userId, normalizeChatListName(rawName)]);
  return result.changes > 0;
};

export const getChatListAvailability = async (twitchId: string, rawName: string): Promise<boolean | undefined> => {
  const userId = await getUserId(twitchId);
  const rows = await all<{ is_available: number }>('SELECT is_available FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
  return rows[0] ? Boolean(rows[0].is_available) : undefined;
};

export const getChatListTemplateData = async (twitchId: string): Promise<Record<string, Record<string, unknown>>> => {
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
export const updateChatListItem = async (
  twitchId: string,
  rawName: string,
  rawKey: string,
  rawChanges: unknown,
): Promise<boolean> => {
  if (!rawChanges || typeof rawChanges !== 'object' || Array.isArray(rawChanges)) {
    throw new ChatCommandError('Los cambios del elemento deben ser un objeto JSON.');
  }
  const userId = await getUserId(twitchId);
  const lists = await all<ListRow>('SELECT id, name FROM chat_list WHERE user_id = ? AND name = ?', [userId, normalizeChatListName(rawName)]);
  if (!lists[0]) throw new ChatCommandError(`No existe la lista "${normalizeChatListName(rawName)}".`);
  const rows = await all<{ id: number; data_json: string }>(
    'SELECT id, data_json FROM chat_list_item WHERE list_id = ? ORDER BY position',
    [lists[0].id],
  );
  const found = rows.find((row) => String(JSON.parse(row.data_json).key) === rawKey);
  if (!found) return false;
  const current = JSON.parse(found.data_json) as ChatListItem;
  const item = normalizeChatListItem({ ...current, ...rawChanges });
  if (String(item.key) !== String(current.key)) {
    throw new ChatCommandError('La propiedad "key" de un elemento no se puede modificar.');
  }
  await run('UPDATE chat_list_item SET data_json = ? WHERE id = ?', [JSON.stringify(item), found.id]);
  return true;
};

export const getChatLists = async (twitchId: string): Promise<Record<string, ChatListItem[]>> => {
  const userId = await getUserId(twitchId);
  const lists = await all<ListRow>('SELECT id, name FROM chat_list WHERE user_id = ? ORDER BY name', [userId]);
  const result = Object.create(null) as Record<string, ChatListItem[]>;
  for (const list of lists) {
    const items = await all<ItemRow>('SELECT data_json FROM chat_list_item WHERE list_id = ? ORDER BY position', [list.id]);
    result[list.name] = items.map(({ data_json }) => JSON.parse(data_json) as ChatListItem);
  }
  return result;
};
