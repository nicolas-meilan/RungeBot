import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Whether the bot runs each channel. last_active_at is the last stream or panel use; a channel without
// either for the configured days pauses (reason 'inactive') until it goes live again. 'manual' is a
// pause from the panel, which only the panel undoes. Existing channels start active now.
export const channelStateMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.createTable('channel_state')
      .addColumn('user_id', 'integer', (column) => column.primaryKey().references('user.id').onDelete('cascade'))
      .addColumn('last_active_at', 'integer', (column) => column.notNull())
      .addColumn('paused_at', 'integer')
      .addColumn('pause_reason', 'text', (column) => column.check(sql`pause_reason IN ('manual', 'inactive')`))
      .addCheckConstraint('channel_state_pause_check', sql`(paused_at IS NULL) = (pause_reason IS NULL)`)
      .execute();
    await sql`INSERT INTO channel_state (user_id, last_active_at) SELECT user_id, ${Date.now()} FROM chat_channel_settings`.execute(db);
  },
};
