import tmi from 'tmi.js';

import Stream from '../Stream';
import {
  getChatEvent,
} from '../db/chatEvents';
import { getConfiguredChatCommandOwnerTwitchId } from '../db/chatCommands';
import {
  normalizeChatEventKey,
  TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE,
} from '../configuration/chatEvents';
import {
  TWITCH_LOTTERY,
  TWITCH_POWER_UP_TTS,
  TWITCH_POWER_UP_USER_SACRIFICE,
  TWITCH_POWER_UP_VIP_REQUEST,
} from '../configuration/botEvents';
import {
  REWARD_CLAIMED,
  STRING_PARAM,
} from '../configuration/chat';
import { executeChatEventAction } from '../commandDispatcher';
import { sendEventCommandExecuted, sendEventTTS } from '../services/botEvents';
import { delay } from '../utils/system';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import {
  CHAT_COMMAND_DATA_KEY,
  CHAT_EVENT_DATA_ARGUMENT_PATTERN,
} from '../configuration/chatCommandContext';
import logger from '../utils/logger';
import { joinLottery, twoWeeksVipRequest, userSacrifice } from './powerups';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';
const BITS_TTS_DELAY = 5000;
const MIN_BITS_FOR_TTS = 10;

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

const getString = (event: TwitchEventData, key: string): string => (
  typeof event[key] === 'string' ? event[key] as string : ''
);

const getEventUsername = (event: TwitchEventData): string => (
  getString(event, 'user_name')
  || getString(event, 'from_broadcaster_user_name')
  || getString(event, 'broadcaster_user_name')
);

const getEventMessage = (event: TwitchEventData): string => (
  getString(event, 'user_input') || getString(event, 'message')
);

const observeChat = (chat: tmi.Client, responses: string[]): tmi.Client => new Proxy(chat, {
  get(target, property) {
    if (property === 'say') {
      return (...args: Parameters<tmi.Client['say']>) => {
        if (typeof args[1] === 'string') responses.push(args[1]);
        return target.say(...args);
      };
    }
    const propertyValue = Reflect.get(target, property, target);
    return typeof propertyValue === 'function' ? propertyValue.bind(target) : propertyValue;
  },
});

const runNativePowerUpAction = async (
  chat: tmi.Client,
  event: TwitchEventData,
  rewardTitle: string,
): Promise<boolean> => {
  const normalizedTitle = normalizeChatEventKey(rewardTitle);
  const username = getEventUsername(event);
  if (normalizedTitle === normalizeChatEventKey(TWITCH_POWER_UP_VIP_REQUEST)) {
    await twoWeeksVipRequest(chat, username);
    return true;
  }
  if (normalizedTitle === normalizeChatEventKey(TWITCH_POWER_UP_TTS)) {
    const userInput = getString(event, 'user_input').trim();
    if (userInput) await sendEventTTS(userInput, username);
    return true;
  }
  if (normalizedTitle === normalizeChatEventKey(TWITCH_POWER_UP_USER_SACRIFICE)) {
    const userId = getString(event, 'user_id');
    if (userId && username) await userSacrifice(chat, userId, username);
    return true;
  }
  if (normalizedTitle === normalizeChatEventKey(TWITCH_LOTTERY)) {
    if (username) await joinLottery(chat, username);
    return true;
  }
  return false;
};

const executeTwitchEvent = async (params: {
  chat: tmi.Client;
  subscriptionType: string;
  event?: unknown;
  messageId?: string;
}): Promise<void> => {
  const source = params.subscriptionType.trim().toLowerCase();
  const event = asEventData(params.event);
  if (source === 'stream.online') Stream.shared.isOnline = true;
  if (source === 'stream.offline') Stream.shared.isOnline = false;

  const isPowerUp = source === 'channel.channel_points_custom_reward_redemption.add';
  const reward = event.reward && typeof event.reward === 'object'
    ? event.reward as Record<string, unknown>
    : {};
  const rewardTitle = typeof reward.title === 'string' ? reward.title.trim() : '';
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

  const responses: string[] = [];
  const chat = observeChat(params.chat, responses);
  if (isPowerUp) {
    const userName = getEventUsername(event);
    const rewardMessage = REWARD_CLAIMED
      .replace(`${STRING_PARAM}1`, userName)
      .replace(`${STRING_PARAM}2`, rewardTitle);
    chat.say(BROADCAST_USERNAME, sanitizeEventText(rewardMessage));
  }

  const nativePowerUpTitle = isPowerUp ? rewardTitle : '';
  const isVipRequest = isPowerUp
    && normalizeChatEventKey(nativePowerUpTitle) === normalizeChatEventKey(TWITCH_POWER_UP_VIP_REQUEST);
  const action = configuredEvent?.action || '';
  const runtimeContext = {
    [CHAT_COMMAND_DATA_KEY]: event,
    EVENT_NAME: requestedEventKey,
    EVENT_TYPE: source,
    STREAM_IS_ONLINE: Stream.shared.isOnline,
    USERNAME: getEventUsername(event),
    DISPLAY_NAME: getEventUsername(event),
    MESSAGE: getEventMessage(event),
    VALUE: getString(event, 'user_input')
      || getString(event, 'message')
      || getEventUsername(event),
  };
  let endpointResponse: unknown;
  let endpointError: unknown;
  let reportedAction = action;
  let actionExecuted = false;

  try {
    if (action) {
      const result = await executeChatEventAction({
        chat,
        channel: BROADCAST_USERNAME,
        action,
        runtimeContext,
      });
      endpointResponse = result.endpointResponse;
      endpointError = result.endpointError;
      actionExecuted = true;
    } else if (isPowerUp) {
      const handledNatively = await runNativePowerUpAction(chat, event, rewardTitle);
      if (handledNatively) {
        reportedAction = 'native';
        actionExecuted = true;
      }
    }

    if (
      !isPowerUp
      && source === 'channel.cheer'
      && getString(event, 'message').trim()
      && Number(event.bits) >= MIN_BITS_FOR_TTS
    ) {
      await delay(BITS_TTS_DELAY);
      await sendEventTTS(getString(event, 'message').trim(), getEventUsername(event));
      reportedAction = action ? `${action} + native:tts` : 'native:tts';
      actionExecuted = true;
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown event action error.';
    logger.error(`Failed to execute Twitch event "${requestedEventKey}": ${errorMessage}`);
    const publicError = 'No pude ejecutar la acción del evento.';
    chat.say(BROADCAST_USERNAME, publicError);
    endpointError = { message: publicError };
  }

  const eventCommandMatch = new RegExp(
    `^!?([a-z0-9]+)(?:\\s+${CHAT_EVENT_DATA_ARGUMENT_PATTERN})?$`,
    'i',
  ).exec(action);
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
      action: reportedAction,
      username: getEventUsername(event),
      message: getEventMessage(event),
      ...(params.messageId ? { messageId: params.messageId } : {}),
    },
    ...(endpointResponse === undefined ? {} : { endpointResponse }),
    ...(endpointError === undefined ? {} : { endpointError }),
  });
};

export default executeTwitchEvent;
