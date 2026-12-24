import type { HttpClient, HttpResponse } from '../../domain/http';
import { MusicError, type MusicSong } from '../../domain/music';
import { sanitizeChatMessageText } from '../../utils/chatMessage';
import type { MusicProvider, ParsedTrack } from './providers';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const VIDEO_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com']);
const SHORT_HOST = 'youtu.be';
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 256 * 1024;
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

const get = async (http: HttpClient, url: string, headers: Record<string, string> = {}): Promise<HttpResponse> => {
  try {
    return await http.request({
      method: 'GET', url, headers: { Accept: 'application/json', ...headers }, timeoutMs: REQUEST_TIMEOUT_MS, maxBytes: MAX_RESPONSE_BYTES,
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
  const { status, data } = await get(http, `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`);
  if (status === 401 || status === 403) throw new MusicError('That video cannot be played outside YouTube.');
  if (status === 400 || status === 404) throw new MusicError('That video does not exist.');
  const title = isRecord(data) ? cleanTitle(data.title) : '';
  if (status !== 200 || !title) throw new MusicError('YouTube is not answering. Try again in a moment.', true);
  return { provider: 'youtube', trackId: videoId, title, artist: cleanTitle((data as Record<string, unknown>).author_name) };
};

/** The first video YouTube finds for a name, with the channel's own API key (sent in a header, never in the URL). */
const search = async (http: HttpClient, apiKey: string, name: string): Promise<string> => {
  const query = new URLSearchParams({ part: 'id', type: 'video', videoEmbeddable: 'true', maxResults: '1', q: name });
  const { status, data } = await get(http, `https://www.googleapis.com/youtube/v3/search?${query.toString()}`, { 'X-Goog-Api-Key': apiKey });
  if (status === 403 || status === 429) throw new MusicError('The YouTube search limit of today was reached. Use a YouTube link.');
  if (status === 400 || status === 401) throw new MusicError('YouTube rejected the API key of this channel. Use a YouTube link.');
  if (status !== 200 || !isRecord(data)) throw new MusicError('YouTube is not answering. Try again in a moment.', true);
  const [first] = Array.isArray(data.items) ? data.items as unknown[] : [];
  const videoId = isRecord(first) && isRecord(first.id) ? first.id.videoId : undefined;
  if (typeof videoId !== 'string' || !VIDEO_ID.test(videoId)) throw new MusicError('No song was found with that name.');
  return videoId;
};

/** Songs of YouTube: a video by its link or ID, or by its name with the channel's key of the YouTube Data API. */
export const youtubeProvider: MusicProvider = {
  parse,
  isTrackId: (value) => VIDEO_ID.test(value),
  read,
  search,
  url: (videoId) => `https://youtu.be/${videoId}`,
};
