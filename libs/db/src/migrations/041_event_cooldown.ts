import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// The wait of an event between one run and the next, and when it last ran, so that it survives a restart.
export const eventCooldownMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_event').addColumn('cooldown_seconds', 'integer').execute();
    await db.schema.alterTable('chat_event').addColumn('last_run_at', 'integer').execute();
  },
};
