import http from 'http';
import { LOGIN_CALLBACK_PATH } from '@twitch-bot/config/appConfig';
import logger from '@twitch-bot/core/utils/logger';
import { LoginError, LoginFlow, LoginResult } from './loginFlow';

/** An HTML page to answer the browser with. */
export interface LoginPage {
  status: number;
  html: string;
}

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!
));

const page = (status: number, title: string, message: string): LoginPage => ({
  status,
  html: `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>`
    + `<body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></body></html>`,
});

/** What the person sees after a login: who logged in and whether the channel can run. */
export const loginSuccessPage = ({ account, channel, channelReady }: LoginResult): LoginPage => page(
  200,
  'Login complete',
  `${account.twitchUsername} is logged in for the channel ${channel.twitchUsername}.`
    + (channelReady ? ' The channel is ready.' : ' Log in its bot to finish.')
    + ' You can close this window.',
);

/** What the person sees after logging in to the panel without a page to go back to. */
export const panelLoginPage = (login: string): LoginPage => page(200, 'Login complete', `${login} is logged in to the panel. You can close this window.`);

/** What the person reads when a login fails: the reason of a LoginError, or a generic message (the error is logged). */
export const loginErrorMessage = (error: unknown): string => {
  if (error instanceof LoginError) return error.message;
  logger.error('Login failed:', error);
  return 'Something went wrong. Try again.';
};

export const loginErrorPage = (error: unknown): LoginPage => (
  page(error instanceof LoginError ? 400 : 500, 'Login failed', loginErrorMessage(error))
);

export type LoginCallbackQuery = { code?: string; state?: string; error?: string; error_description?: string };

/** Handles the redirect Twitch sends after a login (LOGIN_CALLBACK_PATH). */
export const handleLoginCallback = async (flow: LoginFlow, query: LoginCallbackQuery): Promise<LoginPage> => {
  try {
    if (query.error) {
      throw flow.fail(query.state, query.error_description || query.error);
    }
    return loginSuccessPage(await flow.complete(query.state, query.code));
  } catch (error) {
    return loginErrorPage(error);
  }
};

const firstValue = (params: URLSearchParams, name: string): string | undefined => params.get(name) ?? undefined;

/**
 * A server that only receives login redirects, for scripts that log in while the main server is not
 * running. It listens on PORT, so the redirect URI is the same one the server uses, and only on the
 * loopback address: the redirect comes from a browser on this machine.
 */
export const startLoginCallbackServer = (flow: LoginFlow, port: number): Promise<http.Server> => new Promise((resolve, reject) => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method !== 'GET' || url.pathname !== LOGIN_CALLBACK_PATH) {
      res.writeHead(404).end();
      return;
    }
    const { searchParams } = url;
    void handleLoginCallback(flow, {
      code: firstValue(searchParams, 'code'),
      state: firstValue(searchParams, 'state'),
      error: firstValue(searchParams, 'error'),
      error_description: firstValue(searchParams, 'error_description'),
    }).then(({ status, html }) => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    });
  });
  server.once('error', reject);
  server.listen(port, '127.0.0.1', () => {
    server.off('error', reject);
    resolve(server);
  });
});

export const closeServer = (server: http.Server): Promise<void> => new Promise((resolve) => {
  server.closeAllConnections();
  server.close(() => resolve());
});
