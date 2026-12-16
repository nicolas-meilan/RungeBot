import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatCommandDefinition } from '@runge-bot/core/services/chatCommandExecutor';
import type { CreateCommand } from '@runge-bot/contracts/channels';
import { getScopesForRoles } from '@runge-bot/twitch/auth';
import { twitchPreset, twitchPresets } from '../../../apps/web/src/content/commands/twitchPresets';
import type { DocUser } from '../../../apps/web/src/docs/model';
import { BOT_ID, bootApp, createTestChannel, getBootedServices, OWNER_ID, OWNER_USER_ID } from '../../helpers/app';
import { createFakeChat } from '../../helpers/chat';
import { docChatUser } from '../../helpers/docs';
import { useMockNetwork } from '../../helpers/network';

// Every Twitch preset of the panel, created as the panel does and run in the chat: what it asks Twitch
// (with whose token, which scope, and which body) and what it answers.

const network = useMockNetwork();
const LANGUAGES = ['es', 'en'] as const;
type Language = typeof LANGUAGES[number];

/** The scope Twitch's reference asks for in each endpoint the presets use; undefined when any token works. */
const SCOPES: Record<string, string | undefined> = {
  'PATCH channels': 'channel:manage:broadcast',
  'GET channels': undefined,
  'GET games': undefined,
  'GET users': undefined,
  'GET streams': undefined,
  'GET clips': undefined,
  'GET videos': undefined,
  'GET schedule': undefined,
  'POST streams/markers': 'channel:manage:broadcast',
  'POST clips': 'clips:edit',
  'GET channels/followers': 'moderator:read:followers',
  'GET subscriptions': 'channel:read:subscriptions',
  'GET bits/leaderboard': 'bits:read',
  'GET channels/vips': 'channel:manage:vips',
  'POST channels/vips': 'channel:manage:vips',
  'DELETE channels/vips': 'channel:manage:vips',
  'POST moderation/bans': 'moderator:manage:banned_users',
  'DELETE moderation/bans': 'moderator:manage:banned_users',
};

const ANA = { 'GET users': { data: [{ id: '111' }] } };
const YEAR_AGO = '2025-12-16T12:00:00Z';

interface Case {
  user?: DocUser;
  /** What is typed after the command. */
  input?: string;
  online?: boolean;
  /** Twitch's answers by endpoint; 204 without a body for the others. */
  answers?: Record<string, unknown>;
  /** The last request: its endpoint, some of its query, and its whole body. */
  last: { endpoint: string; query?: Record<string, string>; body?: unknown };
  reply: Record<Language, string> | string;
}

const CASES: Record<string, Case> = {
  title: {
    user: 'mod', input: 'Ranked 24/7, hoy', last: { endpoint: 'PATCH channels', body: { title: 'Ranked 24/7, hoy' } },
    reply: { es: '✏️ Título nuevo: Ranked 24/7, hoy', en: '✏️ New title: Ranked 24/7, hoy' },
  },
  category: {
    user: 'mod', input: 'VALORANT', answers: { 'GET games': { data: [{ id: '516575' }] } },
    last: { endpoint: 'PATCH channels', body: { game_id: '516575' } },
    reply: { es: '🎮 Categoría nueva: VALORANT', en: '🎮 New category: VALORANT' },
  },
  tags: {
    user: 'mod', input: 'fps, ranked', last: { endpoint: 'PATCH channels', body: { tags: ['fps', 'ranked'] } },
    reply: { es: '🏷️ Tags nuevos: fps, ranked', en: '🏷️ New tags: fps, ranked' },
  },
  language: {
    user: 'mod', input: 'es', last: { endpoint: 'PATCH channels', body: { broadcaster_language: 'es' } },
    reply: { es: '🌐 Idioma nuevo: es', en: '🌐 New language: es' },
  },
  marker: {
    user: 'mod', input: 'Ace', answers: { 'POST streams/markers': { data: [{ id: '1' }] } },
    last: { endpoint: 'POST streams/markers', body: { user_id: OWNER_ID, description: 'Ace' } },
    reply: { es: '📍 Marcador agregado', en: '📍 Marker added' },
  },
  clip: {
    user: 'subscriber', online: true, answers: { 'POST clips': { data: [{ id: 'Awkward' }] } },
    last: { endpoint: 'POST clips' }, reply: '🎬 Clip: https://clips.twitch.tv/Awkward',
  },
  playing: {
    answers: { 'GET channels': { data: [{ game_name: 'VALORANT', title: 'Ranked' }] } },
    last: { endpoint: 'GET channels' }, reply: '🎮 VALORANT: Ranked',
  },
  uptime: {
    answers: { 'GET streams': { data: [{ started_at: '2026-12-16T10:30:00Z' }] } },
    last: { endpoint: 'GET streams', query: { user_id: OWNER_ID } },
    reply: { es: '🔴 En vivo desde hace 1 hora y 30 minutos', en: '🔴 Live for 1 hour and 30 minutes' },
  },
  viewers: {
    answers: { 'GET streams': { data: [{ started_at: '2026-12-16T10:30:00Z', viewer_count: 42 }] } },
    last: { endpoint: 'GET streams', query: { user_id: OWNER_ID } }, reply: { es: '👀 Espectadores: 42', en: '👀 Viewers: 42' },
  },
  followers: {
    answers: { 'GET channels/followers': { total: 1234, data: [] } },
    last: { endpoint: 'GET channels/followers' }, reply: { es: '💜 Seguidores: 1234', en: '💜 Followers: 1234' },
  },
  followage: {
    answers: { 'GET channels/followers': { total: 9, data: [{ followed_at: YEAR_AGO }] } },
    last: { endpoint: 'GET channels/followers', query: { user_id: docChatUser('viewer').id } },
    reply: {
      es: `💜 ¡@${docChatUser('viewer').username} sigue a @streamer desde hace 1 año! Gracias por ser parte de la comunidad.`,
      en: `💜 @${docChatUser('viewer').username} has followed @streamer for 1 year! Thanks for being part of the community.`,
    },
  },
  'followage-of': {
    input: '@Ana', answers: { ...ANA, 'GET channels/followers': { total: 9, data: [{ followed_at: YEAR_AGO }] } },
    last: { endpoint: 'GET channels/followers', query: { user_id: '111' } },
    reply: { es: '💜 @Ana sigue el canal desde hace 1 año', en: '💜 @Ana has followed the channel for 1 year' },
  },
  'account-age': {
    answers: { 'GET users': { data: [{ created_at: YEAR_AGO }] } },
    last: { endpoint: 'GET users', query: { id: docChatUser('viewer').id } },
    reply: {
      es: `🎂 La cuenta de @${docChatUser('viewer').username} existe desde hace 1 año`,
      en: `🎂 The account of @${docChatUser('viewer').username} has existed for 1 year`,
    },
  },
  subs: {
    user: 'mod', answers: { 'GET subscriptions': { total: 77, data: [] } },
    last: { endpoint: 'GET subscriptions' }, reply: { es: '⭐ Suscripciones: 77', en: '⭐ Subscriptions: 77' },
  },
  'my-sub': {
    answers: { 'GET subscriptions': { data: [{ tier: '2000' }] } },
    last: { endpoint: 'GET subscriptions', query: { user_id: docChatUser('viewer').id } },
    reply: {
      es: `⭐ @${docChatUser('viewer').username} tiene una suscripción de tier 2`,
      en: `⭐ @${docChatUser('viewer').username} is subscribed at tier 2`,
    },
  },
  'top-bits': {
    answers: { 'GET bits/leaderboard': { data: [{ user_name: 'Ana', score: 900 }, { user_name: 'Beto', score: 100 }] } },
    last: { endpoint: 'GET bits/leaderboard' }, reply: '💎 Top bits: 1. Ana, 2. Beto',
  },
  'top-clip': {
    answers: { 'GET clips': { data: [{ title: 'Ace', url: 'https://clips.twitch.tv/Ace' }] } },
    last: { endpoint: 'GET clips' }, reply: '🎬 Ace: https://clips.twitch.tv/Ace',
  },
  'last-vod': {
    answers: { 'GET videos': { data: [{ title: 'Ranked', url: 'https://www.twitch.tv/videos/1' }] } },
    last: { endpoint: 'GET videos', query: { user_id: OWNER_ID, type: 'archive' } }, reply: '📺 Ranked: https://www.twitch.tv/videos/1',
  },
  'next-stream': {
    answers: { 'GET schedule': { data: { segments: [{ start_time: '2026-12-18T12:00:00Z', title: 'Ranked' }] } } },
    last: { endpoint: 'GET schedule' }, reply: { es: '📅 Próximo stream en 2 días: Ranked', en: '📅 Next stream in 2 days: Ranked' },
  },
  'shoutout-text': {
    user: 'mod', input: '@Ana',
    answers: { ...ANA, 'GET channels': { data: [{ broadcaster_name: 'Ana', broadcaster_login: 'ana', game_name: 'Chess' }] } },
    last: { endpoint: 'GET channels', query: { broadcaster_id: '111' } },
    reply: {
      es: '💜 Sigan a Ana en https://twitch.tv/ana (última categoría: Chess)',
      en: '💜 Go follow Ana at https://twitch.tv/ana (last category: Chess)',
    },
  },
  vip: {
    user: 'broadcaster', input: 'ana', answers: ANA, last: { endpoint: 'POST channels/vips', query: { user_id: '111' } },
    reply: { es: '👑 ana ahora es VIP', en: '👑 ana is now VIP' },
  },
  unvip: {
    user: 'broadcaster', input: 'ana', answers: ANA, last: { endpoint: 'DELETE channels/vips', query: { user_id: '111' } },
    reply: { es: 'ana ya no es VIP', en: 'ana is no longer VIP' },
  },
  vips: {
    user: 'mod', answers: { 'GET channels/vips': { data: [{ user_name: 'Ana' }, { user_name: 'Beto' }] } },
    last: { endpoint: 'GET channels/vips' }, reply: '👑 VIPs: Ana, Beto',
  },
  timeout: {
    user: 'mod', input: 'ana / 60', answers: { ...ANA, 'POST moderation/bans': { data: [{}] } },
    last: { endpoint: 'POST moderation/bans', body: { data: { user_id: '111', duration: 60 } } },
    reply: { es: '⏳ ana tiene un timeout de 60 segundos', en: '⏳ ana is timed out for 60 seconds' },
  },
  ban: {
    user: 'mod', input: 'ana', answers: { ...ANA, 'POST moderation/bans': { data: [{}] } },
    last: { endpoint: 'POST moderation/bans', body: { data: { user_id: '111' } } },
    reply: { es: '🔨 ana tiene un ban', en: '🔨 ana is banned' },
  },
  unban: {
    user: 'mod', input: 'ana', answers: ANA, last: { endpoint: 'DELETE moderation/bans', query: { user_id: '111' } },
    reply: { es: '✅ ana puede volver a escribir', en: '✅ ana can chat again' },
  },
};

interface SentRequest {
  endpoint: string;
  query: Record<string, string>;
  headers: Headers;
  body: unknown;
}

/** Twitch's API: records each request and gives the answer of its endpoint (a status alone, for a number). */
const mockTwitchApi = (answers: Record<string, unknown> = {}): SentRequest[] => {
  const sent: SentRequest[] = [];
  network.use(http.all('https://api.twitch.tv/helix/*', async ({ request }) => {
    const url = new URL(request.url);
    const endpoint = `${request.method} ${url.pathname.replace('/helix/', '')}`;
    const text = await request.text();
    sent.push({ endpoint, query: Object.fromEntries(url.searchParams), headers: request.headers, body: text ? JSON.parse(text) : undefined });
    const answer = answers[endpoint];
    if (typeof answer === 'number') return HttpResponse.json({ status: answer }, { status: answer });
    return answer === undefined ? new HttpResponse(null, { status: 204 }) : HttpResponse.json(answer as Record<string, unknown>);
  }));
  return sent;
};

const addCommands = async (commands: CreateCommand[]) => {
  for (const { aliases, definition, description, allowedRoles, isSubcommand } of commands) {
    await getBootedServices().commands.addCommand(
      OWNER_USER_ID, aliases, definition as ChatCommandDefinition, description, allowedRoles, isSubcommand,
    );
  }
};

/** Creates the preset and runs it in the chat; gives what the bot answered. */
const runPreset = async (language: Language, id: string, { user = 'viewer', input = '', online = false }: Partial<Case>) => {
  const { command, subcommands } = twitchPreset(language, id);
  await addCommands([...subcommands, command]);
  const { executeCommand } = await import('@runge-bot/core/commandDispatcher');
  const chat = createFakeChat();
  await executeCommand({
    chat: chat.client, channel: createTestChannel({ stream: { isOnline: online } }), user: docChatUser(user), command: `!${command.aliases[0]}`, value: input,
  });
  return chat.messages();
};

/** The account whose token a request carries, checking that the token may do what it asks. */
const expectAuthorized = ({ endpoint, query, headers }: SentRequest) => {
  expect(SCOPES, 'every endpoint has its scope here').toHaveProperty([endpoint]);
  expect(headers.get('Client-Id')).toBe('test-client-id');
  const role = headers.get('Authorization') === 'Bearer bot-token' ? 'bot' : 'broadcaster';
  if (role === 'broadcaster') expect(headers.get('Authorization')).toBe('Bearer user-token');
  const scope = SCOPES[endpoint];
  if (scope) expect(getScopesForRoles([role]), `${endpoint} with the ${role}'s token`).toContain(scope);
  // Twitch wants the token of the account in moderator_id.
  if (query.moderator_id) expect(query.moderator_id).toBe(role === 'bot' ? BOT_ID : OWNER_ID);
};

beforeEach(async () => {
  await bootApp();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-16T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(LANGUAGES)('Twitch presets (%s)', (language) => {
  it('has a case for each one, with unique IDs and names', () => {
    const presets = twitchPresets(language);
    expect(presets.map(({ id }) => id).sort()).toEqual(Object.keys(CASES).sort());
    const names = [
      ...presets.flatMap(({ command }) => command.aliases),
      ...new Set(presets.flatMap(({ subcommands }) => subcommands.flatMap(({ aliases }) => aliases))),
    ];
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(Object.keys(CASES))('%s asks Twitch with the right account and answers', async (id) => {
    const preset = CASES[id]!;
    const sent = mockTwitchApi(preset.answers);
    const messages = await runPreset(language, id, preset);
    sent.forEach(expectAuthorized);
    const last = sent.at(-1)!;
    expect(last.endpoint).toBe(preset.last.endpoint);
    expect(last.query).toMatchObject(preset.last.query ?? {});
    expect(last.body).toEqual(preset.last.body);
    const reply = typeof preset.reply === 'string' ? preset.reply : preset.reply[language];
    expect(messages).toEqual(reply ? [reply] : []);
  });

  it.each(Object.entries(CASES).map(([id, preset]) => [id, preset] as const))('%s answers with its error when Twitch refuses', async (id, preset) => {
    const sent = mockTwitchApi({ ...preset.answers, [preset.last.endpoint]: 403 });
    const [message, ...others] = await runPreset(language, id, preset);
    expect(sent.at(-1)!.endpoint).toBe(preset.last.endpoint);
    expect(others).toEqual([]);
    expect(message).toContain('(error 403)');
  });
});

describe('Twitch presets without data', () => {
  it.each([
    ['uptime', { 'GET streams': { data: [] } }, 'The stream is offline'],
    ['viewers', { 'GET streams': { data: [] } }, 'The stream is offline'],
    ['my-sub', { 'GET subscriptions': { data: [] } }, /^@.+, you are not subscribed to this channel\.$/],
    ['top-bits', { 'GET bits/leaderboard': { data: [] } }, 'Nobody has cheered bits yet.'],
    ['top-clip', { 'GET clips': { data: [] } }, 'The channel has no clips yet.'],
    ['last-vod', { 'GET videos': { data: [] } }, 'The channel has no stored streams.'],
    ['next-stream', { 'GET schedule': 404 }, 'There are no scheduled streams.'],
    ['next-stream', { 'GET schedule': { data: { segments: null } } }, 'There are no scheduled streams.'],
  ])('%s says so', async (id, answers, reply) => {
    mockTwitchApi(answers);
    const [message] = await runPreset('en', id, {});
    if (typeof reply === 'string') expect(message).toBe(reply);
    else expect(message).toMatch(reply);
  });

  it('a marker needs no description', async () => {
    const sent = mockTwitchApi({ 'POST streams/markers': { data: [] } });
    await expect(runPreset('en', 'marker', { user: 'mod' })).resolves.toEqual(['📍 Marker added']);
    expect(sent.at(-1)!.body).toEqual({ user_id: OWNER_ID });
  });

  it('an unknown user reaches Twitch as no ID, and the command answers with its error', async () => {
    const sent = mockTwitchApi({ 'GET users': { data: [] }, 'POST channels/vips': 400 });
    await expect(runPreset('en', 'vip', { user: 'broadcaster', input: 'nobody' })).resolves.toEqual(['Could not give VIP to nobody (error 400)']);
    expect(sent.at(-1)!.query.user_id).toBe('unknown');
  });
});
