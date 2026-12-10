import { contextBridge, ipcRenderer } from 'electron';
import {
  DESKTOP_BRIDGE_KEY,
  DESKTOP_IPC,
  desktopInfoSchema,
  type DesktopBridge,
} from '@runge-bot/contracts/desktop';

/**
 * Runs in every page of the window (sandboxed). The bridge goes only into the panel: the Twitch login pages that
 * open in the same window never see it. The main process passes what it knows as `--runge-*` arguments.
 */
const argument = (name: string) => {
  const prefix = `--runge-${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length) ?? '';
};

const info = desktopInfoSchema.safeParse({ version: argument('version'), platform: process.platform });

if (info.success && window.location.origin === argument('app-origin')) {
  const bridge: DesktopBridge = {
    ...info.data,
    openExternal: async (url) => { await ipcRenderer.invoke(DESKTOP_IPC.openExternal, url); },
    getStartWithSystem: async () => (await ipcRenderer.invoke(DESKTOP_IPC.getStartWithSystem)) === true,
    setStartWithSystem: async (enabled) => (await ipcRenderer.invoke(DESKTOP_IPC.setStartWithSystem, enabled === true)) === true,
  };
  contextBridge.exposeInMainWorld(DESKTOP_BRIDGE_KEY, bridge);
}
