import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// What {COUNTER} shows for each command. The ones from before start at 0.
export const commandCounterMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_command_value').addColumn('counter', 'integer', (column) => column.notNull().defaultTo(0)).execute();
  },
};
