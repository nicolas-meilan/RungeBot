import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTOSTART_DESKTOP_FILE,
  createLinuxAutoStart,
  createLoginItemAutoStart,
  linuxAutostartDir,
  linuxDesktopEntry,
} from '../../../apps/desktop/src/autoStart';

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runge-autostart-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('Linux autostart', () => {
  it('uses XDG_CONFIG_HOME, or ~/.config', () => {
    expect(linuxAutostartDir({ XDG_CONFIG_HOME: '/cfg' }, '/home/me')).toBe(path.join('/cfg', 'autostart'));
    expect(linuxAutostartDir({}, '/home/me')).toBe(path.join('/home/me', '.config', 'autostart'));
  });

  it('starts the program hidden, quoting every argument', () => {
    const entry = linuxDesktopEntry({ executable: '/opt/Runge Bot/rungebot', args: ['/app "x" $HOME'] });
    expect(entry).toContain('Exec="/opt/Runge Bot/rungebot" "/app \\"x\\" \\$HOME" "--hidden"\n');
    expect(entry).toContain('Type=Application\n');
  });

  it('writes the .desktop file to turn it on and removes it to turn it off', () => {
    const autostartDir = path.join(dir, 'autostart');
    const autoStart = createLinuxAutoStart(autostartDir, { executable: '/tmp/RungeBot.AppImage', args: [] });
    expect(autoStart.isEnabled()).toBe(false);
    autoStart.setEnabled(true);
    expect(autoStart.isEnabled()).toBe(true);
    expect(fs.readFileSync(path.join(autostartDir, AUTOSTART_DESKTOP_FILE), 'utf8')).toContain('Exec="/tmp/RungeBot.AppImage" "--hidden"');
    autoStart.setEnabled(false);
    autoStart.setEnabled(false);
    expect(autoStart.isEnabled()).toBe(false);
  });
});

describe('login item autostart (Windows, macOS)', () => {
  it('registers the program with the hidden argument and reads it back the same way', () => {
    const items = {
      getLoginItemSettings: vi.fn(() => ({ openAtLogin: true })),
      setLoginItemSettings: vi.fn(),
    };
    const autoStart = createLoginItemAutoStart(items, { executable: 'C:\\electron.exe', args: ['C:\\app'] });
    autoStart.setEnabled(true);
    expect(items.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true, path: 'C:\\electron.exe', args: ['C:\\app', '--hidden'] });
    expect(autoStart.isEnabled()).toBe(true);
    expect(items.getLoginItemSettings).toHaveBeenCalledWith({ path: 'C:\\electron.exe', args: ['C:\\app', '--hidden'] });
  });
});
