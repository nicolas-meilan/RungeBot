import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isDailyBackupDue } from '../../../apps/desktop/src/dailyBackup';
import { createNoticeThrottle } from '../../../apps/desktop/src/noticeThrottle';
import { loadPreferences, PREFERENCES_FILE, savePreferences } from '../../../apps/desktop/src/preferences';

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runge-prefs-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('preferences', () => {
  it('starts with the defaults and keeps what was saved', () => {
    expect(loadPreferences(dir)).toEqual({ trayHintShown: false, telemetryEnabled: true, keepRunningOnClose: true });
    savePreferences(dir, { trayHintShown: true, lastDailyBackupAt: 123, telemetryEnabled: false, keepRunningOnClose: false });
    expect(loadPreferences(dir)).toEqual({ trayHintShown: true, lastDailyBackupAt: 123, telemetryEnabled: false, keepRunningOnClose: false });
  });

  it('ignores a broken file or invalid values', () => {
    fs.writeFileSync(path.join(dir, PREFERENCES_FILE), '{oops');
    expect(loadPreferences(dir)).toEqual({ trayHintShown: false, telemetryEnabled: true, keepRunningOnClose: true });
    // Statistics stay on unless they were turned off: only false turns them off.
    fs.writeFileSync(path.join(dir, PREFERENCES_FILE), JSON.stringify({ trayHintShown: 'yes', lastDailyBackupAt: 'today', telemetryEnabled: 'no' }));
    expect(loadPreferences(dir)).toEqual({ trayHintShown: false, telemetryEnabled: true, keepRunningOnClose: true });
  });
});

describe('isDailyBackupDue', () => {
  const day = 24 * 60 * 60 * 1000;
  it('is due without a previous one, a day later, and when the clock went back', () => {
    expect(isDailyBackupDue(undefined, 1_000)).toBe(true);
    expect(isDailyBackupDue(0, day - 1)).toBe(false);
    expect(isDailyBackupDue(0, day)).toBe(true);
    expect(isDailyBackupDue(day * 2, day)).toBe(true);
  });
});

describe('createNoticeThrottle', () => {
  it('shows the same notice once an hour, and different ones apart', () => {
    let time = 0;
    const throttle = createNoticeThrottle({ now: () => time });
    const expired = { kind: 'login-expired', account: 'botty' } as const;
    expect(throttle.shouldShow(expired)).toBe(true);
    expect(throttle.shouldShow(expired)).toBe(false);
    expect(throttle.shouldShow({ kind: 'login-expired', account: 'other' })).toBe(true);
    expect(throttle.shouldShow({ kind: 'channel-failed', channel: 'botty' })).toBe(true);
    time = 60 * 60 * 1000;
    expect(throttle.shouldShow(expired)).toBe(true);
  });
});
