import { ChatTimer, ChatTimerError } from '@twitch-bot/core/domain/timers';
import type { ChatTimerRepository } from '@twitch-bot/core/domain/ports';
import type { Database } from './database';

export const createChatTimerRepository = (db: Database): ChatTimerRepository => {
  const { kysely } = db;

  const channelExists = async (channelId: number): Promise<boolean> => (
    !!await kysely.selectFrom('user').select('id').where('id', '=', channelId).executeTakeFirst()
  );

  const selectTimers = (channelId: number) => kysely.selectFrom('chat_timer')
    .select(['name', 'interval_minutes as intervalMinutes', 'action', 'description'])
    .where('user_id', '=', channelId);

  const addChatTimer = async (channelId: number, { name, intervalMinutes, action, description }: ChatTimer): Promise<void> => {
    if (!await channelExists(channelId)) throw new ChatTimerError('The broadcaster is not set up to save timers.');
    await kysely.insertInto('chat_timer')
      .values({ user_id: channelId, name, interval_minutes: intervalMinutes, action, description })
      .onConflict((conflict) => conflict.columns(['user_id', 'name']).doUpdateSet((eb) => ({
        interval_minutes: eb.ref('excluded.interval_minutes'),
        action: eb.ref('excluded.action'),
        description: eb.ref('excluded.description'),
      })))
      .execute();
  };

  const getChatTimer = async (channelId: number, name: string): Promise<ChatTimer | undefined> => (
    selectTimers(channelId).where('name', '=', name).executeTakeFirst()
  );

  const getChatTimers = async (channelId: number): Promise<ChatTimer[]> => (
    selectTimers(channelId).orderBy('name').execute()
  );

  const removeChatTimer = async (channelId: number, name: string): Promise<boolean> => {
    const { numDeletedRows } = await kysely.deleteFrom('chat_timer')
      .where('user_id', '=', channelId)
      .where('name', '=', name)
      .executeTakeFirst();
    return numDeletedRows > 0;
  };

  return {
    addChatTimer,
    getChatTimer,
    getChatTimers,
    removeChatTimer,
  };
};
