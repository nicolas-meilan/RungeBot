import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Use domain names for overlay triggers and the elements displayed for each trigger. */
export const overlayTriggerElementsMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql.raw('ALTER TABLE overlay_event RENAME TO overlay_trigger').execute(db);
    await sql.raw('ALTER TABLE overlay_trigger RENAME COLUMN event_key TO trigger_key').execute(db);
    await sql.raw('ALTER TABLE overlay_action RENAME TO overlay_element').execute(db);
    await sql.raw('ALTER TABLE overlay_element RENAME COLUMN overlay_event_id TO overlay_trigger_id').execute(db);
    await sql.raw('DROP INDEX idx_overlay_event_overlay').execute(db);
    await sql.raw('DROP INDEX idx_overlay_action_event_position').execute(db);
    await sql.raw('DROP INDEX idx_overlay_action_asset_id').execute(db);
    await sql.raw('CREATE INDEX idx_overlay_trigger_overlay ON overlay_trigger(overlay_id)').execute(db);
    await sql.raw('CREATE INDEX idx_overlay_element_trigger_position ON overlay_element(overlay_trigger_id, position)').execute(db);
    await sql.raw('CREATE INDEX idx_overlay_element_asset_id ON overlay_element(asset_id)').execute(db);
  },
};
