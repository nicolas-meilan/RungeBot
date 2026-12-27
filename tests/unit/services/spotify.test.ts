import { describe, expect, it, vi } from 'vitest';
import type { HttpClient, HttpResponse } from '@runge-bot/core/domain/http';
import { parseSpotifyLink, readSpotifyPlaylist, readSpotifyShortLink, readSpotifyTrack } from '@runge-bot/core/services/music/spotify';
import { SPOTIFY_ID as ID, spotifyId, spotifyPage, spotifyPlaylist, spotifyTrack } from '../../helpers/music';

const answering = (response?: Partial<HttpResponse>) => ({
  request: vi.fn<HttpClient['request']>(async () => {
    if (!response) throw new Error('offline');
    return { status: 200, data: undefined, ...response } as HttpResponse;
  }),
});
const LIST = spotifyId(1);
const page = (entity?: object) => answering({ data: spotifyPage(entity) });
const DOWN = 'Spotify is not answering.';

describe('parseSpotifyLink', () => {
  it.each([
    `https://open.spotify.com/track/${ID}`, `https://open.spotify.com/track/${ID}?si=abc&utm_source=x`, `http://open.spotify.com/intl-es/track/${ID}`, `open.spotify.com/track/${ID}`,
    `https://open.spotify.com/embed/track/${ID}`, `https://play.spotify.com/track/${ID}/`, `HTTPS://OPEN.SPOTIFY.COM/track/${ID}`, `spotify:track:${ID}`,
  ])('reads the song of %s', (link) => expect(parseSpotifyLink(link)).toEqual({ kind: 'track', id: ID }));

  it('reads playlists, short links, and the rest', () => {
    expect(parseSpotifyLink(`https://open.spotify.com/playlist/${ID}?si=1`)).toEqual({ kind: 'playlist', id: ID });
    expect(parseSpotifyLink(`spotify:user:me:playlist:${ID}`)).toEqual({ kind: 'playlist', id: ID });
    expect(parseSpotifyLink('https://spotify.link/hRkBrwub9xb')).toEqual({ kind: 'short', code: 'hRkBrwub9xb' });
    for (const other of [`https://open.spotify.com/album/${ID}`, 'https://open.spotify.com/track/short', `https://open.spotify.com/track/${ID}x`, 'https://open.spotify.com/', 'https://spotify.link/a/../b']) {
      expect(parseSpotifyLink(other)).toEqual({ kind: 'other' });
    }
  });

  it('leaves out what is not of Spotify', () => {
    for (const text of [`https://open.spotify.com.evil.test/track/${ID}`, `https://evil.test/open.spotify.com/track/${ID}`, 'https://youtu.be/dQw4w9WgXcQ', 'spotify song', 'track', '', 'https://']) {
      expect(parseSpotifyLink(text)).toBeUndefined();
    }
  });
});

describe('readSpotifyTrack', () => {
  it('gives the title, the artists, and the length, without markup', async () => {
    const http = page(spotifyTrack('  Under\n Pressure ', ['Queen', 'David Bowie'], 248.4));
    await expect(readSpotifyTrack(http, ID)).resolves.toEqual({ title: 'Under Pressure', artists: ['Queen', 'David Bowie'], seconds: 248 });
    expect(http.request).toHaveBeenCalledWith(expect.objectContaining({ url: `https://open.spotify.com/embed/track/${ID}` }));
  });

  it('says that it does not exist, and never asks for an ID that is not one', async () => {
    await expect(readSpotifyTrack(page(), ID)).rejects.toThrow('That song is not on Spotify.');
    await expect(readSpotifyTrack(answering({ status: 404 }), ID)).rejects.toThrow('That song is not on Spotify.');
    const http = page();
    await expect(readSpotifyTrack(http, '../../x')).rejects.toThrow('That song is not on Spotify.');
    expect(http.request).not.toHaveBeenCalled();
  });

  it.each([
    ['no answer', undefined], ['too many requests', { status: 429 }], ['a failure', { status: 500 }], ['another page', { data: '<html></html>' }], ['broken data', { data: '<script id="__NEXT_DATA__">{</script>' }],
    ['no title', { data: spotifyPage({ ...spotifyTrack('x', ['y'], 200), name: 1, title: null }) }], ['no artists', { data: spotifyPage({ ...spotifyTrack('x', ['y'], 200), artists: [] }) }],
    ['another song', { data: spotifyPage(spotifyTrack('x', ['y'], 200, spotifyId(5))) }], ['no address of a song', { data: spotifyPage({ name: 'x', artists: ['y'], duration: 200_000 }) }],
  ])('says that Spotify is not answering with %s, as something that passes', async (_what, response) => {
    await expect(readSpotifyTrack(answering(response), ID)).rejects.toMatchObject({ temporary: true, message: expect.stringContaining(DOWN) as string });
  });
});

describe('readSpotifyPlaylist', () => {
  it('gives its songs in order, without podcasts nor songs without a name', async () => {
    await expect(readSpotifyPlaylist(page(spotifyPlaylist([
      { title: 'One', artists: 'U2,\u00a0Mary J. Blige' }, { title: 'A podcast', artists: 'Somebody', type: 'episode' }, { title: '', artists: 'Nobody' }, { title: 'Two', artists: 'Somebody' },
    ])), LIST)).resolves.toEqual([{ title: 'One', artists: ['U2', 'Mary J. Blige'], seconds: 200 }, { title: 'Two', artists: ['Somebody'], seconds: 200 }]);
  });

  it('reads 100 at most', async () => {
    const many = Array.from({ length: 130 }, (_, index) => ({ title: `Song ${index}`, artists: 'x' }));
    await expect(readSpotifyPlaylist(page(spotifyPlaylist(many)), LIST)).resolves.toHaveLength(100);
  });

  it('tells apart a private one, an empty one, and one that cannot be read', async () => {
    await expect(readSpotifyPlaylist(page(), LIST)).rejects.toThrow('That Spotify playlist is private or does not exist.');
    await expect(readSpotifyPlaylist(page(spotifyPlaylist([])), LIST)).rejects.toThrow('That Spotify playlist has no songs.');
    await expect(readSpotifyPlaylist(page({ type: 'playlist', uri: `spotify:playlist:${LIST}` }), LIST)).rejects.toThrow(DOWN);
    await expect(readSpotifyPlaylist(page(spotifyPlaylist([{ title: '', artists: '' }])), LIST)).rejects.toThrow(DOWN);
  });
});

describe('when Spotify arranges its pages in another way', () => {
  const script = (data: unknown) => answering({ data: `<html><script>var x = {a: 1};</script><script type="application/json" id="other">${JSON.stringify(data)}</script></html>` });
  const uri = `spotify:track:${ID}`;

  it.each([
    ['in another place', { a: [{ deep: { er: spotifyTrack('Creep', ['Radiohead'], 239) } }], b: spotifyTrack('No Surprises', ['Radiohead'], 229, spotifyId(4)) }],
    ['with other names', { x: { id: uri, trackName: 'Creep', artistNames: ['Radiohead'], duration_ms: 239_000 } }],
    ['with the artists in one text and the length in seconds', { x: { uri, title: 'Creep', artist: 'Radiohead', length: 239 } }],
    ['with everything one level deeper', { x: { uri, name: 'Creep', artists: { items: [{ uri: 'spotify:artist:1', profile: { name: 'Radiohead' } }] }, duration: { totalMilliseconds: 239_000 } } }],
  ])('finds the song %s', async (_how, data) => {
    await expect(readSpotifyTrack(script(data), ID)).resolves.toEqual({ title: 'Creep', artists: ['Radiohead'], seconds: 239 });
  });

  it('does without the length', async () => {
    await expect(readSpotifyTrack(script({ uri, name: 'Creep', artists: ['Radiohead'] }), ID)).resolves.toEqual({ title: 'Creep', artists: ['Radiohead'], seconds: undefined });
  });

  const song = (number: number) => spotifyTrack(`Song ${number}`, ['Artist'], 200, spotifyId(number));
  const titles = async (data: unknown) => (await readSpotifyPlaylist(script(data), LIST)).map(({ title }) => title);
  const playlist = { uri: `spotify:playlist:${LIST}`, name: 'Mine' };

  it('finds the songs of a playlist wherever they are, and not the ones it recommends', async () => {
    await expect(titles({ playlist, recommended: [song(8), song(9)], content: { items: [1, 2, 3].map((number) => ({ addedAt: 'x', item: { data: song(number) } })) } })).resolves.toEqual(['Song 1', 'Song 2', 'Song 3']);
  });

  it('adds nothing when most of what it finds are not songs, or it is another playlist', async () => {
    const nameless = { uri: `spotify:track:${ID}`, label: 'Creep' };
    await expect(titles({ playlist, items: [song(1), nameless, nameless] })).rejects.toThrow(DOWN);
    await expect(titles({ playlist, albums: [{ title: 'An album', subtitle: 'Artist', uri: 'spotify:album:1' }] })).rejects.toThrow(DOWN);
    await expect(titles({ playlist: { ...playlist, uri: `spotify:playlist:${ID}` }, items: [song(1), song(2)] })).rejects.toThrow(DOWN);
  });
});

describe('readSpotifyShortLink', () => {
  it('follows it, and says when nothing answers', async () => {
    await expect(readSpotifyShortLink(answering({ data: { iframe_url: `https://open.spotify.com/embed/track/${ID}?si=1` } }), 'hRkBrwub9xb')).resolves.toEqual({ kind: 'track', id: ID });
    await expect(readSpotifyShortLink(answering({ data: { iframe_url: 'https://evil.test/' } }), 'hRkBrwub9xb')).resolves.toEqual({ kind: 'other' });
    await expect(readSpotifyShortLink(answering({ status: 404 }), 'hRkBrwub9xb')).resolves.toEqual({ kind: 'other' });
    await expect(readSpotifyShortLink(answering({ status: 504 }), 'hRkBrwub9xb')).rejects.toThrow(DOWN);
    await expect(readSpotifyShortLink(answering(), 'hRkBrwub9xb')).rejects.toThrow(DOWN);
  });
});
