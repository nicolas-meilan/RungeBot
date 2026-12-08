import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';
import { getOverlayAssetsDir } from '@runge-bot/config/paths';

/** The media types of 015; later migrations must not read the current list from the code. */
const MEDIA_TYPES = [
  'image/png', 'image/gif', 'image/jpeg',
  'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/aac', 'audio/mp4', 'audio/webm',
  'video/mp4', 'video/webm',
];

type LegacyAsset = {
  id: number;
  overlay_id: number;
  storage_key: string;
  original_name: string;
  media_type: string;
  size_bytes: number;
  created_at: number;
};

const assetFile = (storageKey: string): string => path.join(getOverlayAssetsDir(), storageKey);

/**
 * Overlay triggers point to what fires them with typed columns: a stored command through a
 * foreign key (its triggers go with it, so a reused ID never inherits them), a built-in by
 * alias, and Twitch events and rewards by key. Elements gain a delay, and each one is media with
 * exactly one file or another type without one. Files gain their SHA-256 (read from disk) so
 * imports reuse them; files without content on disk, of a type that is no longer allowed, or
 * repeated within a channel are dropped, and the elements that pointed to them with them (a
 * repeated file is replaced by the first one). Files on disk are never touched here, since the
 * migration may roll back: the server removes the ones no row uses when it starts.
 */
export const overlayTypedTriggersMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql.raw('ALTER TABLE overlay RENAME COLUMN overlay_token TO token').execute(db);

    // Files: keep one row per channel and content, with its SHA-256.
    const assets = (await sql<LegacyAsset>`SELECT * FROM overlay_asset ORDER BY id`.execute(db)).rows;
    const kept = new Map<string, number>();
    const replacedBy = new Map<number, number | null>();
    const rows: Array<LegacyAsset & { sha256: string }> = [];
    for (const asset of assets) {
      const file = assetFile(asset.storage_key);
      if (!MEDIA_TYPES.includes(asset.media_type) || !/^[0-9a-f-]{36}$/i.test(asset.storage_key) || !existsSync(file)) {
        replacedBy.set(asset.id, null);
        continue;
      }
      const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
      const duplicateOf = kept.get(`${asset.overlay_id}:${sha256}`);
      if (duplicateOf !== undefined) {
        replacedBy.set(asset.id, duplicateOf);
        continue;
      }
      kept.set(`${asset.overlay_id}:${sha256}`, asset.id);
      rows.push({ ...asset, original_name: asset.original_name.slice(0, 200) || 'asset', sha256 });
    }

    await sql.raw(`CREATE TABLE overlay_asset_new (
      id INTEGER PRIMARY KEY,
      overlay_id INTEGER NOT NULL,
      storage_key TEXT NOT NULL UNIQUE,
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
      original_name TEXT NOT NULL CHECK (length(original_name) BETWEEN 1 AND 200),
      media_type TEXT NOT NULL CHECK (media_type IN (${MEDIA_TYPES.map((type) => `'${type}'`).join(', ')})),
      size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 52428800),
      created_at INTEGER NOT NULL,
      UNIQUE (overlay_id, sha256),
      FOREIGN KEY (overlay_id) REFERENCES overlay(id) ON DELETE CASCADE
    )`).execute(db);
    for (const row of rows) {
      await sql`INSERT INTO overlay_asset_new (id, overlay_id, storage_key, sha256, original_name, media_type, size_bytes, created_at)
        VALUES (${row.id}, ${row.overlay_id}, ${row.storage_key}, ${row.sha256}, ${row.original_name}, ${row.media_type}, ${row.size_bytes}, ${row.created_at})`.execute(db);
    }
    for (const [assetId, target] of replacedBy) {
      if (target === null) {
        await sql`DELETE FROM overlay_element WHERE asset_id = ${assetId}`.execute(db);
      } else {
        await sql`UPDATE overlay_element SET asset_id = ${target} WHERE asset_id = ${assetId}`.execute(db);
      }
    }
    await sql.raw('DROP TABLE overlay_asset').execute(db);
    await sql.raw('ALTER TABLE overlay_asset_new RENAME TO overlay_asset').execute(db);

    // Triggers: typed columns. A command must still exist and belong to the overlay's channel.
    await sql.raw(`CREATE TABLE overlay_trigger_new (
      id INTEGER PRIMARY KEY,
      overlay_id INTEGER NOT NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('command', 'builtin', 'eventsub', 'powerup')),
      chat_command_value_id INTEGER,
      builtin_command TEXT CHECK (builtin_command = lower(builtin_command) AND length(builtin_command) BETWEEN 1 AND 50),
      event_key TEXT CHECK (event_key = lower(event_key) AND length(event_key) BETWEEN 1 AND 120),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      CHECK ((source_type = 'command') = (chat_command_value_id IS NOT NULL)),
      CHECK ((source_type = 'builtin') = (builtin_command IS NOT NULL)),
      CHECK ((source_type IN ('eventsub', 'powerup')) = (event_key IS NOT NULL)),
      FOREIGN KEY (overlay_id) REFERENCES overlay(id) ON DELETE CASCADE,
      FOREIGN KEY (chat_command_value_id) REFERENCES chat_command_value(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw(`INSERT INTO overlay_trigger_new (id, overlay_id, source_type, chat_command_value_id, enabled)
      SELECT old.id, old.overlay_id, 'command', CAST(substr(old.trigger_key, 8) AS INTEGER), old.enabled
      FROM overlay_trigger AS old
      JOIN overlay ON overlay.id = old.overlay_id
      WHERE old.source = 'command' AND old.trigger_key GLOB 'custom:[0-9]*'
        AND EXISTS (
          SELECT 1 FROM chat_command_alias AS alias
          WHERE alias.chat_command_value_id = CAST(substr(old.trigger_key, 8) AS INTEGER) AND alias.user_id = overlay.user_id
        )`).execute(db);
    await sql.raw(`INSERT INTO overlay_trigger_new (id, overlay_id, source_type, builtin_command, enabled)
      SELECT id, overlay_id, 'builtin', lower(substr(trigger_key, 9)), enabled FROM overlay_trigger
      WHERE source = 'command' AND trigger_key GLOB 'builtin:?*'`).execute(db);
    await sql.raw(`INSERT INTO overlay_trigger_new (id, overlay_id, source_type, event_key, enabled)
      SELECT id, overlay_id, source, lower(trigger_key), enabled FROM overlay_trigger
      WHERE source IN ('eventsub', 'powerup')`).execute(db);
    await sql.raw('DROP TABLE overlay_trigger').execute(db);
    await sql.raw('ALTER TABLE overlay_trigger_new RENAME TO overlay_trigger').execute(db);
    await sql.raw(`CREATE UNIQUE INDEX uq_overlay_trigger_command ON overlay_trigger(overlay_id, chat_command_value_id)
      WHERE chat_command_value_id IS NOT NULL`).execute(db);
    await sql.raw(`CREATE UNIQUE INDEX uq_overlay_trigger_builtin ON overlay_trigger(overlay_id, builtin_command)
      WHERE builtin_command IS NOT NULL`).execute(db);
    await sql.raw(`CREATE UNIQUE INDEX uq_overlay_trigger_event ON overlay_trigger(overlay_id, source_type, event_key)
      WHERE event_key IS NOT NULL`).execute(db);
    await sql.raw('CREATE INDEX idx_overlay_trigger_command ON overlay_trigger(chat_command_value_id)').execute(db);

    // Elements: the ones of dropped triggers go, positions are renumbered from 0 per trigger.
    await sql.raw(`CREATE TABLE overlay_element_new (
      id INTEGER PRIMARY KEY,
      overlay_trigger_id INTEGER NOT NULL,
      position INTEGER NOT NULL CHECK (position >= 0),
      type TEXT NOT NULL CHECK (type IN ('media', 'html', 'iframe', 'text')),
      duration_seconds INTEGER NOT NULL DEFAULT 10 CHECK (duration_seconds BETWEEN 1 AND 3600),
      delay_seconds INTEGER NOT NULL DEFAULT 0 CHECK (delay_seconds BETWEEN 0 AND 3600),
      config_json TEXT NOT NULL DEFAULT '{}',
      asset_id INTEGER,
      CHECK ((type = 'media') = (asset_id IS NOT NULL)),
      UNIQUE (overlay_trigger_id, position),
      FOREIGN KEY (overlay_trigger_id) REFERENCES overlay_trigger(id) ON DELETE CASCADE,
      FOREIGN KEY (asset_id) REFERENCES overlay_asset(id)
    )`).execute(db);
    await sql.raw(`INSERT INTO overlay_element_new (id, overlay_trigger_id, position, type, duration_seconds, config_json, asset_id)
      SELECT element.id, element.overlay_trigger_id,
        (SELECT COUNT(*) FROM overlay_element AS earlier
          WHERE earlier.overlay_trigger_id = element.overlay_trigger_id
            AND (earlier.type = 'media') = (earlier.asset_id IS NOT NULL)
            AND earlier.position < element.position),
        element.type, element.duration_seconds, element.config_json,
        CASE WHEN element.type = 'media' THEN element.asset_id END
      FROM overlay_element AS element
      WHERE element.overlay_trigger_id IN (SELECT id FROM overlay_trigger)
        AND (element.type = 'media') = (element.asset_id IS NOT NULL)`).execute(db);
    await sql.raw('DROP TABLE overlay_element').execute(db);
    await sql.raw('ALTER TABLE overlay_element_new RENAME TO overlay_element').execute(db);
    await sql.raw('CREATE INDEX idx_overlay_element_asset ON overlay_element(asset_id)').execute(db);
  },
};
