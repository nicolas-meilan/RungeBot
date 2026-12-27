import { describe, expect, it, vi } from 'vitest';
import type { HttpClient } from '@runge-bot/core/domain/http';
import { MUSIC_PROVIDERS } from '@runge-bot/core/services/music/providers';
import { readSpotifyPlaylist, readSpotifyTrack } from '@runge-bot/core/services/music/spotify';
import { musicChecks, runCheck } from '../../../scripts/check-music-links.mjs';
import { playlistPage, searchResults, spotifyId, spotifyPage, spotifyPlaylist, spotifyTrack, videoId } from '../../helpers/music';

const SONG = 'dQw4w9WgXcQ';
const PLAYLIST = '37i9dQZF1DXcBWIGoYBM5M';
const wait = async () => undefined;
const checks = musicChecks({ youtube: MUSIC_PROVIDERS.youtube, readSpotifyTrack, readSpotifyPlaylist });

/** The two services as they answer today, with one of the answers changed. */
const services = (answer?: (url: string) => { status: number; data: unknown } | undefined): HttpClient => ({
  request: vi.fn(async ({ url, body }) => {
    const changed = answer?.(url);
    if (changed) return changed;
    const data = () => {
      if (url.includes('youtube.com/oembed')) return { title: 'Rick Astley - Never Gonna Give You Up', author_name: 'Rick Astley' };
      if (url.includes('/search')) return searchResults([{ id: SONG, title: 'Rick Astley - Never Gonna Give You Up', channel: 'Rick Astley' }]);
      if (url.includes('/browse')) {
        return (body as { continuation?: string }).continuation ? playlistPage([videoId(101)]) : playlistPage(Array.from({ length: 100 }, (_, index) => videoId(index + 1)), 'more');
      }
      if (url.includes('/embed/track')) return spotifyPage(spotifyTrack('Never Gonna Give You Up', ['Rick Astley'], 214));
      return spotifyPage(spotifyPlaylist(Array.from({ length: 50 }, (_, index) => ({ title: `Song ${index}`, artists: 'Somebody' })), PLAYLIST));
    };
    return { status: 200, data: data() };
  }),
});
const outcomes = async (http: HttpClient) => Promise.all(checks.map(async ([, run]) => (await runCheck(http, run, { wait })).outcome));

describe('the daily check of the music links', () => {
  it('passes with what the services answer today', async () => {
    await expect(outcomes(services())).resolves.toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  });

  it('fails when a service answers something else', async () => {
    await expect(outcomes(services((url) => (url.includes('spotify') ? { status: 200, data: '<html>New</html>' } : undefined))))
      .resolves.toEqual(['ok', 'ok', 'ok', 'changed', 'changed']);
    await expect(outcomes(services((url) => (url.includes('youtubei') ? { status: 200, data: { contents: {} } } : undefined))))
      .resolves.toEqual(['ok', 'changed', 'changed', 'changed', 'ok']);
    // The first page, without what asks for the next one.
    await expect(outcomes(services((url) => (url.includes('/browse') ? { status: 200, data: playlistPage([videoId(1), videoId(2)]) } : undefined))))
      .resolves.toEqual(['ok', 'ok', 'changed', 'ok', 'ok']);
    // Songs that lost their length, which chooses the video.
    const untimed = spotifyPage({ ...spotifyPlaylist([]), uri: `spotify:playlist:${PLAYLIST}`, trackList: Array.from({ length: 50 }, (_, index) => ({ uri: `spotify:track:${spotifyId(index)}`, title: 'A', subtitle: 'B' })) });
    await expect(outcomes(services((url) => (url.includes('/embed/playlist') ? { status: 200, data: untimed } : undefined)))).resolves.toEqual(['ok', 'ok', 'ok', 'ok', 'changed']);
  });

  it.each([403, 429, 503])('only warns when a service refuses to answer (%i)', async (status) => {
    await expect(outcomes(services(() => ({ status, data: '' })))).resolves.toEqual(Array(5).fill('unanswered'));
  });

  it('only warns without a connection', async () => {
    await expect(outcomes({ request: async () => { throw new Error('offline'); } })).resolves.toEqual(Array(5).fill('unanswered'));
  });

  it('tries again before it says anything', async () => {
    let calls = 0;
    const run = async () => {
      calls += 1;
      if (calls < 3) throw new Error('No');
    };
    await expect(runCheck(services(), run, { wait })).resolves.toEqual({ outcome: 'ok' });
    calls = -10;
    await expect(runCheck(services(), run, { wait })).resolves.toEqual({ outcome: 'changed', reason: 'No' });
    expect(calls).toBe(-7);
  });
});
