import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** The names a list cannot have, as of 023. */
const RESERVED_NAMES = ['__proto__', 'prototype', 'constructor'];

/** A list name under the rule of 023: lowercase a-z, numbers, and _, without accents (ñ becomes n). */
const toListName = (name: string, id: number): string => {
  const normalized = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 100);
  return normalized && !RESERVED_NAMES.includes(normalized) ? normalized : `lista${id}`;
};

/**
 * List names follow the rule of command aliases: lowercase letters a-z, numbers, and underscores. Each name is
 * rewritten that way (accents dropped, ñ as n, spaces as _, anything else removed; lista<id> when nothing is
 * left). When two lists of a channel end up with the same name, the first one (the lowest ID) stays and the
 * others go with their items. The table is rebuilt, keeping the IDs, so the database also refuses uppercase.
 */
export const listNamesMigration: Migration = {
  up: async (db: Kysely<any>) => {
    const lists = (await sql<{ id: number; user_id: number; name: string }>`SELECT id, user_id, name FROM chat_list ORDER BY id`.execute(db)).rows;
    const kept = new Map<string, number>();
    const names = new Map<number, string>();
    for (const list of lists) {
      const name = toListName(list.name, list.id);
      const key = `${list.user_id}:${name}`;
      if (kept.has(key)) {
        // Foreign keys are off while migrating, so the items do not go on their own.
        await sql`DELETE FROM chat_list_item WHERE list_id = ${list.id}`.execute(db);
        continue;
      }
      kept.set(key, list.id);
      names.set(list.id, name);
    }

    await sql.raw(`CREATE TABLE chat_list_new (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL CHECK (name = lower(name) AND length(name) BETWEEN 1 AND 100),
      is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
      created_at INTEGER NOT NULL,
      expire_after_minutes INTEGER CHECK (expire_after_minutes IS NULL OR expire_after_minutes > 0),
      on_expire_action TEXT,
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
      UNIQUE (user_id, name)
    )`).execute(db);
    for (const [id, name] of names) {
      await sql`INSERT INTO chat_list_new (id, user_id, name, is_available, created_at, expire_after_minutes, on_expire_action)
        SELECT id, user_id, ${name}, is_available, created_at, expire_after_minutes, on_expire_action FROM chat_list WHERE id = ${id}`.execute(db);
    }
    await sql.raw('DROP TABLE chat_list').execute(db);
    await sql.raw('ALTER TABLE chat_list_new RENAME TO chat_list').execute(db);
    await sql.raw('CREATE INDEX idx_chat_list_user_name ON chat_list(user_id, name)').execute(db);
  },
};
