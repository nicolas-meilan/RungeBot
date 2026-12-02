import fs from 'fs';
import path from 'path';
import { ChatEventSourceType, normalizeChatEventKey } from '../../configuration/chatEvents';
import { sanitizeChatMessageText } from '../../utils/chatMessage';
import { all, run } from './database';

type SeedChatEvent = {
  sourceType: ChatEventSourceType;
  eventKey: string;
  action: string;
  description: string;
};

const loadSeedChatEvents = (): SeedChatEvent[] => {
  const seedPath = path.resolve(__dirname, '../../../data/chat-events.json');
  const parsed: unknown = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('Chat event seed file must contain an array.');

  const seen = new Set<string>();
  return parsed.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid chat event in seed file.');
    const seed = entry as Partial<SeedChatEvent>;
    if (
      (seed.sourceType !== 'eventsub' && seed.sourceType !== 'powerup')
      || typeof seed.eventKey !== 'string'
      || typeof seed.action !== 'string'
      || typeof seed.description !== 'string'
    ) {
      throw new Error('Seeded chat events require sourceType, eventKey, action, and description.');
    }

    const eventKey = normalizeChatEventKey(sanitizeChatMessageText(seed.eventKey));
    const action = sanitizeChatMessageText(seed.action).trim();
    const description = sanitizeChatMessageText(seed.description).trim();
    if (!eventKey || eventKey.length > 120 || action.length > 4_000 || description.length > 500) {
      throw new Error('Seeded chat event values exceed their allowed lengths.');
    }
    const uniqueKey = `${seed.sourceType}:${eventKey}`;
    if (seen.has(uniqueKey)) throw new Error(`Duplicate seeded chat event "${eventKey}".`);
    seen.add(uniqueKey);

    return {
      sourceType: seed.sourceType,
      eventKey,
      action,
      description,
    };
  });
};

export const seedChatEventsForOwner = async (userId: number, force = false): Promise<void> => {
  for (const event of loadSeedChatEvents()) {
    const existing = await all<{ event_key: string }>(`
      SELECT event_key
      FROM chat_event
      WHERE user_id = ? AND source_type = ? AND event_key = ?
    `, [userId, event.sourceType, event.eventKey]);
    if (existing.length > 0 && !force) continue;

    if (existing.length > 0) {
      await run(`
        UPDATE chat_event
        SET action = ?, description = ?
        WHERE user_id = ? AND source_type = ? AND event_key = ?
      `, [event.action, event.description, userId, event.sourceType, event.eventKey]);
      continue;
    }

    await run(`
      INSERT INTO chat_event (user_id, source_type, event_key, action, description)
      VALUES (?, ?, ?, ?, ?)
    `, [userId, event.sourceType, event.eventKey, event.action, event.description]);
  }
};
