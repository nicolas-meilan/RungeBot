import { BrowserWindow } from 'electron';
import { decideLoginNavigation, decideNewWindow } from './navigation';

export interface LoginWindowOptions {
  parent: BrowserWindow;
  appOrigin: string;
  title: string;
  backgroundColor: string;
  /** Twitch sent the browser back to the app (the login callback): the main window loads `url`. */
  onFinish: (url: string) => void;
  openExternal: (url: string) => void;
}

let current: BrowserWindow | undefined;

/** Navigations cancelled on purpose end with ERR_ABORTED: nothing to report. */
const ignoreAborted = (error: unknown) => {
  if (!(error instanceof Error && /ERR_ABORTED/.test(error.message))) console.error('Could not open the Twitch login:', error);
};

/**
 * Opens a Twitch login (`url`: the server route that starts it, or a Twitch page) in a modal window over the panel.
 * Closing it, or pressing Escape, goes back to the panel without logging in. Only one is open at a time.
 */
export const openLoginWindow = (url: string, options: LoginWindowOptions): void => {
  if (current && !current.isDestroyed()) {
    current.loadURL(url).catch(ignoreAborted);
    current.focus();
    return;
  }
  const window = new BrowserWindow({
    parent: options.parent,
    modal: true,
    width: 520,
    height: 760,
    minWidth: 400,
    minHeight: 500,
    show: false,
    title: options.title,
    backgroundColor: options.backgroundColor,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  current = window;
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    if (current === window) current = undefined;
  });
  // Twitch's pages set their own title: keep the window's.
  window.on('page-title-updated', (event) => event.preventDefault());

  const contents = window.webContents;
  const guard = (event: { url: string; preventDefault: () => void }) => {
    const decision = decideLoginNavigation(event.url, options.appOrigin);
    if (decision === 'allow') return;
    event.preventDefault();
    if (decision === 'finish') {
      window.close();
      options.onFinish(event.url);
    } else if (decision === 'external') {
      options.openExternal(event.url);
    }
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', (event) => {
    if (event.isMainFrame) guard(event);
  });
  contents.setWindowOpenHandler(({ url: target }) => {
    // The guide too: the login window is modal, so it goes to the system browser.
    if (decideNewWindow(target, options.appOrigin) !== 'block') options.openExternal(target);
    return { action: 'deny' };
  });
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault();
      window.close();
    }
  });
  window.loadURL(url).catch(ignoreAborted);
};
