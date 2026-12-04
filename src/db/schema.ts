import type { Database } from './database';

type Run = Database['run'];

const createBaseTables = async (run: Run): Promise<void> => {
  // username is the account name in the bot; twitch_username is the Twitch login linked to it.
  // Both hold the same value until accounts can log in with other platforms.
  await run(`
    CREATE TABLE IF NOT EXISTS "user" (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      twitch_id TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      twitch_username TEXT NOT NULL COLLATE NOCASE UNIQUE
    )
  `);
  // A bot is a user account that chats for one or more channels. Its tokens are in oauth_tokens, like any user.
  await run(`
    CREATE TABLE IF NOT EXISTS bot (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )
  `);
};

const createPermissionTables = async (run: Run): Promise<void> => {
  await run(`
    CREATE TABLE IF NOT EXISTS chat_permission_role (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_key TEXT NOT NULL UNIQUE
        CHECK (role_key = lower(role_key) AND length(role_key) > 0),
      description TEXT NOT NULL,
      sort_order INTEGER NOT NULL UNIQUE
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS chat_permission_role_alias (
      alias TEXT PRIMARY KEY
        CHECK (alias = lower(alias) AND length(alias) > 0),
      role_id INTEGER NOT NULL,
      FOREIGN KEY (role_id) REFERENCES chat_permission_role(id) ON DELETE CASCADE
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS chat_permission_access (
      required_role_id INTEGER NOT NULL,
      viewer_role_id INTEGER NOT NULL,
      PRIMARY KEY (required_role_id, viewer_role_id),
      FOREIGN KEY (required_role_id) REFERENCES chat_permission_role(id) ON DELETE CASCADE,
      FOREIGN KEY (viewer_role_id) REFERENCES chat_permission_role(id) ON DELETE CASCADE
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS chat_builtin_command_permission (
      alias TEXT PRIMARY KEY
        CHECK (alias = lower(alias) AND length(alias) > 0),
      required_role_id INTEGER NOT NULL,
      FOREIGN KEY (required_role_id) REFERENCES chat_permission_role(id) ON DELETE CASCADE
    )
  `);
};

const createChatCommandTables = async (run: Run): Promise<void> => {
  await run(`
    CREATE TABLE IF NOT EXISTS chat_command_value (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      value TEXT NOT NULL,
      description TEXT NOT NULL,
      required_role_id INTEGER NOT NULL REFERENCES chat_permission_role(id),
      is_subcommand INTEGER NOT NULL DEFAULT 0
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS chat_command_alias (
      user_id INTEGER NOT NULL,
      alias TEXT NOT NULL,
      chat_command_value_id INTEGER NOT NULL,
      CHECK (alias = lower(alias) AND length(alias) > 0 AND alias NOT GLOB '*[^a-z0-9]*'),
      PRIMARY KEY (user_id, alias),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
      FOREIGN KEY (chat_command_value_id) REFERENCES chat_command_value(id) ON DELETE CASCADE
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS chat_command_default_value (
      chat_command_value_id INTEGER NOT NULL,
      lookup_value TEXT NOT NULL,
      target_field TEXT NOT NULL,
      values_json TEXT NOT NULL,
      PRIMARY KEY (chat_command_value_id, lookup_value, target_field),
      FOREIGN KEY (chat_command_value_id) REFERENCES chat_command_value(id) ON DELETE CASCADE
    )
  `);
  await run('CREATE INDEX IF NOT EXISTS idx_chat_command_alias_value ON chat_command_alias(chat_command_value_id)');
  await run('CREATE INDEX IF NOT EXISTS idx_chat_command_default_lookup ON chat_command_default_value(chat_command_value_id, lookup_value)');
};

// One row per channel, created when the broadcaster logs in. bot_id stays NULL until the bot logs in.
// Settings columns are NULL until the broadcaster changes them, and NULL means the default value.
const createChannelSettingsTables = async (run: Run): Promise<void> => {
  await run(`
    CREATE TABLE IF NOT EXISTS chat_channel_settings (
      user_id INTEGER PRIMARY KEY,
      bot_id INTEGER,
      overlay_token TEXT NOT NULL UNIQUE,
      allow_mod_admin_commands INTEGER CHECK (allow_mod_admin_commands IN (0, 1)),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
      FOREIGN KEY (bot_id) REFERENCES bot(id)
    )
  `);
  await run('CREATE INDEX IF NOT EXISTS idx_chat_channel_settings_bot_id ON chat_channel_settings(bot_id)');
};

// Key-value variables each user defines for their commands. Values are encrypted with ENCRYPTION_KEY.
const createUserVariableTables = async (run: Run): Promise<void> => {
  await run(`
    CREATE TABLE IF NOT EXISTS user_variable (
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL CHECK (name = upper(name) AND length(name) BETWEEN 1 AND 64 AND name NOT GLOB '*[^A-Z0-9_]*'),
      value TEXT NOT NULL,
      PRIMARY KEY (user_id, name),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )
  `);
};

const createChatEventTables = async (run: Run): Promise<void> => {
  await run(`
    CREATE TABLE IF NOT EXISTS chat_event (
      user_id INTEGER NOT NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('eventsub', 'powerup')),
      event_key TEXT NOT NULL CHECK (event_key = lower(trim(event_key)) AND length(event_key) BETWEEN 1 AND 120),
      action TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, source_type, event_key),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )
  `);
};

const createChatTimerTables = async (run: Run): Promise<void> => {
  await run(`
    CREATE TABLE IF NOT EXISTS chat_timer (
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL CHECK (name = lower(name) AND length(name) BETWEEN 1 AND 60 AND name NOT GLOB '*[^a-z0-9_]*'),
      interval_minutes INTEGER NOT NULL CHECK (interval_minutes BETWEEN 1 AND 1440),
      action TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, name),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )
  `);
};

const createApplicationTables = async (run: Run): Promise<void> => {
  await run(`
    CREATE TABLE IF NOT EXISTS chat_list (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
      expire_after_minutes INTEGER CHECK (expire_after_minutes IS NULL OR expire_after_minutes > 0),
      on_expire_action TEXT,
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
      UNIQUE (user_id, name)
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS chat_list_item (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      data_json TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
      FOREIGN KEY (list_id) REFERENCES chat_list(id) ON DELETE CASCADE,
      UNIQUE (list_id, position)
    )
  `);
  await run('CREATE INDEX IF NOT EXISTS idx_chat_list_user_name ON chat_list(user_id, name)');
  await run('CREATE INDEX IF NOT EXISTS idx_chat_list_item_list_position ON chat_list_item(list_id, position)');
  await run(`
    CREATE TABLE IF NOT EXISTS oauth_tokens (
      user_id INTEGER PRIMARY KEY,
      access_token TEXT NOT NULL,
      refresh_token TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )
  `);
  await run('CREATE INDEX IF NOT EXISTS idx_oauth_tokens_user_id ON oauth_tokens(user_id)');
};

/** Creates the tables and indexes that do not exist yet, in one transaction. */
export const initializeDatabase = async (db: Database): Promise<void> => {
  const { run } = db;
  await run('BEGIN IMMEDIATE');
  try {
    await createBaseTables(run);
    await createPermissionTables(run);
    await createChatCommandTables(run);
    await createChannelSettingsTables(run);
    await createUserVariableTables(run);
    await createChatEventTables(run);
    await createChatTimerTables(run);
    await createApplicationTables(run);
    await run('COMMIT');
  } catch (error) {
    await run('ROLLBACK');
    throw error;
  }
};
