import path from 'path';

/**
 * Root of the installed bot: the repository root, with package.json, .env, data/ and the app builds. Resolved
 * from this file (libs/config/src or libs/config/dist), never from the current directory. The only use of
 * __dirname to build paths: everything else goes through ./paths.
 */
export const PACKAGE_ROOT = path.resolve(__dirname, '../../..');
