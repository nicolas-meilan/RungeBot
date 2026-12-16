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
  'POST chat/announcements': 'moderator:manage:announcements',
  'POST chat/shoutouts': 'moderator:manage:shoutouts',
  'POST moderation/moderators': 'channel:manage:moderators',
  'DELETE moderation/moderators': 'channel:manage:moderators',
  'PATCH chat/settings': 'moderator:manage:chat_settings',
  'PUT moderation/shield_mode': 'moderator:manage:shield_mode',
  'DELETE moderation/chat': 'moderator:manage:chat_messages',
  'POST moderation/warnings': 'moderator:manage:warnings',
  'POST moderation/blocked_terms': 'moderator:manage:blocked_terms',
  'POST raids': 'channel:manage:raids',
  'DELETE raids': 'channel:manage:raids',
  'POST channels/commercial': 'channel:edit:commercial',
  'GET channels/ads': 'channel:read:ads',
  'POST channels/ads/schedule/snooze': 'channel:manage:ads',
  'GET polls': 'channel:manage:polls',
  'POST polls': 'channel:manage:polls',
  'PATCH polls': 'channel:manage:polls',
  'GET predictions': 'channel:manage:predictions',
  'POST predictions': 'channel:manage:predictions',
  'PATCH predictions': 'channel:manage:predictions',
};

const ANA = { 'GET users': { data: [{ id: '111' }] } };
const PREDICTION = { 'GET predictions': { data: [{ id: 'p1', outcomes: [{ id: 'o1' }, { id: 'o2' }] }] } };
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
  announcement: {
    user: 'mod', input: 'Sorteo 24/7', last: { endpoint: 'POST chat/announcements', query: { moderator_id: OWNER_ID }, body: { message: 'Sorteo 24/7' } }, reply: '',
  },
  shoutout: {
    user: 'mod', input: 'ana', answers: ANA,
    last: { endpoint: 'POST chat/shoutouts', query: { from_broadcaster_id: OWNER_ID, to_broadcaster_id: '111', moderator_id: OWNER_ID } },
    reply: { es: '📣 Shoutout para ana', en: '📣 Shoutout to ana' },
  },
  mod: {
    user: 'broadcaster', input: 'ana', answers: ANA, last: { endpoint: 'POST moderation/moderators', query: { user_id: '111' } },
    reply: { es: '🛡️ ana ahora modera el canal', en: '🛡️ ana is now a moderator' },
  },
  unmod: {
    user: 'broadcaster', input: 'ana', answers: ANA, last: { endpoint: 'DELETE moderation/moderators', query: { user_id: '111' } },
    reply: { es: 'ana ya no modera el canal', en: 'ana is no longer a moderator' },
  },
  slow: {
    user: 'mod', input: '10', last: { endpoint: 'PATCH chat/settings', query: { moderator_id: OWNER_ID }, body: { slow_mode: true, slow_mode_wait_time: 10 } },
    reply: { es: '🐢 Modo lento: un mensaje cada 10 segundos', en: '🐢 Slow mode: one message every 10 seconds' },
  },
  'slow-off': {
    user: 'mod', last: { endpoint: 'PATCH chat/settings', body: { slow_mode: false } }, reply: { es: 'Modo lento desactivado', en: 'Slow mode off' },
  },
  'followers-only': {
    user: 'mod', input: '0', last: { endpoint: 'PATCH chat/settings', body: { follower_mode: true, follower_mode_duration: 0 } },
    reply: { es: '💜 Chat solo para seguidores de hace 0 minutos o más', en: '💜 Chat only for followers of 0 minutes or more' },
  },
  'followers-only-off': {
    user: 'mod', last: { endpoint: 'PATCH chat/settings', body: { follower_mode: false } },
    reply: { es: 'El chat ya no es solo para seguidores', en: 'The chat is no longer followers-only' },
  },
  'subs-only': {
    user: 'mod', last: { endpoint: 'PATCH chat/settings', body: { subscriber_mode: true } },
    reply: { es: '⭐ Chat solo para suscriptores', en: '⭐ Subscribers-only chat' },
  },
  'subs-only-off': {
    user: 'mod', last: { endpoint: 'PATCH chat/settings', body: { subscriber_mode: false } },
    reply: { es: 'El chat ya no es solo para suscriptores', en: 'The chat is no longer subscribers-only' },
  },
  'emotes-only': {
    user: 'mod', last: { endpoint: 'PATCH chat/settings', body: { emote_mode: true } },
    reply: { es: '😀 Chat solo con emotes', en: '😀 Emote-only chat' },
  },
  'emotes-only-off': {
    user: 'mod', last: { endpoint: 'PATCH chat/settings', body: { emote_mode: false } },
    reply: { es: 'El chat ya no es solo con emotes', en: 'The chat is no longer emote-only' },
  },
  shield: {
    user: 'mod', last: { endpoint: 'PUT moderation/shield_mode', query: { moderator_id: OWNER_ID }, body: { is_active: true } },
    reply: { es: '🛡️ Modo escudo activado', en: '🛡️ Shield mode on' },
  },
  'shield-off': {
    user: 'mod', last: { endpoint: 'PUT moderation/shield_mode', body: { is_active: false } },
    reply: { es: 'Modo escudo desactivado', en: 'Shield mode off' },
  },
  'clear-chat': {
    user: 'mod', last: { endpoint: 'DELETE moderation/chat', query: { moderator_id: OWNER_ID } }, reply: { es: '🧹 Chat limpio', en: '🧹 Chat cleared' },
  },
  warn: {
    user: 'mod', input: 'ana / spam', answers: ANA,
    last: { endpoint: 'POST moderation/warnings', query: { moderator_id: OWNER_ID }, body: { data: { user_id: '111', reason: 'spam' } } },
    reply: { es: '⚠️ ana, tienes una advertencia: spam', en: '⚠️ ana, you have a warning: spam' },
  },
  'block-term': {
    user: 'mod', input: 'spoiler del final', last: { endpoint: 'POST moderation/blocked_terms', query: { moderator_id: OWNER_ID }, body: { text: 'spoiler del final' } },
    reply: { es: '🚫 Término bloqueado', en: '🚫 Term blocked' },
  },
  raid: {
    user: 'broadcaster', input: 'ana', answers: ANA,
    last: { endpoint: 'POST raids', query: { from_broadcaster_id: OWNER_ID, to_broadcaster_id: '111' } },
    reply: { es: '🚀 ¡Nos vamos de raid con ana!', en: '🚀 We are raiding ana!' },
  },
  'cancel-raid': {
    user: 'broadcaster', last: { endpoint: 'DELETE raids' }, reply: { es: 'Raid cancelada', en: 'Raid canceled' },
  },
  commercial: {
    user: 'broadcaster', input: '60', last: { endpoint: 'POST channels/commercial', body: { broadcaster_id: OWNER_ID, length: 60 } },
    reply: { es: '📺 Anuncios en marcha: ya volvemos', en: '📺 Ads running: we will be right back' },
  },
  'next-ad': {
    user: 'mod', answers: { 'GET channels/ads': { data: [{ next_ad_at: Date.parse('2026-12-16T12:10:00Z') / 1000 }] } },
    last: { endpoint: 'GET channels/ads' }, reply: { es: '📺 Próximos anuncios en 10 minutos', en: '📺 Next ads in 10 minutes' },
  },
  'snooze-ad': {
    user: 'mod', answers: { 'POST channels/ads/schedule/snooze': { data: [{ snooze_count: 2 }] } },
    last: { endpoint: 'POST channels/ads/schedule/snooze' },
    reply: { es: '⏰ Anuncios pospuestos. Te quedan 2 postergaciones', en: '⏰ Ads snoozed. Snoozes left: 2' },
  },
  poll: {
    user: 'mod', input: '¿Qué jugamos? / Chess / Doom',
    last: { endpoint: 'POST polls', body: { broadcaster_id: OWNER_ID, title: '¿Qué jugamos?', choices: [{ title: 'Chess' }, { title: 'Doom' }], duration: 120 } },
    reply: { es: '📊 Encuesta abierta: ¿Qué jugamos?', en: '📊 Poll open: ¿Qué jugamos?' },
  },
  'poll-3': {
    user: 'mod', input: '¿Qué jugamos? / Chess / Doom / Go',
    last: { endpoint: 'POST polls', body: { broadcaster_id: OWNER_ID, title: '¿Qué jugamos?', choices: [{ title: 'Chess' }, { title: 'Doom' }, { title: 'Go' }], duration: 120 } },
    reply: { es: '📊 Encuesta abierta: ¿Qué jugamos?', en: '📊 Poll open: ¿Qué jugamos?' },
  },
  'end-poll': {
    user: 'mod', answers: { 'GET polls': { data: [{ id: 'e1' }] } },
    last: { endpoint: 'PATCH polls', body: { broadcaster_id: OWNER_ID, id: 'e1', status: 'TERMINATED' } },
    reply: { es: '📊 Encuesta terminada', en: '📊 Poll ended' },
  },
  prediction: {
    user: 'mod', input: '¿Ganamos? / Sí / No',
    last: { endpoint: 'POST predictions', body: { broadcaster_id: OWNER_ID, title: '¿Ganamos?', outcomes: [{ title: 'Sí' }, { title: 'No' }], prediction_window: 120 } },
    reply: { es: '🔮 Predicción abierta: ¿Ganamos?', en: '🔮 Prediction open: ¿Ganamos?' },
  },
  'lock-prediction': {
    user: 'mod', answers: PREDICTION, last: { endpoint: 'PATCH predictions', body: { broadcaster_id: OWNER_ID, id: 'p1', status: 'LOCKED' } },
    reply: { es: '🔒 Predicción cerrada: ya no se puede apostar', en: '🔒 Prediction locked: no more points can go in' },
  },
  'resolve-prediction': {
    user: 'mod', input: '2', answers: PREDICTION,
    last: { endpoint: 'PATCH predictions', body: { broadcaster_id: OWNER_ID, id: 'p1', status: 'RESOLVED', winning_outcome_id: 'o2' } },
    reply: { es: '🏆 Predicción resuelta: ganó la opción 2', en: '🏆 Prediction resolved: outcome 2 won' },
  },
  'cancel-prediction': {
    user: 'mod', answers: PREDICTION, last: { endpoint: 'PATCH predictions', body: { broadcaster_id: OWNER_ID, id: 'p1', status: 'CANCELED' } },
    reply: { es: 'Predicción cancelada: los puntos vuelven a cada uno', en: 'Prediction canceled: everyone gets their points back' },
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
    ['next-ad', { 'GET channels/ads': { data: [{ next_ad_at: 0 }] } }, 'There are no scheduled ads.'],
    ['next-stream', { 'GET schedule': 404 }, 'There are no scheduled streams.'],
    ['next-stream', { 'GET schedule': { data: { segments: null } } }, 'There are no scheduled streams.'],
  ])('%s says so', async (id, answers, reply) => {
    mockTwitchApi(answers);
    const [message] = await runPreset('en', id, { user: 'broadcaster' });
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
