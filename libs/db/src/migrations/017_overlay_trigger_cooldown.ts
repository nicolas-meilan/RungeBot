import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// The seconds a trigger waits after sending an alert before it sends another. NULL means none;
// the bot only holds back the overlay alert (the command or event itself still runs).
export const overlayTriggerCooldownMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('overlay_trigger')
      .addColumn('cooldown_seconds', 'integer')
      .execute();
  },
};
