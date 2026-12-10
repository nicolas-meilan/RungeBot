import { BrowserWindow, type NativeImage } from 'electron';
import { decideDocsNavigation, decideNewWindow } from './navigation';

export interface DocsWindowOptions {
  appOrigin: string;
  backgroundColor: string;
  icon: NativeImage;
  openExternal: (url: string) => void;
}

let current: BrowserWindow | undefined;

/** Navigations cancelled on purpose end with ERR_ABORTED: nothing to report. */
const ignoreAborted = (error: unknown) => {
  if (!(error instanceof Error && /ERR_ABORTED/.test(error.message))) console.error('Could not open the guide:', error);
};

/**
 * Opens a page of the guide (`url`, under /docs of the app's server) in a window of its own, so the panel keeps what is
 * being edited. Only one is open at a time: a second link loads in it. It has no preload (the guide needs no bridge).
 */
export const openDocsWindow = (url: string, options: DocsWindowOptions): void => {
  if (current && !current.isDestroyed()) {
    current.loadURL(url).catch(ignoreAborted);
    if (current.isMinimized()) current.restore();
    current.show();
    current.focus();
    return;
  }
  const window = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 480,
    minHeight: 400,
    show: false,
    icon: options.icon,
    backgroundColor: options.backgroundColor,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  current = window;
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    if (current === window) current = undefined;
  });

  const contents = window.webContents;
  const guard = (event: { url: string; preventDefault: () => void }) => {
    const decision = decideDocsNavigation(event.url, options.appOrigin);
    if (decision === 'allow') return;
    event.preventDefault();
    if (decision === 'external') options.openExternal(event.url);
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', (event) => {
    if (event.isMainFrame) guard(event);
  });
  contents.setWindowOpenHandler(({ url: target }) => {
    const decision = decideNewWindow(target, options.appOrigin);
    if (decision === 'docs') window.loadURL(target).catch(ignoreAborted);
    else if (decision === 'external') options.openExternal(target);
    return { action: 'deny' };
  });
  window.loadURL(url).catch(ignoreAborted);
};
