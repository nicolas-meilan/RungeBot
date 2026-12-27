import { describe, expect, it, vi } from 'vitest';
import type { HttpClient, HttpResponse } from '@runge-bot/core/domain/http';
import { parseSongQuery, songUrl } from '@runge-bot/core/services/music/providers';
import { youtubeProvider } from '@runge-bot/core/services/music/youtube';
import { playlistPage, searchResults, videoId } from '../../helpers/music';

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
    'https://open.spotify.com/album/4cOdK2wGLETKBW3PvgPWqT',
    'https://open.spotify.com/track/1',
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `https://evil.example/?u=youtube.com/watch?v=${ID}`,
  ])('knows that %s is a link but not a song', (link) => {
    expect(parseSongQuery(link)).toEqual({ kind: 'unsupported-link' });
  });

  it('knows the links of songs of Spotify, which a provider has to find', () => {
    expect(parseSongQuery('<https://open.spotify.com/intl-es/track/4cOdK2wGLETKBW3PvgPWqT?si=x>')).toEqual({ kind: 'spotify', link: { kind: 'track', id: '4cOdK2wGLETKBW3PvgPWqT' } });
    expect(parseSongQuery('https://spotify.link/hRkBrwub9xb')).toEqual({ kind: 'spotify', link: { kind: 'short', code: 'hRkBrwub9xb' } });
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
    await expect(youtubeProvider.search(http, 'give you up', 'secret-key')).resolves.toEqual([ID]);
    const [{ url, headers }] = http.request.mock.calls[0]!;
    expect(url).not.toContain('secret-key');
    expect(headers).toMatchObject({ 'X-Goog-Api-Key': 'secret-key' });
    expect(new URL(url).searchParams.get('q')).toBe('give you up');
    expect(new URL(url).searchParams.get('videoEmbeddable')).toBe('true');
  });

  it.each([
    [{ status: 403 }, 'The YouTube search limit of today was reached.'],
    [{ status: 429 }, 'The YouTube search limit of today was reached.'],
    [{ status: 400 }, 'YouTube rejected the API key of this channel.'],
    [{ status: 503 }, 'YouTube is not answering. Try again in a moment.'],
  ])('explains why a search failed (%j)', async (response, message) => {
    await expect(youtubeProvider.search(answering(response), 'x', 'key')).rejects.toThrow(message);
  });

  it.each([[], [{ id: { videoId: '"><script>' } }]].map((items) => [items]))('finds nothing in %j', async (items) => {
    await expect(youtubeProvider.search(answering({ data: { items } }), 'x', 'key')).resolves.toEqual([]);
  });

  it('searches without a key as the page of YouTube does: a fixed address, and what was written only as the text', async () => {
    const others = ['aaaaaaaaaa1', 'aaaaaaaaaa2', 'aaaaaaaaaa3'];
    const http = answering({ data: searchResults([{ id: 'liveliveliv', live: true }, { id: '"><script>' }, { id: ID }, ...others.map((id) => ({ id }))]) });
    const name = 'https://evil.example/?q="},"x":{"';
    await expect(youtubeProvider.search(http, name)).resolves.toEqual([ID, 'aaaaaaaaaa1', 'aaaaaaaaaa2']);
    const [{ url, headers, body }] = http.request.mock.calls[0]!;
    expect(url).toBe('https://www.youtube.com/youtubei/v1/search?prettyPrint=false');
    expect(body).toMatchObject({ query: name });
    expect(Object.keys(headers)).toEqual(['Accept']);
  });

  it('finds nothing without a key when the page has no video', async () => {
    await expect(youtubeProvider.search(answering({ data: searchResults([]) }), 'x')).resolves.toEqual([]);
  });

  it.each([[{ status: 403 }], [{ status: 429 }], [{ status: 200, data: '<html>' }], [{ status: 200, data: { changed: true } }]])('asks for a link when the page answers something else (%j)', async (response) => {
    await expect(youtubeProvider.search(answering(response), 'x')).rejects.toThrow('The search is not working now. Use a YouTube link.');
  });
});

describe('reading a playlist of YouTube', () => {
  const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => videoId(from + index));

  /** Each answer in its turn. */
  const answeringInTurn = (...responses: Partial<HttpResponse>[]) => {
    const http = answering({});
    for (const response of responses) http.request.mockResolvedValueOnce({ status: 200, headers: {}, data: undefined, ...response } as HttpResponse);
    return http;
  };

  it('asks for it as the page of YouTube does, and leaves the suggestions out', async () => {
    const http = answeringInTurn({ data: playlistPage([ID, '"><script>', videoId(1)]) });
    await expect(youtubeProvider.readPlaylist(http, 'PLmine')).resolves.toEqual([ID, videoId(1)]);
    expect(http.request).toHaveBeenCalledOnce();
    const [{ url, body }] = http.request.mock.calls[0]!;
    expect(url).toBe('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false');
    expect(body).toMatchObject({ browseId: 'VLPLmine' });
  });

  it('reads a long one page by page, 200 songs at most', async () => {
    const http = answeringInTurn({ data: playlistPage(ids(1, 100), 'second') }, { data: { actions: [playlistPage(ids(101, 201), 'third')] } });
    await expect(youtubeProvider.readPlaylist(http, 'PLmine')).resolves.toEqual(ids(1, 200));
    expect(http.request.mock.calls.map(([{ body }]) => (body as { continuation?: string }).continuation)).toEqual([undefined, 'second']);
  });

  it('does not take half of it for the whole when YouTube stops answering', async () => {
    const http = answeringInTurn({ data: playlistPage(ids(1, 100), 'second') }, { status: 429 });
    await expect(youtubeProvider.readPlaylist(http, 'PLmine')).rejects.toThrow('YouTube is not answering. Try again in a moment.');
  });

  it.each([
    [200, 401, 'YouTube does not let that playlist be read outside its site.'],
    [400, 401, 'YouTube does not let that playlist be read outside its site.'],
    [200, 404, 'That playlist is private, empty, or does not exist.'],
    [200, 200, 'That playlist is private, empty, or does not exist.'],
    [429, 500, 'YouTube is not answering. Try again in a moment.'],
  ])('says why there is no song to read (page %i, oEmbed %i)', async (page, embed, message) => {
    await expect(youtubeProvider.readPlaylist(answeringInTurn({ status: page, data: { changed: true } }, { status: embed }), 'PLmine')).rejects.toThrow(message);
  });

  it('refuses what is not the ID of a playlist, without asking', async () => {
    const http = answering({});
    await expect(youtubeProvider.readPlaylist(http, 'https://evil.test')).rejects.toThrow('That is not a playlist.');
    expect(http.request).not.toHaveBeenCalled();
  });
});
