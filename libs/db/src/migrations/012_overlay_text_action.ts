import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Allow text elements as overlay actions while preserving all existing actions and asset links. */
export const overlayTextActionMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql.raw(`CREATE TABLE overlay_action_new (
      id INTEGER PRIMARY KEY,
      overlay_event_id INTEGER NOT NULL,
      position INTEGER NOT NULL CHECK (position >= 0),
      type TEXT NOT NULL CHECK (type IN ('media', 'html', 'iframe', 'text')),
      duration_seconds INTEGER NOT NULL DEFAULT 10 CHECK (duration_seconds BETWEEN 1 AND 3600),
      config_json TEXT NOT NULL DEFAULT '{}',
      UNIQUE (overlay_event_id, position),
      FOREIGN KEY (overlay_event_id) REFERENCES overlay_event(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw('INSERT INTO overlay_action_new SELECT * FROM overlay_action').execute(db);
    await sql.raw('DROP TABLE overlay_action').execute(db);
    await sql.raw('ALTER TABLE overlay_action_new RENAME TO overlay_action').execute(db);
    await sql.raw('CREATE INDEX idx_overlay_action_event_position ON overlay_action(overlay_event_id, position)').execute(db);
  },
};
