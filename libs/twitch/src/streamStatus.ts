import axios from 'axios';
import logger from '@runge-bot/core/utils/logger';
import { BASE_URL } from '@runge-bot/core/configuration/constants';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { ChannelContext } from '@runge-bot/core/domain/channel';

const REQUEST_TIMEOUT_MS = 10_000;

/** Asks Twitch whether the channel is live and stores the answer in channel.stream. Returns undefined without broadcaster tokens. */
export const fetchStreamOnline = async (channel: ChannelContext): Promise<boolean | undefined> => {
  const accessToken = await channel.accessTokens.get(channel.broadcaster);

  if (!accessToken) return undefined;

  logger.info('Validating stream status...');

  try {
    const response = await axios.get<{
      data: { started_at: string }[];
    }>(`${BASE_URL}/helix/streams?user_id=${encodeURIComponent(channel.broadcaster.twitchId)}`, {
      headers: {
        'Client-ID': getAppConfig().twitch.clientId,
        'Authorization': `Bearer ${accessToken}`,
      },
      timeout: REQUEST_TIMEOUT_MS,
    });

    const [live] = response.data.data;
    channel.stream.isOnline = !!live;
    if (live) channel.stream.startedAt = Date.parse(live.started_at) || undefined;

    return channel.stream.isOnline;
  } catch {
    logger.error('Error validating stream status');
    throw new Error('Error validating stream status');
  }
};

/** Loads the stream state at startup. Errors are ignored: the stream stays offline until stream.online arrives. */
export const initializeStreamStatus = async (channel: ChannelContext): Promise<void> => {
  try {
    await fetchStreamOnline(channel);
  } catch {/* empty */}
};
