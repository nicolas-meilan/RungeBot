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
  const { run, get } = db;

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

    const owner = await get<{ id: number }>(
      'SELECT id FROM "user" WHERE twitch_id = ?',
      [twitchId.trim()],
    );
    if (!owner) throw new ChatEventError('The broadcaster is not set up to save events.');

    await run(`
      INSERT INTO chat_event (user_id, source_type, event_key, action, description)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, source_type, event_key)
      DO UPDATE SET action = excluded.action, description = excluded.description
    `, [owner.id, sourceType, eventKey, action, description]);

    return { sourceType, eventKey, action, description };
  };

  const getChatEvent = async (
    twitchId: string,
    sourceType: ChatEventSourceType,
    rawEventKey: string,
  ): Promise<ChatEvent | undefined> => {
    const eventKey = normalizeEventKey(rawEventKey);
    return get<ChatEvent>(`
      SELECT
        events.source_type AS sourceType,
        events.event_key AS eventKey,
        events.action,
        events.description
      FROM chat_event AS events
      JOIN "user" AS users ON users.id = events.user_id
      WHERE users.twitch_id = ? AND events.source_type = ? AND events.event_key = ?
    `, [twitchId.trim(), sourceType, eventKey]);
  };

  const removeChatEvent = async (
    twitchId: string,
    sourceType: ChatEventSourceType,
    rawEventKey: string,
  ): Promise<boolean> => {
    const eventKey = normalizeEventKey(rawEventKey);
    const result = await run(`
      DELETE FROM chat_event
      WHERE user_id = (SELECT id FROM "user" WHERE twitch_id = ?)
        AND source_type = ? AND event_key = ?
    `, [twitchId.trim(), sourceType, eventKey]);
    if (!result.changes) throw new ChatEventError(`Event ${eventKey} not found.`);
    return true;
  };

  return {
    addChatEvent,
    getChatEvent,
    removeChatEvent,
  };
};
