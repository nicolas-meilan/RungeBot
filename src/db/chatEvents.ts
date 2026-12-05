import {
  ChatEventSourceType,
  normalizeChatEventKey,
} from '../configuration/chatEvents';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import type { Database } from './database';
import { ChatEvent, ChatEventError } from '../domain/events';
import type { ChatEventRepository } from '../domain/ports';

const normalizeEventKey = (rawKey: string): string => {
  const eventKey = normalizeChatEventKey(sanitizeChatMessageText(rawKey));
  if (!eventKey || eventKey.length > 120) {
    throw new ChatEventError('The event name must have between 1 and 120 characters.');
  }
  return eventKey;
};

export const createChatEventRepository = (db: Database): ChatEventRepository => {
  const { kysely } = db;

  const channelExists = async (channelId: number): Promise<boolean> => (
    !!await kysely.selectFrom('user').select('id').where('id', '=', channelId).executeTakeFirst()
  );

  const addChatEvent = async (
    channelId: number,
    sourceType: ChatEventSourceType,
    rawEventKey: string,
    rawAction: string,
    rawDescription = '',
  ): Promise<ChatEvent> => {
    const eventKey = normalizeEventKey(rawEventKey);
    const action = sanitizeChatMessageText(rawAction).trim();
    const description = sanitizeChatMessageText(rawDescription).trim();
    if (!action || action.length > 4_000) {
      throw new ChatEventError('The event action must have between 1 and 4000 characters.');
    }
    if (description.length > 500) {
      throw new ChatEventError('The event description cannot be longer than 500 characters.');
    }

    if (!await channelExists(channelId)) throw new ChatEventError('The broadcaster is not set up to save events.');

    await kysely.insertInto('chat_event')
      .values({ user_id: channelId, source_type: sourceType, event_key: eventKey, action, description })
      .onConflict((conflict) => conflict.columns(['user_id', 'source_type', 'event_key']).doUpdateSet((eb) => ({
        action: eb.ref('excluded.action'),
        description: eb.ref('excluded.description'),
      })))
      .execute();

    return { sourceType, eventKey, action, description };
  };

  const getChatEvent = async (
    channelId: number,
    sourceType: ChatEventSourceType,
    rawEventKey: string,
  ): Promise<ChatEvent | undefined> => {
    const eventKey = normalizeEventKey(rawEventKey);
    const row = await kysely.selectFrom('chat_event')
      .select(['source_type', 'event_key', 'action', 'description'])
      .where('user_id', '=', channelId)
      .where('source_type', '=', sourceType)
      .where('event_key', '=', eventKey)
      .executeTakeFirst();
    return row && {
      sourceType: row.source_type as ChatEventSourceType,
      eventKey: row.event_key,
      action: row.action,
      description: row.description,
    };
  };

  const removeChatEvent = async (
    channelId: number,
    sourceType: ChatEventSourceType,
    rawEventKey: string,
  ): Promise<boolean> => {
    const eventKey = normalizeEventKey(rawEventKey);
    const { numDeletedRows } = await kysely.deleteFrom('chat_event')
      .where('user_id', '=', channelId)
      .where('source_type', '=', sourceType)
      .where('event_key', '=', eventKey)
      .executeTakeFirst();
    if (!numDeletedRows) throw new ChatEventError(`Event ${eventKey} not found.`);
    return true;
  };

  return {
    addChatEvent,
    getChatEvent,
    removeChatEvent,
  };
};
