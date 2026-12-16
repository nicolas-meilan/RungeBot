import type { Migration } from 'kysely/migration';
import type { Kysely } from 'kysely';
import type { Tables } from '../tables';

export const listActionsMigration: Migration = {
  up: async (db: Kysely<Tables>) => {
    await db.schema.alterTable('chat_list').addColumn('deny_duplicate_keys', 'integer', (column) => column.notNull().defaultTo(0)).execute();
    await db.schema.alterTable('chat_list').addColumn('on_add_action', 'text').execute();
    await db.schema.alterTable('chat_list').addColumn('on_remove_action', 'text').execute();
  },
  down: async (db: Kysely<Tables>) => {
    await db.schema.alterTable('chat_list').dropColumn('deny_duplicate_keys').execute();
    await db.schema.alterTable('chat_list').dropColumn('on_add_action').execute();
    await db.schema.alterTable('chat_list').dropColumn('on_remove_action').execute();
  },
};
