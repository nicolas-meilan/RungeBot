import {
  ChatEventSourceType,
  normalizeChatEventKey,
} from '../configuration/chatEvents';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import type { Database } from './database';

export type ChatEvent = {
  sourceType: ChatEventSourceType;
  eventKey: string;
  action: string;
  description: string;
};

export class ChatEventError extends Error {}

const normalizeEventKey = (rawKey: string): string => {
  const eventKey = normalizeChatEventKey(sanitizeChatMessageText(rawKey));
  if (!eventKey || eventKey.length > 120) {
    throw new ChatEventError('The event name must have between 1 and 120 characters.');
  }
  return eventKey;
};

/** Actions that run on Twitch events and channel point rewards. */
export interface ChatEventRepository {
  addChatEvent: (twitchId: string, sourceType: ChatEventSourceType, rawEventKey: string, rawAction: string, rawDescription?: string) => Promise<ChatEvent>;
  getChatEvent: (twitchId: string, sourceType: ChatEventSourceType, rawEventKey: string) => Promise<ChatEvent | undefined>;
  removeChatEvent: (twitchId: string, sourceType: ChatEventSourceType, rawEventKey: string) => Promise<boolean>;
}

export const createChatEventRepository = (db: Database): ChatEventRepository => {
  const { kysely } = db;

  const ownerId = (twitchId: string) => kysely.selectFrom('user').select('id').where('twitch_id', '=', twitchId.trim());

  const addChatEvent = async (
    twitchId: string,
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

    const owner = await ownerId(twitchId).executeTakeFirst();
    if (!owner) throw new ChatEventError('The broadcaster is not set up to save events.');

    await kysely.insertInto('chat_event')
      .values({ user_id: owner.id, source_type: sourceType, event_key: eventKey, action, description })
      .onConflict((conflict) => conflict.columns(['user_id', 'source_type', 'event_key']).doUpdateSet((eb) => ({
        action: eb.ref('excluded.action'),
        description: eb.ref('excluded.description'),
      })))
      .execute();

    return { sourceType, eventKey, action, description };
  };

  const getChatEvent = async (
    twitchId: string,
    sourceType: ChatEventSourceType,
    rawEventKey: string,
  ): Promise<ChatEvent | undefined> => {
    const eventKey = normalizeEventKey(rawEventKey);
    const row = await kysely.selectFrom('chat_event as events')
      .innerJoin('user as users', 'users.id', 'events.user_id')
      .select(['events.source_type', 'events.event_key', 'events.action', 'events.description'])
      .where('users.twitch_id', '=', twitchId.trim())
      .where('events.source_type', '=', sourceType)
      .where('events.event_key', '=', eventKey)
      .executeTakeFirst();
    return row && {
      sourceType: row.source_type as ChatEventSourceType,
      eventKey: row.event_key,
      action: row.action,
      description: row.description,
    };
  };

  const removeChatEvent = async (
    twitchId: string,
    sourceType: ChatEventSourceType,
    rawEventKey: string,
  ): Promise<boolean> => {
    const eventKey = normalizeEventKey(rawEventKey);
    const { numDeletedRows } = await kysely.deleteFrom('chat_event')
      .where('user_id', '=', ownerId(twitchId))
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
