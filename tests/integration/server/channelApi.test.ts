import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import logger from '@runge-bot/core/utils/logger';
import type { RunningApplication } from '../../../apps/server/src/index';
import type { BotEventsServer } from '../../../apps/server/src/services/botEvents';
import { bootApp, getBootedRepos, getBootedServices, OWNER_USER_ID, query } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import {
  createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv, TestRequest,
} from '../../helpers/server';

const network = useMockNetwork();
const supervisor = createSupervisorMock();

const ACCOUNTS = {
  streamer: { user_id: '1001', login: 'streamer' },
  other: { user_id: '3003', login: 'other' },
  mod: { user_id: '4004', login: 'moddy', moderates: ['1001'] },
  stranger: { user_id: '5005', login: 'stranger' },
};

let application: RunningApplication | undefined;
let url: string;
let ownerPublicId: string;
let otherPublicId: string;
const cookies: Record<string, string> = {};

const channel = (path = '') => `/api/channels/${ownerPublicId}${path}`;
const as = (who: keyof typeof ACCOUNTS, path: string, options: TestRequest = {}) => request(url, path, { ...options, cookie: cookies[who] });

const start = async (mode: 'all' | 'api' = 'all') => {
  stubServerEnv(mode);
  await bootApp();
  const other = await getBootedRepos().users.ensureUser('3003', 'other');
  ownerPublicId = (await getBootedRepos().users.getUserByTwitchId('1001'))!.publicId;
  await getBootedRepos().channels.ensureChannelSettings(other.id);
  otherPublicId = other.publicId;
  ({ application, url } = await startTestServer(supervisor));
  for (const who of Object.keys(ACCOUNTS)) cookies[who] = await panelLogin(url, who);
};

beforeEach(async () => {
  vi.clearAllMocks();
  supervisor.say.mockResolvedValue(true);
  supervisor.reloadTimers.mockResolvedValue(true);
  supervisor.getChannelStatus.mockImplementation(() => ({ running: true, online: false }));
  mockTwitchAccounts(network, ACCOUNTS);
});

afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
});

const COMMAND = { aliases: ['!hola', 'hi'], definition: { response: 'Hola {user}' }, description: 'Saluda' };

let created = 0;
/** A new command each time, so every request of the same route succeeds. */
const newCommand = () => ({ ...COMMAND, aliases: [`nuevo${++created}`] });

/** One request of every route, valid for the seeded channel (a function body is built per request). */
const ROUTES: Array<[method: string, path: string, body?: unknown, broadcasterOnly?: boolean]> = [
  ['GET', '/commands'],
  ['POST', '/commands', newCommand],
  ['PUT', '/commands/saludo', { aliases: ['saludo'], definition: { response: 'Hola' } }],
  ['GET', '/commands/saludo/defaults'],
  ['GET', '/events'],
  ['PUT', '/events/eventsub/onfollow', { action: 'Gracias {user}' }],
  ['GET', '/timers'],
  ['PUT', '/timers/redes', { intervalMinutes: 15, action: 'Seguime' }],
  ['GET', '/lists'],
  ['PUT', '/lists/cola', {}],
  ['GET', '/status'],
  ['POST', '/messages', { text: 'Hola chat' }],
  ['GET', '/variables', undefined, true],
  ['PUT', '/variables/API_KEY', { value: 'secreto' }, true],
  ['GET', '/settings', undefined, true],
  ['PUT', '/settings/aiTrigger', { value: '@ia' }, true],
  ['GET', '/overlay', undefined, true],
  ['POST', '/overlay/token', undefined, true],
  ['GET', '/overlay/settings', undefined, true],
  ['PUT', '/overlay/settings', { width: 1280, height: 720 }, true],
  ['GET', '/overlay/catalog', undefined, true],
  ['GET', '/overlay/events', undefined, true],
  ['PUT', '/overlay/events', { source: 'command', eventKey: 'hola', enabled: true, actions: [] }, true],
  ['POST', '/overlay/events/remove', { source: 'command', eventKey: 'hola' }, true],
  ['GET', '/overlay/assets', undefined, true],
  ['DELETE', '/overlay/assets/1', undefined, true],
  ['GET', '/export', undefined, true],
  ['POST', '/import', { data: {} }, true],
];

describe('channel API permissions', () => {
  beforeEach(async () => {
    await start();
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['saludo'], { response: 'Hola' });
  });

  it.each(ROUTES)('%s %s needs a session with access to the channel', async (method, path, rawBody, broadcasterOnly) => {
    const body = typeof rawBody === 'function' ? rawBody() : rawBody;
    await expect(request(url, channel(path), { method, body })).resolves.toMatchObject({ status: 401 });
    await expect(as('stranger', channel(path), { method, body })).resolves.toMatchObject({
      status: 403, body: { message: 'You cannot manage this channel' },
    });
    await expect(as('streamer', `/api/channels/${otherPublicId}${path}`, { method, body })).resolves.toMatchObject({ status: 403 });
    await expect(as('mod', channel(path), { method, body })).resolves.toMatchObject({ status: 403 });

    await getBootedRepos().channelSettings.saveChannelSettings(OWNER_USER_ID, { allowModPanel: true });
    const asModerator = await as('mod', channel(path), { method, body: typeof rawBody === 'function' ? rawBody() : body });
    if (broadcasterOnly) expect(asModerator).toMatchObject({ status: 403, body: { message: 'Only the broadcaster can do this' } });
    else expect(asModerator.status).toBeLessThan(300);

    const asBroadcaster = await as('streamer', channel(path), { method, body: typeof rawBody === 'function' ? rawBody() : body });
    expect(asBroadcaster.status, asBroadcaster.text).toBeLessThan(300);
  });

  it('refuses channel IDs that are not public UUIDs and writes from other sites', async () => {
    await expect(as('streamer', '/api/channels/abc/commands')).resolves.toMatchObject({ status: 403 });
    await expect(as('streamer', '/api/channels/1/commands')).resolves.toMatchObject({ status: 403 });
    await expect(as('streamer', channel('/commands'), { method: 'POST', body: COMMAND, headers: { Origin: 'http://evil.test' } }))
      .resolves.toMatchObject({ status: 403 });
  });
});

describe('channel API', () => {
  beforeEach(() => start());

  it('creates, reads, changes, and removes commands with the rules of the chat', async () => {
    const created = await as('streamer', channel('/commands'), { method: 'POST', body: COMMAND });
    expect(created).toMatchObject({
      status: 201, body: { aliases: ['hola', 'hi'], definition: { response: 'Hola {user}' }, description: 'Saluda', requiredRole: 'BASIC', isSubcommand: false },
    });
    await expect(as('streamer', channel('/commands'))).resolves.toMatchObject({ body: [{ aliases: ['hola', 'hi'] }] });
    await expect(as('streamer', channel('/commands/!HI'))).resolves.toMatchObject({ status: 200, body: { id: created.body.id } });
    await expect(as('streamer', channel('/commands/hola'), { method: 'PATCH', body: { description: 'Otra' } }))
      .resolves.toMatchObject({ status: 200, body: { description: 'Otra' } });

    await expect(as('streamer', channel('/commands'), { method: 'POST', body: COMMAND }))
      .resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/commands'), { method: 'POST', body: { ...COMMAND, aliases: ['addcommand'] } }))
      .resolves.toMatchObject({ status: 400, body: { message: 'addcommand is reserved for a built-in command.' } });
    await expect(as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['x'] } }))
      .resolves.toMatchObject({ status: 400, body: { message: expect.stringMatching(/^definition: /) } });

    await expect(as('streamer', channel('/commands/hi'), { method: 'DELETE' })).resolves.toMatchObject({
      status: 200, body: { alias: 'hi', valueDeleted: false },
    });
    await expect(as('streamer', channel('/commands/hola'), { method: 'DELETE' })).resolves.toMatchObject({ body: { valueDeleted: true } });
    await expect(as('streamer', channel('/commands/hola'), { method: 'DELETE' })).resolves.toMatchObject({ status: 404 });
    await expect(as('streamer', channel('/commands/hola'))).resolves.toMatchObject({ status: 404 });
  });

  it('replaces a whole command, aliases included, keeping its defaults', async () => {
    await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['rango'], definition: { response: 'Rango: {result}' } } });
    await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['otro'], definition: { response: 'Otro' } } });
    await as('streamer', channel('/commands/rango/defaults'), {
      method: 'PUT', body: { targetField: '$result', lookupValue: 'pepe', values: { $result: 'Oro' } },
    });
    const replace = (body: unknown) => as('streamer', channel('/commands/rango'), { method: 'PUT', body });

    await expect(replace({
      aliases: ['nivel', '!rango'], definition: { response: 'Nivel: {result}' }, description: 'Nivel', requiredRole: 'VIP', isSubcommand: true,
    })).resolves.toMatchObject({
      status: 200,
      body: { aliases: ['nivel', 'rango'], definition: { response: 'Nivel: {result}' }, description: 'Nivel', requiredRole: 'VIP', isSubcommand: true },
    });
    await expect(as('streamer', channel('/commands'))).resolves.toMatchObject({
      body: expect.arrayContaining([expect.objectContaining({ aliases: ['nivel', 'rango'], isSubcommand: true })]),
    });
    await expect(as('streamer', channel('/commands/nivel/defaults'))).resolves.toMatchObject({
      status: 200, body: [{ targetField: '$result', lookupValue: 'pepe', values: { $result: 'Oro' } }],
    });

    await expect(replace({ aliases: ['nivel', 'otro'], definition: { response: 'x' } }))
      .resolves.toMatchObject({ status: 400, body: { message: 'otro already belongs to a command.' } });
    await expect(replace({ aliases: ['help'], definition: { response: 'x' } }))
      .resolves.toMatchObject({ status: 400, body: { message: 'help is reserved for a built-in command.' } });
    await expect(replace({ aliases: ['nivel'], definition: { response: 'x' }, requiredRole: 'KING' }))
      .resolves.toMatchObject({ status: 400, body: { message: 'The permission is not valid.' } });
    await expect(as('streamer', channel('/commands/nadie'), { method: 'PUT', body: { aliases: ['a'], definition: { response: 'x' } } }))
      .resolves.toMatchObject({ status: 400, body: { message: 'Command nadie not found.' } });
    await expect(as('streamer', channel('/commands/nadie/defaults'))).resolves.toMatchObject({ status: 404 });

    await expect(replace({ aliases: ['rango'], definition: { response: 'Rango' } })).resolves.toMatchObject({ status: 200 });
    await expect(as('streamer', channel('/commands/nivel'))).resolves.toMatchObject({ status: 404 });
  });

  it('reads / as the separator of a command that stores none, and does not store it', async () => {
    await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['uno'], definition: { response: 'Uno: {a}' } } });
    const read = await as('streamer', channel('/commands/uno'));
    expect(read.body.definition).toEqual({ response: 'Uno: {a}', argumentSeparator: '/' });

    await expect(as('streamer', channel('/commands/uno'), { method: 'PUT', body: { aliases: ['uno'], definition: read.body.definition } }))
      .resolves.toMatchObject({ status: 200, body: { definition: { argumentSeparator: '/' } } });
    expect(getBootedServices().commands.getCommand(OWNER_USER_ID, 'uno')?.definition).toEqual({ response: 'Uno: {a}' });

    await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['par'], definition: { response: '{a} {b}', argumentSeparator: '|' } } });
    await expect(as('streamer', channel('/commands'))).resolves.toMatchObject({
      body: expect.arrayContaining([expect.objectContaining({ aliases: ['par'], definition: { response: '{a} {b}', argumentSeparator: '|' } })]),
    });
  });

  it('stores and removes the default values of a command', async () => {
    await as('streamer', channel('/commands'), {
      method: 'POST', body: { aliases: ['rango'], definition: { response: 'Rango de {player}: {result}' } },
    });
    const put = (body: unknown) => as('streamer', channel('/commands/rango/defaults'), { method: 'PUT', body });
    await expect(put({ targetField: '$result', lookupValue: 'Pepe', values: { $result: 'Oro' } })).resolves.toMatchObject({ status: 204 });
    await expect(put({ targetField: '$result', lookupValue: 'x', values: { $result: ['a'] } })).resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/commands/rango/defaults?lookupValue=pepe'), { method: 'DELETE' }))
      .resolves.toMatchObject({ status: 200, body: { removed: 1 } });
  });

  it('saves, lists, and removes events', async () => {
    await expect(as('streamer', channel('/events/eventsub/OnFollow'), { method: 'PUT', body: { action: 'Gracias {user}', description: 'Follow' } }))
      .resolves.toMatchObject({ status: 200, body: { sourceType: 'eventsub', eventKey: 'onfollow', action: 'Gracias {user}' } });
    await expect(as('streamer', channel('/events'))).resolves.toMatchObject({
      body: [{ sourceType: 'eventsub', eventKey: 'onfollow', action: 'Gracias {user}', description: 'Follow' }],
    });
    await expect(as('streamer', channel('/events/other/onfollow'), { method: 'PUT', body: { action: 'x' } }))
      .resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/events/eventsub/onfollow'), { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    await expect(as('streamer', channel('/events/eventsub/onfollow'), { method: 'DELETE' }))
      .resolves.toMatchObject({ status: 400, body: { message: 'Event onfollow not found.' } });
  });

  it('saves and removes timers and reschedules them in the bot', async () => {
    await expect(as('streamer', channel('/timers/Redes'), { method: 'PUT', body: { intervalMinutes: 15, action: 'Seguime' } }))
      .resolves.toMatchObject({ status: 200, body: { name: 'redes', intervalMinutes: 15, action: 'Seguime', description: '' } });
    expect(supervisor.reloadTimers).toHaveBeenCalledWith(OWNER_USER_ID);
    await expect(as('streamer', channel('/timers'))).resolves.toMatchObject({ body: [{ name: 'redes' }] });
    await expect(as('streamer', channel('/timers/x'), { method: 'PUT', body: { intervalMinutes: 0, action: 'a' } }))
      .resolves.toMatchObject({ status: 400 });
    supervisor.reloadTimers.mockClear();
    await expect(as('streamer', channel('/timers/redes'), { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    expect(supervisor.reloadTimers).toHaveBeenCalledWith(OWNER_USER_ID);
  });

  it('manages lists and their items', async () => {
    await expect(as('streamer', channel('/lists/cola'), { method: 'PUT', body: { expiration: { minutes: 30 } } }))
      .resolves.toMatchObject({ status: 200, body: { changed: true } });
    const add = (item: unknown) => as('streamer', channel('/lists/cola/items'), { method: 'POST', body: { item } });
    await expect(add({ key: 'pepe', value: 'Pepe' })).resolves.toMatchObject({ status: 201, body: { position: 1 } });
    await expect(add({ key: 'pepe', value: 'Otro' })).resolves.toMatchObject({ status: 409 });
    await expect(add({ key: 'sin valor' })).resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/lists/cola/items/pepe'), { method: 'PATCH', body: { changes: { rango: 'oro' } } }))
      .resolves.toMatchObject({ status: 204 });
    await expect(as('streamer', channel('/lists'))).resolves.toMatchObject({
      body: [{
        name: 'cola', isAvailable: true, expiration: { minutes: 30, action: null }, items: [expect.objectContaining({ key: 'pepe', rango: 'oro' })],
      }],
    });
    await expect(as('streamer', channel('/lists/cola/availability'), { method: 'PUT', body: { available: false } }))
      .resolves.toMatchObject({ status: 204 });
    await expect(add({ key: 'otro', value: 'Otro' })).resolves.toMatchObject({ status: 400 });
    await as('streamer', channel('/lists/cola'), { method: 'PUT', body: { expiration: null } });
    await expect(as('streamer', channel('/lists'))).resolves.toMatchObject({ body: [{ isAvailable: false, expiration: null }] });
    await expect(as('streamer', channel('/lists/cola/items/nadie'), { method: 'DELETE' })).resolves.toMatchObject({ status: 404 });
    await expect(as('streamer', channel('/lists/cola/clean'), { method: 'POST' })).resolves.toMatchObject({ status: 200, body: { removed: 1 } });
    await expect(as('streamer', channel('/lists/cola'), { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    await expect(as('streamer', channel('/lists/cola'), { method: 'DELETE' })).resolves.toMatchObject({ status: 404 });
    await expect(as('streamer', channel('/lists/cola'), { method: 'PUT', body: { expiration: { minutes: 0 } } }))
      .resolves.toMatchObject({ status: 400 });
  });

  it('sets, lists, and removes variables without ever returning their values', async () => {
    await expect(as('streamer', channel('/variables/api_key'), { method: 'PUT', body: { value: 'secreto' } }))
      .resolves.toMatchObject({ status: 200, body: { name: 'API_KEY' } });
    const listed = await as('streamer', channel('/variables'));
    expect(listed.body).toEqual({ names: ['API_KEY'] });
    expect(listed.text).not.toContain('secreto');
    await expect(as('streamer', channel('/variables/1abc'), { method: 'PUT', body: { value: 'x' } }))
      .resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/variables/API_KEY'), { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    await expect(as('streamer', channel('/variables/API_KEY'), { method: 'DELETE' })).resolves.toMatchObject({ status: 404 });
  });

  it('reads, changes, and resets settings, which the bot sees at once', async () => {
    await expect(as('streamer', channel('/settings'))).resolves.toMatchObject({
      body: { settings: { allowModAdminCommands: false, aiMemoryMessages: 10, allowModPanel: false }, stored: {} },
    });
    await expect(as('streamer', channel('/settings/aimemorymessages'), { method: 'PUT', body: { value: 20 } }))
      .resolves.toMatchObject({ status: 200, body: { settings: { aiMemoryMessages: 20 }, stored: { aiMemoryMessages: 20 } } });
    expect(getBootedRepos().channelSettings.getChannelSettings(OWNER_USER_ID).aiMemoryMessages).toBe(20);
    await expect(as('streamer', channel('/settings/aiMemoryMessages'), { method: 'PUT', body: { value: '20' } }))
      .resolves.toMatchObject({ status: 400, body: { message: 'aiMemoryMessages must be a whole number between 1 and 50.' } });
    await expect(as('streamer', channel('/settings/obsPassword'), { method: 'PUT', body: { value: 'x' } }))
      .resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/settings/aiMemoryMessages'), { method: 'DELETE' }))
      .resolves.toMatchObject({ status: 200, body: { stored: {} } });
  });

  it('gives the overlay URL and disconnects the overlays at once when its token is regenerated', async () => {
    const { body: { url: overlayUrl } } = await as('streamer', channel('/overlay'));
    const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
    expect(overlayUrl).toBe(`${url}/overlay/${token}`);

    const overlay = new WebSocket(`${url.replace('http', 'ws')}/events/${token}`);
    await new Promise((resolve) => overlay.once('open', resolve));
    // The server registers the overlay after looking up its token.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const closed = new Promise<number>((resolve) => overlay.once('close', resolve));

    const regenerated = await as('streamer', channel('/overlay/token'), { method: 'POST' });
    expect(regenerated.status).toBe(200);
    expect(regenerated.body.url).not.toBe(overlayUrl);
    await expect(closed).resolves.toBe(1008);
  });

  it('manages canvas and per-trigger layouts and exposes the public config to the overlay', async () => {
    await expect(as('streamer', channel('/overlay/settings'))).resolves.toMatchObject({ status: 200, body: { width: 1920, height: 1080 } });
    await expect(as('streamer', channel('/overlay/settings'), { method: 'PUT', body: { width: 1280, height: 720 } }))
      .resolves.toMatchObject({ status: 200, body: { width: 1280, height: 720 } });
    await expect(as('streamer', channel('/overlay/settings'), { method: 'PUT', body: { width: 2, height: 720 } }))
      .resolves.toMatchObject({ status: 400 });

    const catalog = await as('streamer', channel('/overlay/catalog'));
    expect(catalog.status).toBe(200);
    expect(catalog.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'command', configured: false }),
      expect.objectContaining({ source: 'eventsub', eventKey: 'onfollow', configured: false }),
    ]));
    await expect(as('streamer', channel('/overlay/events'), { method: 'PUT', body: {
      source: 'eventsub', eventKey: 'ONFOLLOW', enabled: true,
      actions: [{ position: 0, type: 'iframe', durationSeconds: 15, config: { url: 'https://example.test/valorant', layout: { x: 150, y: 75, width: 640, height: 360 } }, assets: [] }],
    } })).resolves.toMatchObject({ status: 200, body: { source: 'eventsub', eventKey: 'onfollow', actions: [expect.objectContaining({ config: { url: 'https://example.test/valorant', layout: { x: 150, y: 75, width: 640, height: 360 } } })] } });
    await expect(as('streamer', channel('/overlay/events'), { method: 'PUT', body: {
      source: 'eventsub', eventKey: 'onfollow', enabled: true,
      actions: [{ position: 0, type: 'iframe', durationSeconds: 15, config: { url: 'https://example.test', layout: { x: -1, y: 0, width: 640, height: 360 } }, assets: [] }],
    } })).resolves.toMatchObject({ status: 400 });

    const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
    const publicConfig = await request(url, `/overlay/${token}/config`);
    expect(publicConfig.status).toBe(200);
    expect(publicConfig.headers['cache-control']).toBe('no-store');
    expect(publicConfig.body).toMatchObject({ width: 1280, height: 720, events: [{
      source: 'eventsub', eventKey: 'onfollow', actions: [{ durationSeconds: 15, config: { layout: { x: 150, y: 75, width: 640, height: 360 } } }],
    }] });
    await expect(as('streamer', channel('/overlay/events/remove'), { method: 'POST', body: { source: 'eventsub', eventKey: 'ONFOLLOW' } }))
      .resolves.toMatchObject({ status: 204 });
    await expect(request(url, `/overlay/${token}/config`)).resolves.toMatchObject({ body: { events: [] } });
  });

  it('uploads, serves with safe headers, and deletes overlay code assets', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-overlay-assets-'));
    vi.stubEnv('DATA_DIR', dataDir);
    try {
      await start();
      const uploaded = await as('streamer', channel('/overlay/assets'), {
        method: 'POST', body: '<!doctype html><h1>alert</h1>',
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-File-Name': '..%2Falerts%2Falert.html' },
      });
      expect(uploaded.status).toBe(201);
      expect(uploaded.body).toMatchObject({ originalName: 'alert.html', mediaType: 'text/html', sizeBytes: 29, url: expect.stringMatching(/^\/overlay-assets\/[0-9a-f-]{36}$/) });
      const assetResponse = await request(url, uploaded.body.url);
      expect(assetResponse.status).toBe(200);
      expect(assetResponse.headers['content-security-policy']).toContain("sandbox allow-scripts");
      expect(assetResponse.headers['x-content-type-options']).toBe('nosniff');
      expect(assetResponse.headers['referrer-policy']).toBe('no-referrer');
      await expect(as('streamer', channel('/overlay/assets'))).resolves.toMatchObject({ body: [expect.objectContaining({ id: uploaded.body.id, originalName: 'alert.html' })] });
      await expect(as('streamer', channel(`/overlay/assets/${uploaded.body.id}`), { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
      await expect(request(url, uploaded.body.url)).resolves.toMatchObject({ status: 404 });
      await expect(as('streamer', channel('/overlay/assets'), { method: 'POST', body: 'not an allowed asset', headers: { 'Content-Type': 'text/plain' } }))
        .resolves.toMatchObject({ status: 400 });
    } finally {
      await application?.stop();
      application = undefined;
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('exports the channel and imports a file, reloading what the bot keeps in memory', async () => {
    await as('streamer', channel('/commands'), { method: 'POST', body: COMMAND });
    await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['extra'], definition: { response: 'Keep me' } } });
    const exported = await as('streamer', channel('/export'));
    expect(exported.body).toMatchObject({ commands: expect.arrayContaining([expect.objectContaining({ aliases: ['!hola', '!hi'] })]) });

    const commandFile = { commands: [{ ...exported.body.commands[0], definition: { response: 'Updated greeting' } }], events: [], timers: [], lists: [] };
    await expect(as('streamer', channel('/import'), { method: 'POST', body: { data: commandFile, force: true, replaceCommands: true } }))
      .resolves.toMatchObject({ status: 200, body: { commands: { replaced: 1 } } });
    expect(getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'hola')?.definition.response).toBe('Updated greeting');
    expect(getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'extra')?.definition.response).toBe('Keep me');

    const data = { ...exported.body, commands: [{ ...exported.body.commands[0], aliases: ['nuevo'] }], settings: { aiTrigger: '@ia' } };
    await expect(as('streamer', channel('/import'), { method: 'POST', body: { data, force: true } }))
      .resolves.toMatchObject({ status: 200, body: { commands: { added: 1 } } });
    expect(getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'nuevo')).toBeDefined();
    expect(getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'hola')).toBeUndefined();
    expect(getBootedRepos().channelSettings.getChannelSettings(OWNER_USER_ID).aiTrigger).toBe('@ia');
    expect(supervisor.reloadTimers).toHaveBeenCalledWith(OWNER_USER_ID);

    await expect(as('streamer', channel('/import'), { method: 'POST', body: { data: { commands: 'x' } } }))
      .resolves.toMatchObject({ status: 400 });
  });

  it('imports files larger than Express\'s default body limit', async () => {
    const commands = Array.from({ length: 300 }, (_, index) => ({
      aliases: [`grande${index}`], definition: { response: `Respuesta ${index} ${'x'.repeat(400)}` },
    }));
    const data = { commands, events: [], timers: [], lists: [] };
    expect(JSON.stringify(data).length).toBeGreaterThan(100 * 1024);
    await expect(as('streamer', channel('/import'), { method: 'POST', body: { data } }))
      .resolves.toMatchObject({ status: 200, body: { commands: { added: 300, skipped: 0 } } });
  });

  it('shows the status of the bot and sends messages as the bot', async () => {
    await expect(as('streamer', channel('/status'))).resolves.toMatchObject({ status: 200, body: { running: true, online: false } });
    await expect(as('streamer', channel('/messages'), { method: 'POST', body: { text: ' Hola chat ' } })).resolves.toMatchObject({ status: 204 });
    expect(supervisor.say).toHaveBeenCalledWith(OWNER_USER_ID, 'Hola chat');
    supervisor.say.mockResolvedValue(false);
    await expect(as('streamer', channel('/messages'), { method: 'POST', body: { text: 'Hola' } }))
      .resolves.toMatchObject({ status: 503, body: { message: 'The bot does not run this channel.' } });
    await expect(as('streamer', channel('/messages'), { method: 'POST', body: { text: '' } })).resolves.toMatchObject({ status: 400 });
  });
});

describe('channel API without the bot (mode api)', () => {
  beforeEach(() => start('api'));

  it('stores timers for the next start, and cannot send messages', async () => {
    await expect(as('streamer', channel('/timers/redes'), { method: 'PUT', body: { intervalMinutes: 15, action: 'Seguime' } }))
      .resolves.toMatchObject({ status: 200 });
    expect(logger.warn).toHaveBeenCalledWith('The bot does not run in this process: the timers change after it restarts.');
    expect(await query('SELECT name FROM chat_timer')).toEqual([{ name: 'redes' }]);
    await expect(as('streamer', channel('/status'))).resolves.toMatchObject({ body: { running: false, online: false } });
    await expect(as('streamer', channel('/messages'), { method: 'POST', body: { text: 'Hola' } })).resolves.toMatchObject({ status: 503 });
    expect(supervisor.say).not.toHaveBeenCalled();
  });
});

describe('panel events WebSocket', () => {
  beforeEach(() => start());

  const connect = (who?: keyof typeof ACCOUNTS, headers: Record<string, string> = {}) => new WebSocket(
    `${url.replace('http', 'ws')}/api/events`,
    { headers: { ...(who ? { Cookie: cookies[who] } : {}), ...headers } },
  );
  const opened = (ws: WebSocket) => new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('unexpected-response', (_request, response) => reject(new Error(String(response.statusCode))));
  });
  const nextMessage = (ws: WebSocket) => new Promise<unknown>((resolve) => ws.once('message', (data) => resolve(JSON.parse(String(data)))));

  it('tells the panels of a channel what the API changed and which commands ran', async () => {
    const panel = connect('streamer');
    await opened(panel);
    const stranger = connect('stranger');
    await opened(stranger);
    const strangerMessages: unknown[] = [];
    stranger.on('message', (data) => strangerMessages.push(JSON.parse(String(data))));

    let message = nextMessage(panel);
    await as('streamer', channel('/timers/redes'), { method: 'PUT', body: { intervalMinutes: 15, action: 'Seguime' } });
    await expect(message).resolves.toEqual({ type: 'channel.changed', channelId: ownerPublicId, resource: 'timers' });

    message = nextMessage(panel);
    supervisor.options.onStatusChange!(OWNER_USER_ID, { running: true, online: true });
    await expect(message).resolves.toEqual({ type: 'channel.status', channelId: ownerPublicId, status: { running: true, online: true } });

    message = nextMessage(panel);
    supervisor.options.onChannelChange!(OWNER_USER_ID, 'commands');
    await expect(message).resolves.toEqual({ type: 'channel.changed', channelId: ownerPublicId, resource: 'commands' });

    message = nextMessage(panel);
    await (supervisor.options.overlays as BotEventsServer).sendCommandExecuted(OWNER_USER_ID, {
      command: 'hola', source: 'chat', data: {}, response: 'Hola TWITCH_USER_ACCESS_TOKEN=abc',
    });
    await expect(message).resolves.toEqual({
      type: 'command.executed', channelId: ownerPublicId, command: 'hola', source: 'chat', response: 'Hola TWITCH_USER_ACCESS_TOKEN=[redacted]',
    });
    expect(strangerMessages).toEqual([]);
    panel.close();
    stranger.close();
  });

  it('refuses connections without a session or from other sites, and closes them on logout', async () => {
    await expect(opened(connect())).rejects.toThrow('401');
    await expect(opened(connect('streamer', { Origin: 'http://evil.test' }))).rejects.toThrow('403');

    const panel = connect('streamer');
    await opened(panel);
    const closed = new Promise<number>((resolve) => panel.once('close', resolve));
    await as('streamer', '/api/session/logout', { method: 'POST' });
    await as('mod', channel('/timers/redes'), { method: 'PUT', body: { intervalMinutes: 15, action: 'Seguime' } });
    await getBootedRepos().channelSettings.saveChannelSettings(OWNER_USER_ID, { allowModPanel: true });
    await as('mod', channel('/timers/redes'), { method: 'PUT', body: { intervalMinutes: 15, action: 'Seguime' } });
    await expect(closed).resolves.toBe(1008);
  });
});
