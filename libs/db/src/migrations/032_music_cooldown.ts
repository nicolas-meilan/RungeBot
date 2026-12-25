import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// The seconds each person waits between two music commands; 0: none.
export const musicCooldownMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('music_settings').addColumn('cooldown_seconds', 'integer', (column) => column.notNull().defaultTo(1)).execute();
  },
};
