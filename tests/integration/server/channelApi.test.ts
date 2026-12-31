import { createHash } from 'node:crypto';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import logger from '@runge-bot/core/utils/logger';
import type { RunningApplication } from '../../../apps/server/src/index';
import type { BotEventsServer } from '../../../apps/server/src/services/botEvents';
import { bootApp, execute, getBootedRepos, getBootedServices, OWNER_USER_ID, query } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import { http as mock, HttpResponse } from 'msw';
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
  supervisor.getChannelStatus.mockImplementation(() => ({ running: true, online: false, paused: null }));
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
  ['PUT', '/commands/saludo/counter', { counter: 3 }],
  ['POST', '/templates/preview', { kind: 'command', text: 'Hola' }],
  ['GET', '/reactions'],
  ['POST', '/reactions', () => ({ phrases: [`hola ${++created}`], action: 'Hola' })],
  ['GET', '/events'],
  ['PUT', '/events/eventsub/onfollow', { action: 'Gracias {user}' }],
  ['GET', '/timers'],
  ['PUT', '/timers/redes', { intervalMinutes: 15, action: 'Seguime' }],
  ['GET', '/lists'],
  ['PUT', '/lists/cola', {}],
  ['GET', '/status'],
  ['POST', '/status/pause', undefined, true],
  ['POST', '/status/resume', undefined, true],
  ['GET', '/login-permissions', undefined, true],
  ['POST', '/messages', { text: 'Hola chat' }],
  ['GET', '/variables', undefined, true],
  ['PUT', '/variables/API_KEY', { value: 'secreto' }, true],
  ['GET', '/settings', undefined, true],
  ['PUT', '/settings/aiTrigger', { value: '@ia' }, true],
  ['PUT', '/settings/ai-api-key', { value: 'sk-secreta' }, true],
  ['DELETE', '/settings/ai-api-key', undefined, true],
  ['GET', '/overlay', undefined, true],
  ['POST', '/overlay/token', undefined, true],
  ['GET', '/overlay/settings', undefined, true],
  ['GET', '/overlay/connections', undefined, true],
  ['POST', '/overlay/preview', {
    type: 'RUNGE_OVERLAY_PREVIEW',
    config: { width: 1920, height: 1080, triggers: [{
      key: 'command:1', trigger: { sourceType: 'command', commandId: 1 }, enabled: true, elements: [],
    }] },
    event: { type: 'COMMAND_EXECUTED', value: { overlayTriggers: ['command:1'] } },
  }, true],
  ['PUT', '/overlay/settings', { width: 1280, height: 720 }, true],
  ['GET', '/overlay/catalog', undefined, true],
  ['PUT', '/overlay/triggers', { trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, enabled: true, elements: [] }, true],
  ['POST', '/overlay/triggers/remove', { trigger: { sourceType: 'eventsub', eventKey: 'onfollow' } }, true],
  ['GET', '/overlay/assets', undefined, true],
  ['DELETE', '/overlay/assets/1', undefined, true],
  ['GET', '/music'],
  ['PUT', '/music/settings', { queueLimit: 5 }, true],
  ['PUT', '/music/commands/skip', { enabled: false, allowedRoles: ['MOD'] }, true],
  ['PUT', '/music/shortcuts/sr', { enabled: false }, true],
  ['PUT', '/music/providers/youtube/key', { key: 'secreta' }, true],
  ['DELETE', '/music/providers/youtube/key', undefined, true],
  ['POST', '/music/player', { action: 'pause' }],
  ['GET', '/music/playlist'],
  ['GET', '/export', undefined, true],
  ['GET', '/export/commands/saludo', undefined, true],
  ['POST', '/import', Buffer.from(JSON.stringify({ commands: [] })), true],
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

  it('accepts only a valid panel preview and keeps the overlay token out of the request body', async () => {
    const preview = {
      type: 'RUNGE_OVERLAY_PREVIEW',
      config: { width: 1920, height: 1080, triggers: [{
        key: 'command:1', trigger: { sourceType: 'command', commandId: 1 }, enabled: true, elements: [],
      }] },
      event: { type: 'COMMAND_EXECUTED', value: { overlayTriggers: ['command:1'] } },
    };
    await expect(as('streamer', channel('/overlay/preview'), { method: 'POST', body: preview }))
      .resolves.toMatchObject({ status: 204 });
    await expect(as('streamer', channel('/overlay/preview'), {
      method: 'POST', body: { ...preview, token: 'overlay-token-must-not-be-sent' },
    })).resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/overlay/preview'), {
      method: 'POST', body: { ...preview, config: { ...preview.config, width: 0 } },
    })).resolves.toMatchObject({ status: 400 });
  });

  it('creates, reads, changes, and removes commands with the rules of the chat', async () => {
    const created = await as('streamer', channel('/commands'), { method: 'POST', body: COMMAND });
    expect(created).toMatchObject({
      status: 201, body: { aliases: ['hola', 'hi'], definition: { response: 'Hola {user}' }, description: 'Saluda', allowedRoles: ['BASIC'], isSubcommand: false },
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

  it('sets the counter of a command and previews a text', async () => {
    await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['muerte'], definition: { response: '{COUNTER}' } } });
    await expect(as('streamer', channel('/commands/muerte/counter'), { method: 'PUT', body: { counter: 7 } })).resolves.toMatchObject({ status: 200, body: { counter: 7 } });
    await expect(as('streamer', channel('/commands/muerte/counter'), { method: 'PUT', body: { counter: 1.5 } })).resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/commands/nada/counter'), { method: 'PUT', body: { counter: 1 } })).resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/templates/preview'), { method: 'POST', body: { kind: 'command', text: 'Van {COUNTER}', alias: 'muerte' } }))
      .resolves.toMatchObject({ body: { preview: 'Van 8', problem: null } });
  });

  it('replaces a whole command, aliases included, keeping its defaults', async () => {
    await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['rango'], definition: { response: 'Rango: {result}' } } });
    await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['otro'], definition: { response: 'Otro' } } });
    await as('streamer', channel('/commands/rango/defaults'), {
      method: 'PUT', body: { targetField: '$result', lookupValue: 'pepe', values: { $result: 'Oro' } },
    });
    const replace = (body: unknown) => as('streamer', channel('/commands/rango'), { method: 'PUT', body });

    await expect(replace({
      aliases: ['nivel', '!rango'], definition: { response: 'Nivel: {result}' }, description: 'Nivel', allowedRoles: ['mod', 'VIP'], isSubcommand: true,
    })).resolves.toMatchObject({
      status: 200,
      body: { aliases: ['nivel', 'rango'], definition: { response: 'Nivel: {result}' }, description: 'Nivel', allowedRoles: ['VIP', 'MOD'], isSubcommand: true },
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
    await expect(replace({ aliases: ['nivel'], definition: { response: 'x' }, allowedRoles: ['VIP', 'KING'] }))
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
      .resolves.toMatchObject({ status: 200, body: { name: 'redes', intervalMinutes: 15, minChatLines: 0, action: 'Seguime', description: '' } });
    expect(supervisor.reloadTimers).toHaveBeenCalledWith(OWNER_USER_ID);
    await expect(as('streamer', channel('/timers'))).resolves.toMatchObject({ body: [{ name: 'redes' }] });
    await expect(as('streamer', channel('/timers/x'), { method: 'PUT', body: { intervalMinutes: 0, action: 'a' } }))
      .resolves.toMatchObject({ status: 400 });
    supervisor.reloadTimers.mockClear();
    await expect(as('streamer', channel('/timers/redes'), { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    expect(supervisor.reloadTimers).toHaveBeenCalledWith(OWNER_USER_ID);
  });

  it('manages the reactions, and says what is wrong with them', async () => {
    const add = (body: unknown) => as('streamer', channel('/reactions'), { method: 'POST', body });
    const added = await add({ phrases: ['  HOLA ', 'Buenas   Noches'], action: ' ¡Hola! ' });
    expect(added).toMatchObject({ status: 201, body: { phrases: ['hola', 'buenas noches'], action: '¡Hola!', description: '', cooldownSeconds: 30 } });
    await expect(add({ phrases: ['Hóla'], action: 'Otra' })).resolves.toMatchObject({ status: 400, body: { message: 'The phrase "hóla" already belongs to another reaction.' } });
    await expect(add({ phrases: ['!hola'], action: 'Otra' })).resolves.toMatchObject({ status: 400, body: { message: '"!hola" is written like a command: remove the symbol at the start.' } });
    await expect(add({ phrases: 'hola', action: 'Otra' })).resolves.toMatchObject({ status: 400 });

    const path = channel(`/reactions/${added.body.id}`);
    await expect(as('streamer', path, { method: 'PUT', body: { phrases: ['hola'], action: 'Hola de nuevo', description: 'Saludo', cooldownSeconds: 60 } }))
      .resolves.toMatchObject({ status: 200, body: { id: added.body.id, phrases: ['hola'], action: 'Hola de nuevo', description: 'Saludo', cooldownSeconds: 60 } });
    await expect(as('streamer', channel('/reactions'))).resolves.toMatchObject({ body: [{ id: added.body.id, phrases: ['hola'], cooldownSeconds: 60 }] });
    await expect(as('streamer', channel('/reactions/999'), { method: 'PUT', body: { phrases: ['chau'], action: 'Chau' } })).resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', path, { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    await expect(as('streamer', path, { method: 'DELETE' })).resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/reactions'))).resolves.toMatchObject({ body: [] });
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

  it('saves and removes the AI key without returning it, and keeps its name out of the variables', async () => {
    await expect(as('streamer', channel('/settings'))).resolves.toMatchObject({ body: { aiApiKey: false } });
    const saved = await as('streamer', channel('/settings/ai-api-key'), { method: 'PUT', body: { value: ' sk-secreta ' } });
    expect(saved).toMatchObject({ status: 200, body: { aiApiKey: true } });
    expect(JSON.stringify(saved.body)).not.toContain('sk-secreta');
    expect(await getBootedRepos().userVariables.getUserVariableValue(OWNER_USER_ID, 'AI_API_KEY')).toBe('sk-secreta');
    await expect(as('streamer', channel('/variables'))).resolves.toMatchObject({ body: { names: [] } });
    await expect(as('streamer', channel('/variables/ai_api_key'), { method: 'PUT', body: { value: 'x' } }))
      .resolves.toMatchObject({ status: 400, body: { message: "AI_API_KEY is reserved for the AI assistant's key: set it in Settings." } });
    await expect(as('streamer', channel('/settings/ai-api-key'), { method: 'PUT', body: { value: '  ' } }))
      .resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/settings/ai-api-key'), { method: 'DELETE' }))
      .resolves.toMatchObject({ status: 200, body: { aiApiKey: false } });
  });

  it('reads, changes, and resets settings, which the bot sees at once', async () => {
    await expect(as('streamer', channel('/settings'))).resolves.toMatchObject({
      body: { settings: { allowModAdminCommands: false, aiHelperEnabled: true, aiChatEnabled: true, aiChatLanguage: 'en', aiMemoryMessages: 5, aiCooldownSeconds: 5, allowModPanel: false }, stored: {} },
    });
    await expect(as('streamer', channel('/settings/aimemorymessages'), { method: 'PUT', body: { value: 20 } }))
      .resolves.toMatchObject({ status: 200, body: { settings: { aiMemoryMessages: 20 }, stored: { aiMemoryMessages: 20 } } });
    await expect(as('streamer', channel('/settings/aiChatEnabled'), { method: 'PUT', body: { value: false } }))
      .resolves.toMatchObject({ status: 200, body: { settings: { aiChatEnabled: false }, stored: { aiChatEnabled: false } } });
    expect(getBootedRepos().channelSettings.getChannelSettings(OWNER_USER_ID).aiChatEnabled).toBe(false);
    await expect(as('streamer', channel('/settings/aiChatEnabled'), { method: 'DELETE' }))
      .resolves.toMatchObject({ status: 200, body: { settings: { aiChatEnabled: true }, stored: { aiMemoryMessages: 20 } } });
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
    expect(overlayUrl).toBe(`${url.replace('127.0.0.1', 'localhost')}/overlay/${token}`);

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

  it('manages the canvas and typed triggers, and exposes the public config to the overlay', async () => {
    const aliasesCommand = await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['followage', 'followacho'], definition: { response: 'follow age of {usuario} in {canal}', optionalArguments: ['canal'] } } });
    const createdSubcommand = await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['hiddenlevel', 'hiddenlevel2'], definition: { response: 'level' }, isSubcommand: true } });
    expect(createdSubcommand).toMatchObject({ status: 201, body: { isSubcommand: true } });
    const clipCommand = await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['clipapi'], definition: {
      response: '{ENDPOINT_RESPONSE.data.0.url} ({ENDPOINT_RESPONSE.data.0.id})', request: { method: 'GET', url: 'https://api.example.com/clips', headers: {}, error: 'e' },
    } } });
    const wrapperCommand = await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['clip'], definition: { response: '{command=(!clipapi)}' } } });
    expect([clipCommand.status, wrapperCommand.status]).toEqual([201, 201]);
    await expect(as('streamer', channel('/overlay/settings'))).resolves.toMatchObject({ status: 200, body: { width: 1920, height: 1080 } });
    await expect(as('streamer', channel('/overlay/settings'), { method: 'PUT', body: { width: 1280, height: 720 } }))
      .resolves.toMatchObject({ status: 200, body: { width: 1280, height: 720 } });
    await expect(as('streamer', channel('/overlay/settings'), { method: 'PUT', body: { width: 2, height: 720 } }))
      .resolves.toMatchObject({ status: 400 });

    const catalog = await as('streamer', channel('/overlay/catalog'));
    expect(catalog.status).toBe(200);
    const commandKey = `command:${aliasesCommand.body.id}`;
    expect(catalog.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: commandKey, trigger: { sourceType: 'command', commandId: aliasesCommand.body.id }, label: '!followage, !followacho', aliases: ['!followage', '!followacho'], isSubcommand: false, arguments: ['usuario', 'canal'] }),
      expect.objectContaining({ key: `command:${createdSubcommand.body.id}`, isSubcommand: true }),
      // The answer fields its templates use, also through the commands it calls.
      expect.objectContaining({ key: `command:${clipCommand.body.id}`, endpointFields: ['data.0.id', 'data.0.url'] }),
      expect.objectContaining({ key: `command:${wrapperCommand.body.id}`, endpointFields: ['data.0.id', 'data.0.url'] }),
      expect.objectContaining({ key: 'builtin:help', trigger: { sourceType: 'builtin', command: 'help' } }),
      expect.objectContaining({ key: 'eventsub:onfollow', trigger: { sourceType: 'eventsub', eventKey: 'onfollow' } }),
      expect.objectContaining({ key: 'eventsub:onpowerupclaim' }),
    ]));
    expect(catalog.body.filter((item: { key: string }) => item.key === commandKey)).toHaveLength(1);
    expect(catalog.body.some((item: { configured?: unknown }) => item.configured)).toBe(false);

    const element = { type: 'iframe', durationSeconds: 15, delaySeconds: 3, config: { url: 'https://example.test/valorant', layout: { x: 150, y: 75, width: 640, height: 360 } } };
    await expect(as('streamer', channel('/overlay/triggers'), { method: 'PUT', body: {
      trigger: { sourceType: 'eventsub', eventKey: 'ONFOLLOW' }, enabled: true, queued: true, elements: [element],
    } })).resolves.toMatchObject({ status: 200, body: {
      key: 'eventsub:onfollow', trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, queued: true, elements: [expect.objectContaining({ position: 0, ...element })],
    } });
    await expect(as('streamer', channel('/overlay/triggers'), { method: 'PUT', body: {
      trigger: { sourceType: 'command', commandId: aliasesCommand.body.id }, enabled: true,
      elements: [{ type: 'iframe', durationSeconds: 60, config: { url: '{ENDPOINT_RESPONSE.data.0.embed_url}&parent={OVERLAY_HOST}' } }],
    } })).resolves.toMatchObject({ status: 200, body: { key: commandKey, queued: false } });
    const savedCatalog = await as('streamer', channel('/overlay/catalog'));
    expect(savedCatalog.body.find(({ key }: { key: string }) => key === 'eventsub:onfollow')).toMatchObject({ configured: { queued: true } });
    for (const invalid of [
      { trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, enabled: true, elements: [{ ...element, config: { ...element.config, layout: { x: -1, y: 0, width: 640, height: 360 } } }] },
      { trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, enabled: true, elements: [{ ...element, config: { url: 'http://example.test' } }] },
      { trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, enabled: true, elements: [{ type: 'media', durationSeconds: 5, config: {} }] },
      { trigger: { sourceType: 'command', commandId: 999 }, enabled: true, elements: [] },
    ]) {
      await expect(as('streamer', channel('/overlay/triggers'), { method: 'PUT', body: invalid })).resolves.toMatchObject({ status: 400 });
    }

    const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
    const publicConfig = await request(url, `/overlay/${token}/config`);
    expect(publicConfig.status).toBe(200);
    expect(publicConfig.headers['cache-control']).toBe('no-store');
    expect(publicConfig.body).toMatchObject({ width: 1280, height: 720, triggers: expect.arrayContaining([
      expect.objectContaining({ key: 'eventsub:onfollow', elements: [expect.objectContaining({ durationSeconds: 15, delaySeconds: 3 })] }),
      expect.objectContaining({ key: commandKey }),
    ]) });

    // The trigger belongs to the command, not to an alias: it goes only with the last alias.
    await expect(as('streamer', channel('/commands/followacho'), { method: 'DELETE' })).resolves.toMatchObject({ status: 200, body: { valueDeleted: false } });
    expect((await request(url, `/overlay/${token}/config`)).body.triggers).toHaveLength(2);
    await expect(as('streamer', channel('/commands/followage'), { method: 'DELETE' })).resolves.toMatchObject({ status: 200, body: { valueDeleted: true } });
    await expect(request(url, `/overlay/${token}/config`)).resolves.toMatchObject({ body: { triggers: [expect.objectContaining({ key: 'eventsub:onfollow' })] } });
    await expect(as('streamer', channel('/overlay/triggers/remove'), { method: 'POST', body: { trigger: { sourceType: 'eventsub', eventKey: 'ONFOLLOW' } } }))
      .resolves.toMatchObject({ status: 204 });
    await expect(request(url, `/overlay/${token}/config`)).resolves.toMatchObject({ body: { triggers: [] } });
  });

  it('rejects code uploads and serves and deletes supported media assets', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-overlay-assets-'));
    vi.stubEnv('DATA_DIR', dataDir);
    try {
      await start();
      await expect(as('streamer', channel('/overlay/assets'), {
        method: 'POST', body: '<!doctype html><h1>alert</h1>',
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-File-Name': 'alert.html' },
      })).resolves.toMatchObject({ status: 400 });
      const image = await as('streamer', channel('/overlay/assets'), {
        method: 'POST', body: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        headers: { 'Content-Type': 'image/png', 'X-File-Name': 'pixel.png' },
      });
      expect(image.status).toBe(201);
      expect(image.body).toMatchObject({ originalName: 'pixel.png', mediaType: 'image/png', sizeBytes: 8, url: expect.stringMatching(/^\/overlay-assets\/[0-9a-f-]{36}$/) });
      const imageResponse = await request(url, image.body.url);
      expect(imageResponse).toMatchObject({ status: 200, headers: { 'content-type': expect.stringMatching(/^image\/png/), 'x-content-type-options': 'nosniff' } });
      expect(Buffer.from(await (await fetch(`${url}${image.body.url}`)).arrayBuffer())).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      await expect(as('streamer', channel('/overlay/assets'))).resolves.toMatchObject({ body: [expect.objectContaining({ id: image.body.id, originalName: 'pixel.png' })] });
      await expect(as('streamer', channel(`/overlay/assets/${image.body.id}`), { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
      await expect(request(url, image.body.url)).resolves.toMatchObject({ status: 404 });
      await expect(as('streamer', channel('/overlay/assets'), { method: 'POST', body: 'not an allowed asset', headers: { 'Content-Type': 'text/plain' } }))
        .resolves.toMatchObject({ status: 400 });
    } finally {
      await application?.stop();
      application = undefined;
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
  /** The export as the panel downloads it: a ZIP with data.json and the overlay files. */
  const downloadExport = async () => {
    const response = await fetch(`${url}${channel('/export')}`, { headers: { Cookie: cookies.streamer! } });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^application\/zip/);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    return { files, data: JSON.parse(strFromU8(files['data.json']!)) };
  };
  const importFile = (bytes: Buffer, query = '') => as('streamer', channel(`/import${query}`), {
    method: 'POST', body: bytes, headers: { 'Content-Type': 'application/octet-stream' },
  });

  it('exports the channel and imports a file, reloading what the bot keeps in memory', async () => {
    await as('streamer', channel('/commands'), { method: 'POST', body: COMMAND });
    await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['extra'], definition: { response: 'Keep me' } } });
    const exported = (await downloadExport()).data;
    expect(exported).toMatchObject({ commands: expect.arrayContaining([expect.objectContaining({ aliases: ['!hola', '!hi'] })]) });

    const commandFile = { commands: [{ ...exported.commands[0], definition: { response: 'Updated greeting' } }], events: [], timers: [], lists: [] };
    await expect(importFile(Buffer.from(JSON.stringify(commandFile)), '?replaceCommands=true'))
      .resolves.toMatchObject({ status: 200, body: { commands: { replaced: 1 } } });
    expect(getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'hola')?.definition.response).toBe('Updated greeting');
    expect(getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'extra')?.definition.response).toBe('Keep me');

    const holaId = getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'hola')!.id;
    const data = { ...exported, commands: [exported.commands[0], { aliases: ['nuevo'], definition: { response: 'Nuevo' } }], settings: { aiTrigger: '@ia' } };
    await expect(importFile(Buffer.from(JSON.stringify(data)), '?force=true'))
      .resolves.toMatchObject({ status: 200, body: { commands: { added: 1, replaced: 1 } } });
    expect(getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'nuevo')).toBeDefined();
    expect(getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'hola')?.id).toBe(holaId);
    expect(getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, 'extra')).toBeUndefined();
    expect(getBootedRepos().channelSettings.getChannelSettings(OWNER_USER_ID).aiTrigger).toBe('@ia');
    expect(supervisor.reloadTimers).toHaveBeenCalledWith(OWNER_USER_ID);

    await expect(importFile(Buffer.from(JSON.stringify({ commands: 'x' })))).resolves.toMatchObject({ status: 400 });
    await expect(importFile(Buffer.from('PK not a zip'))).resolves.toMatchObject({ status: 400 });
    await expect(as('streamer', channel('/import'), { method: 'POST', body: { commands: [] } }))
      .resolves.toMatchObject({ status: 415, body: { message: 'Send the file as the raw body (application/octet-stream), not as JSON.' } });
  });

  it('carries the overlay and its files in the export archive, and imports them back', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-overlay-archive-'));
    vi.stubEnv('DATA_DIR', dataDir);
    try {
      await start();
      const command = await as('streamer', channel('/commands'), { method: 'POST', body: COMMAND });
      const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
      const image = await as('streamer', channel('/overlay/assets'), {
        method: 'POST', body: png, headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': 'alerta.png' },
      });
      expect(image.status).toBe(201);
      await as('streamer', channel('/overlay/triggers'), { method: 'PUT', body: {
        trigger: { sourceType: 'command', commandId: command.body.id }, enabled: true,
        elements: [{ type: 'media', durationSeconds: 5, config: { volume: 30 }, assetId: image.body.id }],
      } });

      const { files, data } = await downloadExport();
      const sha256 = createHash('sha256').update(png).digest('hex');
      expect(Object.keys(files).sort()).toEqual(['data.json', `overlay-assets/${sha256}`]);
      expect(data.overlay.triggers).toEqual([{ sourceType: 'command', command: '!hola', enabled: true, elements: [{ type: 'media', durationSeconds: 5, config: { volume: 30 }, asset: sha256 }] }]);

      // The same archive, into a channel whose library and overlay were emptied.
      await as('streamer', channel('/overlay/triggers/remove'), { method: 'POST', body: { trigger: { sourceType: 'command', commandId: command.body.id } } });
      await expect(as('streamer', channel(`/overlay/assets/${image.body.id}`), { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
      const archive = zipSync({ 'data.json': strToU8(JSON.stringify(data)), [`overlay-assets/${sha256}`]: new Uint8Array(png) });
      await expect(importFile(Buffer.from(archive))).resolves.toMatchObject({ status: 200, body: { overlay: { added: 1 } } });
      const assets = await as('streamer', channel('/overlay/assets'));
      expect(assets.body).toEqual([expect.objectContaining({ originalName: 'alerta.png', mediaType: 'image/png', sizeBytes: png.length })]);
      const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
      await expect(request(url, `/overlay/${token}/config`)).resolves.toMatchObject({ body: { triggers: [
        expect.objectContaining({ key: `command:${command.body.id}`, elements: [expect.objectContaining({ asset: expect.objectContaining({ id: assets.body[0].id }) })] }),
      ] } });

      // A file whose bytes do not match its name is refused before anything is written.
      const tampered = zipSync({ 'data.json': strToU8(JSON.stringify(data)), [`overlay-assets/${sha256}`]: new Uint8Array([1, 2, 3]) });
      await expect(importFile(Buffer.from(tampered), '?force=true')).resolves.toMatchObject({ status: 400 });
      await expect(as('streamer', channel('/overlay/assets'))).resolves.toMatchObject({ body: [expect.objectContaining({ id: assets.body[0].id })] });
    } finally {
      await application?.stop();
      application = undefined;
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('exports one command, event, or alert with everything it needs, and another channel imports it ready to run', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-partial-export-'));
    vi.stubEnv('DATA_DIR', dataDir);
    try {
      await start();
      const upload = async (bytes: Buffer, name: string) => (await as('streamer', channel('/overlay/assets'), {
        method: 'POST', body: bytes, headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': name },
      })).body as { id: number };
      const thanksPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
      const raidPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 2]);
      const unusedPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 3]);
      const [thanksFile, raidFile] = [await upload(thanksPng, 'gracias.png'), await upload(raidPng, 'raid.png')];
      await upload(unusedPng, 'suelto.png');
      const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

      await as('streamer', channel('/overlay/settings'), { method: 'PUT', body: { width: 1280, height: 720 } });
      await as('streamer', channel('/lists/cola'), { method: 'PUT', body: {} });
      const thanks = await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['gracias'], definition: { response: 'Gracias {user}' } } });
      await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['saludo'], definition: { response: '{command=(!gracias)} {LIST.cola.name}' } } });
      await as('streamer', channel('/commands'), { method: 'POST', body: { aliases: ['suelto'], definition: { response: 'Nada' } } });
      await as('streamer', channel('/events/eventsub/onfollow'), { method: 'PUT', body: { action: '{command=(!gracias)}' } });
      await as('streamer', channel('/timers/anuncio'), { method: 'PUT', body: { intervalMinutes: 15, action: '{command=(!saludo)}' } });
      await as('streamer', channel('/timers/otro'), { method: 'PUT', body: { intervalMinutes: 20, action: 'Hola' } });
      const media = (assetId: number) => [{ type: 'media', durationSeconds: 5, config: { volume: 30, layout: { x: 640, y: 360, width: 320, height: 180 } }, assetId }];
      for (const [trigger, assetId] of [
        [{ sourceType: 'command', commandId: thanks.body.id }, thanksFile.id],
        [{ sourceType: 'eventsub', eventKey: 'onfollow' }, thanksFile.id],
        [{ sourceType: 'eventsub', eventKey: 'onraid' }, raidFile.id],
      ] as const) {
        const saved = await as('streamer', channel('/overlay/triggers'), { method: 'PUT', body: { trigger, enabled: true, elements: media(assetId) } });
        expect(saved.status, saved.text).toBe(200);
      }

      /** A partial export as the panel downloads it. */
      const download = async (exportPath: string) => {
        const response = await fetch(`${url}${channel(`/export/${exportPath}`)}`, { headers: { Cookie: cookies.streamer! } });
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toMatch(/^application\/zip/);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const files = unzipSync(bytes);
        return { bytes, files: Object.keys(files).sort(), data: JSON.parse(strFromU8(files['data.json']!)) };
      };
      const alertNames = (data: { overlay?: { triggers: Array<{ command?: string; eventKey?: string }> } }) => data.overlay?.triggers.map((each) => each.command ?? each.eventKey);

      const command = await download('commands/saludo');
      expect(command.files).toEqual(['data.json', `overlay-assets/${sha(thanksPng)}`]);
      expect(command.data.commands.map((each: { aliases: string[] }) => each.aliases[0])).toEqual(['!gracias', '!saludo']);
      expect(command.data.lists.map((each: { name: string }) => each.name)).toEqual(['cola']);
      expect(command.data).toMatchObject({ events: [], timers: [], overlay: { width: 1280, height: 720, assets: [{ sha256: sha(thanksPng), originalName: 'gracias.png' }] } });
      expect(alertNames(command.data)).toEqual(['!gracias']);
      expect(command.data.settings).toBeUndefined();

      const event = await download('events/eventsub/onfollow');
      expect(event.files).toEqual(['data.json', `overlay-assets/${sha(thanksPng)}`]);
      expect(event.data.events).toEqual([{ sourceType: 'eventsub', eventKey: 'onfollow', action: '{command=(!gracias)}', description: '' }]);
      expect(event.data.commands.map((each: { aliases: string[] }) => each.aliases[0])).toEqual(['!gracias']);
      expect(alertNames(event.data)).toEqual(['!gracias', 'onfollow']);

      const raid = await download(encodeURIComponent('overlay/eventsub:onraid').replace('%2F', '/'));
      expect(raid.files).toEqual(['data.json', `overlay-assets/${sha(raidPng)}`]);
      expect(raid.data).toMatchObject({ commands: [], events: [], lists: [] });
      expect(alertNames(raid.data)).toEqual(['onraid']);

      const commandAlert = await download(`overlay/${encodeURIComponent(`command:${thanks.body.id}`)}`);
      expect(commandAlert.data.commands.map((each: { aliases: string[] }) => each.aliases[0])).toEqual(['!gracias']);
      expect(alertNames(commandAlert.data)).toEqual(['!gracias']);

      const timer = await download('timers/anuncio');
      expect(timer.files).toEqual(['data.json', `overlay-assets/${sha(thanksPng)}`]);
      expect(timer.data.timers).toEqual([{ name: 'anuncio', intervalMinutes: 15, minChatLines: 0, action: '{command=(!saludo)}', description: '' }]);
      expect(timer.data.commands.map((each: { aliases: string[] }) => each.aliases[0])).toEqual(['!gracias', '!saludo']);
      expect(timer.data.lists.map((each: { name: string }) => each.name)).toEqual(['cola']);
      expect(alertNames(timer.data)).toEqual(['!gracias']);

      const reactionId = (await as('streamer', channel('/reactions'), { method: 'POST', body: { phrases: ['gracias'], action: '{withevent=(!gracias)}' } })).body.id;
      const reaction = await download(`reactions/${reactionId}`);
      expect(reaction.files).toEqual(['data.json', `overlay-assets/${sha(thanksPng)}`]);
      expect(reaction.data.reactions).toEqual([{ phrases: ['gracias'], action: '{withevent=(!gracias)}', description: '', cooldownSeconds: 30 }]);
      expect(alertNames(reaction.data)).toEqual(['!gracias']);

      const list = await download('lists/cola');
      expect(list.files).toEqual(['data.json']);
      expect(list.data).toMatchObject({ commands: [], events: [], timers: [], lists: [{ name: 'cola', isAvailable: true, items: [] }] });
      expect(list.data.overlay).toBeUndefined();

      for (const missing of ['timers/nada', 'reactions/999', 'lists/nada', 'commands/nada', 'events/eventsub/onsub', 'overlay/eventsub%3Aonsub', 'overlay/builtin%3Ahelp', 'overlay/nada', `overlay/command%3A${thanks.body.id + 99}`]) {
        await expect(as('streamer', channel(`/export/${missing}`)), missing).resolves.toMatchObject({ status: 404 });
      }
      await expect(as('streamer', channel('/export/events/otro/onfollow'))).resolves.toMatchObject({ status: 400 });

      // Another account imports them into its own channel, of other canvases.
      const otherId = (await getBootedRepos().users.getUserByTwitchId('3003'))!.id;
      const importInto = (bytes: Uint8Array, query = '') => as('other', `/api/channels/${otherPublicId}/import${query}`, {
        method: 'POST', body: Buffer.from(bytes), headers: { 'Content-Type': 'application/octet-stream' },
      });
      const otherSettings = (size: { width: number; height: number }) => as('other', `/api/channels/${otherPublicId}/overlay/settings`, { method: 'PUT', body: size });
      const otherAlerts = async () => {
        const token = await getBootedRepos().channels.getOverlayToken(otherId);
        return (await request(url, `/overlay/${token}/config`)).body.triggers as Array<{ key: string; elements: Array<{ config: Record<string, unknown>; asset?: { url: string } }> }>;
      };

      // Same proportions, twice the size: the boxes scale.
      expect((await otherSettings({ width: 2560, height: 1440 })).status).toBe(200);
      await expect(importInto(event.bytes)).resolves.toMatchObject({
        status: 200, body: { commands: { added: 1 }, events: { added: 1 }, lists: { added: 0 }, overlay: { added: 2 } },
      });
      expect(getBootedRepos().chatCommands.getChatCommand(otherId, 'gracias')?.definition.response).toBe('Gracias {user}');
      await expect(getBootedRepos().chatEvents.getChatEvents(otherId)).resolves.toEqual([expect.objectContaining({ eventKey: 'onfollow', action: '{command=(!gracias)}' })]);
      const graciasId = getBootedRepos().chatCommands.getChatCommand(otherId, 'gracias')!.id;
      let alerts = await otherAlerts();
      expect(alerts.map(({ key }) => key).sort()).toEqual([`command:${graciasId}`, 'eventsub:onfollow']);
      for (const each of alerts) expect(each.elements[0]!.config).toEqual({ volume: 30, layout: { x: 1280, y: 720, width: 640, height: 360 } });
      const library = (await as('other', `/api/channels/${otherPublicId}/overlay/assets`)).body as Array<{ originalName: string; url: string }>;
      expect(library.map(({ originalName }) => originalName)).toEqual(['gracias.png']);
      expect(Buffer.from(await (await fetch(`${url}${library[0]!.url}`)).arrayBuffer())).toEqual(thanksPng);

      // Other proportions: the box goes back to the default one.
      expect((await otherSettings({ width: 1080, height: 1920 })).status).toBe(200);
      await expect(importInto(raid.bytes)).resolves.toMatchObject({ status: 200, body: { overlay: { added: 1 } } });
      alerts = await otherAlerts();
      expect(alerts.find(({ key }) => key === 'eventsub:onraid')!.elements[0]!.config).toEqual({ volume: 30 });

      // The command's export brings what was missing; without replacing, the alert it has stays.
      await expect(importInto(command.bytes)).resolves.toMatchObject({
        status: 200, body: { commands: { added: 1, skipped: 1 }, lists: { added: 1 }, overlay: { added: 0, skipped: 1 } },
      });
      expect(getBootedRepos().chatCommands.getChatCommand(otherId, 'saludo')?.definition.response).toBe('{command=(!gracias)} {LIST.cola.name}');
      expect(getBootedRepos().chatCommands.getChatCommand(otherId, 'suelto')).toBeUndefined();
      // Replacing commands replaces their alerts too, fitted to this canvas, and keeps the command's ID.
      await expect(importInto(command.bytes, '?replaceCommands=true')).resolves.toMatchObject({
        status: 200, body: { commands: { replaced: 2 }, overlay: { added: 0, replaced: 1 } },
      });
      alerts = await otherAlerts();
      expect(alerts.find(({ key }) => key === `command:${graciasId}`)!.elements[0]!.config).toEqual({ volume: 30 });
      expect(alerts).toHaveLength(3);
      // A timer comes with its commands, and the bot reloads the timers.
      await expect(importInto(timer.bytes)).resolves.toMatchObject({ status: 200, body: { timers: { added: 1 }, commands: { skipped: 2 } } });
      expect(supervisor.reloadTimers).toHaveBeenCalledWith(otherId);
      await expect(as('other', `/api/channels/${otherPublicId}/timers`)).resolves.toMatchObject({ body: [expect.objectContaining({ name: 'anuncio' })] });
      // The bot had already read that the channel had no reactions: the import makes it read them again.
      await expect(getBootedRepos().chatReactions.getChatReactions(otherId)).resolves.toEqual([]);
      await expect(importInto(reaction.bytes)).resolves.toMatchObject({ status: 200, body: { reactions: { added: 1 }, commands: { skipped: 1 } } });
      await expect(getBootedRepos().chatReactions.getChatReactions(otherId)).resolves.toEqual([expect.objectContaining({ phrases: ['gracias'] })]);
      // Nothing of the first channel changed.
      expect((await as('streamer', channel('/overlay/assets'))).body).toHaveLength(3);
    } finally {
      await application?.stop();
      application = undefined;
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('imports files larger than Express\'s default body limit', async () => {
    const commands = Array.from({ length: 300 }, (_, index) => ({
      aliases: [`grande${index}`], definition: { response: `Respuesta ${index} ${'x'.repeat(400)}` },
    }));
    const data = { commands, events: [], timers: [], lists: [] };
    expect(JSON.stringify(data).length).toBeGreaterThan(100 * 1024);
    await expect(importFile(Buffer.from(JSON.stringify(data))))
      .resolves.toMatchObject({ status: 200, body: { commands: { added: 300, skipped: 0 } } });
  });

  it('shows the status of the bot and sends messages as the bot', async () => {
    await expect(as('streamer', channel('/status'))).resolves.toMatchObject({ status: 200, body: { running: true, online: false, paused: null } });
    await expect(as('streamer', channel('/messages'), { method: 'POST', body: { text: ' Hola chat ' } })).resolves.toMatchObject({ status: 204 });
    expect(supervisor.say).toHaveBeenCalledWith(OWNER_USER_ID, 'Hola chat');
    supervisor.say.mockResolvedValue(false);
    await expect(as('streamer', channel('/messages'), { method: 'POST', body: { text: 'Hola' } }))
      .resolves.toMatchObject({ status: 503, body: { message: 'The bot does not run this channel.' } });
    await expect(as('streamer', channel('/messages'), { method: 'POST', body: { text: '' } })).resolves.toMatchObject({ status: 400 });
  });
});

describe('bot pause', () => {
  beforeEach(() => start());

  it('lets the broadcaster pause and resume the bot, showing the stored pause', async () => {
    supervisor.pauseChannel.mockImplementation(async (channelId) => { await getBootedServices().channels.pause(channelId, 'manual'); });
    supervisor.resumeChannel.mockImplementation(async (channelId) => { await getBootedServices().channels.resume(channelId); });
    await expect(as('streamer', channel('/status/pause'), { method: 'POST' })).resolves.toMatchObject({ status: 201, body: { paused: 'manual' } });
    expect(supervisor.pauseChannel).toHaveBeenCalledWith(OWNER_USER_ID, 'manual');
    await getBootedRepos().channelSettings.saveChannelSettings(OWNER_USER_ID, { allowModPanel: true });
    await expect(as('mod', channel('/status'))).resolves.toMatchObject({ body: { paused: 'manual' } });
    await expect(as('mod', channel('/status/resume'), { method: 'POST' })).resolves.toMatchObject({ status: 403 });
    await expect(as('streamer', channel('/status/resume'), { method: 'POST' })).resolves.toMatchObject({ status: 201, body: { paused: null } });
    expect(supervisor.resumeChannel).toHaveBeenCalledWith(OWNER_USER_ID);
  });

  it('counts panel use as activity, waking a channel paused for inactivity but not a manual pause', async () => {
    const { channels } = getBootedServices();
    await channels.pause(OWNER_USER_ID, 'inactive', 1000);
    await execute('UPDATE channel_state SET last_active_at = 0');
    await as('streamer', channel('/commands'));
    await vi.waitFor(() => expect(supervisor.resumeChannel).toHaveBeenCalledWith(OWNER_USER_ID));

    const [{ last_active_at: before }] = await query<{ last_active_at: number }>('SELECT last_active_at FROM channel_state WHERE user_id = ?', [OWNER_USER_ID]);
    await as('streamer', channel('/commands'));
    // Stored at most once an hour per channel.
    await expect(query('SELECT last_active_at FROM channel_state WHERE user_id = ?', [OWNER_USER_ID])).resolves.toEqual([{ last_active_at: before }]);

    await as('other', `/api/channels/${otherPublicId}/commands`);
    await vi.waitFor(async () => {
      const [{ last_active_at: at }] = await query<{ last_active_at: number }>('SELECT last_active_at FROM channel_state WHERE user_id != ?', [OWNER_USER_ID]);
      expect(at).toBeGreaterThan(Date.now() - 60_000);
    });
    expect(supervisor.resumeChannel).toHaveBeenCalledTimes(1);
  });
});

describe('permissions of the logins', () => {
  const BOT_SCOPES = ['chat:read', 'chat:edit', 'clips:edit', 'moderator:read:followers', 'moderator:manage:banned_users'];
  const missing = async () => (await as('streamer', channel('/login-permissions'))).body;
  /** Logs the bot in with these scopes, as an old login would have left it. */
  const botLogin = async (scopes: string[]) => {
    mockTwitchAccounts(network, { ...ACCOUNTS, botty: { user_id: '2002', login: 'botty', scopes } });
    await getBootedRepos().tokens.saveAccountTokens({ user_id: '2002', login: 'botty' }, { access_token: 'botty-a', refresh_token: 'botty-r' });
    // The new mock forgot what the streamer's login granted.
    cookies.streamer = await panelLogin(url, 'streamer');
  };

  beforeEach(() => start());

  it('has nothing to say when both accounts granted everything', async () => {
    await botLogin(BOT_SCOPES);
    await expect(missing()).resolves.toEqual({ missing: [] });
  });

  it('names the account whose login is older than a permission', async () => {
    await botLogin(BOT_SCOPES.filter((scope) => scope !== 'clips:edit'));
    await expect(missing()).resolves.toEqual({ missing: ['bot'] });
    mockTwitchAccounts(network, {
      streamer: { ...ACCOUNTS.streamer, scopes: ['channel:manage:broadcast'] }, botty: { user_id: '2002', login: 'botty', scopes: BOT_SCOPES },
    });
    await expect(missing()).resolves.toEqual({ missing: ['broadcaster'] });
  });

  it('counts a bot that is the broadcaster once, with the permissions of both', async () => {
    const { channels } = getBootedRepos();
    await channels.assignBotToChannel(OWNER_USER_ID, await channels.ensureBot(OWNER_USER_ID));
    // An older login of the broadcaster alone did not ask for the bot's chat permissions.
    mockTwitchAccounts(network, { ...ACCOUNTS, streamer: { ...ACCOUNTS.streamer, scopes: ['channel:manage:broadcast'] } });
    await expect(missing()).resolves.toEqual({ missing: ['broadcaster'] });
    // The panel login asks for both.
    mockTwitchAccounts(network, ACCOUNTS);
    cookies.streamer = await panelLogin(url, 'streamer');
    await expect(missing()).resolves.toEqual({ missing: [] });
  });

  it('has nothing to say when Twitch does not answer', async () => {
    network.use(
      mock.get('https://id.twitch.tv/oauth2/validate', () => HttpResponse.error()),
      mock.post('https://id.twitch.tv/oauth2/token', () => HttpResponse.error()),
    );
    await expect(as('streamer', channel('/login-permissions'))).resolves.toMatchObject({ status: 200, body: { missing: [] } });
    expect(logger.warn).toHaveBeenCalledWith('The permissions of streamer could not be read:', expect.anything());
  });
});

describe('channel API without the bot (mode api)', () => {
  beforeEach(() => start('api'));

  it('stores a pause for the next start, and a panel request ends an inactivity pause', async () => {
    await expect(as('streamer', channel('/status/pause'), { method: 'POST' })).resolves.toMatchObject({ status: 201, body: { running: false, paused: 'manual' } });
    await expect(getBootedServices().channels.getState(OWNER_USER_ID)).resolves.toMatchObject({ pause: { reason: 'manual' } });
    await expect(as('streamer', channel('/status/resume'), { method: 'POST' })).resolves.toMatchObject({ body: { paused: null } });
    expect(supervisor.pauseChannel).not.toHaveBeenCalled();
  });

  it('stores timers for the next start, and cannot send messages', async () => {
    await expect(as('streamer', channel('/timers/redes'), { method: 'PUT', body: { intervalMinutes: 15, action: 'Seguime' } }))
      .resolves.toMatchObject({ status: 200 });
    expect(logger.warn).toHaveBeenCalledWith('The bot does not run in this process: the timers change after it restarts.');
    expect(await query('SELECT name FROM chat_timer')).toEqual([{ name: 'redes' }]);
    await expect(as('streamer', channel('/status'))).resolves.toMatchObject({ body: { running: false, online: false, paused: null } });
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
    supervisor.options.onStatusChange!(OWNER_USER_ID, { running: true, online: true, paused: null });
    await expect(message).resolves.toEqual({ type: 'channel.status', channelId: ownerPublicId, status: { running: true, online: true, paused: null } });

    message = nextMessage(panel);
    supervisor.options.onChannelChange!(OWNER_USER_ID, 'commands');
    await expect(message).resolves.toEqual({ type: 'channel.changed', channelId: ownerPublicId, resource: 'commands' });

    message = nextMessage(panel);
    await (supervisor.options.overlays as BotEventsServer).sendCommandExecuted(OWNER_USER_ID, {
      command: 'hola', source: 'chat', data: {}, response: 'Hola TWITCH_USER_ACCESS_TOKEN=abc', overlayTriggers: [],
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
