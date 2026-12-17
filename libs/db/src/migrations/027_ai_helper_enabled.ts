import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Controls whether the panel offers the AI helper. NULL: the default, on. */
export const aiHelperEnabledMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_channel_settings').addColumn('ai_helper_enabled', 'integer').execute();
  },
};
