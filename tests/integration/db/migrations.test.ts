import fs from 'fs';
import os from 'os';
import path from 'path';
import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';
import { createHash } from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSqliteDatabase, type Database } from '@runge-bot/db/database';
import { DatabaseMigrationError, migrateDatabase } from '@runge-bot/db/migrate';
import { INITIAL_MIGRATION, MIGRATIONS } from '@runge-bot/db/migrations/index';

let backupDir: string;
const opened: Database[] = [];

beforeEach(() => {
  backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-migrations-'));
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

// The mechanism is tested with the initial migration alone, plus test migrations.
const ONLY_INITIAL = { [INITIAL_MIGRATION]: MIGRATIONS[INITIAL_MIGRATION] };
const withMigration = (name: string, migration: Migration) => ({ ...ONLY_INITIAL, [name]: migration });

describe('migrateDatabase', () => {
  it('creates the schema on a new database, without a backup', async () => {
    const db = await open();
    await expect(migrateDatabase(db, { backupDir, migrations: ONLY_INITIAL })).resolves.toEqual({ applied: [INITIAL_MIGRATION], backup: undefined });
    expect(await schemaOf(db)).toEqual(await schemaOf(await openLegacyDatabase()));
    expect(await appliedMigrations(db)).toEqual([INITIAL_MIGRATION]);
    expect(fs.readdirSync(backupDir)).toEqual([]);
  });

  it('applies every migration on a new database, and nothing the second time', async () => {
    const db = await open();
    await expect(migrateDatabase(db, { backupDir })).resolves.toEqual({ applied: Object.keys(MIGRATIONS), backup: undefined });
    await expect(migrateDatabase(db, { backupDir })).resolves.toEqual({ applied: [] });
  });

  it('marks a database from before migrations as migrated when its schema matches, keeping its data', async () => {
    const db = await openLegacyDatabase();
    const schema = await schemaOf(db);
    await expect(migrateDatabase(db, { backupDir, migrations: ONLY_INITIAL })).resolves.toEqual({ applied: [] });
    expect(await appliedMigrations(db)).toEqual([INITIAL_MIGRATION]);
    expect(await schemaOf(db)).toEqual(schema);
    expect(await rows(db, 'SELECT username FROM "user"')).toEqual([{ username: 'someone' }]);
    expect(fs.readdirSync(backupDir)).toEqual([]);
  });

  it('changes nothing when a database from before migrations has another schema', async () => {
    const db = await openLegacyDatabase();
    await sql`ALTER TABLE chat_timer ADD COLUMN extra TEXT`.execute(db.kysely);
    const error = await migrateDatabase(db, { backupDir, migrations: ONLY_INITIAL }).catch((caught: unknown) => caught);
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
    await migrateDatabase(db, { backupDir, migrations: ONLY_INITIAL });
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
    await migrateDatabase(db, { backupDir, migrations: ONLY_INITIAL });
    const migrations = withMigration('900_test', {
      up: async (trx) => {
        await sql`INSERT INTO bot (user_id) VALUES (999)`.execute(trx);
      },
    });
    await expect(migrateDatabase(db, { backupDir, migrations })).rejects.toThrow('Migrations left 1 foreign key violations.');
  });
});

const UP_TO_002 = { ...ONLY_INITIAL, '002_portable_schema': MIGRATIONS['002_portable_schema'] };
const UP_TO_003 = { ...UP_TO_002, '003_channel_ai_settings': MIGRATIONS['003_channel_ai_settings'] };
const UP_TO_004 = { ...UP_TO_003, '004_channel_mod_panel': MIGRATIONS['004_channel_mod_panel'] };
const UP_TO_005 = { ...UP_TO_004, '005_user_chosen_username': MIGRATIONS['005_user_chosen_username'] };
const UP_TO_006 = { ...UP_TO_005, '006_channel_command_prefix': MIGRATIONS['006_channel_command_prefix'] };
const UP_TO_007 = { ...UP_TO_006, '007_panel_session': MIGRATIONS['007_panel_session'] };
const UP_TO_008 = { ...UP_TO_007, '008_panel_session_account_tokens': MIGRATIONS['008_panel_session_account_tokens'] };
const UP_TO_009 = { ...UP_TO_008, '009_public_user_id': MIGRATIONS['009_public_user_id'] };
const UP_TO_010 = { ...UP_TO_009, '010_overlay_configuration': MIGRATIONS['010_overlay_configuration'] };
const UP_TO_011 = { ...UP_TO_010, '011_overlay_command_ids': MIGRATIONS['011_overlay_command_ids'] };
const UP_TO_012 = { ...UP_TO_011, '012_overlay_text_action': MIGRATIONS['012_overlay_text_action'] };
const UP_TO_014 = {
  ...UP_TO_012,
  '013_overlay_single_asset': MIGRATIONS['013_overlay_single_asset'],
  '014_overlay_trigger_elements': MIGRATIONS['014_overlay_trigger_elements'],
};

describe('002_portable_schema', () => {
  const TABLES = [
    'user', 'bot', 'oauth_tokens', 'chat_channel_settings', 'chat_permission_role', 'chat_permission_role_alias',
    'chat_permission_access', 'chat_builtin_command_permission', 'chat_command_value', 'chat_command_alias',
    'chat_command_default_value', 'user_variable', 'chat_event', 'chat_timer', 'chat_list', 'chat_list_item',
  ];

  const contents = async (db: Database) => Object.fromEntries(await Promise.all(
    TABLES.map(async (table) => [table, await rows(db, `SELECT * FROM "${table}" ORDER BY rowid`)] as const),
  ));

  /** A database with the initial schema and a row in every table, with IDs that are not consecutive. */
  const openLegacyDatabaseWithData = async (): Promise<Database> => {
    const db = await open();
    await MIGRATIONS[INITIAL_MIGRATION].up(db.kysely as Kysely<any>);
    const statements = [
      `INSERT INTO "user" (id, twitch_id, username, twitch_username) VALUES (5, '1001', 'streamer', 'streamer'), (9, '2002', 'botty', 'botty')`,
      'INSERT INTO bot (id, user_id) VALUES (3, 9)',
      `INSERT INTO oauth_tokens (user_id, access_token, refresh_token) VALUES (5, 'a', 'r')`,
      `INSERT INTO chat_channel_settings (user_id, bot_id, overlay_token, allow_mod_admin_commands) VALUES (5, 3, 'token', 1)`,
      `INSERT INTO chat_permission_role (id, role_key, description, sort_order) VALUES (40, 'basic', 'everyone', 0), (41, 'mod', 'mods', 1)`,
      `INSERT INTO chat_permission_role_alias (alias, role_id) VALUES ('todos', 40)`,
      'INSERT INTO chat_permission_access (required_role_id, viewer_role_id) VALUES (40, 41)',
      `INSERT INTO chat_builtin_command_permission (alias, required_role_id) VALUES ('comandos', 40)`,
      `INSERT INTO chat_command_value (id, value, description, required_role_id, is_subcommand) VALUES (77, '{"response":"Hola"}', 'saluda', 40, 0)`,
      `INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (5, 'hola', 77), (5, 'hi', 77)`,
      `INSERT INTO chat_command_default_value (chat_command_value_id, lookup_value, target_field, values_json) VALUES (77, 'x', '$result', '{}')`,
      `INSERT INTO user_variable (user_id, name, value) VALUES (5, 'API_KEY', 'v1:secret')`,
      `INSERT INTO chat_event (user_id, source_type, event_key, action) VALUES (5, 'eventsub', 'onsub', 'Gracias')`,
      `INSERT INTO chat_timer (user_id, name, interval_minutes, action) VALUES (5, 'redes', 15, 'Seguime')`,
      `INSERT INTO chat_list (id, user_id, name, created_at, expire_after_minutes, on_expire_action) VALUES (12, 5, 'cola', 1000, 30, 'Chau')`,
      `INSERT INTO chat_list_item (id, list_id, position, data_json, created_at) VALUES (60, 12, 0, '{"key":"a","value":"A"}', 2000)`,
    ];
    for (const statement of statements) await sql.raw(statement).execute(db.kysely);
    return db;
  };

  it('keeps every row and ID, and leaves the schema of a new database', async () => {
    const db = await openLegacyDatabaseWithData();
    const before = await contents(db);
    const result = await migrateDatabase(db, { backupDir, migrations: UP_TO_002 });
    expect(result.applied).toEqual(['002_portable_schema']);
    expect(await contents(db)).toEqual(before);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: UP_TO_002 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(await rows(db, 'PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
    expect(await rows(db, 'PRAGMA legacy_alter_table')).toEqual([{ legacy_alter_table: 0 }]);
  });

  it('removes what only SQLite understands, and still cascades deletes', async () => {
    const db = await openLegacyDatabaseWithData();
    await migrateDatabase(db, { backupDir });
    const ddl = (await schemaOf(db)).map((object) => object.sql ?? '').join('\n');
    expect(ddl).not.toMatch(/COLLATE|GLOB|AUTOINCREMENT|unixepoch/i);
    expect(await rows(db, 'SELECT * FROM sqlite_sequence')).toEqual([]);
    await expect(sql`INSERT INTO "user" (public_id, telemetry_id, twitch_id, username, twitch_username) VALUES ('00000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', '3', 'Upper', 'upper')`.execute(db.kysely))
      .rejects.toThrow(/CHECK/);
    await sql`DELETE FROM "user" WHERE id = 5`.execute(db.kysely);
    expect(await rows(db, 'SELECT * FROM chat_list_item')).toEqual([]);
    expect(await rows(db, 'SELECT * FROM chat_command_alias')).toEqual([]);
    expect(await rows(db, 'SELECT * FROM chat_channel_settings')).toEqual([]);
  });

  it('names a second backup in the same second apart from the first', async () => {
    const first = await openLegacyDatabaseWithData();
    const second = await openLegacyDatabaseWithData();
    const backups = [(await migrateDatabase(first, { backupDir })).backup, (await migrateDatabase(second, { backupDir })).backup];
    expect(new Set(backups).size).toBe(2);
    expect(fs.readdirSync(backupDir)).toHaveLength(2);
  });
});

describe('003_channel_ai_settings', () => {
  it('adds the AI settings of each channel as defaults, keeping the rows, and leaves the schema of a new database', async () => {
    const db = await open();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_002 });
    for (const statement of [
      `INSERT INTO "user" (id, twitch_id, username, twitch_username) VALUES (5, '1001', 'streamer', 'streamer'), (9, '2002', 'botty', 'botty')`,
      'INSERT INTO bot (id, user_id) VALUES (3, 9)',
      `INSERT INTO chat_channel_settings (user_id, bot_id, overlay_token, allow_mod_admin_commands) VALUES (5, 3, 'token', 1)`,
    ]) await sql.raw(statement).execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: UP_TO_003 })).resolves.toMatchObject({ applied: ['003_channel_ai_settings'] });
    expect(await rows(db, 'SELECT * FROM chat_channel_settings')).toEqual([{
      user_id: 5, bot_id: 3, overlay_token: 'token', allow_mod_admin_commands: 1,
      ai_url: null, ai_model: null, ai_memory_messages: null, ai_trigger: null,
    }]);
    await expect(sql`UPDATE chat_channel_settings SET ai_memory_messages = 0`.execute(db.kysely)).rejects.toThrow(/CHECK/);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: UP_TO_003 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });
});

describe('004_channel_mod_panel', () => {
  it('adds the panel access of moderators as a default, keeping the rows, and leaves the schema of a new database', async () => {
    const db = await open();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_003 });
    for (const statement of [
      `INSERT INTO "user" (id, twitch_id, username, twitch_username) VALUES (5, '1001', 'streamer', 'streamer'), (9, '2002', 'botty', 'botty')`,
      'INSERT INTO bot (id, user_id) VALUES (3, 9)',
      `INSERT INTO chat_channel_settings (user_id, bot_id, overlay_token, ai_trigger) VALUES (5, 3, 'token', '@ia')`,
    ]) await sql.raw(statement).execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: UP_TO_004 })).resolves.toMatchObject({ applied: ['004_channel_mod_panel'] });
    expect(await rows(db, 'SELECT user_id, ai_trigger, allow_mod_panel FROM chat_channel_settings')).toEqual([
      { user_id: 5, ai_trigger: '@ia', allow_mod_panel: null },
    ]);
    await expect(sql`UPDATE chat_channel_settings SET allow_mod_panel = 2`.execute(db.kysely)).rejects.toThrow(/CHECK/);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: UP_TO_004 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });
});

describe('005_user_chosen_username', () => {
  it('keeps the usernames of existing accounts as chosen, and leaves the schema of a new database', async () => {
    const db = await open();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_004 });
    await sql.raw(`INSERT INTO "user" (id, twitch_id, username, twitch_username) VALUES (5, '1001', 'streamer', 'streamer'), (9, '2002', 'botty', 'botty')`)
      .execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: UP_TO_005 })).resolves.toMatchObject({ applied: ['005_user_chosen_username'] });
    expect(await rows(db, 'SELECT id, username, twitch_username, username_chosen FROM "user" ORDER BY id')).toEqual([
      { id: 5, username: 'streamer', twitch_username: 'streamer', username_chosen: 1 },
      { id: 9, username: 'botty', twitch_username: 'botty', username_chosen: 1 },
    ]);
    await expect(sql`UPDATE "user" SET username_chosen = 2`.execute(db.kysely)).rejects.toThrow(/CHECK/);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: UP_TO_005 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });
});

describe('006_channel_command_prefix', () => {
  it('adds the command prefix as a default, keeping the rows, and leaves the schema of a new database', async () => {
    const db = await open();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_005 });
    for (const statement of [
      `INSERT INTO "user" (id, twitch_id, username, twitch_username) VALUES (5, '1001', 'streamer', 'streamer'), (9, '2002', 'botty', 'botty')`,
      'INSERT INTO bot (id, user_id) VALUES (3, 9)',
      `INSERT INTO chat_channel_settings (user_id, bot_id, overlay_token, ai_trigger, allow_mod_panel) VALUES (5, 3, 'token', '@ia', 1)`,
    ]) await sql.raw(statement).execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: UP_TO_006 })).resolves.toMatchObject({ applied: ['006_channel_command_prefix'] });
    expect(await rows(db, 'SELECT user_id, bot_id, overlay_token, ai_trigger, allow_mod_panel, command_prefix FROM chat_channel_settings')).toEqual([
      { user_id: 5, bot_id: 3, overlay_token: 'token', ai_trigger: '@ia', allow_mod_panel: 1, command_prefix: null },
    ]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: UP_TO_006 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });
});

describe('007_panel_session', () => {
  it('adds the panel sessions, deleted with their account, and leaves the schema of a new database', async () => {
    const db = await open();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_006 });
    await sql.raw(`INSERT INTO "user" (id, twitch_id, username, twitch_username) VALUES (5, '1001', 'streamer', 'streamer')`).execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: UP_TO_007 })).resolves.toMatchObject({ applied: ['007_panel_session'] });
    await sql.raw(`INSERT INTO panel_session (id_hash, user_id, refresh_token, moderated_twitch_ids, moderation_checked_at, last_seen_at, expires_at)
      VALUES ('hash', 5, 'r', '[]', 1, 1, 2)`).execute(db.kysely);
    await expect(sql.raw(`INSERT INTO panel_session (id_hash, user_id, refresh_token, moderated_twitch_ids, moderation_checked_at, last_seen_at, expires_at)
      VALUES ('other', 99, 'r', '[]', 1, 1, 2)`).execute(db.kysely)).rejects.toThrow(/FOREIGN KEY/);
    await sql.raw('DELETE FROM "user" WHERE id = 5').execute(db.kysely);
    expect(await rows(db, 'SELECT id_hash FROM panel_session')).toEqual([]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: UP_TO_007 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });
});

describe('008_panel_session_account_tokens', () => {
  it('drops the refresh token of the sessions, keeps them, and leaves the schema of a new database', async () => {
    const db = await open();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_007 });
    await sql.raw(`INSERT INTO "user" (id, twitch_id, username, twitch_username) VALUES (5, '1001', 'streamer', 'streamer')`).execute(db.kysely);
    await sql.raw(`INSERT INTO panel_session (id_hash, user_id, refresh_token, moderated_twitch_ids, moderation_checked_at, last_seen_at, expires_at)
      VALUES ('hash', 5, 'r', '["3003"]', 1, 1, 2)`).execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: UP_TO_009 })).resolves.toMatchObject({ applied: ['008_panel_session_account_tokens', '009_public_user_id'] });
    expect(await rows(db, 'SELECT * FROM panel_session')).toEqual([
      { id_hash: 'hash', user_id: 5, moderated_twitch_ids: '["3003"]', moderation_checked_at: 1, last_seen_at: 1, expires_at: 2 },
    ]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: UP_TO_009 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);
  });
});

describe('009_public_user_id', () => {
  it('assigns unique public UUIDs to existing users and requires one for new users', async () => {
    const db = await open();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_008 });
    await sql.raw(`INSERT INTO "user" (id, twitch_id, username, twitch_username) VALUES
      (5, '1001', 'streamer', 'streamer'), (9, '2002', 'botty', 'botty')`).execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: UP_TO_009 })).resolves.toMatchObject({ applied: ['009_public_user_id'] });
    const ids = await rows<{ public_id: string }>(db, 'SELECT public_id FROM "user" ORDER BY id');
    expect(ids).toHaveLength(2);
    expect(ids.map(({ public_id }) => public_id)).toEqual([
      expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
    ]);
    expect(new Set(ids.map(({ public_id }) => public_id)).size).toBe(2);
    await expect(sql`INSERT INTO "user" (twitch_id, username, twitch_username) VALUES ('3003', 'other', 'other')`.execute(db.kysely))
      .rejects.toThrow(/public_id is required/);
    await expect(sql`UPDATE "user" SET public_id = NULL WHERE id = 5`.execute(db.kysely))
      .rejects.toThrow(/public_id is required/);
  });
});

describe('010_overlay_configuration', () => {
  it('moves overlay tokens and rebuilds channel settings without losing values or constraints', async () => {
    const db = await open();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_009 });
    await sql.raw(`INSERT INTO "user" (id, twitch_id, username, twitch_username, public_id) VALUES
      (5, '1001', 'streamer', 'streamer', 'public-streamer'),
      (9, '2002', 'botty', 'botty', 'public-botty'),
      (12, '3003', 'second', 'second', 'public-second')`).execute(db.kysely);
    await sql`INSERT INTO bot (id, user_id) VALUES (3, 9)`.execute(db.kysely);
    await sql.raw(`INSERT INTO chat_channel_settings (
      user_id, bot_id, overlay_token, allow_mod_admin_commands, ai_url, ai_model,
      ai_memory_messages, ai_trigger, allow_mod_panel, command_prefix
    ) VALUES
      (5, 3, 'overlay-streamer-token', 1, 'https://ai.example', 'test-model', 12, '@helper', 1, '$'),
      (12, NULL, 'overlay-second-token', NULL, NULL, NULL, NULL, NULL, NULL, NULL)`).execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: UP_TO_014 })).resolves.toMatchObject({ applied: ['010_overlay_configuration', '011_overlay_command_ids', '012_overlay_text_action', '013_overlay_single_asset', '014_overlay_trigger_elements'] });
    expect(await rows(db, 'SELECT user_id, overlay_token, width, height FROM overlay ORDER BY user_id')).toEqual([
      { user_id: 5, overlay_token: 'overlay-streamer-token', width: 1920, height: 1080 },
      { user_id: 12, overlay_token: 'overlay-second-token', width: 1920, height: 1080 },
    ]);
    expect(await rows(db, `SELECT user_id, bot_id, allow_mod_admin_commands, ai_url, ai_model,
      ai_memory_messages, ai_trigger, allow_mod_panel, command_prefix
      FROM chat_channel_settings ORDER BY user_id`)).toEqual([
      { user_id: 5, bot_id: 3, allow_mod_admin_commands: 1, ai_url: 'https://ai.example', ai_model: 'test-model', ai_memory_messages: 12, ai_trigger: '@helper', allow_mod_panel: 1, command_prefix: '$' },
      { user_id: 12, bot_id: null, allow_mod_admin_commands: null, ai_url: null, ai_model: null, ai_memory_messages: null, ai_trigger: null, allow_mod_panel: null, command_prefix: null },
    ]);
    expect((await rows<{ name: string }>(db, 'PRAGMA table_info(chat_channel_settings)')).map(({ name }) => name)).not.toContain('overlay_token');
    expect(await rows(db, 'PRAGMA index_list(chat_channel_settings)')).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'idx_chat_channel_settings_bot_id' }),
    ]));
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: UP_TO_014 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});

describe('011_overlay_command_ids', () => {
  it('moves alias-specific elements to one custom-command trigger and migrates built-ins', async () => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_010 });
    await sql`INSERT INTO chat_permission_role (id, role_key, description, sort_order) VALUES (1, 'basic', 'Basic', 1)`.execute(db.kysely);
    await sql`INSERT INTO chat_command_value (id, value, description, required_role_id) VALUES (7, '{"response":"ok"}', '', 1)`.execute(db.kysely);
    await sql`INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (1, 'followage', 7), (1, 'followacho', 7)`.execute(db.kysely);
    await sql`INSERT INTO overlay (id, user_id, overlay_token) VALUES (1, 1, 'legacy-overlay-token')`.execute(db.kysely);
    await sql.raw(`INSERT INTO overlay_event (id, overlay_id, source, event_key, enabled) VALUES
      (1, 1, 'command', 'followage', 1),
      (2, 1, 'command', 'followacho', 1),
      (3, 1, 'command', 'help', 1)`).execute(db.kysely);
    await sql.raw(`INSERT INTO overlay_action (id, overlay_event_id, position, type, config_json) VALUES
      (1, 1, 0, 'media', '{}'),
      (2, 2, 0, 'media', '{}')`).execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: UP_TO_014 })).resolves.toMatchObject({ applied: ['011_overlay_command_ids', '012_overlay_text_action', '013_overlay_single_asset', '014_overlay_trigger_elements'] });
    expect(await rows(db, 'SELECT trigger_key FROM overlay_trigger ORDER BY trigger_key')).toEqual([
      { trigger_key: 'builtin:help' },
      { trigger_key: 'custom:7' },
    ]);
    expect(await rows(db, 'SELECT overlay_trigger_id, position FROM overlay_element ORDER BY position')).toEqual([
      { overlay_trigger_id: 1, position: 0 },
      { overlay_trigger_id: 1, position: 1 },
    ]);
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);
  });
});

describe('013_overlay_single_asset and 014_overlay_trigger_elements', () => {
  it('keeps the first attached file, leaves extra files in the library, and renames the schema', async () => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_012 });
    await sql`INSERT INTO overlay (id, user_id, overlay_token) VALUES (1, 1, 'overlay-token')`.execute(db.kysely);
    await sql`INSERT INTO overlay_event (id, overlay_id, source, event_key, enabled) VALUES (1, 1, 'eventsub', 'onfollow', 1)`.execute(db.kysely);
    await sql`INSERT INTO overlay_action (id, overlay_event_id, position, type, config_json) VALUES (1, 1, 0, 'media', '{}')`.execute(db.kysely);
    await sql.raw(`INSERT INTO overlay_asset (id, overlay_id, storage_key, original_name, media_type, size_bytes, created_at) VALUES
      (1, 1, '00000000-0000-4000-8000-000000000001', 'first.png', 'image/png', 1, 1),
      (2, 1, '00000000-0000-4000-8000-000000000002', 'second.png', 'image/png', 1, 2)`).execute(db.kysely);
    await sql.raw(`INSERT INTO overlay_action_asset (overlay_action_id, overlay_asset_id, position, role) VALUES
      (1, 2, 0, 'image'), (1, 1, 1, 'image')`).execute(db.kysely);

    await migrateDatabase(db, { backupDir, migrations: UP_TO_014 });
    expect(await rows(db, 'SELECT trigger_key FROM overlay_trigger')).toEqual([{ trigger_key: 'onfollow' }]);
    expect(await rows(db, 'SELECT overlay_trigger_id, asset_id FROM overlay_element')).toEqual([{ overlay_trigger_id: 1, asset_id: 2 }]);
    expect(await rows(db, 'SELECT original_name FROM overlay_asset ORDER BY id')).toEqual([{ original_name: 'first.png' }, { original_name: 'second.png' }]);
    expect(await rows(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'overlay_action_asset'")).toEqual([]);
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);
  });
});

describe('015_overlay_typed_triggers', () => {
  let dataDir: string;
  const sha = (text: string) => createHash('sha256').update(text).digest('hex');

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-overlay-assets-'));
    fs.mkdirSync(path.join(dataDir, 'overlay-assets'));
    vi.stubEnv('DATA_DIR', dataDir);
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  /** The migrations as a module that reads the stubbed DATA_DIR. */
  const migrateWithDataDir = async (db: Database) => {
    const { migrateDatabase: migrate } = await import('@runge-bot/db/migrate');
    return migrate(db, { backupDir });
  };

  it('types the triggers, keeps commands of the same channel only, and hashes the files, dropping missing and repeated ones', async () => {
    const key = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    fs.writeFileSync(path.join(dataDir, 'overlay-assets', key(1)), 'same image');
    fs.writeFileSync(path.join(dataDir, 'overlay-assets', key(2)), 'same image');
    fs.writeFileSync(path.join(dataDir, 'overlay-assets', key(4)), 'other sound');
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_014 });
    await sql`INSERT INTO "user" (id, twitch_id, username, twitch_username, public_id) VALUES (2, '2', 'other', 'other', 'public-other')`.execute(db.kysely);
    await sql`INSERT INTO chat_permission_role (id, role_key, description, sort_order) VALUES (1, 'basic', 'Basic', 1)`.execute(db.kysely);
    await sql`INSERT INTO chat_command_value (id, value, description, required_role_id) VALUES (7, '{}', '', 1), (8, '{}', '', 1)`.execute(db.kysely);
    await sql`INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (1, 'followage', 7), (2, 'ajeno', 8)`.execute(db.kysely);
    await sql`INSERT INTO overlay (id, user_id, overlay_token) VALUES (1, 1, 'token-1'), (2, 2, 'token-2')`.execute(db.kysely);
    await sql.raw(`INSERT INTO overlay_asset (id, overlay_id, storage_key, original_name, media_type, size_bytes, created_at) VALUES
      (1, 1, '${key(1)}', 'first.png', 'image/png', 10, 1),
      (2, 1, '${key(2)}', 'copy.png', 'image/png', 10, 2),
      (3, 1, '${key(3)}', 'missing.png', 'image/png', 10, 3),
      (4, 1, '${key(4)}', 'sound.mp3', 'audio/mpeg', 11, 4)`).execute(db.kysely);
    await sql.raw(`INSERT INTO overlay_trigger (id, overlay_id, source, trigger_key, enabled) VALUES
      (1, 1, 'command', 'custom:7', 1),
      (2, 1, 'command', 'custom:8', 1),
      (3, 1, 'command', 'custom:99', 1),
      (4, 1, 'command', 'builtin:Help', 1),
      (5, 1, 'eventsub', 'onfollow', 0),
      (6, 1, 'powerup', 'Hidratate', 1)`).execute(db.kysely);
    await sql.raw(`INSERT INTO overlay_element (id, overlay_trigger_id, position, type, duration_seconds, config_json, asset_id) VALUES
      (1, 1, 0, 'media', 5, '{}', 2),
      (2, 1, 1, 'media', 5, '{}', 3),
      (3, 1, 2, 'text', 5, '{"text":"hola"}', NULL),
      (4, 2, 0, 'text', 5, '{"text":"ajeno"}', NULL),
      (5, 5, 0, 'media', 5, '{}', 4)`).execute(db.kysely);

    await expect(migrateWithDataDir(db)).resolves.toMatchObject({ applied: expect.arrayContaining(['015_overlay_typed_triggers', '016_overlay_rich_text']) });
    expect(await rows(db, 'SELECT id, token FROM overlay ORDER BY id')).toEqual([{ id: 1, token: 'token-1' }, { id: 2, token: 'token-2' }]);
    expect(await rows(db, 'SELECT id, storage_key, sha256 FROM overlay_asset ORDER BY id')).toEqual([
      { id: 1, storage_key: key(1), sha256: sha('same image') },
      { id: 4, storage_key: key(4), sha256: sha('other sound') },
    ]);
    expect(await rows(db, 'SELECT id, source_type, chat_command_value_id, builtin_command, event_key, enabled FROM overlay_trigger ORDER BY id')).toEqual([
      { id: 1, source_type: 'command', chat_command_value_id: 7, builtin_command: null, event_key: null, enabled: 1 },
      { id: 4, source_type: 'builtin', chat_command_value_id: null, builtin_command: 'help', event_key: null, enabled: 1 },
      { id: 5, source_type: 'eventsub', chat_command_value_id: null, builtin_command: null, event_key: 'onfollow', enabled: 0 },
      { id: 6, source_type: 'powerup', chat_command_value_id: null, builtin_command: null, event_key: 'hidratate', enabled: 1 },
    ]);
    expect(await rows(db, 'SELECT id, overlay_trigger_id, position, type, delay_seconds, asset_id FROM overlay_element ORDER BY id')).toEqual([
      { id: 1, overlay_trigger_id: 1, position: 0, type: 'media', delay_seconds: 0, asset_id: 1 },
      { id: 3, overlay_trigger_id: 1, position: 1, type: 'text', delay_seconds: 0, asset_id: null },
      { id: 5, overlay_trigger_id: 5, position: 0, type: 'media', delay_seconds: 0, asset_id: 4 },
    ]);
    expect(fs.readdirSync(path.join(dataDir, 'overlay-assets')).sort()).toEqual([key(1), key(2), key(4)]);
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);

    await sql`DELETE FROM chat_command_value WHERE id = 7`.execute(db.kysely);
    expect(await rows(db, 'SELECT id FROM overlay_trigger ORDER BY id')).toEqual([{ id: 4 }, { id: 5 }, { id: 6 }]);
    expect(await rows(db, 'SELECT id FROM overlay_element ORDER BY id')).toEqual([{ id: 5 }]);

    const fresh = await open();
    await migrateWithDataDir(fresh);
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });

  it('deletes the overlay of an account with everything in it', async () => {
    const db = await openLegacyDatabase();
    await migrateWithDataDir(db);
    await sql`INSERT INTO overlay (id, user_id, token) VALUES (1, 1, 'token-1')`.execute(db.kysely);
    await sql`INSERT INTO overlay_asset (id, overlay_id, storage_key, sha256, original_name, media_type, size_bytes, created_at)
      VALUES (1, 1, '00000000-0000-4000-8000-000000000001', ${'a'.repeat(64)}, 'a.png', 'image/png', 1, 1)`.execute(db.kysely);
    await sql`INSERT INTO overlay_trigger (id, overlay_id, source_type, event_key) VALUES (1, 1, 'eventsub', 'onfollow')`.execute(db.kysely);
    await sql`INSERT INTO overlay_element (overlay_trigger_id, position, type, asset_id) VALUES (1, 0, 'media', 1)`.execute(db.kysely);
    await expect(sql`INSERT INTO overlay_element (overlay_trigger_id, position, type) VALUES (1, 1, 'media')`.execute(db.kysely)).rejects.toThrow(/CHECK/);

    await sql`DELETE FROM "user" WHERE id = 1`.execute(db.kysely);
    for (const table of ['overlay', 'overlay_asset', 'overlay_trigger', 'overlay_element']) {
      expect(await rows(db, `SELECT * FROM ${table}`)).toEqual([]);
    }
  });
});

describe('016_overlay_rich_text', () => {
  const UP_TO_015 = { ...UP_TO_014, '015_overlay_typed_triggers': MIGRATIONS['015_overlay_typed_triggers'] };

  it('turns plain texts into rich text lines with their variables as pieces, keeping the rest of the config', async () => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir, migrations: UP_TO_015 });
    await sql`INSERT INTO overlay (id, user_id, token) VALUES (1, 1, 'token-1')`.execute(db.kysely);
    await sql`INSERT INTO overlay_trigger (id, overlay_id, source_type, event_key) VALUES (1, 1, 'eventsub', 'onfollow')`.execute(db.kysely);
    const config = (text: string, extra: Record<string, unknown> = {}) => JSON.stringify({ text, ...extra });
    await sql`INSERT INTO overlay_element (id, overlay_trigger_id, position, type, config_json) VALUES
      (1, 1, 0, 'text', ${config('{SILENT_RESPONSE}', { visible: false, tts: true, ttsVolume: 80 })}),
      (2, 1, 1, 'text', ${config('¡Gracias {DATA.user_name}!\r\n\nvalor: {DATA} y {ENDPOINT_RESPONSE.data.0.id}', { layout: { x: 0, y: 0, width: 100, height: 100 } })}),
      (3, 1, 2, 'iframe', ${JSON.stringify({ url: 'https://example.test/{DATA.x}' })})`.execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: expect.arrayContaining(['016_overlay_rich_text']) });
    const configs = (await rows<{ config_json: string }>(db, 'SELECT id, config_json FROM overlay_element ORDER BY id'))
      .map(({ config_json: json }) => JSON.parse(json) as Record<string, unknown>);
    const style = { preset: 'classic', font: 'sans', size: 32, align: 'center', color: '#ffffff', background: '#000000cc', outline: '#000000' };
    expect(configs[0]).toEqual({ visible: false, tts: true, ttsVolume: 80, content: [[{ variable: 'SILENT_RESPONSE' }]], style });
    expect(configs[1]).toEqual({
      layout: { x: 0, y: 0, width: 100, height: 100 },
      content: [
        [{ text: '¡Gracias ' }, { variable: 'DATA.user_name' }, { text: '!' }],
        [],
        [{ text: 'valor: {DATA} y ' }, { variable: 'ENDPOINT_RESPONSE.data.0.id' }],
      ],
      style,
    });
    expect(configs[2]).toEqual({ url: 'https://example.test/{DATA.x}' });

    // What the migration writes is what the core accepts.
    const { normalizeOverlayElement } = await import('@runge-bot/core/useCases/overlay');
    for (const migrated of configs.slice(0, 2)) {
      expect(normalizeOverlayElement({ type: 'text', durationSeconds: 5, config: migrated }).config).toEqual(migrated);
    }
  });

  it('adds a trigger cooldown that starts empty, keeping the triggers', async () => {
    const db = await openLegacyDatabase();
    const upTo016 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '017'));
    await migrateDatabase(db, { backupDir, migrations: upTo016 });
    await sql`INSERT INTO overlay (id, user_id, token) VALUES (1, 1, 'token-1')`.execute(db.kysely);
    await sql`INSERT INTO overlay_trigger (id, overlay_id, source_type, event_key, enabled) VALUES (1, 1, 'eventsub', 'onfollow', 0)`.execute(db.kysely);

    const upTo017 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '018'));
    await expect(migrateDatabase(db, { backupDir, migrations: upTo017 })).resolves.toMatchObject({ applied: ['017_overlay_trigger_cooldown'] });
    expect(await rows(db, 'SELECT id, event_key, enabled, cooldown_seconds FROM overlay_trigger')).toEqual([
      { id: 1, event_key: 'onfollow', enabled: 0, cooldown_seconds: null },
    ]);
  });
});

describe('018_channel_state', () => {
  it('gives every existing channel a running state, active from the migration', async () => {
    const db = await openLegacyDatabase();
    const upTo017 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '018'));
    await migrateDatabase(db, { backupDir, migrations: upTo017 });
    await sql`INSERT INTO "user" (id, public_id, twitch_id, username, twitch_username)
      VALUES (6, '00000000-0000-4000-8000-000000000006', '1002', 'otro', 'otro')`.execute(db.kysely);
    await sql`INSERT INTO chat_channel_settings (user_id) VALUES (1), (6)`.execute(db.kysely);
    const before = Date.now();

    const upTo018 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '019'));
    await expect(migrateDatabase(db, { backupDir, migrations: upTo018 })).resolves.toMatchObject({ applied: ['018_channel_state'] });
    const states = await rows<{ user_id: number; last_active_at: number; paused_at: number | null; pause_reason: string | null }>(
      db, 'SELECT user_id, last_active_at, paused_at, pause_reason FROM channel_state ORDER BY user_id',
    );
    expect(states.map(({ user_id: id, paused_at: at, pause_reason: reason }) => [id, at, reason])).toEqual([[1, null, null], [6, null, null]]);
    for (const { last_active_at: at } of states) expect(at).toBeGreaterThanOrEqual(before);

    // A pause has its time and its reason, both or neither, and only the known reasons.
    await expect(sql`UPDATE channel_state SET pause_reason = 'manual' WHERE user_id = 1`.execute(db.kysely)).rejects.toThrow();
    await expect(sql`UPDATE channel_state SET paused_at = 1, pause_reason = 'other' WHERE user_id = 1`.execute(db.kysely)).rejects.toThrow();
    await sql`UPDATE channel_state SET paused_at = 1, pause_reason = 'inactive' WHERE user_id = 1`.execute(db.kysely);
  });
});

describe('019_telemetry', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('gives every account its own random telemetry ID, no accepted terms, and statistics on, and the installation one ID', async () => {
    const db = await openLegacyDatabase();
    const upTo018 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '019'));
    await migrateDatabase(db, { backupDir, migrations: upTo018 });
    await sql`INSERT INTO "user" (id, public_id, twitch_id, username, twitch_username)
      VALUES (6, '00000000-0000-4000-8000-000000000006', '1002', 'otro', 'otro')`.execute(db.kysely);
    const before = Date.now();

    const upTo019 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '020'));
    await expect(migrateDatabase(db, { backupDir, migrations: upTo019 })).resolves.toMatchObject({ applied: ['019_telemetry'] });
    const users = await rows<{ id: number; public_id: string; telemetry_id: string; terms_accepted_version: string | null; share_stats: number }>(
      db, 'SELECT id, public_id, telemetry_id, terms_accepted_version, share_stats FROM "user" ORDER BY id',
    );
    expect(users.map(({ id, terms_accepted_version: terms, share_stats: share }) => [id, terms, share])).toEqual([[1, null, 1], [6, null, 1]]);
    for (const user of users) {
      expect(user.telemetry_id).toMatch(UUID);
      expect(user.telemetry_id).not.toBe(user.public_id);
    }
    expect(new Set(users.map(({ telemetry_id: id }) => id)).size).toBe(2);

    const [installation, ...others] = await rows<{ id: number; telemetry_id: string; created_at: number }>(db, 'SELECT * FROM installation');
    expect(others).toEqual([]);
    expect(installation.id).toBe(1);
    expect(installation.telemetry_id).toMatch(UUID);
    expect(installation.created_at).toBeGreaterThanOrEqual(before);

    await expect(sql`UPDATE "user" SET telemetry_id = NULL WHERE id = 1`.execute(db.kysely)).rejects.toThrow(/telemetry_id is required/);
    await expect(sql`INSERT INTO installation (id, telemetry_id, created_at) VALUES (2, 'x', 0)`.execute(db.kysely)).rejects.toThrow();
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);
  });

  it('leaves the same schema as a new database', async () => {
    const migrated = await openLegacyDatabase();
    const upTo018 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '019'));
    await migrateDatabase(migrated, { backupDir, migrations: upTo018 });
    await migrateDatabase(migrated, { backupDir });
    const fresh = await open();
    await migrateDatabase(fresh, { backupDir });
    expect(await schemaOf(migrated)).toEqual(await schemaOf(fresh));
  });
});

describe('020_user_public_id_triggers', () => {
  const upTo019 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '020'));
  const upTo020 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '021'));

  it('restores the public_id triggers a database lacks, giving users without one a UUID, and leaves the schema of a new database', async () => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir, migrations: upTo019 });
    await sql`DROP TRIGGER user_public_id_required_insert`.execute(db.kysely);
    await sql`DROP TRIGGER user_public_id_required_update`.execute(db.kysely);
    await sql`UPDATE user SET public_id = NULL WHERE id = 1`.execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir, migrations: upTo020 })).resolves.toMatchObject({ applied: ['020_user_public_id_triggers'] });
    const [user] = await rows<{ public_id: string }>(db, 'SELECT public_id FROM user WHERE id = 1');
    expect(user.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    await expect(sql`UPDATE user SET public_id = '' WHERE id = 1`.execute(db.kysely)).rejects.toThrow(/public_id is required/);
    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: upTo020 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });

  it('changes nothing in a database that has the triggers', async () => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir, migrations: upTo019 });
    const before = { schema: await schemaOf(db), users: await rows(db, 'SELECT * FROM user') };
    await migrateDatabase(db, { backupDir, migrations: upTo020 });
    expect({ schema: await schemaOf(db), users: await rows(db, 'SELECT * FROM user') }).toEqual(before);
  });
});

describe('021_usage_counters', () => {
  const upTo020 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '021'));
  const upTo021 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '022'));

  it('adds the usage counters, which go with their account, and when the last heartbeat was sent', async () => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir, migrations: upTo020 });
    const [{ telemetry_id: installationId }] = await rows<{ telemetry_id: string }>(db, 'SELECT telemetry_id FROM installation');

    await expect(migrateDatabase(db, { backupDir, migrations: upTo021 })).resolves.toMatchObject({ applied: ['021_usage_counters'] });
    expect(await rows(db, 'SELECT id, telemetry_id, last_heartbeat_at FROM installation')).toEqual([{ id: 1, telemetry_id: installationId, last_heartbeat_at: null }]);
    await sql`INSERT INTO telemetry_counter (user_id, name, count) VALUES (1, 'chat_commands', 3)`.execute(db.kysely);
    await expect(sql`INSERT INTO telemetry_counter (user_id, name, count) VALUES (1, 'chat_commands', 1)`.execute(db.kysely)).rejects.toThrow(/UNIQUE|PRIMARY/);
    await expect(sql`INSERT INTO telemetry_counter (user_id, name, count) VALUES (1, 'other', -1)`.execute(db.kysely)).rejects.toThrow(/CHECK/);
    await expect(sql`INSERT INTO telemetry_counter (user_id, name, count) VALUES (999, 'other', 1)`.execute(db.kysely)).rejects.toThrow(/FOREIGN KEY/);
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: upTo021 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});

describe('022_command_allowed_roles', () => {
  const upTo021 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '022'));
  const upTo022 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '023'));
  const ROLES = ['basic', 'subscriptor', 'vip', 'mod', 'bot', 'broadcaster'];

  /** Up to 021, with the six roles, each letting in itself and the ones above it, and a command of each role. */
  const openWithCommands = async (): Promise<Database> => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir, migrations: upTo021 });
    for (const [index, role] of ROLES.entries()) {
      await sql`INSERT INTO chat_permission_role (id, role_key, description, sort_order) VALUES (${10 + index}, ${role}, ${`${role} o superior`}, ${index})`.execute(db.kysely);
    }
    for (const index of ROLES.keys()) {
      for (const viewer of ROLES.slice(index)) {
        await sql`INSERT INTO chat_permission_access (required_role_id, viewer_role_id) VALUES (${10 + index}, ${10 + ROLES.indexOf(viewer)})`.execute(db.kysely);
      }
    }
    for (const [index, role] of ROLES.entries()) {
      await sql`INSERT INTO chat_command_value (id, value, description, required_role_id, is_subcommand) VALUES (${50 + index * 3}, '{"response":"x"}', ${role}, ${10 + index}, ${index % 2})`.execute(db.kysely);
      await sql`INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (1, ${role}, ${50 + index * 3})`.execute(db.kysely);
    }
    await sql`INSERT INTO chat_command_default_value (chat_command_value_id, lookup_value, target_field, values_json) VALUES (53, 'a', '$result', '{"$result":"b"}')`.execute(db.kysely);
    return db;
  };

  const rolesByCommand = async (db: Database) => {
    const found = await rows<{ description: string; role_key: string }>(db, `SELECT command_values.description, roles.role_key FROM chat_command_role
      JOIN chat_command_value AS command_values ON command_values.id = chat_command_role.chat_command_value_id
      JOIN chat_permission_role AS roles ON roles.id = chat_command_role.role_id ORDER BY command_values.id, roles.sort_order`);
    const result: Record<string, string[]> = Object.fromEntries(ROLES.map((role) => [role, []]));
    for (const { description, role_key } of found) result[description].push(role_key);
    return result;
  };

  it('keeps the role of each command alone, keeping the commands and their IDs, and leaves the schema of a new database', async () => {
    const db = await openWithCommands();
    const commands = await rows(db, 'SELECT id, value, description, is_subcommand FROM chat_command_value ORDER BY id');

    await expect(migrateDatabase(db, { backupDir, migrations: upTo022 })).resolves.toMatchObject({ applied: ['022_command_allowed_roles'] });
    expect(await rolesByCommand(db)).toEqual({
      basic: ['basic'],
      subscriptor: ['subscriptor'],
      vip: ['vip'],
      mod: ['mod'],
      bot: ['bot'],
      broadcaster: [],
    });
    expect(await rows(db, 'SELECT id, value, description, is_subcommand FROM chat_command_value ORDER BY id')).toEqual(commands);
    expect(await rows(db, 'SELECT role_key, description FROM chat_permission_role ORDER BY sort_order')).toEqual([
      { role_key: 'basic', description: 'todos' },
      { role_key: 'subscriptor', description: 'suscriptores' },
      { role_key: 'vip', description: 'vips' },
      { role_key: 'mod', description: 'moderadores' },
      { role_key: 'bot', description: 'bot' },
      { role_key: 'broadcaster', description: 'broadcaster' },
    ]);
    expect(await rows(db, "SELECT name FROM sqlite_master WHERE name = 'chat_permission_access'")).toEqual([]);
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);

    // Removing a command still removes its aliases, defaults, and roles.
    await sql`DELETE FROM chat_command_value WHERE id = 53`.execute(db.kysely);
    expect(await rows(db, 'SELECT * FROM chat_command_alias WHERE chat_command_value_id = 53')).toEqual([]);
    expect(await rows(db, 'SELECT * FROM chat_command_default_value')).toEqual([]);
    expect(await rows(db, 'SELECT * FROM chat_command_role WHERE chat_command_value_id = 53')).toEqual([]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir, migrations: upTo022 });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });

});

describe('023_list_names', () => {
  const upTo022 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '023'));

  it('rewrites list names like command aliases, keeps the first of the ones that end up equal, and leaves the schema of a new database', async () => {
    const db = await openLegacyDatabase();
    await migrateDatabase(db, { backupDir, migrations: upTo022 });
    await sql`INSERT INTO "user" (id, public_id, telemetry_id, twitch_id, username, twitch_username) VALUES (2, '00000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '2', 'other', 'other')`.execute(db.kysely);
    const lists: Array<[number, number, string]> = [
      [10, 1, 'Cola'], [11, 1, 'cola'], [12, 1, 'Canción de Año'], [13, 1, 'cola de juego'], [14, 1, '¿?!'], [15, 1, 'prototype'],
      [16, 2, 'COLA'], [17, 1, 'ok_1'],
    ];
    for (const [id, userId, name] of lists) {
      await sql`INSERT INTO chat_list (id, user_id, name, created_at) VALUES (${id}, ${userId}, ${name}, 1)`.execute(db.kysely);
      await sql`INSERT INTO chat_list_item (list_id, position, data_json, created_at) VALUES (${id}, 0, '{"key":"a","value":"A"}', 1)`.execute(db.kysely);
    }

    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: ['023_list_names', '024_ai_cooldown', '025_ai_chat_enabled', '026_ai_chat_language', '027_ai_helper_enabled', '028_chat_reactions', '029_drop_command_prefix', '030_overlay_trigger_queued', '031_music', '032_music_cooldown', '033_giveaways', '034_giveaway_duration', '035_command_counter', '036_timer_min_chat_lines', '037_stream_summary', '038_stream_history', '039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT id, user_id, name FROM chat_list ORDER BY id')).toEqual([
      { id: 10, user_id: 1, name: 'cola' },
      { id: 12, user_id: 1, name: 'cancion_de_ano' },
      { id: 13, user_id: 1, name: 'cola_de_juego' },
      { id: 14, user_id: 1, name: 'lista14' },
      { id: 15, user_id: 1, name: 'lista15' },
      { id: 16, user_id: 2, name: 'cola' },
      { id: 17, user_id: 1, name: 'ok_1' },
    ]);
    expect(await rows(db, 'SELECT list_id FROM chat_list_item ORDER BY list_id')).toEqual(
      [10, 12, 13, 14, 15, 16, 17].map((list_id) => ({ list_id })),
    );
    await expect(sql`UPDATE chat_list SET name = 'Cola' WHERE id = 10`.execute(db.kysely)).rejects.toThrow(/CHECK/);
    await sql`DELETE FROM chat_list WHERE id = 10`.execute(db.kysely);
    expect(await rows(db, 'SELECT * FROM chat_list_item WHERE list_id = 10')).toEqual([]);
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    expect(await rows(db, 'PRAGMA foreign_key_check')).toEqual([]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});

describe('025_ai_chat_enabled', () => {
  it('adds the chat AI switch while leaving existing channels enabled by default', async () => {
    const db = await openLegacyDatabase();
    const upTo024 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '025'));
    await migrateDatabase(db, { backupDir, migrations: upTo024 });
    await sql`INSERT INTO chat_channel_settings (user_id) VALUES (1)`.execute(db.kysely);
    await expect(migrateDatabase(db, { backupDir})).resolves.toMatchObject({ applied: ['025_ai_chat_enabled', '026_ai_chat_language', '027_ai_helper_enabled', '028_chat_reactions', '029_drop_command_prefix', '030_overlay_trigger_queued', '031_music', '032_music_cooldown', '033_giveaways', '034_giveaway_duration', '035_command_counter', '036_timer_min_chat_lines', '037_stream_summary', '038_stream_history', '039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT ai_helper_enabled, ai_chat_enabled, ai_chat_language FROM chat_channel_settings WHERE user_id = 1')).toEqual([{ ai_helper_enabled: null, ai_chat_enabled: null, ai_chat_language: null }]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});

describe('029_drop_command_prefix', () => {
  it('removes the prefix of the channels, keeping the rest of their settings', async () => {
    const db = await openLegacyDatabase();
    const upTo028 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '029'));
    await migrateDatabase(db, { backupDir, migrations: upTo028 });
    await sql`INSERT INTO chat_channel_settings (user_id, ai_trigger, allow_mod_panel, command_prefix) VALUES (1, '@ia', 1, '+')`.execute(db.kysely);
    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: ['029_drop_command_prefix', '030_overlay_trigger_queued', '031_music', '032_music_cooldown', '033_giveaways', '034_giveaway_duration', '035_command_counter', '036_timer_min_chat_lines', '037_stream_summary', '038_stream_history', '039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT user_id, ai_trigger, allow_mod_panel FROM chat_channel_settings WHERE user_id = 1')).toEqual([{ user_id: 1, ai_trigger: '@ia', allow_mod_panel: 1 }]);
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});

describe('030_overlay_trigger_queued', () => {
  it('leaves the saved alerts as they are, showing at once', async () => {
    const db = await openLegacyDatabase();
    const upTo029 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '030'));
    await migrateDatabase(db, { backupDir, migrations: upTo029 });
    await sql`INSERT INTO overlay (id, user_id, token) VALUES (1, 1, 'token-1')`.execute(db.kysely);
    await sql`INSERT INTO overlay_trigger (id, overlay_id, source_type, event_key, enabled, cooldown_seconds) VALUES (1, 1, 'eventsub', 'onfollow', 1, 30)`.execute(db.kysely);
    await sql`INSERT INTO overlay_element (overlay_trigger_id, position, type, duration_seconds, config_json) VALUES (1, 0, 'iframe', 8, '{"url":"https://example.com"}')`.execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: ['030_overlay_trigger_queued', '031_music', '032_music_cooldown', '033_giveaways', '034_giveaway_duration', '035_command_counter', '036_timer_min_chat_lines', '037_stream_summary', '038_stream_history', '039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT id, event_key, enabled, cooldown_seconds, queued FROM overlay_trigger')).toEqual([
      { id: 1, event_key: 'onfollow', enabled: 1, cooldown_seconds: 30, queued: null },
    ]);
    expect(await rows(db, 'SELECT type FROM overlay_element WHERE overlay_trigger_id = 1')).toEqual([{ type: 'iframe' }]);
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});

describe('034_giveaway_duration', () => {
  it('gives a minute to the giveaways from before, also the one that goes on', async () => {
    const db = await openLegacyDatabase();
    const upTo033 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '034'));
    await migrateDatabase(db, { backupDir, migrations: upTo033 });
    await sql`INSERT INTO giveaway (user_id, prize, command, allowed_roles, language, cry_seconds, phase, phase_at, created_at) VALUES (1, 'Key', 'join', '[]', 'en', 45, 'open', 1, 1)`.execute(db.kysely);

    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: ['034_giveaway_duration', '035_command_counter', '036_timer_min_chat_lines', '037_stream_summary', '038_stream_history', '039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT prize, phase, cry_seconds, duration_seconds FROM giveaway')).toEqual([{ prize: 'Key', phase: 'open', cry_seconds: 45, duration_seconds: 60 }]);
    expect(await rows(db, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);

    const fresh = await open();
    await migrateDatabase(fresh, { backupDir });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});

describe('035_command_counter', () => {
  it('starts the commands from before with their counter at 0', async () => {
    const db = await open();
    const upTo034 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '035'));
    await migrateDatabase(db, { backupDir, migrations: upTo034 });
    await sql`INSERT INTO "user" (public_id, telemetry_id, twitch_id, username, twitch_username) VALUES ('00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '1', 'someone', 'someone')`.execute(db.kysely);
    await sql`INSERT INTO chat_command_value (value, description) VALUES ('{"response":"Hola"}', '')`.execute(db.kysely);
    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: ['035_command_counter', '036_timer_min_chat_lines', '037_stream_summary', '038_stream_history', '039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT value, counter FROM chat_command_value')).toEqual([{ value: '{"response":"Hola"}', counter: 0 }]);
  });
});

describe('036_timer_min_chat_lines', () => {
  it('leaves the timers from before without a minimum of chat messages', async () => {
    const db = await open();
    const upTo035 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '036'));
    await migrateDatabase(db, { backupDir, migrations: upTo035 });
    await sql`INSERT INTO "user" (id, public_id, telemetry_id, twitch_id, username, twitch_username) VALUES (1, '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '1', 'someone', 'someone')`.execute(db.kysely);
    await sql`INSERT INTO chat_timer (user_id, name, interval_minutes, action) VALUES (1, 'redes', 15, 'Seguime')`.execute(db.kysely);
    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: ['036_timer_min_chat_lines', '037_stream_summary', '038_stream_history', '039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT name, min_chat_lines FROM chat_timer')).toEqual([{ name: 'redes', min_chat_lines: 0 }]);
  });
});

describe('037_stream_summary', () => {
  it('adds the last stream of each channel to a database with accounts, and leaves the schema of a new one', async () => {
    const db = await open();
    const upTo036 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '037'));
    await migrateDatabase(db, { backupDir, migrations: upTo036 });
    await sql`INSERT INTO "user" (id, public_id, telemetry_id, twitch_id, username, twitch_username) VALUES (1, '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '1', 'someone', 'someone')`.execute(db.kysely);
    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: ['037_stream_summary', '038_stream_history', '039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT * FROM stream_summary')).toEqual([]);
    const fresh = await open();
    await migrateDatabase(fresh, { backupDir });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});

describe('038_stream_history', () => {
  it('keeps the last stream counted before it, with its new counts at 0', async () => {
    const db = await open();
    const upTo037 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '038'));
    await migrateDatabase(db, { backupDir, migrations: upTo037 });
    await sql`INSERT INTO "user" (id, public_id, telemetry_id, twitch_id, username, twitch_username) VALUES (1, '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '1', 'someone', 'someone')`.execute(db.kysely);
    await sql`INSERT INTO stream_summary (user_id, started_at, twitch_started_at, seen_at, ended_at) VALUES (1, 10, 10, 20, 20)`.execute(db.kysely);
    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: ['038_stream_history', '039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT started_at, followers, subs, raids, top_raid_id FROM stream_summary')).toEqual([{ started_at: 10, followers: 0, subs: 0, raids: 0, top_raid_id: null }]);
    const fresh = await open();
    await migrateDatabase(fresh, { backupDir });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});

describe('039_overlay_used', () => {
  it('keeps the overlays from before it, as never connected', async () => {
    const db = await open();
    const upTo038 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '039'));
    await migrateDatabase(db, { backupDir, migrations: upTo038 });
    await sql`INSERT INTO "user" (id, public_id, telemetry_id, twitch_id, username, twitch_username) VALUES (1, '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '1', 'someone', 'someone')`.execute(db.kysely);
    await sql`INSERT INTO overlay (user_id, token) VALUES (1, 'a-token')`.execute(db.kysely);
    await expect(migrateDatabase(db, { backupDir })).resolves.toMatchObject({ applied: ['039_overlay_used', '040_discord', '041_event_cooldown', '042_discord_summary_message'] });
    expect(await rows(db, 'SELECT token, used FROM overlay')).toEqual([{ token: 'a-token', used: 0 }]);
    const fresh = await open();
    await migrateDatabase(fresh, { backupDir });
    expect(await schemaOf(db)).toEqual(await schemaOf(fresh));
  });
});
