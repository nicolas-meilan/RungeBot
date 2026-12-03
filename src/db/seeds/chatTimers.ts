import fs from 'fs';
import path from 'path';
import { normalizeChatTimerName, parseChatTimerMinutes, validateChatTimerTexts } from '../chatTimers';
import { sanitizeChatMessageText } from '../../utils/chatMessage';
import { all, run } from './database';

type SeedChatTimer = {
  name: string;
  intervalMinutes: number;
  action: string;
  description: string;
};

const loadSeedChatTimers = (): SeedChatTimer[] => {
  const seedPath = path.resolve(__dirname, '../../../data/chat-timers.json');
  if (!fs.existsSync(seedPath)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('Chat timer seed file must contain an array.');

  const seen = new Set<string>();
  return parsed.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid chat timer in seed file.');
    const seed = entry as Partial<SeedChatTimer>;
    if (
      typeof seed.name !== 'string'
      || typeof seed.intervalMinutes !== 'number'
      || typeof seed.action !== 'string'
      || (seed.description !== undefined && typeof seed.description !== 'string')
    ) {
      throw new Error('Seeded chat timers require name, intervalMinutes, and action.');
    }

    const name = normalizeChatTimerName(seed.name);
    const intervalMinutes = parseChatTimerMinutes(seed.intervalMinutes);
    const action = sanitizeChatMessageText(seed.action).trim();
    const description = sanitizeChatMessageText(seed.description || '').trim();
    validateChatTimerTexts(action, description);
    if (seen.has(name)) throw new Error(`Duplicate seeded chat timer "${name}".`);
    seen.add(name);

    return { name, intervalMinutes, action, description };
  });
};

export const seedChatTimersForOwner = async (userId: number, force = false): Promise<void> => {
  for (const timer of loadSeedChatTimers()) {
    const existing = await all<{ name: string }>(
      'SELECT name FROM chat_timer WHERE user_id = ? AND name = ?',
      [userId, timer.name],
    );
    if (existing.length > 0 && !force) continue;

    await run(`
      INSERT INTO chat_timer (user_id, name, interval_minutes, action, description)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, name)
      DO UPDATE SET
        interval_minutes = excluded.interval_minutes,
        action = excluded.action,
        description = excluded.description
    `, [userId, timer.name, timer.intervalMinutes, timer.action, timer.description]);
  }
};
