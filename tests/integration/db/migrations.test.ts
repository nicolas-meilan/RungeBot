import fs from 'fs';
import os from 'os';
import path from 'path';
import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openSqliteDatabase, type Database } from '../../../src/db/database';
import { DatabaseMigrationError, migrateDatabase } from '../../../src/db/migrate';
import { INITIAL_MIGRATION, MIGRATIONS } from '../../../src/db/migrations';

let backupDir: string;
const opened: Database[] = [];

beforeEach(() => {
  backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'twitchbot-migrations-'));
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map((db) => db.close()));
  fs.rmSync(backupDir, { recursive: true, force: true });
});

const open = async (): Promise<Database> => {
  const db = await openSqliteDatabase(':memory:');
  opened.push(db);
  return db;
};

const rows = async <T>(db: Database, query: string): Promise<T[]> => (
  (await sql.raw<T>(query).execute(db.kysely)).rows
);

const schemaOf = (db: Database) => rows<{ name: string; sql: string }>(
  db,
  "SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE 'kysely_%' ORDER BY name",
);

const appliedMigrations = async (db: Database) => (
  (await rows<{ name: string }>(db, 'SELECT name FROM kysely_migration ORDER BY name')).map(({ name }) => name)
);

/** A database created before versioned migrations: the initial schema without a migration table. */
const openLegacyDatabase = async (): Promise<Database> => {
  const db = await open();
  await MIGRATIONS[INITIAL_MIGRATION].up(db.kysely as Kysely<any>);
  await sql`INSERT INTO "user" (twitch_id, username, twitch_username) VALUES ('1', 'someone', 'someone')`.execute(db.kysely);
  return db;
};

const withMigration = (name: string, migration: Migration) => ({ ...MIGRATIONS, [name]: migration });

describe('migrateDatabase', () => {
  it('creates the schema on a new database, without a backup', async () => {
    const db = await open();
    await expect(migrateDatabase(db, { backupDir })).resolves.toEqual({ applied: [INITIAL_MIGRATION], backup: undefined });
    expect(await schemaOf(db)).toEqual(await schemaOf(await openLegacyDatabase()));
    expect(await appliedMigrations(db)).toEqual([INITIAL_MIGRATION]);
    expect(fs.readdirSync(backupDir)).toEqual([]);
  });

  it('does nothing the second time', async () => {
    const db = await open();
    await migrateDatabase(db, { backupDir });
    await expect(migrateDatabase(db, { backupDir })).resolves.toEqual({ applied: [] });
  });

  it('marks a database from before migrations as migrated when its schema matches, keeping its data', async () => {
    const db = await openLegacyDatabase();
    const schema = await schemaOf(db);
    await expect(migrateDatabase(db, { backupDir })).resolves.toEqual({ applied: [] });
    expect(await appliedMigrations(db)).toEqual([INITIAL_MIGRATION]);
    expect(await schemaOf(db)).toEqual(schema);
    expect(await rows(db, 'SELECT username FROM "user"')).toEqual([{ username: 'someone' }]);
    expect(fs.readdirSync(backupDir)).toEqual([]);
  });

  it('changes nothing when a database from before migrations has another schema', async () => {
    const db = await openLegacyDatabase();
    await sql`ALTER TABLE chat_timer ADD COLUMN extra TEXT`.execute(db.kysely);
    const error = await migrateDatabase(db, { backupDir }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DatabaseMigrationError);
    expect((error as Error).message).toBe(
      'The database has no migration history and its schema does not match migration 001_initial (table chat_timer is different). Nothing was changed.',
    );
    expect(await rows(db, "SELECT name FROM sqlite_master WHERE name LIKE 'kysely_%'")).toEqual([]);
  });

  it('backs up an existing database before applying pending migrations', async () => {
    const db = await openLegacyDatabase();
    const migrations = withMigration('900_test', {
      up: async (trx) => {
        await sql`CREATE TABLE added (id INTEGER PRIMARY KEY)`.execute(trx);
      },
    });
    const result = await migrateDatabase(db, { backupDir, migrations });
    expect(result.applied).toEqual(['900_test']);
    expect(path.dirname(result.backup!)).toBe(backupDir);
    expect(path.basename(result.backup!)).toMatch(/^database-\d{8}-\d{6}-pre-migration\.db$/);

    const backup = await openSqliteDatabase(result.backup!);
    try {
      expect(await rows(backup, "SELECT name FROM sqlite_master WHERE name = 'added'")).toEqual([]);
      expect(await rows(backup, 'SELECT username FROM "user"')).toEqual([{ username: 'someone' }]);
    } finally {
      await backup.close();
    }
    expect(await appliedMigrations(db)).toEqual([INITIAL_MIGRATION, '900_test']);
    expect(await rows(db, 'PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
  });

  it('rolls back a failed migration and points to the backup', async () => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir });
    const migrations = withMigration('900_test', {
      up: async (trx) => {
        await sql`CREATE TABLE added (id INTEGER PRIMARY KEY)`.execute(trx);
        throw new Error('broken migration');
      },
    });
    const error = await migrateDatabase(db, { backupDir, migrations }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DatabaseMigrationError);
    expect((error as Error).message).toMatch(
      /^Migration 900_test failed: broken migration The backup from before migrating is .*pre-migration\.db\.$/,
    );
    expect(await rows(db, "SELECT name FROM sqlite_master WHERE name = 'added'")).toEqual([]);
    expect(await appliedMigrations(db)).toEqual([INITIAL_MIGRATION]);
    expect(await rows(db, 'PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
  });

  it('fails when the migrations leave broken foreign keys', async () => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir });
    const migrations = withMigration('900_test', {
      up: async (trx) => {
        await sql`INSERT INTO bot (user_id) VALUES (999)`.execute(trx);
      },
    });
    await expect(migrateDatabase(db, { backupDir, migrations })).rejects.toThrow('Migrations left 1 foreign key violations.');
  });
});
