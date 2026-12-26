import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// How long the fight of a giveaway lasts. The ones from before take the minimum.
export const giveawayDurationMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('giveaway').addColumn('duration_seconds', 'integer', (column) => column.notNull().defaultTo(60)).execute();
  },
};
