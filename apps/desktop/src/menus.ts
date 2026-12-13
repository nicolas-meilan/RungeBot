import type { MenuItemConstructorOptions } from 'electron';
import type { StartWithSystemMode, UpdateState } from '@runge-bot/contracts/desktop';
import type { OverlayUrl, ServerNotice } from '@runge-bot/contracts/serverProcess';
import type { DesktopMessages } from './messages';

/** The server as the tray shows it. */
export type ServerStatus = 'starting' | 'running' | 'stopped';

export interface TrayState {
  status: ServerStatus;
  /** Notices since the user last opened the panel: the status shows them as problems. */
  notices: ServerNotice[];
  overlayUrls: OverlayUrl[];
  autoStart: boolean;
  /** `settings`: the item opens the system's startup settings instead of being a checkbox (the Store package). */
  autoStartMode: StartWithSystemMode;
  update: UpdateState;
}

/** What the items of the Help menu do (the app menu and the tray share it). */
export interface HelpActions {
  openDataFolder: () => void;
  openLogs: () => void;
  backupNow: () => void;
  saveRecoveryKey: () => void;
  importRecoveryKey: () => void;
  /** Opens the public site in the system's browser. */
  openWebsite: () => void;
  /** Open the site's terms of use and privacy policy in the system's browser. */
  openTerms: () => void;
  openPrivacy: () => void;
  openAbout: () => void;
}

export interface TrayActions {
  openPanel: () => void;
  copyOverlayUrl: (url: string) => void;
  restartBot: () => void;
  setAutoStart: (enabled: boolean) => void;
  openStartupSettings: () => void;
  quit: () => void;
  /** Installs the available release (or opens its page when the app cannot install it). */
  installUpdate: () => void;
  cancelUpdate: () => void;
  help: HelpActions;
}

/** The status line of the tray. */
export const trayStatusLabel = (state: Pick<TrayState, 'status' | 'notices'>, texts: DesktopMessages): string => {
  if (state.status === 'running' && state.notices.length) return texts.trayStatus.withProblems;
  return texts.trayStatus[state.status];
};

/** The tray's tooltip: the app and its status. */
export const trayTooltip = (state: Pick<TrayState, 'status' | 'notices'>, texts: DesktopMessages): string => (
  `RungeBot: ${trayStatusLabel(state, texts)}`
);

const helpItems = (texts: DesktopMessages, actions: HelpActions, withAbout: boolean): MenuItemConstructorOptions[] => [
  { label: texts.menu.openDataFolder, click: actions.openDataFolder },
  { label: texts.menu.openLogs, click: actions.openLogs },
  { type: 'separator' },
  { label: texts.menu.backupNow, click: actions.backupNow },
  { label: texts.menu.saveRecoveryKey, click: actions.saveRecoveryKey },
  { label: texts.menu.importRecoveryKey, click: actions.importRecoveryKey },
  { type: 'separator' },
  { label: texts.menu.website, click: actions.openWebsite },
  { label: texts.menu.terms, click: actions.openTerms },
  { label: texts.menu.privacy, click: actions.openPrivacy },
  ...(withAbout ? [{ label: texts.menu.about, click: actions.openAbout }] : []),
];

const overlayItem = (urls: OverlayUrl[], texts: DesktopMessages, copy: (url: string) => void): MenuItemConstructorOptions => {
  if (!urls.length) return { label: texts.menu.copyOverlayUrl, enabled: false };
  if (urls.length === 1) return { label: texts.menu.copyOverlayUrl, click: () => copy(urls[0].url) };
  return {
    label: texts.menu.copyOverlayUrl,
    submenu: urls.map(({ channel, url }) => ({ label: channel, click: () => copy(url) })),
  };
};

/** The update items: what to do with a newer release, or how its download goes. */
const updateItems = (update: UpdateState, texts: DesktopMessages, actions: TrayActions): MenuItemConstructorOptions[] => {
  switch (update.status) {
  case 'none':
    return [];
  case 'available':
    return [{
      label: update.canInstall ? texts.update.trayInstall(update.version) : texts.update.trayDownload(update.version),
      click: actions.installUpdate,
    }];
  case 'downloading':
    return [
      { label: texts.update.trayDownloading(update.version, update.percent), enabled: false },
      { label: texts.update.trayCancel, click: actions.cancelUpdate },
    ];
  case 'installing':
    return [{ label: texts.update.trayInstalling(update.version), enabled: false }];
  case 'failed':
    return [{ label: texts.update.trayRetry(update.version), click: actions.installUpdate }];
  }
};

export const buildTrayMenu = (state: TrayState, texts: DesktopMessages, actions: TrayActions): MenuItemConstructorOptions[] => [
  { label: trayStatusLabel(state, texts), enabled: false },
  ...state.notices.map((notice) => ({ label: texts.noticeLine(notice), enabled: false })),
  ...updateItems(state.update, texts, actions),
  { type: 'separator' },
  { label: texts.menu.openPanel, click: actions.openPanel },
  overlayItem(state.status === 'running' ? state.overlayUrls : [], texts, actions.copyOverlayUrl),
  { label: texts.menu.restartBot, enabled: state.status === 'running', click: actions.restartBot },
  { type: 'separator' },
  state.autoStartMode === 'settings'
    ? { label: texts.menu.startWithSystemSettings, click: actions.openStartupSettings }
    : { label: texts.menu.startWithSystem, type: 'checkbox', checked: state.autoStart, click: (item) => actions.setAutoStart(item.checked) },
  { label: texts.menu.help, submenu: helpItems(texts, actions.help, true) },
  { type: 'separator' },
  { label: texts.menu.quit, click: actions.quit },
];

/**
 * The application menu. Edit and View keep the usual shortcuts (copy and paste on macOS, reload, zoom). On macOS
 * the app menu holds About and Quit (Cmd+Q stops everything cleanly); elsewhere About goes in Help.
 */
export const buildAppMenu = (platform: string, texts: DesktopMessages, help: HelpActions): MenuItemConstructorOptions[] => {
  const mac = platform === 'darwin';
  return [
    ...(mac ? [{
      label: 'RungeBot',
      submenu: [
        { label: texts.menu.about, click: help.openAbout },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: texts.menu.quit },
      ] satisfies MenuItemConstructorOptions[],
    }] : []),
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    { role: 'help', label: texts.menu.help, submenu: helpItems(texts, help, !mac) },
  ];
};
