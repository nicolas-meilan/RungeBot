import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, execute, getBootedRepos, OWNER_USER_ID, query } from '../../helpers/app';
import { createUsageStats, HEARTBEAT_INTERVAL_MS } from '../../../apps/server/src/services/usageStats';

const DAY = HEARTBEAT_INTERVAL_MS;

/** Telemetry that records what it would send, active unless told otherwise. */
const fakeTelemetry = (active = true) => {
  const state = { active };
  return {
    state,
    track: vi.fn(),
    captureError: vi.fn(),
    isActive: () => state.active,
  };
};

const botUserId = async () => (await query<{ id: number }>('SELECT id FROM "user" WHERE twitch_username = ?', ['botty']))[0].id;

beforeEach(async () => {
  await bootApp();
});

describe('TelemetryRepository usage', () => {
  it('describes each channel by counts only, with its random ID', async () => {
    const repos = getBootedRepos();
    await execute('INSERT INTO chat_event (user_id, source_type, event_key, action) VALUES (?, ?, ?, ?)', [OWNER_USER_ID, 'eventsub', 'onfollow', 'hola']);
    await execute('INSERT INTO chat_timer (user_id, name, interval_minutes, action) VALUES (?, ?, ?, ?)', [OWNER_USER_ID, 'redes', 10, 'seguime']);
    await execute('UPDATE chat_channel_settings SET ai_url = ? WHERE user_id = ?', ['https://ai.test', OWNER_USER_ID]);
    const [owner] = await query<{ telemetry_id: string }>('SELECT telemetry_id FROM "user" WHERE id = ?', [OWNER_USER_ID]);

    const [channel, ...others] = await repos.telemetry.getChannelUsage();
    expect(others).toEqual([]);
    expect(channel).toMatchObject({
      userId: OWNER_USER_ID,
      telemetryId: owner.telemetry_id,
      platform: 'twitch',
      shareStats: true,
      // No tokens stored in the test database.
      ready: false,
      pause: null,
      ownBot: false,
      sharedBot: false,
      ai: true,
      events: 1,
      timers: 1,
      lists: 0,
      overlayTriggers: 0,
    });
    expect(channel.commands).toBeGreaterThanOrEqual(0);
  });

  it('adds to the stored counters, drops those of missing accounts, and clears them with a heartbeat', async () => {
    const repos = getBootedRepos();
    await repos.telemetry.addUsageCounters([{ userId: OWNER_USER_ID, name: 'chat_commands', count: 2 }, { userId: 999, name: 'chat_commands', count: 5 }]);
    await repos.telemetry.addUsageCounters([{ userId: OWNER_USER_ID, name: 'chat_commands', count: 3 }, { userId: OWNER_USER_ID, name: 'live_hours', count: 0 }]);
    expect(await repos.telemetry.getUsageCounters()).toEqual([{ userId: OWNER_USER_ID, name: 'chat_commands', count: 5 }]);
    expect(await repos.telemetry.getLastHeartbeatAt()).toBeNull();

    await repos.telemetry.completeHeartbeat(1234);
    expect(await repos.telemetry.getUsageCounters()).toEqual([]);
    expect(await repos.telemetry.getLastHeartbeatAt()).toBe(1234);
  });
});

describe('createUsageStats', () => {
  it('counts per channel, keeps the counts across a restart, and sends one heartbeat a day', async () => {
    let now = 1_000_000;
    const telemetry = fakeTelemetry();
    const first = createUsageStats({ telemetry, repos: getBootedRepos(), now: () => now });
    first.count(OWNER_USER_ID, 'chat_commands');
    first.count(OWNER_USER_ID, 'chat_commands');
    first.count(OWNER_USER_ID, 'overlay_alerts');
    first.count(OWNER_USER_ID, 'playlist_songs', 20);
    first.count(OWNER_USER_ID, 'playlist_songs_added', 0);
    await first.stop();
    expect(telemetry.track).not.toHaveBeenCalled();

    // Started again: the saved counts and the live hour go in the first heartbeat.
    const second = createUsageStats({ telemetry, repos: getBootedRepos(), now: () => now });
    const stopWatching = second.watchLiveChannels(() => [OWNER_USER_ID, OWNER_USER_ID]);
    second.count(OWNER_USER_ID, 'twitch_events');
    await second.hourly();
    const [owner] = await query<{ telemetry_id: string }>('SELECT telemetry_id FROM "user" WHERE id = ?', [OWNER_USER_ID]);
    expect(telemetry.track).toHaveBeenCalledWith('heartbeat', expect.objectContaining({ channels: 1, ready: 0, ai: false, sharing: 1 }));
    expect(telemetry.track).toHaveBeenCalledWith('channel_heartbeat', expect.objectContaining({
      channel_id: owner.telemetry_id,
      platform: 'twitch',
      chat_commands: 2,
      twitch_events: 1,
      other_runs: 0,
      overlay_alerts: 1,
      live_hours: 1,
      playlist_songs: 20,
      playlist_songs_added: 0,
      songs_spotify_link: 0,
      was_live: true,
    }));
    for (const [, properties] of telemetry.track.mock.calls) {
      expect(JSON.stringify(properties)).not.toMatch(/streamer|botty|1001|2002/);
    }
    expect(await getBootedRepos().telemetry.getUsageCounters()).toEqual([]);

    // Within the day nothing more is sent; after it, the next heartbeat starts from zero.
    telemetry.track.mockClear();
    stopWatching();
    now += DAY - 1;
    await second.hourly();
    expect(telemetry.track).toHaveBeenCalledTimes(0);
    now += 1;
    await second.hourly();
    expect(telemetry.track).toHaveBeenCalledWith('channel_heartbeat', expect.objectContaining({ chat_commands: 0, live_hours: 0, was_live: false }));
    await second.stop();
  });

  it('sends no heartbeat for a channel whose account turned statistics off, and drops its counts', async () => {
    const telemetry = fakeTelemetry();
    const usage = createUsageStats({ telemetry, repos: getBootedRepos() });
    await execute('UPDATE "user" SET share_stats = 0 WHERE id = ?', [OWNER_USER_ID]);
    usage.count(OWNER_USER_ID, 'chat_commands');
    await usage.hourly();
    expect(telemetry.track).toHaveBeenCalledExactlyOnceWith('heartbeat', expect.objectContaining({ channels: 1, sharing: 0 }));
    expect(await getBootedRepos().telemetry.getUsageCounters()).toEqual([]);
  });

  it('counts and sends nothing while telemetry does not send', async () => {
    const telemetry = fakeTelemetry(false);
    const usage = createUsageStats({ telemetry, repos: getBootedRepos() });
    usage.watchLiveChannels(() => [OWNER_USER_ID]);
    usage.count(OWNER_USER_ID, 'chat_commands');
    await usage.hourly();
    await usage.stop();
    expect(telemetry.track).not.toHaveBeenCalled();
    expect(await getBootedRepos().telemetry.getUsageCounters()).toEqual([]);
    expect(await getBootedRepos().telemetry.getLastHeartbeatAt()).toBeNull();
  });

  it('tells a channel shared by its bot and a channel whose bot is its own', async () => {
    const repos = getBootedRepos();
    const botId = await botUserId();
    await execute('INSERT INTO chat_channel_settings (user_id, bot_id) VALUES (?, (SELECT bot_id FROM chat_channel_settings WHERE user_id = ?))', [botId, OWNER_USER_ID]);
    const channels = await repos.telemetry.getChannelUsage();
    expect(channels.map(({ userId, ownBot, sharedBot }) => ({ userId, ownBot, sharedBot }))).toEqual([
      { userId: OWNER_USER_ID, ownBot: false, sharedBot: true },
      { userId: botId, ownBot: true, sharedBot: true },
    ]);
  });

  it('keeps counts whose save failed for the next one, and never rejects', async () => {
    const repos = getBootedRepos();
    const addUsageCounters = vi.fn(repos.telemetry.addUsageCounters).mockRejectedValueOnce(new Error('busy'));
    const usage = createUsageStats({ telemetry: fakeTelemetry(), repos: { telemetry: { ...repos.telemetry, addUsageCounters } } });
    usage.count(OWNER_USER_ID, 'chat_commands');
    await expect(usage.flush()).resolves.toBeUndefined();
    await usage.flush();
    expect(await repos.telemetry.getUsageCounters()).toEqual([{ userId: OWNER_USER_ID, name: 'chat_commands', count: 1 }]);
  });
});
