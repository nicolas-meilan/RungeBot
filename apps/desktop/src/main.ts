import fs from 'node:fs';
import os from 'node:os';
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
  type MessageBoxOptions,
} from 'electron';
import { DESKTOP_IPC, type MusicListening, type UpdateState } from '@runge-bot/contracts/desktop';
import type { OverlayUrl, ServerNotice } from '@runge-bot/contracts/serverProcess';
import { DEFAULT_TELEMETRY_HOST } from '@runge-bot/contracts/telemetry';
import {
  createLinuxAutoStart,
  createLoginItemAutoStart,
  HIDDEN_ARGUMENT,
  linuxAutostartDir,
  type AutoStart,
  type LaunchCommand,
} from './autoStart';
import { DAILY_BACKUP_CHECK_MS, isDailyBackupDue } from './dailyBackup';
import { createDesktopTelemetry } from './desktopTelemetry';
import { createElectronUpdater } from './electronUpdater';
import {
  EncryptionKeyError,
  formatRecoveryKey,
  loadEncryptionKey,
  parseRecoveryKey,
  replaceEncryptionKey,
} from './encryptionKey';
import { buildAppMenu, buildTrayMenu, trayTooltip, type HelpActions, type TrayState } from './menus';
import { getMessages } from './messages';
import { loadMusicWindow, MUSIC_WINDOW_MIN, parseListening, pauseListening, saveMusicWindow } from './musicWindow';
import { decideNavigation, decideNewWindow, isAppUrl, isExternalUrl } from './navigation';
import { createNoticeThrottle } from './noticeThrottle';
import { identifyPortHolder, portInUseDialog } from './portInUse';
import { loadPreferences, savePreferences, type Preferences } from './preferences';
import { createRestartPolicy } from './restartPolicy';
import { STARTUP_SETTINGS_URL, storeDataDir } from './storePackage';
import { buildServerEnv } from './serverEnv';
import {
  createServerHost,
  ServerStartCancelled,
  ServerStartFailed,
  type ServerChild,
  type ServerHost,
} from './serverHost';
import { createUpdateController, HOME_URL, legalPageUrl, type UpdateController } from './updates';
import { forgetBrowsingData, isLogoutRequest } from './twitchSession';
import { loadWindowState, MIN_WINDOW_SIZE, saveWindowState } from './windowState';
import { decideWindowClose } from './windowClose';

/** The public Twitch app's client ID, written into the bundle by scripts/bundle-desktop.mjs. */
declare const __PUBLIC_CLIENT_ID__: string;
/** The telemetry project's write-only key, written into the bundle the same way (empty: nothing is sent). */
declare const __TELEMETRY_KEY__: string;

/**
 * Fixed: the Twitch login redirect (http://localhost:6789/auth/twitch/callback) and the overlay URLs in OBS depend
 * on it. If it is taken, the app says who has it and offers to try again (portInUse.ts).
 */
const PORT = 6789;
const APP_ORIGIN = `http://localhost:${PORT}`;
/** How long the server gets to close the chat, the overlays, and the database before it is killed. */
const SHUTDOWN_TIMEOUT_MS = 10_000;
/** How often the tray's overlay URLs are read again (a channel may be added from the panel). */
const OVERLAY_URLS_REFRESH_MS = 30_000;
const BACKGROUND_COLOR = '#0b0b12';
/** How long quitting waits for the last errors and events to be sent. */
const TELEMETRY_FLUSH_TIMEOUT_MS = 2_000;
/** The installer's app ID (E5): Windows groups the notifications under it. */
const APP_ID = 'com.rungebot.app';

/** Installed from the Microsoft Store (an AppX/MSIX package): see storePackage.ts. */
const fromStore = process.windowsStore === true;

// A development run never touches the data of the installed app.
if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'RungeBot-dev'));
// The Store app keeps its data in the package's real folder, which Explorer sees too (Open data folder, the logs,
// the backups); uninstalling the package removes it. It never reads the data of the installer's copy.
if (fromStore) {
  const dir = storeDataDir(process.execPath, process.env.LOCALAPPDATA, path.basename(app.getPath('userData')));
  if (dir) app.setPath('userData', dir);
}

// No page of the app uses a camera or a microphone. Twitch's login pages list them (to fingerprint the browser), and
// listing the real ones makes Windows ask for camera access in the Microsoft Store package: Chromium gets fake devices.
app.commandLine.appendSwitch('use-fake-device-for-media-stream');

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

/**
 * The app installs a newer release by itself from the Windows installer and from the Linux AppImage (electron-updater
 * replaces the file it runs from). The portable .exe, the .deb (installing it asks for the system password), and the
 * other systems only say there is one and open its page. The Store app does not look for releases: the Store
 * updates it (and does not accept apps that update themselves).
 */
const canInstallUpdates = app.isPackaged && (
  (process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_FILE)
  || (process.platform === 'linux' && !!process.env.APPIMAGE)
);
const checksForUpdates = app.isPackaged && !fromStore;

/** Started by the system at login: the app stays in the tray. */
const startedHidden = process.argv.includes(HIDDEN_ARGUMENT)
  || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);

let mainWindow: BrowserWindow | undefined;
/** The floating window that plays the music while the panel is closed (musicWindow.ts). */
let musicWindow: BrowserWindow | undefined;
/** What the panel, or that window, plays. */
let listening: (MusicListening & { title: string }) | undefined;
let tray: Tray | undefined;
let server: ServerHost | undefined;
let preferences: Preferences = loadPreferences(userData);
/** The user asked to quit: the server is being stopped. */
let quitting = false;
/** The server is stopped: the next quit goes through. */
let readyToQuit = false;
/** The panel in the main window has unsaved changes: its X asks the panel first. */
let unsavedChanges = false;
/** A restart asked from the menu (or a key import) is running. */
let restarting = false;
/** The dialog of a taken port is open: only its answer starts the server again. */
let choosingForPort = false;
/** Looks for newer releases; only in the packaged app (a development run has nothing to update). */
let updates: UpdateController | undefined;

/**
 * The Store package starts with Windows through its manifest's startup task, which only Windows' startup settings
 * turn on and off (and it passes no --hidden: the app starts with its window).
 */
const autoStartMode = fromStore ? 'settings' : 'switch';

const trayState: TrayState = {
  status: 'starting', notices: [], overlayUrls: [], autoStart: false, autoStartMode, update: { status: 'none' },
};

/** Logins of the channels the server runs: redacted wherever they appear in an error. */
let runningChannels: string[] = [];

/** How the app was installed. */
const distribution = fromStore ? 'store' : process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : app.isPackaged ? 'setup' : 'development';

/** The main process' own errors, under the installation the server reported (see desktopTelemetry.ts). */
const telemetry = createDesktopTelemetry({
  key: __TELEMETRY_KEY__,
  host: DEFAULT_TELEMETRY_HOST,
  dir: userData,
  baseProperties: {
    version: app.getVersion(),
    mode: 'desktop',
    process: 'main',
    distribution,
    os: process.platform,
    os_version: os.release(),
    arch: process.arch,
    electron: process.versions.electron,
  },
  knownValues: () => [...runningChannels, ...trayState.overlayUrls.map(({ channel }) => channel)],
});
// Only watches: Electron still shows its dialog for an uncaught exception of the main process.
process.on('uncaughtExceptionMonitor', (error, origin) => telemetry.captureError(error, { source: origin }));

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
    openStartupSettings,
    quit: () => app.quit(),
    installUpdate,
    cancelUpdate: () => updates?.cancel(),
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

const openStartupSettings = () => {
  telemetry.track('start_with_system', { settings: true });
  shell.openExternal(STARTUP_SETTINGS_URL).catch(logError('Could not open the startup settings'));
};

const readAutoStart = (): boolean => {
  if (autoStartMode === 'settings') return false;
  try {
    return autoStart.isEnabled();
  } catch (error) {
    logError('Could not read the start with the system setting')(error);
    return false;
  }
};

const setAutoStart = (enabled: boolean): boolean => {
  if (autoStartMode === 'settings') return false;
  telemetry.track('start_with_system', { enabled });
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

/**
 * The server's port is taken: says by whom and asks what to do. True to start the server again; false when the app is
 * quitting. Not an error of the app: it is counted as an event.
 */
const resolvePortInUse = async (host: ServerHost): Promise<boolean> => {
  choosingForPort = true;
  try {
    const holder = await identifyPortHolder(PORT);
    telemetry.track('port_in_use', { holder: holder.kind });
    if (quitting) return false;
    const { options, choices } = portInUseDialog(holder, PORT, messages().portInUse);
    const choice = choices[(await dialog.showMessageBox(options)).response] ?? 'quit';
    if (quitting) return false;
    if (choice === 'retry') {
      // The failed server process may still be exiting, and only one runs at a time.
      await host.stop(SHUTDOWN_TIMEOUT_MS);
      return !quitting;
    }
    if (choice === 'open-panel') await shell.openExternal(APP_ORIGIN).catch(logError('Could not open the panel of the other RungeBot'));
    app.quit();
    return false;
  } finally {
    choosingForPort = false;
  }
};

/** Starts the server with the loading screen in the window, then shows the panel. Quits if it cannot start. */
const launch = async (host: ServerHost, isRestart: boolean) => {
  setStatus('starting');
  if (mainWindow) await showLoading(mainWindow, isRestart);
  try {
    const ready = await host.start();
    runningChannels = ready.channels;
    telemetry.update(ready.telemetry);
  } catch (error) {
    if (error instanceof ServerStartCancelled || quitting) return;
    setStatus('stopped');
    const texts = messages();
    const failure = error instanceof ServerStartFailed ? error : new ServerStartFailed('unknown', String(error));
    if (failure.reason === 'port-in-use') {
      if (await resolvePortInUse(host)) await launch(host, isRestart);
      return;
    }
    telemetry.captureError(failure, { source: 'server_start', reason: failure.reason });
    await showStartFailure(texts.startFailedTitle, texts.startFailed[failure.reason], failure.message);
    app.quit();
    return;
  }
  if (quitting) return;
  setStatus('running');
  void refreshOverlayUrls();
  void runDailyBackup();
  if (mainWindow) await mainWindow.loadURL(APP_ORIGIN).catch(logError('Could not load the panel'));
};

/**
 * The installation's statistics switch, from the panel's Settings. Turning it off is the last event sent; the server
 * restarts with TELEMETRY off (or on), and its next status tells this process whether to send.
 */
const setTelemetryEnabled = (enabled: boolean): boolean => {
  if (enabled === preferences.telemetryEnabled) return enabled;
  if (!enabled) {
    telemetry.track('stats_disabled', { scope: 'installation' });
    telemetry.update(undefined);
  }
  updatePreferences({ telemetryEnabled: enabled });
  serverEnv = { ...serverEnv, TELEMETRY: enabled ? 'on' : 'off' };
  void restartServer();
  return enabled;
};

/** Stops the server and starts it again (the tray's "Restart bot", a key import). Not counted as a crash. */
const restartServer = async () => {
  const host = server;
  if (!host || restarting || choosingForPort || quitting) return;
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
    telemetry.track('backup_manual');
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
  openWebsite: () => openExternal(HOME_URL),
  openTerms: () => openExternal(legalPageUrl('terms', app.getLocale())),
  openPrivacy: () => openExternal(legalPageUrl('privacy', app.getLocale())),
  openAbout: () => showPanel('/about'),
};

// ---- Updates ----

/** Installs the available release, or opens its page when this copy of the app cannot install it. */
function installUpdate() {
  const state = updates?.state();
  if (!updates || !state || (state.status !== 'available' && state.status !== 'failed')) return;
  telemetry.track('update_accepted', { can_install: canInstallUpdates });
  if (canInstallUpdates) void updates.install();
  else openExternal(state.releaseUrl);
}

/**
 * Before the installer runs: the server stops (nothing uses the database while the app is replaced), and the app is
 * marked as quitting so the window closes and before-quit lets electron-updater's quit through.
 */
const stopForUpdate = async () => {
  quitting = true;
  setStatus('stopped');
  await server?.stop(SHUTDOWN_TIMEOUT_MS);
  await telemetry.shutdown(TELEMETRY_FLUSH_TIMEOUT_MS);
  readyToQuit = true;
  tray?.destroy();
  tray = undefined;
};

const onUpdateChange = (state: UpdateState) => {
  trayState.update = state;
  refreshTray();
  if (mainWindow && !mainWindow.isDestroyed()) {
    // The taskbar shows the download; 2 is the indeterminate bar while the installer starts.
    mainWindow.setProgressBar(state.status === 'downloading' ? state.percent / 100 : state.status === 'installing' ? 2 : -1);
    mainWindow.webContents.send(DESKTOP_IPC.updateChanged, state);
  }
  if (state.status === 'failed') {
    void dialog.showMessageBox({ type: 'error', title: 'RungeBot', message: messages().update.failedTitle, detail: state.message });
  }
};

/**
 * At every start: if a newer release is out, asks whether to install it now. "Not now" is not remembered: the tray
 * and the panel keep offering it during this session, and the next start asks again. Started hidden at login, the
 * app only notifies.
 */
const offerUpdate = async (showDialog: boolean) => {
  if (!updates) return;
  const state = await updates.check();
  if (state.status !== 'available' || quitting) return;
  telemetry.track('update_offered', { dialog: showDialog });
  const texts = messages();
  if (!showDialog) {
    const { title, body } = texts.update.notification(state.version);
    notify(title, body);
    return;
  }
  const options: MessageBoxOptions = {
    type: 'info',
    title: 'RungeBot',
    message: texts.update.availableTitle(state.version),
    detail: state.canInstall ? texts.update.available(app.getVersion()) : texts.update.availableManual(app.getVersion()),
    buttons: [state.canInstall ? texts.update.installAndRestart : texts.update.openDownload, texts.update.notNow],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
  const { response } = mainWindow && !mainWindow.isDestroyed()
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options);
  if (response === 0) installUpdate();
  else telemetry.track('update_postponed');
};

// ---- Window ----

const saveWindow = (window: BrowserWindow) => {
  try {
    saveWindowState(userData, { ...window.getNormalBounds(), maximized: window.isMaximized() });
  } catch (error) {
    logError('Could not save the window state')(error);
  }
};

/** Goes on with the music of the panel, which is closing. After its X the music waits, paused, for the panel to take it. */
const openMusicWindow = ({ url, title }: { url: string; title: string }) => {
  musicWindow?.close();
  const window = new BrowserWindow({
    ...loadMusicWindow(userData, [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map((display) => display.workArea)),
    minWidth: MUSIC_WINDOW_MIN.width,
    minHeight: MUSIC_WINDOW_MIN.height,
    title,
    icon: appIcon(),
    backgroundColor: '#000000',
    alwaysOnTop: true,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.removeMenu();
  musicWindow = window;
  window.on('page-title-updated', (event) => event.preventDefault());
  window.on('close', () => {
    try {
      saveMusicWindow(userData, window.getNormalBounds());
    } catch (error) {
      logError('Could not save the place of the music window')(error);
    }
  });
  window.on('closed', () => {
    if (musicWindow !== window) return;
    musicWindow = undefined;
    const closed = listening;
    listening = undefined;
    if (closed && !quitting) pauseListening(APP_ORIGIN, closed.channelId, (url, init) => session.defaultSession.fetch(url, init)).catch(logError('Could not pause the music'));
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  // YouTube's player may link to its site.
  window.webContents.setWindowOpenHandler(({ url: link }) => {
    if (decideNewWindow(link, APP_ORIGIN) === 'external') openExternal(link);
    return { action: 'deny' };
  });
  void window.loadURL(url).catch(logError('Could not open the music window'));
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
    icon: appIcon(),
    backgroundColor: BACKGROUND_COLOR,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: [
        `--runge-version=${app.getVersion()}`,
        `--runge-app-origin=${APP_ORIGIN}`,
        `--runge-start-with-system=${autoStartMode}`,
      ],
    },
  });
  if (state.maximized) window.maximize();
  window.once('ready-to-show', () => window.show());
  unsavedChanges = false;
  window.on('close', (event) => {
    saveWindow(window);
    const action = decideWindowClose({ quitting, hasTray: tray !== undefined, keepRunning: preferences.keepRunningOnClose, unsavedChanges });
    // Unsaved changes: the panel shows its "Leave without saving?" dialog, and confirmClose closes again.
    if (action === 'confirm') {
      event.preventDefault();
      if (window.isMinimized()) window.restore();
      window.show();
      window.webContents.send(DESKTOP_IPC.closeRequested);
      return;
    }
    // "Keep running when closed" off (Settings): the X quits RungeBot as Quit does. The window stays (hidden) until
    // the server stopped, and before-quit closes it then.
    if (action === 'quit') {
      event.preventDefault();
      window.hide();
      app.quit();
      return;
    }
    // On (the default), closing the window keeps the bot running in the tray; Quit (tray, Cmd+Q) really stops it. The
    // window is destroyed, not hidden, so the panel's renderer does not hold memory while the bot runs (during a
    // stream, a game).
    if (action !== 'background') return;
    if (listening) openMusicWindow(listening);
    if (!preferences.trayHintShown) {
      const { title, body } = messages().trayHint;
      notify(title, body);
      updatePreferences({ trayHintShown: true });
    }
  });
  window.on('closed', () => { mainWindow = undefined; });

  const contents = window.webContents;
  // The panel asks through the bridge, never through beforeunload: Electron would cancel the close without a word.
  contents.on('will-prevent-unload', (event) => event.preventDefault());
  // A page that is gone, reloaded, or hung cannot answer: the X closes again.
  const forgetUnsavedChanges = () => { unsavedChanges = false; };
  contents.on('did-navigate', forgetUnsavedChanges);
  contents.on('render-process-gone', forgetUnsavedChanges);
  window.on('unresponsive', forgetUnsavedChanges);
  const guard = (event: { url: string; preventDefault: () => void }) => {
    const decision = decideNavigation(event.url, APP_ORIGIN);
    if (decision === 'allow') return;
    event.preventDefault();
    if (decision === 'external') openExternal(event.url);
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', (event) => {
    if (event.isMainFrame) guard(event);
  });
  contents.setWindowOpenHandler(({ url }) => {
    const decision = decideNewWindow(url, APP_ORIGIN);
    if (decision === 'docs') void window.loadURL(url).catch(logError('Could not open the guide'));
    else if (decision === 'external') openExternal(url);
    return { action: 'deny' };
  });
  return window;
};

/** Shows the panel (creating the window again if needed), optionally at a path such as /about. Clears the tray's problems. */
function showPanel(pathname?: string) {
  if (quitting) return;
  if (!mainWindow) {
    mainWindow = createWindow();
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
  // The Store package has its own app ID, from its manifest: notifications use it.
  if (!fromStore) app.setAppUserModelId(app.isPackaged ? APP_ID : process.execPath);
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
  // Nor may they find out whether they could use a camera or a microphone.
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => (
    permission !== 'media' || isAppUrl(requestingOrigin, APP_ORIGIN)
  ));
  // A logout of the panel also forgets what older versions' Twitch logins left in the window.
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
  ipcMain.handle(DESKTOP_IPC.openStartupSettings, (event) => { if (fromPanel(event) && autoStartMode === 'settings') openStartupSettings(); });
  ipcMain.handle(DESKTOP_IPC.getUpdate, (event): UpdateState => (
    fromPanel(event) && updates ? updates.state() : { status: 'none' }
  ));
  ipcMain.handle(DESKTOP_IPC.installUpdate, (event) => { if (fromPanel(event)) installUpdate(); });
  ipcMain.handle(DESKTOP_IPC.cancelUpdate, (event) => { if (fromPanel(event)) updates?.cancel(); });
  ipcMain.handle(DESKTOP_IPC.getKeepRunningOnClose, (event) => fromPanel(event) && preferences.keepRunningOnClose);
  ipcMain.handle(DESKTOP_IPC.setKeepRunningOnClose, (event, enabled: unknown) => {
    if (fromPanel(event) && typeof enabled === 'boolean') updatePreferences({ keepRunningOnClose: enabled });
    return preferences.keepRunningOnClose;
  });
  ipcMain.handle(DESKTOP_IPC.setUnsavedChanges, (event, dirty: unknown) => {
    if (fromPanel(event) && event.sender === mainWindow?.webContents) unsavedChanges = dirty === true;
  });
  ipcMain.handle(DESKTOP_IPC.confirmClose, (event) => {
    if (!fromPanel(event) || !mainWindow || event.sender !== mainWindow.webContents) return;
    unsavedChanges = false;
    mainWindow.close();
  });
  ipcMain.handle(DESKTOP_IPC.setListening, (event, value: unknown, title: unknown) => {
    // While the floating window plays, the panel that opens has nothing to say until it takes the music.
    if (!fromPanel(event) || event.sender !== mainWindow?.webContents || musicWindow) return;
    const parsed = parseListening(value, APP_ORIGIN);
    listening = parsed && { ...parsed, title: typeof title === 'string' && title ? title.slice(0, 100) : 'RungeBot' };
  });
  ipcMain.handle(DESKTOP_IPC.takeListening, (event): MusicListening | null => {
    if (!fromPanel(event) || event.sender !== mainWindow?.webContents || !musicWindow || !listening) return null;
    const { channelId, url } = listening;
    const window = musicWindow;
    musicWindow = undefined;
    window.close();
    return { channelId, url };
  });
  ipcMain.handle(DESKTOP_IPC.getTelemetry, (event) => fromPanel(event) && preferences.telemetryEnabled);
  ipcMain.handle(DESKTOP_IPC.setTelemetry, (event, enabled: unknown) => (
    fromPanel(event) && typeof enabled === 'boolean' ? setTelemetryEnabled(enabled) : preferences.telemetryEnabled
  ));

  serverEnv = buildServerEnv(process.env, {
    dataDir: userData,
    assetsDir: path.join(__dirname, 'assets'),
    logFile: path.join(logsDir, 'server.log'),
    publicClientId: __PUBLIC_CLIENT_ID__,
    telemetryKey: __TELEMETRY_KEY__,
    telemetryDistribution: distribution,
    telemetryEnabled: preferences.telemetryEnabled,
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
    telemetry.captureError(
      Object.assign(new Error(`The server stopped unexpectedly (exit code ${code}).`), { name: 'ServerCrashed' }),
      { source: 'server_crash', exit_code: code },
    );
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

  // Started hidden, no window exists until the tray opens one (showPanel).
  const showWindow = !startedHidden || !tray;
  if (showWindow) mainWindow = createWindow();
  if (checksForUpdates) {
    updates = createUpdateController({
      updater: createElectronUpdater((line) => console.log(line)),
      canInstall: canInstallUpdates,
      beforeInstall: stopForUpdate,
      onChange: onUpdateChange,
      log: (message, error) => {
        logError(message)(error);
        telemetry.captureError(error, { source: 'update', step: message });
      },
    });
    // In parallel with the server's start: the bot runs while the user decides.
    void offerUpdate(showWindow).catch(logError('Could not offer the update'));
  }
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
    musicWindow?.close();
    const stopping = server ? server.stop(SHUTDOWN_TIMEOUT_MS) : Promise.resolve();
    void stopping
      .catch(logError('Could not stop the server'))
      .then(() => telemetry.shutdown(TELEMETRY_FLUSH_TIMEOUT_MS))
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
    telemetry.captureError(error, { source: 'desktop_start' });
    void telemetry.shutdown(TELEMETRY_FLUSH_TIMEOUT_MS).finally(() => app.exit(1));
  });
}
