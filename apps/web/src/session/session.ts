import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  accountConsentSchema, accountProfileSchema, sessionSchema, type AccountConsent, type Session,
} from '@runge-bot/contracts/session';
import { apiRequest, isApiError } from '../api/apiClient';
import { SESSION_KEY } from '../api/queryClient';

/** Who is logged in, or null without a session. */
const fetchSession = async (): Promise<Session | null> => {
  try {
    return await apiRequest('/api/session', sessionSchema);
  } catch (error) {
    if (isApiError(error, 401)) return null;
    throw error;
  }
};

/** The channels of a session change rarely (a new channel, a mod added): every screen shares one answer for a while. */
const SESSION_STALE_MS = 5 * 60_000;

/**
 * Who is logged in. While the login shows (no session), coming back to the tab asks again: the
 * person may have logged in from another tab, and this one should not ask them twice.
 */
export const useSession = () => useQuery({
  queryKey: SESSION_KEY,
  queryFn: fetchSession,
  staleTime: SESSION_STALE_MS,
  refetchOnWindowFocus: (query) => (query.state.data === null ? 'always' : false),
});

/** The Twitch login of the panel, coming back to `returnTo` (a path of this site) afterwards. */
export const getLoginUrl = (returnTo: string): string => `/auth/twitch/panel?returnTo=${encodeURIComponent(returnTo)}`;

export const useSetUsername = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (username: string) => apiRequest('/api/session/username', accountProfileSchema, {
      method: 'PUT', body: { username },
    }),
    onSuccess: (profile) => queryClient.setQueryData<Session | null>(SESSION_KEY, (session) => (
      session ? { ...session, user: { ...session.user, ...profile } } : session
    )),
  });
};

/** Puts the account's decision about the terms and its statistics into the session. */
const useSaveConsent = () => {
  const queryClient = useQueryClient();
  return (consent: AccountConsent) => {
    queryClient.setQueryData<Session | null>(SESSION_KEY, (session) => (
      session ? { ...session, user: { ...session.user, ...consent } } : session
    ));
    // Whether the panel sends its usage depends on both.
    void queryClient.invalidateQueries({ queryKey: PANEL_TELEMETRY_KEY });
  };
};

/** Where the panel's telemetry settings are cached. */
export const PANEL_TELEMETRY_KEY = ['panel-telemetry'] as const;

/** Accepts the terms of `version` with the statistics switch shown beside them. */
export const useAcceptTerms = () => {
  const save = useSaveConsent();
  return useMutation({
    mutationFn: (body: { version: string; shareStats: boolean }) => apiRequest('/api/session/terms', accountConsentSchema, { method: 'PUT', body }),
    onSuccess: save,
  });
};

/** Turns the account's statistics on or off. */
export const useSetShareStats = () => {
  const save = useSaveConsent();
  return useMutation({
    mutationFn: (shareStats: boolean) => apiRequest('/api/session/share-stats', accountConsentSchema, { method: 'PUT', body: { shareStats } }),
    onSuccess: save,
  });
};

/**
 * Disconnects the account from the bot (its Twitch login is revoked and its channels stop) and ends
 * every panel session of it, this one included.
 */
export const useDisconnectAccount = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest('/api/session/disconnect', undefined, { method: 'POST' }),
    onSuccess: () => {
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
      queryClient.setQueryData(SESSION_KEY, null);
    },
  });
};

export const useLogout = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest('/api/session/logout', undefined, { method: 'POST' }),
    onSettled: () => {
      // Whatever the answer, nothing of the old session stays on screen.
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
      queryClient.setQueryData(SESSION_KEY, null);
    },
  });
};
