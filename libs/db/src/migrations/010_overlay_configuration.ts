import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** First durable overlay model: move channel URL tokens and add per-trigger, per-action settings. */
export const overlayConfigurationMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql.raw(`CREATE TABLE overlay (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL UNIQUE,
      overlay_token TEXT NOT NULL UNIQUE,
      width INTEGER NOT NULL DEFAULT 1920 CHECK (width BETWEEN 320 AND 7680),
      height INTEGER NOT NULL DEFAULT 1080 CHECK (height BETWEEN 240 AND 4320),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw(`INSERT INTO overlay (user_id, overlay_token)
      SELECT user_id, overlay_token FROM chat_channel_settings`).execute(db);
    // SQLite cannot DROP a column with a UNIQUE constraint. Rebuild the settings table while
    // copying every channel setting, then restore its bot lookup index.
    await sql.raw(`CREATE TABLE chat_channel_settings_new (
      user_id INTEGER PRIMARY KEY,
      bot_id INTEGER,
      allow_mod_admin_commands INTEGER CHECK (allow_mod_admin_commands IN (0, 1)),
      ai_url TEXT,
      ai_model TEXT,
      ai_memory_messages INTEGER CHECK (ai_memory_messages BETWEEN 1 AND 50),
      ai_trigger TEXT,
      allow_mod_panel INTEGER CHECK (allow_mod_panel IN (0, 1)),
      command_prefix TEXT,
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
      FOREIGN KEY (bot_id) REFERENCES bot(id)
    )`).execute(db);
    await sql.raw(`INSERT INTO chat_channel_settings_new (
      user_id, bot_id, allow_mod_admin_commands, ai_url, ai_model,
      ai_memory_messages, ai_trigger, allow_mod_panel, command_prefix
    ) SELECT
      user_id, bot_id, allow_mod_admin_commands, ai_url, ai_model,
      ai_memory_messages, ai_trigger, allow_mod_panel, command_prefix
      FROM chat_channel_settings`).execute(db);
    await sql.raw('DROP TABLE chat_channel_settings').execute(db);
    await sql.raw('ALTER TABLE chat_channel_settings_new RENAME TO chat_channel_settings').execute(db);
    await sql.raw('CREATE INDEX idx_chat_channel_settings_bot_id ON chat_channel_settings(bot_id)').execute(db);
    await sql.raw(`CREATE TABLE overlay_event (
      id INTEGER PRIMARY KEY,
      overlay_id INTEGER NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('command', 'eventsub', 'powerup')),
      event_key TEXT NOT NULL CHECK (length(event_key) BETWEEN 1 AND 120),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      UNIQUE (overlay_id, source, event_key),
      FOREIGN KEY (overlay_id) REFERENCES overlay(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw(`CREATE TABLE overlay_action (
      id INTEGER PRIMARY KEY,
      overlay_event_id INTEGER NOT NULL,
      position INTEGER NOT NULL CHECK (position >= 0),
      type TEXT NOT NULL CHECK (type IN ('media', 'html', 'iframe')),
      duration_seconds INTEGER NOT NULL DEFAULT 10 CHECK (duration_seconds BETWEEN 1 AND 3600),
      config_json TEXT NOT NULL DEFAULT '{}',
      UNIQUE (overlay_event_id, position),
      FOREIGN KEY (overlay_event_id) REFERENCES overlay_event(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw(`CREATE TABLE overlay_asset (
      id INTEGER PRIMARY KEY,
      overlay_id INTEGER NOT NULL,
      storage_key TEXT NOT NULL UNIQUE,
      original_name TEXT NOT NULL,
      media_type TEXT NOT NULL CHECK (media_type IN ('image/png', 'image/gif', 'image/jpeg', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/aac', 'audio/mp4', 'audio/webm', 'video/mp4', 'video/webm', 'text/html', 'text/css', 'text/javascript')),
      size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 52428800),
      created_at INTEGER NOT NULL,
      FOREIGN KEY (overlay_id) REFERENCES overlay(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw(`CREATE TABLE overlay_action_asset (
      overlay_action_id INTEGER NOT NULL,
      overlay_asset_id INTEGER NOT NULL,
      position INTEGER NOT NULL CHECK (position >= 0),
      role TEXT NOT NULL CHECK (role IN ('image', 'audio', 'video', 'html', 'css', 'javascript', 'resource')),
      PRIMARY KEY (overlay_action_id, position),
      FOREIGN KEY (overlay_action_id) REFERENCES overlay_action(id) ON DELETE CASCADE,
      FOREIGN KEY (overlay_asset_id) REFERENCES overlay_asset(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw('CREATE INDEX idx_overlay_event_overlay ON overlay_event(overlay_id)').execute(db);
    await sql.raw('CREATE INDEX idx_overlay_action_event_position ON overlay_action(overlay_event_id, position)').execute(db);
    await sql.raw('CREATE INDEX idx_overlay_asset_overlay ON overlay_asset(overlay_id)').execute(db);
  },
};
