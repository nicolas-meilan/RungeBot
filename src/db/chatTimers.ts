import { sanitizeChatMessageText } from '../utils/chatMessage';
import type { Database } from './database';

export type ChatTimer = {
  name: string;
  intervalMinutes: number;
  action: string;
  description: string;
};

export class ChatTimerError extends Error {}

export const MAX_CHAT_TIMER_MINUTES = 1440;

export const normalizeChatTimerName = (rawName: string): string => {
  const name = sanitizeChatMessageText(rawName).trim().toLowerCase().replace(/\s+/g, '_');
  if (!/^[a-z0-9_]{1,60}$/.test(name)) {
    throw new ChatTimerError('The timer name must have between 1 and 60 letters, numbers, or underscores.');
  }
  return name;
};

export const parseChatTimerMinutes = (rawMinutes: string | number): number => {
  const minutes = Number(String(rawMinutes).trim());
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_CHAT_TIMER_MINUTES) {
    throw new ChatTimerError(`The timer minutes must be a whole number between 1 and ${MAX_CHAT_TIMER_MINUTES}.`);
  }
  return minutes;
};

export const validateChatTimerTexts = (action: string, description: string): void => {
  if (!action || action.length > 4_000) {
    throw new ChatTimerError('The timer action must have between 1 and 4000 characters.');
  }
  if (description.length > 500) {
    throw new ChatTimerError('The timer description cannot be longer than 500 characters.');
  }
};

const SELECT_TIMERS = `
  SELECT
    timers.name,
    timers.interval_minutes AS intervalMinutes,
    timers.action,
    timers.description
  FROM chat_timer AS timers
  JOIN "user" AS users ON users.id = timers.user_id
  WHERE users.twitch_id = ?
`;

/** Actions that run every N minutes while the stream is live. */
export interface ChatTimerRepository {
  addChatTimer: (twitchId: string, rawName: string, rawMinutes: string | number, rawAction: string, rawDescription?: string) => Promise<ChatTimer>;
  getChatTimer: (twitchId: string, rawName: string) => Promise<ChatTimer | undefined>;
  getChatTimers: (twitchId: string) => Promise<ChatTimer[]>;
  removeChatTimer: (twitchId: string, rawName: string) => Promise<string>;
}

export const createChatTimerRepository = (db: Database): ChatTimerRepository => {
  const { get, all } = db;
  const run = async (query: string, params: unknown[] = []): Promise<number> => (await db.run(query, params)).changes;

  const addChatTimer = async (
    twitchId: string,
    rawName: string,
    rawMinutes: string | number,
    rawAction: string,
    rawDescription = '',
  ): Promise<ChatTimer> => {
    const name = normalizeChatTimerName(rawName);
    const intervalMinutes = parseChatTimerMinutes(rawMinutes);
    const action = sanitizeChatMessageText(rawAction).trim();
    const description = sanitizeChatMessageText(rawDescription).trim();
    validateChatTimerTexts(action, description);

    const owner = await get<{ id: number }>('SELECT id FROM "user" WHERE twitch_id = ?', [twitchId.trim()]);
    if (!owner) throw new ChatTimerError('The broadcaster is not set up to save timers.');

    await run(`
      INSERT INTO chat_timer (user_id, name, interval_minutes, action, description)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, name)
      DO UPDATE SET
        interval_minutes = excluded.interval_minutes,
        action = excluded.action,
        description = excluded.description
    `, [owner.id, name, intervalMinutes, action, description]);

    return { name, intervalMinutes, action, description };
  };

  const getChatTimer = async (twitchId: string, rawName: string): Promise<ChatTimer | undefined> => (
    get<ChatTimer>(`${SELECT_TIMERS} AND timers.name = ?`, [twitchId.trim(), normalizeChatTimerName(rawName)])
  );

  const getChatTimers = async (twitchId: string): Promise<ChatTimer[]> => (
    all<ChatTimer>(`${SELECT_TIMERS} ORDER BY timers.name`, [twitchId.trim()])
  );

  const removeChatTimer = async (twitchId: string, rawName: string): Promise<string> => {
    const name = normalizeChatTimerName(rawName);
    const changes = await run(`
      DELETE FROM chat_timer
      WHERE user_id = (SELECT id FROM "user" WHERE twitch_id = ?) AND name = ?
    `, [twitchId.trim(), name]);
    if (!changes) throw new ChatTimerError(`Timer ${name} not found.`);
    return name;
  };

  return {
    addChatTimer,
    getChatTimer,
    getChatTimers,
    removeChatTimer,
  };
};
