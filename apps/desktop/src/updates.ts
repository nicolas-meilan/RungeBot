import type { UpdateState } from '@runge-bot/contracts/desktop';

/** The GitHub repository whose releases carry the app's packages (release.yml uploads them). */
export const RELEASES_REPOSITORY = 'nicolas-meilan/RungeBot';

/** The public site (the landing); the panel's About page has it too (aboutInfo.ts). */
export const HOME_URL = 'https://rungebot.app/';

/** The site's terms of use or privacy policy in the app's language (Spanish under /es/), as the panel links them. */
export const legalPageUrl = (page: 'terms' | 'privacy', locale: string): string => (
  `${HOME_URL}${locale.toLowerCase().startsWith('es') ? 'es/' : ''}${page}/`
);

/** The page of a release: the download for the packages the app cannot install by itself. */
export const releaseUrl = (version: string) => `https://github.com/${RELEASES_REPOSITORY}/releases/tag/v${version}`;

/**
 * What the controller needs from electron-updater. `check` resolves with the newer version, or undefined when the
 * installed one is the latest (stable releases only, unless the installed version is a pre-release; a release
 * without this platform's update file, latest.yml, counts as none yet).
 */
export interface Updater {
  check: () => Promise<string | undefined>;
  /** Downloads the release that `check` found; rejects when `signal` aborts. */
  download: (onProgress: (percent: number) => void, signal: AbortSignal) => Promise<void>;
  /** Runs the downloaded installer, silently, and quits; the installer opens the app again when it ends. */
  install: () => void;
}

export interface UpdateControllerOptions {
  updater: Updater;
  /** The app can install the release by itself (the Windows installer, not the portable .exe or other systems). */
  canInstall: boolean;
  /** Stops the server, so nothing uses the database while the app is replaced. */
  beforeInstall: () => Promise<void>;
  onChange: (state: UpdateState) => void;
  log?: (message: string, error?: unknown) => void;
}

export interface UpdateController {
  state: () => UpdateState;
  /** Looks for a newer release. Never rejects: without network (or GitHub) there is just no update. */
  check: () => Promise<UpdateState>;
  /** Downloads the available release, then stops the server and installs it. Errors end in the `failed` state. */
  install: () => Promise<void>;
  /** Cancels a download in progress: the release stays available. */
  cancel: () => void;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const createUpdateController = ({ updater, canInstall, beforeInstall, onChange, log }: UpdateControllerOptions): UpdateController => {
  let current: UpdateState = { status: 'none' };
  let download: AbortController | undefined;

  const set = (next: UpdateState) => {
    current = next;
    onChange(next);
  };

  const check = async () => {
    if (current.status !== 'none') return current;
    try {
      const version = await updater.check();
      if (version && current.status === 'none') set({ status: 'available', version, releaseUrl: releaseUrl(version), canInstall });
    } catch (error) {
      log?.('Could not look for updates', error);
    }
    return current;
  };

  const install = async () => {
    if (!canInstall || (current.status !== 'available' && current.status !== 'failed')) return;
    const { version, releaseUrl: url } = current;
    const controller = new AbortController();
    download = controller;
    let lastPercent = 0;
    set({ status: 'downloading', version, releaseUrl: url, percent: 0 });
    try {
      await updater.download((percent) => {
        const rounded = Math.min(100, Math.max(0, Math.floor(percent)));
        if (controller.signal.aborted || rounded === lastPercent) return;
        lastPercent = rounded;
        set({ status: 'downloading', version, releaseUrl: url, percent: rounded });
      }, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      log?.('The update could not be downloaded', error);
      set({ status: 'failed', version, releaseUrl: url, message: message(error) });
      return;
    } finally {
      if (download === controller) download = undefined;
    }
    if (controller.signal.aborted) return;
    set({ status: 'installing', version, releaseUrl: url });
    try {
      await beforeInstall();
      updater.install();
    } catch (error) {
      log?.('The update could not be installed', error);
      set({ status: 'failed', version, releaseUrl: url, message: message(error) });
    }
  };

  const cancel = () => {
    if (current.status !== 'downloading' || !download) return;
    const { version, releaseUrl: url } = current;
    download.abort();
    download = undefined;
    set({ status: 'available', version, releaseUrl: url, canInstall });
  };

  return { state: () => current, check, install, cancel };
};
