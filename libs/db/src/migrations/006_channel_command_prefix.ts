import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// The symbol that starts the chat commands of a channel. NULL means the default (!), like the
// other settings; the bot validates the value (one symbol of COMMAND_PREFIXES).
export const channelCommandPrefixMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_channel_settings')
      .addColumn('command_prefix', 'text')
      .execute();
  },
};
