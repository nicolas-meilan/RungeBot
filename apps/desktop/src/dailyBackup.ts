/** A daily backup is due once this long passed since the last one. */
export const DAILY_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** How often the app checks whether one is due (the computer may sleep, so a 24 h timer alone would drift). */
export const DAILY_BACKUP_CHECK_MS = 60 * 60 * 1000;

/** Whether a daily backup is due: never written, a day old, or written "in the future" (the clock moved back). */
export const isDailyBackupDue = (lastAt: number | undefined, now: number): boolean => (
  lastAt === undefined || now - lastAt >= DAILY_BACKUP_INTERVAL_MS || now < lastAt
);
