import { Database, openSqliteDatabase } from './database';

export type { Database } from './database';

/** The bot's database file, relative to the directory the process runs in. */
export const DATABASE = './database.db';

/** Opens the bot's database. Entry points call it at startup and close it when they finish. */
export const openDatabase = (file: string = DATABASE): Promise<Database> => openSqliteDatabase(file);
