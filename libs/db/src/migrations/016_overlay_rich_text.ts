import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

const PLACEHOLDER = /\{([A-Z][A-Z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;
/** Variables that only mean something with a field: written alone they stay as text. */
const OPEN_VARIABLES = ['ENDPOINT_RESPONSE', 'DATA', 'EVENT'];

type Piece = { text: string } | { variable: string };

/** One line of the old plain text: its `{VARIABLES}` become variable pieces. */
const lineToPieces = (line: string): Piece[] => {
  const pieces: Piece[] = [];
  let offset = 0;
  for (const match of line.matchAll(PLACEHOLDER)) {
    const name = match[1]!;
    if (OPEN_VARIABLES.includes(name)) continue;
    if (match.index > offset) pieces.push({ text: line.slice(offset, match.index) });
    pieces.push({ variable: name });
    offset = match.index + match[0].length;
  }
  if (offset < line.length) pieces.push({ text: line.slice(offset) });
  return pieces;
};

/**
 * Text elements: the plain `text` becomes rich text (`content`, one list of pieces per line) with a
 * `style`. The style keeps the old look: white, centered, 32 px.
 */
export const overlayRichTextMigration: Migration = {
  up: async (db: Kysely<any>) => {
    const rows = await sql<{ id: number; config_json: string }>`SELECT id, config_json FROM overlay_element WHERE type = 'text'`.execute(db);
    for (const { id, config_json: json } of rows.rows) {
      const { text, ...config } = JSON.parse(json) as Record<string, unknown>;
      const plain = typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : '';
      const content = plain.split('\n').map(lineToPieces);
      const next = {
        ...config,
        content,
        style: { preset: 'classic', font: 'sans', size: 32, align: 'center', color: '#ffffff', background: '#000000cc', outline: '#000000' },
      };
      await sql`UPDATE overlay_element SET config_json = ${JSON.stringify(next)} WHERE id = ${id}`.execute(db);
    }
  },
};
