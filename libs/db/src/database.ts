import BetterSqlite3 from 'better-sqlite3';
import { Kysely, SqliteDialect, sql } from 'kysely';
import type { Tables } from './tables';

/**
 * One SQLite connection. Repositories receive it from whoever opened it; no module opens a connection
 * when it is imported.
 */
export interface Database {
  /** Typed query builder over the connection. */
  kysely: Kysely<Tables>;
  /**
   * Runs `work` in a BEGIN IMMEDIATE transaction. It holds the connection until it finishes, so no
   * other query runs in between: inside `work`, query only through `trx` (a query on `kysely` waits
   * for the transaction and never finishes).
   */
  transaction: <T>(work: (trx: Kysely<Tables>) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
}

/** Opens (and creates, when missing) a SQLite database with foreign keys on. */
export const openSqliteDatabase = async (file: string): Promise<Database> => {
  const connection = new BetterSqlite3(file);
  try {
    connection.pragma('foreign_keys = ON');
  } catch (error) {
    connection.close();
    throw error;
  }
  const kysely = new Kysely<Tables>({ dialect: new SqliteDialect({ database: connection }) });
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
    close: async () => {
      await kysely.destroy();
      // Kysely only closes the connection if it ran a query.
      if (connection.open) connection.close();
    },
  };
};
