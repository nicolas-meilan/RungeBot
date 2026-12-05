import path from 'path';

/**
 * Root of the installed package: the folder with package.json, .env, data/ and obsViews/. Resolved from
 * this file (src/config or dist/config), never from the current directory. The only use of __dirname
 * to build paths: everything else goes through ./paths.
 */
export const PACKAGE_ROOT = path.resolve(__dirname, '../..');
