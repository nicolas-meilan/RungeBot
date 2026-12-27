# Plan K: Spotify links, and listening in RungeBot

People paste a Spotify link where they pasted a YouTube one, and RungeBot finds the same song on YouTube and plays it from there: the link of a song (K1) or a whole playlist (K2). Apart from Spotify, a switch makes the music sound in RungeBot instead of the overlay (K3). The general roadmap is [ROADMAP.md](ROADMAP.md).

**State: K1 and K2 are done. K3 is next.**

## K1 and K2. Spotify links

1. **A song, in the panel or the chat.** `!sr https://open.spotify.com/track/...`, or the link in the field of **Music**, with the same two buttons (to the queue, to the playlist). Also `spotify:track:...` and the short links of the phone.
2. **A playlist, in the panel only.** The link changes the two buttons for the one that imports. Everything found is added at once, without a review, and a notice says "15 of 20 songs added to your playlist."
3. **When it cannot be read**, a toast says why, and what was pasted stays in the field.

| Topic | Decision | Why |
|---|---|---|
| What Spotify is | A place links come from, not a `MusicProvider`: everything stored and played is a YouTube song. | No migration, and the queue, the export, and the overlay do not change. |
| How it is read | The server reads the public page of the embedded player, without an account or a key. | It has the title, the artists, and the length together; the documented oEmbed gives no artist. It is only used to follow the short links. |
| Not official | One file reads it, and finds the songs by their shape, not by their place in the page. What has no address of a song, title, and artists is not taken, and then a message offers the name or a YouTube link. | The page can change without notice, and saying so is better than adding something else. |
| Longest playlist | The first 100, all that page gives. With 100, the notice says so. | Going past it needs the internal API of Spotify's web player. |
| Which video | The same title, artist, and version (live, cover, karaoke, remix...). First the artist's own channel, then the ones that say they are official, and among them the closest length. | A pure function (`songMatch.ts`), tested without a network. |
| Playlist searches | Without the channel's YouTube key, 4 at a time, one import per channel, apart from the limit of searches of the chat. The songs the playlist already has are not looked for again. | One import would leave the chat without searches. |
| Left out | Albums, artists, podcasts, private playlists, Spotify sign-in, and playing from Spotify. | None is needed for the two goals. |

**Checked with the real Spotify and YouTube on 2026-12-27**, from a data center, with `yarn check:spotify`: four playlists, one of them in Spanish and one made by a person, 269 songs. 265 found a video, and by title, channel, and length none was another song or another version of it that the title says; 2 were not found, and 2 searches got no answer. Each video was asked to YouTube's oEmbed, which refuses the ones that cannot be embedded. Nobody listened to them. What does not exist answers 200, with a 404 inside. Private playlists were not tried: the page is expected to say that they do not exist.

`tests/fixtures/songMatches.json` keeps what YouTube answered for 104 of those songs, so a change in the choice is seen in the tests.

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

## Before publishing

In the packaged app, on Windows, in a separate profile and a separate OBS, without going live:

- [ ] A song by its Spotify link from the panel and from the chat, until it sounds in OBS, and a whole playlist.
- [ ] YouTube links, names, and YouTube playlists as before.
- [ ] Listening in RungeBot, as its section says.

**What no test can assure**: that Spotify or YouTube will not change (links would stop working, with a message, until an update; the rest of the music goes on), that each video is the exact version, and that YouTube answers every connection the same.
