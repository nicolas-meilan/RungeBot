import { ChatPort } from '../domain/chat';
import Stream from '../Stream';
import {
  getChatEvent,
} from '../db/chatEvents';
import { getConfiguredChatCommandOwnerTwitchId } from '../db/chatCommands';
import {
  normalizeChatEventKey,
  POWER_UP_CLAIM_EVENT_KEY,
  TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE,
} from '../configuration/chatEvents';
import { executeChatEventAction } from '../commandDispatcher';
import { sendEventCommandExecuted } from '../services/botEvents';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { CHAT_COMMAND_DATA_KEY, TemplateRuntimeContext } from '../configuration/chatCommandVariables';
import logger from '../utils/logger';
import { getBroadcasterUsername } from '../config/activeChannel';
import { TwitchEvent } from '../domain/twitchEvent';

type TwitchEventData = Record<string, unknown>;

const sanitizeEventText = (value: string): string => sanitizeChatMessageText(value)
  .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
  .replace(
    /\b(TWITCH_[A-Z0-9_]+|VALORANT_API_KEY|ACCESS_TOKEN|REFRESH_TOKEN|CLIENT_SECRET|API[_-]?KEY|AUTHORIZATION)\s*[:=]\s*[^\s,;]+/gi,
    '$1=[redacted]',
  )
  .replace(/@{2,}/g, '@')
  .trim();

const sanitizeEventValue = (value: unknown, depth = 0): unknown => {
  if (depth > 8) return '[truncated]';
  if (typeof value === 'string') return sanitizeEventText(value).slice(0, 4_000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((child) => sanitizeEventValue(child, depth + 1));
  }
  if (!value || typeof value !== 'object') return undefined;

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([name]) => (
        !/(?:token|secret|password|authorization|credential|api[_-]?key)/i.test(name)
        && !['__proto__', 'prototype', 'constructor'].includes(name)
      ))
      .slice(0, 100)
      .map(([name, child]) => [
        sanitizeChatMessageText(name).trim().slice(0, 100),
        sanitizeEventValue(child, depth + 1),
      ]),
  );
};

const asEventData = (event: unknown): TwitchEventData => {
  const sanitized = sanitizeEventValue(event);
  return sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)
    ? sanitized as TwitchEventData
    : {};
};

const sanitizeEventString = (value: string): string => sanitizeEventValue(value) as string;

const observeChat = (chat: ChatPort, responses: string[]): ChatPort => ({
  say: (channel, message) => {
    responses.push(message);
    return chat.say(channel, message);
  },
});

const executeTwitchEvent = async (params: {
  chat: ChatPort;
  event: TwitchEvent;
}): Promise<void> => {
  const { type: source, messageId } = params.event;
  const event = asEventData(params.event.data);
  const username = sanitizeEventString(params.event.username);
  const message = sanitizeEventString(params.event.message);
  if (source === 'stream.online') Stream.shared.isOnline = true;
  if (source === 'stream.offline') Stream.shared.isOnline = false;

  const isPowerUp = source === 'channel.channel_points_custom_reward_redemption.add';
  const rewardTitle = sanitizeEventString(params.event.rewardTitle);
  const requestedEventKey = isPowerUp
    ? normalizeChatEventKey(rewardTitle)
    : TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE[source];
  if (!requestedEventKey) return;

  const sourceType = isPowerUp ? 'powerup' : 'eventsub';
  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  let configuredEvent = await getChatEvent(ownerId, sourceType, requestedEventKey);
  if (isPowerUp && !configuredEvent?.action) {
    const genericPowerUpEvent = await getChatEvent(ownerId, 'eventsub', 'onpowerup');
    if (genericPowerUpEvent?.action) configuredEvent = genericPowerUpEvent;
  }

  const claimEvent = isPowerUp
    ? await getChatEvent(ownerId, 'eventsub', POWER_UP_CLAIM_EVENT_KEY)
    : undefined;

  const responses: string[] = [];
  const chat = observeChat(params.chat, responses);

  const action = configuredEvent?.action || '';
  const runtimeContext: TemplateRuntimeContext = {
    [CHAT_COMMAND_DATA_KEY]: event,
    EVENT_NAME: requestedEventKey,
    EVENT_TYPE: source,
    STREAM_IS_ONLINE: Stream.shared.isOnline,
    BROADCASTER: getBroadcasterUsername(),
    USER: {
      username,
      displayName: username,
    },
    MESSAGE: message,
    VALUE: message || username,
  };
  let endpointResponse: unknown;
  let endpointError: unknown;
  let actionExecuted = false;

  if (claimEvent?.action) {
    try {
      await executeChatEventAction({
        chat,
        channel: getBroadcasterUsername(),
        action: claimEvent.action,
        runtimeContext,
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown event action error.';
      logger.error(`Failed to execute Twitch event "${POWER_UP_CLAIM_EVENT_KEY}": ${errorMessage}`);
    }
  }

  try {
    if (action) {
      const result = await executeChatEventAction({
        chat,
        channel: getBroadcasterUsername(),
        action,
        runtimeContext,
      });
      endpointResponse = result.endpointResponse;
      endpointError = result.endpointError;
      actionExecuted = true;
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown event action error.';
    logger.error(`Failed to execute Twitch event "${requestedEventKey}": ${errorMessage}`);
    const publicError = 'Could not run the event action.';
    chat.say(getBroadcasterUsername(), publicError);
    endpointError = { message: publicError };
  }

  const eventCommandMatch = /^\{\s*command\s*=\s*\(\s*!([a-z0-9]+)(?:\s+[\s\S]*?)?\s*\)\s*\}$/i.exec(action.trim());
  await sendEventCommandExecuted({
    command: actionExecuted && eventCommandMatch
      ? `!${eventCommandMatch[1].toLowerCase()}`
      : null,
    source: 'event',
    data: event,
    response: responses.join(' | '),
    event: {
      key: requestedEventKey,
      sourceType: isPowerUp ? 'powerup' : 'eventsub',
      twitchSource: source,
      action,
      username,
      message,
      ...(messageId ? { messageId } : {}),
    },
    ...(endpointResponse === undefined ? {} : { endpointResponse }),
    ...(endpointError === undefined ? {} : { endpointError }),
  });
};

export default executeTwitchEvent;
