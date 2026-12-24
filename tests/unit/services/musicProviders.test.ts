import { describe, expect, it, vi } from 'vitest';
import type { HttpClient, HttpResponse } from '@runge-bot/core/domain/http';
import { parseSongQuery, songUrl } from '@runge-bot/core/services/music/providers';
import { youtubeProvider } from '@runge-bot/core/services/music/youtube';

const ID = 'dQw4w9WgXcQ';

/** An HTTP client that answers this, or fails without an answer. */
const answering = (response?: Partial<HttpResponse>) => {
  const request = vi.fn<HttpClient['request']>(async () => {
    if (!response) throw new Error('offline');
    return { status: 200, headers: {}, data: undefined, ...response } as HttpResponse;
  });
  return { request };
};

describe('parseSongQuery', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?list=PL123&v=${ID}&t=42s`,
    `http://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}&si=abc`,
    `https://youtu.be/${ID}?si=abc`,
    `youtu.be/${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `<https://youtu.be/${ID}>`,
  ])('finds the video of %s', (link) => {
    expect(parseSongQuery(link)).toEqual({ kind: 'track', provider: 'youtube', trackId: ID });
  });

  it('takes a bare ID, which could still be a name', () => {
    expect(parseSongQuery(` ${ID} `)).toEqual({ kind: 'track', provider: 'youtube', trackId: ID, bare: true });
    expect(parseSongQuery('californias')).toEqual({ kind: 'name', name: 'californias' });
    expect(parseSongQuery('CALIFORNIAS')).toEqual({ kind: 'name', name: 'CALIFORNIAS' });
  });

  it.each([
    'https://www.youtube.com/playlist?list=PL123',
    'https://www.youtube.com/@channel',
    'https://youtu.be/short',
    'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `https://evil.example/?u=youtube.com/watch?v=${ID}`,
  ])('knows that %s is a link but not a song', (link) => {
    expect(parseSongQuery(link)).toEqual({ kind: 'unsupported-link' });
  });

  it('leaves anything else as a name', () => {
    expect(parseSongQuery('never gonna give you up')).toEqual({ kind: 'name', name: 'never gonna give you up' });
    expect(parseSongQuery('   ')).toEqual({ kind: 'name', name: '' });
  });

  it('writes the address of a song', () => {
    expect(songUrl({ provider: 'youtube', trackId: ID })).toBe(`https://youtu.be/${ID}`);
  });
});

describe('the YouTube provider', () => {
  it('reads the title and the channel of a video without any key', async () => {
    const http = answering({ data: { title: '  Never \n Gonna  Give You Up ', author_name: 'Rick Astley' } });
    await expect(youtubeProvider.read(http, ID)).resolves.toEqual({ provider: 'youtube', trackId: ID, title: 'Never Gonna Give You Up', artist: 'Rick Astley' });
    const [{ url, headers }] = http.request.mock.calls[0]!;
    expect(new URL(url).searchParams.get('url')).toBe(`https://www.youtube.com/watch?v=${ID}`);
    expect(JSON.stringify(headers)).not.toMatch(/key/i);
  });

  it.each([
    [{ status: 401 }, 'That video cannot be played outside YouTube.'],
    [{ status: 403 }, 'That video cannot be played outside YouTube.'],
    [{ status: 404 }, 'That video does not exist.'],
    [{ status: 400 }, 'That video does not exist.'],
    [{ status: 500 }, 'YouTube is not answering. Try again in a moment.'],
    [{ status: 200, data: 'nonsense' }, 'YouTube is not answering. Try again in a moment.'],
    [undefined, 'YouTube is not answering. Try again in a moment.'],
  ])('explains why a video cannot be read (%j)', async (response, message) => {
    await expect(youtubeProvider.read(answering(response), ID)).rejects.toThrow(message);
  });

  it('searches with the key in a header, never in the address', async () => {
    const http = answering({ data: { items: [{ id: { videoId: ID } }] } });
    await expect(youtubeProvider.search(http, 'secret-key', 'give you up')).resolves.toBe(ID);
    const [{ url, headers }] = http.request.mock.calls[0]!;
    expect(url).not.toContain('secret-key');
    expect(headers).toMatchObject({ 'X-Goog-Api-Key': 'secret-key' });
    expect(new URL(url).searchParams.get('q')).toBe('give you up');
    expect(new URL(url).searchParams.get('videoEmbeddable')).toBe('true');
  });

  it.each([
    [{ status: 403 }, 'The YouTube search limit of today was reached. Use a YouTube link.'],
    [{ status: 429 }, 'The YouTube search limit of today was reached. Use a YouTube link.'],
    [{ status: 400 }, 'YouTube rejected the API key of this channel. Use a YouTube link.'],
    [{ status: 200, data: { items: [] } }, 'No song was found with that name.'],
    [{ status: 200, data: { items: [{ id: { videoId: '"><script>' } }] } }, 'No song was found with that name.'],
    [{ status: 503 }, 'YouTube is not answering. Try again in a moment.'],
  ])('explains why a search failed (%j)', async (response, message) => {
    await expect(youtubeProvider.search(answering(response), 'key', 'x')).rejects.toThrow(message);
  });
});
