import path from 'path';

/** Resolves a path typed by the user against the directory where yarn was run. */
export const resolveUserPath = (filePath: string): string => (
  path.resolve(process.env.INIT_CWD || process.cwd(), filePath)
);
