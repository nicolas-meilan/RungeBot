# Plan K: Spotify links, and listening in RungeBot

RungeBot takes Spotify links where it took the ones of YouTube: the link of a song (K1) or a whole playlist (K2). Apart from Spotify, a switch makes the music sound in RungeBot instead of the overlay (K3). The general roadmap is [ROADMAP.md](ROADMAP.md).

**State: done. What is left is the check in the packaged app, at the end.**

## K1 and K2. Spotify links

1. **A song, in the panel or the chat.** `!sr https://open.spotify.com/track/...`, or the link in the field of **Music**, with the same two buttons (to the queue, to the playlist). Also `spotify:track:...` and the short links of the phone.
2. **A playlist, in the panel only.** The link changes the two buttons for the one that imports. Everything found is added at once, without a review, and a notice says "15 of 20 songs added to your playlist."
3. **When it cannot be read**, a toast says why, and what was pasted stays in the field.

| Topic | Decision | Why |
|---|---|---|
| What Spotify is | A place links come from, not a `MusicProvider`: everything stored and played is a YouTube song. | No migration, and the queue, the export, and the overlay do not change. |
| How it is read | The server reads Spotify's embedded player, which has the title, the artists, and the length together. Its oEmbed follows the short links. | Nothing to set up for the streamer. |
| If it changes | One file reads it, and finds the songs by their shape, not by their place. What has no address of a song, title, and artists is not taken, and then a message offers the name or a YouTube link. | Saying so is better than adding something else. |
| Longest playlist | The first 100. With 100, the notice says so, and that a longer one can be split on Spotify. | It is what the embedded player gives. |
| Which video | The same title, artist, and version (live, cover, karaoke, remix...). First the artist's own channel, then the ones that say they are official, and among them the closest length. | A pure function (`songMatch.ts`), tested without a network. |
| Playlist searches | 4 at a time, one import per channel, apart from the limit of searches of the chat. The songs the playlist already has are not looked for again. | One import would leave the chat without searches. |
| Left out | Albums, artists, podcasts, private playlists, Spotify sign-in, and playing from Spotify. | None is needed for the two goals. |

**Checked with the real Spotify and YouTube on 2026-12-27**, from a data center, with `yarn check:spotify`: four playlists, one of them in Spanish and one made by a person, 269 songs. 265 found a video, and by title, channel, and length none was another song or another version of it that the title says; 2 were not found, and 2 searches got no answer. Each video was asked to YouTube's oEmbed, which refuses the ones that cannot be embedded. Nobody listened to them. What does not exist answers 200, with a 404 inside. Private playlists were not tried.

`tests/fixtures/songMatches.json` keeps what YouTube answered for 104 of those songs, so a change in the choice is seen in the tests.

## K3. Listen in RungeBot

A switch in **Music**, "Listen in RungeBot", off by default. While it is on, the music sounds in RungeBot and the overlay is silent, whether the music has its own source or not. In **Music** the video takes the place of the canvas, and what is only for the overlay (its place, showing it) goes away. It does not depend on K1 or K2.

**Why it fits.** The server already picks one page among all the open ones and sends the song only to it, with the second it goes by. The panel's player is one more page to pick, with priority over the others, so two can never sound at once and the song goes on where it was.

| Topic | Decision | Why |
|---|---|---|
| Button or switch | A switch, beside the volume; the state of the connection then says "Playing in RungeBot". | It is a state that lasts, and it has to be seen at a glance: a button would not say that it is still on. |
| Is it saved | No. Turning it off by hand gives the music back to the overlay, at the same second. When its player closes in any other way, or the page is gone for more than 15 seconds, the music pauses there: the switch stays on, and the next panel that opens Music has the video, paused, to go on. | Nobody finds the overlay silent the next day without knowing why, and closing a window never makes OBS start to sound. |
| Going live | Starting a stream turns it off, closes the floating window, and the music goes on in the overlay. It can be turned on again while live, and Music then says that the overlay is silent. | No stream starts without its music by oversight; hearing it here while live is a choice. |
| Another page of the panel | The video goes on in a small player that can be dragged and made larger, always inside the window and never under 200 x 200, which YouTube asks for. | It is useful while commands are edited. |
| Minimized, or another tab in front | It goes on, and so do the next songs. The player shrinks while nobody sees it, to use less. | A browser neither stops nor slows a page that sounds. |
| Closing the panel, in the desktop app | A small floating window stays, with the video, on top of the others; it can be moved and minimized. Opening the panel brings the music back to it. Its X pauses the music, and the panel goes on from there. | Today closing the panel destroys its window to free its memory, with everything in it. This one holds only the player. |
| Closing it in a browser, or quitting RungeBot | The music stops. With "keep running when closed" off, closing the window is quitting. | Nothing is left to play it. |
| The panel in two places | It sounds only in the one where it was turned on. The others show the switch on, and turning it off there works too. Turning it on in another moves it there. | One player at a time, and it can always be turned off. |
| Who | The broadcaster only. | A moderator's panel would take the music out of the stream to their own computer. |
| Pause, volume, and queue | The same as the overlay's. Turning it on does not start a paused music. | One state; the volume of the stream is not a second setting. |

**Checked on 2026-12-27**, with a page like the player's and local sound and video, not YouTube's, on Linux:

- In Electron 45 (a hidden window) and in Chromium (another tab in front), the sound went on and the next songs started by themselves, for 30 seconds.
- A window without a frame, on top of the others, took the song from a window that was destroyed at the same second, in about a tenth of a second. YouTube's player takes longer to load.
- Processor use, against a 1080p video in view (100%): the same one hidden, 33%; a 240p video in a small window, 33%; the same hidden, 15%. The page of the small one used about 100 MB. The real figures, with YouTube and on Windows, are still to be measured.

**Tested**: the server with several overlays, both sources, keys, reloads, and going live; the panel; in a real browser, that at every moment one page at most has a song; and the desktop app on Linux, with a made-up player: the floating window goes on from the same second about a fifth of a second after the panel closes, keeps its place, gives the music back, pauses it with its X (the panel then has it, paused, with the switch on), and closes when the server says so.

**What it cannot assure**: the quality YouTube sends, which its player chooses and nobody can fix from outside; what the computer plays may still reach a recording if OBS captures the desktop's sound; the guide says so. And only a stream on Twitch turns it off: a recording, or another platform, does not.

## YouTube, and the daily check

The search by name and the playlists of YouTube are read by the shape of their data too. On 2026-12-27 they gave the same as before for 20 searches, each also as a song of Spotify, and 3 playlists.

`music-links.yml` checks once a day, apart from the pull requests, one song and one playlist of each service and one search by name. It fails only when a service answers and what it says is not understood, after three attempts; a service that does not answer is a warning.

## Before publishing

In the packaged app, on Windows, in a separate profile and a separate OBS, without going live:

- [ ] A song by its Spotify link from the panel and from the chat, until it sounds in OBS, and a whole playlist.
- [ ] YouTube links, names, and YouTube playlists as before.
- [ ] Listening in RungeBot, as its section says.

**What no test can assure**: that Spotify or YouTube will not change (links would stop working, with a message, until an update; the rest of the music goes on), that each video is the exact version, and that YouTube answers every connection the same.
