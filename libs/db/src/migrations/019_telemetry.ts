import { randomUUID } from 'crypto';
import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Anonymous telemetry. Every account gets a random telemetry ID, never derived from its Twitch ID nor shown in
// the panel (public_id is), the version of the terms it accepted (NULL until it does), and its own switch for
// sharing statistics (on by default: opt-out, announced when the terms are accepted). The installation gets one
// random ID in a single-row table. Nothing is sent until some account accepts the terms.
export const telemetryMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('user').addColumn('telemetry_id', 'text').execute();
    await db.schema.alterTable('user').addColumn('terms_accepted_version', 'text').execute();
    await db.schema.alterTable('user')
      .addColumn('share_stats', 'integer', (column) => column.notNull().defaultTo(1).check(sql`share_stats IN (0, 1)`))
      .execute();
    const users = await db.selectFrom('user').select('id').execute();
    for (const user of users) {
      await db.updateTable('user').set({ telemetry_id: randomUUID() }).where('id', '=', user.id).execute();
    }
    await db.schema.createIndex('idx_user_telemetry_id').unique().on('user').column('telemetry_id').execute();
    await sql.raw(`CREATE TRIGGER user_telemetry_id_required_insert
      BEFORE INSERT ON "user" WHEN NEW.telemetry_id IS NULL OR NEW.telemetry_id = ''
      BEGIN SELECT RAISE(ABORT, 'user telemetry_id is required'); END`).execute(db);
    await sql.raw(`CREATE TRIGGER user_telemetry_id_required_update
      BEFORE UPDATE OF telemetry_id ON "user" WHEN NEW.telemetry_id IS NULL OR NEW.telemetry_id = ''
      BEGIN SELECT RAISE(ABORT, 'user telemetry_id is required'); END`).execute(db);

    await db.schema.createTable('installation')
      .addColumn('id', 'integer', (column) => column.primaryKey().check(sql`id = 1`))
      .addColumn('telemetry_id', 'text', (column) => column.notNull().check(sql`telemetry_id <> ''`))
      .addColumn('created_at', 'integer', (column) => column.notNull())
      .execute();
    await db.insertInto('installation').values({ id: 1, telemetry_id: randomUUID(), created_at: Date.now() }).execute();
  },
};
