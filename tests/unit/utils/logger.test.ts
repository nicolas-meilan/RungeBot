import { describe, expect, it, vi } from 'vitest';
import winston from 'winston';

vi.unmock('@runge-bot/core/utils/logger');

describe('logger', () => {
  it('is a winston logger at info level that writes to the console', async () => {
    const { default: logger } = await import('@runge-bot/core/utils/logger');
    expect(logger.level).toBe('info');
    expect(logger.transports).toHaveLength(1);
    expect(logger.transports[0]).toBeInstanceOf(winston.transports.Console);
  });

  it('drops debug messages and emits info, warn, and error ones', async () => {
    const { default: logger } = await import('@runge-bot/core/utils/logger');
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

  it('keeps only the message, the stack, and the labels of an error: never the request inside it', async () => {
    const { default: logger } = await import('@runge-bot/core/utils/logger');
    const written: Array<Record<string, unknown>> = [];
    vi.spyOn(logger.transports[0], 'log').mockImplementation((info: Record<string, unknown>, next: () => void) => {
      written.push(info);
      next();
    });
    const request = { params: { refresh_token: 'hidden value' } };
    logger.error('It failed:', Object.assign(new Error('status 503'), { config: request, request, response: { config: request }, code: 'ERR_BAD_RESPONSE', status: 503 }));
    logger.error(Object.assign(new Error('alone'), { config: request }));

    expect(written[0]).toMatchObject({ message: 'It failed: status 503', code: 'ERR_BAD_RESPONSE', status: 503, stack: expect.stringContaining('Error: status 503') });
    expect(written[1]).toMatchObject({ message: 'alone' });
    for (const info of written) {
      expect(JSON.stringify(info)).not.toContain('hidden value');
      expect(Object.keys(info)).not.toContain('config');
    }
  });
});
