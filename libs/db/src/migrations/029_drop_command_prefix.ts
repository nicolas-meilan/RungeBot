import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Commands always start with !: the channels that had chosen another symbol go back to it. */
export const dropCommandPrefixMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_channel_settings')
      .dropColumn('command_prefix')
      .execute();
  },
};
