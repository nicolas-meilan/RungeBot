import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Removes what only SQLite understands from the schema: COLLATE NOCASE (usernames are stored in
// lowercase and checked), GLOB checks (the code validates those names), AUTOINCREMENT (IDs stay
// INTEGER PRIMARY KEY), and the unixepoch() defaults (the code always sets created_at).
// Every table keeps its rows and IDs.

type RebuiltTable = {
  name: string;
  ddl: string;
  columns: string[];
  indexes?: string[];
};

const TABLES: RebuiltTable[] = [
  {
    name: 'user',
    ddl: `
    CREATE TABLE "user" (
      id INTEGER PRIMARY KEY,
      twitch_id TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE CHECK (username = lower(username)),
      twitch_username TEXT NOT NULL UNIQUE CHECK (twitch_username = lower(twitch_username))
    )`,
    columns: ['id', 'twitch_id', 'username', 'twitch_username'],
  },
  {
    name: 'bot',
    ddl: `
    CREATE TABLE bot (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL UNIQUE,
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`,
    columns: ['id', 'user_id'],
  },
  {
    name: 'chat_permission_role',
    ddl: `
    CREATE TABLE chat_permission_role (
      id INTEGER PRIMARY KEY,
      role_key TEXT NOT NULL UNIQUE
        CHECK (role_key = lower(role_key) AND length(role_key) > 0),
      description TEXT NOT NULL,
      sort_order INTEGER NOT NULL UNIQUE
    )`,
    columns: ['id', 'role_key', 'description', 'sort_order'],
  },
  {
    name: 'chat_command_value',
    ddl: `
    CREATE TABLE chat_command_value (
      id INTEGER PRIMARY KEY,
      value TEXT NOT NULL,
      description TEXT NOT NULL,
      required_role_id INTEGER NOT NULL REFERENCES chat_permission_role(id),
      is_subcommand INTEGER NOT NULL DEFAULT 0
    )`,
    columns: ['id', 'value', 'description', 'required_role_id', 'is_subcommand'],
  },
  {
    name: 'chat_command_alias',
    ddl: `
    CREATE TABLE chat_command_alias (
      user_id INTEGER NOT NULL,
      alias TEXT NOT NULL,
      chat_command_value_id INTEGER NOT NULL,
      CHECK (alias = lower(alias) AND length(alias) > 0),
      PRIMARY KEY (user_id, alias),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
      FOREIGN KEY (chat_command_value_id) REFERENCES chat_command_value(id) ON DELETE CASCADE
    )`,
    columns: ['user_id', 'alias', 'chat_command_value_id'],
    indexes: ['CREATE INDEX idx_chat_command_alias_value ON chat_command_alias(chat_command_value_id)'],
  },
  {
    name: 'user_variable',
    ddl: `
    CREATE TABLE user_variable (
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL CHECK (name = upper(name) AND length(name) BETWEEN 1 AND 64),
      value TEXT NOT NULL,
      PRIMARY KEY (user_id, name),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`,
    columns: ['user_id', 'name', 'value'],
  },
  {
    name: 'chat_timer',
    ddl: `
    CREATE TABLE chat_timer (
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL CHECK (name = lower(name) AND length(name) BETWEEN 1 AND 60),
      interval_minutes INTEGER NOT NULL CHECK (interval_minutes BETWEEN 1 AND 1440),
      action TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, name),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`,
    columns: ['user_id', 'name', 'interval_minutes', 'action', 'description'],
  },
  {
    name: 'chat_list',
    ddl: `
    CREATE TABLE chat_list (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
      created_at INTEGER NOT NULL,
      expire_after_minutes INTEGER CHECK (expire_after_minutes IS NULL OR expire_after_minutes > 0),
      on_expire_action TEXT,
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
      UNIQUE (user_id, name)
    )`,
    columns: ['id', 'user_id', 'name', 'is_available', 'created_at', 'expire_after_minutes', 'on_expire_action'],
    indexes: ['CREATE INDEX idx_chat_list_user_name ON chat_list(user_id, name)'],
  },
  {
    name: 'chat_list_item',
    ddl: `
    CREATE TABLE chat_list_item (
      id INTEGER PRIMARY KEY,
      list_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      data_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (list_id) REFERENCES chat_list(id) ON DELETE CASCADE,
      UNIQUE (list_id, position)
    )`,
    columns: ['id', 'list_id', 'position', 'data_json', 'created_at'],
    indexes: ['CREATE INDEX idx_chat_list_item_list_position ON chat_list_item(list_id, position)'],
  },
];

/**
 * Rebuilds a table with a new definition, keeping its rows. Needs foreign keys off (migrateDatabase
 * turns them off). legacy_alter_table keeps the other tables' foreign keys pointing to the original
 * name while the old table is renamed.
 */
const rebuildTable = async (db: Kysely<any>, { name, ddl, columns, indexes = [] }: RebuiltTable): Promise<void> => {
  const old = `${name}_old`;
  const columnList = columns.join(', ');
  await sql.raw(`ALTER TABLE "${name}" RENAME TO "${old}"`).execute(db);
  await sql.raw(ddl).execute(db);
  await sql.raw(`INSERT INTO "${name}" (${columnList}) SELECT ${columnList} FROM "${old}"`).execute(db);
  await sql.raw(`DROP TABLE "${old}"`).execute(db);
  for (const index of indexes) await sql.raw(index).execute(db);
};

export const portableSchemaMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql`PRAGMA legacy_alter_table = ON`.execute(db);
    try {
      for (const table of TABLES) await rebuildTable(db, table);
    } finally {
      await sql`PRAGMA legacy_alter_table = OFF`.execute(db);
    }
    // SQLite never drops sqlite_sequence; without AUTOINCREMENT tables its rows are unused.
    await sql`DELETE FROM sqlite_sequence`.execute(db);
    const violations = (await sql`PRAGMA foreign_key_check`.execute(db)).rows;
    if (violations.length > 0) throw new Error(`The rebuilt tables have ${violations.length} foreign key violations.`);
  },
};
