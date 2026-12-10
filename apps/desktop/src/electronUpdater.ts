import { CancellationToken } from 'builder-util-runtime';
import { autoUpdater } from 'electron-updater';
import type { Updater } from './updates';

/**
 * The Updater of electron-updater, reading the GitHub releases set in the package's `publish` (electron-builder
 * writes it into resources/app-update.yml). Nothing downloads or installs unless asked: the user decides.
 */
export const createElectronUpdater = (log: (message: string) => void): Updater => {
  const updater = autoUpdater;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  // A pre-release installed (a beta) is offered newer pre-releases, never an older version.
  updater.allowDowngrade = false;
  updater.logger = { info: log, warn: log, error: log, debug: () => undefined };
  // Errors also reject the calls below (and the logger prints them); without a listener the emitter would throw.
  updater.on('error', () => undefined);

  return {
    check: async () => {
      const result = await updater.checkForUpdates();
      return result?.isUpdateAvailable ? result.updateInfo.version : undefined;
    },
    download: async (onProgress, signal) => {
      const token = new CancellationToken();
      const cancel = () => token.cancel();
      const progress = (info: { percent: number }) => onProgress(info.percent);
      signal.addEventListener('abort', cancel);
      updater.on('download-progress', progress);
      try {
        await updater.downloadUpdate(token);
      } finally {
        signal.removeEventListener('abort', cancel);
        updater.off('download-progress', progress);
      }
    },
    // Silent: the installer reuses the folder of the installed app and opens it again when it ends.
    install: () => updater.quitAndInstall(true, true),
  };
};
