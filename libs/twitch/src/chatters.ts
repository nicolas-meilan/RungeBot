import axios from 'axios';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { BASE_URL } from '@runge-bot/core/configuration/constants';
import type { AccessTokens, ChannelChatters, Chatter, TwitchAccount } from '@runge-bot/core/domain/channel';
import logger from '@runge-bot/core/utils/logger';
import { CHATTERS_SCOPE } from './auth';

/** Twitch updates its list with a delay anyway. */
const CACHE_MS = 2 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
/** The most Twitch gives at once. */
const PAGE_SIZE = 1000;
/** Enough for any command: a huge chat is read in part. */
const MAX_PAGES = 10;

/** Bots found in many channels: Twitch does not say which accounts are bots. */
export const KNOWN_BOTS = new Set([
  'nightbot', 'streamelements', 'streamlabs', 'moobot', 'fossabot', 'wizebot', 'botrixoficial', 'sery_bot', 'soundalerts',
  'streamlootsbot', 'pokemoncommunitygame', 'kofistreambot', 'own3d', 'tangiabot', 'blerp', 'commanderroot',
]);

interface ChattersPage {
  data: { user_login: string; user_name: string }[];
  pagination?: { cursor?: string };
}

/** Everyone connected to the chat (GET /helix/chat/chatters). The broadcaster asks as its own moderator. */
const fetchChatters = async (broadcaster: TwitchAccount, accessToken: string): Promise<Chatter[]> => {
  const chatters: Chatter[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ broadcaster_id: broadcaster.twitchId, moderator_id: broadcaster.twitchId, first: String(PAGE_SIZE) });
    if (after) params.set('after', after);
    const { data } = await axios.get<ChattersPage>(`${BASE_URL}/helix/chat/chatters?${params.toString()}`, {
      headers: { 'Client-ID': getAppConfig().twitch.clientId, Authorization: `Bearer ${accessToken}` },
      timeout: REQUEST_TIMEOUT_MS,
    });
    chatters.push(...data.data.map(({ user_login: login, user_name: name }) => ({ username: login.toLowerCase(), displayName: name || login })));
    after = data.pagination?.cursor;
    if (!after) break;
  }
  return chatters;
};

/** The chatters of one channel, asked at most every two minutes, and only when a command needs them. */
export const createChatters = ({ broadcaster, bot, accessTokens, now = Date.now }: {
  broadcaster: TwitchAccount;
  bot: TwitchAccount;
  accessTokens: AccessTokens;
  now?: () => number;
}): ChannelChatters => {
  let cached: { chatters: Promise<Chatter[]>; expiresAt: number } | undefined;

  const load = async (): Promise<Chatter[]> => {
    try {
      const accessToken = await accessTokens.get(broadcaster);
      if (!accessToken) return [];
      return (await fetchChatters(broadcaster, accessToken)).filter(({ username }) => (
        !KNOWN_BOTS.has(username) && (username !== bot.twitchUsername || bot.twitchId === broadcaster.twitchId)
      ));
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      logger.error(`Could not read who is in the chat of ${broadcaster.twitchUsername}${status ? ` (error ${status})` : ''}.${
        status === 401 ? ` Its login lacks ${CHATTERS_SCOPE}: the broadcaster has to log out of the panel and log in again.` : ''}`);
      return [];
    }
  };

  return {
    get: () => {
      if (!cached || cached.expiresAt <= now()) cached = { chatters: load(), expiresAt: now() + CACHE_MS };
      return cached.chatters;
    },
  };
};
