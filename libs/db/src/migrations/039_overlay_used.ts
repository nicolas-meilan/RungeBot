import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Whether a page of the overlay ever connected (OBS, normally): the home suggests adding it only until then.
export const overlayUsedMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('overlay').addColumn('used', 'integer', (column) => column.notNull().defaultTo(0)).execute();
  },
};
