import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Whether the person chose their username in the bot. New accounts get a generic one (chosen = 0)
// and the panel asks them to change it. Accounts that already exist keep their username (their
// Twitch login) as chosen: the column default fills them.
export const userChosenUsernameMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('user')
      .addColumn('username_chosen', 'integer', (column) => column.notNull().defaultTo(1)
        .check(sql`username_chosen IN (0, 1)`))
      .execute();
  },
};
