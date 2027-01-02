import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BOT_ID, BOT_USERNAME, bootSchemaOnly, createTestChannel, OWNER_ID, OWNER_USERNAME, seedTwitchAccounts, getBootedRepos } from '../../helpers/app';

let loadReadyChannelContexts: typeof import('../../../apps/server/src/services/channelContext').loadReadyChannelContexts;

const TOKENS = { access_token: 'a', refresh_token: 'r' };

/** Stores tokens for an account, as a login would. */
const storeTokens = (twitchId: string, login: string) => getBootedRepos().tokens.saveAccountTokens({ user_id: twitchId, login }, TOKENS);

/** A second channel with its own bot, both logged in. */
const seedOtherChannel = async () => {
  const { users, channels } = getBootedRepos();
  const owner = await users.ensureUser('3003', 'other');
  const bot = await users.ensureUser('4004', 'otherbot');
  await channels.assignBotToChannel(owner.id, await channels.ensureBot(bot.id));
  await storeTokens('3003', 'other');
  await storeTokens('4004', 'otherbot');
};

beforeEach(async () => {
  await bootSchemaOnly();
  ({ loadReadyChannelContexts } = await import('../../../apps/server/src/services/channelContext'));
});

describe('loadReadyChannelContexts', () => {
  it('loads every channel whose broadcaster and bot have tokens, offline', async () => {
    await seedTwitchAccounts();
    await storeTokens(OWNER_ID, OWNER_USERNAME);
    await storeTokens(BOT_ID, BOT_USERNAME);
    await seedOtherChannel();

    const otherId = (await getBootedRepos().users.getUserByTwitchId('3003'))!.id;
    const contexts = await loadReadyChannelContexts(getBootedRepos());
    // Timers are idle until a runtime starts, and without overlay server events go nowhere.
    expect(contexts).toEqual([
      { ...createTestChannel({ id: otherId, name: 'other', broadcaster: { twitchId: '3003', twitchUsername: 'other' }, bot: { twitchId: '4004', twitchUsername: 'otherbot' } }), services: expect.any(Object), accessTokens: { get: expect.any(Function) }, chatters: { get: expect.any(Function) }, http: { request: expect.any(Function) }, timers: { reload: expect.any(Function) }, overlay: { commandExecuted: expect.any(Function) }, discord: { post: expect.any(Function) } },
      { ...createTestChannel(), services: expect.any(Object), accessTokens: { get: expect.any(Function) }, chatters: { get: expect.any(Function) }, http: { request: expect.any(Function) }, timers: { reload: expect.any(Function) }, overlay: { commandExecuted: expect.any(Function) }, discord: { post: expect.any(Function) } },
    ]);
    await expect(contexts[0].timers.reload()).resolves.toBeUndefined();
  });

  it('gives no access token for an account without stored tokens, without starting a login', async () => {
    await seedOtherChannel();
    const [channel] = await loadReadyChannelContexts(getBootedRepos());
    await expect(channel.accessTokens.get({ twitchId: '9999', twitchUsername: 'nadie' })).resolves.toBeUndefined();
  });

  it('tells onChange what every successful write of its services changed', async () => {
    await seedTwitchAccounts();
    await storeTokens(OWNER_ID, OWNER_USERNAME);
    await storeTokens(BOT_ID, BOT_USERNAME);
    const onChange = vi.fn();
    const [channel] = await loadReadyChannelContexts(getBootedRepos(), undefined, undefined, onChange);

    await channel.services.lists.saveList(channel.id, 'cola');
    await channel.services.lists.addItem(channel.id, 'cola', { key: 'a', value: 'A' });
    await channel.services.channelSettings.updateSetting(channel.id, 'aiTrigger', '@ia');
    await expect(channel.services.lists.saveList(channel.id, '')).rejects.toThrow();
    await channel.services.variables.setVariable(channel.id, 'API_KEY', 'secreto');

    expect(onChange.mock.calls).toEqual([[channel.id, 'lists'], [channel.id, 'lists'], [channel.id, 'settings']]);
  });

  it('gives every channel the overlay of its channel ID', async () => {
    await seedTwitchAccounts();
    await storeTokens(OWNER_ID, OWNER_USERNAME);
    await storeTokens(BOT_ID, BOT_USERNAME);
    const overlay = { commandExecuted: vi.fn(async () => undefined) };
    const overlays = { forChannel: vi.fn(() => overlay) };
    const [channel] = await loadReadyChannelContexts(getBootedRepos(), overlays);
    expect(channel.id).toBe(1);
    expect(overlays.forChannel).toHaveBeenCalledWith(1);
    const event = { command: '!hola', overlayTriggers: [], source: 'chat' as const, data: { input: 'hola' }, response: 'Hola!' };
    await channel.overlay.commandExecuted(event);
    expect(overlay.commandExecuted).toHaveBeenCalledWith(event);
  });

  it('takes the tokens of its accounts and its user variables out of every overlay event', async () => {
    await seedTwitchAccounts();
    const repos = getBootedRepos();
    await repos.tokens.saveAccountTokens({ user_id: OWNER_ID, login: OWNER_USERNAME }, { access_token: 'owner-access-1234', refresh_token: 'owner-refresh-1234' });
    await repos.tokens.saveAccountTokens({ user_id: BOT_ID, login: BOT_USERNAME }, { access_token: 'bot-access-1234', refresh_token: 'bot-refresh-1234' });
    await repos.userVariables.setUserVariable(1, 'API_KEY', 'secret-api-key-1234');
    await repos.userVariables.setUserVariable(1, 'SHORT', 'abc');
    const overlay = { commandExecuted: vi.fn(async () => undefined) };
    const [channel] = await loadReadyChannelContexts(repos, { forChannel: () => overlay });
    const overlayTriggers = [{ sourceType: 'command' as const, commandId: 1 }];
    await channel.overlay.commandExecuted({
      command: '!clip', overlayTriggers, source: 'chat', data: { abc: 'abc' },
      response: 'token owner-access-1234 and bot-refresh-1234',
      endpointResponse: { headers: { authorization: 'Bearer bot-access-1234' }, list: ['x secret-api-key-1234 y'], 'owner-refresh-1234': 1 },
    });
    expect(overlay.commandExecuted).toHaveBeenCalledWith({
      command: '!clip', overlayTriggers, source: 'chat', data: { abc: 'abc' },
      response: 'token [redacted] and [redacted]',
      endpointResponse: { headers: { authorization: 'Bearer [redacted]' }, list: ['x [redacted] y'], '[redacted]': 1 },
    });
  });

  it('gives every channel its own stream state', async () => {
    await seedOtherChannel();
    const [first] = await loadReadyChannelContexts(getBootedRepos());
    const [second] = await loadReadyChannelContexts(getBootedRepos());
    first.stream.isOnline = true;
    expect(second.stream.isOnline).toBe(false);
  });

  it('skips channels without a bot or without the tokens of either account', async () => {
    await seedTwitchAccounts();
    await expect(loadReadyChannelContexts(getBootedRepos())).resolves.toEqual([]);
    await storeTokens(OWNER_ID, OWNER_USERNAME);
    await expect(loadReadyChannelContexts(getBootedRepos())).resolves.toEqual([]);

    const { users, channels } = getBootedRepos();
    const lonely = await users.ensureUser('5005', 'lonely');
    await channels.ensureChannelSettings(lonely.id);
    await storeTokens('5005', 'lonely');
    await expect(loadReadyChannelContexts(getBootedRepos())).resolves.toEqual([]);

    await storeTokens(BOT_ID, BOT_USERNAME);
    expect((await loadReadyChannelContexts(getBootedRepos())).map(({ name }) => name)).toEqual(['streamer']);
  });
});
