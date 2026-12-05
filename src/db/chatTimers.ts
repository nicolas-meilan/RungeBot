import { sanitizeChatMessageText } from '../utils/chatMessage';
import type { Database } from './database';
import { ChatTimer, ChatTimerError } from '../domain/timers';
import type { ChatTimerRepository } from '../domain/ports';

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

export const createChatTimerRepository = (db: Database): ChatTimerRepository => {
  const { kysely } = db;

  const channelExists = async (channelId: number): Promise<boolean> => (
    !!await kysely.selectFrom('user').select('id').where('id', '=', channelId).executeTakeFirst()
  );

  const selectTimers = (channelId: number) => kysely.selectFrom('chat_timer')
    .select(['name', 'interval_minutes as intervalMinutes', 'action', 'description'])
    .where('user_id', '=', channelId);

  const addChatTimer = async (
    channelId: number,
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

    if (!await channelExists(channelId)) throw new ChatTimerError('The broadcaster is not set up to save timers.');

    await kysely.insertInto('chat_timer')
      .values({ user_id: channelId, name, interval_minutes: intervalMinutes, action, description })
      .onConflict((conflict) => conflict.columns(['user_id', 'name']).doUpdateSet((eb) => ({
        interval_minutes: eb.ref('excluded.interval_minutes'),
        action: eb.ref('excluded.action'),
        description: eb.ref('excluded.description'),
      })))
      .execute();

    return { name, intervalMinutes, action, description };
  };

  const getChatTimer = async (channelId: number, rawName: string): Promise<ChatTimer | undefined> => (
    selectTimers(channelId).where('name', '=', normalizeChatTimerName(rawName)).executeTakeFirst()
  );

  const getChatTimers = async (channelId: number): Promise<ChatTimer[]> => (
    selectTimers(channelId).orderBy('name').execute()
  );

  const removeChatTimer = async (channelId: number, rawName: string): Promise<string> => {
    const name = normalizeChatTimerName(rawName);
    const { numDeletedRows } = await kysely.deleteFrom('chat_timer')
      .where('user_id', '=', channelId)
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
