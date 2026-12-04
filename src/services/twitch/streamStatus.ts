import axios from 'axios';
import logger from '../../utils/logger';
import { BASE_URL } from '../../configuration/constants';
import { getBroadcastTokens, getBotTokens } from './auth';
import { getAppConfig } from '../../config/appConfig';
import { ChannelContext } from '../../domain/channel';

/** Asks Twitch whether the channel is live and stores the answer in channel.stream. Returns undefined without broadcaster tokens. */
export const fetchStreamOnline = async (channel: ChannelContext): Promise<boolean | undefined> => {
  const tokens = await getBroadcastTokens(channel.repos, { avoidLogin: true });

  if (!tokens) return undefined;

  logger.info('Validating stream status...');

  try {
    const response = await axios.get<{
      data: { started_at: string }[];
    }>(`${BASE_URL}/helix/streams?user_id=${encodeURIComponent(channel.broadcaster.twitchId)}`, {
      headers: {
        'Client-ID': getAppConfig().twitch.clientId,
        'Authorization': `Bearer ${tokens.access_token}`,
      },
    });

    channel.stream.isOnline = !!response.data.data.length;

    return channel.stream.isOnline;
  } catch {
    logger.error('Error validating stream status');
    throw new Error('Error validating stream status');
  }
};

/** Loads both sessions and the stream state at startup. Errors are ignored: the stream stays offline. */
export const initializeStreamStatus = async (channel: ChannelContext): Promise<void> => {
  try {
    await getBroadcastTokens(channel.repos);
    await getBotTokens(channel.repos);
    await fetchStreamOnline(channel);
  } catch {/* empty */}
};
