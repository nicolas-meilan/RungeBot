# Plan K: Spotify links, and listening in RungeBot

People paste a Spotify link where today they paste a YouTube one, and RungeBot finds the same song on YouTube and plays it from there. First the link of a song (K1), then a whole playlist (K2). Apart from Spotify, a switch makes the music sound in RungeBot instead of the overlay (K3). The general roadmap is [ROADMAP.md](ROADMAP.md).

**State: planned, nothing coded. Part of K0 is checked.**

## How it goes

1. **A song, in the panel or the chat.** `!sr https://open.spotify.com/track/...`, or the link in the field of **Music**, with the same two buttons as today (to the queue, to the playlist). The bot answers with the title of the video it found, as when a song is asked for by name.
2. **A playlist, in the panel only.** The link changes the two buttons for one, **Find its songs**, which counts while it searches ("Finding 7 of 12 songs..."). Then a dialog shows what was found, and nothing is saved before the person accepts it:
   - first, the songs in doubt, each with a select of up to 3 videos;
   - then the ones that were not found, only named;
   - last, the ones found, which can be unticked.
3. **When it cannot be read**, a toast says why (private or missing, Spotify not answering, a link that is not a song or a playlist), and what was pasted stays in the field.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| What Spotify is | A place links come from, not a `MusicProvider`: everything stored and played is a YouTube song. | No migration, and the queue, the export, and the overlay do not change. |
| How it is read | The server reads the public page of the embedded player (`open.spotify.com/embed/track/<id>` and `/embed/playlist/<id>`), without an account or a key. | It has the title, the artists, and the length together. The documented oEmbed gives the title but not the artist. |
| Not official | The page can change without notice. Its reader is one file, validates every field, and fails with a message that offers the name of the song or a YouTube link. The rest of the music never depends on it. | The same rule as the YouTube search without a key. |
| Longest playlist | The first 100, all that page gives (checked with one that has more). It does not say the total, so with exactly 100 the panel says that there may be more. | Going past it needs the internal API of Spotify's web player, whose parameters change with its releases. |
| Who decides that it is the same song | A pure function that scores each video by title, artist, length, and words such as live, cover, karaoke, or remix that only one side has. It answers sure, in doubt, or not found. | It can be tested with hundreds of cases without a network. |
| In the chat | The best video, unless none is close enough: then the bot asks for a YouTube link. | Nobody is there to review it, and a wrong song on stream is worse than asking again. |
| Playlist searches | Without the channel's YouTube key, few at a time, one import per channel, with their own limit. | Today's limit is 20 searches a minute among all channels: one playlist would use it up and leave the chat without searches. The official search has a small daily quota. |
| Who drives a playlist | The panel: it asks for the list, then for the videos in groups of 5, then saves with the import that exists. | Real progress, cancelling is closing the page, and no job is left running in the server. |
| Left out | Albums, artists, podcasts, private playlists, Spotify sign-in, and playing from Spotify. | None is needed for the two goals. An album could come later with the same reader. |

## K0. Check the ground

Checked on 2026-12-27, from a data center:

- [x] The page of a song gives its title, every artist, and its length (about 11 KB). The one of a playlist gives its name and, for each song, the title, the artists in one text, and the length (about 160 KB with 100 songs). Both are JSON inside the page.
- [x] What does not exist answers 200, with a 404 inside that JSON: the status of the answer alone says nothing.
- [x] oEmbed gives the title and not the artist, for songs and playlists.
- [x] A first try of the scoring with 70 songs of two playlists of Spotify: for all of them, one of the first 3 videos had the title and the artist and no word of another version. 5 of those videos differed by more than a minute in length, because official videos are often cut or longer, so length alone never rejects a video: it puts it in doubt. The searches took 8 seconds, 4 at a time, and none was refused. These were well-known songs, looked at by title and not by ear, and nobody checked whether those videos can be embedded.

Left, before writing the feature, from a home connection:

- [ ] A private playlist, an empty one, and the ones that people make, not Spotify's own.
- [ ] `spotify:track:` addresses and the short links of the phone (`spotify.link`), which oEmbed may resolve: the HTTP client follows no redirects.
- [ ] Trimmed answers, without tokens, as the fixtures of the tests.
- [ ] The scoring with less known songs, in Spanish too, compared by hand, and whether each video can be embedded.

If something here fails, the plan is thought again before going on.

## K1. The link of a song

**Core** (`libs/core/src`)

- `services/music/spotify.ts` (new): recognizes the links (only `spotify.com` hosts, an ID of 22 letters and digits) and reads a song. The address is always built from the ID, never from what was written; timeout, size limit, and every text cleaned as the titles of YouTube are. It never logs the page, which carries a temporary token.
- `services/music/songMatch.ts` (new): the scoring, without I/O.
- `services/music/youtube.ts`: the search gives the title, the channel, and the length it already receives and drops today; with a key, it asks for the title and the channel too. What searches by name keeps its order and results.
- `services/music/providers.ts`: `MusicProvider.search` returns those candidates, and `parseSongQuery` recognizes a Spotify song, a playlist, and other Spotify links.
- `useCases/music.ts`: `findSong` reads the song and picks the video; `findNamed` and `findInPlaylist` compare its title and artist with the channel's playlist first, so "only songs of my playlist" works with Spotify links too. The limits of the queue and of each person are checked before asking Spotify anything, as today.
- `configuration/musicCommands.ts`: the help of `!songs request` and `!sr`.
- `services/aiHelper/prompt.ts`: the topic `music`, within its size limit.

**Panel** (`apps/web/src`)

- `api/serverErrors.ts`, `i18n/en.ts`, `i18n/es.ts`: the new messages, and every "YouTube link" that is now either (the empty field, the guide's step, the command's description).
- The field needs nothing else: it already sends what is written.

**Nothing to change**: database, export and import, overlay page, desktop app.

## K2. A whole playlist

**Core**

- `services/music/spotify.ts`: reads a playlist: name and songs, in order, without episodes, local files, or repeated ones.
- `useCases/music.ts`: `readSpotifyPlaylist(id)` and `matchSongs(songs)` with their own limit of searches; both stop at the first sign that YouTube or Spotify stopped answering instead of going on for each song.

**Contracts and server**

- `libs/contracts/src/music.ts`: the schemas of the two requests (up to 5 songs in a group, lengths capped) and their answers.
- `musicController.ts`: `POST /music/spotify/playlist` and `POST /music/spotify/matches`, for the broadcaster and the moderators, as the import of today. Saving uses `POST /music/playlist/import`, which already skips repeated songs, checks each video, and respects the 500 of the playlist.

**Panel**

- `content/music/spotifyImport.ts` (new): recognizes the link and runs the groups; a failed group can be tried again without starting over.
- `content/music/SpotifyReview.tsx` (new): the dialog.
- `content/music/MusicSongs.tsx`: the button, the progress, and the dialog. The YouTube import stays as it is.
- `i18n/en.ts`, `i18n/es.ts`.

## K3. Listen in RungeBot

A switch in **Music**, "Listen in RungeBot", off by default. While it is on, the music sounds in RungeBot and the overlay is silent, whether the music has its own source or not. In **Music** the video takes the place of the canvas, and what is only for the overlay (its place, showing it) goes away. It does not depend on K1 or K2.

**Why it fits.** The server already picks one page among all the open ones and sends the song only to it, with the second it goes by. The panel's player is one more page to pick, with priority over the others, so two can never sound at once and the song goes on where it was.

| Topic | Decision | Why |
|---|---|---|
| Button or switch | A switch, next to the state of the connection, which then says "Playing in RungeBot". | It is a state that lasts, and it has to be seen at a glance: a button would not say that it is still on. |
| Is it saved | No. Turning it off by hand gives the music back to the overlay, at the same second. When its player closes in any other way, or the page is reloaded, the music pauses. | Nobody finds the overlay silent the next day without knowing why, and closing a window never makes OBS start to sound. |
| Going live | Starting a stream turns it off, closes the floating window, and the music goes on in the overlay. It cannot be turned on while the channel is live. | The stream must not be left without music. |
| Another page of the panel | The video goes on in a small player that can be dragged, always inside the window and never under 200 x 200, which YouTube asks for. | It is useful while commands are edited. |
| Minimized, or another tab in front | It goes on, and so do the next songs. The player shrinks while nobody sees it, so YouTube has no reason to send a large video. | A browser neither stops nor slows a page that sounds. |
| Closing the panel, in the desktop app | A small floating window stays, with the video, on top of the others; it can be moved and minimized. Opening the panel brings the music back to it. Its X pauses the music and turns the switch off. | Today closing the panel destroys its window to free its memory, with everything in it. This one holds only the player. |
| Closing it in a browser, or quitting RungeBot | The music stops. With "keep running when closed" off, closing the window is quitting. | Nothing is left to play it. |
| The panel in two places | It sounds only in the one where it was turned on. The others show the switch on, and turning it off there works too. Turning it on in another moves it there. | One player at a time, and it can always be turned off. |
| Who | The broadcaster only. | A moderator's panel would take the music out of the stream to their own computer. |
| Pause, volume, and queue | The same as the overlay's. Turning it on does not start a paused music. | One state; the volume of the stream is not a second setting. |

**Checked on 2026-12-27**, with a page like the player's and local sound and video, not YouTube's, on Linux:

- In Electron 45 (a hidden window) and in Chromium (another tab in front), the sound went on and the next songs started by themselves, for 30 seconds.
- A window without a frame, on top of the others, took the song from a window that was destroyed at the same second, in about a tenth of a second. YouTube's player takes longer to load.
- Processor use, against a 1080p video in view (100%): the same one hidden, 33%; a 240p video in a small window, 33%; the same hidden, 15%. The page of the small one used about 100 MB. The real figures, with YouTube and on Windows, are still to be measured.

**What changes**

- `libs/contracts/src/overlay.ts`, `music.ts`: a third source, `panel`, that the public overlay address does not offer; the state of the music says where it sounds.
- `apps/server/src/services/musicPlayers.ts`: `choose` prefers the panel's player; it goes back to the overlay when the switch is turned off or the channel goes live, and pauses when that player closes or the browser blocks it; and a way to turn it off from another window.
- `apps/server/src/services/botEvents.ts`: accepts that page only from the broadcaster's session, not from the overlay's token alone; it does not count as a connected overlay, gets no alerts, and is dropped when it stops answering (a computer that went to sleep), which the server does not check today.
- `apps/server/src/runtime/`: tells the players that the channel went live.
- `apps/overlay/src/main.ts`, `music.ts`: with that source the video fills the page and the layout of the canvas is ignored.
- `apps/web/src`: one player in `Shell`, which moves over the place of the canvas in Music and to its corner elsewhere, without being loaded again; it remembers where it was dragged and starts where it does not cover the button of the AI; the switch in `MusicPlayer.tsx`; the texts.
- `apps/desktop/src`: a new file for the floating window (created when the panel closes with the switch on, inside the screen, its place kept with the window's), under the same navigation rules as the main one and without the bridge; `main.ts` and the bridge (`contracts/desktop.ts`) to hand the music over and back. The panel must keep working without the bridge.
- Guide (Music, a section of its own), README (the source and the state), CLAUDE.md, and the AI helper's `music` topic. The website does not need it.

**Its tests**

- Server: turning it on silences the alerts' page and the music's own source, in both modes; it goes on from the same second, both ways; closing, reloading, blocked, and asleep pause it; two windows; going live, and already live; a moderator and a bare token are refused; a giveaway that holds the music; a restart.
- Panel: the switch, its states, the video in the place of the canvas, dragging the small one, changing page without loading it again, live, a moderator does not see it.
- Desktop: when the floating window opens and closes, a screen that is gone, quitting, and an address that is not the player's is refused.
- Real browser (`tests/e2e/music.test.ts`): an overlay and the panel open at once, and at every moment one page at most has a song.
- Packaged app, with a separate OBS: the sound comes out of only one, measured in OBS's mixer, turning it on and off, closing the panel and opening it again, quitting, and going to sleep. Two hours minimized, and with a game in full screen, with real songs, and the processor and memory measured in each case: minimized it must use less than in view, and the floating window less than the whole panel.

**What it cannot assure**: the quality YouTube sends, which its player chooses and nobody can fix from outside; what the computer plays may still reach a recording if OBS captures the desktop's sound; the guide says so. And only a stream on Twitch turns it off: a recording, or another platform, does not.

## Guide, website, and texts

In the same pull request as the stage that brings each thing, in English and Spanish:

- **Guide**: `docs/pages.{en,es}.ts` (Music: turning it on, commands, asking by link, the playlist, and "if it does not sound": the wrong version, a private playlist, the limit), `docs/site/seo.ts` (title and description of Music), `docs/aiGuide.ts` (within its 4,700 tokens), and `docs/comparisons.{en,es}.ts` (checking every source again if its date moves).
- **Website** (`apps/landing/src/i18n/{en,es}.ts`): the text and ticks of the music section and the question about music. It says that songs play from YouTube, so nobody expects Spotify's sound. No Spotify logo.
- **Privacy policy**: Spotify gets the link that was pasted and nothing about who asked; YouTube gets the title and artist. This moves `LEGAL_VERSION` and both dates, so every account accepts the terms again: once, with K1, written to cover K2.
- **README** (Song requests, the table of the API), **CLAUDE.md**, **ROADMAP.md**, and **IMPROVEMENTS.md**.
- A picture of the review dialog in the guide, taken by `yarn docs:pictures`.

## Tests

### Automatic, in every change

| What | Where |
|---|---|
| Links: `/track/`, `/intl-xx/track/`, `?si=`, `spotify:`, with and without `https`, short ones; and what must not pass: other hosts, `open.spotify.com.example.com`, wrong IDs, albums, podcasts | `tests/unit/services/spotify.test.ts` (new) |
| Reading: the saved real answers, missing or changed fields, a page that is not the expected one, too large, slow, 403, 404, 429; the token of the page never reaches the logs or an answer | same |
| Scoring: at least 100 real songs with their right video and tempting wrong ones: live, cover, karaoke, sped up, remix, remaster, several artists, accents, other alphabets, one-word titles, equal titles of different artists | `tests/unit/services/songMatch.test.ts` (new) |
| YouTube's search gives the same songs as before | `musicProviders.test.ts` |
| Chat: `!sr` and `!songs request` with a link, limits, cooldown, roles, only my playlist, nothing close enough, Spotify down | `music.test.ts` |
| API: both routes, sessions, moderators, wrong bodies, the limit of searches; an import does not leave the chat without searches | `musicApi.test.ts` |
| Panel: the button, the progress, the dialog, changing a video, unticking, cancelling saves nothing, trying a failed group again, each error, a moderator | `tests/web/music.test.tsx` |
| Everything together in a real browser: paste, review, save, and the song reaches the overlay | `tests/e2e/music.test.ts` (new) |
| Guide and website: the tests that keep their texts, sizes, and dates in order | the ones that exist |

Plus the whole `yarn verify`, `yarn build:overlay`, `yarn test:e2e`, and `yarn docs:pictures`. The tests of music that exist today must pass with changes only where a text changed.

### Against the real Spotify and YouTube, before each release

`yarn check:spotify` (new, not in CI: a data center gets refused more than a home does) reads a fixed set of public links and writes a report: how many were read, found, in doubt, and wrong. To pass:

- every public song and playlist of the set is read, and private and deleted ones say so;
- of 100 songs or more, at least 95 get the right video, and no more than 1 wrong one is called sure;
- a playlist of 40 songs finishes without YouTube refusing it, three times in a row.

A person compares the report by hand once per set: the script cannot know by itself that a video is the right one.

### In the packaged app, before publishing

With the installer of the release, on Windows, in a separate profile and a separate OBS, without going live:

- [ ] A song by link from the panel and from the chat, until it sounds in OBS.
- [ ] A playlist from the link to playing by itself, and again after restarting the app.
- [ ] A private playlist and a link that does not exist.
- [ ] Without internet: the message shows, and the queue goes on working once it is back.
- [ ] YouTube links, names, and YouTube playlists as before.
- [ ] Updating from the previous version keeps the queue, the playlist, and the settings.

### What no test can assure

- That Spotify or YouTube will not change their pages later. Links would stop working, with a message, until an update; YouTube links and the rest of the music go on.
- That each song is the exact version: that is why the playlist is reviewed, and why the chat only takes a close match.
- That YouTube answers every connection the same: it may refuse searches for a while.
- Private playlists, and songs past what the page gives.

## Order

1. K0, and its results written here.
2. K1 with its tests, guide, website, and privacy text; real check; packaged app; release.
3. K2 the same way, in a release of its own, so a problem in one does not hold the other.
4. K3, in its own pull request. It touches none of the files that read Spotify, so it can also go first.
