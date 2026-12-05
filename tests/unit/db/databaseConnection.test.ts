import os from 'os';
import path from 'path';
import { sql } from 'kysely';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../../src/db/database';

vi.unmock('../../../src/db/index');

const sqlite = vi.hoisted(() => ({
  openError: null as Error | null,
  pragmaError: null as Error | null,
  opened: [] as string[],
  pragmas: [] as string[],
  closed: 0,
}));

vi.mock('better-sqlite3', () => {
  class Database {
    open = true;

    constructor(file: string) {
      sqlite.opened.push(file);
      if (sqlite.openError) throw sqlite.openError;
    }

    pragma(source: string) {
      sqlite.pragmas.push(source);
      if (sqlite.pragmaError) throw sqlite.pragmaError;
    }

    close() {
      this.open = false;
      sqlite.closed += 1;
    }
  }
  return { default: Database };
});

beforeEach(() => {
  vi.resetModules();
  sqlite.openError = null;
  sqlite.pragmaError = null;
  sqlite.opened.splice(0);
  sqlite.pragmas.splice(0);
  sqlite.closed = 0;
});

describe('database connection', () => {
  it('opens nothing when the module is imported', async () => {
    await import('../../../src/db/index');
    expect(sqlite.opened).toEqual([]);
  });

  it('opens database.db in the data folder and turns foreign keys on', async () => {
    const { openDatabase } = await import('../../../src/db/index');
    const db = await openDatabase();
    expect(sqlite.opened).toEqual([path.resolve(__dirname, '../../../database.db')]);
    expect(sqlite.pragmas).toEqual(['foreign_keys = ON']);
    await db.close();
    expect(sqlite.closed).toBe(1);
  });

  it('opens database.db inside DATA_DIR', async () => {
    const dataDir = path.join(os.tmpdir(), 'twitchbot-data');
    vi.stubEnv('DATA_DIR', dataDir);
    const { openDatabase } = await import('../../../src/db/index');
    await openDatabase();
    expect(sqlite.opened).toEqual([path.join(dataDir, 'database.db')]);
  });

  it('rejects when the database cannot be opened', async () => {
    sqlite.openError = new Error('locked');
    const { openDatabase } = await import('../../../src/db/index');
    await expect(openDatabase()).rejects.toThrow('locked');
    expect(sqlite.pragmas).toEqual([]);
  });

  it('closes the connection and rejects when foreign keys cannot be turned on', async () => {
    sqlite.pragmaError = new Error('pragma failed');
    const { openDatabase } = await import('../../../src/db/index');
    await expect(openDatabase('other.db')).rejects.toThrow('pragma failed');
    expect(sqlite.opened).toEqual(['other.db']);
    expect(sqlite.closed).toBe(1);
  });
});

describe('transactions', () => {
  const openReal = async () => {
    vi.doUnmock('better-sqlite3');
    vi.resetModules();
    const { openSqliteDatabase } = await import('../../../src/db/database');
    const db = await openSqliteDatabase(':memory:');
    await sql`CREATE TABLE t (id INTEGER PRIMARY KEY, note TEXT NOT NULL)`.execute(db.kysely);
    return db;
  };
  const insert = (query: Database['kysely'], note: string) => sql`INSERT INTO t (note) VALUES (${note})`.execute(query);
  const notes = async (db: Database) => (
    (await sql<{ note: string }>`SELECT note FROM t ORDER BY id`.execute(db.kysely)).rows.map(({ note }) => note)
  );

  it('commits the work and returns its result, and rolls back when it fails', async () => {
    const db = await openReal();
    try {
      await expect(db.transaction(async (trx) => {
        await insert(trx, 'kept');
        return 'done';
      })).resolves.toBe('done');
      await expect(db.transaction(async (trx) => {
        await insert(trx, 'lost');
        throw new Error('failed');
      })).rejects.toThrow('failed');
      expect(await notes(db)).toEqual(['kept']);
    } finally {
      await db.close();
    }
    await expect(sql`SELECT 1`.execute(db.kysely)).rejects.toThrow();
  });

  it('makes queries outside the transaction wait until it finishes', async () => {
    const db = await openReal();
    try {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const transaction = db.transaction(async (trx) => {
        await insert(trx, 'first');
        await gate;
        await insert(trx, 'second');
      });
      const outside = insert(db.kysely, 'outside');
      release();
      await Promise.all([transaction, outside]);
      expect(await notes(db)).toEqual(['first', 'second', 'outside']);
    } finally {
      await db.close();
    }
  });
});
