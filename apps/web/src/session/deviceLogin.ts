import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import {
  deviceLoginStartSchema, deviceLoginStateSchema, type DeviceLoginRequest, type DeviceLoginState,
} from '@runge-bot/contracts/deviceLogin';
import { apiRequest, isApiError } from '../api/apiClient';
import { getAccountLoginUrl, LOGIN_ERROR_PARAM, type AccountLogin } from '../setup/setup';
import { getLoginUrl } from './session';

/** A Twitch login the panel starts: its own (also the broadcaster's), or the login of an account that runs a channel. */
export type LoginTarget = { kind: 'panel'; returnTo: string } | ({ kind: 'account' } & AccountLogin);

/** In a browser, the server route that sends it to Twitch and back to `returnTo`. */
export const loginUrlOf = (target: LoginTarget): string => (
  target.kind === 'panel' ? getLoginUrl(target.returnTo) : getAccountLoginUrl(target)
);

/** What the server needs to start a login with a code. */
export const deviceLoginRequestOf = (target: LoginTarget): DeviceLoginRequest => (
  target.kind === 'panel'
    ? { kind: 'panel' }
    : { kind: 'account', role: target.role, username: target.username, ...(target.channel ? { channel: target.channel } : {}) }
);

/** `returnTo` without the reason of an earlier failed login: where the panel goes once a login ends well. */
export const returnPathOf = (returnTo: string): string => {
  const url = new URL(returnTo, window.location.origin);
  url.searchParams.delete(LOGIN_ERROR_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
};

/**
 * Whether the account that has to authorize is another one than the person's (a bot that is not the broadcaster):
 * their browser is probably signed in to Twitch as themselves.
 */
export const isOtherAccount = (target: LoginTarget): boolean => (
  target.kind === 'account' && target.role === 'bot' && target.username.toLowerCase() !== target.channel?.toLowerCase()
);

/** How often the panel asks the server whether the code was authorized (the server asks Twitch at Twitch's pace). */
export const DEVICE_LOGIN_POLL_MS = 2_000;

export type DeviceLoginView =
  | { phase: 'starting' }
  | { phase: 'pending'; state: Extract<DeviceLoginState, { status: 'pending' }> }
  | { phase: 'done'; account: string }
  | { phase: 'failed'; error: string };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * A login with a code, from the moment the hook mounts: it asks the server for the code, then asks every few seconds
 * whether the person authorized it. Unmounting, or `retry`, gives it up. `onDone` runs once it ended well.
 */
export const useDeviceLogin = (target: LoginTarget, onDone: (account: string) => void) => {
  const [view, setView] = useState<DeviceLoginView>({ phase: 'starting' });
  const [attempt, setAttempt] = useState(0);
  const request = JSON.stringify(deviceLoginRequestOf(target));
  const done = useEffectEvent((account: string) => onDone(account));

  useEffect(() => {
    let active = true;
    let id: string | undefined;
    let ended = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = (next: DeviceLoginView) => {
      ended = true;
      setView(next);
      if (next.phase === 'done') done(next.account);
    };
    const poll = async () => {
      try {
        const state = await apiRequest(`/auth/twitch/device/${id}`, deviceLoginStateSchema);
        if (!active) return;
        if (state.status === 'pending') {
          setView({ phase: 'pending', state });
          timer = setTimeout(() => { void poll(); }, DEVICE_LOGIN_POLL_MS);
        } else if (state.status === 'done') {
          end({ phase: 'done', account: state.account });
        } else {
          end({ phase: 'failed', error: state.error });
        }
      } catch (error) {
        if (!active) return;
        // Unknown: it expired or was given up. Anything else (the connection) does not end it.
        if (isApiError(error, 404)) end({ phase: 'failed', error: messageOf(error) });
        else timer = setTimeout(() => { void poll(); }, DEVICE_LOGIN_POLL_MS);
      }
    };
    apiRequest('/auth/twitch/device', deviceLoginStartSchema, { method: 'POST', body: JSON.parse(request) }).then((started) => {
      id = started.id;
      if (!active) {
        void apiRequest(`/auth/twitch/device/${started.id}`, undefined, { method: 'DELETE' }).catch(() => undefined);
        return;
      }
      setView({ phase: 'pending', state: started.state });
      timer = setTimeout(() => { void poll(); }, DEVICE_LOGIN_POLL_MS);
    }, (error: unknown) => {
      if (active) end({ phase: 'failed', error: messageOf(error) });
    });
    return () => {
      active = false;
      clearTimeout(timer);
      if (id && !ended) void apiRequest(`/auth/twitch/device/${id}`, undefined, { method: 'DELETE' }).catch(() => undefined);
    };
  }, [request, attempt]);

  const retry = useCallback(() => {
    setView({ phase: 'starting' });
    setAttempt((value) => value + 1);
  }, []);
  return { view, retry };
};
