import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, safeStorage, screen, session, shell, utilityProcess } from 'electron';
import { DESKTOP_IPC } from '@runge-bot/contracts/desktop';
import { EncryptionKeyError, loadEncryptionKey } from './encryptionKey';
import { openLoginWindow } from './loginWindow';
import { getMessages } from './messages';
import { decideNavigation, decideNewWindow, isAppUrl, isExternalUrl } from './navigation';
import { createRestartPolicy } from './restartPolicy';
import { buildServerEnv } from './serverEnv';
import {
  createServerHost,
  ServerStartCancelled,
  ServerStartFailed,
  type ServerChild,
  type ServerHost,
} from './serverHost';
import { forgetBrowsingData, forgetTwitchSession, isBotLoginUrl, isLogoutRequest } from './twitchSession';
import { loadWindowState, MIN_WINDOW_SIZE, saveWindowState } from './windowState';

/** The public Twitch app's client ID, written into the bundle by scripts/bundle-desktop.mjs. */
declare const __PUBLIC_CLIENT_ID__: string;

/**
 * Fixed: the Twitch login redirect (http://localhost:6789/auth/twitch/callback) and the overlay URLs in OBS depend
 * on it. If it is taken, the app says so and exits.
 */
const PORT = 6789;
const APP_ORIGIN = `http://localhost:${PORT}`;
/** How long the server gets to close the chat, the overlays, and the database before it is killed. */
const SHUTDOWN_TIMEOUT_MS = 10_000;
const BACKGROUND_COLOR = '#0b0b12';

// A development run never touches the data of the installed app.
if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'RungeBot-dev'));

const userData = app.getPath('userData');
const logsDir = path.join(userData, 'logs');
const messages = () => getMessages(app.getLocale());

let mainWindow: BrowserWindow | undefined;
let server: ServerHost | undefined;
/** The user asked to quit: the server is being stopped. */
let quitting = false;
/** The server is stopped: the next quit goes through. */
let readyToQuit = false;

const openExternal = (url: string) => {
  if (!isExternalUrl(url)) return;
  // Origin and path only: login URLs carry codes in the query.
  const { protocol, host, pathname } = new URL(url);
  console.log(`Opened outside the app: ${protocol}${host ? `//${host}` : ''}${pathname}`);
  void shell.openExternal(url);
};

const showStartFailure = async (title: string, message: string, detail?: string) => {
  const texts = messages();
  const { response } = await dialog.showMessageBox({
    type: 'error',
    title: 'RungeBot',
    message: title,
    detail: detail ? `${message}\n\n${detail}` : message,
    buttons: [texts.openLogs, texts.close],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (response === 0) await shell.openPath(logsDir);
};

const forkServer = (env: Record<string, string>) => (): ServerChild => {
  const child = utilityProcess.fork(path.join(__dirname, 'server.js'), [], {
    env,
    serviceName: 'RungeBot server',
    stdio: 'inherit',
  });
  return {
    send: (message) => child.postMessage(message),
    onMessage: (listener) => { child.on('message', listener); },
    onExit: (listener) => { child.on('exit', listener); },
    kill: () => { child.kill(); },
  };
};

const showLoading = async (window: BrowserWindow, restarting: boolean) => {
  await window.loadFile(path.join(__dirname, 'static', 'loading.html'), restarting ? { query: { restarting: '1' } } : {})
    .catch((error: unknown) => console.error('Could not show the loading screen:', error));
};

/** Starts the server with the loading screen in the window, then shows the panel. Quits if it cannot start. */
const launch = async (host: ServerHost, restarting: boolean) => {
  if (mainWindow) await showLoading(mainWindow, restarting);
  try {
    await host.start();
  } catch (error) {
    if (error instanceof ServerStartCancelled || quitting) return;
    const texts = messages();
    const failure = error instanceof ServerStartFailed ? error : new ServerStartFailed('unknown', String(error));
    await showStartFailure(texts.startFailedTitle, texts.startFailed[failure.reason](PORT), failure.message);
    app.quit();
    return;
  }
  if (quitting || !mainWindow) return;
  await mainWindow.loadURL(APP_ORIGIN).catch((error: unknown) => console.error('Could not load the panel:', error));
};

/** Opens a Twitch login over the panel; when Twitch comes back to the app, the panel loads that URL (the callback). */
const startLogin = async (parent: BrowserWindow, url: string) => {
  // The bot is another account: Twitch has to ask for it, not offer the one signed in. The login waits until the
  // session is gone, so its first request to Twitch never carries it.
  if (isBotLoginUrl(url, APP_ORIGIN)) {
    await forgetTwitchSession(session.defaultSession)
      .catch((error: unknown) => console.error('Could not forget the Twitch session:', error));
  }
  if (parent.isDestroyed()) return;
  openLoginWindow(url, {
    parent,
    appOrigin: APP_ORIGIN,
    title: messages().loginWindowTitle,
    backgroundColor: BACKGROUND_COLOR,
    openExternal,
    onFinish: (finalUrl) => {
      if (parent.isDestroyed()) return;
      parent.loadURL(finalUrl).catch((error: unknown) => console.error('Could not finish the login:', error));
    },
  });
};

const createWindow = (): BrowserWindow => {
  const state = loadWindowState(userData, screen.getAllDisplays().map((display) => display.workArea));
  const window = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    show: false,
    title: 'RungeBot',
    backgroundColor: BACKGROUND_COLOR,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: [`--runge-version=${app.getVersion()}`, `--runge-app-origin=${APP_ORIGIN}`],
    },
  });
  if (state.maximized) window.maximize();
  window.once('ready-to-show', () => window.show());
  window.on('close', () => {
    try {
      saveWindowState(userData, { ...window.getNormalBounds(), maximized: window.isMaximized() });
    } catch (error) {
      console.error('Could not save the window state:', error);
    }
  });
  window.on('closed', () => { mainWindow = undefined; });

  const contents = window.webContents;
  const guard = (event: { url: string; preventDefault: () => void }) => {
    const decision = decideNavigation(event.url, APP_ORIGIN);
    if (decision === 'allow') return;
    event.preventDefault();
    if (decision === 'login') void startLogin(window, event.url);
    else if (decision === 'external') openExternal(event.url);
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', (event) => {
    if (event.isMainFrame) guard(event);
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (decideNewWindow(url) === 'external') openExternal(url);
    return { action: 'deny' };
  });
  return window;
};

const start = async () => {
  fs.mkdirSync(userData, { recursive: true });
  const texts = messages();

  let encryptionKey: string;
  try {
    const loaded = await loadEncryptionKey(userData, safeStorage);
    encryptionKey = loaded.key;
    if (loaded.created && loaded.weaklyProtected) {
      await dialog.showMessageBox({ type: 'warning', title: 'RungeBot', message: texts.weakKeyTitle, detail: texts.weakKey });
    }
  } catch (error) {
    if (!(error instanceof EncryptionKeyError)) throw error;
    await dialog.showMessageBox({
      type: 'error',
      title: 'RungeBot',
      message: texts.keyUnreadableTitle,
      detail: `${texts.keyUnreadable(error.file)}\n\n${error.message}`,
    });
    app.exit(1);
    return;
  }

  // Only the panel may ask for permissions (clipboard, notifications); the Twitch login pages and embeds may not.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback, details) => {
    callback(isAppUrl(details.requestingUrl, APP_ORIGIN));
  });
  // A logout of the panel also forgets what the logins left in the window, so the next one starts from scratch.
  session.defaultSession.webRequest.onCompleted({ urls: [`${APP_ORIGIN}/api/session/logout`] }, (details) => {
    if (!isLogoutRequest(details, APP_ORIGIN)) return;
    forgetBrowsingData(session.defaultSession)
      .catch((error: unknown) => console.error('Could not forget the browsing data after the logout:', error));
  });
  ipcMain.handle(DESKTOP_IPC.openExternal, (event, url: unknown) => {
    if (event.senderFrame && isAppUrl(event.senderFrame.url, APP_ORIGIN) && typeof url === 'string') openExternal(url);
  });

  const env = buildServerEnv(process.env, {
    dataDir: userData,
    assetsDir: path.join(__dirname, 'assets'),
    logFile: path.join(logsDir, 'server.log'),
    publicClientId: __PUBLIC_CLIENT_ID__,
    encryptionKey,
    port: PORT,
  });
  const host = createServerHost(forkServer(env));
  server = host;
  const restarts = createRestartPolicy();
  host.onCrash((code) => {
    if (quitting) return;
    console.error(`The server stopped unexpectedly (exit code ${code}).`);
    if (restarts.tryRestart()) {
      void launch(host, true);
      return;
    }
    void showStartFailure(messages().crashedTitle, messages().crashed).then(() => app.quit());
  });

  mainWindow = createWindow();
  await launch(host, false);
};

if (!app.requestSingleInstanceLock()) {
  // Another RungeBot is open: it gets the focus (second-instance) and this one leaves.
  app.exit(0);
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.on('before-quit', (event) => {
    if (readyToQuit) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    const stopping = server ? server.stop(SHUTDOWN_TIMEOUT_MS) : Promise.resolve();
    void stopping
      .catch((error: unknown) => console.error('Could not stop the server:', error))
      .finally(() => {
        readyToQuit = true;
        app.quit();
      });
  });

  // Until the tray (E4), closing the window quits the app on every system.
  app.on('window-all-closed', () => app.quit());

  app.whenReady().then(start).catch((error: unknown) => {
    console.error('RungeBot could not start:', error);
    app.exit(1);
  });
}
