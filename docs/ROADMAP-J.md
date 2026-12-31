# Plan J: giveaways with a boss fight

Viewers join with a command, everybody who joined fights a boss in the overlay, and the last one standing wins. The general roadmap is [ROADMAP.md](ROADMAP.md).

## How it goes

1. **Sign-up.** The streamer names the prize, picks a battle, and opens the sign-up. Viewers write `!join` (the command is chosen for each giveaway). The overlay stays transparent, so the streamer and the game are seen, with a small sign at the bottom and the last people who joined. Alerts work as always.
2. **Fight.** The battle takes the whole canvas for the time the streamer chose (from 1 to 10 minutes), the same with 10 people as with 500. The boss takes people out in waves, and the last ones one by one; in between, some attacks miss.
3. **Final cry (optional, a switch in the panel).** The last one standing has 30, 45, or 60 seconds to write anything in the chat. The message shows as their battle cry and lands the final blow. The music gets tenser as the time runs out. Without the option the final blow comes by itself.
4. **Result.** Victory, or, when the finalist wrote nothing in time, **the boss wins** and there is no winner. The defeat stays on the screen, with sad music, until the rematch or the end of the giveaway; alerts show again.
5. **Rematch.** After a defeat, the streamer can repeat the giveaway without that person and without a new sign-up: "The sacrifice of X was not in vain. The true power of the chat has awakened", everybody else comes back glowing, and the fight lasts a minute. A giveaway needs at least 2 people to begin; when only one is left for the rematch there is no fight: a scene of 11 seconds and then they write.

**Chat vs chat** (`versus`) has no boss: everybody fights everybody, the last two land the last blow at once, and the one who stays is badly hurt and has to write to be saved. After a defeat the rematch begins by itself, 8 seconds later. Its page is `engine/melee.js`, with the same messages as the others.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Who draws | The server, before the fight, with `crypto.randomInt` over the whole list (the full order, not only the winner). The page only shows it. | A page that fails, closes, or reloads cannot change or lose the result. The giveaway works without OBS open. |
| Who keeps the time | The server: it says how long the fight lasts and when the cry starts and ends. | Two open overlays show the same, and one that opens late catches up (`elapsed`). |
| Where people are kept | Tables of their own (`giveaway`, `giveaway_entry`), not a list with a reserved name. | A hidden list would have to be filtered out of `{LIST}`, the list commands, the Lists page, the export, and the AI helper, and items do not have the Twitch ID that recognizes the finalist after a rename. |
| Names | The prize is free text. The command follows the rule of command aliases, with the same roles as any command, and cannot be one already in use; no command can take it while the giveaway goes on. | The same rule as the music's names. |
| How many at once | One giveaway per channel. The previous ones stay in a list with their winner. | One stage in the overlay and one command in the chat. |
| Answers in the chat | One message when it opens, one when it closes, one that calls the finalist by name, and one with the result. No answer to each person who joins: they see themselves on the sign. | Fifty answers in a row hit Twitch's message limits and bury the chat. |
| Language | Spanish or English, chosen for each giveaway: the battle and the bot's messages of that giveaway. | The panel may be in another language than the stream. |
| Where the battles are | Web pages on `rungebot.app/giveaways/`, listed in a catalog the app reads. | A new battle needs no new version of the app. |

## Contract with the battle pages

### Catalog

`https://rungebot.app/giveaways/catalog.json`, read by the server, not by the panel or the overlay:

```json
{
  "version": 1,
  "battles": [
    {
      "id": "dragon",
      "contract": 1,
      "name": { "es": "Dragón", "en": "Dragon" },
      "fighters": { "es": "Soldados", "en": "Soldiers" },
      "url": "https://rungebot.app/giveaways/dragon/",
      "thumbnail": "https://rungebot.app/giveaways/dragon/thumbnail.webp"
    }
  ]
}
```

- `contract` is the version of the messages the page understands. The app hides battles with a version it does not know, so an old app never offers one it cannot run.
- Each entry is validated on its own: a wrong one is left out and the rest stay. An `id` never changes meaning and is never reused.
- Both addresses must be `https://rungebot.app/giveaways/…` after resolving them (no credentials, no redirects to another host). Anything else is left out.
- It is read when the Giveaways page opens and kept in memory for an hour, with a 5 s timeout and a size limit. When it cannot be read, the last good answer of this run is used. Without one, the panel says so and offers to try again or to run the giveaway in the chat only.
- When the chosen battle is no longer in the catalog, the panel selects the first one.

### Messages

The overlay opens the page in an iframe and they talk with `postMessage`. Names never go in the address: 500 of them do not fit.

**The page says**

| Message | When |
|---|---|
| `{ type: 'RUNGE_BATTLE_READY', v: 1 }` | It loaded. The overlay answers with the current state. |
| `{ type: 'RUNGE_BATTLE_DONE' }` | It has nothing else to show. The overlay removes it. |

**The overlay says**, always with `type: 'RUNGE_BATTLE'`, `v: 1`, `lang` (`es`, `en`), and `volume` (0 to 100):

| `phase` | Fields | Meaning |
|---|---|---|
| `lobby` | `title`, `command`, `count`, `players` | People are joining. Sent again, at most twice a second, when the list changes. |
| `fight` | `round`, `title`, `count`, `players`, `seconds`, `cry`, `elapsed`, `fallen?` | `round` is another text for each fight, which moves everybody to other places. `players[0]` is the finalist and the last one falls first. `seconds` until the duel; `cry` is the time to write, 0 without the option. `fallen` (a player who is not in `players`) makes it a rematch. |
| `won` | `text?` | The finalist wrote `text`, or the streamer gave them the win. Not needed when `cry` is 0. |
| `lost` | | Time ran out: the boss wins. The page stays, with its sad music, until a `fight` (the rematch) or `end`. |
| (none) | | Only `volume` changes: the overlay lowers the page while an alert shows. |
| `end` | | Leave the screen now (cancelled). |

`lobby` and `fight` also have `streamer` (`{ name, avatar? }`), the owner of the channel: every battle gets it and only the ones that need it show it, as `streamer`, where they are the boss. It is missing in versions of the app before 0.8.4 and when Twitch does not answer, so a page must look right without it. The demo takes it from its address (`&streamer=<name>&avatar=<address>`, only pictures of `static-cdn.jtvnw.net`).

A player is `{ name, color, avatar? }`: the display name, the chat color, and the address of the Twitch avatar. `players` has 500 at most and always the finalist; `count` is how many there really are, and the draw is over all of them.

Rules for every page:

- Transparent background in `lobby`, and only a small sign there: it can last many minutes over the game.
- The top left corner has the normal background and nothing important: the streamer's camera goes on top of it.
- Nothing on the screen tells who wins before the end: the place, the clothes, the picture, and what each one does never depend on the order of `players`.
- The boss loses life only when somebody hits it.
- It fits any size and proportion, works without sound, and loads everything from `rungebot.app` except the avatars.
- Its music is its own, made of notes in the page: no audio files of others and no noise. Tense while it waits for the cry, sad after a defeat.
- Names and `text` are other people's words: written as text, never as HTML.
- An avatar that is missing or does not load is replaced by a drawn face. Nothing waits for it.
- It handles from 1 to 500 players in the time it is given. A crowd is drawn small, without names; the names show when about 12 are left.
- Unknown fields and phases are ignored, so version 1 can grow. A change that breaks a page is version 2, and pages of version 1 stay published.
- `?fps=30` draws fewer pictures a second. Only the panel asks for it; the overlay never does.
- Opened by itself, or with `?demo=24&lang=en`, it plays a fight of made-up people: the preview of the panel, and something to share.

The overlay sends only to the origin `https://rungebot.app` and listens only to the window of that iframe, which is sandboxed (`allow-scripts allow-same-origin`, on another origin than the overlay's).

## In the overlay

- **Alerts wait, they are not lost.** From `fight` until the end of the victory or the defeat of the finalist, every alert goes to the queue that exists today, also those that are not marked as queued, and they show one by one afterwards. None is dropped: the limit of 20 is only for the ones that come after the fight. Commands still answer in the chat. During the sign-up and the pause after a defeat nothing waits: alerts show in front of the battle, which lowers its music. A rematch holds again those that did not show.
- **Music pauses** by itself and goes on after the fight, in the overlay or in its own source, without touching the pause the streamer chose. Its video cannot be covered, so it hides while it is paused.
- **It never stays stuck.** If the page is not ready in 8 s, or does not say it is done 15 s after its time, the overlay removes it and lets the alerts go. The giveaway goes on in the chat.
- The defeat has no time limit: it stays until the rematch or until the giveaway ends. The channel's music stays paused until then, so two songs never play at once.

## In the panel

A new section, **Giveaways**, below Music, for the broadcaster and the moderators:

- **New**: a preview of the battle with the catalog's thumbnails under it; prize, command, who can join, language, the final cry and its time. Previous giveaways in a plain list below. "Try it in the overlay" runs a fight of made-up people there.
- **Sign-up**: the count, the list with a button to remove somebody, "Fight!", close the sign-up, cancel.
- **Final cry**: who, the time left, "they are here, give them the win", and "they are not here, the boss wins".
- **Defeat**: "Rematch without X", or end without a winner.
- **Victory**: the winner and what they wrote, a new giveaway, or another prize with the same people.

## What has to change

| Where | Change |
|---|---|
| `libs/contracts` | New `giveaway.ts` (panel API, `GIVEAWAY_STATE` for the overlay, catalog, battle messages). `events.ts`: `giveaways` as a resource that changes. |
| `libs/core` | New `domain/giveaway.ts`, `useCases/giveaways.ts` (rules, draw, phases, rematch), and `services/giveaways/` (chat messages in both languages). `commandDispatcher.ts`: the join command, before the stored ones. The finalist's message is read before commands, reactions, and the AI. `useCases/commands.ts`: names in use. `domain/chat.ts`: the chat color. `domain/ports.ts`: the repository and an avatar port. `infoCommands.ts`: the join command in `!commands` while it is open. |
| `libs/db` | Migration `033_giveaways` (two tables), `tables.ts`, `giveaways.ts`, `repositories.ts`. Not part of the export: it is history with other people's names. |
| `libs/twitch` | `chatMapper.ts`: the color. New `avatars.ts`: Helix Get Users in batches of up to 100, a cache, and empty on any error. |
| `apps/server` | New `services/giveawayStage.ts` (like `musicPlayers.ts`: state to every overlay, the clock, what to do after a restart), `services/battleCatalog.ts`, and `channels/giveawaysController.ts`. `musicPlayers.ts`: the hold. `botEvents.ts`: more than one listener. `index.ts`, `sharedModule.ts`, `apiModule.ts`: the wiring. |
| `apps/overlay` | New `giveaway.ts` (the iframe, the messages, the time limits). `main.ts`: hold the alerts. |
| `apps/web` | New `content/giveaways/`, the route, the section, `resources.ts`, texts in both languages, and the guide. The recipe that builds a giveaway with a list and two commands points to it. |
| `apps/giveaways`, `apps/alerts` | Two workspaces: the battles (the catalog, a shared engine, and a folder for each one) and the pages for alerts, which were in the landing. `yarn build:site` joins them with the landing at the same addresses. |
| `apps/landing` | The home page and the comparisons when it ships. |
| Docs | README (ER diagram, commands), CLAUDE.md, IMPROVEMENTS.md. |

## Steps

Done, in version 0.8.0.

1. **J1. Battle pages**: the engine, dragon, kraken, and titan, the catalog, and a test that every entry of the catalog is valid and its page answers the contract. They are published with the website and nothing uses them yet.
2. **J2. Giveaway without pictures**: tables, rules, the join command, the draw, the final cry, the defeat, the rematch, and the chat messages. Tested without OBS.
3. **J3. Overlay**: the stage, alerts on hold, music on hold, time limits, and an overlay that opens in the middle of a fight.
4. **J4. Panel**: the section with its five moments, the live preview, and the test in the overlay.
5. **J5. Avatars**: Twitch's pictures as faces. Until then, the drawn ones.
6. **J6. Release**: the guide, the recipe, the website, and a trial with a real chat and OBS.

J1 has to be on the website before the version of the app that uses it.

## To try before the release

- 1, 3, 50, and 500 people; long names, names in Japanese, and avatars that do not load.
- A page that never answers, no internet, and an app that restarts during the final cry.
- Alerts, text to speech, and a song in the middle of a fight, with one music source and with two.
- OBS on a modest computer while a game is running, and a vertical canvas.
