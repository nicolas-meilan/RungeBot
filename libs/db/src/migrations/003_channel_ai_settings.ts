import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// The AI settings of each channel, which used to be AI_URL, AI_MODEL, and AI_MEMORY_MESSAGES in the
// .env, plus the text that sends a message to the AI. NULL means the default, like the other settings.
// One ALTER TABLE per column: SQLite adds a single column per statement.
export const channelAiSettingsMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_channel_settings').addColumn('ai_url', 'text').execute();
    await db.schema.alterTable('chat_channel_settings').addColumn('ai_model', 'text').execute();
    await db.schema.alterTable('chat_channel_settings')
      .addColumn('ai_memory_messages', 'integer', (column) => column.check(sql`ai_memory_messages BETWEEN 1 AND 50`))
      .execute();
    await db.schema.alterTable('chat_channel_settings').addColumn('ai_trigger', 'text').execute();
  },
};
