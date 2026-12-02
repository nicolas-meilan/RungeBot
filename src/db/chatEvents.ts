import db from './index';
import {
  ChatEventSourceType,
  normalizeChatEventKey,
} from '../configuration/chatEvents';
import { sanitizeChatMessageText } from '../utils/chatMessage';

export type ChatEvent = {
  sourceType: ChatEventSourceType;
  eventKey: string;
  action: string;
  description: string;
};

export class ChatEventError extends Error {}

const run = (query: string, params: unknown[] = []): Promise<void> => new Promise((resolve, reject) => {
  db.run(query, params, (error) => {
    if (error) {
      reject(error);
      return;
    }

    resolve();
  });
});

const get = <T>(query: string, params: unknown[] = []): Promise<T | undefined> => new Promise((resolve, reject) => {
  db.get<T>(query, params, (error, row) => {
    if (error) {
      reject(error);
      return;
    }

    resolve(row);
  });
});

const normalizeEventKey = (rawKey: string): string => {
  const eventKey = normalizeChatEventKey(sanitizeChatMessageText(rawKey));
  if (!eventKey || eventKey.length > 120) {
    throw new ChatEventError('El nombre del evento debe tener entre 1 y 120 caracteres.');
  }
  return eventKey;
};

export const addChatEvent = async (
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
    throw new ChatEventError('La acción del evento debe tener entre 1 y 4000 caracteres.');
  }
  if (description.length > 500) {
    throw new ChatEventError('La descripción del evento no puede superar los 500 caracteres.');
  }

  const owner = await get<{ id: number }>(
    'SELECT id FROM "user" WHERE twitch_id = ?',
    [twitchId.trim()],
  );
  if (!owner) throw new ChatEventError('El broadcaster no está inicializado para guardar eventos.');

  await run(`
    INSERT INTO chat_event (user_id, source_type, event_key, action, description)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, source_type, event_key)
    DO UPDATE SET action = excluded.action, description = excluded.description
  `, [owner.id, sourceType, eventKey, action, description]);

  return { sourceType, eventKey, action, description };
};

export const getChatEvent = async (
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

export const removeChatEvent = async (
  twitchId: string,
  sourceType: ChatEventSourceType,
  rawEventKey: string,
): Promise<boolean> => {
  const eventKey = normalizeEventKey(rawEventKey);
  const result = await new Promise<{ changes: number }>((resolve, reject) => {
    db.run(`
      DELETE FROM chat_event
      WHERE user_id = (SELECT id FROM "user" WHERE twitch_id = ?)
        AND source_type = ? AND event_key = ?
    `, [twitchId.trim(), sourceType, eventKey], function onDelete(error) {
      if (error) reject(error);
      else resolve({ changes: this.changes });
    });
  });
  if (!result.changes) throw new ChatEventError(`No encontré el evento ${eventKey}.`);
  return true;
};
