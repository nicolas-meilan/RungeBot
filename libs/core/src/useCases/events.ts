import { ChatEventSourceType, normalizeChatEventKey } from '../configuration/chatEvents';
import { ChatEvent, ChatEventError } from '../domain/events';
import type { ChatCommandRepository, ChatEventRepository } from '../domain/ports';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { normalizeChatAction } from './chatActions';
import type { DiscordConfig } from '../domain/discord';
import { validateDiscordConfig } from '../services/chatCommandExecutor';
import { normalizeDiscordConfig } from './discord';
import { MAX_COMMAND_COOLDOWN_SECONDS } from '../services/commandCooldowns';

export const MAX_CHAT_EVENT_KEY_LENGTH = 120;
export const MAX_CHAT_ACTION_LENGTH = 4_000;
export const MAX_CHAT_DESCRIPTION_LENGTH = 500;

/** Lowercase event name: a Twitch event key (onsub, ...) or a channel point reward title. */
export const normalizeEventKey = (rawKey: string): string => {
  const eventKey = normalizeChatEventKey(sanitizeChatMessageText(rawKey));
  if (!eventKey || eventKey.length > MAX_CHAT_EVENT_KEY_LENGTH) {
    throw new ChatEventError(`The event name must have between 1 and ${MAX_CHAT_EVENT_KEY_LENGTH} characters.`);
  }
  return eventKey;
};

/** Nothing and 0 are no wait. */
export const validateEventCooldown = (seconds: number | null | undefined): number | undefined => {
  if (!seconds) return undefined;
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > MAX_COMMAND_COOLDOWN_SECONDS) {
    throw new ChatEventError(`The wait must be whole seconds, up to ${MAX_COMMAND_COOLDOWN_SECONDS}.`);
  }
  return seconds;
};

/** Actions that run on Twitch events and channel point rewards. */
export interface EventService {
  /** Creates or replaces the event of a source and key. */
  addEvent: (channelId: number, sourceType: ChatEventSourceType, rawEventKey: string, rawAction: string, rawDescription?: string, rawDiscord?: DiscordConfig | null, rawCooldownSeconds?: number | null) => Promise<ChatEvent>;
  /** Returns the removed event key; fails when the event does not exist. */
  removeEvent: (channelId: number, sourceType: ChatEventSourceType, rawEventKey: string) => Promise<string>;
}

export const createEventService = ({ chatEvents, chatCommands }: {
  chatEvents: ChatEventRepository;
  chatCommands: ChatCommandRepository;
}): EventService => ({
  addEvent: async (channelId, sourceType, rawEventKey, rawAction, rawDescription = '', rawDiscord, rawCooldownSeconds) => {
    const eventKey = normalizeEventKey(rawEventKey);
    const action = normalizeChatAction(chatCommands, channelId, sanitizeChatMessageText(rawAction).trim());
    const description = sanitizeChatMessageText(rawDescription).trim();
    // Without one, what it posted stays (the chat and the AI helper do not know of it); null takes it away.
    // The wait is kept the same way.
    const stored = await chatEvents.getChatEvent(channelId, sourceType, eventKey);
    const kept = rawDiscord === undefined ? stored?.discord : rawDiscord;
    const cooldownSeconds = validateEventCooldown(rawCooldownSeconds === undefined ? stored?.cooldownSeconds : rawCooldownSeconds);
    const discord = kept ? normalizeDiscordConfig(kept) : undefined;
    if (discord) {
      try {
        validateDiscordConfig(discord);
      } catch (error) {
        throw new ChatEventError(error instanceof Error ? error.message : 'Invalid Discord settings.');
      }
    }
    if ((!action && !discord?.message) || action.length > MAX_CHAT_ACTION_LENGTH) {
      throw new ChatEventError(`The event action must have between 1 and ${MAX_CHAT_ACTION_LENGTH} characters.`);
    }
    if (description.length > MAX_CHAT_DESCRIPTION_LENGTH) {
      throw new ChatEventError(`The event description cannot be longer than ${MAX_CHAT_DESCRIPTION_LENGTH} characters.`);
    }
    const event: ChatEvent = { sourceType, eventKey, action, description, ...(discord ? { discord } : {}), ...(cooldownSeconds ? { cooldownSeconds } : {}) };
    await chatEvents.addChatEvent(channelId, event);
    return event;
  },
  removeEvent: async (channelId, sourceType, rawEventKey) => {
    const eventKey = normalizeEventKey(rawEventKey);
    if (!await chatEvents.removeChatEvent(channelId, sourceType, eventKey)) {
      throw new ChatEventError(`Event ${eventKey} not found.`);
    }
    return eventKey;
  },
});
