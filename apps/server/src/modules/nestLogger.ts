import type { LoggerService } from '@nestjs/common';
import logger from '@twitch-bot/core/utils/logger';

const text = (message: unknown): string => (message instanceof Error ? message.message : String(message));

/** Sends Nest's warnings and errors to the bot's logger, and drops its startup chatter (routes, modules). */
export class NestLogger implements LoggerService {
  log(): void {}

  warn(message: unknown): void {
    logger.warn(`[Nest] ${text(message)}`);
  }

  error(message: unknown, stack?: unknown): void {
    logger.error(`[Nest] ${text(message)}`, ...(typeof stack === 'string' && stack ? [stack] : []));
  }
}
