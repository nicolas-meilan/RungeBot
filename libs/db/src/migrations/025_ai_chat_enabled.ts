import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Controls only whether the AI replies to chat mentions. */
export const aiChatEnabledMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_channel_settings').addColumn('ai_chat_enabled', 'integer').execute();
  },
};
