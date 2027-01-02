import { ChatPort } from '../domain/chat';
import { CHAT_NAME_SOURCE } from '../domain/names';
import { ChannelContext } from '../domain/channel';
import {
  normalizeChatEventKey,
  POWER_UP_CLAIM_EVENT_KEY,
  TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE,
  STREAM_START_EVENT_KEY,
  type ChatEventSourceType,
} from '../configuration/chatEvents';
import { ChatEventActionResult, executeChatEventAction } from '../commandDispatcher';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { twitchEventOverlayTriggers } from '../services/overlayTriggers';
import { CHAT_COMMAND_DATA_KEY, TemplateRuntimeContext } from '../configuration/chatCommandVariables';
import logger from '../utils/logger';
import type { ChatEvent } from '../domain/events';
import { TwitchEvent } from '../domain/twitchEvent';
import type { StreamEvent } from '../domain/streamSummary';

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

/** What happened in Twitch, for the summary of the stream. It never stops the event. */
const countForSummary = async (channel: ChannelContext, source: string, data: Record<string, unknown>): Promise<void> => {
  const streamEvent: StreamEvent | null = source === 'channel.follow' ? { type: 'follow' }
    : source === 'channel.subscribe' ? { type: 'sub' }
      : source === 'channel.raid' ? {
        type: 'raid',
        twitchId: String(data.from_broadcaster_user_id ?? ''),
        name: String(data.from_broadcaster_user_name ?? ''),
        viewers: Number(data.viewers) || 0,
      } : null;
  if (!streamEvent) return;
  try {
    await channel.repos.streamSummary.addEvent(channel.id, streamEvent);
  } catch (error) {
    logger.error('Could not count the event for the stream summary:', error);
  }
};

/** An event does something when it answers in the chat or posts in Discord. */
const isSet = (event: ChatEvent | undefined): boolean => !!(event?.action || event?.discord?.message);

/**
 * Twitch does not say the title and the category with the start of a stream or a raid: they are asked for only
 * when a template names them, of this channel or of the one that raids. Without an answer the event goes on.
 */
const withChannelInfo = async (
  channel: ChannelContext,
  source: string,
  data: TwitchEventData,
  templates: string,
): Promise<TwitchEventData> => {
  const id = source === 'stream.online' ? channel.broadcaster.twitchId
    : source === 'channel.raid' ? String(data.from_broadcaster_user_id ?? '') : '';
  if (!id || !/DATA\.(title|category_name)|\{\s*command\s*=/.test(templates)) return data;
  try {
    const token = await channel.accessTokens.get(channel.broadcaster);
    if (!token) return data;
    const response = await channel.http.request({
      method: 'GET',
      url: `https://api.twitch.tv/helix/channels?broadcaster_id=${encodeURIComponent(id)}`,
      headers: { Authorization: `Bearer ${token}`, 'Client-Id': channel.twitchClientId },
      timeoutMs: 5_000,
      maxBytes: 100_000,
    });
    const [info] = (response.data as { data?: Array<{ title?: string; game_name?: string }> })?.data ?? [];
    if (response.status !== 200 || !info) return data;
    return { ...data, ...asEventData({ title: info.title ?? '', category_name: info.game_name ?? '' }) };
  } catch {
    logger.info(`Could not read the title of the channel for ${source}.`);
    return data;
  }
};

const executeTwitchEvent = async (params: {
  chat: ChatPort;
  channel: ChannelContext;
  event: TwitchEvent;
}): Promise<void> => {
  const { channel } = params;
  const { type: source, messageId } = params.event;
  const event = asEventData(params.event.data);
  const username = sanitizeEventString(params.event.username);
  const message = sanitizeEventString(params.event.message);
  if (source === 'stream.online') {
    channel.stream.isOnline = true;
    channel.stream.startedAt = Date.parse(String(event.started_at ?? '')) || Date.now();
    // A stream keeps the channel active, so the bot does not pause it for inactivity.
    await channel.services.channels.recordActivity(channel.id)
      .catch((error: unknown) => logger.error(`Could not record the activity of ${channel.name}:`, error));
  }
  if (source === 'stream.offline') {
    channel.stream.isOnline = false;
    // The wait of the start of a stream counts from the cut, so coming back does not announce it again.
    await channel.repos.chatEvents.holdEvent(channel.id, 'eventsub', STREAM_START_EVENT_KEY, Date.now())
      .catch((error: unknown) => logger.error('Could not start the wait of the stream start event:', error));
  }
  await countForSummary(channel, source, event);

  const isPowerUp = source === 'channel.channel_points_custom_reward_redemption.add';
  const rewardTitle = sanitizeEventString(params.event.rewardTitle);
  const requestedEventKey = isPowerUp
    ? normalizeChatEventKey(rewardTitle)
    : TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE[source];
  if (!requestedEventKey) return;

  const sourceType = isPowerUp ? 'powerup' : 'eventsub';
  const channelId = channel.id;
  let configuredSource: ChatEventSourceType = sourceType;
  let configuredEvent = await channel.repos.chatEvents.getChatEvent(channelId, sourceType, requestedEventKey);
  if (isPowerUp && !isSet(configuredEvent)) {
    const genericPowerUpEvent = await channel.repos.chatEvents.getChatEvent(channelId, 'eventsub', 'onpowerup');
    if (isSet(genericPowerUpEvent)) {
      configuredEvent = genericPowerUpEvent;
      configuredSource = 'eventsub';
    }
  }

  const claimEvent = isPowerUp
    ? await channel.repos.chatEvents.getChatEvent(channelId, 'eventsub', POWER_UP_CLAIM_EVENT_KEY)
    : undefined;

  // During its wait an event does nothing in the chat nor in Discord; its alert has a wait of its own.
  const mayRun = async (eventSource: ChatEventSourceType, event: ChatEvent | undefined): Promise<boolean> => (
    isSet(event) && (!event!.cooldownSeconds || await channel.repos.chatEvents.claimEventRun(channelId, eventSource, event!.eventKey, Date.now()))
  );

  const responses: string[] = [];
  const chat = observeChat(params.chat, responses);

  const action = configuredEvent?.action || '';
  const discord = configuredEvent?.discord;
  const runtimeContext: TemplateRuntimeContext = {
    [CHAT_COMMAND_DATA_KEY]: await withChannelInfo(channel, source, event, `${action} ${discord?.message ?? ''} ${claimEvent?.action ?? ''} ${claimEvent?.discord?.message ?? ''}`),
    EVENT_NAME: requestedEventKey,
    EVENT_TYPE: source,
    STREAM_IS_ONLINE: channel.stream.isOnline,
    BROADCASTER: channel.broadcaster.twitchUsername,
    USER: {
      username,
      displayName: username,
    },
    MESSAGE: message,
    VALUE: message || username,
  };
  let endpointResponse: unknown;
  let endpointError: unknown;
  let sideOutput: Pick<ChatEventActionResult, 'silentResponse' | 'delayedResponses'> = {};
  let actionExecuted = false;

  if (await mayRun('eventsub', claimEvent)) {
    try {
      await executeChatEventAction({
        chat,
        channel,
        action: claimEvent!.action,
        discord: claimEvent!.discord,
        runtimeContext,
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown event action error.';
      logger.error(`Failed to execute Twitch event "${POWER_UP_CLAIM_EVENT_KEY}": ${errorMessage}`);
    }
  }

  try {
    if (await mayRun(configuredSource, configuredEvent)) {
      const result = await executeChatEventAction({
        chat,
        channel,
        action,
        discord,
        runtimeContext,
      });
      endpointResponse = result.endpointResponse;
      endpointError = result.endpointError;
      sideOutput = { silentResponse: result.silentResponse, delayedResponses: result.delayedResponses };
      actionExecuted = true;
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown event action error.';
    logger.error(`Failed to execute Twitch event "${requestedEventKey}": ${errorMessage}`);
    const publicError = 'Could not run the event action.';
    chat.say(channel.name, publicError);
    endpointError = { message: publicError };
  }

  const eventCommandMatch = new RegExp(`^\\{\\s*command\\s*=\\s*\\(\\s*!(${CHAT_NAME_SOURCE})(?:\\s+[\\s\\S]*?)?\\s*\\)\\s*\\}$`, 'i').exec(action.trim());
  const executedCommand = eventCommandMatch ? `!${eventCommandMatch[1]!.toLowerCase()}` : undefined;
  await channel.overlay.commandExecuted({
    command: actionExecuted ? executedCommand ?? null : null,
    // Only the event's own triggers: a command it calls fires its trigger only through {withevent=(...)}.
    overlayTriggers: twitchEventOverlayTriggers(sourceType, requestedEventKey),
    source: 'event',
    data: event,
    user: {
      id: typeof event.user_id === 'string' ? event.user_id : '',
      username,
      displayName: username,
    },
    commandValue: message || username,
    response: responses.join(' | '),
    ...(sideOutput.silentResponse === undefined ? {} : { silentResponse: sideOutput.silentResponse }),
    ...(sideOutput.delayedResponses === undefined ? {} : { delayedResponses: sideOutput.delayedResponses }),
    event: {
      key: requestedEventKey,
      sourceType,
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
