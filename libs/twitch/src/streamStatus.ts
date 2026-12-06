import axios from 'axios';
import logger from '@twitch-bot/core/utils/logger';
import { BASE_URL } from '@twitch-bot/core/configuration/constants';
import { getAppConfig } from '@twitch-bot/config/appConfig';
import { ChannelContext } from '@twitch-bot/core/domain/channel';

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
    });

    channel.stream.isOnline = !!response.data.data.length;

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
