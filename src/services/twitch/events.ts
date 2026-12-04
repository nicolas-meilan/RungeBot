import WebSocket from 'ws';
import axios from 'axios';

import logger from '../../utils/logger';
import { getBroadcastTokens } from './auth';
import { BASE_URL } from '../../configuration/constants';
import executeTwitchEvent from '../../actions/eventActions';
import TwitchChatService from './TwitchChatService';
import { TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE } from '../../configuration/chatEvents';
import { getAppConfig } from '../../config/appConfig';
import { TwitchEvent } from '../../domain/twitchEvent';
import { ChannelContext } from '../../domain/channel';
import { toTwitchEvent } from './eventSubMapper';

export type EventCallback = (principalData?: string, extraData?: any) => void;

const RECONNECTION_TIME = 10000; // 10 seconds
const RECONNECTION_RETRIES = 3;
let reconnectionCurrentRetries = 0;
const processedMessageIds = new Set<string>();
const processedMessageOrder: string[] = [];

const REGISTER_EVENT_SUBSCRIPTION_URL = `${BASE_URL}/helix/eventsub/subscriptions`;
const LIST_EVENT_SUBSCRIPTIONS_URL = `${BASE_URL}/helix/eventsub/subscriptions`;
const WEB_SOCKET_URL = 'wss://eventsub.wss.twitch.tv/ws';

const EVENT_SUB_SUBSCRIPTIONS: {
  type: string;
  version: string;
}[] = [{
  type: 'channel.follow',
  version: '2',
}, {
  type: 'channel.subscribe',
  version: '1',
}, {
  type: 'channel.subscription.gift',
  version: '1',
}, {
  type: 'channel.cheer',
  version: '1',
}, {
  type: 'channel.channel_points_custom_reward_redemption.add',
  version: '1',
}, {
  type: 'channel.raid',
  version: '1',
}, {
  type: 'channel.update',
  version: '2',
}, {
  type: 'stream.online',
  version: '1',
}, {
  type: 'stream.offline',
  version: '1',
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

  const body = {
    type: '',
    version: '',
    condition: {
      to_broadcaster_user_id: broadcasterTwitchId,
      broadcaster_user_id: broadcasterTwitchId,
      moderator_user_id: broadcasterTwitchId,
    },
    transport: {
      method: 'websocket',
      session_id: sessionId
    },
  };

  await Promise.all(EVENT_SUB_SUBSCRIPTIONS.map(async (eventSub) => {
    try {
      await axios.post(REGISTER_EVENT_SUBSCRIPTION_URL, {
        ...body,
        type: eventSub.type,
        version: eventSub.version,
      }, { headers });
    } catch {
      logger.error(`Error on register ${eventSub.type} websocket, try to add bot user as moderator`);
    }
  }));
};

const connectToEvents = async (channel: ChannelContext) => {
  try {
    const runHandler = async (twitchEvent: TwitchEvent): Promise<void> => {
      if (!TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE[twitchEvent.type]) return;

      logger.info(`Received Twitch event ${twitchEvent.type}.`);
      await executeTwitchEvent({ chat: TwitchChatService.chat, channel, event: twitchEvent });
    };

    const token = await getBroadcastTokens(channel.repos, { avoidLogin: true });
    if (!token) return;

    await deleteExistingSubscriptions(token.access_token, channel.broadcaster.twitchId);
    const ws = new WebSocket(WEB_SOCKET_URL);

    ws.on('open', () => {
      logger.info('Twitch websocket connected');
    });

    ws.on('message', async (message) => {
      try {
        reconnectionCurrentRetries = 0;
        const data = JSON.parse(message.toString());

        if (data.type === 'PING') ws.send(JSON.stringify({ type: 'PONG' }));

        if (data.metadata && data.metadata.message_type === 'session_welcome') {
          const sessionId = data.payload.session.id;
          logger.info('Session ID received:', sessionId);

          await registerEventSubSubscriptions(token.access_token, sessionId, channel.broadcaster.twitchId);
        }

        if (data.metadata?.message_type !== 'notification') return;

        const messageId = typeof data.metadata.message_id === 'string'
          ? data.metadata.message_id
          : undefined;
        if (messageId) {
          if (processedMessageIds.has(messageId)) return;
          processedMessageIds.add(messageId);
          processedMessageOrder.push(messageId);
          if (processedMessageOrder.length > 1_000) {
            const oldestMessageId = processedMessageOrder.shift();
            if (oldestMessageId) processedMessageIds.delete(oldestMessageId);
          }
        }

        await runHandler(toTwitchEvent(data.payload?.subscription?.type, data.payload?.event, messageId));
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

      eventsReconnection(channel);
    });
  } catch {
    eventsReconnection(channel);
  }
};

const eventsReconnection = (channel: ChannelContext) => {
  setTimeout(() => {
    if (reconnectionCurrentRetries >= RECONNECTION_RETRIES) {
      logger.error('Error connecting websocket');
      return;
    }

    logger.info('Reconnecting websocket...');
    connectToEvents(channel);
    reconnectionCurrentRetries += 1;
  }, RECONNECTION_TIME);
};

export default connectToEvents;
