import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Per-channel language for AI replies in chat. NULL inherits the default until the panel selects one. */
export const aiChatLanguageMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_channel_settings').addColumn('ai_chat_language', 'text').execute();
  },
};
