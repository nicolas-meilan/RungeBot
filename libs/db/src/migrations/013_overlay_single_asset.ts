import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Store one media file per element; any additional files remain in the library, detached. */
export const overlaySingleAssetMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql.raw('ALTER TABLE overlay_action ADD COLUMN asset_id INTEGER REFERENCES overlay_asset(id) ON DELETE RESTRICT').execute(db);
    await sql.raw(`UPDATE overlay_action SET asset_id = (
      SELECT overlay_asset_id FROM overlay_action_asset
      WHERE overlay_action_id = overlay_action.id
      ORDER BY position LIMIT 1
    )`).execute(db);
    await sql.raw('DROP TABLE overlay_action_asset').execute(db);
    await sql.raw('CREATE INDEX idx_overlay_action_asset_id ON overlay_action(asset_id)').execute(db);
  },
};
