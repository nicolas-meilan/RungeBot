import fs from 'fs';
import path from 'path';
import TransportStream from 'winston-transport';
import logger from '@runge-bot/core/utils/logger';

/** Rotation of the log file: the current file plus the older ones (`.1` is the newest), each up to this size. */
export const LOG_FILE_MAX_SIZE = 5 * 1024 * 1024;
export const LOG_FILE_MAX_FILES = 5;

/** The line the logger's own format built (timestamp, level, message). */
const MESSAGE = Symbol.for('message');

/**
 * Appends each line synchronously, so nothing is lost when the process exits right after logging, and
 * rotates by size: before a line would pass the limit, `file` becomes `file.1`, `file.1` becomes `file.2`,
 * and so on, dropping the oldest. A bot logs little, so the synchronous writes cost nothing noticeable.
 */
export class RotatingFileTransport extends TransportStream {
  private failed = false;

  constructor(readonly filename: string, readonly maxSize = LOG_FILE_MAX_SIZE, readonly maxFiles = LOG_FILE_MAX_FILES) {
    super();
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }

  override log(info: Record<string | symbol, unknown>, next: () => void): void {
    const line = `${String(info[MESSAGE] ?? info.message)}\n`;
    try {
      this.rotateIfFull(Buffer.byteLength(line));
      fs.appendFileSync(this.filename, line);
      this.failed = false;
    } catch (error) {
      // The console still gets every line; say once that the file does not, instead of failing the caller.
      if (!this.failed) console.error(`Could not write the log file ${this.filename}:`, error instanceof Error ? error.message : error);
      this.failed = true;
    }
    next();
  }

  private rotateIfFull(incoming: number): void {
    const size = fs.existsSync(this.filename) ? fs.statSync(this.filename).size : 0;
    if (size === 0 || size + incoming <= this.maxSize) return;
    fs.rmSync(`${this.filename}.${this.maxFiles - 1}`, { force: true });
    for (let index = this.maxFiles - 2; index >= 1; index -= 1) {
      const older = `${this.filename}.${index}`;
      if (fs.existsSync(older)) fs.renameSync(older, `${this.filename}.${index + 1}`);
    }
    fs.renameSync(this.filename, `${this.filename}.1`);
  }
}

/**
 * Adds a size-rotated file to the logger, next to the console. Returns the function that takes it out once
 * the lines logged before it are written; calling it again does nothing.
 */
export const attachLogFile = (filename: string): (() => Promise<void>) => {
  const transport = new RotatingFileTransport(filename);
  logger.add(transport);
  let detaching: Promise<void> | undefined;
  return () => {
    detaching ??= (async () => {
      // The logger hands lines to its transports asynchronously: let the last ones arrive first.
      await new Promise((resolve) => { setImmediate(resolve); });
      logger.remove(transport);
    })();
    return detaching;
  };
};
