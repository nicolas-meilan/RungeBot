import fs from 'node:fs';
import path from 'node:path';

/** What the app remembers between runs, besides the window (windowState.ts) and the key (encryptionKey.ts). */
export interface Preferences {
  /** The notification that explains closing the window keeps RungeBot in the tray was shown. */
  trayHintShown: boolean;
  /** When the last daily backup was written (ms since the epoch). */
  lastDailyBackupAt?: number;
  /** The installation's switch for anonymous statistics and errors (on by default; still only once an account accepts). */
  telemetryEnabled: boolean;
  /** Closing the window keeps RungeBot running in the tray (on by default); off, it quits RungeBot. */
  keepRunningOnClose: boolean;
}

export const PREFERENCES_FILE = 'preferences.json';
const DEFAULT_PREFERENCES: Preferences = { trayHintShown: false, telemetryEnabled: true, keepRunningOnClose: true };

/** The saved preferences; the defaults for a missing, broken, or partly invalid file. */
export const loadPreferences = (dir: string): Preferences => {
  let stored: unknown;
  try {
    stored = JSON.parse(fs.readFileSync(path.join(dir, PREFERENCES_FILE), 'utf8'));
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
  if (typeof stored !== 'object' || stored === null) return { ...DEFAULT_PREFERENCES };
  const values = stored as Record<string, unknown>;
  return {
    trayHintShown: values.trayHintShown === true,
    telemetryEnabled: values.telemetryEnabled !== false,
    keepRunningOnClose: values.keepRunningOnClose !== false,
    ...(typeof values.lastDailyBackupAt === 'number' && Number.isFinite(values.lastDailyBackupAt)
      ? { lastDailyBackupAt: values.lastDailyBackupAt }
      : {}),
  };
};

/** Saves the preferences, written aside and renamed so a crash never leaves half a file. */
export const savePreferences = (dir: string, preferences: Preferences): void => {
  const file = path.join(dir, PREFERENCES_FILE);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(preferences, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
};
