import fs from 'fs';
import path from 'path';
import { sql, type Kysely } from 'kysely';
import { Migrator, type Migration, type MigrationResultSet } from 'kysely/migration';
import { getBackupDir } from '@twitch-bot/config/paths';
import logger from '@twitch-bot/core/utils/logger';
import { backupFileName, writeBackup } from './backup';
import { openSqliteDatabase, type Database } from './database';
import { INITIAL_MIGRATION, MIGRATIONS } from './migrations';

/** The database could not be migrated. The message says what failed and where the backup is. */
export class DatabaseMigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseMigrationError';
  }
}

type SchemaObject = { type: string; name: string; tbl_name: string; sql: string | null };

const MIGRATION_TABLE = 'kysely_migration';

/** Tables, indexes, and triggers of the bot, without SQLite's own objects and the migration tables. */
const readSchema = async (kysely: Kysely<any>): Promise<SchemaObject[]> => (
  (await sql<SchemaObject>`
    SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE 'kysely_%'
    ORDER BY type, name
  `.execute(kysely)).rows
);

const normalizeSql = (value: string | null): string => (value ?? '').replace(/\s+/g, ' ').trim();

const schemaKey = ({ type, name }: SchemaObject): string => `${type} ${name}`;

/** The first difference between two schemas, or undefined when they match (ignoring whitespace). */
const findSchemaDifference = (actual: SchemaObject[], expected: SchemaObject[]): string | undefined => {
  const actualByKey = new Map(actual.map((object) => [schemaKey(object), object]));
  const expectedByKey = new Map(expected.map((object) => [schemaKey(object), object]));
  for (const [key, object] of expectedByKey) {
    const found = actualByKey.get(key);
    if (!found) return `${key} is missing`;
    if (found.tbl_name !== object.tbl_name || normalizeSql(found.sql) !== normalizeSql(object.sql)) return `${key} is different`;
  }
  const extra = [...actualByKey.keys()].find((key) => !expectedByKey.has(key));
  return extra && `${extra} is not expected`;
};

const providerOf = (migrations: Record<string, Migration>) => ({ getMigrations: async () => migrations });

/**
 * Kysely's SQLite adapter reports no transactional DDL, so the Migrator would run each migration
 * without a transaction and a failing one would stay half applied. SQLite does support it: each
 * migration runs in its own transaction here.
 */
const inTransactions = (migrations: Record<string, Migration>): Record<string, Migration> => Object.fromEntries(
  Object.entries(migrations).map(([name, migration]) => [name, {
    up: (kysely: Kysely<any>) => kysely.transaction().execute((trx) => migration.up(trx)),
  }]),
);

const failureMessage = ({ error, results }: MigrationResultSet): string => {
  const failed = results?.find(({ status }) => status === 'Error')?.migrationName;
  const reason = error instanceof Error ? error.message : String(error);
  return failed ? `Migration ${failed} failed: ${reason}` : `Migrations could not run: ${reason}`;
};

/** The schema a database has right after the given migration, built in memory. */
const schemaAfter = async (migration: Migration): Promise<SchemaObject[]> => {
  const scratch = await openSqliteDatabase(':memory:');
  try {
    await migration.up(scratch.kysely as Kysely<any>);
    return await readSchema(scratch.kysely);
  } finally {
    await scratch.close();
  }
};

/**
 * A database created before versioned migrations has the schema of the initial migration but no
 * migration table. When its schema matches, the initial migration is recorded as applied without
 * running it; otherwise nothing is changed.
 */
const adoptExistingSchema = async (kysely: Kysely<any>, schema: SchemaObject[], initial: Migration): Promise<void> => {
  const difference = findSchemaDifference(schema, await schemaAfter(initial));
  if (difference) {
    throw new DatabaseMigrationError(
      `The database has no migration history and its schema does not match migration ${INITIAL_MIGRATION} (${difference}). Nothing was changed.`,
    );
  }
  const marker = new Migrator({ db: kysely, provider: providerOf({ [INITIAL_MIGRATION]: { up: async () => undefined } }) });
  const result = await marker.migrateTo(INITIAL_MIGRATION);
  if (result.error) throw new DatabaseMigrationError(failureMessage(result));
};

export type MigrateOptions = {
  /** Migrations to apply; the real list by default (tests pass their own). */
  migrations?: Record<string, Migration>;
  /** Folder for the backup taken before migrating an existing database. Default: the data folder's backup/. */
  backupDir?: string;
};

export type MigrateResult = {
  /** Names of the migrations that ran, in order. */
  applied: string[];
  /** The backup written before migrating, when the database already had data. */
  backup?: string;
};

/**
 * Brings the database to the latest migration. Before migrating a database that already has tables it
 * writes a backup. Foreign keys are off while migrations run (migrations that rebuild tables need it)
 * and every migration must leave them valid.
 */
export const migrateDatabase = async (
  db: Database,
  { migrations = MIGRATIONS, backupDir }: MigrateOptions = {},
): Promise<MigrateResult> => {
  // Migrations work on any schema, not only the current Tables.
  const kysely = db.kysely as Kysely<any>;
  const schema = await readSchema(kysely);
  const tables = await sql<{ name: string }>`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ${MIGRATION_TABLE}`.execute(kysely);
  if (schema.length > 0 && tables.rows.length === 0) {
    await adoptExistingSchema(kysely, schema, migrations[INITIAL_MIGRATION]);
  }

  const migrator = new Migrator({ db: kysely, provider: providerOf(inTransactions(migrations)) });
  const pending = (await migrator.getMigrations()).filter(({ executedAt }) => !executedAt);
  if (pending.length === 0) return { applied: [] };

  let backup: string | undefined;
  if (schema.length > 0) {
    const folder = backupDir ?? getBackupDir();
    const now = new Date();
    backup = path.join(folder, backupFileName(now, 'pre-migration'));
    for (let attempt = 2; fs.existsSync(backup); attempt += 1) {
      backup = path.join(folder, backupFileName(now, `pre-migration-${attempt}`));
    }
    await writeBackup(db, backup);
    logger.info(`Database backed up to ${backup} before migrating.`);
  }
  const withBackup = (message: string) => (backup ? `${message} The backup from before migrating is ${backup}.` : message);

  await sql`PRAGMA foreign_keys = OFF`.execute(kysely);
  try {
    const result = await migrator.migrateToLatest();
    if (result.error) throw new DatabaseMigrationError(withBackup(failureMessage(result)));
    const violations = (await sql`PRAGMA foreign_key_check`.execute(kysely)).rows;
    if (violations.length > 0) {
      throw new DatabaseMigrationError(withBackup(`Migrations left ${violations.length} foreign key violations.`));
    }
    const applied = (result.results ?? []).map(({ migrationName }) => migrationName);
    logger.info(`Database migrated: ${applied.join(', ')}.`);
    return { applied, backup };
  } finally {
    await sql`PRAGMA foreign_keys = ON`.execute(kysely);
  }
};
