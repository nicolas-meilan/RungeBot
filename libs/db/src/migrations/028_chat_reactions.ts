import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Reactions: what the bot does when someone writes a phrase in the chat, without a command prefix. */
export const chatReactionsMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql.raw(`CREATE TABLE chat_reaction (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      cooldown_seconds INTEGER NOT NULL DEFAULT 30 CHECK (cooldown_seconds BETWEEN 5 AND 86400),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw('CREATE INDEX idx_chat_reaction_user ON chat_reaction (user_id)').execute(db);
    // SQLite's lower() only knows ASCII: the use case lowercases the rest (É).
    await sql.raw(`CREATE TABLE chat_reaction_phrase (
      user_id INTEGER NOT NULL,
      phrase TEXT NOT NULL CHECK (phrase <> '' AND phrase = lower(phrase)),
      chat_reaction_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      PRIMARY KEY (user_id, phrase),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
      FOREIGN KEY (chat_reaction_id) REFERENCES chat_reaction(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw('CREATE INDEX idx_chat_reaction_phrase_reaction ON chat_reaction_phrase (chat_reaction_id)').execute(db);
  },
};
