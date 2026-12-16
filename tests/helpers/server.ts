import http from 'http';
import { http as mock, HttpResponse } from 'msw';
import type { SetupServer } from 'msw/node';
import { expect, vi } from 'vitest';
import type { RunningApplication, StartApplicationOptions } from '../../apps/server/src/index';
import type { BotSupervisorOptions } from '../../apps/server/src/runtime/botSupervisor';
import type { ChannelStatus } from '@runge-bot/contracts/channels';
import type { ChannelPauseReason } from '@runge-bot/core/domain/accounts';
import { getBootedRepos } from './app';

/** A Twitch account as the mocked Twitch sees it: who a login code belongs to and what it moderates. */
export interface MockTwitchAccount {
  user_id: string;
  login: string;
  /** The scopes its tokens grant. Default: the scopes its last login asked for, as Twitch does. */
  scopes?: string[];
  /** Twitch IDs of the channels it moderates (GET /helix/moderation/channels). */
  moderates?: string[];
}

/** The bot as the server sees it, without Twitch: every method is a mock. */
export const createSupervisorMock = () => ({
  channelNames: [] as string[],
  /** What the server passed to BotSupervisor.load: the overlays and the status listener. */
  options: {} as BotSupervisorOptions,
  start: vi.fn(async () => undefined),
  stop: vi.fn(async () => undefined),
  startChannel: vi.fn<(channelId: number) => Promise<void>>(async () => undefined),
  reloadTimers: vi.fn<(channelId: number) => Promise<boolean>>(async () => true),
  say: vi.fn<(channelId: number, message: string) => Promise<boolean>>(async () => true),
  runListAction: vi.fn<(channelId: number, kind: 'add' | 'remove', listName: string, item: Record<string, unknown>) => Promise<boolean>>(async () => true),
  getChannelStatus: vi.fn<(channelId: number) => ChannelStatus>(() => ({ running: true, online: false, paused: null })),
  pauseChannel: vi.fn<(channelId: number, reason?: ChannelPauseReason) => Promise<void>>(async () => undefined),
  resumeChannel: vi.fn<(channelId: number) => Promise<void>>(async () => undefined),
  stopAccountChannels: vi.fn<(twitchId: string) => Promise<void>>(async () => undefined),
});

export type SupervisorMock = ReturnType<typeof createSupervisorMock>;

/**
 * Sets the env of a test server (PORT=0 and the mode). Call it before bootApp/bootSchemaOnly: their
 * module reset makes the server and the booted repositories share one copy of every module (so the
 * server recognizes the errors the repositories throw).
 */
export const stubServerEnv = (mode: 'all' | 'api' = 'all'): void => {
  vi.stubEnv('PORT', '0');
  vi.stubEnv('SERVER_MODE', mode);
};

/**
 * Starts the real server over the repositories of the last boot, with the BotSupervisor replaced by
 * `supervisor` (stubServerEnv first). Returns the running app and its 127.0.0.1 URL.
 */
export const startTestServer = async (supervisor: SupervisorMock, options: StartApplicationOptions = {}) => {
  vi.doMock('../../apps/server/src/runtime/botSupervisor', () => ({
    BotSupervisor: {
      load: async (_repos: unknown, options: BotSupervisorOptions) => {
        supervisor.options = options;
        return supervisor;
      },
    },
  }));
  const { startApplication } = await import('../../apps/server/src/index');
  const application: RunningApplication = await startApplication(getBootedRepos(), options);
  return { application, url: application.url!.replace('localhost', '127.0.0.1') };
};

/**
 * Twitch's token, validate, and moderated channels endpoints: each login code belongs to one account.
 * Its tokens grant the scopes its last login asked for, unless the account says which.
 */
export const mockTwitchAccounts = (network: SetupServer, accounts: Record<string, MockTwitchAccount>) => {
  const granted = new Map<string, string[]>();
  return network.use(
    mock.post('https://id.twitch.tv/oauth2/token', ({ request }) => {
      const params = new URL(request.url).searchParams;
      // A refresh token is <code>-r: refreshing it gives the tokens of that same login code.
      const code = params.get('grant_type') === 'refresh_token'
        ? (params.get('refresh_token') ?? '').replace(/-r$/, '')
        : params.get('code') ?? '';
      if (!accounts[code]) return HttpResponse.json({ status: 400, message: 'Invalid refresh token' }, { status: 400 });
      if (params.get('grant_type') === 'authorization_code') granted.set(code, (params.get('scope') ?? '').split(' ').filter(Boolean));
      return HttpResponse.json({ access_token: `${code}-a`, refresh_token: `${code}-r` });
    }),
    mock.get('https://id.twitch.tv/oauth2/validate', ({ request }) => {
      const code = request.headers.get('authorization')?.replace('Bearer ', '').replace(/-a$/, '') ?? '';
      const account = accounts[code];
      if (!account) return HttpResponse.json({ status: 401 }, { status: 401 });
      return HttpResponse.json({
        user_id: account.user_id, login: account.login, scopes: account.scopes ?? granted.get(code) ?? [], expires_in: 3600,
      });
    }),
    mock.get('https://api.twitch.tv/helix/moderation/channels', ({ request }) => {
      const code = request.headers.get('authorization')?.replace('Bearer ', '').replace(/-a$/, '') ?? '';
      const userId = new URL(request.url).searchParams.get('user_id');
      const account = accounts[code];
      if (!account || account.user_id !== userId) return HttpResponse.json({ status: 401 }, { status: 401 });
      return HttpResponse.json({ data: (account.moderates ?? []).map((id) => ({ broadcaster_id: id })), pagination: {} });
    }),
  );
};

export interface TestResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  body: any;
}

export interface TestRequest {
  method?: string;
  body?: unknown;
  /** The session cookie (name=value). */
  cookie?: string;
  headers?: Record<string, string>;
}

/** An HTTP request with full control of its headers (fetch would not send another Host). */
export const request = (baseUrl: string, path: string, { method = 'GET', body, cookie, headers = {} }: TestRequest = {}): Promise<TestResponse> => (
  new Promise((resolve, reject) => {
    const rawPayload = typeof body === 'string' || Buffer.isBuffer(body);
    const payload = body === undefined ? undefined : rawPayload ? body as string | Buffer : JSON.stringify(body);
    const req = http.request(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(payload === undefined || rawPayload ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => { text += chunk; });
      res.on('end', () => {
        let parsed: unknown;
        try { parsed = text ? JSON.parse(text) : undefined; } catch { parsed = undefined; }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, body: parsed });
      });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  })
);

/** The response to the panel login's callback, after the second login of an account with more roles (it is a bot too). */
export const completePanelLogin = async (baseUrl: string, twitchUrl: string, code: string): Promise<TestResponse> => {
  const state = new URL(twitchUrl).searchParams.get('state')!;
  const done = await request(baseUrl, `/auth/twitch/callback?code=${code}&state=${state}`);
  const next = done.status === 302 ? done.headers.location ?? '' : '';
  return next.startsWith('https://id.twitch.tv/') ? completePanelLogin(baseUrl, next, code) : done;
};

/** Logs in to the panel with a login code (see mockTwitchAccounts) and returns the session cookie. */
export const panelLogin = async (baseUrl: string, code: string): Promise<string> => {
  const start = await request(baseUrl, '/auth/twitch/panel');
  expect(start.status).toBe(302);
  const done = await completePanelLogin(baseUrl, start.headers.location!, code);
  expect(done.status).toBe(200);
  const cookie = String(done.headers['set-cookie']?.[0] ?? '').split(';')[0];
  expect(cookie).toMatch(/^runge_bot_session=[\w-]{43}$/);
  return cookie;
};
