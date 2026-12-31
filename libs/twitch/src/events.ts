import axios from 'axios';

import logger from '@runge-bot/core/utils/logger';
import { delay } from '@runge-bot/core/utils/system';
import { BASE_URL } from '@runge-bot/core/configuration/constants';
import executeTwitchEvent from '@runge-bot/core/actions/eventActions';
import { TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE } from '@runge-bot/core/configuration/chatEvents';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { TwitchEvent } from '@runge-bot/core/domain/twitchEvent';
import { ChannelContext } from '@runge-bot/core/domain/channel';
import { ChatPort } from '@runge-bot/core/domain/chat';
import { toTwitchEvent } from './eventSubMapper';
import { EventSubFrame, EventSubSocket } from './eventSubSocket';
import { ReconnectionDelays } from './reconnectionDelays';
import { fetchStreamOnline } from './streamStatus';

export type EventCallback = (principalData?: string, extraData?: any) => void;

/** Waits before asking again for the subscriptions that Twitch could not take. */
const SUBSCRIPTION_RETRY_DELAYS_MS = [2_000, 10_000, 30_000, 60_000];
/** A request on a cut connection may never answer. */
const REQUEST_TIMEOUT_MS = 10_000;
const PROCESSED_MESSAGE_IDS_LIMIT = 1_000;

const REGISTER_EVENT_SUBSCRIPTION_URL = `${BASE_URL}/helix/eventsub/subscriptions`;
const LIST_EVENT_SUBSCRIPTIONS_URL = `${BASE_URL}/helix/eventsub/subscriptions`;
const WEB_SOCKET_URL = 'wss://eventsub.wss.twitch.tv/ws';

type EventSubCondition = (broadcasterTwitchId: string) => Record<string, string>;

const broadcasterCondition: EventSubCondition = (broadcasterTwitchId) => ({ broadcaster_user_id: broadcasterTwitchId });
const followCondition: EventSubCondition = (broadcasterTwitchId) => ({
  broadcaster_user_id: broadcasterTwitchId,
  moderator_user_id: broadcasterTwitchId,
});
const incomingRaidCondition: EventSubCondition = (broadcasterTwitchId) => ({ to_broadcaster_user_id: broadcasterTwitchId });

const subscriptionErrorMessage = (error: unknown): string => {
  if (!axios.isAxiosError(error)) return error instanceof Error ? error.message : 'Unknown error';
  const responseMessage = (error.response?.data as { message?: unknown } | undefined)?.message;
  const detail = typeof responseMessage === 'string' ? responseMessage : error.message;
  return error.response?.status ? `HTTP ${error.response.status}: ${detail}` : detail;
};

/** No answer, a failure of Twitch, or too many requests: asking again may work. */
const isTemporaryError = (error: unknown): boolean => {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  return status === undefined || status === 429 || status >= 500;
};

interface EventSubSubscription {
  type: string;
  version: string;
  condition: EventSubCondition;
}

const EVENT_SUB_SUBSCRIPTIONS: EventSubSubscription[] = [{
  type: 'channel.follow',
  version: '2',
  condition: followCondition,
}, {
  type: 'channel.subscribe',
  version: '1',
  condition: broadcasterCondition,
}, {
  type: 'channel.subscription.message',
  version: '1',
  condition: broadcasterCondition,
}, {
  type: 'channel.subscription.gift',
  version: '1',
  condition: broadcasterCondition,
}, {
  type: 'channel.cheer',
  version: '1',
  condition: broadcasterCondition,
}, {
  type: 'channel.channel_points_custom_reward_redemption.add',
  version: '1',
  condition: broadcasterCondition,
}, {
  type: 'channel.raid',
  version: '1',
  condition: incomingRaidCondition,
}, {
  type: 'channel.update',
  version: '2',
  condition: broadcasterCondition,
}, {
  type: 'stream.online',
  version: '1',
  condition: broadcasterCondition,
}, {
  type: 'stream.offline',
  version: '1',
  condition: broadcasterCondition,
}];

const deleteExistingSubscriptions = async (accessToken: string, broadcasterTwitchId: string) => {
  try {
    const response = await axios.get(LIST_EVENT_SUBSCRIPTIONS_URL, {
      headers: {
        'Client-ID': getAppConfig().twitch.clientId,
        'Authorization': `Bearer ${accessToken}`,
      },
      timeout: REQUEST_TIMEOUT_MS,
    });

    const subscriptions = response.data.data;
    const subscriptionsToDelete = subscriptions.filter(
      (sub: {
        type: string;
        condition: {
          broadcaster_user_id: string;
          moderator_user_id: string;
          to_broadcaster_user_id: string;
        };
      }) =>
        EVENT_SUB_SUBSCRIPTIONS.map(({ type }) => type).includes(sub.type) && (
          sub.condition.broadcaster_user_id === broadcasterTwitchId ||
          sub.condition.moderator_user_id === broadcasterTwitchId ||
          sub.condition.to_broadcaster_user_id === broadcasterTwitchId
        ),
    );

    for (const sub of subscriptionsToDelete) {
      await axios.delete(`${REGISTER_EVENT_SUBSCRIPTION_URL}?id=${sub.id}`, {
        headers: {
          'Client-ID': getAppConfig().twitch.clientId,
          'Authorization': `Bearer ${accessToken}`,
        },
        timeout: REQUEST_TIMEOUT_MS,
      });
      logger.info(`Deleted subscription with ID: ${sub.id}`);
    }
  } catch {
    logger.error('Error deleting existing subscriptions');
  }
};

/** Subscribes the session to each type. Returns the ones that failed but may work if asked again. */
const registerEventSubSubscriptions = async (
  subscriptions: EventSubSubscription[],
  accessToken: string,
  sessionId: string,
  broadcasterTwitchId: string,
): Promise<EventSubSubscription[]> => {
  const headers = {
    'Client-ID': getAppConfig().twitch.clientId,
    'Authorization': `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  const toRetry: EventSubSubscription[] = [];
  await Promise.all(subscriptions.map(async (eventSub) => {
    try {
      await axios.post(REGISTER_EVENT_SUBSCRIPTION_URL, {
        type: eventSub.type,
        version: eventSub.version,
        condition: eventSub.condition(broadcasterTwitchId),
        transport: {
          method: 'websocket',
          session_id: sessionId,
        },
      }, { headers, timeout: REQUEST_TIMEOUT_MS });
    } catch (error) {
      logger.error(`Failed to register Twitch EventSub ${eventSub.type}: ${subscriptionErrorMessage(error)}`);
      if (isTemporaryError(error)) toRetry.push(eventSub);
    }
  }));
  return toRetry;
};

/**
 * The EventSub connection of one channel: it subscribes with the broadcaster's token and runs each
 * notification once (deduplicated by message id). When the connection is lost it opens another one,
 * for as long as it takes, and then asks Twitch again whether the channel is live.
 */
export class EventSubConnection {
  private readonly delays = new ReconnectionDelays();
  private readonly processedMessageIds = new Set<string>();
  private readonly processedMessageOrder: string[] = [];
  private socket?: EventSubSocket;
  /** The socket that replaces the current one at Twitch's request, until Twitch welcomes it. */
  private replacement?: EventSubSocket;
  private reconnectionTimeout?: ReturnType<typeof setTimeout>;
  private stopped = false;
  /** The connection was down: a stream may have started or ended meanwhile. */
  private streamMayHaveChanged = false;
  /** What the last stream.online or stream.offline said. */
  private notifiedOnline?: boolean;

  public constructor(
    private readonly channel: ChannelContext,
    private readonly chat: ChatPort,
  ) {}

  public async start(): Promise<void> {
    this.stopped = false;
    await this.connect();
  }

  /** Closes the socket for good: no more notifications or reconnections. */
  public stop(): void {
    this.stopped = true;
    clearTimeout(this.reconnectionTimeout);
    this.reconnectionTimeout = undefined;
    const sockets = [this.socket, this.replacement];
    this.socket = undefined;
    this.replacement = undefined;
    for (const socket of sockets) socket?.close();
  }

  private async runHandler(twitchEvent: TwitchEvent): Promise<void> {
    if (!TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE[twitchEvent.type]) return;

    logger.info(`Received Twitch event ${twitchEvent.type}.`);
    if (twitchEvent.type === 'stream.online') this.notifiedOnline = true;
    if (twitchEvent.type === 'stream.offline') this.notifiedOnline = false;
    await executeTwitchEvent({ chat: this.chat, channel: this.channel, event: twitchEvent });
  }

  /** Remembers the last thousand message ids. Returns false for one already processed. */
  private markProcessed(messageId: string): boolean {
    if (this.processedMessageIds.has(messageId)) return false;
    this.processedMessageIds.add(messageId);
    this.processedMessageOrder.push(messageId);
    if (this.processedMessageOrder.length > PROCESSED_MESSAGE_IDS_LIMIT) {
      const oldestMessageId = this.processedMessageOrder.shift();
      if (oldestMessageId) this.processedMessageIds.delete(oldestMessageId);
    }
    return true;
  }

  private async connect(): Promise<void> {
    const { channel } = this;
    try {
      const accessToken = await channel.accessTokens.get(channel.broadcaster);
      if (!accessToken || this.stopped) return;

      await deleteExistingSubscriptions(accessToken, channel.broadcaster.twitchId);
      if (this.stopped) return;

      const socket: EventSubSocket = new EventSubSocket(WEB_SOCKET_URL, {
        onFrame: async (frame) => {
          if (frame.metadata?.message_type !== 'session_welcome') return this.handleFrame(socket, frame);
          this.delays.connected();
          await this.subscribe(socket, accessToken, String(frame.payload?.session?.id));
        },
        onLost: () => this.handleLost(socket),
      });
      this.socket = socket;
    } catch {
      this.scheduleReconnection();
    }
  }

  /** Subscribes a new session, asking again for what failed for a moment while the socket is in use. */
  private async subscribe(socket: EventSubSocket, accessToken: string, sessionId: string): Promise<void> {
    logger.info('Session ID received:', sessionId);
    const register = (subscriptions: EventSubSubscription[]) => (
      registerEventSubSubscriptions(subscriptions, accessToken, sessionId, this.channel.broadcaster.twitchId)
    );

    let pending = await register(EVENT_SUB_SUBSCRIPTIONS);
    if (this.streamMayHaveChanged && this.socket === socket) await this.refreshStream();
    for (const wait of SUBSCRIPTION_RETRY_DELAYS_MS) {
      if (!pending.length) return;
      await delay(wait);
      // Lost or replaced: this session ID is no longer the one to use.
      if (this.socket !== socket) return;
      pending = await register(pending);
    }
  }

  /** Reads whether the channel is live. A notification that arrives meanwhile is newer than the answer. */
  private async refreshStream(): Promise<void> {
    this.notifiedOnline = undefined;
    try {
      await fetchStreamOnline(this.channel);
      this.streamMayHaveChanged = false;
    } catch {/* The stream keeps its last known state; fetchStreamOnline logged the error. */}
    if (this.notifiedOnline !== undefined) this.channel.stream.isOnline = this.notifiedOnline;
  }

  private async handleFrame(socket: EventSubSocket, { type, metadata, payload }: EventSubFrame): Promise<void> {
    if (type === 'PING') socket.send({ type: 'PONG' });

    if (metadata?.message_type === 'session_reconnect') {
      const url = payload?.session?.reconnect_url;
      if (typeof url === 'string' && socket === this.socket && !this.replacement) this.replaceSocket(url);
      return;
    }
    if (metadata?.message_type === 'revocation') {
      logger.warn(`Twitch ended the subscription to ${String(payload?.subscription?.type)}: ${String(payload?.subscription?.status)}.`);
      return;
    }
    if (metadata?.message_type !== 'notification') return;

    const messageId = typeof metadata.message_id === 'string' ? metadata.message_id : undefined;
    if (messageId && !this.markProcessed(messageId)) return;

    await this.runHandler(toTwitchEvent(payload?.subscription?.type, payload?.event, messageId));
  }

  /**
   * Twitch is about to close the socket and gives the address of the next one, which keeps the
   * subscriptions. The current one still gets the events until Twitch welcomes the new one.
   */
  private replaceSocket(url: string): void {
    logger.info('Twitch asked to move to another websocket...');
    const replacement: EventSubSocket = new EventSubSocket(url, {
      onFrame: async (frame) => {
        if (frame.metadata?.message_type !== 'session_welcome') return this.handleFrame(replacement, frame);
        if (this.replacement !== replacement) return;
        const previous = this.socket;
        this.socket = replacement;
        this.replacement = undefined;
        previous?.close();
        this.delays.connected();
      },
      onLost: () => this.handleLost(replacement),
    });
    this.replacement = replacement;
  }

  private handleLost(socket: EventSubSocket): void {
    if (this.socket === socket) this.socket = undefined;
    if (this.replacement === socket) this.replacement = undefined;
    // While the other one lives, it takes over or gets lost too.
    if (!this.socket && !this.replacement) this.scheduleReconnection();
  }

  private scheduleReconnection(): void {
    if (this.stopped) return;
    this.streamMayHaveChanged = true;
    const wait = this.delays.next();
    logger.info(`Reconnecting websocket in ${(wait / 1_000).toFixed(1)} seconds...`);
    clearTimeout(this.reconnectionTimeout);
    this.reconnectionTimeout = setTimeout(() => {
      this.reconnectionTimeout = undefined;
      void this.connect();
    }, wait);
  }
}
