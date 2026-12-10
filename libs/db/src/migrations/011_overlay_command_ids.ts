import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';
import { getBuiltinCommands } from '@runge-bot/core/configuration/builtinCommands';

type LegacyOverlayCommand = {
  overlay_event_id: number;
  overlay_id: number;
  event_key: string;
  command_value_id: number | null;
};

/** Re-key alias-based overlay configurations to their shared command identity. */
export const overlayCommandIdsMigration: Migration = {
  up: async (db: Kysely<any>) => {
    const rows = (await sql<LegacyOverlayCommand>`
      SELECT event.id AS overlay_event_id, event.overlay_id, event.event_key,
        alias.chat_command_value_id AS command_value_id
      FROM overlay_event AS event
      JOIN overlay ON overlay.id = event.overlay_id
      LEFT JOIN chat_command_alias AS alias
        ON alias.user_id = overlay.user_id AND alias.alias = event.event_key
      WHERE event.source = 'command'
      ORDER BY event.overlay_id, event.id
    `.execute(db)).rows;
    const builtins = new Set(getBuiltinCommands().map((command) => command.slice(1)));

    for (const row of rows) {
      const key = row.command_value_id !== null
        ? `custom:${row.command_value_id}`
        : builtins.has(row.event_key) ? `builtin:${row.event_key}` : undefined;
      if (!key || key === row.event_key) continue;

      const existing = await sql<{ id: number; enabled: number }>`
        SELECT id, enabled FROM overlay_event
        WHERE overlay_id = ${row.overlay_id} AND source = 'command' AND event_key = ${key}
      `.execute(db);
      const target = existing.rows[0];
      if (!target) {
        await sql`UPDATE overlay_event SET event_key = ${key} WHERE id = ${row.overlay_event_id}`.execute(db);
        continue;
      }

      const positions = await sql<{ max_position: number | null }>`
        SELECT MAX(position) AS max_position FROM overlay_action WHERE overlay_event_id = ${target.id}
      `.execute(db);
      const offset = (positions.rows[0]?.max_position ?? -1) + 1;
      await sql`UPDATE overlay_action SET overlay_event_id = ${target.id}, position = position + ${offset}
        WHERE overlay_event_id = ${row.overlay_event_id}`.execute(db);
      await sql`UPDATE overlay_event SET enabled = CASE WHEN enabled = 1 OR ${target.enabled} = 1 THEN 1 ELSE 0 END
        WHERE id = ${target.id}`.execute(db);
      await sql`DELETE FROM overlay_event WHERE id = ${row.overlay_event_id}`.execute(db);
    }
  },
};
