import db from './index';
import { sanitizeChatMessageText } from '../utils/chatMessage';

export type ChatTimer = {
  name: string;
  intervalMinutes: number;
  action: string;
  description: string;
};

export class ChatTimerError extends Error {}

export const MAX_CHAT_TIMER_MINUTES = 1440;

const run = (query: string, params: unknown[] = []): Promise<number> => new Promise((resolve, reject) => {
  db.run(query, params, function onRun(error) {
    if (error) reject(error);
    else resolve(this.changes);
  });
});

const get = <T>(query: string, params: unknown[] = []): Promise<T | undefined> => new Promise((resolve, reject) => {
  db.get<T>(query, params, (error, row) => (error ? reject(error) : resolve(row)));
});

const all = <T>(query: string, params: unknown[] = []): Promise<T[]> => new Promise((resolve, reject) => {
  db.all<T>(query, params, (error, rows) => (error ? reject(error) : resolve(rows)));
});

export const normalizeChatTimerName = (rawName: string): string => {
  const name = sanitizeChatMessageText(rawName).trim().toLowerCase().replace(/\s+/g, '_');
  if (!/^[a-z0-9_]{1,60}$/.test(name)) {
    throw new ChatTimerError('El nombre del timer debe tener entre 1 y 60 letras, números o guiones bajos.');
  }
  return name;
};

export const parseChatTimerMinutes = (rawMinutes: string | number): number => {
  const minutes = Number(String(rawMinutes).trim());
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_CHAT_TIMER_MINUTES) {
    throw new ChatTimerError(`Los minutos del timer deben ser un entero entre 1 y ${MAX_CHAT_TIMER_MINUTES}.`);
  }
  return minutes;
};

export const validateChatTimerTexts = (action: string, description: string): void => {
  if (!action || action.length > 4_000) {
    throw new ChatTimerError('La acción del timer debe tener entre 1 y 4000 caracteres.');
  }
  if (description.length > 500) {
    throw new ChatTimerError('La descripción del timer no puede superar los 500 caracteres.');
  }
};

const SELECT_TIMERS = `
  SELECT
    timers.name,
    timers.interval_minutes AS intervalMinutes,
    timers.action,
    timers.description
  FROM chat_timer AS timers
  JOIN "user" AS users ON users.id = timers.user_id
  WHERE users.twitch_id = ?
`;

export const addChatTimer = async (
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

  const owner = await get<{ id: number }>('SELECT id FROM "user" WHERE twitch_id = ?', [twitchId.trim()]);
  if (!owner) throw new ChatTimerError('El broadcaster no está inicializado para guardar timers.');

  await run(`
    INSERT INTO chat_timer (user_id, name, interval_minutes, action, description)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, name)
    DO UPDATE SET
      interval_minutes = excluded.interval_minutes,
      action = excluded.action,
      description = excluded.description
  `, [owner.id, name, intervalMinutes, action, description]);

  return { name, intervalMinutes, action, description };
};

export const getChatTimer = async (twitchId: string, rawName: string): Promise<ChatTimer | undefined> => (
  get<ChatTimer>(`${SELECT_TIMERS} AND timers.name = ?`, [twitchId.trim(), normalizeChatTimerName(rawName)])
);

export const getChatTimers = async (twitchId: string): Promise<ChatTimer[]> => (
  all<ChatTimer>(`${SELECT_TIMERS} ORDER BY timers.name`, [twitchId.trim()])
);

export const removeChatTimer = async (twitchId: string, rawName: string): Promise<string> => {
  const name = normalizeChatTimerName(rawName);
  const changes = await run(`
    DELETE FROM chat_timer
    WHERE user_id = (SELECT id FROM "user" WHERE twitch_id = ?) AND name = ?
  `, [twitchId.trim(), name]);
  if (!changes) throw new ChatTimerError(`No encontré el timer ${name}.`);
  return name;
};
