import type http from 'http';
import type { TwitchUser } from '@twitch-bot/core/domain/accounts';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import logger from '@twitch-bot/core/utils/logger';
import { getAppConfig } from '@twitch-bot/config/appConfig';
import { createAccountTokenStore } from '@twitch-bot/twitch/auth';
import { openBrowser } from '@twitch-bot/twitch/browser';
import {
  BeginLoginResult, LoginFlow, LoginRequest, LoginResult, LoginStatus,
} from '@twitch-bot/twitch/loginFlow';
import { closeServer, startLoginCallbackServer } from '@twitch-bot/twitch/loginPages';

const LOCAL_ENVIRONMENT = 'local';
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

/** Opens the login page in the browser, or prints it when the environment is not local. */
const presentLoginUrl = (username: string, url: string): void => {
  const { environment } = getAppConfig();
  if (!environment || environment === LOCAL_ENVIRONMENT) {
    logger.info(`Log in to Twitch as ${username} in the browser...`);
    openBrowser(url);
    return;
  }
  logger.info(`Please open the following URL in your browser and log in as ${username}:`);
  logger.info(url);
};

const serverUrl = (): string => `http://127.0.0.1:${getAppConfig().server.port}`;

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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  }));
  if (started.status === 'ready') {
    logger.info(`${request.username} is already logged in.`);
    return started;
  }
  presentLoginUrl(request.username, started.url);
  for (;;) {
    await sleep(LOGIN_POLL_INTERVAL_MS);
    const response = await fetch(`${serverUrl()}/auth/twitch/logins/${encodeURIComponent(started.id)}`);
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
