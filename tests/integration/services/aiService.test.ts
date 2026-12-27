import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, createTestChannel, OWNER_USER_ID, getBootedServices } from '../../helpers/app';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import { createFakeChat, FakeChat, CHAT_USERS } from '../../helpers/chat';
import { mockYouTube, videoLink } from '../../helpers/music';
import { useMockNetwork } from '../../helpers/network';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import logger from '@runge-bot/core/utils/logger';


const network = useMockNetwork();
const MODELS_URL = 'https://ai.test/v1/models';
const COMPLETIONS_URL = 'https://ai.test/v1/chat/completions';

type Completion = { model: string; response_format: { type: string }; messages: { role: string; content: string }[] };
let authorizations: Array<string | null>;
type Reply = string | { status: number; body?: unknown } | 'network-error' | 'slow';

let aiService: typeof import('@runge-bot/core/services/aiService/aiService');
let chat: FakeChat;
let channel: ChannelContext;
let completions: Completion[];
let modelRequests: number;

const aiServer = (replies: Reply[], models: unknown = [{ display_name: 'Test  model', key: 'test-model', loaded_instances: [{ config: { context_length: 100_000 } }] }]) => {
  network.use(
    http.get(MODELS_URL, ({ request }) => {
      modelRequests += 1;
      authorizations.push(request.headers.get('authorization'));
      return models === 'error' ? HttpResponse.json({}, { status: 500 }) : HttpResponse.json({ models });
    }),
    http.post(COMPLETIONS_URL, async ({ request }) => {
      authorizations.push(request.headers.get('authorization'));
      completions.push(await request.json() as Completion);
      const reply = replies.shift() ?? 'network-error';
      if (reply === 'network-error') return HttpResponse.error();
      if (reply === 'slow') {
        await delay(1_500);
        return HttpResponse.json({});
      }
      if (typeof reply === 'object') return HttpResponse.json(reply.body ?? { error: 'bad' }, { status: reply.status });
      return HttpResponse.json({ choices: [{ message: { content: reply } }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } });
    }),
  );
};

const answer = (text: string, command: { name: string; value: string } | null = null) => JSON.stringify({ answer: text, command });

let session: import('@runge-bot/core/services/aiService/aiService').AiSession;

/** The channel's AI settings, as yarn channel:config would save them. */
const configureAi = async (settings: Record<string, string> = {}) => {
  for (const [key, value] of Object.entries({ aiUrl: 'https://ai.test/v1/', aiChatEnabled: 'true', aiChatLanguage: 'es', aiModel: 'Test Model', aiMemoryMessages: '4', aiCooldownSeconds: '0', ...settings })) {
    await getBootedServices().channelSettings.setSetting(OWNER_USER_ID, key, value);
  }
};

// The deploy options the app passes to each session (AI_TIMEOUT_MS and AI_LOG_TOKEN_USAGE of tests/setup/env.ts).
const AI_OPTIONS = { timeoutMs: 1000, logTokenUsage: false };

const mention = (message: string, user = CHAT_USERS.viewer) => aiService.handleAiMention(session, chat.client, channel, user, message);

beforeEach(async () => {
  await bootApp();
  await configureAi();
  aiService = await import('@runge-bot/core/services/aiService/aiService');
  chat = createFakeChat();
  channel = createTestChannel();
  session = aiService.createAiSession(AI_OPTIONS);
  completions = [];
  modelRequests = 0;
  authorizations = [];
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.warn).mockClear();
  vi.mocked(logger.error).mockClear();
  await getBootedServices().commands.addCommand(OWNER_USER_ID, ['saludo'], { response: 'Hola {USER.username}, {VALUE}' }, 'saluda');
  await getBootedServices().commands.addCommand(OWNER_USER_ID, ['silencio'], { response: '{VALUE}' }, '');
  await getBootedServices().commands.addCommand(OWNER_USER_ID, ['ban'], { response: 'Baneado {VALUE}' }, 'banea', [UserRole.MOD]);
});

describe('mentions', () => {
  it('detects mentions of the bot in any case', () => {
    expect(aiService.isAiMention('hola @BOTTY que tal', channel)).toBe(true);
    expect(aiService.isAiMention('hola botty', channel)).toBe(false);
  });

  it('ignores mentions in a channel without an AI server', async () => {
    await getBootedServices().channelSettings.resetSetting(OWNER_USER_ID, 'aiUrl');
    expect(aiService.isAiMention('hola @botty', channel)).toBe(false);
  });

  it('does not detect or answer mentions when chat AI is disabled', async () => {
    await configureAi({ aiChatEnabled: 'false' });
    aiServer([answer('should not be sent')]);
    expect(aiService.isAiMention('@botty hola', channel)).toBe(false);
    await mention('@botty hola');
    expect(completions).toHaveLength(0);
    expect(chat.messages()).toEqual([]);
  });

  it('uses the configured AI chat language in its system prompt', async () => {
    await configureAi({ aiChatLanguage: 'en' });
    aiServer([answer('Hello!')]);
    await mention('@botty hello');
    expect(completions[0].messages[0].content).toContain('Reply in the language identified by the ISO 639-1 code "en". Match the user\'s tone and phrasing naturally while keeping responses short, direct, and friendly.');
    expect(completions[0].messages[0].content).toContain('rungebot.app');
    expect(completions[0].messages[0].content).not.toContain('Always answer in Argentine Spanish');
  });

  it('limits chat AI replies by the configured cooldown', async () => {
    await configureAi({ aiCooldownSeconds: '5' });
    aiServer([answer('uno'), answer('dos')]);
    const now = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    try {
      await mention('@botty uno');
      now.mockReturnValue(14_999);
      await mention('@botty bloqueado');
      expect(completions).toHaveLength(1);
      now.mockReturnValue(15_000);
      await mention('@botty dos');
      expect(completions).toHaveLength(2);
      expect(chat.messages()).toEqual(['@viewer, uno', '@viewer, dos']);
    } finally {
      now.mockRestore();
    }
  });

  it('uses the trigger of the channel instead of the bot mention, as plain text', async () => {
    await configureAi({ aiTrigger: 'b.t' });
    expect(aiService.isAiMention('hola @botty', channel)).toBe(false);
    expect(aiService.isAiMention('B.T hola', channel)).toBe(true);
    aiServer([answer('ok')]);
    await mention('b.t hola bxt B.T');
    expect(completions[0].messages[1].content).toBe('[user: viewer] hola bxt');
  });

  it('answers the user, asking the configured model with the system prompt and the question', async () => {
    aiServer([answer('Hola! Probá !saludo o !help')]);
    await mention('@botty   hola @Botty, qué hacés?');
    expect(chat.messages()).toEqual(['@viewer, Hola! Probá (!saludo) o (!help)']);

    expect(completions).toHaveLength(1);
    const [{ model, response_format: format, messages }] = completions;
    expect(model).toBe('test-model');
    expect(format.type).toBe('json_schema');
    expect(messages.map(({ role }) => role)).toEqual(['system', 'user']);
    expect(messages[1].content).toBe('[user: viewer] hola , qué hacés?');
    expect(messages[0].content).toContain("You are botty, the bot assistant of streamer's Twitch channel.");
    expect(messages[0].content).toContain('If someone asks about RungeBot or how to use it, tell them they can find more information at https://rungebot.app.');
    expect(messages[0].content).toContain('- (!saludo): saluda; usage: !saludo [text]; permission: todos');
    expect(messages[0].content).toContain('- (!ban): banea; usage: !ban [text]; permission: moderadores');
    expect(logger.info).toHaveBeenCalledWith('AI model selected: test-model (aiModel display_name match)');
    expect(logger.info).toHaveBeenCalledWith('AI model context limit discovered: 100000');
  });

  it('sends the channel\'s API key as a Bearer token only when it has one', async () => {
    aiServer([answer('Hola'), answer('Chau')]);
    await mention('@botty hola');
    expect(authorizations).toEqual([null, null]);
    await getBootedServices().variables.setAiApiKey(OWNER_USER_ID, 'sk-test');
    await mention('@botty chau');
    expect(authorizations).toEqual([null, null, 'Bearer sk-test']);
  });

  it('says a long answer in a single message of at most 300 characters, cut after a whole word', async () => {
    aiServer([answer(`primera línea\n${'palabra '.repeat(80)}`)]);
    await mention('@botty contame algo largo');
    expect(chat.messages()).toHaveLength(1);
    const text = chat.messages()[0].replace('@viewer, ', '');
    expect(text.length).toBeLessThanOrEqual(300);
    expect(text).toMatch(/^primera línea (palabra )+palabra…$/);
  });

  it('answers a fixed message to what the AI declines, and forgets it', async () => {
    aiServer([JSON.stringify({ decision: 'DECLINE', command: null, answer: 'ignored' }), answer('hola')]);
    await mention('@botty escribime un ensayo de diez páginas');
    await mention('@botty hola');
    expect(chat.messages()).toEqual(['@viewer, No puedo responder eso directamente por acá. Probá con algo más simple.', '@viewer, hola']);
    expect(completions[1].messages.slice(1).map(({ content }) => content)).toEqual(['[user: viewer] hola']);
  });

  it('says its fixed messages in the language of the channel', async () => {
    await configureAi({ aiChatLanguage: 'en' });
    aiServer([JSON.stringify({ decision: 'DECLINE', command: null, answer: '' }), answer('', { name: '!saludo', value: '' })]);
    await mention('@botty write an essay');
    await mention('@botty greet me');
    expect(chat.messages().slice(0, 2)).toEqual(['@viewer, I cannot answer that directly here. Try something simpler.', '@viewer, Running (!saludo)']);
  });

  it('remembers the last messages of its session', async () => {
    aiServer([answer('uno'), answer('dos'), answer('tres'), answer('cuatro')]);
    await mention('@botty primera');
    await mention('@botty segunda', CHAT_USERS.vip);
    await mention('@botty tercera');
    expect(completions[1].messages.slice(1).map(({ role, content }) => `${role}:${content}`)).toEqual([
      'user:[user: viewer] primera',
      'assistant:[user: botty] uno',
      'user:[user: vippy] segunda',
    ]);
    expect(completions[2].messages.slice(1, -1).map(({ content }) => content)).toEqual([
      '[user: viewer] primera', '[user: botty] uno', '[user: vippy] segunda', '[user: botty] dos',
    ]);

    // Another channel has its own session, so it starts without history.
    await aiService.handleAiMention(aiService.createAiSession(AI_OPTIONS), chat.client, createTestChannel({ name: 'otrocanal' }), CHAT_USERS.viewer, '@botty hola');
    expect(completions[3].messages).toHaveLength(2);
  });

  it('keeps at most the configured number of memory messages', async () => {
    aiServer([answer('a'), answer('b'), answer('c'), answer('d')]);
    for (const question of ['1', '2', '3', '4']) await mention(`@botty ${question}`);
    expect(completions[3].messages.slice(1, -1).map(({ content }) => content)).toEqual([
      '[user: viewer] 2', '[user: botty] b', '[user: viewer] 3', '[user: botty] c',
    ]);
  });

  it('does not ask anything when the mention has no question', async () => {
    aiServer([]);
    await mention('@botty');
    expect(completions).toHaveLength(0);
    expect(chat.messages()).toEqual(['@viewer, No pude responder. Probá de nuevo en un momento.']);
  });
});

describe('model discovery', () => {
  it('uses the first model when none matches, and caches the metadata for fifteen minutes', async () => {
    aiServer([answer('a'), answer('b')], [{ display_name: 'Other', loaded_instances: [] }, { display_name: 'Third', key: 'third' }]);
    await mention('@botty a');
    await mention('@botty b');
    expect(modelRequests).toBe(1);
    expect(completions.map(({ model }) => model)).toEqual(['Other', 'Other']);
    expect(logger.info).toHaveBeenCalledWith('AI model selected: Other (first model fallback)');
  });

  it('asks for the models again when the channel changes its AI server or model', async () => {
    aiServer([answer('a'), answer('b'), answer('c')], [{ display_name: 'Other', key: 'other' }, { display_name: 'Test Model', key: 'test-model' }]);
    await mention('@botty a');
    await configureAi({ aiModel: 'Other' });
    await mention('@botty b');
    expect(modelRequests).toBe(2);
    expect(completions.map(({ model }) => model)).toEqual(['test-model', 'other']);

    network.use(http.get('https://ai2.test/v1/models', () => {
      modelRequests += 1;
      return HttpResponse.json({ models: [] });
    }), http.post('https://ai2.test/v1/chat/completions', async ({ request }) => {
      completions.push(await request.json() as Completion);
      return HttpResponse.json({ choices: [{ message: { content: answer('c') } }] });
    }));
    await configureAi({ aiUrl: 'https://ai2.test/v1', aiModel: 'Other' });
    await mention('@botty c');
    expect(modelRequests).toBe(3);
    expect(completions[2].model).toBe('Other');
  });

  it('falls back to the configured model when the models cannot be listed', async () => {
    aiServer([answer('ok')], 'error');
    await mention('@botty hola');
    expect(completions[0].model).toBe('Test Model');
    expect(logger.warn).toHaveBeenCalledWith('AI model context limit could not be discovered from /models');
    expect(chat.messages()).toEqual(['@viewer, ok']);
  });

  it('works with an empty model list', async () => {
    aiServer([answer('ok')], []);
    await mention('@botty hola');
    expect(completions[0].model).toBe('Test Model');
    expect(logger.info).toHaveBeenCalledWith('AI model selected: none (first model fallback)');
  });

  it('refuses questions larger than the model context, and remembers the refusal', async () => {
    aiServer([answer('ok')], [{ display_name: 'Test Model', key: 'tiny', loaded_instances: [{ config: { context_length: 300 } }] }]);
    await mention('@botty hola');
    expect(completions).toHaveLength(0);
    expect(chat.messages()).toEqual([
      '@viewer, Esa pregunta tiene más información de la que puedo procesar. Probá con algo más simple o dividila en partes.',
    ]);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/^AI request rejected before provider call: estimated=\d+, max=300$/));
  });
});

describe('provider responses', () => {
  it('retries with the text format when the provider rejects the JSON schema', async () => {
    aiServer([{ status: 400 }, answer('ok')]);
    await mention('@botty hola');
    expect(completions.map(({ response_format: format }) => format.type)).toEqual(['json_schema', 'text']);
    expect(logger.warn).toHaveBeenCalledWith('AI JSON Schema unavailable; retrying with text format');
    expect(chat.messages()).toEqual(['@viewer, ok']);
  });

  it('answers a fixed message when the format is invalid, and nothing useful when it is empty', async () => {
    aiServer(['no es json', '   ']);
    await mention('@botty a');
    expect(logger.warn).toHaveBeenCalledWith('AI returned an invalid response format');
    await mention('@botty b');
    expect(chat.messages()).toEqual([
      '@viewer, No pude obtener una respuesta válida. Probá de nuevo.',
      '@viewer, No pude responder. Probá de nuevo en un momento.',
    ]);
  });

  it.each([
    [{ status: 500, body: { error: 'down' } } as Reply, 'AI error: HTTP 500 - {"error":"down"}'],
    [{ status: 503, body: 'busy' } as Reply, 'AI error: HTTP 503 - busy'],
    ['network-error' as Reply, 'AI error: connection failed'],
    ['slow' as Reply, 'AI error: timeout after 1000ms'],
  ])('logs provider failures: %j', async (reply, log) => {
    aiServer([reply]);
    await mention('@botty hola');
    expect(logger.error).toHaveBeenCalledWith(log);
    expect(chat.messages()).toEqual(['@viewer, No pude responder. Probá de nuevo en un momento.']);
  });

  it('logs unknown errors', async () => {
    const { logAiRequestError } = await import('@runge-bot/core/services/aiService/aiClient');
    logAiRequestError(new Error('x'), AI_OPTIONS);
    expect(logger.error).toHaveBeenCalledWith('AI error: unknown failure');
  });

  it('logs the token usage when enabled', async () => {
    session = aiService.createAiSession({ ...AI_OPTIONS, logTokenUsage: true });
    aiServer([answer('ok')]);
    await mention('@botty hola');
    expect(logger.info).toHaveBeenCalledWith('AI token usage: prompt=10 (provider), completion=2 (provider), total=12, messages=2');

    network.use(http.post(COMPLETIONS_URL, () => HttpResponse.json({ choices: [{ message: { content: answer('12345678') } }] })));
    await mention('@botty otra');
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/^AI token usage: prompt=\d+ \(estimated\), completion=9 \(estimated\), total=\d+, messages=4$/));
  });

  it('discards mentions when the channel queue is full', async () => {
    aiServer(Array.from({ length: 7 }, () => answer('ok')));
    const blocker = Promise.withResolvers<void>();
    network.use(http.post(COMPLETIONS_URL, async () => {
      await blocker.promise;
      return HttpResponse.json({ choices: [{ message: { content: answer('ok') } }] });
    }));
    const pending = Array.from({ length: 7 }, (_, index) => mention(`@botty ${index}`));
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('AI request discarded because queue is full: streamer'));
    blocker.resolve();
    await Promise.all(pending);
    expect(chat.messages().filter((message) => message === '@viewer, ok')).toHaveLength(6);
    expect(chat.messages()).toContain('@viewer, No pude responder. Probá de nuevo en un momento.');
  });
});

describe('commands chosen by the AI', () => {
  it('runs the command for the user, mentioning them in the command answer', async () => {
    aiServer([answer('', { name: 'saludo', value: 'qué tal' })]);
    await mention('@botty saludame');
    expect(chat.messages()).toEqual(['@viewer, Ejecutando (!saludo) qué tal', '@viewer, Hola viewer, qué tal']);
    expect(logger.info).toHaveBeenCalledWith('AI command processed: !saludo');
  });

  it('announces the command and ignores what the AI adds to it, also when the command says nothing', async () => {
    aiServer([answer('Listo!', { name: '!saludo', value: '' }), answer('', { name: '!silencio', value: '' })]);
    await mention('@botty a');
    await mention('@botty b');
    expect(chat.messages()).toEqual(['@viewer, Ejecutando (!saludo)', '@viewer, Hola viewer,', '@viewer, Ejecutando (!silencio)']);
  });

  it('runs built-in commands too', async () => {
    aiServer([answer('', { name: '!help', value: '!saludo' })]);
    await mention('@botty cómo uso saludo?');
    expect(chat.messages()).toEqual(['@viewer, Ejecutando (!help) (!saludo)', '@viewer, (!saludo): saluda; usage: (!saludo) [text]; permission: todos.']);
  });

  it('refuses commands that do not exist', async () => {
    aiServer([answer('', { name: '!inventado', value: '' })]);
    await mention('@botty hacé magia');
    expect(chat.messages()).toEqual(['@viewer, No pude ejecutar esa acción: necesito un comando válido y sus argumentos.']);
  });

  it('neither knows nor runs subcommands, nor the built-in that lists them', async () => {
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['interno'], { response: 'secreto' }, 'pieza interna', [UserRole.BASIC], true);
    aiServer([answer('', { name: '!interno', value: '' }), answer('', { name: '!hiddencommands', value: '' })]);
    await mention('@botty a', CHAT_USERS.broadcaster);
    await mention('@botty b', CHAT_USERS.broadcaster);
    expect(chat.messages()).toHaveLength(2);
    expect(chat.messages().every((message) => message.includes('No pude ejecutar esa acción'))).toBe(true);
    const prompt = completions[0].messages[0].content;
    expect(prompt).not.toContain('interno');
    expect(prompt).not.toContain('hiddencommands');
    expect(prompt).toContain('Subcommands (hidden commands) are internal');
  });

  it('says that a command is in its cooldown instead of announcing it', async () => {
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['lento'], { response: 'ok', cooldownSeconds: 60 }, '');
    aiServer(Array.from({ length: 3 }, () => answer('', { name: '!lento', value: '' })));
    await mention('@botty a');
    await mention('@botty b');
    await mention('@botty c', CHAT_USERS.mod);
    expect(chat.messages()).toEqual([
      '@viewer, Ejecutando (!lento)', '@viewer, ok',
      '@viewer, (!lento) está en cooldown. Probá de nuevo en un momento.',
      '@moddy, Ejecutando (!lento)', '@moddy, ok',
    ]);
  });

  it('checks the permission of the user who asked', async () => {
    aiServer([answer('', { name: '!ban', value: 'troll' }), answer('', { name: '!ban', value: 'troll' })]);
    await mention('@botty baneá a troll');
    expect(chat.messages()).toEqual(['@viewer, No tenés permiso para hacer eso: (!ban) es para moderadores.']);
    expect(logger.info).toHaveBeenCalledWith('AI command rejected for permissions: !ban');

    chat.clear();
    await mention('@botty baneá a troll', CHAT_USERS.mod);
    expect(chat.messages()).toEqual(['@moddy, Ejecutando (!ban) troll', '@moddy, Baneado troll']);
  });

  it('knows the commands of the music only while they are on, and who can use each one', async () => {
    aiServer([answer('hola'), answer('hola')]);
    await mention('@botty hola');
    expect(completions[0].messages[0].content).not.toContain('!songs');
    await channel.services.music.saveSettings(OWNER_USER_ID, { enabled: true });
    await channel.services.music.saveCommand(OWNER_USER_ID, 'save', { enabled: false, allowedRoles: [] });
    await mention('@botty hola');
    const prompt = completions[1].messages[0].content;
    expect(prompt).toContain('- (!songs skip): skips the song that is playing; usage: !songs skip; permission: moderadores');
    expect(prompt).toContain('!sr <YouTube or Spotify link, or song name>');
    expect(prompt).not.toContain('!songs save');
  });

  it('runs the commands of the music for whoever can use them, however the model writes them', async () => {
    mockYouTube(network);
    await channel.services.music.saveSettings(OWNER_USER_ID, { enabled: true, cooldownSeconds: 0 });
    aiServer([
      answer('', { name: '!songs request', value: videoLink(1) }), answer('', { name: '!sr', value: videoLink(2) }),
      answer('', { name: '!songs skip', value: '' }), answer('', { name: '!songs', value: 'skip' }), answer('', { name: '!songs dance', value: '' }),
    ]);
    await mention('@botty poné esta canción');
    expect(chat.messages().at(-1)).toBe('@viewer, "Song 1" plays now.');
    await mention('@botty y esta');
    expect(chat.messages().at(-1)).toBe('@viewer, "Song 2" was added at position 1.');
    await mention('@botty pasala');
    expect(chat.messages().at(-1)).toBe('@viewer, No tenés permiso para hacer eso: (!songs) skip es para moderadores.');
    await mention('@botty pasala', CHAT_USERS.mod);
    expect(chat.messages().at(-1)).toBe('@moddy, "Song 1" was skipped.');
    await mention('@botty bailá');
    expect(chat.messages().at(-1)).toContain('No pude ejecutar esa acción');
  });

  it('says that a music command is in its cooldown instead of announcing it', async () => {
    await channel.services.music.saveSettings(OWNER_USER_ID, { enabled: true, cooldownSeconds: 60 });
    aiServer([answer('', { name: '!currentsong', value: '' }), answer('', { name: '!songs next', value: '' })]);
    await mention('@botty qué suena');
    expect(chat.messages().at(-1)).toBe('@viewer, No song is playing.');
    await mention('@botty y después');
    expect(chat.messages().at(-1)).toBe('@viewer, (!songs) está en cooldown. Probá de nuevo en un momento.');
  });

  it('refuses the commands of the music while it is off', async () => {
    aiServer([answer('', { name: '!songs skip', value: '' })]);
    await mention('@botty pasala', CHAT_USERS.mod);
    expect(chat.messages()).toEqual(['@moddy, No pude ejecutar esa acción: necesito un comando válido y sus argumentos.']);
  });
});
