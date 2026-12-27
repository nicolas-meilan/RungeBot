/*
 * Checks once a day (music-links.yml) that the links and names of songs still work: yarn check:music-links. Reads one song and
 * one playlist of Spotify and of YouTube, and looks for a song by its name, as the bot does. Needs `yarn build`.
 *
 * It fails only when a service answered and what it said was not understood, three times: then a reader has to be updated. When
 * a service does not answer or refuses the connection, it only warns, because nothing says that anything changed.
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const ATTEMPTS = 3;
const WAIT_MS = 20_000;
/** The answers that say nothing of the songs: too many requests, a refused address, or a service that is down. */
const isRefusal = (status) => status === 403 || status === 407 || status === 429 || status >= 500;

const sleep = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

/** Runs one check: `ok`, `unanswered`, or `changed`. `run` gets the HTTP client and throws when what it read is not what it should be. */
export const runCheck = async (http, run, { attempts = ATTEMPTS, wait = () => sleep(WAIT_MS) } = {}) => {
  let result;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (attempt > 1) await wait();
    let answered = true;
    const watched = {
      request: async (options) => {
        try {
          const response = await http.request(options);
          if (isRefusal(response.status)) answered = false;
          return response;
        } catch (error) {
          answered = false;
          throw error;
        }
      },
    };
    try {
      await run(watched);
      return { outcome: 'ok' };
    } catch (error) {
      const outcome = answered ? 'changed' : 'unanswered';
      // One attempt without an answer is enough to doubt the others.
      result = { outcome: result?.outcome === 'unanswered' ? 'unanswered' : outcome, reason: error.message };
    }
  }
  return result;
};

const expectThat = (condition, message) => {
  if (!condition) throw new Error(message);
};

const SONG = 'dQw4w9WgXcQ';
const isTheSong = (text) => /never gonna give you up/i.test(text);

/** What is checked, with songs and playlists that have been there for years. */
export const musicChecks = ({ youtube, readSpotifyTrack, readSpotifyPlaylist }) => [
  ['A YouTube song by its link', async (http) => {
    const { title, artist } = await youtube.read(http, SONG);
    expectThat(isTheSong(title) && artist, `Read "${title}" by "${artist}".`);
  }],
  ['A YouTube song by its name', async (http) => {
    const found = await youtube.search(http, 'Rick Astley Never Gonna Give You Up');
    expectThat(found.includes(SONG), `Found ${found.length} videos, without the song.`);
  }],
  // Longer than one page (100), to check the next one too.
  ['A YouTube playlist', async (http) => {
    const videos = await youtube.readPlaylist(http, 'PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj');
    expectThat(videos.length > 100, `Read ${videos.length} videos, and it has more than 100.`);
  }],
  ['A Spotify song, and its video', async (http) => {
    const song = await readSpotifyTrack(http, '4cOdK2wGLETKBW3PvgPWqT');
    expectThat(isTheSong(song.title) && song.artists.includes('Rick Astley') && song.seconds > 200 && song.seconds < 230, `Read ${JSON.stringify(song)}.`);
    expectThat((await youtube.match(http, song)).length, 'Its video was not found.');
  }],
  ['A Spotify playlist', async (http) => {
    const songs = await readSpotifyPlaylist(http, '37i9dQZF1DXcBWIGoYBM5M');
    expectThat(songs.length >= 20 && songs.every(({ seconds }) => seconds > 0), `Read ${songs.length} songs, or some without a length.`);
  }],
];

const main = async () => {
  const require = createRequire(import.meta.url);
  const http = require('../apps/server/dist/services/httpClient.js').createAxiosHttpClient();
  const youtube = require('../libs/core/dist/services/music/providers.js').MUSIC_PROVIDERS.youtube;
  const spotify = require('../libs/core/dist/services/music/spotify.js');
  for (const [name, run] of musicChecks({ youtube, ...spotify })) {
    const { outcome, reason } = await runCheck(http, run);
    if (outcome === 'ok') console.log(`ok  ${name}`);
    if (outcome === 'unanswered') console.log(`::warning title=${name}::No answer, so it was not checked. ${reason}`);
    if (outcome === 'changed') {
      console.log(`::error title=${name}::It answered, but it was not understood: the reader has to be updated, or the example is no longer there. ${reason}`);
      process.exitCode = 1;
    }
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
