import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Giveaways: each one with its settings and how it goes, and who joined. A channel has one that is not finished at most.
 * The people of a finished one are forgotten when the next opens; who won stays in its row.
 */
export const giveawaysMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql.raw(`CREATE TABLE giveaway (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      prize TEXT NOT NULL CHECK (prize <> ''),
      command TEXT NOT NULL CHECK (command <> ''),
      allowed_roles TEXT NOT NULL,
      language TEXT NOT NULL CHECK (language IN ('es', 'en')),
      battle_id TEXT,
      battle_url TEXT,
      cry_seconds INTEGER NOT NULL CHECK (cry_seconds BETWEEN 0 AND 600),
      phase TEXT NOT NULL CHECK (phase IN ('open', 'closed', 'fight', 'cry', 'won', 'lost')),
      phase_at INTEGER NOT NULL,
      fought_at INTEGER NOT NULL DEFAULT 0,
      round INTEGER NOT NULL DEFAULT 0,
      fight_seconds INTEGER NOT NULL DEFAULT 0,
      finalist_id INTEGER,
      fallen_id INTEGER,
      cry TEXT,
      winner_name TEXT,
      people INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      ended_at INTEGER,
      CHECK ((battle_id IS NULL) = (battle_url IS NULL)),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw('CREATE UNIQUE INDEX idx_giveaway_current ON giveaway (user_id) WHERE ended_at IS NULL').execute(db);
    await sql.raw('CREATE INDEX idx_giveaway_user ON giveaway (user_id, ended_at)').execute(db);
    await sql.raw(`CREATE TABLE giveaway_entry (
      id INTEGER PRIMARY KEY,
      giveaway_id INTEGER NOT NULL,
      twitch_id TEXT NOT NULL CHECK (twitch_id <> ''),
      name TEXT NOT NULL CHECK (name <> ''),
      color TEXT,
      avatar_url TEXT,
      place INTEGER,
      fallen INTEGER NOT NULL DEFAULT 0 CHECK (fallen IN (0, 1)),
      joined_at INTEGER NOT NULL,
      UNIQUE (giveaway_id, twitch_id),
      FOREIGN KEY (giveaway_id) REFERENCES giveaway(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw('CREATE INDEX idx_giveaway_entry_place ON giveaway_entry (giveaway_id, place)').execute(db);
  },
};
