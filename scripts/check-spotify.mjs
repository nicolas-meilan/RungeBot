/*
 * Checks against the real Spotify and YouTube, outside CI: yarn check:spotify <Spotify link>...
 * Reads each song or playlist as the bot does, looks for every song, and prints the video the bot would add, for a person to
 * compare. Needs `yarn build`.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createAxiosHttpClient } = require('../apps/server/dist/services/httpClient.js');
const { MUSIC_PROVIDERS } = require('../libs/core/dist/services/music/providers.js');
const { parseSpotifyLink, readSpotifyPlaylist, readSpotifyShortLink, readSpotifyTrack } = require('../libs/core/dist/services/music/spotify.js');

const http = createAxiosHttpClient();
const links = process.argv.slice(2);
if (!links.length) throw new Error('Usage: yarn check:spotify <Spotify link>...');

const songs = (await Promise.all(links.map(async (text) => {
  let link = parseSpotifyLink(text);
  if (link?.kind === 'short') link = await readSpotifyShortLink(http, link.code);
  if (link?.kind === 'track') return [await readSpotifyTrack(http, link.id)];
  if (link?.kind === 'playlist') return readSpotifyPlaylist(http, link.id);
  throw new Error(`Not a song or a playlist of Spotify: ${text}`);
}))).flat();

const results = [];
const check = async (song) => {
  try {
    for (const id of await MUSIC_PROVIDERS.youtube.match(http, song)) {
      const video = await MUSIC_PROVIDERS.youtube.read(http, id).catch(() => undefined);
      if (video) return `https://youtu.be/${id}  ${video.title} · ${video.artist}`;
    }
    return undefined;
  } catch (error) {
    return `FAILED ${error.message}`;
  }
};
for (let index = 0; index < songs.length; index += 4) results.push(...await Promise.all(songs.slice(index, index + 4).map(check)));
songs.forEach((song, index) => console.log(`${song.title} · ${song.artists.join(', ')} (${song.seconds ?? '?'} s)\n  ${results[index] ?? 'NOT FOUND'}`));
console.log(`\n${results.filter((result) => result && !result.startsWith('FAILED')).length} of ${songs.length} found.`);
