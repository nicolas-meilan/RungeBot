import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.unmock('@runge-bot/core/utils/logger');

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

const tempLogFile = () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-log-'));
  folders.push(folder);
  return path.join(folder, 'logs', 'rungebot.log');
};

const MESSAGE = Symbol.for('message');
const line = (text: string) => ({ level: 'info', message: text, [MESSAGE]: text });

describe('attachLogFile', () => {
  it('writes the logger lines to the file, creating its folder, until it is detached', async () => {
    const { default: logger } = await import('@runge-bot/core/utils/logger');
    const { attachLogFile } = await import('../../../apps/server/src/logFile');
    vi.spyOn(logger.transports[0]!, 'log').mockImplementation((_info: unknown, next: () => void) => next());
    const file = tempLogFile();
    const before = logger.transports.length;
    const detach = attachLogFile(file);
    expect(logger.transports).toHaveLength(before + 1);
    logger.info('written to the file');
    logger.error('the last line');
    await detach();
    logger.info('after detaching');
    await detach();
    expect(logger.transports).toHaveLength(before);
    expect(fs.readFileSync(file, 'utf8')).toMatch(/^\S+ \[info\]: written to the file\n\S+ \[error\]: the last line\n$/);
  });
});

describe('RotatingFileTransport', () => {
  it('rotates at 5 MB and keeps 5 files by default', async () => {
    const { RotatingFileTransport } = await import('../../../apps/server/src/logFile');
    const transport = new RotatingFileTransport(tempLogFile());
    expect(transport).toMatchObject({ maxSize: 5 * 1024 * 1024, maxFiles: 5 });
  });

  it('moves the full file to .1, shifts the older ones, and drops the oldest', async () => {
    const { RotatingFileTransport } = await import('../../../apps/server/src/logFile');
    const file = tempLogFile();
    const transport = new RotatingFileTransport(file, 10, 3);
    const next = vi.fn();
    for (const text of ['first', 'second', 'third', 'fourth']) transport.log(line(text), next);
    expect(next).toHaveBeenCalledTimes(4);
    expect(fs.readFileSync(file, 'utf8')).toBe('fourth\n');
    expect(fs.readFileSync(`${file}.1`, 'utf8')).toBe('third\n');
    expect(fs.readFileSync(`${file}.2`, 'utf8')).toBe('second\n');
    expect(fs.existsSync(`${file}.3`)).toBe(false);
  });

  it('keeps lines together while they fit', async () => {
    const { RotatingFileTransport } = await import('../../../apps/server/src/logFile');
    const file = tempLogFile();
    const transport = new RotatingFileTransport(file, 100, 3);
    for (const text of ['one', 'two']) transport.log(line(text), () => undefined);
    expect(fs.readFileSync(file, 'utf8')).toBe('one\ntwo\n');
    expect(fs.existsSync(`${file}.1`)).toBe(false);
  });

  it('says once on the console that the file cannot be written, and keeps going', async () => {
    const { RotatingFileTransport } = await import('../../../apps/server/src/logFile');
    const file = tempLogFile();
    const transport = new RotatingFileTransport(file);
    fs.mkdirSync(file);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const next = vi.fn();
    transport.log(line('lost'), next);
    transport.log(line('lost too'), next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(`Could not write the log file ${file}:`, expect.any(String));
  });
});
