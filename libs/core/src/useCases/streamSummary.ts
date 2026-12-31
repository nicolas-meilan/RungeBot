import type { Repositories } from '../domain/ports';
import type { StreamSummary } from '../domain/streamSummary';

const PODIUM = 3;

export interface StreamSummaryService {
  /** The last stream, once it ended; null while one goes on or when there is nothing to show of it. */
  getLast: (channelId: number, broadcasterTwitchId: string) => Promise<StreamSummary | null>;
}

export const createStreamSummaryService = ({ streamSummary }: Pick<Repositories, 'streamSummary'>): StreamSummaryService => ({
  getLast: async (channelId, broadcasterTwitchId) => {
    const stream = await streamSummary.get(channelId);
    if (!stream || stream.endedAt === null) return null;
    const { startedAt, endedAt } = stream;
    const viewers = stream.viewers.filter(({ twitchId }) => twitchId !== broadcasterTwitchId);
    const chatters = viewers.filter(({ messages }) => messages > 0)
      .sort((a, b) => b.messages - a.messages)
      .slice(0, PODIUM)
      .map(({ name, messages }) => ({ name, messages }));
    const [top] = viewers.filter(({ songs }) => songs > 0).sort((a, b) => b.songs - a.songs);
    const winners = await streamSummary.getWinners(channelId, startedAt, endedAt);
    if (!chatters.length && !winners.length && !top) return null;
    return { startedAt, endedAt, chatters, winners, requester: top ? { name: top.name, songs: top.songs } : null };
  },
});
