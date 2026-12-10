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

/** What the app tells the panel about itself. */
export const desktopInfoSchema = z.object({
  /** The installed version of the app. */
  version: z.string(),
  platform: desktopPlatformSchema,
});
export type DesktopInfo = z.infer<typeof desktopInfoSchema>;

/** IPC channels between the preload script and the main process. */
export const DESKTOP_IPC = {
  openExternal: 'runge-desktop:open-external',
  getStartWithSystem: 'runge-desktop:get-start-with-system',
  setStartWithSystem: 'runge-desktop:set-start-with-system',
} as const;

export interface DesktopBridge extends DesktopInfo {
  /** Opens an http(s) or mailto link in the system browser or mail app. Other links are ignored. */
  openExternal: (url: string) => Promise<void>;
  /** Whether the app starts, hidden in the tray, when the user logs in to the system. */
  getStartWithSystem: () => Promise<boolean>;
  /** Turns starting with the system on or off; resolves with the new value. */
  setStartWithSystem: (enabled: boolean) => Promise<boolean>;
}
