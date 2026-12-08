import path from 'path';
import { getAppConfig } from './appConfig';
import { PACKAGE_ROOT } from './packageRoot';

/** Where the bot writes its data: DATA_DIR (relative paths count from the package root), or the package root. */
export const getDataDir = (): string => path.resolve(PACKAGE_ROOT, getAppConfig().dataDir || '.');

/** The SQLite database file, in the data folder. */
export const getDatabasePath = (): string => path.join(getDataDir(), 'database.db');

/** Default folder for database backups and channel exports (git-ignored: they hold channel data and encrypted tokens). */
export const getBackupDir = (): string => path.join(getDataDir(), 'backup');

/** User-uploaded overlay media and custom code packages. Never stored in the repository. */
export const getOverlayAssetsDir = (): string => path.join(getDataDir(), 'overlay-assets');

/** Files shipped with the bot (data/, obsViews/), resolved from the package root. */
export const getAssetPath = (...segments: string[]): string => path.join(PACKAGE_ROOT, ...segments);

/** The panel's build (`yarn build:web`), served by the server at /. */
export const getPanelDir = (): string => getAssetPath('apps', 'web', 'dist');

/** The OBS overlay client build, served below /overlay-app/ by the API server. */
export const getOverlayAppDir = (): string => getAssetPath('apps', 'overlay', 'dist');
