import type { HttpClient } from '../../domain/http';
import { MusicError } from '../../domain/music';
import { sanitizeChatMessageText } from '../../utils/chatMessage';
import type { WantedSong } from './songMatch';

/*
 * Spotify is only where links come from: every song that is stored and played is of a provider (providers.ts). Its links are
 * read as its embedded player reads them, without an account or a key. It is not an official API and can change: this file is all that
 * depends on it, and when it fails the rest of the music goes on.
 */

/** What a link of Spotify leads to. `short`: one the phone shares, which does not say it; `other`: an album, an artist, or a podcast. */
export type SpotifyLink = { kind: 'track'; id: string } | { kind: 'playlist'; id: string } | { kind: 'short'; code: string } | { kind: 'other' };

const HOSTS = new Set(['open.spotify.com', 'play.spotify.com', 'www.spotify.com', 'spotify.com']);
const SHORT_HOSTS = new Set(['spotify.link', 'spotify.app.link']);
const ID = /^[A-Za-z0-9]{22}$/;
const SHORT_CODE = /^[A-Za-z0-9]{5,30}$/;
const REQUEST_TIMEOUT_MS = 8_000;
/** The page of a playlist with 100 songs takes about 160 KB. */
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_TEXT_LENGTH = 200;
/** All its page gives of a playlist, without saying how many songs there are. */
export const SPOTIFY_PLAYLIST_LIMIT = 100;

const linkOf = (parts: string[]): SpotifyLink => {
  const index = parts.findIndex((part) => part === 'track' || part === 'playlist');
  const id = parts[index + 1];
  return index >= 0 && id && ID.test(id) ? { kind: parts[index] === 'track' ? 'track' : 'playlist', id } : { kind: 'other' };
};

/** Undefined when it is not a link of Spotify. */
export const parseSpotifyLink = (text: string): SpotifyLink | undefined => {
  if (/^spotify:[a-z]/i.test(text)) return linkOf(text.split(':'));
  const isLink = /^https?:\/\//i.test(text);
  if (!isLink && !/^(?:[a-z]+\.)?spotify\.(?:com|link)\//i.test(text)) return undefined;
  try {
    const { hostname, pathname } = new URL(isLink ? text : `https://${text}`);
    if (SHORT_HOSTS.has(hostname)) {
      const code = pathname.slice(1);
      return SHORT_CODE.test(code) ? { kind: 'short', code } : { kind: 'other' };
    }
    return HOSTS.has(hostname) ? linkOf(pathname.split('/').filter(Boolean)) : undefined;
  } catch {
    return undefined;
  }
};

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const cleanText = (value: unknown): string => (
  typeof value === 'string' ? sanitizeChatMessageText(value).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LENGTH) : ''
);

const unavailable = () => new MusicError('Spotify is not answering. Use the name of the song or a YouTube link.', true);

/** A GET to Spotify, whatever its status is; without an answer, it is not answering. */
const get = async (http: HttpClient, url: string, accept: string) => {
  try {
    return await http.request({ method: 'GET', url, headers: { Accept: accept }, timeoutMs: REQUEST_TIMEOUT_MS, maxBytes: MAX_PAGE_BYTES });
  } catch {
    throw unavailable();
  }
};

/** Where a short link leads: Spotify's oEmbed follows it. */
export const readSpotifyShortLink = async (http: HttpClient, code: string): Promise<SpotifyLink> => {
  if (!SHORT_CODE.test(code)) return { kind: 'other' };
  const { status, data } = await get(http, `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://spotify.link/${code}`)}`, 'application/json');
  if (status === 400 || status === 404) return { kind: 'other' };
  if (status !== 200 || !isRecord(data)) throw unavailable();
  const [link] = /https:\/\/open\.spotify\.com\/embed\/[\w/]+/.exec(JSON.stringify(data)) ?? [];
  return (link && parseSpotifyLink(link)) || { kind: 'other' };
};

/*
 * What a page has is found by its shape, not by its place, so it is still found when the page is arranged in another way: a song
 * is what has the address of one ("spotify:track:<id>") with a title and artists beside it. Without all three it is not taken:
 * saying that Spotify does not answer is better than adding something else.
 */

/** Everything inside, itself first. */
const inside = function* (node: unknown): Generator<Json | unknown[]> {
  if (Array.isArray(node)) yield node;
  else if (isRecord(node)) yield node;
  else return;
  for (const child of Object.values(node)) yield* inside(child);
};

const TITLE = /^(?:track|song)?_?(?:title|name)$/i;
const ARTISTS = /artist|subtitle|performer|byline/i;
const DURATION = /duration|length/i;

const valuesOf = (record: Json, key: RegExp): unknown[] => Object.keys(record).filter((name) => key.test(name)).map((name) => record[name]);
const titleOf = (record: Json): string => valuesOf(record, TITLE).map(cleanText).find(Boolean) ?? '';

/** The ID of the song this is, or undefined. */
const trackIdOf = (record: Json): string | undefined => {
  for (const value of Object.values(record)) {
    const id = typeof value === 'string' && /^(?:spotify:track:|https:\/\/open\.spotify\.com\/track\/)([A-Za-z0-9]{22})(?![A-Za-z0-9])/.exec(value)?.[1];
    if (id) return id;
  }
  return undefined;
};

/** The names of a list, or of one text separated by commas, as the songs of a playlist have them. */
const artistsOf = (record: Json): string[] => {
  for (const value of valuesOf(record, ARTISTS)) {
    const names = typeof value === 'string' ? cleanText(value).split(/,\s*/)
      : [...inside(value)].flatMap((node) => (Array.isArray(node) ? node.map(cleanText) : [titleOf(node)]));
    if (names.some(Boolean)) return names.filter(Boolean);
  }
  return [];
};

/** In milliseconds, as it comes; a small number is already in seconds. */
const secondsOf = (record: Json): number | undefined => {
  const duration = valuesOf(record, DURATION).flatMap((value) => (isRecord(value) ? Object.values(value) : [value]))
    .find((value): value is number => typeof value === 'number' && value > 0);
  return duration && Math.round(duration >= 10_000 ? duration / 1000 : duration);
};

const toSong = (record: Json): WantedSong | undefined => {
  const song = { title: titleOf(record), artists: artistsOf(record), seconds: secondsOf(record) };
  return song.title && song.artists.length ? song : undefined;
};

/** What the page of a song or a playlist has inside. It also has a token of its visitor, which never goes in an error nor in the log. */
const readPage = async (http: HttpClient, kind: 'track' | 'playlist', id: string): Promise<(Json | unknown[])[]> => {
  const missing = () => (kind === 'track' ? new MusicError('That song is not on Spotify.') : new MusicError('That Spotify playlist is private or does not exist.'));
  if (!ID.test(id)) throw missing();
  const { status, data } = await get(http, `https://open.spotify.com/embed/${kind}/${id}`, 'text/html');
  if (status === 404) throw missing();
  if (status !== 200 || typeof data !== 'string') throw unavailable();
  const nodes = [...data.matchAll(/<script[^>]*>\s*([[{].*?)<\/script>/gs)].flatMap(([, json]) => {
    try {
      return [...inside(JSON.parse(json!))];
    } catch {
      return [];
    }
  });
  // Whatever its arrangement is, the page has to be of what was asked for.
  if (!nodes.some((node) => Object.values(node).some((value) => value === `spotify:${kind}:${id}`))) {
    // What does not exist answers 200, with the 404 inside.
    throw nodes.some((node) => isRecord(node) && (node.status === 404 || node.statusCode === 404)) ? missing() : unavailable();
  }
  return nodes;
};

/** The title, the artists, and the length of a song. */
export const readSpotifyTrack = async (http: HttpClient, id: string): Promise<WantedSong> => {
  for (const node of await readPage(http, 'track', id)) {
    const song = isRecord(node) && trackIdOf(node) === id ? toSong(node) : undefined;
    if (song) return song;
  }
  throw unavailable();
};

/** The songs of a public playlist, in its order: the first 100. Podcasts are left out. */
export const readSpotifyPlaylist = async (http: HttpClient, id: string): Promise<WantedSong[]> => {
  const nodes = await readPage(http, 'playlist', id);
  // Its list is the one with the most songs.
  const [tracks = []] = nodes.filter(Array.isArray).map((list) => list.flatMap((item) => {
    const track = [...inside(item)].find((node) => isRecord(node) && trackIdOf(node));
    return isRecord(track) ? [track] : [];
  })).sort((a, b) => b.length - a.length);
  const songs = tracks.slice(0, SPOTIFY_PLAYLIST_LIMIT).map(toSong).filter((song) => song !== undefined);
  if (songs.length * 2 > tracks.slice(0, SPOTIFY_PLAYLIST_LIMIT).length) return songs;
  // Without songs, an empty list or one of podcasts says so; anything else is a page that changed.
  const isEmpty = !tracks.length && nodes.some((node) => isRecord(node) && (
    valuesOf(node, /track|song|item/i).some((value) => Array.isArray(value) && !value.length) || Object.values(node).some((value) => typeof value === 'string' && value.startsWith('spotify:episode:'))
  ));
  throw isEmpty ? new MusicError('That Spotify playlist has no songs.') : unavailable();
};
