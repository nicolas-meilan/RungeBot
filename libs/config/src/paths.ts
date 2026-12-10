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

/**
 * Where the files shipped with the bot live: ASSETS_DIR (relative paths count from the package root), or the
 * package root. A packaged build sets it to its own copy of data/ and the app builds, with the same layout.
 */
export const getAssetsDir = (): string => path.resolve(PACKAGE_ROOT, getAppConfig().assetsDir || '.');

/** A file shipped with the bot (data/ and the app builds), resolved from the assets folder. */
export const getAssetPath = (...segments: string[]): string => path.join(getAssetsDir(), ...segments);

/** The panel's build (`yarn build:web`), served by the server at /. */
export const getPanelDir = (): string => getAssetPath('apps', 'web', 'dist');

/** The OBS overlay app build, served below /overlay-app/. */
export const getOverlayAppDir = (): string => getAssetPath('apps', 'overlay', 'dist');

/** The file the server also logs to (LOG_FILE, relative paths count from the data folder), or undefined for the console only. */
export const getLogFile = (): string | undefined => {
  const { logFile } = getAppConfig();
  return logFile ? path.resolve(getDataDir(), logFile) : undefined;
};

/** The package.json of the installed bot (the repository root), which holds its version. */
export const getPackageManifestPath = (): string => path.join(PACKAGE_ROOT, 'package.json');
