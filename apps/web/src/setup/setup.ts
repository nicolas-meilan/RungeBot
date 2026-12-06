import { useSearch } from '@tanstack/react-router';
import type { PanelChannel, Session } from '@twitch-bot/contracts/session';

/** The query parameter the server adds to `returnTo` when an account login fails. */
export const LOGIN_ERROR_PARAM = 'loginError';

export interface AccountLogin {
  role: 'broadcaster' | 'bot';
  /** The Twitch login of the account that logs in. */
  username: string;
  /** For a bot: the broadcaster whose channel it runs. */
  channel?: string;
  /** The path of the panel the browser comes back to, with `loginError` when it failed. */
  returnTo: string;
}

/** The server's login of an account that runs a channel: it sends the browser to Twitch and back. */
export const getAccountLoginUrl = ({ role, username, channel, returnTo }: AccountLogin): string => {
  const params = new URLSearchParams({ role, username, ...(channel ? { channel } : {}), returnTo });
  return `/auth/twitch/login?${params.toString()}`;
};

/** The channel the session owns, if it has one. */
export const ownChannel = (session: Session): PanelChannel | undefined => (
  session.channels.find((channel) => channel.access === 'broadcaster')
);

/** Why the last account login failed, as the server sent it back. */
export const useLoginError = (): string | undefined => {
  const search: Record<string, unknown> = useSearch({ strict: false });
  const error = search[LOGIN_ERROR_PARAM];
  return typeof error === 'string' && error ? error : undefined;
};
