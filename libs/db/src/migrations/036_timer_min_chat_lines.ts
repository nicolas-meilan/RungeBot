import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Chat messages a timer waits for before it speaks. 0 (every timer from before) never waits.
export const timerMinChatLinesMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_timer').addColumn('min_chat_lines', 'integer', (column) => column.notNull().defaultTo(0)).execute();
  },
};
