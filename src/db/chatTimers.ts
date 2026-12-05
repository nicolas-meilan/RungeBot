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

/** Actions that run every N minutes while the stream is live. */
export interface ChatTimerRepository {
  addChatTimer: (twitchId: string, rawName: string, rawMinutes: string | number, rawAction: string, rawDescription?: string) => Promise<ChatTimer>;
  getChatTimer: (twitchId: string, rawName: string) => Promise<ChatTimer | undefined>;
  getChatTimers: (twitchId: string) => Promise<ChatTimer[]>;
  removeChatTimer: (twitchId: string, rawName: string) => Promise<string>;
}

export const createChatTimerRepository = (db: Database): ChatTimerRepository => {
  const { kysely } = db;

  const ownerId = (twitchId: string) => kysely.selectFrom('user').select('id').where('twitch_id', '=', twitchId.trim());

  const selectTimers = (twitchId: string) => kysely.selectFrom('chat_timer as timers')
    .innerJoin('user as users', 'users.id', 'timers.user_id')
    .select(['timers.name', 'timers.interval_minutes as intervalMinutes', 'timers.action', 'timers.description'])
    .where('users.twitch_id', '=', twitchId.trim());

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

    const owner = await ownerId(twitchId).executeTakeFirst();
    if (!owner) throw new ChatTimerError('The broadcaster is not set up to save timers.');

    await kysely.insertInto('chat_timer')
      .values({ user_id: owner.id, name, interval_minutes: intervalMinutes, action, description })
      .onConflict((conflict) => conflict.columns(['user_id', 'name']).doUpdateSet((eb) => ({
        interval_minutes: eb.ref('excluded.interval_minutes'),
        action: eb.ref('excluded.action'),
        description: eb.ref('excluded.description'),
      })))
      .execute();

    return { name, intervalMinutes, action, description };
  };

  const getChatTimer = async (twitchId: string, rawName: string): Promise<ChatTimer | undefined> => (
    selectTimers(twitchId).where('timers.name', '=', normalizeChatTimerName(rawName)).executeTakeFirst()
  );

  const getChatTimers = async (twitchId: string): Promise<ChatTimer[]> => (
    selectTimers(twitchId).orderBy('timers.name').execute()
  );

  const removeChatTimer = async (twitchId: string, rawName: string): Promise<string> => {
    const name = normalizeChatTimerName(rawName);
    const { numDeletedRows } = await kysely.deleteFrom('chat_timer')
      .where('user_id', '=', ownerId(twitchId))
      .where('name', '=', name)
      .executeTakeFirst();
    if (!numDeletedRows) throw new ChatTimerError(`Timer ${name} not found.`);
    return name;
  };

  return {
    addChatTimer,
    getChatTimer,
    getChatTimers,
    removeChatTimer,
  };
};
