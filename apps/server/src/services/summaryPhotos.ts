import type { StreamSummary } from '@runge-bot/contracts/streamSummary';
import type { AccountTokenStore } from '@runge-bot/twitch/auth';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { fetchAvatarImages } from '@runge-bot/twitch/avatars';

/** The profile pictures of a summary as data URLs, by Twitch ID; none when Twitch cannot be asked. */
export const fetchSummaryPhotos = async (
  repos: Pick<Repositories, 'channels'>, tokens: AccountTokenStore, channelName: string,
  { chatters, winner, requester, raids }: StreamSummary,
): Promise<Record<string, string>> => {
  const ids = [...chatters.map(({ twitchId }) => twitchId), winner?.twitchId, requester?.twitchId, raids?.top.twitchId];
  const bot = await repos.channels.getChannelBot(channelName);
  const accessToken = bot && (await tokens.get(bot))?.access_token;
  return accessToken ? fetchAvatarImages([...new Set(ids.filter((id): id is string => !!id))], accessToken) : {};
};
