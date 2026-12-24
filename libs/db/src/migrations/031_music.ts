import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Song requests: each channel's settings, its keys of the providers of songs (encrypted), the commands it changed, the songs waiting (the first one is playing),
 * and its playlist. A channel without rows has music turned off and every default.
 */
export const musicMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql.raw(`CREATE TABLE music_settings (
      user_id INTEGER PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
      video_visible INTEGER NOT NULL DEFAULT 1 CHECK (video_visible IN (0, 1)),
      separate_source INTEGER NOT NULL DEFAULT 0 CHECK (separate_source IN (0, 1)),
      x INTEGER NOT NULL DEFAULT 1400 CHECK (x >= 0),
      y INTEGER NOT NULL DEFAULT 770 CHECK (y >= 0),
      width INTEGER NOT NULL DEFAULT 480 CHECK (width >= 200),
      height INTEGER NOT NULL DEFAULT 270 CHECK (height >= 200),
      volume INTEGER NOT NULL DEFAULT 50 CHECK (volume BETWEEN 0 AND 100),
      paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
      queue_limit INTEGER NOT NULL DEFAULT 20 CHECK (queue_limit BETWEEN 1 AND 100),
      user_limit INTEGER NOT NULL DEFAULT 3 CHECK (user_limit BETWEEN 1 AND 100),
      max_duration_seconds INTEGER CHECK (max_duration_seconds BETWEEN 30 AND 86400),
      playlist_enabled INTEGER NOT NULL DEFAULT 1 CHECK (playlist_enabled IN (0, 1)),
      playlist_only INTEGER NOT NULL DEFAULT 0 CHECK (playlist_only IN (0, 1)),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw(`CREATE TABLE music_exempt_role (
      user_id INTEGER NOT NULL,
      role_id INTEGER NOT NULL,
      PRIMARY KEY (user_id, role_id),
      FOREIGN KEY (user_id) REFERENCES music_settings(user_id) ON DELETE CASCADE,
      FOREIGN KEY (role_id) REFERENCES chat_permission_role(id)
    )`).execute(db);
    await sql.raw(`CREATE TABLE music_provider_key (
      user_id INTEGER NOT NULL,
      provider TEXT NOT NULL CHECK (provider <> ''),
      api_key TEXT NOT NULL,
      PRIMARY KEY (user_id, provider),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw(`CREATE TABLE music_command (
      user_id INTEGER NOT NULL,
      command TEXT NOT NULL CHECK (command <> ''),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      PRIMARY KEY (user_id, command),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw(`CREATE TABLE music_command_role (
      user_id INTEGER NOT NULL,
      command TEXT NOT NULL,
      role_id INTEGER NOT NULL,
      PRIMARY KEY (user_id, command, role_id),
      FOREIGN KEY (user_id, command) REFERENCES music_command(user_id, command) ON DELETE CASCADE,
      FOREIGN KEY (role_id) REFERENCES chat_permission_role(id)
    )`).execute(db);
    await sql.raw(`CREATE TABLE music_queue_item (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      provider TEXT NOT NULL CHECK (provider <> ''),
      track_id TEXT NOT NULL CHECK (track_id <> ''),
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      requester_twitch_id TEXT,
      requester_name TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw('CREATE INDEX idx_music_queue_item_user ON music_queue_item (user_id, position)').execute(db);
    await sql.raw(`CREATE TABLE music_playlist_item (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      provider TEXT NOT NULL CHECK (provider <> ''),
      track_id TEXT NOT NULL CHECK (track_id <> ''),
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      UNIQUE (user_id, provider, track_id),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`).execute(db);
  },
};
