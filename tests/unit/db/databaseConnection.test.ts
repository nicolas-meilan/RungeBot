import os from 'os';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

describe('raw queries on the connection', () => {
  it('binds booleans as 0/1 and undefined as NULL, and reports changes and the inserted ID', async () => {
    vi.doUnmock('better-sqlite3');
    vi.resetModules();
    const { openSqliteDatabase } = await import('../../../src/db/database');
    const db = await openSqliteDatabase(':memory:');
    try {
      await db.run('CREATE TABLE t (id INTEGER PRIMARY KEY, flag INTEGER, note TEXT)');
      await expect(db.run('INSERT INTO t (flag, note) VALUES (?, ?)', [true, undefined])).resolves.toEqual({ changes: 1, lastID: 1 });
      await expect(db.get('SELECT flag, note FROM t')).resolves.toEqual({ flag: 1, note: null });
      await expect(db.run('UPDATE t SET flag = ?', [false])).resolves.toMatchObject({ changes: 1 });
      await expect(db.all('SELECT flag FROM t')).resolves.toEqual([{ flag: 0 }]);
      await expect(db.get('SELECT * FROM t WHERE id = 2')).resolves.toBeUndefined();
    } finally {
      await db.close();
    }
    await expect(db.get('SELECT 1')).rejects.toThrow();
  });
});
