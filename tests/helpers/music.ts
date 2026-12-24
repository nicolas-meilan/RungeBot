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

/** The page of results of YouTube's own search, with these videos: `live` ones have no length. */
export const searchResults = (videos: { id: string; live?: boolean }[]) => ({
  contents: { twoColumnSearchResultsRenderer: { primaryContents: { sectionListRenderer: { contents: [{
    itemSectionRenderer: { contents: [
      { adSlotRenderer: {} },
      ...videos.map(({ id, live }) => ({ videoRenderer: { videoId: id, ...(live ? {} : { lengthText: { simpleText: '3:34' } }) } })),
    ] },
  }] } } } },
});
