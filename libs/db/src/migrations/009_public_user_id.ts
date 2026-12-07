import { randomUUID } from 'crypto';
import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** A stable, non-sequential identifier for URLs and browser-visible account data. */
export const publicUserIdMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('user').addColumn('public_id', 'text').execute();
    const users = await db.selectFrom('user').select('id').execute();
    for (const user of users) {
      await db.updateTable('user').set({ public_id: randomUUID() }).where('id', '=', user.id).execute();
    }
    await db.schema.createIndex('idx_user_public_id').unique().on('user').column('public_id').execute();
    await sql.raw(`CREATE TRIGGER user_public_id_required_insert
      BEFORE INSERT ON "user" WHEN NEW.public_id IS NULL OR NEW.public_id = ''
      BEGIN SELECT RAISE(ABORT, 'user public_id is required'); END`).execute(db);
    await sql.raw(`CREATE TRIGGER user_public_id_required_update
      BEFORE UPDATE OF public_id ON "user" WHEN NEW.public_id IS NULL OR NEW.public_id = ''
      BEGIN SELECT RAISE(ABORT, 'user public_id is required'); END`).execute(db);
  },
};
