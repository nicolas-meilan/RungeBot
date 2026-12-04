import { normalizeTwitchUsername } from '../utils/twitchUsername';

/**
 * The broadcaster whose OAuth login this process runs, set once from the command line by start.ts or a script.
 * Only the login flow (auth.ts, tokensdb.ts) and the CLI scripts read it; the core receives a ChannelContext.
 * Temporary: A9 in docs/ROADMAP.md passes the broadcaster to the login explicitly and removes it.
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
