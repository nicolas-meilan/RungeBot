import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// What the stream summary also counts, and the summaries of the streams before the last one.
export const streamHistoryMigration: Migration = {
  up: async (db: Kysely<any>) => {
    for (const column of ['followers', 'subs', 'raids', 'top_raid_viewers']) {
      await sql`ALTER TABLE stream_summary ADD COLUMN ${sql.ref(column)} INTEGER NOT NULL DEFAULT 0`.execute(db);
    }
    await sql`ALTER TABLE stream_summary ADD COLUMN top_raid_id TEXT`.execute(db);
    await sql`ALTER TABLE stream_summary ADD COLUMN top_raid_name TEXT`.execute(db);
    await sql`CREATE TABLE stream_summary_history (
      user_id INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
      started_at INTEGER NOT NULL,
      data_json TEXT NOT NULL,
      PRIMARY KEY (user_id, started_at)
    )`.execute(db);
  },
};
