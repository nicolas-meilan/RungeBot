import { Database, openSqliteDatabase } from './database';
import { getDatabasePath } from '@twitch-bot/config/paths';

export type { Database } from './database';

/** Opens the bot's database (database.db in the data folder). Entry points call it at startup and close it when they finish. */
export const openDatabase = (file: string = getDatabasePath()): Promise<Database> => openSqliteDatabase(file);
