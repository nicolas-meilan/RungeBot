import { describe, expect, it, vi } from 'vitest';
import {
  createSongSearches, MAX_CHANNEL_SEARCHES, MAX_REMEMBERED, MAX_TOTAL_SEARCHES, REMEMBER_MS,
} from '@runge-bot/core/services/music/searches';

const LIMIT = 'Too many searches in a minute.';

describe('song searches', () => {
  it('limits each channel by the minute, without holding back the others', () => {
    let at = 0;
    const searches = createSongSearches(() => at);
    for (let turn = 0; turn < MAX_CHANNEL_SEARCHES; turn += 1) searches.count(1);
    expect(() => searches.count(1)).toThrow(LIMIT);
    expect(() => searches.count(2)).not.toThrow();
    at = 60_000;
    expect(() => searches.count(1)).not.toThrow();
  });

  it('limits all the channels together', () => {
    const searches = createSongSearches(() => 0);
    for (let channel = 0; channel < MAX_TOTAL_SEARCHES; channel += 1) searches.count(channel);
    expect(() => searches.count(MAX_TOTAL_SEARCHES)).toThrow(LIMIT);
  });

  it('remembers an answer for a while, and never an empty one', async () => {
    let at = 0;
    const searches = createSongSearches(() => at);
    const ask = vi.fn(async () => ['a']);
    await searches.remember('one', ask);
    await expect(searches.remember('one', ask)).resolves.toEqual(['a']);
    expect(ask).toHaveBeenCalledTimes(1);
    at = REMEMBER_MS;
    await searches.remember('one', ask);
    expect(ask).toHaveBeenCalledTimes(2);

    const nothing = vi.fn(async () => []);
    await searches.remember('none', nothing);
    await searches.remember('none', nothing);
    expect(nothing).toHaveBeenCalledTimes(2);
  });

  it('forgets the oldest past its size', async () => {
    const searches = createSongSearches(() => 0);
    const ask = vi.fn(async () => 'x');
    for (let key = 0; key <= MAX_REMEMBERED; key += 1) await searches.remember(String(key), ask);
    ask.mockClear();
    await searches.remember(String(MAX_REMEMBERED), ask);
    await searches.remember('0', ask);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
