import type http from 'http';
import type { TwitchUser } from '@runge-bot/core/domain/accounts';
import type { Repositories } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { getLocalScriptProof, LOCAL_SCRIPT_HEADER } from '@runge-bot/config/publicServer';
import { createAccountTokenStore } from '@runge-bot/twitch/auth';
import {
  BeginLoginResult, LoginFlow, LoginRequest, LoginResult, LoginStatus,
} from '@runge-bot/twitch/loginFlow';
import { closeServer, startLoginCallbackServer } from '@runge-bot/twitch/loginPages';

const HEALTH_TIMEOUT_MS = 2000;
/** How often a script asks the running server whether its login finished. */
export const LOGIN_POLL_INTERVAL_MS = 500;

/** Logs accounts in for a script, through the running server or a callback server of its own. */
export interface LoginSession {
  /** Logs a broadcaster in when needed and creates their channel. */
  ensureBroadcaster: (username: string) => Promise<LoginResult>;
  /** Logs the bot of a broadcaster's channel in when needed and assigns it to the channel. */
  ensureBot: (broadcaster: TwitchUser, username: string) => Promise<LoginResult>;
  /** Whether the logins go through the running server, which starts a ready channel by itself. */
  readonly throughServer: boolean;
  close: () => Promise<void>;
}

/** Prints the login page: whoever runs a script is at the terminal and opens it. */
const presentLoginUrl = (username: string, url: string): void => {
  logger.info(`Open this URL in your browser and log in to Twitch as ${username}:`);
  logger.info(url);
};

const serverUrl = (): string => `http://127.0.0.1:${getAppConfig().server.port}`;

/** What tells the server that a request comes from a script of this installation. */
const scriptHeaders = (): Record<string, string> => ({ [LOCAL_SCRIPT_HEADER]: getLocalScriptProof() });

/** Whether this project's server answers on PORT. */
const isServerRunning = async (): Promise<boolean> => {
  try {
    const response = await fetch(`${serverUrl()}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    return response.ok && ((await response.json()) as { status?: string }).status === 'ok';
  } catch {
    return false;
  }
};

const readJson = async <T>(response: Response): Promise<T> => {
  const body = await response.json().catch(() => undefined) as (T & { message?: unknown }) | undefined;
  if (!response.ok) {
    const message = typeof body?.message === 'string' ? body.message : `The server answered ${response.status}.`;
    throw new Error(message);
  }
  return body as T;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Logins through the running server: it stores the tokens and starts the channel when it is ready. */
const loginThroughServer = async (request: LoginRequest): Promise<LoginResult> => {
  const started = await readJson<BeginLoginResult>(await fetch(`${serverUrl()}/auth/twitch/logins`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...scriptHeaders() },
    body: JSON.stringify(request),
  }));
  if (started.status === 'ready') {
    logger.info(`${request.username} is already logged in.`);
    return started;
  }
  presentLoginUrl(request.username, started.url);
  for (;;) {
    await sleep(LOGIN_POLL_INTERVAL_MS);
    const response = await fetch(`${serverUrl()}/auth/twitch/logins/${encodeURIComponent(started.id)}`, { headers: scriptHeaders() });
    if (response.status === 404) throw new Error(`The login of ${request.username} expired. Start it again.`);
    const status = await readJson<LoginStatus>(response);
    if (status.status === 'done') return status;
    if (status.status === 'failed') throw new Error(status.error);
  }
};

/** The script's own callback server on PORT, the port of the redirect URI. */
const listenForRedirects = async (flow: LoginFlow): Promise<http.Server> => {
  const { port } = getAppConfig().server;
  try {
    return await startLoginCallbackServer(flow, port);
  } catch (error) {
    if ((error as { code?: string }).code === 'EADDRINUSE') {
      throw new Error(`Port ${port} is taken by another program, so the login redirect cannot be received. Free it or change PORT.`);
    }
    throw error;
  }
};

/**
 * Starts a login session. When the server runs on PORT, it handles the logins (and starts the
 * channel); otherwise the script receives the redirect itself on PORT while a login is pending.
 */
export const openLoginSession = async (repos: Repositories): Promise<LoginSession> => {
  const throughServer = await isServerRunning();
  let callbackServer: http.Server | undefined;
  const flow = throughServer ? undefined : new LoginFlow(repos, createAccountTokenStore(repos));

  const login = async (request: LoginRequest): Promise<LoginResult> => {
    if (!flow) return loginThroughServer(request);
    const started = await flow.begin(request);
    if (started.status === 'ready') return started;
    callbackServer ??= await listenForRedirects(flow);
    presentLoginUrl(request.username, started.url);
    return flow.wait(started.id);
  };

  return {
    throughServer,
    ensureBroadcaster: (username) => login({ role: 'broadcaster', username }),
    ensureBot: (broadcaster, username) => login({ role: 'bot', username, channel: broadcaster.twitchUsername }),
    close: async () => {
      if (callbackServer) await closeServer(callbackServer);
    },
  };
};
