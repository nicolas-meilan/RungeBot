import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('../../../src/db/index');

type Callback = (error: Error | null) => void;
const sqlite = vi.hoisted(() => ({
  openError: null as Error | null,
  pragmaError: null as Error | null,
  opened: [] as string[],
  statements: [] as string[],
  pending: [] as (() => void)[],
}));

vi.mock('sqlite3', () => {
  class Database {
    constructor(file: string, callback: Callback) {
      sqlite.opened.push(file);
      sqlite.pending.push(() => callback.call(this, sqlite.openError));
    }

    run(sql: string, callback: Callback) {
      sqlite.statements.push(sql);
      sqlite.pending.push(() => callback(sqlite.pragmaError));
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
  sqlite.pending.splice(0);
});

const flush = () => sqlite.pending.shift()!();

describe('database connection', () => {
  it('opens database.db and turns foreign keys on', async () => {
    const { default: db, DATABASE } = await import('../../../src/db/index');
    expect(DATABASE).toBe('./database.db');
    expect(sqlite.opened).toEqual(['./database.db']);
    flush();
    expect(sqlite.statements).toEqual(['PRAGMA foreign_keys = ON']);
    expect(() => flush()).not.toThrow();
    expect(db).toBeDefined();
  });

  it('fails loudly when the database cannot be opened', async () => {
    sqlite.openError = new Error('locked');
    await import('../../../src/db/index');
    expect(() => flush()).toThrow('locked');
    expect(sqlite.statements).toEqual([]);
  });

  it('fails loudly when foreign keys cannot be turned on', async () => {
    sqlite.pragmaError = new Error('pragma failed');
    await import('../../../src/db/index');
    flush();
    expect(() => flush()).toThrow('pragma failed');
  });
});
