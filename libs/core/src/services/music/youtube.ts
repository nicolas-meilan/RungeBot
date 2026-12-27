import type { HttpClient, HttpRequest, HttpResponse } from '../../domain/http';
import { MusicError, type MusicSong } from '../../domain/music';
import { cleanText, inside, isRecord, valuesOf, type Json } from './pageData';
import type { MusicProvider, ParsedTrack } from './providers';
import { rankMatches, searchTextOf, type SongCandidate } from './songMatch';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const VIDEO_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com']);
const SHORT_HOST = 'youtu.be';
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 256 * 1024;
/** The page of results comes whole: usually about 300 KB, 500 KB the largest seen. */
const MAX_RESULTS_BYTES = 4 * 1024 * 1024;
const MAX_RESULTS = 3;
/** The ones compared with a song of Spotify. */
const MAX_CANDIDATES = 10;
const PLAYLIST_ID = /^[\w-]{2,100}$/;
/** The same the panel gets of the others, with YouTube's player. Its page gives 100 at a time. */
const MAX_PLAYLIST_VIDEOS = 200;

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

const request = async (http: HttpClient, options: Pick<HttpRequest, 'url'> & Partial<HttpRequest>): Promise<HttpResponse> => {
  try {
    return await http.request({
      method: 'GET', timeoutMs: REQUEST_TIMEOUT_MS, maxBytes: MAX_RESPONSE_BYTES, ...options, headers: { Accept: 'application/json', ...options.headers },
    });
  } catch {
    throw new MusicError('YouTube is not answering. Try again in a moment.', true, 'youtube_unanswered');
  }
};

/** The title and channel of a video, without any key (oEmbed). Fails when it does not exist or cannot play outside YouTube. */
const read = async (http: HttpClient, videoId: string): Promise<MusicSong> => {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const { status, data } = await request(http, { url: `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}` });
  if (status === 401 || status === 403) throw new MusicError('That video cannot be played outside YouTube.');
  if (status === 400 || status === 404) throw new MusicError('That video does not exist.');
  const title = isRecord(data) ? cleanText(data.title) : '';
  if (status !== 200 || !title) throw new MusicError('YouTube is not answering. Try again in a moment.', true, 'youtube_unanswered');
  return { provider: 'youtube', trackId: videoId, title, artist: cleanText((data as Json).author_name) };
};

const isVideoId = (value: unknown): value is string => typeof value === 'string' && VIDEO_ID.test(value);

/** With the channel's own API key (sent in a header, never in the URL). */
const searchWithKey = async (http: HttpClient, name: string, apiKey: string): Promise<string[]> => {
  const query = new URLSearchParams({ part: 'id', type: 'video', videoEmbeddable: 'true', maxResults: String(MAX_RESULTS), q: name });
  const { status, data } = await request(http, { url: `https://www.googleapis.com/youtube/v3/search?${query.toString()}`, headers: { 'X-Goog-Api-Key': apiKey } });
  if (status === 403 || status === 429) throw new MusicError('The YouTube search limit of today was reached.');
  if (status === 400 || status === 401) throw new MusicError('YouTube rejected the API key of this channel.');
  if (status !== 200 || !isRecord(data)) throw new MusicError('YouTube is not answering. Try again in a moment.', true, 'youtube_unanswered');
  const items = Array.isArray(data.items) ? data.items as unknown[] : [];
  return items.map((item) => (isRecord(item) && isRecord(item.id) ? item.id.videoId : undefined)).filter(isVideoId);
};

/** "1:02:03" in seconds. */
const secondsOf = (length: unknown): number | undefined => (
  typeof length === 'string' && /^\d+(?::\d{2}){1,2}$/.test(length) ? length.split(':').reduce((total, part) => total * 60 + Number(part), 0) : undefined
);

/** Who YouTube's own page says it is. */
const WEB_CONTEXT = { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00' } };

/*
 * What those pages have is found by its shape: a video is what has the ID of one with a title inside. The names of the keys are
 * only hints of which text is which, and what is not recognized is not taken: saying that the search does not work is better
 * than adding something else.
 */

const TITLE = /title|headline/i;
const CHANNEL = /owner|byline|channel|author/i;
const LENGTH = /length|duration/i;
/** What is an ad, or a video shown inside another result. */
const NOT_A_RESULT = /^(?:ads?[A-Z]|inFeedAd|promoted|child)/;

/** A text of the page: whole, or in pieces. */
const textOf = (node: unknown): string => {
  if (typeof node === 'string') return cleanText(node);
  if (Array.isArray(node)) return cleanText(node.map((piece) => (isRecord(piece) && typeof piece.text === 'string' ? piece.text : '')).join(''));
  if (!isRecord(node)) return '';
  return Object.entries(node).filter(([key]) => /^(?:runs|simpleText|content|text)$/.test(key)).map(([, value]) => textOf(value)).find(Boolean) ?? '';
};

const firstText = (record: Json, key: RegExp): string => valuesOf(record, key).map(textOf).find(Boolean) ?? '';

/** The same inside of it, for a page that does not have it at first hand. */
const textInside = (record: Json, key: RegExp): string => {
  for (const node of inside(record)) {
    const text = isRecord(node) && firstText(node, key);
    if (text) return text;
  }
  return '';
};

const videoIdOf = (record: Json): string | undefined => valuesOf(record, /(?:video|content|item|entity)_?Id$/i).find(isVideoId) ?? valuesOf(record, /^id$/i).find(isVideoId);
const isVideo = (node: unknown): node is Json => isRecord(node) && !!videoIdOf(node) && !!textInside(node, TITLE);

/** The videos inside, in their order, wherever they are. What a video has inside (its menu, its links) is not another one. */
const findVideos = (node: unknown): Json[] => {
  if (Array.isArray(node)) return node.flatMap(findVideos);
  if (!isRecord(node)) return [];
  if (isVideo(node)) return [node];
  return Object.entries(node).flatMap(([key, value]) => (NOT_A_RESULT.test(key) ? [] : findVideos(value)));
};

/** Whether a page where no video was recognized has some: then it is the page that changed. */
const hasUnknownVideos = (data: unknown): boolean => /\/vi\/[\w-]{11}\/|\/watch\?v=/.test(JSON.stringify(data) ?? '');

/** The length of a video, from any text inside that is only a length ("3:34"). */
const lengthInside = (video: Json): string | undefined => {
  for (const node of inside(video)) {
    const length = Object.values(node).find((value) => secondsOf(value) !== undefined);
    if (length) return length as string;
  }
  return undefined;
};

/** Who the channel is: the text that leads to one. */
const channelInside = (video: Json): string => {
  for (const node of [...inside(video)].reverse()) {
    const text = isRecord(node) && textOf(node);
    if (text && [...inside(node)].some((link) => Object.values(link).some((value) => typeof value === 'string' && /^UC[\w-]{22}$/.test(value)))) return text;
  }
  return '';
};

/**
 * The videos of a search by name, without any key. When it does not answer, the chat is asked for a link. Live streams, the
 * videos without a length, are left out: the player skips them.
 */
const searchVideos = async (http: HttpClient, name: string): Promise<SongCandidate[]> => {
  const { status, data } = await request(http, {
    method: 'POST',
    url: 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
    // The filter is "only videos".
    body: { context: WEB_CONTEXT, query: name, params: 'EgIQAQ%3D%3D' },
    maxBytes: MAX_RESULTS_BYTES,
  });
  const videos = status === 200 ? findVideos(data) : [];
  if (!videos.length && (status !== 200 || !isRecord(data) || !isRecord(data.contents) || hasUnknownVideos(data))) {
    throw new MusicError('The search is not working now. Use a YouTube link.', true, status === 200 ? 'youtube_unreadable' : 'youtube_unanswered');
  }
  // Other lengths inside a video (of its chapters) are looked at only when no video says its own at first hand.
  const saysLength = videos.some((video) => valuesOf(video, LENGTH).length);
  return videos.flatMap((video) => {
    const length = saysLength ? firstText(video, LENGTH) : lengthInside(video);
    return length ? [{
      trackId: videoIdOf(video)!, title: textInside(video, TITLE), artist: firstText(video, CHANNEL) || channelInside(video), seconds: secondsOf(length),
    }] : [];
  });
};

const searchWithoutKey = async (http: HttpClient, name: string): Promise<string[]> => (
  (await searchVideos(http, name)).slice(0, MAX_RESULTS).map(({ trackId }) => trackId)
);

const match: MusicProvider['match'] = async (http, song) => (
  rankMatches(song, (await searchVideos(http, searchTextOf(song))).slice(0, MAX_CANDIDATES)).slice(0, MAX_RESULTS).map(({ trackId }) => trackId)
);

const search: MusicProvider['search'] = (http, name, apiKey) => (apiKey ? searchWithKey(http, name, apiKey) : searchWithoutKey(http, name));

/** The video of a row of a playlist, which may come inside something else. */
const videoOfRow = (row: unknown): Json | undefined => (isVideo(row) ? row : isRecord(row) ? Object.values(row).find(isVideo) : undefined);

/** The rows of a page of a playlist, wherever it puts them: its videos and, when there are more, what asks for the next ones. */
const findPlaylistRows = (node: unknown): unknown[] => {
  if (Array.isArray(node)) return node.some(videoOfRow) ? node : node.flatMap(findPlaylistRows);
  return isRecord(node) ? Object.values(node).flatMap(findPlaylistRows) : [];
};

const nextPageOf = (row: unknown): string | undefined => [...inside(row)].flatMap((node) => (isRecord(node) ? valuesOf(node, /^(?:continuation|token)$/i) : []))
  .find((token): token is string => typeof token === 'string' && !!token);

/** Why a playlist gave no video, by what oEmbed says of it: 401 when it cannot be embedded. */
const explainNoVideos = async (http: HttpClient, playlistId: string): Promise<MusicError> => {
  const url = `https://www.youtube.com/playlist?list=${playlistId}`;
  const { status } = await request(http, { url: `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}` });
  if (status === 401 || status === 403) return new MusicError('YouTube does not let that playlist be read outside its site.');
  if (status === 200 || status === 400 || status === 404) return new MusicError('That playlist is private, empty, or does not exist.');
  return new MusicError('YouTube is not answering. Try again in a moment.', true, 'youtube_unanswered');
};

/** The videos of a playlist, without any key: for the ones that YouTube's player refuses because they cannot be embedded, though their videos can. */
const readPlaylist = async (http: HttpClient, playlistId: string): Promise<string[]> => {
  if (!PLAYLIST_ID.test(playlistId)) throw new MusicError('That is not a playlist.');
  const videos: string[] = [];
  let page: Json | undefined = { browseId: `VL${playlistId}` };
  while (page && videos.length < MAX_PLAYLIST_VIDEOS) {
    const { status, data } = await request(http, {
      method: 'POST', url: 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', body: { context: WEB_CONTEXT, ...page }, maxBytes: MAX_RESULTS_BYTES,
    });
    if (status !== 200 && videos.length) throw new MusicError('YouTube is not answering. Try again in a moment.', true, 'youtube_unanswered');
    const rows = status === 200 ? findPlaylistRows(data) : [];
    if (status === 200 && !rows.length && hasUnknownVideos(data)) throw new MusicError('YouTube is not answering. Try again in a moment.', true, 'youtube_unreadable');
    const found = rows.map(videoOfRow).filter((video) => video !== undefined).map((video) => videoIdOf(video)!);
    videos.push(...found);
    const next = rows.filter((row) => !videoOfRow(row)).map(nextPageOf).find(Boolean);
    page = found.length && next ? { continuation: next } : undefined;
  }
  if (!videos.length) throw await explainNoVideos(http, playlistId);
  return videos.slice(0, MAX_PLAYLIST_VIDEOS);
};

/** Songs of YouTube: a video by its link or ID, or by its name. */
export const youtubeProvider: MusicProvider = {
  parse,
  isTrackId: (value) => VIDEO_ID.test(value),
  read,
  search,
  match,
  readPlaylist,
  url: (videoId) => `https://youtu.be/${videoId}`,
};
