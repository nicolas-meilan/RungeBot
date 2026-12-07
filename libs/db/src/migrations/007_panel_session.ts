import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Panel sessions, kept across restarts. The cookie holds a random ID; only its SHA-256 is stored.
// Each session keeps the (encrypted) refresh token of its panel login to read again which channels
// the account moderates: the session lasts while Twitch accepts that token.
export const panelSessionMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.createTable('panel_session')
      .addColumn('id_hash', 'text', (column) => column.primaryKey())
      .addColumn('user_id', 'integer', (column) => column.notNull().references('user.id').onDelete('cascade'))
      .addColumn('refresh_token', 'text', (column) => column.notNull())
      .addColumn('moderated_twitch_ids', 'text', (column) => column.notNull())
      .addColumn('moderation_checked_at', 'integer', (column) => column.notNull())
      .addColumn('last_seen_at', 'integer', (column) => column.notNull())
      .addColumn('expires_at', 'integer', (column) => column.notNull())
      .execute();
    await db.schema.createIndex('idx_panel_session_user_id').on('panel_session').column('user_id').execute();
    await db.schema.createIndex('idx_panel_session_expires_at').on('panel_session').column('expires_at').execute();
  },
};
