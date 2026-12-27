import { z } from 'zod';

/**
 * The bridge the desktop app's preload script puts in the panel's window as `window.rungeDesktop`. In a browser it
 * does not exist: the panel works the same without it and only adds what is specific to the app when it is there.
 */

/** The global name of the bridge in the panel's window. */
export const DESKTOP_BRIDGE_KEY = 'rungeDesktop';

/** The operating systems the app ships for (Node's process.platform). */
export const desktopPlatformSchema = z.enum(['win32', 'darwin', 'linux']);
export type DesktopPlatform = z.infer<typeof desktopPlatformSchema>;

/**
 * How the app starts with the system: `switch`, the app turns it on and off; `settings`, only the system's startup
 * settings do (the Microsoft Store package, whose startup task the app cannot read or change).
 */
export const startWithSystemModeSchema = z.enum(['switch', 'settings']);
export type StartWithSystemMode = z.infer<typeof startWithSystemModeSchema>;

/** What the app tells the panel about itself. */
export const desktopInfoSchema = z.object({
  /** The installed version of the app. */
  version: z.string(),
  platform: desktopPlatformSchema,
  startWithSystem: startWithSystemModeSchema,
});
export type DesktopInfo = z.infer<typeof desktopInfoSchema>;

/**
 * A newer release of the app, as the panel shows it. `canInstall`: the app can download and install it by itself (the
 * Windows installer); otherwise (the portable .exe, other systems for now) the release page has the download.
 */
export const updateStateSchema = z.discriminatedUnion('status', [
  /** No newer release (or it could not be checked). */
  z.object({ status: z.literal('none') }),
  z.object({ status: z.literal('available'), version: z.string(), releaseUrl: z.string(), canInstall: z.boolean() }),
  /** `percent`: 0 to 100. */
  z.object({ status: z.literal('downloading'), version: z.string(), releaseUrl: z.string(), percent: z.number().min(0).max(100) }),
  /** Downloaded: the server is stopping and the installer starts; the app opens again when it ends. */
  z.object({ status: z.literal('installing'), version: z.string(), releaseUrl: z.string() }),
  /** The download or the installation failed: it can be retried. */
  z.object({ status: z.literal('failed'), version: z.string(), releaseUrl: z.string(), message: z.string() }),
]);
export type UpdateState = z.infer<typeof updateStateSchema>;

/** The music the panel plays (PUT /music/listen): the app goes on with it in a floating window when the panel closes. */
export const musicListeningSchema = z.object({ channelId: z.string(), url: z.string() });
export type MusicListening = z.infer<typeof musicListeningSchema>;

/** IPC channels between the preload script and the main process. */
export const DESKTOP_IPC = {
  openExternal: 'runge-desktop:open-external',
  getStartWithSystem: 'runge-desktop:get-start-with-system',
  setStartWithSystem: 'runge-desktop:set-start-with-system',
  openStartupSettings: 'runge-desktop:open-startup-settings',
  getUpdate: 'runge-desktop:get-update',
  installUpdate: 'runge-desktop:install-update',
  cancelUpdate: 'runge-desktop:cancel-update',
  getTelemetry: 'runge-desktop:get-telemetry',
  setTelemetry: 'runge-desktop:set-telemetry',
  getKeepRunningOnClose: 'runge-desktop:get-keep-running-on-close',
  setKeepRunningOnClose: 'runge-desktop:set-keep-running-on-close',
  setUnsavedChanges: 'runge-desktop:set-unsaved-changes',
  confirmClose: 'runge-desktop:confirm-close',
  setListening: 'runge-desktop:set-listening',
  takeListening: 'runge-desktop:take-listening',
  /** From the main process: the new UpdateState. */
  updateChanged: 'runge-desktop:update-changed',
  /** From the main process: the window's X was clicked while the panel had unsaved changes. */
  closeRequested: 'runge-desktop:close-requested',
} as const;

export interface DesktopBridge extends DesktopInfo {
  /** Opens an http(s) or mailto link in the system browser or mail app. Other links are ignored. */
  openExternal: (url: string) => Promise<void>;
  /** Whether the app starts, hidden in the tray, when the user logs in to the system (`switch` mode only). */
  getStartWithSystem: () => Promise<boolean>;
  /** Turns starting with the system on or off; resolves with the new value. */
  setStartWithSystem: (enabled: boolean) => Promise<boolean>;
  /** Opens the system's startup settings, where the Microsoft Store package starts with the system (`settings` mode). */
  openStartupSettings: () => Promise<void>;
  /** Whether a newer release is available, and how its download or installation goes. */
  getUpdate: () => Promise<UpdateState>;
  /** Calls `listener` with every change of the update state; returns the function that stops it. */
  onUpdate: (listener: (state: UpdateState) => void) => () => void;
  /** Downloads the available release, stops the server, installs it, and opens the app again. */
  installUpdate: () => Promise<void>;
  /** Cancels a download in progress. */
  cancelUpdate: () => Promise<void>;
  /** Whether this installation may send anonymous statistics and errors (each account has its own switch too). */
  getTelemetry: () => Promise<boolean>;
  /** Turns the installation's statistics on or off (the bot restarts to apply it); resolves with the new value. */
  setTelemetry: (enabled: boolean) => Promise<boolean>;
  /** Whether closing the window keeps RungeBot running in the tray (on) or quits it (off). */
  getKeepRunningOnClose: () => Promise<boolean>;
  /** Turns keeping RungeBot running on close on or off; resolves with the new value. */
  setKeepRunningOnClose: (enabled: boolean) => Promise<boolean>;
  /** Tells the app whether the panel has unsaved changes: then the window's X asks the panel before closing. */
  setUnsavedChanges: (dirty: boolean) => Promise<void>;
  /** Calls `listener` when the X was clicked with unsaved changes; returns the function that stops it. */
  onCloseRequested: (listener: () => void) => () => void;
  /** The person chose to leave without saving: the window closes as its X does. */
  confirmClose: () => Promise<void>;
  /** What the panel plays, or null, and the title of the floating window that goes on with it when the panel closes. */
  setListening: (listening: MusicListening | null, title: string) => Promise<void>;
  /** Closes the floating window and answers what it was playing, for the panel to go on with it. */
  takeListening: () => Promise<MusicListening | null>;
}
