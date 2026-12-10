import fs from 'fs';
import { getAppConfig } from './appConfig';
import { getPackageManifestPath } from './paths';

let manifestVersion: string | undefined;

/** The version of package.json, read once; `unknown` if it cannot be read. */
const readManifestVersion = (): string => {
  if (manifestVersion === undefined) {
    try {
      const { version } = JSON.parse(fs.readFileSync(getPackageManifestPath(), 'utf8')) as { version?: unknown };
      manifestVersion = typeof version === 'string' && version ? version : 'unknown';
    } catch {
      manifestVersion = 'unknown';
    }
  }
  return manifestVersion;
};

/** The version shown to users: APP_VERSION when set (the desktop app's), or the one in package.json. */
export const getAppVersion = (): string => getAppConfig().appVersion || readManifestVersion();
