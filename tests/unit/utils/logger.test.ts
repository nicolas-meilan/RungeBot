import { describe, expect, it, vi } from 'vitest';
import winston from 'winston';

vi.unmock('@twitch-bot/core/utils/logger');

describe('logger', () => {
  it('is a winston logger at info level that writes to the console', async () => {
    const { default: logger } = await import('@twitch-bot/core/utils/logger');
    expect(logger.level).toBe('info');
    expect(logger.transports).toHaveLength(1);
    expect(logger.transports[0]).toBeInstanceOf(winston.transports.Console);
  });

  it('drops debug messages and emits info, warn, and error ones', async () => {
    const { default: logger } = await import('@twitch-bot/core/utils/logger');
    const [transport] = logger.transports;
    const written: Array<{ level: string; message: unknown }> = [];
    const log = vi.spyOn(transport, 'log').mockImplementation((info: { level: string; message: unknown }, next: () => void) => {
      written.push(info);
      next();
    });

    logger.debug('hidden');
    logger.info('visible info');
    logger.warn('visible warn');
    logger.error('visible error');

    expect(log).toHaveBeenCalledTimes(3);
    expect(written.map(({ message }) => message)).toEqual(['visible info', 'visible warn', 'visible error']);
  });
});
