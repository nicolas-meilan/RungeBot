import { beforeEach, describe, expect, it } from 'vitest';
import { BOT_ID, BOT_USERNAME, bootSchemaOnly, createTestChannel, OWNER_ID, OWNER_USERNAME, seedTwitchAccounts } from '../../helpers/app';

let loadChannelContext: typeof import('../../../src/services/channelContext').loadChannelContext;

beforeEach(async () => {
  await bootSchemaOnly();
  ({ loadChannelContext } = await import('../../../src/services/channelContext'));
});

describe('loadChannelContext', () => {
  it('loads the broadcaster and the bot of the channel, offline', async () => {
    await seedTwitchAccounts();
    await expect(loadChannelContext('@Streamer')).resolves.toEqual(createTestChannel());
  });

  it('gives every channel its own stream state', async () => {
    await seedTwitchAccounts();
    const first = await loadChannelContext(OWNER_USERNAME);
    const second = await loadChannelContext(OWNER_USERNAME);
    first.stream.isOnline = true;
    expect(second.stream.isOnline).toBe(false);
  });

  it('requires the broadcaster to be registered', async () => {
    await expect(loadChannelContext('nobody')).rejects.toThrow('The broadcaster "nobody" is not registered.');
    await expect(loadChannelContext('not a login')).rejects.toThrow('is not registered');
  });

  it('requires a bot assigned to the channel', async () => {
    const { ensureUser } = await import('../../../src/db/users');
    await ensureUser(OWNER_ID, OWNER_USERNAME);
    await ensureUser(BOT_ID, BOT_USERNAME);
    await expect(loadChannelContext(OWNER_USERNAME)).rejects.toThrow('The channel "streamer" has no bot.');
  });
});
