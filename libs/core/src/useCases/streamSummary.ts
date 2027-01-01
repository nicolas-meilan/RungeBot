import type { Repositories } from '../domain/ports';
import type { StoredStream, StreamSummary } from '../domain/streamSummary';

const PODIUM = 3;
/** With fewer songs nobody is the DJ of the stream. */
const DJ_SONGS = 2;
/** The streams the panel can go through. */
export const MAX_STREAM_SUMMARIES = 30;
/** A stream that starts this soon after the last one ended is the same one, after a dropped connection. */
const RESUME_MS = 15 * 60 * 1000;

export interface StreamSummaryService {
  /** The stream that Twitch says started at that time is live: the last one is archived when this is another. */
  open: (channelId: number, broadcasterTwitchId: string, twitchStartedAt: number, now: number) => Promise<void>;
  /**
   * One finished stream, 0 being the last one, and how many there are. Nothing while a stream goes on, nor for
   * the streams with nothing to show.
   */
  getAt: (channelId: number, broadcasterTwitchId: string, at: number) => Promise<{ summary: StreamSummary | null; at: number; total: number }>;
}

export const createStreamSummaryService = ({ streamSummary }: Pick<Repositories, 'streamSummary'>): StreamSummaryService => {
  const summarize = async (channelId: number, broadcasterTwitchId: string, stream: StoredStream, endedAt: number): Promise<StreamSummary | null> => {
    const { startedAt, followers, subs, raids } = stream;
    const viewers = stream.viewers.filter(({ twitchId }) => twitchId !== broadcasterTwitchId);
    const writers = viewers.filter(({ messages }) => messages > 0).sort((a, b) => b.messages - a.messages);
    // Tied in songs, who wrote the most; tied in both, the first by name (how they are stored).
    const [top] = viewers.filter(({ songs }) => songs >= DJ_SONGS).sort((a, b) => b.songs - a.songs || b.messages - a.messages);
    const winners = await streamSummary.getWinners(channelId, startedAt, endedAt);
    if (!writers.length && !winners.length && !top && !raids && !followers && !subs) return null;
    return {
      startedAt,
      endedAt,
      messages: writers.reduce((total, { messages }) => total + messages, 0),
      people: writers.length,
      followers,
      subs,
      chatters: writers.slice(0, PODIUM).map(({ twitchId, name, messages }) => ({ twitchId, name, messages })),
      winner: winners[winners.length - 1] ?? null,
      giveaways: winners.length,
      requester: top ? { twitchId: top.twitchId, name: top.name, songs: top.songs } : null,
      raids,
    };
  };

  return {
    open: async (channelId, broadcasterTwitchId, twitchStartedAt, now) => {
      const times = await streamSummary.getTimes(channelId);
      const goesOn = !!times && (times.twitchStartedAt === twitchStartedAt || twitchStartedAt - (times.endedAt ?? times.seenAt) < RESUME_MS);
      const stored = times && !goesOn ? await streamSummary.get(channelId) : undefined;
      if (stored) {
        const summary = await summarize(channelId, broadcasterTwitchId, stored, stored.endedAt ?? stored.seenAt);
        if (summary) await streamSummary.archive(channelId, summary);
      }
      await streamSummary.open(channelId, twitchStartedAt, now, goesOn);
    },
    getAt: async (channelId, broadcasterTwitchId, at) => {
      const stored = await streamSummary.get(channelId);
      if (!stored || stored.endedAt === null) return { summary: null, at: 0, total: 0 };
      const last = await summarize(channelId, broadcasterTwitchId, stored, stored.endedAt);
      const all = [...(last ? [last] : []), ...await streamSummary.getHistory(channelId)].slice(0, MAX_STREAM_SUMMARIES);
      const index = Math.min(Math.max(at, 0), Math.max(all.length - 1, 0));
      return { summary: all[index] ?? null, at: index, total: all.length };
    },
  };
};
