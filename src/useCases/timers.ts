import { ChatTimer, ChatTimerError } from '../domain/timers';
import type { ChatCommandRepository, ChatTimerRepository } from '../domain/ports';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { normalizeChatAction } from './chatActions';

export const MAX_CHAT_TIMER_MINUTES = 1440;

/** Lowercase, spaces as underscores: letters, numbers, and underscores only. */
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

/** Actions that run every N minutes while the stream is live. */
export interface TimerService {
  /** Creates or replaces the timer with that name. The channel runtime must reload its timers after it. */
  addTimer: (channelId: number, rawName: string, rawMinutes: string | number, rawAction: string, rawDescription?: string) => Promise<ChatTimer>;
  /** Returns the removed timer name; fails when the timer does not exist. */
  removeTimer: (channelId: number, rawName: string) => Promise<string>;
}

export const createTimerService = ({ chatTimers, chatCommands }: {
  chatTimers: ChatTimerRepository;
  chatCommands: ChatCommandRepository;
}): TimerService => ({
  addTimer: async (channelId, rawName, rawMinutes, rawAction, rawDescription = '') => {
    const name = normalizeChatTimerName(rawName);
    const intervalMinutes = parseChatTimerMinutes(rawMinutes);
    const action = normalizeChatAction(chatCommands, channelId, sanitizeChatMessageText(rawAction).trim());
    const description = sanitizeChatMessageText(rawDescription).trim();
    validateChatTimerTexts(action, description);
    const timer: ChatTimer = { name, intervalMinutes, action, description };
    await chatTimers.addChatTimer(channelId, timer);
    return timer;
  },
  removeTimer: async (channelId, rawName) => {
    const name = normalizeChatTimerName(rawName);
    if (!await chatTimers.removeChatTimer(channelId, name)) throw new ChatTimerError(`Timer ${name} not found.`);
    return name;
  },
});
