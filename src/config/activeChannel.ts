import { normalizeTwitchUsername } from '../utils/twitchUsername';

/**
 * The broadcaster this process serves, set once from the command line by start.ts or a script.
 * Temporary: A5 in docs/ROADMAP.md replaces it with a ChannelContext per channel.
 */
let broadcasterUsername = '';

/** Sets the broadcaster from a username (an optional leading @ is allowed). Throws when it is not a valid Twitch login. */
export const setBroadcasterUsername = (username: string): string => {
  const normalized = normalizeTwitchUsername(username);
  if (!normalized) throw new Error(`"${username}" is not a valid Twitch username.`);
  broadcasterUsername = normalized;
  return normalized;
};

/** The broadcaster's normalized username, exposed to templates as {BROADCASTER}. Empty until it is set. */
export const getBroadcasterUsername = (): string => broadcasterUsername;
