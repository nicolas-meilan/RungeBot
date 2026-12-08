import WebSocket from 'ws';
import axios from 'axios';

import logger from '@runge-bot/core/utils/logger';
import { BASE_URL } from '@runge-bot/core/configuration/constants';
import executeTwitchEvent from '@runge-bot/core/actions/eventActions';
import { TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE } from '@runge-bot/core/configuration/chatEvents';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { TwitchEvent } from '@runge-bot/core/domain/twitchEvent';
import { ChannelContext } from '@runge-bot/core/domain/channel';
import { ChatPort } from '@runge-bot/core/domain/chat';
import { toTwitchEvent } from './eventSubMapper';

export type EventCallback = (principalData?: string, extraData?: any) => void;

const RECONNECTION_TIME = 10000; // 10 seconds
const RECONNECTION_RETRIES = 3;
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

const EVENT_SUB_SUBSCRIPTIONS: {
  type: string;
  version: string;
  condition: EventSubCondition;
}[] = [{
  type: 'channel.follow',
  version: '2',
  condition: followCondition,
}, {
  type: 'channel.subscribe',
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
      });
      logger.info(`Deleted subscription with ID: ${sub.id}`);
    }
  } catch {
    logger.error('Error deleting existing subscriptions');
  }
};

const registerEventSubSubscriptions = async (accessToken: string, sessionId: string, broadcasterTwitchId: string) => {
  const headers = {
    'Client-ID': getAppConfig().twitch.clientId,
    'Authorization': `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  await Promise.all(EVENT_SUB_SUBSCRIPTIONS.map(async (eventSub) => {
    try {
      await axios.post(REGISTER_EVENT_SUBSCRIPTION_URL, {
        type: eventSub.type,
        version: eventSub.version,
        condition: eventSub.condition(broadcasterTwitchId),
        transport: {
          method: 'websocket',
          session_id: sessionId,
        },
      }, { headers });
    } catch (error) {
      logger.error(`Failed to register Twitch EventSub ${eventSub.type}: ${subscriptionErrorMessage(error)}`);
    }
  }));
};

/**
 * The EventSub WebSocket of one channel: it subscribes with the broadcaster's token, runs each
 * notification once (deduplicated by message id), and reconnects up to three times in a row.
 */
export class EventSubConnection {
  private reconnectionCurrentRetries = 0;
  private readonly processedMessageIds = new Set<string>();
  private readonly processedMessageOrder: string[] = [];
  private socket?: WebSocket;
  private reconnectionTimeout?: ReturnType<typeof setTimeout>;
  private stopped = false;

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
    if (this.reconnectionTimeout) clearTimeout(this.reconnectionTimeout);
    this.reconnectionTimeout = undefined;
    const socket = this.socket;
    this.socket = undefined;
    if (socket) {
      socket.removeAllListeners();
      socket.close();
    }
  }

  private async runHandler(twitchEvent: TwitchEvent): Promise<void> {
    if (!TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE[twitchEvent.type]) return;

    logger.info(`Received Twitch event ${twitchEvent.type}.`);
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
      const ws = new WebSocket(WEB_SOCKET_URL);
      this.socket = ws;

      ws.on('open', () => {
        logger.info('Twitch websocket connected');
      });

      ws.on('message', async (message) => {
        try {
          this.reconnectionCurrentRetries = 0;
          const data = JSON.parse(message.toString());

          if (data.type === 'PING') ws.send(JSON.stringify({ type: 'PONG' }));

          if (data.metadata && data.metadata.message_type === 'session_welcome') {
            const sessionId = data.payload.session.id;
            logger.info('Session ID received:', sessionId);

            await registerEventSubSubscriptions(accessToken, sessionId, channel.broadcaster.twitchId);
          }

          if (data.metadata?.message_type !== 'notification') return;

          const messageId = typeof data.metadata.message_id === 'string'
            ? data.metadata.message_id
            : undefined;
          if (messageId && !this.markProcessed(messageId)) return;

          await this.runHandler(toTwitchEvent(data.payload?.subscription?.type, data.payload?.event, messageId));
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Unknown websocket processing error.';
          logger.error(`Error processing Twitch websocket message: ${errorMessage}`);
        }
      });

      ws.on('error', () => {
        logger.error('Error in webSocket');
      });

      ws.on('close', async (code) => {
        if (code === 4004) logger.error('Token expired');

        this.scheduleReconnection();
      });
    } catch {
      this.scheduleReconnection();
    }
  }

  private scheduleReconnection(): void {
    if (this.stopped) return;
    this.reconnectionTimeout = setTimeout(() => {
      this.reconnectionTimeout = undefined;
      if (this.reconnectionCurrentRetries >= RECONNECTION_RETRIES) {
        logger.error('Error connecting websocket');
        return;
      }

      logger.info('Reconnecting websocket...');
      void this.connect();
      this.reconnectionCurrentRetries += 1;
    }, RECONNECTION_TIME);
  }
}
