import type { ServerNotice } from '@runge-bot/contracts/serverProcess';
import logger from '@runge-bot/core/utils/logger';

/**
 * Where the notices for the user go (an account that has to log in again, a channel that could not start): the
 * process that started the server, if it shows them. They are always in the log too.
 */
export type ServerNotices = (notice: ServerNotice) => void;

/** Calls `listener` without letting its errors reach the code that raised the notice. */
export const createServerNotices = (listener?: ServerNotices): ServerNotices => (notice) => {
  if (!listener) return;
  try {
    listener(notice);
  } catch (error) {
    logger.error('A server notice listener failed:', error);
  }
};
