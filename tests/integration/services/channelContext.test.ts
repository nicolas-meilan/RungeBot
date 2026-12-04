import { beforeEach, describe, expect, it } from 'vitest';
import { BOT_ID, BOT_USERNAME, bootSchemaOnly, createTestChannel, OWNER_ID, OWNER_USERNAME, seedTwitchAccounts, getBootedRepos } from '../../helpers/app';

let loadChannelContext: typeof import('../../../src/services/channelContext').loadChannelContext;

beforeEach(async () => {
  await bootSchemaOnly();
  ({ loadChannelContext } = await import('../../../src/services/channelContext'));
});

describe('loadChannelContext', () => {
  it('loads the broadcaster and the bot of the channel, offline', async () => {
    await seedTwitchAccounts();
    const context = await loadChannelContext(getBootedRepos(), '@Streamer');
    // Timers are idle until a runtime starts: nothing to reschedule yet.
    expect(context).toEqual({ ...createTestChannel(), timers: { reload: expect.any(Function) } });
    await expect(context.timers.reload()).resolves.toBeUndefined();
  });

  it('gives every channel its own stream state', async () => {
    await seedTwitchAccounts();
    const first = await loadChannelContext(getBootedRepos(), OWNER_USERNAME);
    const second = await loadChannelContext(getBootedRepos(), OWNER_USERNAME);
    first.stream.isOnline = true;
    expect(second.stream.isOnline).toBe(false);
  });

  it('requires the broadcaster to be registered', async () => {
    await expect(loadChannelContext(getBootedRepos(), 'nobody')).rejects.toThrow('The broadcaster "nobody" is not registered.');
    await expect(loadChannelContext(getBootedRepos(), 'not a login')).rejects.toThrow('is not registered');
  });

  it('requires a bot assigned to the channel', async () => {
    const { ensureUser } = getBootedRepos().users;
    await ensureUser(OWNER_ID, OWNER_USERNAME);
    await ensureUser(BOT_ID, BOT_USERNAME);
    await expect(loadChannelContext(getBootedRepos(), OWNER_USERNAME)).rejects.toThrow('The channel "streamer" has no bot.');
  });
});
