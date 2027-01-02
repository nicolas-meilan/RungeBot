import axios from 'axios';
import logger from '@runge-bot/core/utils/logger';
import { BASE_URL } from '@runge-bot/core/configuration/constants';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { ChannelContext } from '@runge-bot/core/domain/channel';

const REQUEST_TIMEOUT_MS = 10_000;
/** What Helix takes in one request for streams. */
const MAX_STREAMS_PER_REQUEST = 100;

const requestHeaders = (accessToken: string) => ({
  'Client-ID': getAppConfig().twitch.clientId,
  'Authorization': `Bearer ${accessToken}`,
});

const storeStream = (channel: ChannelContext, live: { started_at: string } | undefined): boolean => {
  channel.stream.isOnline = !!live;
  if (live) channel.stream.startedAt = Date.parse(live.started_at) || undefined;
  return channel.stream.isOnline;
};

/** Asks Twitch whether the channel is live and stores the answer in channel.stream. Returns undefined without broadcaster tokens. */
export const fetchStreamOnline = async (channel: ChannelContext): Promise<boolean | undefined> => {
  const accessToken = await channel.accessTokens.get(channel.broadcaster);

  if (!accessToken) return undefined;

  logger.info('Validating stream status...');

  try {
    const response = await axios.get<{
      data: { started_at: string }[];
    }>(`${BASE_URL}/helix/streams?user_id=${encodeURIComponent(channel.broadcaster.twitchId)}`, {
      headers: requestHeaders(accessToken),
      timeout: REQUEST_TIMEOUT_MS,
    });

    return storeStream(channel, response.data.data[0]);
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

/** Any broadcaster's token reads every stream: the first of these channels that works is used. */
const fetchStreams = async (channels: readonly ChannelContext[]): Promise<{ user_id: string; started_at: string }[] | undefined> => {
  const query = new URLSearchParams([['first', String(MAX_STREAMS_PER_REQUEST)], ...channels.map(({ broadcaster }) => ['user_id', broadcaster.twitchId])]);
  for (const channel of channels) {
    try {
      const accessToken = await channel.accessTokens.get(channel.broadcaster);
      if (!accessToken) continue;
      const response = await axios.get<{ data: { user_id: string; started_at: string }[] }>(
        `${BASE_URL}/helix/streams?${query.toString()}`,
        { headers: requestHeaders(accessToken), timeout: REQUEST_TIMEOUT_MS },
      );
      return response.data.data;
    } catch {
      logger.error('Error validating stream status');
    }
  }
  return undefined;
};

/**
 * Like fetchStreamOnline for many channels, asking for up to 100 at once. Returns whether each one is live, without the
 * channels it could not ask about, which keep what they had.
 */
export const fetchStreamsOnline = async (channels: readonly ChannelContext[]): Promise<ReadonlyMap<number, boolean>> => {
  const online = new Map<number, boolean>();
  for (let start = 0; start < channels.length; start += MAX_STREAMS_PER_REQUEST) {
    const batch = channels.slice(start, start + MAX_STREAMS_PER_REQUEST);
    logger.info(`Validating the stream status of ${batch.length} channel(s)...`);
    const streams = await fetchStreams(batch);
    if (!streams) continue;
    for (const channel of batch) {
      online.set(channel.id, storeStream(channel, streams.find(({ user_id }) => user_id === channel.broadcaster.twitchId)));
    }
  }
  return online;
};
