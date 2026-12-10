import fs from 'node:fs';
import path from 'node:path';

/**
 * Starting RungeBot with the system, hidden in the tray. Windows and macOS use Electron's login items; Linux has no
 * such API, so a .desktop file goes to ~/.config/autostart (the XDG autostart folder).
 */

/** The argument the app gets when the system starts it: it starts without showing the window. */
export const HIDDEN_ARGUMENT = '--hidden';

export const AUTOSTART_DESKTOP_FILE = 'rungebot.desktop';

/** The program the system runs, and its arguments before HIDDEN_ARGUMENT (the app folder in a development run). */
export interface LaunchCommand {
  executable: string;
  args: string[];
}

/** Electron's login item API, as far as this module uses it. */
export interface LoginItems {
  getLoginItemSettings: (options?: { path?: string; args?: string[] }) => { openAtLogin: boolean };
  setLoginItemSettings: (settings: { openAtLogin: boolean; path?: string; args?: string[] }) => void;
}

export interface AutoStart {
  isEnabled: () => boolean;
  setEnabled: (enabled: boolean) => void;
}

/** Quotes an argument of a .desktop Exec line (the Desktop Entry spec: double quotes, \ before " ` $ \). */
const quoteExecArgument = (value: string): string => `"${value.replace(/(["`$\\])/g, '\\$1')}"`;

/** The .desktop file that starts the app hidden at login. */
export const linuxDesktopEntry = (command: LaunchCommand): string => [
  '[Desktop Entry]',
  'Type=Application',
  'Name=RungeBot',
  'Comment=Start RungeBot in the tray',
  `Exec=${[command.executable, ...command.args, HIDDEN_ARGUMENT].map(quoteExecArgument).join(' ')}`,
  'Terminal=false',
  'X-GNOME-Autostart-enabled=true',
  '',
].join('\n');

/** The XDG autostart folder: $XDG_CONFIG_HOME/autostart, or ~/.config/autostart. */
export const linuxAutostartDir = (env: Record<string, string | undefined>, home: string): string => (
  path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'autostart')
);

export const createLinuxAutoStart = (dir: string, command: LaunchCommand): AutoStart => {
  const file = path.join(dir, AUTOSTART_DESKTOP_FILE);
  return {
    isEnabled: () => fs.existsSync(file),
    setEnabled: (enabled) => {
      if (!enabled) {
        fs.rmSync(file, { force: true });
        return;
      }
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, linuxDesktopEntry(command));
    },
  };
};

/** Windows and macOS. On Windows the item is matched by path and arguments, so both are always passed. */
export const createLoginItemAutoStart = (items: LoginItems, command: LaunchCommand): AutoStart => {
  const target = { path: command.executable, args: [...command.args, HIDDEN_ARGUMENT] };
  return {
    isEnabled: () => items.getLoginItemSettings(target).openAtLogin,
    setEnabled: (enabled) => items.setLoginItemSettings({ openAtLogin: enabled, ...target }),
  };
};
