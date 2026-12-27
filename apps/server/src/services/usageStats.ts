import type { MusicUsage } from '@runge-bot/core/domain/music';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { ChannelUsage, Telemetry, UsageCount } from '@runge-bot/core/domain/telemetry';
import logger from '@runge-bot/core/utils/logger';

/** What is counted per channel between heartbeats. Counts only: never what ran or who ran it. */
export type UsageCounter =
  /** A chat command ran (typed in the chat). */
  | 'chat_commands'
  /** A Twitch event (EventSub or a power-up) ran its action. */
  | 'twitch_events'
  /** A command ran from another action (a timer, an event, an expired list item). */
  | 'other_runs'
  /** An overlay alert was shown (sent to at least one open overlay). */
  | 'overlay_alerts'
  /** An hourly check found the stream live. */
  | 'live_hours'
  /** The music was turned on in RungeBot instead of the overlay. */
  | 'music_listens'
  | MusicUsage;

export const USAGE_COUNTERS: readonly UsageCounter[] = [
  'chat_commands', 'twitch_events', 'other_runs', 'overlay_alerts', 'live_hours', 'music_listens',
  'songs_youtube_link', 'songs_spotify_link', 'songs_by_name', 'playlists_youtube', 'playlists_spotify', 'playlist_songs', 'playlist_songs_added',
  'youtube_unanswered', 'youtube_unreadable', 'spotify_unanswered', 'spotify_unreadable',
];

/** Counts usage per channel and sends the daily heartbeats. */
export interface UsageStats {
  /** Adds to a channel's counter (nothing while telemetry does not send). Never throws, never waits. */
  count: (channelId: number, counter: UsageCounter, by?: number) => void;
  /** Tells which channels are live right now, for the hourly check; returns the function that stops it. */
  watchLiveChannels: (probe: () => readonly number[]) => () => void;
  /** Saves the counters now and then, checks the live channels hourly, and sends a heartbeat when one is due. */
  start: () => void;
  /** Stops the checks and saves the counters. Never rejects. */
  stop: () => Promise<void>;
  /** Saves the counters held in memory. Never rejects. */
  flush: () => Promise<void>;
  /** The hourly work: counts the live channels and sends the heartbeats if a day passed. Never rejects. */
  hourly: () => Promise<void>;
}

/** Usage that counts nothing: telemetry not configured. */
export const inactiveUsageStats: UsageStats = Object.freeze({
  count: () => undefined,
  watchLiveChannels: () => () => undefined,
  start: () => undefined,
  stop: async () => undefined,
  flush: async () => undefined,
  hourly: async () => undefined,
});

/** How often the counters held in memory are saved. */
export const USAGE_FLUSH_MS = 10 * 60 * 1000;
/** How often the live channels are counted and the heartbeat checked. */
export const USAGE_HOURLY_MS = 60 * 60 * 1000;
/** How long between two heartbeats of the installation. */
export const HEARTBEAT_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface UsageStatsOptions {
  /** Where events go: counted and sent only while it is active. */
  telemetry: Telemetry & { isActive: () => boolean };
  repos: Pick<Repositories, 'telemetry'>;
  /** For tests: the clock. */
  now?: () => number;
}

/** What a channel has configured, as heartbeat properties. */
const channelProperties = (channel: ChannelUsage) => ({
  channel_id: channel.telemetryId,
  platform: channel.platform,
  ready: channel.ready,
  paused: channel.pause ?? 'no',
  own_bot: channel.ownBot,
  shared_bot: channel.sharedBot,
  ai: channel.ai,
  commands: channel.commands,
  events: channel.events,
  timers: channel.timers,
  lists: channel.lists,
  variables: channel.variables,
  overlay_triggers: channel.overlayTriggers,
  overlay_elements: channel.overlayElements,
  overlay_files: channel.overlayFiles,
});

/**
 * Counts each channel's usage in memory, saves it every 10 minutes and when stopping (so closing the app loses
 * nothing), and once a day sends the installation's `heartbeat` and a `channel_heartbeat` for each channel whose
 * account shares statistics; then the counters start again. The first heartbeat goes on the first check.
 */
export const createUsageStats = ({ telemetry, repos, now = Date.now }: UsageStatsOptions): UsageStats => {
  const pending = new Map<number, Map<UsageCounter, number>>();
  const timers: ReturnType<typeof setInterval>[] = [];
  let liveProbe: (() => readonly number[]) | undefined;
  /** The saves and the heartbeats run one at a time. */
  let queue: Promise<void> = Promise.resolve();

  const enqueue = (work: () => Promise<void>, failure: string): Promise<void> => {
    const run = queue.then(work).catch((error: unknown) => {
      logger.warn(`${failure}: ${error instanceof Error ? error.message : String(error)}`);
    });
    queue = run;
    return run;
  };

  const add = (channelId: number, counter: UsageCounter, by = 1) => {
    const counters = pending.get(channelId) ?? new Map<UsageCounter, number>();
    counters.set(counter, (counters.get(counter) ?? 0) + by);
    pending.set(channelId, counters);
  };

  const save = async () => {
    if (!pending.size) return;
    const counts: UsageCount[] = [...pending].flatMap(([userId, counters]) => [...counters].map(([name, count]) => ({ userId, name, count })));
    pending.clear();
    try {
      await repos.telemetry.addUsageCounters(counts);
    } catch (error) {
      // Kept for the next try.
      for (const { userId, name, count } of counts) add(userId, name as UsageCounter, count);
      throw error;
    }
  };

  const sendHeartbeats = async () => {
    if (!telemetry.isActive()) return;
    const at = now();
    const last = await repos.telemetry.getLastHeartbeatAt();
    if (last !== null && at - last < HEARTBEAT_INTERVAL_MS) return;
    await save();
    const channels = await repos.telemetry.getChannelUsage();
    const counters = await repos.telemetry.getUsageCounters();
    telemetry.track('heartbeat', {
      channels: channels.length,
      ready: channels.filter(({ ready }) => ready).length,
      paused_manual: channels.filter(({ pause }) => pause === 'manual').length,
      paused_inactive: channels.filter(({ pause }) => pause === 'inactive').length,
      ai: channels.some(({ ai }) => ai),
      ai_channels: channels.filter(({ ai }) => ai).length,
      sharing: channels.filter(({ shareStats }) => shareStats).length,
    });
    for (const channel of channels) {
      if (!channel.shareStats) continue;
      const own = counters.filter(({ userId }) => userId === channel.userId);
      const counted = Object.fromEntries(USAGE_COUNTERS.map((name) => [name, own.find((count) => count.name === name)?.count ?? 0]));
      telemetry.track('channel_heartbeat', { ...channelProperties(channel), ...counted, was_live: (counted.live_hours ?? 0) > 0 });
    }
    // The counters of accounts that do not share are dropped too: they never leave the installation.
    await repos.telemetry.completeHeartbeat(at);
  };

  const flush = () => enqueue(save, 'Could not save the usage counters');

  const hourly = () => enqueue(async () => {
    if (telemetry.isActive()) for (const channelId of new Set(liveProbe?.() ?? [])) add(channelId, 'live_hours');
    await sendHeartbeats();
  }, 'Could not send the usage heartbeat');

  return {
    count: (channelId, counter, by = 1) => {
      if (!telemetry.isActive() || by < 1) return;
      add(channelId, counter, by);
    },
    watchLiveChannels: (probe) => {
      liveProbe = probe;
      return () => {
        if (liveProbe === probe) liveProbe = undefined;
      };
    },
    start: () => {
      if (timers.length) return;
      timers.push(setInterval(() => { void flush(); }, USAGE_FLUSH_MS), setInterval(() => { void hourly(); }, USAGE_HOURLY_MS));
      for (const timer of timers) timer.unref();
      void hourly();
    },
    stop: async () => {
      for (const timer of timers.splice(0)) clearInterval(timer);
      await flush();
    },
    flush,
    hourly,
  };
};
