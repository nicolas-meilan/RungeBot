import { randomUUID } from 'crypto';
import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Some databases went through 009_public_user_id before it created its triggers: they lack the rule that every
// user has a public_id. This gives any user without one a UUID and creates the triggers where they are missing,
// so every database ends with the schema of a new one. Databases that have them do not change.
export const userPublicIdTriggersMigration: Migration = {
  up: async (db: Kysely<any>) => {
    const missing = await db.selectFrom('user').select('id')
      .where((eb) => eb.or([eb('public_id', 'is', null), eb('public_id', '=', '')]))
      .execute();
    for (const user of missing) {
      await db.updateTable('user').set({ public_id: randomUUID() }).where('id', '=', user.id).execute();
    }
    await sql.raw(`CREATE TRIGGER IF NOT EXISTS user_public_id_required_insert
      BEFORE INSERT ON "user" WHEN NEW.public_id IS NULL OR NEW.public_id = ''
      BEGIN SELECT RAISE(ABORT, 'user public_id is required'); END`).execute(db);
    await sql.raw(`CREATE TRIGGER IF NOT EXISTS user_public_id_required_update
      BEFORE UPDATE OF public_id ON "user" WHEN NEW.public_id IS NULL OR NEW.public_id = ''
      BEGIN SELECT RAISE(ABORT, 'user public_id is required'); END`).execute(db);
  },
};
