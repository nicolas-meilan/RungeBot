import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// What the streamer writes to go with the picture of a stream in Discord.
export const discordSummaryMessageMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('discord_settings').addColumn('summary_message', 'text').execute();
  },
};
