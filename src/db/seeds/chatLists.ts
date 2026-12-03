import fs from 'fs';
import path from 'path';
import { normalizeChatListName } from '../chatLists';
import { all, run } from './database';

type SeedChatList = {
  name: string;
  isAvailable: boolean;
  items: Record<string, unknown>[];
};

const OWNER_USERNAME_PLACEHOLDER = '{OWNER_USERNAME}';

const loadSeedChatLists = (): SeedChatList[] => {
  const seedPath = path.resolve(__dirname, '../../../data/chat-lists.json');
  const parsed: unknown = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('Chat list seed file must contain an array.');

  const seen = new Set<string>();
  return parsed.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid chat list in seed file.');
    const seed = entry as Partial<SeedChatList>;
    if (typeof seed.name !== 'string' || !Array.isArray(seed.items)) {
      throw new Error('Seeded chat lists require a name and an items array.');
    }
    const name = normalizeChatListName(seed.name);
    if (!name || name.length > 100) throw new Error(`Invalid seeded chat list name "${seed.name}".`);
    if (seen.has(name)) throw new Error(`Duplicate seeded chat list "${name}".`);
    seen.add(name);
    const keys = new Set<string>();
    for (const item of seed.items) {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !('key' in item) || !('value' in item)) {
        throw new Error(`Seeded items of "${name}" must be objects with key and value.`);
      }
      const key = String((item as Record<string, unknown>).key);
      if (keys.has(key)) throw new Error(`Duplicate key "${key}" in seeded chat list "${name}".`);
      keys.add(key);
    }
    return { name, isAvailable: seed.isAvailable !== false, items: seed.items };
  });
};

const replaceOwnerUsername = (value: unknown, ownerUsername: string): unknown => {
  if (typeof value === 'string') return value.split(OWNER_USERNAME_PLACEHOLDER).join(ownerUsername);
  if (Array.isArray(value)) return value.map((child) => replaceOwnerUsername(child, ownerUsername));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([field, child]) => [field, replaceOwnerUsername(child, ownerUsername)]),
    );
  }
  return value;
};

/**
 * Creates the seeded lists that are missing. With force, seeded lists are reset to the seed
 * contents, which removes any items added since.
 */
export const seedChatListsForOwner = async (
  userId: number,
  ownerUsername: string,
  force = false,
): Promise<void> => {
  const normalizedOwner = ownerUsername.trim().replace(/^@/, '').toLowerCase();
  for (const list of loadSeedChatLists()) {
    const existing = await all<{ id: number }>(
      'SELECT id FROM chat_list WHERE user_id = ? AND name = ?',
      [userId, list.name],
    );
    if (existing.length > 0 && !force) continue;

    let listId: number;
    if (existing.length > 0) {
      listId = existing[0].id;
      await run('DELETE FROM chat_list_item WHERE list_id = ?', [listId]);
      await run('UPDATE chat_list SET is_available = ? WHERE id = ?', [Number(list.isAvailable), listId]);
    } else {
      const inserted = await run(
        'INSERT INTO chat_list (user_id, name, created_at, is_available) VALUES (?, ?, ?, ?)',
        [userId, list.name, Date.now(), Number(list.isAvailable)],
      );
      listId = inserted.lastID;
    }

    for (const [position, item] of list.items.entries()) {
      await run(
        'INSERT INTO chat_list_item (list_id, position, data_json) VALUES (?, ?, ?)',
        [listId, position, JSON.stringify(replaceOwnerUsername(item, normalizedOwner))],
      );
    }
  }
};
