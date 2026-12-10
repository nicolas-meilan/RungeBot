import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  utilityProcess,
  type IpcMainInvokeEvent,
} from 'electron';
import { DESKTOP_IPC } from '@runge-bot/contracts/desktop';
import type { OverlayUrl, ServerNotice } from '@runge-bot/contracts/serverProcess';
import {
  createLinuxAutoStart,
  createLoginItemAutoStart,
  HIDDEN_ARGUMENT,
  linuxAutostartDir,
  type AutoStart,
  type LaunchCommand,
} from './autoStart';
import { DAILY_BACKUP_CHECK_MS, isDailyBackupDue } from './dailyBackup';
import {
  EncryptionKeyError,
  formatRecoveryKey,
  loadEncryptionKey,
  parseRecoveryKey,
  replaceEncryptionKey,
} from './encryptionKey';
import { openLoginWindow } from './loginWindow';
import { buildAppMenu, buildTrayMenu, trayTooltip, type HelpActions, type TrayState } from './menus';
import { getMessages } from './messages';
import { decideNavigation, decideNewWindow, isAppUrl, isExternalUrl } from './navigation';
import { createNoticeThrottle } from './noticeThrottle';
import { loadPreferences, savePreferences, type Preferences } from './preferences';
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
/** How often the tray's overlay URLs are read again (a channel may be added from the panel). */
const OVERLAY_URLS_REFRESH_MS = 30_000;
const BACKGROUND_COLOR = '#0b0b12';
/** The installer's app ID (E5): Windows groups the notifications under it. */
const APP_ID = 'com.rungebot.app';

// A development run never touches the data of the installed app.
if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'RungeBot-dev'));

const userData = app.getPath('userData');
const logsDir = path.join(userData, 'logs');
const messages = () => getMessages(app.getLocale());

/**
 * What the system runs to start the app: the portable .exe (it runs from a temporary folder that changes on every
 * start, so the file itself), the AppImage, the installed program, or Electron with this folder (development).
 */
const launchCommand: LaunchCommand = app.isPackaged
  ? { executable: process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE || process.execPath, args: [] }
  : { executable: process.execPath, args: [app.getAppPath()] };

/** Started by the system at login: the app stays in the tray. */
const startedHidden = process.argv.includes(HIDDEN_ARGUMENT)
  || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);

let mainWindow: BrowserWindow | undefined;
let tray: Tray | undefined;
let server: ServerHost | undefined;
let preferences: Preferences = loadPreferences(userData);
/** The user asked to quit: the server is being stopped. */
let quitting = false;
/** The server is stopped: the next quit goes through. */
let readyToQuit = false;
/** A restart asked from the menu (or a key import) is running. */
let restarting = false;

const trayState: TrayState = { status: 'starting', notices: [], overlayUrls: [], autoStart: false };

const logError = (what: string) => (error: unknown) => console.error(`${what}:`, error);

const openExternal = (url: string) => {
  if (!isExternalUrl(url)) return;
  // Origin and path only: login URLs carry codes in the query.
  const { protocol, host, pathname } = new URL(url);
  console.log(`Opened outside the app: ${protocol}${host ? `//${host}` : ''}${pathname}`);
  void shell.openExternal(url);
};

const updatePreferences = (changes: Partial<Preferences>) => {
  preferences = { ...preferences, ...changes };
  try {
    savePreferences(userData, preferences);
  } catch (error) {
    logError('Could not save the preferences')(error);
  }
};

const appIcon = () => nativeImage.createFromPath(path.join(__dirname, 'static', 'icon.png'));

const notify = (title: string, body: string) => {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title, body, icon: appIcon() });
  notification.on('click', () => showPanel());
  notification.show();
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

const showError = (error: unknown) => {
  void dialog.showMessageBox({
    type: 'error',
    title: 'RungeBot',
    message: messages().actionFailed,
    detail: error instanceof Error ? error.message : String(error),
  });
};

// ---- Tray ----

const refreshTray = () => {
  if (!tray) return;
  const texts = messages();
  tray.setToolTip(trayTooltip(trayState, texts));
  tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenu(trayState, texts, {
    openPanel: () => showPanel(),
    copyOverlayUrl: copyOverlayUrl,
    restartBot: () => { void restartServer(); },
    setAutoStart,
    quit: () => app.quit(),
    help: helpActions,
  })));
};

const setStatus = (status: TrayState['status']) => {
  trayState.status = status;
  if (status !== 'running') trayState.notices = [];
  refreshTray();
};

const sameUrls = (a: OverlayUrl[], b: OverlayUrl[]) => (
  a.length === b.length && a.every((entry, index) => entry.channel === b[index].channel && entry.url === b[index].url)
);

const refreshOverlayUrls = async () => {
  if (!server?.isReady()) return;
  const urls = await server.overlayUrls().catch((error: unknown) => {
    logError('Could not read the overlay URLs')(error);
    return trayState.overlayUrls;
  });
  if (sameUrls(urls, trayState.overlayUrls)) return;
  trayState.overlayUrls = urls;
  refreshTray();
};

const copyOverlayUrl = (url: string) => {
  clipboard.writeText(url);
  const channel = trayState.overlayUrls.find((entry) => entry.url === url)?.channel ?? '';
  notify('RungeBot', messages().overlayUrlCopied(channel));
};

const createTray = () => {
  const size = process.platform === 'darwin' ? 16 : 32;
  tray = new Tray(appIcon().resize({ width: size, height: size }));
  // Windows and Linux: a click opens the panel; the menu is on the right click. macOS opens the menu on a click.
  tray.on('click', () => { if (process.platform !== 'darwin') showPanel(); });
  refreshTray();
};

// ---- Start with the system ----

const autoStart: AutoStart = process.platform === 'linux'
  ? createLinuxAutoStart(linuxAutostartDir(process.env, app.getPath('home')), launchCommand)
  : createLoginItemAutoStart(app, launchCommand);

const readAutoStart = (): boolean => {
  try {
    return autoStart.isEnabled();
  } catch (error) {
    logError('Could not read the start with the system setting')(error);
    return false;
  }
};

const setAutoStart = (enabled: boolean): boolean => {
  try {
    autoStart.setEnabled(enabled);
  } catch (error) {
    logError('Could not change the start with the system setting')(error);
  }
  trayState.autoStart = readAutoStart();
  refreshTray();
  return trayState.autoStart;
};

// ---- Server ----

let serverEnv: Record<string, string> = {};

const forkServer = (): ServerChild => {
  const child = utilityProcess.fork(path.join(__dirname, 'server.js'), [], {
    env: serverEnv,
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

const showLoading = async (window: BrowserWindow, isRestart: boolean) => {
  await window.loadFile(path.join(__dirname, 'static', 'loading.html'), isRestart ? { query: { restarting: '1' } } : {})
    .catch(logError('Could not show the loading screen'));
};

const runDailyBackup = async () => {
  if (!server?.isReady() || !isDailyBackupDue(preferences.lastDailyBackupAt, Date.now())) return;
  try {
    await server.backup('daily');
    updatePreferences({ lastDailyBackupAt: Date.now() });
  } catch (error) {
    logError('The daily backup failed')(error);
  }
};

/** Starts the server with the loading screen in the window, then shows the panel. Quits if it cannot start. */
const launch = async (host: ServerHost, isRestart: boolean) => {
  setStatus('starting');
  if (mainWindow) await showLoading(mainWindow, isRestart);
  try {
    await host.start();
  } catch (error) {
    if (error instanceof ServerStartCancelled || quitting) return;
    setStatus('stopped');
    const texts = messages();
    const failure = error instanceof ServerStartFailed ? error : new ServerStartFailed('unknown', String(error));
    await showStartFailure(texts.startFailedTitle, texts.startFailed[failure.reason](PORT), failure.message);
    app.quit();
    return;
  }
  if (quitting) return;
  setStatus('running');
  void refreshOverlayUrls();
  void runDailyBackup();
  if (mainWindow) await mainWindow.loadURL(APP_ORIGIN).catch(logError('Could not load the panel'));
};

/** Stops the server and starts it again (the tray's "Restart bot", a key import). Not counted as a crash. */
const restartServer = async () => {
  const host = server;
  if (!host || restarting || quitting) return;
  restarting = true;
  try {
    setStatus('starting');
    await host.stop(SHUTDOWN_TIMEOUT_MS);
    if (!quitting) await launch(host, true);
  } finally {
    restarting = false;
  }
};

const onNotice = (throttle: ReturnType<typeof createNoticeThrottle>) => (notice: ServerNotice) => {
  const same = (other: ServerNotice) => JSON.stringify(other) === JSON.stringify(notice);
  if (!trayState.notices.some(same)) {
    trayState.notices = [...trayState.notices, notice];
    refreshTray();
  }
  if (!throttle.shouldShow(notice)) return;
  const { title, body } = messages().noticeNotification(notice);
  notify(title, body);
};

// ---- Help menu ----

const backupNow = async () => {
  if (!server) return;
  const texts = messages();
  try {
    const file = await server.backup('manual');
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'RungeBot',
      message: texts.backupDone(file),
      buttons: [texts.showInFolder, texts.close],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) shell.showItemInFolder(file);
  } catch (error) {
    await dialog.showMessageBox({
      type: 'error',
      title: 'RungeBot',
      message: texts.backupFailed,
      detail: error instanceof Error ? error.message : String(error),
    });
  }
};

let encryptionKey = '';

const saveRecoveryKey = async () => {
  const texts = messages();
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'RungeBot',
    message: texts.saveKeyWarningTitle,
    detail: texts.saveKeyWarning,
    buttons: [texts.saveKeyContinue, texts.cancel],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (response !== 0) return;
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: texts.menu.saveRecoveryKey,
    defaultPath: path.join(app.getPath('documents'), 'RungeBot-recovery-key.txt'),
    filters: [{ name: texts.recoveryKeyFilter, extensions: ['txt'] }],
  });
  if (canceled || !filePath) return;
  fs.writeFileSync(filePath, formatRecoveryKey(encryptionKey), { mode: 0o600 });
  await dialog.showMessageBox({ type: 'info', title: 'RungeBot', message: texts.keySaved(filePath) });
};

const importRecoveryKey = async () => {
  const texts = messages();
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'RungeBot',
    message: texts.importKeyTitle,
    detail: texts.importKeyConfirm,
    buttons: [texts.importKeyContinue, texts.cancel],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (response !== 0) return;
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: texts.menu.importRecoveryKey,
    properties: ['openFile', 'showHiddenFiles'],
  });
  if (canceled || !filePaths[0]) return;
  const key = parseRecoveryKey(fs.readFileSync(filePaths[0], 'utf8'));
  if (!key) {
    await dialog.showMessageBox({ type: 'error', title: 'RungeBot', message: texts.importKeyTitle, detail: texts.importKeyInvalid });
    return;
  }
  const previous = await replaceEncryptionKey(userData, key, safeStorage);
  encryptionKey = key;
  serverEnv = { ...serverEnv, ENCRYPTION_KEY: key };
  console.log('Imported a recovery key.');
  await dialog.showMessageBox({ type: 'info', title: 'RungeBot', message: texts.keyImported(previous) });
  await restartServer();
};

/** A Help action that reports its errors in a dialog. */
const guarded = (action: () => Promise<unknown>) => () => { void action().catch(showError); };

const helpActions: HelpActions = {
  openDataFolder: guarded(() => shell.openPath(userData)),
  openLogs: guarded(() => shell.openPath(logsDir)),
  backupNow: guarded(backupNow),
  saveRecoveryKey: guarded(saveRecoveryKey),
  importRecoveryKey: guarded(importRecoveryKey),
  openAbout: () => showPanel('/about'),
};

// ---- Window ----

/** Opens a Twitch login over the panel; when Twitch comes back to the app, the panel loads that URL (the callback). */
const startLogin = async (parent: BrowserWindow, url: string) => {
  // The bot is another account: Twitch has to ask for it, not offer the one signed in. The login waits until the
  // session is gone, so its first request to Twitch never carries it.
  if (isBotLoginUrl(url, APP_ORIGIN)) {
    await forgetTwitchSession(session.defaultSession).catch(logError('Could not forget the Twitch session'));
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
      parent.loadURL(finalUrl).catch(logError('Could not finish the login'));
    },
  });
};

const saveWindow = (window: BrowserWindow) => {
  try {
    saveWindowState(userData, { ...window.getNormalBounds(), maximized: window.isMaximized() });
  } catch (error) {
    logError('Could not save the window state')(error);
  }
};

const createWindow = (showWhenReady: boolean): BrowserWindow => {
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
    icon: appIcon(),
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
  if (showWhenReady) window.once('ready-to-show', () => window.show());
  window.on('close', (event) => {
    saveWindow(window);
    // Closing the window keeps the bot running in the tray; Quit (tray, Cmd+Q) really stops it.
    if (quitting || !tray) return;
    event.preventDefault();
    window.hide();
    if (!preferences.trayHintShown) {
      const { title, body } = messages().trayHint;
      notify(title, body);
      updatePreferences({ trayHintShown: true });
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

/** Shows the panel (creating the window again if needed), optionally at a path such as /about. Clears the tray's problems. */
function showPanel(pathname?: string) {
  if (quitting) return;
  if (!mainWindow) {
    mainWindow = createWindow(true);
    const page = server?.isReady() ? mainWindow.loadURL(`${APP_ORIGIN}${pathname ?? ''}`) : showLoading(mainWindow, false);
    void page.catch(logError('Could not load the panel'));
  } else {
    if (pathname && server?.isReady()) void mainWindow.loadURL(`${APP_ORIGIN}${pathname}`).catch(logError('Could not load the panel'));
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  if (trayState.notices.length) {
    trayState.notices = [];
    refreshTray();
  }
}

/** Panel-only IPC: a request from any other page (a Twitch login) is ignored. */
const fromPanel = (event: IpcMainInvokeEvent) => !!event.senderFrame && isAppUrl(event.senderFrame.url, APP_ORIGIN);

const start = async () => {
  fs.mkdirSync(userData, { recursive: true });
  app.setAppUserModelId(app.isPackaged ? APP_ID : process.execPath);
  const texts = messages();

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
    forgetBrowsingData(session.defaultSession).catch(logError('Could not forget the browsing data after the logout'));
  });
  ipcMain.handle(DESKTOP_IPC.openExternal, (event, url: unknown) => {
    if (fromPanel(event) && typeof url === 'string') openExternal(url);
  });
  ipcMain.handle(DESKTOP_IPC.getStartWithSystem, (event) => fromPanel(event) && readAutoStart());
  ipcMain.handle(DESKTOP_IPC.setStartWithSystem, (event, enabled: unknown) => (
    fromPanel(event) && typeof enabled === 'boolean' ? setAutoStart(enabled) : readAutoStart()
  ));

  serverEnv = buildServerEnv(process.env, {
    dataDir: userData,
    assetsDir: path.join(__dirname, 'assets'),
    logFile: path.join(logsDir, 'server.log'),
    publicClientId: __PUBLIC_CLIENT_ID__,
    encryptionKey,
    port: PORT,
    appVersion: app.getVersion(),
  });
  const host = createServerHost(forkServer);
  server = host;
  const restarts = createRestartPolicy();
  host.onCrash((code) => {
    if (quitting) return;
    console.error(`The server stopped unexpectedly (exit code ${code}).`);
    if (restarts.tryRestart()) {
      const { title, body } = messages().serverRestarted;
      notify(title, body);
      void launch(host, true);
      return;
    }
    setStatus('stopped');
    void showStartFailure(messages().crashedTitle, messages().crashed).then(() => app.quit());
  });
  host.onNotice(onNotice(createNoticeThrottle()));

  Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenu(process.platform, texts, helpActions)));
  trayState.autoStart = readAutoStart();
  try {
    createTray();
  } catch (error) {
    // Without a tray (a Linux desktop without one), closing the window quits as before.
    logError('Could not create the tray icon')(error);
    tray = undefined;
  }
  setInterval(() => { void refreshOverlayUrls(); }, OVERLAY_URLS_REFRESH_MS).unref();
  setInterval(() => { void runDailyBackup(); }, DAILY_BACKUP_CHECK_MS).unref();

  mainWindow = createWindow(!startedHidden || !tray);
  await launch(host, false);
};

if (!app.requestSingleInstanceLock()) {
  // Another RungeBot is open: it gets the focus (second-instance) and this one leaves.
  app.exit(0);
} else {
  app.on('second-instance', () => showPanel());
  // macOS: a click on the Dock icon brings the window back.
  app.on('activate', () => showPanel());

  app.on('before-quit', (event) => {
    if (readyToQuit) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    const stopping = server ? server.stop(SHUTDOWN_TIMEOUT_MS) : Promise.resolve();
    void stopping
      .catch(logError('Could not stop the server'))
      .finally(() => {
        readyToQuit = true;
        tray?.destroy();
        app.quit();
      });
  });

  // With a tray, closing the window only hides it; without one, the last window closing quits.
  app.on('window-all-closed', () => {
    if (!tray) app.quit();
  });

  app.whenReady().then(start).catch((error: unknown) => {
    console.error('RungeBot could not start:', error);
    app.exit(1);
  });
}
