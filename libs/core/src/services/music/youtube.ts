import type { HttpClient, HttpRequest, HttpResponse } from '../../domain/http';
import { MusicError, type MusicSong } from '../../domain/music';
import { sanitizeChatMessageText } from '../../utils/chatMessage';
import type { MusicProvider, ParsedTrack } from './providers';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const VIDEO_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com']);
const SHORT_HOST = 'youtu.be';
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 256 * 1024;
/** The page of results comes whole: usually about 300 KB, 500 KB the largest seen. */
const MAX_RESULTS_BYTES = 4 * 1024 * 1024;
const MAX_RESULTS = 3;
const MAX_TITLE_LENGTH = 200;

const parseUrl = (text: string): URL | undefined => {
  const isLink = /^https?:\/\//i.test(text);
  if (!isLink && !/^(?:[a-z-]+\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\//i.test(text)) return undefined;
  try {
    return new URL(isLink ? text : `https://${text}`);
  } catch {
    return undefined;
  }
};

const videoIdOfUrl = (url: URL): string | undefined => {
  const host = url.hostname.toLowerCase();
  const [first, second] = url.pathname.split('/').filter(Boolean);
  let id: string | null | undefined;
  if (host === SHORT_HOST) id = first;
  else if (VIDEO_HOSTS.has(host)) {
    if (first === 'watch') id = url.searchParams.get('v');
    else if (first && ['shorts', 'embed', 'live', 'v'].includes(first)) id = second;
  }
  return id && VIDEO_ID.test(id) ? id : undefined;
};

/**
 * Eleven letters can be a video ID or a word ("californias"): it is an ID only with a digit, a capital after the
 * first letter, or a symbol, which nearly every ID has.
 */
const looksLikeVideoId = (text: string): boolean => VIDEO_ID.test(text) && /[0-9_-]|.[A-Z]/.test(text) && text !== text.toUpperCase();

const parse = (text: string): ParsedTrack | undefined => {
  const url = parseUrl(text);
  if (url) {
    const trackId = videoIdOfUrl(url);
    return trackId ? { kind: 'track', trackId } : { kind: 'unsupported-link' };
  }
  return looksLikeVideoId(text) ? { kind: 'track', trackId: text, bare: true } : undefined;
};

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const request = async (http: HttpClient, options: Pick<HttpRequest, 'url'> & Partial<HttpRequest>): Promise<HttpResponse> => {
  try {
    return await http.request({
      method: 'GET', timeoutMs: REQUEST_TIMEOUT_MS, maxBytes: MAX_RESPONSE_BYTES, ...options, headers: { Accept: 'application/json', ...options.headers },
    });
  } catch {
    throw new MusicError('YouTube is not answering. Try again in a moment.', true);
  }
};

const cleanTitle = (value: unknown): string => (
  typeof value === 'string' ? sanitizeChatMessageText(value).replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH) : ''
);

/** The title and channel of a video, without any key (oEmbed). Fails when it does not exist or cannot play outside YouTube. */
const read = async (http: HttpClient, videoId: string): Promise<MusicSong> => {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const { status, data } = await request(http, { url: `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}` });
  if (status === 401 || status === 403) throw new MusicError('That video cannot be played outside YouTube.');
  if (status === 400 || status === 404) throw new MusicError('That video does not exist.');
  const title = isRecord(data) ? cleanTitle(data.title) : '';
  if (status !== 200 || !title) throw new MusicError('YouTube is not answering. Try again in a moment.', true);
  return { provider: 'youtube', trackId: videoId, title, artist: cleanTitle((data as Record<string, unknown>).author_name) };
};

const isVideoId = (value: unknown): value is string => typeof value === 'string' && VIDEO_ID.test(value);

/** With the channel's own API key (sent in a header, never in the URL). */
const searchWithKey = async (http: HttpClient, name: string, apiKey: string): Promise<string[]> => {
  const query = new URLSearchParams({ part: 'id', type: 'video', videoEmbeddable: 'true', maxResults: String(MAX_RESULTS), q: name });
  const { status, data } = await request(http, { url: `https://www.googleapis.com/youtube/v3/search?${query.toString()}`, headers: { 'X-Goog-Api-Key': apiKey } });
  if (status === 403 || status === 429) throw new MusicError('The YouTube search limit of today was reached.');
  if (status === 400 || status === 401) throw new MusicError('YouTube rejected the API key of this channel.');
  if (status !== 200 || !isRecord(data)) throw new MusicError('YouTube is not answering. Try again in a moment.', true);
  const items = Array.isArray(data.items) ? data.items as unknown[] : [];
  return items.map((item) => (isRecord(item) && isRecord(item.id) ? item.id.videoId : undefined)).filter(isVideoId);
};

/** The videos of a page of results, in its order, wherever it puts them. */
const findVideos = (node: unknown): Record<string, unknown>[] => {
  if (Array.isArray(node)) return node.flatMap(findVideos);
  if (!isRecord(node)) return [];
  return isRecord(node.videoRenderer) ? [node.videoRenderer] : Object.values(node).flatMap(findVideos);
};

/**
 * As YouTube's own page searches, without any key. It is not an official API: it can change or stop answering, and then the
 * chat is asked for a link. Live streams, the videos without a length, are left out: the player skips them.
 */
const searchWithoutKey = async (http: HttpClient, name: string): Promise<string[]> => {
  const { status, data } = await request(http, {
    method: 'POST',
    url: 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
    // The filter is "only videos".
    body: { context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00' } }, query: name, params: 'EgIQAQ%3D%3D' },
    maxBytes: MAX_RESULTS_BYTES,
  });
  if (status !== 200 || !isRecord(data) || !isRecord(data.contents)) throw new MusicError('The search is not working now. Use a YouTube link.', true);
  return findVideos(data.contents).filter(({ lengthText }) => lengthText !== undefined).map(({ videoId }) => videoId).filter(isVideoId).slice(0, MAX_RESULTS);
};

const search: MusicProvider['search'] = (http, name, apiKey) => (apiKey ? searchWithKey(http, name, apiKey) : searchWithoutKey(http, name));

/** Songs of YouTube: a video by its link or ID, or by its name. */
export const youtubeProvider: MusicProvider = {
  parse,
  isTrackId: (value) => VIDEO_ID.test(value),
  read,
  search,
  url: (videoId) => `https://youtu.be/${videoId}`,
};
