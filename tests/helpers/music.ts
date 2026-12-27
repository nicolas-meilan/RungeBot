import { http, HttpResponse } from 'msw';
import type { SetupServer } from 'msw/node';

/** Eleven characters that YouTube would take as the ID of a video, one per number. */
export const videoId = (number: number): string => `Song-${String(number).padStart(6, '0')}`;
export const videoLink = (number: number): string => `https://youtu.be/${videoId(number)}`;

/** YouTube's oEmbed: every video exists, called "Song <number>", but the ones in `missing`. */
export const mockYouTube = (network: SetupServer, { missing = [] }: { missing?: number[] } = {}) => network.use(
  http.get('https://www.youtube.com/oembed', ({ request }) => {
    const id = new URL(new URL(request.url).searchParams.get('url')!).searchParams.get('v')!;
    const number = Number(id.replace('Song-', ''));
    if (missing.includes(number)) return new HttpResponse('Not Found', { status: 404 });
    return HttpResponse.json({ title: `Song ${number}`, author_name: 'Artist' });
  }),
);

/** A page of a playlist as YouTube's own page gets it, with these videos; `next` asks for the following ones. */
export const playlistPage = (ids: string[], next?: string) => ({
  contents: { sectionListRenderer: { contents: [
    { itemSectionRenderer: { contents: [
      ...ids.map((contentId) => ({ lockupViewModel: { contentId, metadata: { lockupMetadataViewModel: { title: { content: `Video ${contentId}` } } } } })),
      ...(next ? [{ continuationItemViewModel: { continuationCommand: { innertubeCommand: { continuationCommand: { token: next } } } } }] : []),
    ] } },
    // What asks for the suggestions, never for more songs.
    { continuationItemViewModel: { continuationCommand: { innertubeCommand: { continuationCommand: { token: 'suggestions' } } } } },
  ] } },
});

/** The page of results of YouTube's own search, with these videos: `live` ones have no length. */
export const searchResults = (videos: { id: string; live?: boolean; title?: string; channel?: string; length?: string }[]) => ({
  contents: { twoColumnSearchResultsRenderer: { primaryContents: { sectionListRenderer: { contents: [{
    itemSectionRenderer: { contents: [
      { adSlotRenderer: {} },
      ...videos.map(({ id, live, title = 'A video', channel = 'Somebody', length = '3:34' }) => ({
        videoRenderer: { videoId: id, title: { runs: [{ text: title }] }, ownerText: { runs: [{ text: channel }] }, ...(live ? {} : { lengthText: { simpleText: length } }) },
      })),
    ] },
  }] } } } },
});

export const SPOTIFY_ID = '4cOdK2wGLETKBW3PvgPWqT';
export const spotifyId = (number: number): string => String(number).padStart(22, 'S');

/** The page of Spotify's embedded player with this inside, or with its 404, which also comes in a page that answers 200. */
export const spotifyPage = (entity?: object): string => {
  const pageProps = entity ? { state: { data: { entity } } } : { status: 404, title: 'Page not found' };
  return `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps } })}</script></body></html>`;
};
export const spotifyTrack = (name: string, artists: string[], seconds: number, id = SPOTIFY_ID) => ({
  type: 'track', name, uri: `spotify:track:${id}`, title: name, duration: seconds * 1000, relatedEntityUri: `spotify:artist:${spotifyId(0)}`,
  artists: artists.map((artist, index) => ({ name: artist, uri: `spotify:artist:${spotifyId(index)}` })),
});
export const spotifyPlaylist = (songs: { title: string; artists: string; seconds?: number; type?: string }[], id = spotifyId(1)) => ({
  type: 'playlist', name: 'Mine', uri: `spotify:playlist:${id}`, title: 'Mine', subtitle: 'Somebody', duration: 0,
  trackList: songs.map(({ title, artists, seconds = 200, type = 'track' }, index) => (
    { uri: `spotify:${type}:${spotifyId(index)}`, title, subtitle: artists, duration: seconds * 1000, audioPreview: { url: 'https://p.scdn.co/x' }, entityType: type }
  )),
});

/** Spotify's embedded player, with these songs and playlists by their ID; the rest does not exist. */
export const mockSpotify = (network: SetupServer, pages: Record<string, object>) => network.use(
  http.get('https://open.spotify.com/embed/:kind/:id', ({ params }) => HttpResponse.html(spotifyPage(pages[String(params.id)]))),
);
