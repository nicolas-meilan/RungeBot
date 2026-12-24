import fs from 'fs';
import os from 'os';
import path from 'path';
import { gunzipSync } from 'zlib';
import { http as mock, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunningApplication } from '../../../apps/server/src/index';
import { bootApp, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import { createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv } from '../../helpers/server';

vi.unmock('@runge-bot/core/utils/logger');

/** Values without the shape of a token: they must be hidden because they are known, not because of what they look like. */
const ACCESS = 'plain access value';
const REFRESH = 'plain-refresh+value';
const VARIABLE = 'plain/variable/value';
const SECRETS = [ACCESS, REFRESH, encodeURIComponent(REFRESH), VARIABLE];

const network = useMockNetwork();
const supervisor = createSupervisorMock();
const MESSAGE = Symbol.for('message');
let folder: string;
let detach: () => Promise<void>;
let consoleLines: string[];
let application: RunningApplication | undefined;

/** Everything written: the console as it prints it (with what goes after the message) and the log file. */
const written = async () => {
  await detach();
  return `${consoleLines.join('\n')}\n${fs.readFileSync(path.join(folder, 'server.log'), 'utf8')}`;
};

beforeEach(async () => {
  stubServerEnv();
  await bootApp();
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-secrets-'));
  const { default: logger } = await import('@runge-bot/core/utils/logger');
  const { attachLogFile } = await import('../../../apps/server/src/logFile');
  consoleLines = [];
  const [output] = logger.transports;
  vi.spyOn(output!, 'log').mockImplementation((info: Record<string | symbol, unknown>, next: () => void) => {
    consoleLines.push(`${String(info[MESSAGE])} ${JSON.stringify(info)}`);
    next();
  });
  detach = attachLogFile(path.join(folder, 'server.log'));
});

afterEach(async () => {
  await application?.stop();
  application = undefined;
  await detach();
  fs.rmSync(folder, { recursive: true, force: true });
  vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
});

describe('secrets outside the server', () => {
  it('keeps the tokens out of the logs and the answers of the panel when Twitch does not answer', async () => {
    mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' } });
    let url: string;
    ({ application, url } = await startTestServer(supervisor));
    const cookie = await panelLogin(url, 'streamer');
    const repos = getBootedRepos();
    const streamer = (await repos.users.getUserByTwitchId('1001'))!;
    const bot = (await repos.channels.getChannelBot('streamer'))!;
    for (const account of [streamer, bot]) await repos.tokens.saveAccountTokens({ user_id: account.twitchId, login: account.twitchUsername }, { access_token: ACCESS, refresh_token: REFRESH });
    await repos.userVariables.setUserVariable(OWNER_USER_ID, 'PRIVATE_VALUE', VARIABLE);
    network.use(
      mock.all('https://id.twitch.tv/*', () => HttpResponse.json({ message: 'unavailable' }, { status: 503 })),
      mock.all('https://api.twitch.tv/*', () => HttpResponse.json({ message: 'unavailable' }, { status: 503 })),
    );

    const base = `/api/channels/${streamer.publicId}`;
    const answers = await Promise.all([
      '', '/login-permissions', '/bot', '/commands', '/reactions', '/events', '/timers', '/lists', '/settings', '/variables', '/overlay', '/music', '/export',
    ].map((route) => request(url, `${base}${route}`, { cookie })));

    expect(answers.filter(({ status }) => status === 200).length).toBeGreaterThan(8);
    const lines = await written();
    expect(lines).toContain('The permissions of streamer could not be read');
    for (const secret of [...SECRETS, cookie.split('=')[1]!]) {
      expect(lines).not.toContain(secret);
      for (const answer of answers) expect(answer.text).not.toContain(secret);
    }
  });

  it('keeps them out of the statistics too, with the error of the failed request as it is', async () => {
    network.use(mock.post('https://id.twitch.tv/oauth2/token', () => HttpResponse.json({ message: 'unavailable' }, { status: 503 })));
    const axios = (await import('axios')).default;
    const token = 'abcdefghij0123456789klmnopqrst';
    const error: Error = await axios.post('https://id.twitch.tv/oauth2/token', null, { params: { refresh_token: token }, headers: { Authorization: `Bearer ${token}` } })
      .then(() => { throw new Error('It had to fail.'); }, (failure: Error) => failure);
    // The whole request is inside, and the message repeats it.
    expect(JSON.stringify(error)).toContain(token);
    const repeated = Object.assign(new Error(`${error.message} ${JSON.stringify(error)}`), { cause: error });

    const { createPostHogTelemetry } = await import('../../../apps/server/src/services/posthogTelemetry');
    const sent: string[] = [];
    const telemetry = createPostHogTelemetry(
      { key: 'phc_test', host: 'https://eu.i.posthog.com', installationId: 'install-1', knownValues: () => [] },
      {
        baseProperties: {},
        fetch: (async (_url: string, { body }: { body?: unknown }) => {
          sent.push(typeof body === 'string' ? body : gunzipSync(Buffer.from(await new Response(body as string).arrayBuffer())).toString());
          return { status: 200, text: async () => '{}', json: async () => ({}), headers: { get: () => null } };
        }) as never,
      },
    );
    telemetry.captureError(error, { source: 'test' });
    telemetry.captureError(repeated, { source: 'test' });
    await telemetry.shutdown(1000);
    expect(sent.join()).toContain('status code 503');
    expect(sent.join()).not.toContain(token);
  });
});
