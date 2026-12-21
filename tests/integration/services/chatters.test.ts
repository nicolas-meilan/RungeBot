import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chatter } from '@runge-bot/core/domain/channel';
import logger from '@runge-bot/core/utils/logger';
import { createChatters } from '@runge-bot/twitch/chatters';
import { twitchPreset } from '../../../apps/web/src/content/commands/twitchPresets';
import { BOT_ID, bootApp, createTestChannel, getBootedServices, OWNER_ID, OWNER_USER_ID, TEST_ACCESS_TOKENS } from '../../helpers/app';
import { chatUser, createFakeChat } from '../../helpers/chat';
import { useMockNetwork } from '../../helpers/network';

const network = useMockNetwork();
const URL_CHATTERS = 'https://api.twitch.tv/helix/chat/chatters';
const broadcaster = { twitchId: OWNER_ID, twitchUsername: 'streamer' };
const bot = { twitchId: BOT_ID, twitchUsername: 'botty' };
const twitchUsers = (...names: string[]) => names.map((name) => ({ user_id: '1', user_login: name.toLowerCase(), user_name: name }));

describe('createChatters', () => {
  it('reads every page as the broadcaster, without its bot or the known ones', async () => {
    const queries: Record<string, string>[] = [];
    network.use(http.get(URL_CHATTERS, ({ request }) => {
      const query = Object.fromEntries(new URL(request.url).searchParams);
      queries.push(query);
      expect(request.headers.get('Authorization')).toBe('Bearer user-token');
      return HttpResponse.json(query.after ? { data: twitchUsers('Beto', 'Botty'), pagination: {} } : { data: twitchUsers('Ana', 'Nightbot'), pagination: { cursor: 'next' } });
    }));
    const chatters = createChatters({ broadcaster, bot, accessTokens: TEST_ACCESS_TOKENS });
    await expect(chatters.get()).resolves.toEqual([{ username: 'ana', displayName: 'Ana' }, { username: 'beto', displayName: 'Beto' }]);
    expect(queries).toEqual([
      { broadcaster_id: OWNER_ID, moderator_id: OWNER_ID, first: '1000' },
      { broadcaster_id: OWNER_ID, moderator_id: OWNER_ID, first: '1000', after: 'next' },
    ]);
  });

  it('asks Twitch once every two minutes, also when several commands ask at the same time', async () => {
    let requests = 0;
    let time = 0;
    network.use(http.get(URL_CHATTERS, () => { requests += 1; return HttpResponse.json({ data: twitchUsers('Ana') }); }));
    const chatters = createChatters({ broadcaster, bot, accessTokens: TEST_ACCESS_TOKENS, now: () => time });
    await Promise.all([chatters.get(), chatters.get()]);
    time = 119_999;
    await chatters.get();
    expect(requests).toBe(1);
    time = 120_000;
    await chatters.get();
    expect(requests).toBe(2);
  });

  it('is empty without the permission, and the log says what to do', async () => {
    network.use(http.get(URL_CHATTERS, () => HttpResponse.json({ status: 401 }, { status: 401 })));
    await expect(createChatters({ broadcaster, bot, accessTokens: TEST_ACCESS_TOKENS }).get()).resolves.toEqual([]);
    expect(vi.mocked(logger.error)).toHaveBeenCalledWith(expect.stringContaining('moderator:read:chatters'));
  });

  it('keeps the broadcaster who is its own bot', async () => {
    network.use(http.get(URL_CHATTERS, () => HttpResponse.json({ data: twitchUsers('Streamer') })));
    await expect(createChatters({ broadcaster, bot: broadcaster, accessTokens: TEST_ACCESS_TOKENS }).get()).resolves.toHaveLength(1);
  });
});

describe('{CHATTERS}', () => {
  const list: Chatter[] = [{ username: 'ana', displayName: 'Ana' }, { username: 'streamer', displayName: 'Streamer' }];
  const get = vi.fn(async () => list);
  beforeEach(async () => { await bootApp(); get.mockClear(); });

  const run = async (alias: string) => {
    const { executeCommand } = await import('@runge-bot/core/commandDispatcher');
    const chat = createFakeChat();
    await executeCommand({ chat: chat.client, channel: createTestChannel({ chatters: { get } }), user: chatUser({ username: 'ana', displayName: 'Ana' }), command: `!${alias}`, value: '' });
    return chat.messages();
  };
  const add = (alias: string, response: string) => getBootedServices().commands.addCommand(OWNER_USER_ID, [alias], { response }, '', ['BASIC'], false);

  it('leaves out whoever used the command, also in the commands it calls', async () => {
    await add('inner', '{CHATTERS.count} {CHATTERS.username}');
    await add('outer', '{CHATTERS.displayName} / {command=(!inner)}');
    await expect(run('outer')).resolves.toEqual(['Streamer / 1 streamer']);
  });

  it('has a preset that says when there are not enough people', async () => {
    await add('destiny', twitchPreset('en', 'marry-kill').command.definition.response as string);
    await expect(run('destiny')).resolves.toEqual(['It takes at least 3 more people in the chat']);
  });

  it('is not read by the commands that do not name it', async () => {
    await add('hi', 'hi {USER.username}');
    await run('hi');
    expect(get).not.toHaveBeenCalled();
  });

  it('has the broadcaster in a timer, where nobody used anything', async () => {
    const { executeChatEventAction } = await import('@runge-bot/core/commandDispatcher');
    const chat = createFakeChat();
    await executeChatEventAction({
      chat: chat.client, channel: createTestChannel({ chatters: { get } }), action: '{CHATTERS.username}',
      runtimeContext: { TIMER_NAME: 'x', USER: { username: 'streamer', displayName: 'streamer' } },
    });
    expect(chat.messages()).toEqual(['ana, streamer']);
  });
});
