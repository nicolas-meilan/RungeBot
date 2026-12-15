import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Configurable per-channel cooldown between AI replies. */
export const aiCooldownMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_channel_settings')
      .addColumn('ai_cooldown_seconds', 'integer', (column) => column.check(sql`ai_cooldown_seconds BETWEEN 0 AND 3600`))
      .execute();
  },
};
