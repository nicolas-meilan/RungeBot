import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// The Discord channels of each channel (the webhook, encrypted), and what an event posts there. A command's is in its definition.
export const discordMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql`CREATE TABLE discord_channel (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      webhook TEXT NOT NULL
    )`.execute(db);
    await sql`CREATE INDEX discord_channel_user ON discord_channel (user_id)`.execute(db);
    await sql`CREATE TABLE discord_settings (
      user_id INTEGER PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
      share_summary INTEGER NOT NULL DEFAULT 0,
      shared_stream INTEGER,
      language TEXT,
      summary_channel INTEGER,
      share_winners INTEGER NOT NULL DEFAULT 0,
      winner_message TEXT,
      winner_channel INTEGER,
      share_quiet INTEGER NOT NULL DEFAULT 0
    )`.execute(db);
    await db.schema.alterTable('chat_event').addColumn('discord', 'text').execute();
  },
};
