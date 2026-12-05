import os from 'os';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('../../../src/db/index');

type Callback = (error: Error | null) => void;
const sqlite = vi.hoisted(() => ({
  openError: null as Error | null,
  pragmaError: null as Error | null,
  opened: [] as string[],
  statements: [] as string[],
  closed: 0,
}));

vi.mock('sqlite3', () => {
  class Database {
    constructor(file: string, callback: Callback) {
      sqlite.opened.push(file);
      // sqlite3 reports the opening asynchronously.
      queueMicrotask(() => callback.call(this, sqlite.openError));
    }

    run(sql: string, _params: unknown[], callback: (this: { changes: number; lastID: number }, error: Error | null) => void) {
      sqlite.statements.push(sql);
      queueMicrotask(() => callback.call({ changes: 0, lastID: 0 }, sqlite.pragmaError));
    }

    close(callback: Callback) {
      sqlite.closed += 1;
      queueMicrotask(() => callback(null));
    }
  }
  return { default: { Database } };
});

beforeEach(() => {
  vi.resetModules();
  sqlite.openError = null;
  sqlite.pragmaError = null;
  sqlite.opened.splice(0);
  sqlite.statements.splice(0);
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
    expect(sqlite.statements).toEqual(['PRAGMA foreign_keys = ON']);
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
    expect(sqlite.statements).toEqual([]);
  });

  it('closes the connection and rejects when foreign keys cannot be turned on', async () => {
    sqlite.pragmaError = new Error('pragma failed');
    const { openDatabase } = await import('../../../src/db/index');
    await expect(openDatabase('other.db')).rejects.toThrow('pragma failed');
    expect(sqlite.opened).toEqual(['other.db']);
    expect(sqlite.closed).toBe(1);
  });
});
