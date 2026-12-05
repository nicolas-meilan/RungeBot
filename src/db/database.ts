import BetterSqlite3 from 'better-sqlite3';
import { CompiledQuery, Kysely, SqliteDialect, sql } from 'kysely';
import type { Tables } from './tables';

export type RunResult = { changes: number; lastID: number };

/**
 * One SQLite connection. Repositories receive it from whoever opened it; no module opens a connection
 * when it is imported. `kysely` is the typed query builder; `run`, `get`, and `all` run raw SQL on the
 * same connection (repositories are moving to `kysely`).
 */
export interface Database {
  kysely: Kysely<Tables>;
  /**
   * Runs `work` in a BEGIN IMMEDIATE transaction. It holds the connection until it finishes, so no
   * other query runs in between: inside `work`, query only through `trx` (a query on `kysely` waits
   * for the transaction and never finishes).
   */
  transaction: <T>(work: (trx: Kysely<Tables>) => Promise<T>) => Promise<T>;
  run: (query: string, params?: unknown[]) => Promise<RunResult>;
  get: <T>(query: string, params?: unknown[]) => Promise<T | undefined>;
  all: <T>(query: string, params?: unknown[]) => Promise<T[]>;
  close: () => Promise<void>;
}

// better-sqlite3 only binds numbers, strings, bigints, buffers, and null: bind booleans as 0/1 and
// undefined as NULL, as sqlite3 did.
const toParameter = (value: unknown): unknown => {
  if (typeof value === 'boolean') return Number(value);
  return value === undefined ? null : value;
};

/** Wraps a Kysely instance. */
export const wrapKysely = (kysely: Kysely<Tables>): Database => {
  const execute = <T>(query: string, params: unknown[] = []) => (
    kysely.executeQuery<T>(CompiledQuery.raw(query, params.map(toParameter)))
  );
  return {
    kysely,
    transaction: (work) => kysely.connection().execute(async (trx) => {
      await sql`BEGIN IMMEDIATE`.execute(trx);
      try {
        const result = await work(trx);
        await sql`COMMIT`.execute(trx);
        return result;
      } catch (error) {
        await sql`ROLLBACK`.execute(trx);
        throw error;
      }
    }),
    run: async (query, params) => {
      const result = await execute(query, params);
      return { changes: Number(result.numAffectedRows ?? 0), lastID: Number(result.insertId ?? 0) };
    },
    get: async <T>(query: string, params?: unknown[]) => (await execute<T>(query, params)).rows[0],
    all: async <T>(query: string, params?: unknown[]) => [...(await execute<T>(query, params)).rows],
    close: () => kysely.destroy(),
  };
};

/** Opens (and creates, when missing) a SQLite database with foreign keys on. */
export const openSqliteDatabase = async (file: string): Promise<Database> => {
  const connection = new BetterSqlite3(file);
  try {
    connection.pragma('foreign_keys = ON');
  } catch (error) {
    connection.close();
    throw error;
  }
  const db = wrapKysely(new Kysely<Tables>({ dialect: new SqliteDialect({ database: connection }) }));
  return {
    ...db,
    // Kysely only closes the connection if it ran a query: close it here too.
    close: async () => {
      await db.close();
      if (connection.open) connection.close();
    },
  };
};
