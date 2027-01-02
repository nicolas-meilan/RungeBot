import { ChatEventSourceType, normalizeChatEventKey } from '@runge-bot/core/configuration/chatEvents';
import { ChatEvent, ChatEventError } from '@runge-bot/core/domain/events';
import type { ChatEventRepository } from '@runge-bot/core/domain/ports';
import type { Database } from './database';

const toChatEvent = (row: { source_type: string; event_key: string; action: string; description: string; discord: string | null; cooldown_seconds: number | null }): ChatEvent => ({
  sourceType: row.source_type as ChatEventSourceType,
  eventKey: row.event_key,
  action: row.action,
  description: row.description,
  ...(row.discord ? { discord: JSON.parse(row.discord) as ChatEvent['discord'] } : {}),
  ...(row.cooldown_seconds ? { cooldownSeconds: row.cooldown_seconds } : {}),
});

export const createChatEventRepository = (db: Database): ChatEventRepository => {
  const { kysely } = db;

  const channelExists = async (channelId: number): Promise<boolean> => (
    !!await kysely.selectFrom('user').select('id').where('id', '=', channelId).executeTakeFirst()
  );

  const addChatEvent = async (channelId: number, { sourceType, eventKey, action, description, discord, cooldownSeconds }: ChatEvent): Promise<void> => {
    if (!await channelExists(channelId)) throw new ChatEventError('The broadcaster is not set up to save events.');
    await kysely.insertInto('chat_event')
      .values({ user_id: channelId, source_type: sourceType, event_key: eventKey, action, description, discord: discord ? JSON.stringify(discord) : null, cooldown_seconds: cooldownSeconds ?? null })
      .onConflict((conflict) => conflict.columns(['user_id', 'source_type', 'event_key']).doUpdateSet((eb) => ({
        action: eb.ref('excluded.action'),
        description: eb.ref('excluded.description'),
        discord: eb.ref('excluded.discord'),
        cooldown_seconds: eb.ref('excluded.cooldown_seconds'),
      })))
      .execute();
  };

  const getChatEvent = async (
    channelId: number,
    sourceType: ChatEventSourceType,
    eventKey: string,
  ): Promise<ChatEvent | undefined> => {
    const row = await kysely.selectFrom('chat_event')
      .select(['source_type', 'event_key', 'action', 'description', 'discord', 'cooldown_seconds'])
      .where('user_id', '=', channelId)
      .where('source_type', '=', sourceType)
      .where('event_key', '=', normalizeChatEventKey(eventKey))
      .executeTakeFirst();
    return row && toChatEvent(row);
  };

  const getChatEvents = async (channelId: number): Promise<ChatEvent[]> => {
    const rows = await kysely.selectFrom('chat_event')
      .select(['source_type', 'event_key', 'action', 'description', 'discord', 'cooldown_seconds'])
      .where('user_id', '=', channelId)
      .orderBy('source_type')
      .orderBy('event_key')
      .execute();
    return rows.map(toChatEvent);
  };

  const removeChatEvent = async (channelId: number, sourceType: ChatEventSourceType, eventKey: string): Promise<boolean> => {
    const { numDeletedRows } = await kysely.deleteFrom('chat_event')
      .where('user_id', '=', channelId)
      .where('source_type', '=', sourceType)
      .where('event_key', '=', eventKey)
      .executeTakeFirst();
    return numDeletedRows > 0;
  };

  const claimEventRun = async (channelId: number, sourceType: ChatEventSourceType, eventKey: string, now: number): Promise<boolean> => {
    // One statement, so two notices of the same event cannot both pass.
    const { numUpdatedRows } = await kysely.updateTable('chat_event').set({ last_run_at: now })
      .where('user_id', '=', channelId)
      .where('source_type', '=', sourceType)
      .where('event_key', '=', normalizeChatEventKey(eventKey))
      .where((eb) => eb.or([
        eb('last_run_at', 'is', null),
        eb('cooldown_seconds', 'is', null),
        eb(eb('last_run_at', '+', eb(eb.ref('cooldown_seconds'), '*', eb.lit(1000))), '<=', now),
      ]))
      .executeTakeFirst();
    return numUpdatedRows > 0;
  };

  const holdEvent = async (channelId: number, sourceType: ChatEventSourceType, eventKey: string, now: number): Promise<void> => {
    await kysely.updateTable('chat_event').set({ last_run_at: now })
      .where('user_id', '=', channelId)
      .where('source_type', '=', sourceType)
      .where('event_key', '=', normalizeChatEventKey(eventKey))
      .execute();
  };

  return {
    claimEventRun,
    holdEvent,
    addChatEvent,
    getChatEvent,
    getChatEvents,
    removeChatEvent,
  };
};
