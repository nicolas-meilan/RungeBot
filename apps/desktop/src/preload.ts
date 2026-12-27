import { contextBridge, ipcRenderer } from 'electron';
import {
  DESKTOP_BRIDGE_KEY,
  DESKTOP_IPC,
  desktopInfoSchema,
  musicListeningSchema,
  updateStateSchema,
  type DesktopBridge,
  type UpdateState,
} from '@runge-bot/contracts/desktop';

/**
 * Runs in every page of the window (sandboxed). The bridge goes only into the panel: the Twitch login pages that
 * open in the same window never see it. The main process passes what it knows as `--runge-*` arguments.
 */
const argument = (name: string) => {
  const prefix = `--runge-${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length) ?? '';
};

const NO_UPDATE: UpdateState = { status: 'none' };

/** An update state from the main process, or none if it does not match the contract. */
const parseUpdate = (value: unknown): UpdateState => {
  const parsed = updateStateSchema.safeParse(value);
  return parsed.success ? parsed.data : NO_UPDATE;
};

const info = desktopInfoSchema.safeParse({
  version: argument('version'),
  platform: process.platform,
  startWithSystem: argument('start-with-system'),
});

if (info.success && window.location.origin === argument('app-origin')) {
  const bridge: DesktopBridge = {
    ...info.data,
    openExternal: async (url) => { await ipcRenderer.invoke(DESKTOP_IPC.openExternal, url); },
    getStartWithSystem: async () => (await ipcRenderer.invoke(DESKTOP_IPC.getStartWithSystem)) === true,
    setStartWithSystem: async (enabled) => (await ipcRenderer.invoke(DESKTOP_IPC.setStartWithSystem, enabled === true)) === true,
    openStartupSettings: async () => { await ipcRenderer.invoke(DESKTOP_IPC.openStartupSettings); },
    getUpdate: async () => parseUpdate(await ipcRenderer.invoke(DESKTOP_IPC.getUpdate)),
    onUpdate: (listener) => {
      const handler = (_event: unknown, state: unknown) => listener(parseUpdate(state));
      ipcRenderer.on(DESKTOP_IPC.updateChanged, handler);
      return () => { ipcRenderer.removeListener(DESKTOP_IPC.updateChanged, handler); };
    },
    installUpdate: async () => { await ipcRenderer.invoke(DESKTOP_IPC.installUpdate); },
    cancelUpdate: async () => { await ipcRenderer.invoke(DESKTOP_IPC.cancelUpdate); },
    getTelemetry: async () => (await ipcRenderer.invoke(DESKTOP_IPC.getTelemetry)) === true,
    setTelemetry: async (enabled) => (await ipcRenderer.invoke(DESKTOP_IPC.setTelemetry, enabled === true)) === true,
    getKeepRunningOnClose: async () => (await ipcRenderer.invoke(DESKTOP_IPC.getKeepRunningOnClose)) === true,
    setKeepRunningOnClose: async (enabled) => (await ipcRenderer.invoke(DESKTOP_IPC.setKeepRunningOnClose, enabled === true)) === true,
    setUnsavedChanges: async (dirty) => { await ipcRenderer.invoke(DESKTOP_IPC.setUnsavedChanges, dirty === true); },
    onCloseRequested: (listener) => {
      const handler = () => listener();
      ipcRenderer.on(DESKTOP_IPC.closeRequested, handler);
      return () => { ipcRenderer.removeListener(DESKTOP_IPC.closeRequested, handler); };
    },
    confirmClose: async () => { await ipcRenderer.invoke(DESKTOP_IPC.confirmClose); },
    setListening: async (listening, title) => { await ipcRenderer.invoke(DESKTOP_IPC.setListening, listening, String(title)); },
    takeListening: async () => musicListeningSchema.nullable().catch(null).parse(await ipcRenderer.invoke(DESKTOP_IPC.takeListening)),
  };
  contextBridge.exposeInMainWorld(DESKTOP_BRIDGE_KEY, bridge);
}
