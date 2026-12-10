import { beforeEach, describe, expect, it } from 'vitest';
import { isChannelInactive } from '@runge-bot/core/useCases/channels';
import { bootApp, BOT_ID, execute, getBootedRepos, getBootedServices, OWNER_ID, OWNER_USER_ID, query } from '../../helpers/app';

const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  await bootApp();
});

const storeTokens = async (twitchId: string, login: string, refreshToken = `refresh-${login}`) => {
  await getBootedRepos().tokens.saveAccountTokens({ user_id: twitchId, login }, { access_token: `access-${login}`, refresh_token: refreshToken });
};

describe('channel state', () => {
  it('starts a new channel active from now', async () => {
    const before = Date.now();
    const state = await getBootedServices().channels.getState(OWNER_USER_ID);
    expect(state.pause).toBeNull();
    expect(state.lastActiveAt).toBeGreaterThanOrEqual(before - 60_000);
  });

  it('pauses and resumes a channel, and a resume counts as activity', async () => {
    const { channels } = getBootedServices();
    await expect(channels.pause(OWNER_USER_ID, 'manual', 1000)).resolves.toMatchObject({ pause: { reason: 'manual', at: 1000 } });
    await expect(query('SELECT paused_at, pause_reason FROM channel_state')).resolves.toEqual([{ paused_at: 1000, pause_reason: 'manual' }]);

    const resumeAt = Date.now() + DAY_MS;
    await expect(channels.resume(OWNER_USER_ID, resumeAt)).resolves.toEqual({ lastActiveAt: resumeAt, pause: null });
    await expect(channels.getState(OWNER_USER_ID)).resolves.toEqual({ lastActiveAt: resumeAt, pause: null });
  });

  it('never lets an inactivity pause replace a manual one', async () => {
    const { channels } = getBootedServices();
    await channels.pause(OWNER_USER_ID, 'manual', 1000);
    await expect(channels.pause(OWNER_USER_ID, 'inactive', 2000)).resolves.toMatchObject({ pause: { reason: 'manual', at: 1000 } });
    await channels.resume(OWNER_USER_ID);
    await channels.pause(OWNER_USER_ID, 'inactive', 3000);
    await expect(channels.pause(OWNER_USER_ID, 'manual', 4000)).resolves.toMatchObject({ pause: { reason: 'manual', at: 4000 } });
  });

  it('only moves the last activity forward', async () => {
    const { channels } = getBootedServices();
    const later = Date.now() + DAY_MS;
    await channels.recordActivity(OWNER_USER_ID, later);
    await channels.recordActivity(OWNER_USER_ID, 1000);
    await expect(channels.getState(OWNER_USER_ID)).resolves.toMatchObject({ lastActiveAt: later });
  });

  it('says when a channel does not exist', async () => {
    await expect(getBootedServices().channels.getState(999)).rejects.toThrow('The broadcaster has no channel.');
    await expect(getBootedRepos().channels.setChannelPause(999, null)).rejects.toThrow('The broadcaster has no channel.');
  });

  it('gives the ready channels their state', async () => {
    await storeTokens(OWNER_ID, 'streamer');
    await storeTokens(BOT_ID, 'botty');
    await getBootedServices().channels.pause(OWNER_USER_ID, 'inactive', 5000);
    const [ready] = await getBootedRepos().channels.getReadyChannels();
    expect(ready.state.pause).toEqual({ reason: 'inactive', at: 5000 });
  });

  it('keeps the state row on imports and deletes it with its account', async () => {
    const { channels } = getBootedServices();
    await channels.pause(OWNER_USER_ID, 'manual', 1000);
    await channels.importData(OWNER_USER_ID, await channels.exportData(OWNER_USER_ID), true);
    await expect(channels.getState(OWNER_USER_ID)).resolves.toMatchObject({ pause: { reason: 'manual' } });
    await execute('PRAGMA foreign_keys = ON');
    await execute('DELETE FROM chat_channel_settings');
    await execute('DELETE FROM panel_session');
    await execute('DELETE FROM overlay');
    await execute('DELETE FROM "user" WHERE id = ?', [OWNER_USER_ID]);
    await expect(query('SELECT * FROM channel_state')).resolves.toEqual([]);
  });
});

describe('isChannelInactive', () => {
  const now = 100 * DAY_MS;

  it('is inactive after the days without activity, unless already paused or turned off', () => {
    expect(isChannelInactive({ lastActiveAt: now - 30 * DAY_MS, pause: null }, now, 30)).toBe(true);
    expect(isChannelInactive({ lastActiveAt: now - 30 * DAY_MS + 1, pause: null }, now, 30)).toBe(false);
    expect(isChannelInactive({ lastActiveAt: 0, pause: { reason: 'manual', at: 1 } }, now, 30)).toBe(false);
    expect(isChannelInactive({ lastActiveAt: 0, pause: null }, now, 0)).toBe(false);
  });
});

describe('deleteAccountTokens', () => {
  it('deletes the tokens only while they are still the rejected ones', async () => {
    const { tokens } = getBootedRepos();
    await storeTokens(OWNER_ID, 'streamer', 'old-refresh');
    await storeTokens(OWNER_ID, 'streamer', 'new-refresh');
    await expect(tokens.deleteAccountTokens(OWNER_ID, 'old-refresh')).resolves.toBe(false);
    await expect(tokens.loadAccountTokens(OWNER_ID)).resolves.toMatchObject({ refresh_token: 'new-refresh' });
    await expect(tokens.deleteAccountTokens(OWNER_ID, 'new-refresh')).resolves.toBe(true);
    await expect(tokens.loadAccountTokens(OWNER_ID)).resolves.toBeUndefined();
  });

  it('deletes every panel session of an account', async () => {
    await expect(getBootedRepos().panelSessions.deleteForUser(OWNER_USER_ID)).resolves.toBe(0);
  });
});
