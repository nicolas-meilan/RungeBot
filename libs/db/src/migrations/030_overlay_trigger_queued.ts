import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Whether the alerts of a trigger wait for the other queued ones instead of showing at once. NULL: no.
export const overlayTriggerQueuedMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('overlay_trigger').addColumn('queued', 'integer').execute();
  },
};
