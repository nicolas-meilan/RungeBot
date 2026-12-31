import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// The last stream of each channel, for the summary image the panel offers when it ends.
export const streamSummaryMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql`CREATE TABLE stream_summary (
      user_id INTEGER PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
      started_at INTEGER NOT NULL,
      twitch_started_at INTEGER NOT NULL,
      seen_at INTEGER NOT NULL,
      ended_at INTEGER
    )`.execute(db);
    await sql`CREATE TABLE stream_summary_viewer (
      user_id INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
      twitch_id TEXT NOT NULL,
      name TEXT NOT NULL,
      messages INTEGER NOT NULL DEFAULT 0,
      songs INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, twitch_id)
    )`.execute(db);
  },
};
