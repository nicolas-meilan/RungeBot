import path from 'path';

const pad = (value: number): string => String(value).padStart(2, '0');

/** database-YYYYMMDD-HHmmss.db, in local time. */
export const defaultBackupFileName = (date: Date): string => (
  `database-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.db`
);

/** Resolves a path typed by the user against the directory where yarn was run. */
export const resolveUserPath = (filePath: string): string => (
  path.resolve(process.env.INIT_CWD || process.cwd(), filePath)
);
