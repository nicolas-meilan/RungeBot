import { MusicError } from '../../domain/music';

export const MAX_CHANNEL_SEARCHES = 20;
/** Every channel of the process goes out through one address. */
export const MAX_TOTAL_SEARCHES = 2_000;
const WINDOW_MS = 60_000;
export const MAX_REMEMBERED = 2_000;
export const REMEMBER_MS = 6 * 60 * 60 * 1000;

/** How much is asked of YouTube and Spotify without a key, and what the searches by name already answered. */
export interface SongSearches {
  /** Counts one search of a channel. Throws when the channel, or all of them together, reached the limit of the minute. */
  count: (channelId: number) => void;
  /**
   * The answer to `key`: the remembered one, or what `ask` gives. Failures and empty answers are asked again, and the
   * oldest are forgotten past the size or the age limit.
   */
  remember: <Answer>(key: string, ask: () => Promise<Answer>) => Promise<Answer>;
}

export const createSongSearches = (now: () => number = Date.now): SongSearches => {
  let total: number[] = [];
  const byChannel = new Map<number, number[]>();
  const answers = new Map<string, { answer: unknown; until: number }>();

  return {
    count: (channelId) => {
      const at = now();
      const recent = (times: number[]) => times.filter((time) => at - time < WINDOW_MS);
      total = recent(total);
      const own = recent(byChannel.get(channelId) ?? []);
      byChannel.set(channelId, own);
      if (own.length >= MAX_CHANNEL_SEARCHES || total.length >= MAX_TOTAL_SEARCHES) {
        throw new MusicError('Too many searches in a minute. Try again in a moment, or use a YouTube link.', true);
      }
      own.push(at);
      total.push(at);
    },
    remember: async <Answer>(key: string, ask: () => Promise<Answer>): Promise<Answer> => {
      const known = answers.get(key);
      if (known && known.until > now()) return known.answer as Answer;
      answers.delete(key);
      const answer = await ask();
      if (answer === undefined || (Array.isArray(answer) && !answer.length)) return answer;
      answers.set(key, { answer, until: now() + REMEMBER_MS });
      if (answers.size > MAX_REMEMBERED) answers.delete(answers.keys().next().value!);
      return answer;
    },
  };
};
