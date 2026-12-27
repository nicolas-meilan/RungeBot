import type { HttpClient } from '../../domain/http';
import { MUSIC_PROVIDER_IDS, type MusicProviderId, type MusicSong } from '../../domain/music';
import { sanitizeChatMessageText } from '../../utils/chatMessage';
import type { WantedSong } from './songMatch';
import { parseSpotifyLink, type SpotifyLink } from './spotify';
import { youtubeProvider } from './youtube';

/** What a provider sees in what someone wrote after !songs request; undefined: nothing of it, so it may be a name. */
export type ParsedTrack =
  /** `bare`: it was only the ID, so it could still be the name of a song ("rock-n-roll"). */
  | { kind: 'track'; trackId: string; bare?: true }
  /** A link of the provider that is not a song. */
  | { kind: 'unsupported-link' };

/**
 * Everything the requests need from where the songs come from. What plays them is apart: the queue only says which
 * song goes, with its provider, and the YouTube ones are played by the overlay page (apps/overlay/src/music.ts).
 */
export interface MusicProvider {
  parse: (text: string) => ParsedTrack | undefined;
  /** Whether that is an ID of the provider: an import checks it. */
  isTrackId: (value: string) => boolean;
  /** The title and artist of a song. Throws the MusicError the chat reads when it cannot be played. */
  read: (http: HttpClient, trackId: string) => Promise<MusicSong>;
  /** The songs it finds for a name, best first; none when there is not one. With the channel's own key, or without it as its page does. */
  search: (http: HttpClient, name: string, apiKey?: string) => Promise<string[]>;
  /** The songs that are the one asked for, the best first (songMatch.ts); without a key, whose search does not say their length. */
  match: (http: HttpClient, song: WantedSong) => Promise<string[]>;
  /** The songs of a playlist, in its order. Throws the MusicError the panel shows when there is none to read. */
  readPlaylist: (http: HttpClient, playlistId: string) => Promise<string[]>;
  /** The address of the song, for the chat. */
  url: (trackId: string) => string;
}

export const MUSIC_PROVIDERS: Readonly<Record<MusicProviderId, MusicProvider>> = { youtube: youtubeProvider };

/** What someone wrote after !songs request: a song of a provider, a link that is not one, or the name of a song. */
export type SongQuery =
  | { kind: 'track'; provider: MusicProviderId; trackId: string; bare?: true }
  /** The link of a song of Spotify, to be found in a provider. */
  | { kind: 'spotify'; link: Extract<SpotifyLink, { kind: 'track' | 'short' }> }
  | { kind: 'unsupported-link' }
  | { kind: 'name'; name: string };

export const songUrl = ({ provider, trackId }: Pick<MusicSong, 'provider' | 'trackId'>): string => MUSIC_PROVIDERS[provider].url(trackId);

/** The first provider that knows it wins. */
export const parseSongQuery = (input: string): SongQuery => {
  const text = sanitizeChatMessageText(input).trim().replace(/^<(.*)>$/, '$1');
  const spotify = parseSpotifyLink(text);
  if (spotify) {
    return spotify.kind === 'track' || spotify.kind === 'short' ? { kind: 'spotify', link: spotify } : { kind: 'unsupported-link' };
  }
  let isLink = /^https?:\/\//i.test(text);
  for (const provider of MUSIC_PROVIDER_IDS) {
    const parsed = MUSIC_PROVIDERS[provider].parse(text);
    if (parsed?.kind === 'track') return { ...parsed, provider };
    if (parsed) isLink = true;
  }
  return isLink ? { kind: 'unsupported-link' } : { kind: 'name', name: text.slice(0, 200) };
};
