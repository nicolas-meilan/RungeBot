# RungeBot

**Website: [rungebot.app](https://rungebot.app/)** (download the desktop app, see what it does, read the [guide](https://rungebot.app/docs/start/), privacy and terms).

A chat bot written in TypeScript, for Twitch today and other platforms later. It runs one broadcaster's channel at a time and provides:

- **Chat commands** that are stored in a database and can be created, edited, and removed from the chat, without restarting the bot.
- A **template language** for responses: variables, arguments, conditionals, math, random values, lists, and calls to other commands.
- **Endpoint commands** that call an HTTPS API (Twitch, Valorant, or any other) and format the result.
- **Reactions**: when a message starts with a word or phrase such as `hello`, without a command, the bot answers or runs one of the commands on its own.
- **Twitch events** (follows, subs, gifts, raids, bits, channel-point rewards) and **timers** that run actions automatically.
- **Lists** stored per channel, such as a queue of players.
- An **overlay** (an OBS browser source) that shows media, text with text-to-speech, HTML, or embedded pages when commands, built-ins, Twitch events, or rewards run.
- **Song requests** from the chat, with the same commands as Nightbot, by name or with a YouTube or Spotify link, played in that same overlay.
- **Giveaways** where everybody who joins from the chat fights a boss in the overlay, with their Twitch avatar as their face, and the last one standing wins.
- An optional **AI assistant** (any OpenAI-compatible server) that answers chat mentions or runs the right command.
- **Export and import** of the whole channel configuration as one ZIP file, or of one command, reaction, event, timer, list, or overlay alert with everything it needs.

## Table of contents

1. [Requirements](#requirements)
2. [Quick start](#quick-start)
3. [Configuration](#configuration)
   - [Twitch application](#twitch-application)
   - [Environment variables](#environment-variables)
4. [Running the bot](#running-the-bot)
   - [First start and Twitch login](#first-start-and-twitch-login)
   - [Available scripts](#available-scripts)
   - [Channel settings](#channel-settings)
5. [Core concepts](#core-concepts)
   - [Permissions and roles](#permissions-and-roles)
   - [Kinds of commands](#kinds-of-commands)
   - [Chat syntax conventions](#chat-syntax-conventions)
6. [Built-in commands](#built-in-commands)
   - [Information commands](#information-commands)
   - [Admin commands](#admin-commands)
7. [Creating commands](#creating-commands)
   - [Text commands](#text-commands)
   - [Arguments](#arguments)
   - [Options of `!addcommand`](#options-of-addcommand)
   - [Editing and removing commands](#editing-and-removing-commands)
   - [Subcommands](#subcommands)
8. [Template language](#template-language)
   - [Variables](#variables)
   - [User variables](#user-variables)
   - [Expressions](#expressions)
   - [Calling other commands](#calling-other-commands)
   - [Limits](#limits)
9. [Endpoint commands](#endpoint-commands)
10. [Default values](#default-values)
11. [Lists](#lists)
12. [Reactions](#reactions)
13. [Twitch events](#twitch-events)
14. [Timers](#timers)
15. [AI assistant](#ai-assistant)
16. [OBS integration](#obs-integration)
17. [Song requests](#song-requests)
18. [Giveaways](#giveaways)
19. [Export and import](#export-and-import)
20. [Panel](#panel)
21. [Panel API](#panel-api)
22. [Security notes](#security-notes)
23. [Telemetry](#telemetry)
24. [Database](#database)
25. [Project structure](#project-structure)
26. [License](#license)
27. [Desktop app](#desktop-app)

---

## Requirements

- **Node.js 24.12** or newer; development uses Node 26 (see [`.nvmrc`](.nvmrc)). The desktop app runs the server on the Node inside Electron (24).
- **Yarn 4** (the project pins `yarn@4.5.3`). Node 25 and newer no longer ship Corepack: if Yarn is not installed, run `npm install -g corepack` and then `corepack enable`.
- A **Twitch application** (client ID and secret) and a **Twitch account for the bot**.
- SQLite is bundled through the `better-sqlite3` package (prebuilt binaries, nothing to compile); no separate database server is needed.

Optional, depending on the features you use:

- An **OpenAI-compatible AI server** (for example LM Studio, Ollama, or vLLM) for the AI assistant.
- A **Valorant API key** for the Valorant commands.
- **OBS Studio** (or any streaming software with a browser source) for the overlay.

## Quick start

```bash
# 1. Install dependencies
yarn install

# 2. Create your environment file and fill it in (see Configuration)
cp .env.example .env          # PowerShell: Copy-Item .env.example .env

# 3. Add your channel: log in the broadcaster and the bot accounts
yarn channel:add <your_channel> <your_bot>

# 4. Start the bot
yarn start
```

`<your_channel>` is the Twitch username of the broadcaster whose chat the bot will join, and `<your_bot>` the account the bot chats with (it may be `<your_channel>` itself). Both may include an optional `@`. `yarn channel:add` prints the Twitch login URL of each account that has to log in: open it in your browser (see [First start and Twitch login](#first-start-and-twitch-login)). Afterwards, `yarn start` starts every channel that was added. With the bot already running, `yarn channel:add` logs in through it and the channel starts without a restart.

Then type `!commands` in the channel's chat to check that the bot answers.

Instead of `yarn channel:add`, you can also run `yarn start` first and add the channel from the [panel](#panel) at `http://localhost:<PORT>/`.

## Configuration

### Twitch application

1. Create an application in the [Twitch developer console](https://dev.twitch.tv/console/apps).
2. Add the **OAuth Redirect URL** `http://localhost:6789/auth/twitch/callback` (with your `PORT` instead of `6789` if you change it). If you set `LOGIN_REDIRECT_URI`, register that value instead.
3. Copy the **Client ID** and generate a **Client Secret**.
4. Create (or choose) the Twitch account the bot will chat with. You do not configure its username or ID: the bot reads them from its login token and stores them in the database.

### Environment variables

All variables live in `.env` (template: [`.env.example`](.env.example)). Never commit `.env`.

The bot reads and validates them once, when it starts ([libs/config/src/appConfig.ts](libs/config/src/appConfig.ts)). An empty value counts as not set. If a required variable is missing or a value is invalid (for example a port or a number that is not one), the bot does not start and lists every variable to fix, without printing their values.

The broadcaster is **not** configured here: a channel is added from the command line (`yarn channel:add <broadcaster> <bot>`). The Twitch IDs and usernames of the broadcaster and the bot are resolved from their login tokens and stored in the database (`user` and `bot` tables, with the bot assigned to the channel in `chat_channel_settings`).

#### Twitch and authentication

| Variable | Required | Description |
| --- | --- | --- |
| `DISTRIBUTION` | No | How RungeBot runs, which picks the Twitch application it logs in with: `server` (default) uses the private (confidential) application and its secret; `desktop` uses the public application, without secret. Tokens of one application do not work with the other: after switching, every account logs in again. |
| `PRIVATE_CLIENT_ID` | With `server` | Client ID of your private (confidential) Twitch application. |
| `PRIVATE_CLIENT_SECRET` | With `server` | Client secret of your private Twitch application. |
| `PUBLIC_CLIENT_ID` | With `desktop` | Client ID of your public Twitch application. Its refresh tokens work once and expire after 30 days without use. |
| `LOGIN_REDIRECT_URI` | No | OAuth redirect URL registered in the Twitch application (every login uses the authorization code flow with PKCE, so it works with both applications). Default: the server's own callback, `http://localhost:<PORT>/auth/twitch/callback`. A different URL must send the browser on to that callback with the same `code` and `state`. A URL on another host than `localhost` marks the server as **published**: overlay links and their events use its address (`wss` with HTTPS), logins without a panel session are accepted only from this installation's scripts, and commands, events, and the AI can only request public addresses (so a channel's `aiUrl` cannot be a local AI server there). |
| `ENCRYPTION_KEY` | Yes | Random secret of at least 32 characters used to encrypt the stored OAuth tokens and user variables. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. If you change it, existing tokens can no longer be read and you must log in again. |
| `DATA_DIR` | No | Folder for `database.db` and the default `backup/` folder (database backups and exports). A relative path counts from the project folder. Default: the project folder. |
| `ASSETS_DIR` | No | Folder with the files shipped with the bot: `data/`, `apps/web/dist` (the panel), and `apps/overlay/dist` (the overlay page), with that same layout. Packaged builds (the desktop app) set it; a relative path counts from the project folder. Default: the project folder. |
| `LOG_FILE` | No | File the server also writes its log to, besides the console. It rotates at 5 MB and keeps 5 files. A relative path counts from `DATA_DIR`. Default: none (console only). |
| `PORT` | No | The only HTTP port of the server: the Twitch logins, the [panel API](#panel-api), the [overlay pages](#obs-integration), the overlay events WebSocket, and `/health`. Default: `6789`. |
| `HOST` | No | The address the HTTP server listens on. Default: `0.0.0.0` (every network interface, as a server in Docker or a VM needs). The desktop app uses `127.0.0.1`: only this computer reaches it, and Windows' firewall does not ask. |
| `SERVER_MODE` | No | What the process runs: `all` (default: the bot and the HTTP server), `api` (only the HTTP server, without connecting to any chat), or `bot` (only the bot, without listening on `PORT`, so overlays get no events). |
| `CHANNEL_INACTIVITY_DAYS` | No | Days a channel may go without a stream and without panel use before the bot [pauses it](#pausing-channels) until it goes live again. `0` never pauses. Default: `30`. The desktop app always uses the default. |

`.env` is always read from the project folder, so the bot and the scripts work from any directory.

#### AI assistant

These apply to every channel. The AI server, model, memory, and trigger of each channel are [channel settings](#channel-settings).

| Variable | Description |
| --- | --- |
| `AI_TIMEOUT_MS` | Maximum time to wait for an answer, in milliseconds, e.g. `90000`. Default: `30000`. |
| `AI_LOG_TOKEN_USAGE` | `true` to log the tokens used by each request. Default: `false`. |

#### Overlay events

| Variable | Description |
| --- | --- |
| `BOT_EVENTS_URL` | Base URL of the events WebSocket written into the overlay page. Each overlay connects to `<BOT_EVENTS_URL>/events/<overlay token>`. Leave it empty: the overlay then connects to the address of a published server (see `LOGIN_REDIRECT_URI`), or to the same server and port it was loaded from (`ws://<host>:<PORT>`). |

#### Telemetry

See [Telemetry](#telemetry).

| Variable | Description |
| --- | --- |
| `TELEMETRY` | `on` (default) or `off`: whether this installation sends anonymous usage statistics and errors. `off` turns them off for every account. |
| `TELEMETRY_KEY` | The PostHog project's write-only key (`phc_...`, public). Empty (the default in a clone): nothing is sent. Release builds set it. |
| `TELEMETRY_HOST` | Where events go. Default: PostHog's EU host, `https://eu.i.posthog.com`. |

API keys used by commands, such as the Valorant one, are not environment variables. They are [user variables](#user-variables) stored per channel.

## Running the bot

### First start and Twitch login

`yarn channel:add <broadcaster> <bot>` adds a channel. It migrates the database (see [Database](#database)) and logs in **two accounts**:

- The **broadcaster account**, which updates the channel, reads followers, subs, bits, and channel-point redemptions, and manages VIPs.
- The **bot account**, which reads and writes in the chat, creates clips, and moderates. It is assigned to the broadcaster's channel. It may be the broadcaster's own account, and one bot account may serve several channels.

For each account it opens (or prints) a Twitch login URL. Twitch sends the browser back to `http://localhost:<PORT>/auth/twitch/callback`: if the bot is running, it receives the login itself (and starts the channel as soon as both accounts are logged in); otherwise `yarn channel:add` listens on `PORT` only while it waits. Twitch always shows its authorization page, so you can check which account is logged in and switch it: **log in with the account the command names**. A login authorized by another account is rejected and nothing is stored. At the end it prints the channel's [overlay URL](#obs-integration). Each account has one token with the scopes of every role it has (for example, a broadcaster that is also the bot of another channel). An account whose stored token already has every scope it needs does not log in again.

The [panel](#panel) adds a channel the same way: its login connects the broadcaster, and **Add your channel** logs in the bot. A browser on the same machine can also do it by hand while the bot runs: open `http://localhost:<PORT>/auth/twitch/login?role=broadcaster&username=<broadcaster>`, then `http://localhost:<PORT>/auth/twitch/login?role=bot&username=<bot>&channel=<broadcaster>`. Each one always goes to Twitch's authorization page. The login routes answer requests from this machine, or from the [panel](#panel-api) session of that broadcaster. The desktop app's window [logs in with a code](#twitch-login-in-the-desktop-app) instead.

Tokens are stored encrypted and refreshed automatically, so restarting the bot needs no login. If a refresh token stops working (Twitch revokes it, for example when the password changes or the app is disconnected), the bot deletes that account's tokens and stops every channel where it is the broadcaster or the bot, until it logs in again (from the panel or with `yarn channel:add`). Use `yarn deleteUserTokens <username>` to delete one account's tokens and force a new login.

`yarn start` builds the backend, panel, and OBS overlay, then starts the server. The server serves the panel and the shared overlay runtime; each channel's `/overlay/<token>` page initializes it with that channel's configuration. At startup the bot:

1. Migrates `database.db` to the latest schema (see [Database](#database)) and loads the permission roles from [`data/command-permissions.json`](data/command-permissions.json).
2. Starts **every ready channel**: each channel whose broadcaster and bot have logged in. Each bot connects once to the chats of all its channels; each channel subscribes to its Twitch events and starts its timers. Meanwhile it starts the HTTP server on `PORT`, which serves the [panel](#panel), the Twitch logins, the [panel API](#panel-api) and its events, the overlay pages, the overlay events, and `/health`.

Without ready channels it starts anyway and says how to add one: a channel added while it runs starts without a restart. If `PORT` is taken, the bot stops. Stop the bot with `Ctrl+C` (or `SIGTERM`): it disconnects every channel and closes the database before exiting.

When the bot is the broadcaster's own account, the broadcaster's chat messages still run commands, and mentions of `@<broadcaster>` go to the [AI assistant](#ai-assistant).

> A new channel only has the [built-in commands](#built-in-commands). Create your own from the chat, or load an export with `yarn import <username> <file.zip>` (see [Export and import](#export-and-import)).

### Pausing channels

A channel can be paused: the bot loads it but does not join its chat or subscribe to its events, and the pause survives restarts. Its state lives in `channel_state`.

- **Manual**: the broadcaster pauses and resumes it from the panel (`POST /status/pause`, `POST /status/resume`). Only a resume ends it.
- **Inactivity**: every hour the bot pauses each running channel that is not live and had no stream and no panel use for `CHANNEL_INACTIVITY_DAYS` (`stream.online`, a live stream at startup, and any panel request of its broadcaster or moderators count, stored at most once an hour). Every 5 minutes it asks Twitch whether each channel paused this way went live, and runs it again if so. Panel use and a new login of the channel also end it.

With the public Twitch app (the desktop distribution), refresh tokens expire after 30 days without use, so a channel paused manually for longer may need its accounts to log in again when it resumes.

**Disconnecting an account.** `POST /api/session/disconnect` revokes the account's access token at Twitch, deletes its tokens and every panel session of it, and stops the channels where it is the broadcaster or the bot. Their data stays; logging in again connects them back.

### Available scripts

In every script, `<username>`, `<broadcaster>`, and `<bot>` are Twitch logins (with or without `@`), not the [username in the bot](#panel-api).

| Script | Purpose |
| --- | --- |
| `yarn start` | Build the backend, panel, and OBS overlay, then start the server. It serves the panel and every channel's overlay on `PORT`. |
| `yarn channel:add <broadcaster> <bot>` | Add a channel: log in the broadcaster and the bot when needed, and assign the bot. The bot may be the broadcaster. With the bot running, the channel starts right away. |
| `yarn overlay:url <broadcaster> [--regenerate]` | Print the channel's [overlay URL](#obs-integration). `--regenerate` replaces its secret token first, so the old URL stops working. |
| `yarn channel:config <broadcaster> [<setting> <value> \| <setting> --reset]` | List or change the [channel settings](#channel-settings). |
| `yarn dev` | Start in development mode, restarting automatically when the source changes. |
| `yarn dev:web` | Serve the [panel](#panel) with hot reload (Vite), talking to the server on `PORT`. |
| `yarn dev:overlay` | Serve the OBS overlay runtime from `apps/overlay` with hot reload (Vite, port 6790). For a live channel, add `?token=<overlay-token>` to its `/overlay-app/` URL. |
| `yarn dev:landing` | Serve the public site from `apps/landing` with hot reload (Astro). |
| `yarn build` | Compile every workspace (`tsc -b`) into its own `dist/`. Run the server with `node apps/server/dist/start.js`. |
| `yarn build:web` | Type-check and build the [panel](#panel) into `apps/web/dist/`. |
| `yarn build:overlay` | Build the OBS overlay runtime into `apps/overlay/dist/`. |
| `yarn dev:giveaways` | Serve the [battle pages](#battle-pages) of the giveaways from `apps/giveaways` with hot reload (Vite). `?demo=24&lang=en` plays one by itself. |
| `yarn build:giveaways` | Build the battle pages into `apps/giveaways/dist/`. |
| `yarn build:site` | Build everything that is published at `rungebot.app` into `apps/landing/dist/`: the landing, the pages for alerts (`apps/alerts`, plain files), and the battles. |
| `yarn build:landing` | Build the public site alone into `apps/landing/dist/`. The workflow publishes `yarn build:site` to GitHub Pages on every push to `main` that changes any of its parts. With `CLOUDFLARE_ANALYTICS_TOKEN` (the workflow takes it from the repository variable of that name), every page counts visits with Cloudflare Web Analytics; without it, none does. |
| `yarn site:changes --dry-run` | After `yarn build:site`, list the pages that are new, changed, or removed compared with the published site. The [landing workflow](.github/workflows/landing.yml) runs it with `--out <file>` on every publication, which also dates the sitemaps. |
| `yarn indexnow --changes <file> \| <text>... \| --all` | Tell Bing and the other search engines of IndexNow which published pages are new, changed, or removed (Google does not take part). The landing workflow runs it after every publication; by hand, run it after the site is published. |
| `yarn downloads [--repo owner/name] [--json]` | List how many times each file of each GitHub release was downloaded, with totals by kind (Windows installer, portable, other systems, and `latest.yml`, which every installed app reads at start). GitHub keeps only running totals: compare two runs to see a period. |
| `yarn run chat-text <username> "message"` | Send one message to the channel as the bot, without stopping a running bot. |
| `yarn export <username> [file.zip]` | Export the channel configuration and its overlay files (default file: `backup/<username>.zip`). See [Export and import](#export-and-import). |
| `yarn backup [file.db]` | Copy the whole database (every channel, tokens included) to `backup/database-<date>-<time>.db`, or to the given file. Safe to run while the bot is running. |
| `yarn import <username> <file>` | Import an export (`.zip`, or the `.json` of older exports), adding only what is missing. |
| `yarn import:force <username> <file>` | Import an export, replacing the channel's data (commands matched by their first alias keep their ID). |
| `yarn variable:set <username> <NAME> <value>` | Create or replace a [user variable](#user-variables). |
| `yarn variable:list <username>` | List the names of the channel's user variables. |
| `yarn variable:remove <username> <NAME>` | Remove a user variable. |
| `yarn deleteUserTokens <username>` | Delete the stored tokens of that one account, so it logs in again with `yarn channel:add`. |
| `yarn lint` / `yarn lint:fix` | Run ESLint / apply automatic fixes. |
| `yarn typecheck` | Type-check the source and the tests. |
| `yarn test` | Run all the tests (Vitest). Also `yarn test:unit`, `yarn test:integration`, `yarn test:web`, `yarn test:watch`, and `yarn test:coverage`. |
| `yarn test:e2e` | Run a whole giveaway in a real browser, on a phone and on a computer: the server, the panel, the overlay, and the battles, with only Twitch made up. It uses Chrome or Edge of this computer (or `E2E_BROWSER=<path>`), after `yarn build:web`, `yarn build:overlay`, and `yarn build:giveaways`. `E2E_SHOTS=<folder>` saves a picture of each moment. |
| `yarn verify` | Run lint, build (the panel too), typecheck, and tests. |

### Channel settings

Each channel has its own settings, stored in the database. They start at their default and travel in [exports](#export-and-import).

```sh
yarn channel:config <broadcaster>                     # list every setting and its value
yarn channel:config <broadcaster> <setting> <value>   # change one
yarn channel:config <broadcaster> <setting> --reset   # put it back to its default
```

| Setting | Default | Description |
| --- | --- | --- |
| `allowModAdminCommands` | `false` | `true` lets moderators use the admin commands. Also changed from the chat with `!allowmodsadmincommands`. |
| `aiUrl` | empty (AI off) | Base URL of the channel's OpenAI-compatible [AI server](#ai-assistant), including `/v1`, e.g. `http://localhost:1234/v1`. |
| `aiHelperEnabled` | `true` | Shows the AI helper in the panel, for the broadcaster, when the channel has an `aiUrl`. Independent of `aiChatEnabled`. |
| `aiChatEnabled` | `true` | Enables or pauses AI replies to chat mentions. |
| `aiChatLanguage` | `en` | Language used for AI replies in chat (`en` or `es`). The settings panel initially selects the user's panel language and saves it for this channel. |
| `aiModel` | empty (first model) | Name of the model to use, e.g. `qwen3-8b`. Matched against the names the server lists, ignoring case and spaces. |
| `aiMemoryMessages` | `5` | Messages of the conversation the AI remembers (1 to 50). |
| `aiCooldownSeconds` | `5` | Seconds between AI replies in the channel (0 disables it; maximum 3600). |
| `aiTrigger` | `@<bot username>` | Text that sends a chat message to the AI, without spaces and not starting with `!`. Useful when the bot is the broadcaster's own account, so mentions of the streamer do not go to the AI. |
| `allowModPanel` | `false` | `true` lets the channel's Twitch moderators use the panel API (commands, reactions, events, timers, lists, and chat messages; not settings, variables, the overlay, or export/import). |

A running bot applies the changes after a restart.

## Desktop app

RungeBot is also packaged as a desktop app. A packaged build includes its server, panel, overlay, SQLite module, and Node runtime; people installing it do not need Node, Yarn, the repository, or an `.env` file. Installers are attached to each [GitHub release](https://github.com/nicolas-meilan/RungeBot/releases) (Windows today; Linux and macOS later).

To build an installer locally, install the development requirements above and run `yarn dist:desktop` on the target operating system:

- **Windows x64:** `apps/desktop/release/RungeBot-Setup-<version>.exe`. The assisted installer is per-user and does not need administrator access. If SmartScreen warns about the unsigned installer, choose **More info → Run anyway**.
- **macOS:** `RungeBot-<version>-arm64.dmg` and `RungeBot-<version>-x64.dmg`. Open the DMG and drag RungeBot to Applications. Because the app is not notarized, macOS may require **System Settings → Privacy & Security → Open Anyway** on first launch.
- **Linux x64:** `rungebot_<version>_amd64.deb` for Ubuntu/Debian and `RungeBot-<version>.AppImage` for other distributions, plus `latest-linux.yml`. The deb declares the `libsecret` runtime dependency used by secure storage and installs an AppArmor profile, so Chromium's sandbox works on Ubuntu 24.04 and later; the AppImage starts without the sandbox where the system blocks it, and needs FUSE 2 (`libfuse2t64` on Ubuntu). Without a keyring (GNOME Keyring or KWallet) the app keeps its key without real encryption and says so on the first start. Build them on Linux (CI uses Ubuntu); `yarn smoke:desktop` runs the unpacked app, which needs a screen (`xvfb-run`) and a keyring.

On Windows, the build commands can be run separately:

```powershell
yarn dist:desktop:setup      # RungeBot-Setup-<version>.exe (NSIS installer)
yarn dist:desktop:portable  # RungeBot-Portable-<version>.exe (no installer)
yarn dist:desktop:windows   # both, from a single bundle (what the release workflow runs)
```

Both are x64 and are written to `apps/desktop/release/`. Portable means the app itself is not installed and creates no shortcuts or uninstaller entry; its database and settings still go in the normal per-user data folder, so copying or deleting the portable EXE does not move or erase them. The setup build is the default for `yarn dist:desktop` on Windows. SQLite's native module is not rebuilt for Electron: `better-sqlite3` ships N-API binaries, and the package keeps only the one for its platform and architecture.

### Publishing a release

Publishing a release on GitHub runs [release.yml](.github/workflows/release.yml), which builds the Windows setup and portable EXEs, starts the packaged app once to check that its server answers, and attaches both to that release (GitHub shows the SHA-256 of each file), then `latest.yml` (the update file) last. A separate `linux` job does the same on Ubuntu with the `.deb` and the AppImage, then `latest-linux.yml`. For a stable release it also builds the [Microsoft Store package](#microsoft-store-package) as an artifact of the run, submits it to the Store, and proposes the installer to [winget](#winget). There is no blockmap, so an update downloads the whole installer. The tag gives the version (`v1.4.0` → `1.4.0`); a tag with a pre-release part (`v0.1.0-beta.1`) must be published as a pre-release. The repository variable `PUBLIC_CLIENT_ID` (Settings → Secrets and variables → Actions → Variables) holds the public Twitch app's client ID; the build fails without it.

The desktop app stores its database, backups, exports, overlay uploads, and logs in its per-user data folder: `%APPDATA%\RungeBot` on Windows, `~/Library/Application Support/RungeBot` on macOS, and `~/.config/RungeBot` on Linux. Updating by installing a newer version keeps this data. The Windows uninstaller asks whether to remove it; choosing No keeps it for a later reinstall.

After the workflow of a stable release ends:

1. **Microsoft Store:** the `store` job submits the package (see [Store submissions from the release](#store-submissions-from-the-release)); follow the submission in Partner Center, and add what changed to the listing if needed. If the job was skipped or failed, download the run's `RungeBot-Store-<version>` artifact and submit the `.appx` there by hand. Certification takes from hours to a few days; the Store then updates the installed apps.
2. **winget:** the `winget` job's pull request in microsoft/winget-pkgs (its link is in the job's log) is merged by winget's checks and moderators; answer there if they ask for something.
3. **Microsoft Defender:** submit `RungeBot-Setup-<version>.exe` and `RungeBot-Portable-<version>.exe` at [Microsoft's file submission page](https://www.microsoft.com/en-us/wdsi/filesubmission) as a **Software developer**, saying it is a false positive or a new release to check. It helps SmartScreen and Defender know the files sooner.

### Updates

At every start, the installed app (Windows setup, or the Linux AppImage) looks for a newer stable release on GitHub. If there is one whose update file is already published, it asks **Update and restart** or **Not now**. Updating downloads the installer (its SHA-512 is checked), stops the bot cleanly, installs the new version silently in the same folder, and opens RungeBot again; the data folder is kept. The AppImage replaces its own file with the new one and starts it. **Not now** is not remembered: the tray menu and the panel's menu keep offering the update until the app closes, and the next start asks again. Without a network connection, or without a newer release, nothing is shown. An installed pre-release (`-beta`) is offered newer pre-releases too; a stable version never is. The portable EXE and the `.deb` do not update themselves (installing a `.deb` asks for the system password): they say that a new version exists and open its release page. Started hidden with the system, the app shows a notification instead of the question.

### Microsoft Store package

`yarn dist:desktop:store` builds `apps/desktop/release/RungeBot-Store-<version>.appx`, the package for the Microsoft Store (x64, stable versions only: a package version is four numbers). Its minimum Windows is 10.0.17763.0 (Windows 10 1809, `minVersion` in the `appx` block): the Store rejects `.msix` packages for older versions, and the release submits it as `.msix`. It is unsigned: the Store signs it when it publishes it, so Windows trusts the install and SmartScreen shows no warning, but nobody can install the file outside the Store. The release workflow builds it from the same app as the installer (`--prepackaged release/win-unpacked`) and keeps it as an artifact of the run, which its `store` job submits to Partner Center; it is not a release file. Its logos come from `assets/rungebot.png` ([prepare-desktop-icons.mjs](scripts/prepare-desktop-icons.mjs) writes them to `apps/desktop/build/icons/appx/`).

The app installed from the Store differs from the installer's in a few ways:

- **Its own data.** Windows redirects what a packaged app writes under `%APPDATA%` to the package's folder, which other programs (Explorer) do not see. So the Store app keeps its database, backups, overlay uploads, and logs directly in `%LOCALAPPDATA%\Packages\<package family>\LocalCache\Roaming\RungeBot`, where **Open data folder**, the logs, and the backups open the same files. It never reads the installer's `%APPDATA%\RungeBot`: to move a channel between the two, export it from one panel and import it in the other. **Uninstalling the Store app removes this folder**, backups included: export first.
- **Updates come from the Store.** The app does not look for GitHub releases (the Store does not accept apps that update themselves).
- **Starting with Windows** is the package's startup task, **on by default** once the app has been opened (the installer's copy starts with it off): the tray item and the panel's button open Windows' startup apps settings, where it is turned on or off (the app cannot read or change it). Started this way, the app opens its window instead of staying in the tray: the task passes no arguments.
- Notifications use the package's app ID, and the statistics report `distribution = store`.

The package's identity (`identityName`, `publisher`, `publisherDisplayName` in the `appx` block of [apps/desktop/package.json](apps/desktop/package.json)) and the Store ID (`9N3RD4F4XN9R`, in `MICROSOFT_STORE_ID` of [apps/landing/src/links.ts](apps/landing/src/links.ts)) come from Partner Center → Product identity. With the Store ID, the website's download buttons open the Store for Windows visitors, with GitHub's installer and portable as links below, and its SmartScreen answer starts with the Store. Empty, the website offers only GitHub's files.

#### Store submissions from the release

The `store` job of [release.yml](.github/workflows/release.yml) submits each stable release's package with the [Microsoft Store CLI](https://github.com/microsoft/msstore-cli) (`msstore`, pinned): a new submission that replaces the previous package and keeps the listing, sent to certification; the Store publishes it once certified. The CLI accepts only `.msix` files, so the job copies the `.appx` (the same format) under that name. It only updates an app that already has a published submission: the first one goes in by hand. It signs in as a Microsoft Entra application, set up once:

1. In Partner Center, **Account settings → User management → Microsoft Entra applications**, create (or add) an application with the **Manager** role, and add it a key (its secret; it expires, renew it before then).
2. In the repository (Settings → Secrets and variables → Actions), the variables `MSSTORE_TENANT_ID` (the tenant ID), `MSSTORE_SELLER_ID` (Account settings → Legal info → Developer → Seller ID), and `MSSTORE_CLIENT_ID` (the application's client ID), and the secret `MSSTORE_CLIENT_SECRET` (the key).

Without them the job only warns, and the run's artifact is submitted by hand. If a submission is already in progress in Partner Center, the job fails: finish or delete that submission and run the workflow again for the tag (Actions → Release → Run workflow), or submit the artifact by hand.

#### Building and trying a Store package locally

A package to submit must be built with the release's build variables (the release workflow sets them; locally, `yarn dist:desktop:store` would take `PUBLIC_CLIENT_ID` from your `.env` and leave `TELEMETRY_KEY` out). Both are public repository variables, read here with the GitHub CLI:

```bash
export PUBLIC_CLIENT_ID="$(gh variable get PUBLIC_CLIENT_ID)" TELEMETRY_KEY="$(gh variable get TELEMETRY_KEY)"
yarn dist:desktop:store          # apps/desktop/release/RungeBot-Store-<version>.appx
yarn smoke:desktop <version>     # the app in release/win-unpacked (the same one the package holds) starts and answers
```

To try it before submitting it:

1. Quit any other RungeBot (tray → **Quit**): both use port 6789. If the installer's copy starts with the system, turn that off while testing.
2. Turn on **Settings → System → For developers → Developer Mode**: Windows installs an unsigned package only then.
3. Install it from a folder named as Windows names the package's folder (`<name>_<version>.0_x64__<publisher ID>`): the app finds its data folder from that name. `navqaxpbnpw3a` is the ID of the publisher in `build.appx.publisher`, as in the package family name `Rungekutta.RungeBot_navqaxpbnpw3a` that Partner Center shows. Windows runs the app from that folder: keep it while the package is installed.

   ```powershell
   $version = '0.9.1'   # the package's version
   Get-AppxPackage *RungeBot* | Remove-AppxPackage   # a previous test, with its data
   $dir = "$env:USERPROFILE\RungeBotStoreTest\Rungekutta.RungeBot_$version.0_x64__navqaxpbnpw3a"
   Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
   Copy-Item "apps\desktop\release\RungeBot-Store-$version.appx" "$env:TEMP\RungeBot-Store.zip" -Force
   Expand-Archive "$env:TEMP\RungeBot-Store.zip" -DestinationPath $dir -Force
   Add-AppxPackage -Register "$dir\AppxManifest.xml"
   ```

4. Open it from Start (search **RungeBot**) or with `explorer.exe "shell:AppsFolder\Rungekutta.RungeBot_navqaxpbnpw3a!RungeBot"`. It starts with empty data: log in again, or import an export.
5. Check that:
   - Windows' firewall does not ask (the server listens on `127.0.0.1`), and logging in the broadcaster and the bot asks for no camera.
   - The panel, the Twitch logins (with a code, in the browser and on a phone), and an overlay in OBS (`http://localhost:6789/overlay/...`) work.
   - **Help → Open data folder** opens `%LOCALAPPDATA%\Packages\Rungekutta.RungeBot_navqaxpbnpw3a\LocalCache\Roaming\RungeBot`, with files; **Back up now** writes there.
   - The tray's **Start with Windows…** and the panel's button (Settings → Desktop app) open Windows' startup apps, with RungeBot listed.
   - No "new version" notice appears, even with a newer release on GitHub.
   - Notifications (Copy overlay URL from the tray) show as RungeBot, and the taskbar and Start icons are transparent, not on an accent-colored plate (Windows caches icons: unpin it, or restart Explorer, if it still shows the old one).
6. Remove it, with its data: `Get-AppxPackage *RungeBot* | Remove-AppxPackage`, then delete `%USERPROFILE%\RungeBotStoreTest`.

### Twitch login in the desktop app

The app's window never shows Twitch's pages: Google (and Apple, and the other services Twitch signs in with) refuse to sign in inside another app. Every login of the window (the panel's, connecting the channel, and the bot's) uses a code, with Twitch's [Device Code Flow](https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/#device-code-grant-flow):

1. The panel asks the server for a code (`POST /auth/twitch/device`, [deviceLoginController.ts](apps/server/src/modules/api/deviceLoginController.ts)), and the server asks Twitch (`POST https://id.twitch.tv/oauth2/device`) with the scopes of every role of the account, as any login does.
2. The panel shows the code ([DeviceLoginDialog.tsx](apps/web/src/desktop/DeviceLoginDialog.tsx)) and opens Twitch's activation page in the system browser, with the code already filled in. For a bot that is not the broadcaster the browser does not open on its own: the panel says which account authorizes it, so the person can use their phone, or a browser where the bot is signed in.
3. Every 2 seconds the panel asks the server how it goes (`GET /auth/twitch/device/<id>`); the server asks Twitch at Twitch's pace ([deviceLogin.ts](libs/twitch/src/deviceLogin.ts)). Once authorized it checks the tokens as any login does (the account named, every scope) and stores them. For the panel's login, that same answer sets the session cookie: no other browser or process ever has it.

The ID of a login is a secret: only the window that started it follows it, and `DELETE /auth/twitch/device/<id>` gives it up (nothing it brings later is stored). Codes last what Twitch says (30 minutes). An account that is also a bot gets a second code for the scopes of every role, as the panel's second login of the web version. The routes exist only with `DISTRIBUTION=desktop` (Twitch allows codes for public apps) and answer this computer only. The server of `yarn start` and a browser that opens the desktop app's panel log in as before, through Twitch's page. Tokens are the public app's as always: refreshed every few hours, and asked for again after 30 days without the app running.

### winget

The Windows installer is also in winget, the Windows Package Manager, as `Rungekutta.RungeBot`: `winget install Rungekutta.RungeBot` downloads and installs it (per user). After each stable release, [winget.yml](.github/workflows/winget.yml) runs [Komac](https://github.com/russellbanks/Komac) (pinned, its binary checked) to open a pull request in [microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs) with the new installer, reusing the previous version's manifest. Once it is open, the workflow closes the ones of older versions still waiting for review. It needs a fork of microsoft/winget-pkgs in the repository owner's account and the repository secret `WINGET_TOKEN`, a **classic** token with the `public_repo` and `workflow` scopes (fine-grained tokens do not work; without `workflow`, GitHub refuses the new branch when the fork is behind a change to winget's workflows); without the secret, it only warns. To send a release that is already published, run the `winget` workflow from the Actions tab with its tag.

### Moving from `yarn start`

1. Stop the server and close RungeBot if it is already open.
2. Copy `database.db` and the `overlay-assets/` folder from the repository's data folder into the desktop app's data folder above. Do not copy the old `backup/` folder unless you also want those historical backups.
3. Open the desktop app and choose **Help → Import recovery key**. Select the old `.env` file (or a recovery-key file containing the same `ENCRYPTION_KEY`). The app saves the key in the operating system's secure storage and restarts its server.

Keep a separate copy of the old database and key until confirming that the panel, Twitch logins, and OBS overlays work in the desktop app. OBS overlay URLs continue to use `http://localhost:6789`.

### Code signing

Signing identifies the publisher and protects the file from being altered after signing. It does **not** guarantee that SmartScreen immediately stops showing its “unrecognized app” warning: reputation for a new publisher and new file builds over time, and EV certificates no longer bypass that warning. Microsoft says the most reliable way to avoid download warnings is distribution through the Microsoft Store, which RungeBot does for free (see [Microsoft Store package](#microsoft-store-package)). See Microsoft's [SmartScreen reputation guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).

For public Windows downloads outside the Store, buy an **OV Authenticode code-signing certificate** from a trusted certificate authority, complete its identity checks, then sign every release with the same publisher identity. Microsoft's current guidance puts OV certificates around **USD 150–300/year**; the authority, key storage, taxes, and Argentina-specific availability affect the quote. Public keys are commonly held in a hardware token or HSM. If the CA provides a PFX file instead, electron-builder can use it during `yarn dist:desktop:setup` or `yarn dist:desktop:portable` when `CSC_LINK` points to that file and `CSC_KEY_PASSWORD` is set in the build environment. Keep the password out of committed files and shell history. Hardware-backed certificates need the CA's signing tool or a signing integration instead of a PFX path.

Microsoft's managed **Artifact Signing** service (formerly Trusted Signing) is USD 9.99/month for its Basic plan, but its current public-trust enrollment does not cover an individual developer in Argentina; individual enrollment is limited to the United States and Canada, and organization enrollment to the US, Canada, EU, and UK. See Microsoft's [availability and enrollment](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) and [pricing](https://azure.microsoft.com/en-us/products/artifact-signing).

For macOS, a **Developer ID Application** certificate plus notarization is a separate Apple setup. The Apple Developer Program costs **USD 99/year** (or local pricing); signing and notarizing the DMG/app removes the first-run “Open Anyway” flow for typical downloads. See [Apple's membership fees](https://developer.apple.com/help/account/membership/program-enrollment/). Windows signing does not sign the macOS app, and neither is needed for Linux packages.

## Core concepts

### Permissions and roles

Every command lists the **roles that can run it**, each on its own: a viewer can run it when they have one of those roles. A viewer can have several (a moderator who is also a subscriber), and the bot account has `BOT` plus the roles it has in the channel. The broadcaster can always run everything. For example, a command for `SUBSCRIPTOR` alone is not for a moderator or a VIP who is not subscribed; one for `SUBSCRIPTOR` and `MOD` is for both.

| Role | Who | Accepted names |
| --- | --- | --- |
| `BASIC` | Everyone (default; with it, the others are not needed) | `basic`, `all`, `todos`, `public`, `publico` |
| `SUBSCRIPTOR` | Subscribers | `subscriptor`, `subscriber`, `sub`, `suscriptor` |
| `VIP` | VIPs | `vip` |
| `MOD` | Moderators | `mod`, `moderator`, `moderador` |
| `BOT` | The bot account | `bot` |
| `BROADCASTER` | Only the broadcaster: a command with no other role | `broadcaster`, `streamer` |

The roles and their names are defined in [`data/command-permissions.json`](data/command-permissions.json). Built-in commands keep one role each, which works the same way: info commands are for everyone and admin commands for the broadcaster (or moderators, see [channel settings](#channel-settings)). Until migration `022_command_allowed_roles`, a command's single role also let in the roles above it; the migration kept each command's role alone (a `MOD` command is for moderators only).

### Kinds of commands

| Kind | Where it is defined | Can be changed from the chat |
| --- | --- | --- |
| **Built-in commands** | In the code. They manage the bot (create commands, lists, events...). | No |
| **Stored commands** | In the database, per channel. Created with `!addcommand` or imported from a JSON file. | Yes |
| **Subcommands** | Stored commands marked as internal. They cannot be typed in the chat; other commands, reactions, events, and timers call them. | Yes |

Command names (aliases) are case-insensitive, accept an optional `!` at the start, and use only letters (a-z), numbers, and `_` (no accents, `ñ`, or other symbols), stored in lowercase. A stored command can have several aliases that share the same response, description, and permission.

A chat message runs a command only when it starts with `!`: `!commands` runs, `commands` does not.

### Chat syntax conventions

Commands that take several parts use these separators:

- `/` separates **sections** (for example a command's name, its response, and its options).
- `,` separates **values inside a section** (for example several aliases, or array values).
- A username can be written with or without `@`.

```text
!addcommand !hello,!hi / Hello, @{USER.username}! / Greets the user
```

## Built-in commands

Built-in commands always exist, have English descriptions and messages, and cannot be removed or overwritten. Every fixed message of the bot (errors, confirmations) is in English, except the AI assistant's, which follow `aiChatLanguage`; what the bot says in Spanish comes from your stored commands, events, timers, and lists.

### Information commands

Anyone can use them.

| Command | Description |
| --- | --- |
| `!help !command` | Shows a command's description, usage, and required permission. |
| `!commands` | Lists the commands available to every user, and the one to join the [giveaway](#giveaways) that goes on. |
| `!vipcommands` | Lists the commands available to VIPs. |
| `!modcommands` | Lists the commands available to moderators. |
| `!hiddencommands` | Lists the hidden commands that other commands, events, and timers call. |
| `!admincommands` | Lists the built-in admin commands. |

`!help` explains how to use any command, including stored ones: arguments appear as `<name>` in the order they are typed, optional ones as `[/ <name>]`, and `no arguments` means the command takes no arguments.

```text
!help !addcommand
```

### Admin commands

They require the **broadcaster**. The broadcaster can let moderators use them with `!allowmodsadmincommands on`.

| Command | Usage | Description |
| --- | --- | --- |
| `!allowmodsadmincommands` | `[on\|off]` | Lets moderators use the admin commands (`on`) or not (`off`). Without an option, shows the current state. Only the broadcaster can use it, and only by typing it in the chat. |
| `!addcommand` | `!name[,!alias] / response [/ options] [/ description]` | Creates a command. See [Creating commands](#creating-commands). |
| `!addcommanddescription` | `!name / description` | Adds or changes a command's description. |
| `!removecommand` | `!alias` | Removes an alias. When it was the last one, removes the command and its default values. |
| `!addcommanddefaultvalue` | `!name[.field] / key / value [/ value ...]` | Stores default values. See [Default values](#default-values). |
| `!removedefaultvalue` | `!name[.field] [/ key]` | Removes default values. |
| `!addevent` | `event / action [/ description]` | Attaches an action to a Twitch event or channel-point reward. See [Twitch events](#twitch-events). |
| `!removeevent` | `event` | Removes an event action. |
| `!addtimer` | `name / minutes / action [/ description]` | Creates or replaces a recurring action. See [Timers](#timers). |
| `!removetimer` | `name` | Removes a timer. |
| `!addlist` | `name [/ {first item}] [/ duration [/ action]]` | Creates a list, or changes an existing one: adds the item and sets the expiration that are given. See [Lists](#lists). |
| `!removelist` | `name` | Removes a list and its items. |
| `!addlistitem` | `list / text` or `list / {"key":"...","value":"..."}` | Adds an item to a list. A text is both its key and its value. |
| `!updatelistitem` | `list / key / text` or `list / key / {"field":"value"}` | Changes an item. A text becomes its value; JSON changes those fields. |
| `!removelistitem` | `list / key` | Removes an item. |
| `!cleanlist` | `list` | Removes every item of a list. |
| `!liston` / `!listoff` | `list` | Opens or closes a list for new items. |

All changes apply immediately, without restarting the bot.

## Creating commands

### Text commands

The simplest command is a name and a response:

```text
!addcommand !discord / Join the Discord: https://discord.gg/example / description: Discord link
```

Several aliases share the same command:

```text
!addcommand !socials,!links / Follow me everywhere!
```

The response is a [template](#template-language), so it can include variables and expressions:

```text
!addcommand !hug / {USER.displayName} hugs {VALUE}!
```

### Arguments

Any lowercase name in braces that is not a known variable, such as `{user}` or `{place}`, is an **argument** of the command.

- Arguments are typed after the command, separated by `/`, **in order**: first the required ones, in the order they appear in the command, then the [optional](#options-of-addcommand) ones, in the order of `optional=`.
- An empty section skips its argument: `!cmd a / / c`. An argument that is not sent renders as empty text, or takes its [default value](#default-values).
- Every argument is text, commas included (`Hello, chat`). A command that needs a list builds it from the text with [`split`](#expressions), such as `{split=({tags}, ",")}`.
- Every section is a value: `place=x` is the text `place=x`. Sending more sections than the command has arguments is an error.

```text
!addcommand !welcome / Welcome @{user}, enjoy {place}!
!welcome someone / the stream
```

With `separator="X"`, the input is split by that character (one symbol or a space) instead of `/`, in the same order. With a space, each argument is a single word:

```text
!addcommand !welcome / Welcome @{user}, enjoy {place}! / separator=" "
!welcome someone the_stream
```

A command can also receive a JSON object; its fields are available under `DATA`:

```text
!addcommand !score / {DATA.name} has {DATA.points} points
!score {"name":"Someone","points":12}
```

### Options of `!addcommand`

Options go after the response and before the optional final description:

| Option | Example | Description |
| --- | --- | --- |
| Permission | `/ MOD`, `/ permission=VIP`, `/ role=sub,vip` | The roles that can run it, separated by commas (default `BASIC`). See [Permissions and roles](#permissions-and-roles). |
| Subcommand | `/ subcommand`, `/ subcommand=true` | Marks the command as internal. See [Subcommands](#subcommands). |
| Separator | `/ separator=" "` | Splits the positional input into several arguments. |
| Optional arguments | `/ optional=title,tags` | Arguments that may be left out. They are typed after the required ones, in this order. |
| Description | `/ Text`, `/ description: Text` | Shown by `!help` and used by the AI. Use `description:` when the response contains `/` (for example a URL). |

```text
!addcommand !rules / Be kind and have fun / MOD / Shows the channel rules
```

### Editing and removing commands

```text
!addcommanddescription !rules / Shows the rules of the chat
!removecommand !rules
```

- `!removecommand` removes one alias; the command stays while other aliases point to it.
- Existing aliases and built-in names cannot be reused; remove the alias first to recreate a command.
- To edit a complex command, [export](#export-and-import) the configuration, edit the command's `definition` in the file, and import it with `yarn import:force`.
- A command can have a cooldown (`cooldownSeconds` in its `definition`, 1 to 86400, **Wait** in the panel): after it runs from the chat, it does nothing for that long, whoever writes it, except mods and the broadcaster. Reactions, events, timers, and commands that call it are not held back. Cooldowns restart with the bot.

### Subcommands

A subcommand is a command that is not shown in lists or help, cannot be typed in the chat, and is not offered to the AI. It is used to split logic into reusable parts and is called from other commands, reactions, events, or timers with `{command=(...)}`:

```text
!addcommand !greetingtext / {random=(Hi:40,Hello:30,Hey)} / subcommand
!addcommand !greet / {command=(!greetingtext)} @{USER.username}!
```

## Template language

Responses and the actions of reactions, events, and timers are templates: plain text with expressions inside `{...}`.

### Variables

There are two kinds of variables:

- **Built-in variables**, provided by the bot and defined in [`libs/core/src/configuration/chatCommandVariables.ts`](libs/core/src/configuration/chatCommandVariables.ts): runtime values (the tables below) and request credentials.
- **User variables**, key-value pairs each channel stores in the database, such as API keys. See [User variables](#user-variables).

Runtime values:

| Variable | Available in | Description |
| --- | --- | --- |
| `{USER.username}`, `{USER.displayName}`, `{USER.id}` | Commands, reactions, events, timers | The user who triggered the action (in timers, the broadcaster). |
| `{USER.isMod}`, `{USER.isVip}`, `{USER.isSub}`, `{USER.isBroadcaster}` | Commands, reactions, events, timers | The user's roles, as `true`/`false`. |
| `{VALUE}` | Commands, reactions, events | The full text sent after the command, or after the phrase of the reaction. |
| `{MENTIONED_USER}` | Commands | Whom the command names, without the `@`: the first `@user` or, without one, the first word; when it names nobody, whoever used it. |
| `{COUNTER}` | Commands | Uses of the command: it adds one each time and shows the number, which the panel can change. |
| `{COUNTER.name}` | Everywhere | The counter of the command `!name`, without adding. |
| `{DATA...}` | Commands, events | JSON received by the command, or the Twitch event payload, e.g. `{DATA.user_name}`. |
| `{BROADCASTER}` | Everywhere | The broadcaster's username. |
| `{TIMESTAMP}` | Everywhere | Current time in milliseconds. |
| `{STREAM_IS_ONLINE}` | Everywhere | `true` while the stream is live. |
| `{CHATTERS.displayName}`, `{CHATTERS.username}`, `{CHATTERS.count}` | Everywhere | Who is connected to the chat (not the viewers: Twitch does not list them), without the bot, well-known bots, or whoever used the command. Read from Twitch only when a template names it, and kept for 2 minutes. Needs the `moderator:read:chatters` scope: empty until a broadcaster who logged in before it existed logs in again. |
| `{LIST...}` | Everywhere | Channel lists. See [Lists](#lists). |
| `{MESSAGE}`, `{EVENT_NAME}`, `{EVENT_TYPE}` | Events | Event message and identification. |
| `{TIMER_NAME}` | Timers | Name of the running timer. |
| `{ITEM...}`, `{LIST_NAME}` | List expiration actions | The expired item (`{ITEM.key}`, `{ITEM.value}`, `{ITEM.timestamp}`, and its other fields) and its list. See [Lists](#lists). |
| `{ENDPOINT_RESPONSE...}`, `{ENDPOINT_ERROR...}`, `{ENDPOINT_ARGUMENT...}` | Endpoint commands | See [Endpoint commands](#endpoint-commands). |

Request credentials, available only in the URL, headers, and body of [endpoint commands](#endpoint-commands):

| Variable | Value |
| --- | --- |
| `{TWITCH_USER_ACCESS_TOKEN}`, `{TWITCH_BOT_ACCESS_TOKEN}` | Broadcaster / bot OAuth token (secret). |
| `{TWITCH_APP_CLIENT_ID}` | Client ID of the Twitch application in use (`PRIVATE_CLIENT_ID` or `PUBLIC_CLIENT_ID`, by `DISTRIBUTION`). |
| `{TWITCH_BROADCASTER_ID}`, `{TWITCH_BROADCASTER_USERNAME}` | The broadcaster's Twitch ID and username, from the database. |
| `{TWITCH_BOT_USER_ID}`, `{TWITCH_BOT_USERNAME}` | The bot's Twitch ID and username, from the database. |

Secret variables can only be used in request headers, never in the URL, the body, or a chat response.

### User variables

Each channel can store its own variables, for example the API key of a service its commands call. They are managed from the command line:

```bash
yarn variable:set <username> <NAME> <value>
yarn variable:list <username>
yarn variable:remove <username> <NAME>
```

```bash
yarn variable:set my_channel VALORANT_API_KEY RGAPI-xxxxxxxx
```

- Names are stored in uppercase, with spaces replaced by `_` (`valorant api key` becomes `VALORANT_API_KEY`). They can contain letters, numbers, and `_`, and cannot reuse a built-in name or `AI_API_KEY` (reserved for the [AI assistant](#ai-assistant)'s key, which commands cannot read).
- Values can be any text; surrounding spaces are removed. They are stored encrypted with `ENCRYPTION_KEY`.
- `variable:set` with an existing name replaces its value. `variable:list` shows names only, never values.
- Changes apply immediately, even while the bot is running.

Use them in an endpoint command as `{NAME}`. Any uppercase `{NAME}` in a request that is not a built-in variable refers to a user variable. User variables are treated as **secrets**: they can only go in request headers, and they are hidden from logs and overlay events. If a command uses a variable that is not set, the command fails and the log explains how to set it.

```text
!addcommand !weather / url=(https://api.example.com/weather?city={city} GET headers={X-Api-Key={WEATHER_API_KEY}} response="{ENDPOINT_RESPONSE.summary}") / Shows the weather of a city
```

User variables are never exported, because their values are secrets. Set them again on a new installation.

### Expressions

| Expression | Description | Example |
| --- | --- | --- |
| `if=(condition / then / else)` | Conditional. Text comparisons ignore case and surrounding spaces; numbers are compared numerically. The then and else values are text: a single word such as `yes` is shown as written, and variables need braces, as in `{VALUE}`. A text may have a `/` of its own, such as a link or `24/7`, when the slashes that separate the three parts have a space on each side. | `{if=({USER.isSub} == true / Thanks for subbing! / Consider subbing!)}` |
| `math=(...)` | Arithmetic. Variables and arguments holding numeric text, such as `{VALUE}`, count as numbers. | `{math=(2 + 3 * 4)}` |
| `random=(min,max)` | Random integer. | `{random=(1,6)}` |
| `random=(a,b,c)` | One of the texts (2 to 20), all with the same chance. Two numbers are a range; a number and a text are an error. Quote a text that has a `:`. | `{random=(✅ Yes,❌ No)}` |
| `random=(a:percent,b:percent,c)` | Weighted random value (2 to 20 choices). Percentages must add up to less than 100; the last value takes the rest. | `{random=(rare:10,common)}` |
| `random=(array)` | One value of a list, all with the same chance and without a limit of items. Empty when there are none. | `{random=({LIST.raffle.value})}` |
| `randomunique=(array)` | Like `random=(array)`, but never gives the same value twice in the same text. Empty when none are left. | `{randomunique=({CHATTERS.displayName})} vs {randomunique=({CHATTERS.displayName})}` |
| `count=(array)` | How many values a list has. | `{count=({LIST.queue.value})}` |
| `uppercase=(text)`, `lowercase=(text)` | Changes the letter case. | `{uppercase=({VALUE})}` |
| `username=(text)` | Normalizes a username (removes `@`, lowercases). Invalid names render empty. | `{username=({user})}` |
| `compareDate=(date1, date2[, en])` | Shows the time between two dates in Spanish, or in English with `en`, regardless of which comes first. Accepts ISO 8601, Unix seconds or milliseconds, and an optional trailing `!`. Invalid dates render empty. | `{compareDate=({DATA.start_date}, {DATA.end_date})}` |
| `separator=(array, "sep")` or `join=(...)` | Joins an array without sorting it. | `{separator=({LIST.queue.value}, " - ")}` |
| `split=(text, "sep")` | Splits text into an array, trimming each item and dropping the empty ones. Empty text gives no value, so a request body leaves the field out. | `{split=({VALUE}, ",")}` |
| `truncate=(text / limit)` | Cuts text to a number of characters. | `{truncate=({VALUE} / 50)}` |
| `sortlist=(values, sortBy, sep, asc\|desc[, text\|number][, numbered])` | Sorts values by another property and joins them. | `{sortlist=({LIST.queue.value}, {LIST.queue.points}, ", ", desc, number, numbered)}` |
| `command=(!alias args)` | Runs another command and inserts its result. | `{command=(!greetingtext)}` |
| `withevent=(!alias args)` | Like `command`, but also sends that command's `COMMAND_EXECUTED` message to the overlay, as if it ran from the chat. Use it only where the overlay should react; `command` sends nothing. | `{withevent=(!eventtts {DATA.user_name} sent {DATA.bits} bits)}` |
| `silent=(text)` | Runs what is inside, such as commands, and shows nothing in the chat. Its text goes to the overlay as `silentResponse`. Useful to hide the `true`/`false` of list functions. | `{silent=({addlistitem=(queue, {USER.username})})}` |
| `addlistitem=(list, item)`, `updatelistitem=(list, key, changes)`, `removelistitem=(list, key)`, `cleanlist=(list)`, `liston=(list)`, `listoff=(list)`, `addlist=(name[, {item}][, duration[, action]])`, `removelist=(list)` | The list functions: the same as the built-in list commands, with the arguments separated by commas, answering `true` or `false`. See [Lists](#lists). | `{addlistitem=(queue, {USER.username})}` |
| `delay=(seconds / text)` | Sends the text to the chat as a separate message after 1 to 300 seconds, and shows nothing in place. The seconds are a plain number; the text is rendered right away and may contain `/`. Up to 3 per command, including the commands it calls. Messages still pending when the bot stops are not sent. Not available in event arguments, URLs, headers, or bodies. | `Processing...{delay=(20 / Done: {ENDPOINT_RESPONSE.data.0.id})}` |

Expressions can be nested:

```text
!addcommand !dice / {USER.displayName} rolled {random=(1,6)} and got {if=({random=(1,10)} == 10 / a critical hit! / a normal hit.)}
```

Repeated `@` are collapsed into one, so `@{user}` works whether or not the viewer typed the `@`.

### Calling other commands

`{command=(!alias args)}` runs a stored command (or a built-in one) without sending its message to the chat, and inserts its result. Text like `!alias` that is not wrapped this way is never executed.

```text
!addcommand !clipnow / {if=({STREAM_IS_ONLINE} == true / {command=(!cliprequest)} / The stream is offline.)}
```

Permissions:

- A command can only call commands that let in everyone it lets in. A `SUBSCRIPTOR` command can call a `SUBSCRIPTOR, MOD` command or a `BASIC` one, but not a `MOD` one.
- **Built-in admin commands** called from a command, reaction, event, or timer are authorized by whoever configured that action, not by the viewer who triggered it. The list functions are authorized the same way: this is how a `BASIC` command can add the viewer to a list with `{addlistitem=(...)}`. List commands and functions return `true` or `false` so they can be used inside `if`.

### Limits

- Up to 12 nesting levels and 200 operations per command.
- Up to 5 chained subcommands; each subcommand starts its own operation count, so split long logic into subcommands.
- A command cannot call itself, directly or indirectly.

## Endpoint commands

An endpoint command calls an HTTPS API before answering. It is created with `url=(...)` instead of a text response:

```text
!addcommand !name / url=(URL METHOD [headers={...}] [body={...}] [optional=a,b] [separator=X] [response="..."] [error="..."]) [/ ROLE] [/ description]
```

| Part | Description |
| --- | --- |
| `URL` | HTTPS URL. Can contain arguments and variables, e.g. `https://api.example.com/users/{user}`. |
| `METHOD` | `GET`, `POST`, `PATCH`, etc. |
| `headers={Key=value,...}` | Request headers. They are sent as written: for the Twitch API, `Authorization="Bearer {TWITCH_USER_ACCESS_TOKEN}"`. |
| `body={field=value,...}` | JSON body. A bare `field` is shorthand for `field={field}` (an argument of the same name). `Content-Type: application/json` is added automatically. Use `[a,b]` for literal arrays. |
| `optional=a,b` | Body fields omitted when not provided. |
| `separator=X` | Splits the input by `X` instead of `/`. |
| `response="..."` | Template for the answer. The API result is available as `{ENDPOINT_RESPONSE...}`. |
| `error="..."` | Template used when the request fails, with `{ENDPOINT_ERROR.status}` and others. A generic message is used if omitted. |

Quote values that contain spaces. Arguments used in the URL or body are required unless they are optional. `{ENDPOINT_ARGUMENT.name}` gives the value received for an argument.

Example: a command that shows a random fact from a public API.

```text
!addcommand !fact / url=(https://api.example.com/facts/random GET response="Did you know? {ENDPOINT_RESPONSE.text}" error="No facts right now ({ENDPOINT_ERROR.status})") / Shows a random fact
```

Example with headers, body, and a subcommand (a `!categoria` command):

```text
!addcommand !categoria,!game / url=(https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID} PATCH headers={Authorization="Bearer {TWITCH_USER_ACCESS_TOKEN}",Client-Id={TWITCH_APP_CLIENT_ID}} body={broadcaster_language=es,game_id={command=(!gameid game={game})},title,tags={split=({tags}, ",")}} optional=title,tags response="Category and title updated" error="Could not update the category: {ENDPOINT_ERROR.status}") / MOD / Updates the stream category
```

Invoking an endpoint command works like any other command: the arguments go in order, separated by `/`. Here `game` is required and `title` and `tags` optional; `split` turns the tags into the array Twitch expects:

```text
!categoria valorant
!categoria valorant / Ranked grind
!categoria valorant / Ranked grind / spanish,fps
!categoria valorant / / spanish,fps
```

Templates that call commands (`{command=(!gameid game={game})}`) also accept `name=value` sections after the first one; the chat does not.

For safety, requests must use HTTPS, cannot target IP addresses or local hostnames, do not follow redirects, and have time and size limits.

## Default values

Default values let a command work without arguments, or map a short key to longer values.

**Values used when no argument is sent.** Use the reserved key `VOID_ARGUMENTS` and one value per required argument, in order:

```text
!addcommanddefaultvalue rango / VOID_ARGUMENTS / name / tag
```

**Result for a given input.** For a single-argument command, a stored value is returned directly, without running the request:

```text
!addcommanddefaultvalue gameid / valorant / 516575
```

**Body fields for a given key.** Use `command.field`, a key, and the values of that field and the following body fields, in order:

```text
!addcommanddefaultvalue categoria.game_id / valorant / 516575 / Ranked grind / spanish,fps
```

Here `!categoria valorant` uses `516575` as `game_id`, and the stored title and tags unless the user sends their own. Arguments sent by the user always win over defaults. Keys are case-insensitive and shared by all aliases of the command.

**Removing defaults:**

```text
!removedefaultvalue categoria.game_id / valorant   # one key
!removedefaultvalue categoria.game_id              # every key of a field
!removedefaultvalue categoria                      # every default of the command
```

## Lists

Lists store items for the channel (a queue, a set of messages, scores...). Each item is a JSON object with a unique `key`, a `value`, and any additional fields. List names follow the same rule as command names: letters (a-z), numbers, and `_`, stored in lowercase and found in any case (`{LIST.Cola...}` reads `cola`); spaces become `_` and any other character is rejected. Spaces in field names become `_`.

```text
!addlist tournament players
!addlistitem tournament_players / {"key":"p1","value":"Someone","points":12}
!addlistitem tournament_players / p2
!updatelistitem tournament_players / p2 / Someone else
!updatelistitem tournament_players / p1 / {"points":15}
!removelistitem tournament_players / p1
!cleanlist tournament_players
!listoff tournament_players
!removelist tournament_players
```

- The item of `!addlistitem` is JSON when it starts with `{` and ends with `}`; anything else is a text that becomes both its `key` and its `value`. Likewise, a text sent to `!updatelistitem` becomes the item's new `value`. Malformed JSON fails.
- The last part (the item, or the changes) is taken whole, so it may contain `/`: `!addlistitem games / Half-Life 2 / Episode One`.
- `!addlistitem` fails when the key already exists or the list is closed (`!listoff`).
- Every item has a `timestamp` field with the time it was added, in milliseconds. The bot sets it: items sent to `!addlistitem` or `!updatelistitem` cannot include it.
- `!updatelistitem` merges the given fields into the item, never changes its `key`, and works on closed lists.
- List commands answer `true` or `false`, so they can be used inside `if`.

Templates change lists with the list functions. Each one is named like its built-in command without the `!`, takes the same arguments separated by commas (put a text with a comma in quotes), and answers `true` or `false`. Each argument is rendered on its own, so values with `/` or commas arrive whole; the expiration action of `addlist` is stored as written, with its `{ITEM...}`.

| Function | Same as |
| --- | --- |
| `{addlistitem=(list, text)}` / `{addlistitem=(list, {"key":"...","value":"..."})}` | `!addlistitem` |
| `{updatelistitem=(list, key, text)}` / `{updatelistitem=(list, key, {"field":"value"})}` | `!updatelistitem` |
| `{removelistitem=(list, key)}` | `!removelistitem` |
| `{cleanlist=(list)}` | `!cleanlist` |
| `{liston=(list)}` / `{listoff=(list)}` | `!liston` / `!listoff` |
| `{addlist=(name[, {item}][, duration[, action]])}` | `!addlist` |
| `{removelist=(list)}` | `!removelist` |

`{command=(!addlistitem list / ...)}` keeps working too.

In templates:

| Expression | Result |
| --- | --- |
| `{LIST.name.value}` | The `value` of every item, as an array. Works with any field. |
| `{LIST.name.find(key).field}` | One field of the item with that key. Empty if it does not exist. |
| `{LIST.name.ison}` | `true` if the list is open. |
| `{LIST.name.find(key).timestamp}` | When the item was added, in milliseconds. |

Missing optional fields render as `void`. In an `if`, a missing value is lower than anything, and `{LIST.name.value} == void` tells whether a list is empty; a whole list cannot be compared with anything else. Lists are refreshed after each list function or command, so a template can modify a list and show it in the same response:

```text
!addcommand !join / {if=({addlistitem=(players, {"key":"{USER.username}","value":"{USER.displayName}"})} == true / You joined! / You are already in or the list is closed.)}
!addcommand !players / {separator=({LIST.players.value}, ", ")}
```

### Items that expire

A list can remove its items a given time after they were added, and run an action for each one:

```text
!addlist name [/ {first item}] [/ duration [/ action]]

!addlist vips / 14d / {command=(!vipquitar userid={ITEM.key} / usuario={ITEM.value})}
!addlist giveaway / 12h / {ITEM.value} left the giveaway.
!addlist giveaway / 1d          # changes the duration and keeps the action
!addlist giveaway / off         # items no longer expire
```

- The duration is a number with `m`, `h`, or `d` (up to 366 days). The action is optional and needs a duration before it; it accepts the same forms as an [event action](#twitch-events), and `{ITEM...}` and `{LIST_NAME}` hold the expired item and its list.
- `!addlist` on an existing list only changes what is sent: the item is added and the expiration is set only when given. It answers `false` when nothing changed.
- The bot checks every list with a duration when it starts, which also handles what expired while it was closed, and then once a day. An item can therefore stay up to a day after its time.
- The item is removed only when the action worked, and then its answer is sent to the chat. The action failed when it throws an error, answers `false` (as the list commands do when they fail), or one of its requests fails; the item then stays and is tried again on the next check. An action can answer `true` to remove the item without a message even if a request failed, for errors that mean the work is already done, such as removing a VIP from someone who is no longer one. Without an action, expired items are just removed.
- Removing an item with `!removelistitem` or `!cleanlist` does not run the action.

## Reactions

A reaction runs an action when a normal chat message **starts with** one of its phrases: nobody types a command. They are created in the [panel](#panel) (**Reactions**).

| When someone writes | The bot does this | Wait |
| --- | --- | --- |
| `hello / hi / good evening` | `Hi, {USER.displayName}! Welcome to the stream 💜` | 30 s |
| `what time` | `{command=(!schedule)}` | 30 s |
| `gg / good game` | `{withevent=(!gg)}` | 60 s |

- A reaction has 1 to 20 phrases of up to 100 characters, stored in lowercase. A phrase belongs to one reaction of the channel, cannot contain `/` (it separates them in the panel), and cannot start with `!`, also in an imported file.
- The phrase must be at the start of the message, as whole words: `hello` matches `HELLO chat` and `¡Hello!`, not `hellooo` or `chat, hello`. Capitals, accents, repeated spaces, and the punctuation around it do not matter (`ñ` is its own letter).
- A message fires at most one reaction, the one with the longest phrase. Commands go first, then mentions of the [AI assistant](#ai-assistant); the bot never reacts to its own messages.
- After it runs, a reaction does nothing during its **wait** (5 to 86400 seconds, 30 by default), whoever writes, moderators included. The waits start over when the bot restarts or the channel's reactions change.
- The action is a template, like a command's response, or a call to a command. `{USER...}` is who wrote, with their roles, and `{VALUE}` is what comes after the phrase: `{command=(!alias {VALUE})}` passes it to a command.
- It runs with the permissions of whoever wrote. If it calls a command they cannot use, or something fails, the bot says nothing.
- A reaction never fires the [overlay](#obs-integration) by itself. A command it calls with `{withevent=(!alias)}` does show its alert.

## Twitch events

Events run an action when something happens on the channel. The action can be a template, an endpoint, or a command call; the event payload is available as `{DATA...}`.

```text
!addevent onfollow / Thanks for the follow, {DATA.user_name}!
!addevent onraid / {command=(!onraid {DATA})}
!removeevent onfollow
```

| Event | When it runs |
| --- | --- |
| `onfollow` | New follower. |
| `onsub` | New subscription. |
| `onresub` | A resubscription shared in chat. |
| `ongift` | Gifted subscriptions. |
| `onraid` | Incoming raid. |
| `onbits` | Bits cheered. |
| `onchannelupdate` | Title or category changed. |
| `onstreamonline` / `onstreamoffline` | Stream started / ended. |
| `onpowerupclaim` | Every channel-point redemption, before the reward's own action. |
| `onpowerup` | Channel-point redemptions without a specific action. |
| *Reward title* | A channel-point reward with that exact title (case-insensitive). |

```text
!addevent Hydrate! / {USER.displayName} says: drink water, chat! 💧
```

Event names are stored in lowercase. Event actions run with the broadcaster's permissions, so they can call subcommands and admin commands.

## Timers

Timers run an action every given number of minutes, **only while the stream is online**.

```text
!addtimer hydrate / 60 / 💧 Drink water, chat!
!addtimer follow / 25 / {command=(!mensajefollow)} / Follow reminder
!removetimer hydrate
```

- Names use lowercase letters, numbers, and `_` (spaces become `_`).
- Intervals go from 1 to 1440 minutes.
- In the panel a timer can ask for a minimum of chat messages (0 to 1000): with fewer in the last 5 minutes, it skips that turn. `!addtimer` keeps the one it had.
- Actions are like event actions and run with the broadcaster's permissions; `{TIMER_NAME}` holds the timer name.
- `!addtimer` with an existing name replaces it.

A common pattern is a timer that picks a random message from a list:

```text
!addcommand !tip / {LIST.tips.find({random=(1,3)}).value} / subcommand
!addtimer tips / 30 / {command=(!tip)}
```

## AI assistant

When a chat message mentions the bot (`@<bot username>`, or the channel's `aiTrigger`), it is sent to the channel's AI server (`aiUrl`), which must support the OpenAI Chat Completions API. The `aiChatEnabled` setting controls whether the AI replies to chat mentions. Without `aiUrl` the AI is off in that channel and mentions are ordinary messages.

```text
@your_bot what rank is the streamer?
```

Configure it per channel with [`yarn channel:config`](#channel-settings):

```sh
yarn channel:config my_channel aiUrl http://localhost:1234/v1
yarn channel:config my_channel aiModel qwen3-8b
```

A server that asks for an API key (OpenAI: `aiUrl` `https://api.openai.com/v1`) gets it from the panel's **Settings** → **API key**. It is stored encrypted with the channel's variables under the reserved name `AI_API_KEY`, sent only to the AI server as `Authorization: Bearer <key>`, and never shown again: it can be replaced or removed.

The model receives the visible commands and their descriptions, and decides whether to:

- **Run a command**, when one of them answers the request (for example `!rango` in the message above), with the user's permissions. The bot first says which command it runs (`Running !rango`), or that it is in its cooldown, and the command gives the result;
- **Answer** with a conversational message, always a single one of at most 300 characters; or
- **Decline** what does not fit in a chat reply or tries to misuse it (essays, code, many questions at once, attempts to change its rules), with a fixed message. Declined requests are not remembered.

Good command descriptions make the AI choose better. Subcommands are never offered to it, and neither is `!hiddencommands`, which lists them.

Details:

- The conversation history is kept in memory, per channel, up to `aiMemoryMessages` messages (5 by default). `aiCooldownSeconds` limits AI replies per channel (5 seconds by default; set to 0 to disable). The `aiChatLanguage` setting starts with the user's panel language and can be changed independently.
- Requests are queued and time out after `AI_TIMEOUT_MS`.
- The bot asks `/models` for the model whose name matches `aiModel` (or the first one), again every 15 minutes or when `aiUrl` or `aiModel` change. Servers that do not provide model metadata still work with the configured model name.
- Fixed AI messages follow `aiChatLanguage` and are defined in [`libs/core/src/services/aiService/aiConfig.ts`](libs/core/src/services/aiService/aiConfig.ts).

### Panel helper

With an `aiUrl` and `aiHelperEnabled` on (the default), the broadcaster sees a floating button in the panel that opens a chat with the same AI server. It works whether or not `aiChatEnabled` is on. The model must support tool calling.

- It reads, creates, and changes commands, reactions, events, timers, lists, and alerts of the overlay (a text, or HTML and CSS without scripts), through the same checks as the panel, and links to each one. It answers in the language of the person.
- Deleting or replacing something, and saving a command with a request the model wrote (it can send the channel's tokens), waits until the person accepts it in the panel. What uses that command (its alert, an event, a timer) waits with it and is saved with the same click.
- For what Twitch knows (game, title, viewers, time live, followers, subscribers, how long somebody has been following, the age of their account) the model only writes `{TWITCH.game}` or the like, and the server writes the request ([twitchFacts.ts](libs/core/src/services/aiHelper/twitchFacts.ts)). It only reads Twitch, so it does not wait. Other requests to Twitch get their headers from the server, and the fields of the most used ones are checked ([twitchRequests.ts](libs/core/src/services/aiHelper/twitchRequests.ts)). The fields of any other API cannot be checked: try the command.
- What a command does to the lists (add, remove, set, increase, empty) comes from the model as plain data, and the server writes the template ([listChanges.ts](libs/core/src/services/aiHelper/listChanges.ts)): small models get nested functions wrong.
- Punctuation slips that can only mean one thing (missing braces, an `if` closed too early) are fixed ([templateRepair.ts](libs/core/src/services/aiHelper/templateRepair.ts)), and the result is rehearsed with the template engine before it is saved ([templateCheck.ts](libs/core/src/services/aiHelper/templateCheck.ts)): both sides of every `if` run with sample values and without effects. Unknown functions, variables, lists, or commands go back to the model as an error that says where it is, and so do fields an event does not have. Events, alerts, and API requests are saved only after the model read how they work; if it does not fix them, the panel says that something was not saved.
- Links and @accounts written out in what it saves must come from the person's messages or the channel's commands: otherwise nothing is saved and the model has to ask for them.
- The conversation lives in the server's memory, one per channel: the last 20 messages, cleared after 2 hours without use, on restart, or with **New conversation**. A message can take up to 12 requests to the AI server, each with at least 2 minutes to answer (more if `AI_TIMEOUT_MS` is longer). The same mistake three times ends it. When the model says it finished and a command the person named, or the alert, is missing, it is reminded (twice at most). When the provider's limit per minute runs out, it waits as long as the provider says (up to a minute, 4 times in a row) and goes on. The instructions and tools stay identical in every request, so providers with a prompt cache do not charge them in full; Groq does not count them in the limit either.
- The AI server receives the conversation and the channel's configuration it asks for. It never receives tokens, API keys, values of user variables, or the items of lists (viewers can write them).

To use any other AI instead, give it [`https://rungebot.app/docs/ai.md`](https://rungebot.app/docs/ai.md): the template language and the import format in under 4,700 tokens, generated from the documentation's reference by `yarn build:landing`. Ask it for a `.json` and [import it](#export-and-import).

## OBS integration

Each channel has its own overlay page at `http://localhost:<PORT>/overlay/<overlay token>`. `yarn channel:add` prints it, and `yarn overlay:url <broadcaster>` prints it again. Add it to OBS as a **browser source**. The token is a random secret: anyone with the URL receives the channel's events, so do not show it on stream. If it leaks, run `yarn overlay:url <broadcaster> --regenerate` and update the browser source; a running bot closes the overlays that still use the old token when it sends their next event.

The page connects to the bot through the WebSocket at `/events/<overlay token>`, on the same port (or under `BOT_EVENTS_URL` when it is set), and receives the runs of its channel that fire one of its enabled triggers. Messages go from the bot to the overlay, except what the page says about the [song](#song-requests) it plays. What the overlay shows is configured in the panel's **Alerts** page:

- A **trigger** is what fires it: a stored command (by its ID, so renaming or adding aliases keeps it, and removing the command, from the chat or the panel, removes its trigger too), a built-in command (`!help`), a Twitch event (`onfollow`, `onraid`, ...), or a channel point reward by its title (a redemption also fires `onpowerup` and `onpowerupclaim`).
- Each trigger runs ordered, independent **elements**, each with its own duration, delay, and position on the canvas: **media** (one image, audio, or video file from the channel's library), **text** (optionally read aloud with text-to-speech, with its volume and voice), **HTML/CSS/JS** (runs in a sandboxed frame), or an **iframe** (an `https` URL, or one that starts with a variable such as `{ENDPOINT_RESPONSE.data.0.embed_url}`). Texts and URLs can use the run's variables (`{RESPONSE}`, `{SILENT_RESPONSE}`, `{DATA.user_name}`, `{OVERLAY_HOST}`, ...); values inside a URL's query are encoded.
- **Test** plays a trigger on the panel's preview and on the open overlays of the channel.

The overlay reloads its configuration when it changes, so new commands and triggers need no rebuild.

Every command or event execution that fires at least one enabled trigger sends a `COMMAND_EXECUTED` message with this shape (the rest never reach the overlay, whose custom HTML runs JavaScript):

```json
{
  "type": "COMMAND_EXECUTED",
  "key": "!clip",
  "value": {
    "source": "chat",
    "data": {},
    "response": "text sent to the chat",
    "silentResponse": "text of {silent=(...)}",
    "delayedResponses": [{ "delaySeconds": 20, "text": "message the chat receives later" }],
    "endpointResponse": {},
    "endpointError": {},
    "event": { "key": "...", "sourceType": "eventsub", "action": "...", "username": "...", "message": "..." },
    "overlayTriggers": ["command:12", "eventsub:onfollow"]
  }
}
```

`key` is the command that ran, so overlays can pick what to react to; everything else is in `value`. `data` holds the JSON the command received, or else the arguments of the command with their default values applied, or else the request parameters, or else `{ "input": "..." }` with the raw text. `source` is `chat` for a command typed in the chat, `event` for an event action, and `command` for a command called with `{withevent=(...)}`. `key` is `null` when an event action is not a command call, and `event` is only present when `source` is `event`. `silentResponse` joins the texts of `{silent=(...)}` with ` | `, and `delayedResponses` lists the `{delay=(...)}` messages, already rendered, which the event announces when the command runs; both are only present when the command has them. A command called with `{withevent=(...)}` reports its own in its own message. Every overlay connected to the channel receives it, and overlays of other channels do not. Nothing is sent when a chat command does not run because the user lacks permission. `overlayTriggers` lists the keys of the enabled triggers that this run fired, leaving out those still in their cooldown (`command:<id>`, `builtin:<name>`, `eventsub:<event>`, `powerup:<reward>`). Secrets are removed (tokens, user variables, and any field named like a token, secret, password, key, credential, email, or refresh), endpoint responses larger than 8 KB only include the fields the command uses, and the whole payload is limited to 16 KB (the trigger keys always go whole).

### Clip viewer

`https://rungebot.app/clipviewer/` is an animated page that plays a clip of a Twitch channel in a RungeBot frame, with a message. Add it to an alert as a web page element, for example for raids:

```text
https://rungebot.app/clipviewer/?vol=0.2&dur=70&channel={DATA.from_broadcaster_user_login}&text=Thanks for the raid, {EVENT.username}!
```

| Parameter | What it is | Default |
|---|---|---|
| `channel` | The channel's login: plays a random clip among its 100 most viewed. The old name `canal` still works | none |
| `lastclip` | With `channel`, plays the newest clip that Twitch lists instead. A new clip takes minutes to be listed, and a channel with many clips a day may miss some | off |
| `clip` | Plays this exact clip (its ID or link), without `channel`. It waits up to 40 seconds for a clip that was just made. Empty, without `channel` or `text`, it shows nothing | none |
| `text` | The message, up to 140 characters. The old name `texto` still works | none |
| `vol` | The volume, from 0 to 1; `0` mutes it | `0.2` |
| `dur` | Seconds the element lasts: the page leaves just before | `40` |
| `fullwidth` | The frame stretches to the full width of the element, and the clip fills it, cropped | off |
| `fullheight` | The same in height; with both, the frame fills the element | off |

It fits any size and is transparent outside the frame (and around it, unless `fullwidth` or `fullheight` stretch it). Without a clip, it shows only the logo and the message for 10 seconds. The clips come, without an account, from the API of Twitch's own website, which is not documented for third parties and may stop working at any time. The page does not show Twitch's content warnings. It lives in [apps/landing/public/clipviewer](apps/landing/public/clipviewer/index.html) and is published with the landing; the guide explains it in [Extra tools](https://rungebot.app/docs/tools/).

### Message alert

`https://rungebot.app/alert/` shows a message with the RungeBot robot and a short tune, on a transparent background. The panel's **Base alerts** (follow, subscription, bits, and raid) use it, except for a raid with a clip, which uses the clip viewer:

```text
https://rungebot.app/alert/?text=💜 Thanks for the follow, {DATA.user_name}!&sound=arcade&vol=0.2&dur=8
```

| Parameter | What it is | Default |
|---|---|---|
| `text` | The message, up to 140 characters. A comma left alone by an empty name goes away | only the logo |
| `sound` | The tune: `chime`, `party`, `musicbox`, `arcade`, or `fanfare`. The page makes them itself (Web Audio), without files | `arcade` |
| `vol` | The volume, from 0 to 1; `0` mutes it | `0.2` |
| `dur` | Seconds the element lasts (4 or more): the page leaves just before | `8` |
| `gifted` | `true` shows nothing. `gifted={DATA.is_gift}` skips the gifted subscriptions on `onsub` | off |

Both pages tell the overlay when they end, with `window.parent.postMessage({ type: 'RUNGE_PAGE_DONE' }, '*')`: it removes the element then, and shows the next queued alert. Any web page of an element can do the same. The page lives in [apps/alerts/alert](apps/alerts/alert/index.html).

## Song requests

The chat asks for songs and they play in the channel's [overlay](#obs-integration), with the same URL and OBS source as the alerts. They are off until the broadcaster turns them on in the panel's **Music** page, which has the player, where the video goes on the canvas (at least 200 × 200, as YouTube requires; it can be hidden), the queue, and the playlist. `!help songs` lists the commands and `!help songs skip` explains one; the chat AI, when it is on, knows them and runs them with the roles of whoever asks. The commands and who uses them, the limits, and the rest are in its **Settings**.

| Command | Who (by default) | Description |
| --- | --- | --- |
| `!songs request <link or name>` | everyone | Asks for a song. |
| `!songs current`, `!songs next` | everyone | The song that plays, and the one after it. |
| `!songs`, `!songs list`, `!songs playlist` | everyone | The first songs that wait, or of the playlist. |
| `!songs skip`, `!songs pause`, `!songs play`, `!songs volume [0-100]` | mods | The player. `volume` alone says the volume. |
| `!songs delete <number>`, `!songs promote <number>` | mods | Removes a waiting song, or makes it the next one. The numbers are the ones of `!songs list`. |
| `!songs save` | mods | Saves the song that plays in the playlist. |
| `!sr <link or name>`, `!currentsong` | as the one they run | Shortcuts of `!songs request` and `!songs current`. |

- **Names.** While the music is on, no command of the channel can be called `!songs`, nor `!sr` or `!currentsong` while those are on. The other way around, a channel with a command called `!songs` has to rename it before turning the music on, and one called `!sr` or `!currentsong` only keeps that shortcut off.
- **Songs** come from YouTube: a link, or the ID of a video. A name is looked for in the channel's playlist, then with the broadcaster's own key of the YouTube Data API when there is one (stored encrypted and used only to search), and without a key when there is none. When that search does not answer, the chat is asked for a link.
- **Spotify links** (`open.spotify.com/track/...`, `spotify:track:...`, or the short ones of the phone) work like the ones of YouTube, in the chat and in the panel. How they are read is in [ROADMAP-K.md](docs/ROADMAP-K.md); `yarn check:spotify <link>...` tries them with the real sites.
- **Wait**: each person waits 1 second between two music commands, whichever they are (`cooldownSeconds`, 0 for none); moderators and the broadcaster do not. During it the bot answers nothing.
- **Limits**: songs waiting in total and per person (the broadcaster has no limit per person, and neither do the roles chosen for it, moderators at first), and the longest song. The length is only known once a song plays, so longer ones, and live streams, are skipped then, and the bot says so.
- **Playlist**: up to 1,000 songs, which play at random while nobody is waiting. It can also be the only thing the chat may ask for. The panel plays any of them at once, instead of the song that plays; the requests that wait go on after it. The link of a YouTube playlist (`youtube.com/playlist?list=...`), pasted in the panel, imports its songs without any key: YouTube's own player says which videos it has, or the server when they are 200 or more (up to 1,000), and the server reads the title of each one. The ones already there, and the ones that cannot be played outside YouTube, are skipped and counted. With the link of a video inside a playlist, the panel lets you choose between that video and the whole playlist (the chat always asks for the video). The link of a public Spotify playlist imports its first 100 songs; the ones that are not found are left out, and the panel says how many of them were added.
- **Listen in RungeBot**: a switch of the broadcaster makes the music sound in the panel instead of the overlay, from the second it goes by. The video takes the place of the canvas, goes on in a small player in the other sections, and, in the desktop app, in a floating window when the panel closes. Starting a stream turns it off and the music goes back to the overlay, though it can be turned on again while live; closing its window pauses the music, and Music goes on from there.
- **Previous song**: the panel goes back to the last songs that played (up to 50, while the server runs), and the one it interrupts waits first. Songs that could not be played do not count.
- **Copyright** is up to the streamer: a song can mute a VOD or bring a claim.

**A source of its own** (off by default, `separateSource`). `/overlay/<token>?source=music` is the same page with only the music, so the streaming program can handle its sound apart from the alerts: leave it out of Twitch's VOD track, for example ([how](https://rungebot.app/docs/music/#separate-sound)). While it is on, the overlay without that parameter never plays songs, and while it is off, the one with it stays silent. The token is the same, so regenerating it changes both URLs. The panel shows, live, whether each one is open anywhere (`GET overlay/connections`); its own preview does not count.

When a channel has the page that plays open more than once, only one plays: the one that is visible. The queue is in the database, so it survives a restart; a song that was playing starts again. Every time the server starts, the music of every channel is paused until somebody presses play or writes `!songs play`. The overlay shows no video while the music is paused.

The core asks each provider (`libs/core/src/services/music/providers.ts`) for the songs, and the overlay page plays them (`apps/overlay/src/music.ts`). YouTube is the only one today; another needs its entry in `MUSIC_PROVIDER_IDS` and in the contracts, its `MusicProvider`, and something that plays it.

**Protocol.** The page sends `MUSIC_READY` (with `active`: whether it is visible, as OBS or the browser says) through the overlay's WebSocket, and from then on receives everything it has to do, whole, after every change:

```json
{
  "type": "MUSIC_STATE",
  "song": { "id": 7, "provider": "youtube", "trackId": "dQw4w9WgXcQ", "startSeconds": 0 },
  "paused": false,
  "volume": 50,
  "visible": true,
  "layout": { "x": 1400, "y": 770, "width": 480, "height": 270 }
}
```

It answers with `MUSIC_STARTED` (`id`, `duration`, `live`), `MUSIC_PROGRESS` (`id`, `seconds`), `MUSIC_ENDED`, `MUSIC_ERROR` (`id`, `code`), or `MUSIC_BLOCKED` when the browser does not let it play sound without a click (OBS does).

## Giveaways

In the panel's **Giveaways** page, the broadcaster (or a moderator) says what they give away, chooses a battle, the command to join, who can join, and the language, and opens the sign-up. Everybody who writes the command is in. When the fight starts, all of them go against a boss in the channel's [overlay](#obs-integration), in the same OBS source as the alerts, each one with their Twitch avatar as their face, until one is left.

- **The draw** is the server's: when the fight starts it draws the whole order with `crypto.randomInt`, once, and the battle only shows it. A page that closes or fails changes nothing, and without a battle the giveaway goes on only in the chat.
- **The command to join** follows the rules of a command's alias and works with the same roles. It cannot be one in use (a command of the channel, a built-in, or the music's), and while the giveaway goes on no command can take it. `!commands` includes it during the sign-up. The bot does not answer each person who joins.
- **How long it lasts**: from 1 to 10 minutes until one is left (1 unless it is changed), and then the battle cry, apart. It needs at least 2 people. A rematch lasts a minute, or a few seconds when only one person is left and goes straight to writing, and a giveaway without a battle a few seconds.
- **Nothing tells who wins** before the end: people stand in random places, different in each fight, and the boss also attacks without hitting anybody.
- **Battle cry** (optional): the last one standing has 30, 45, or 60 seconds to write anything, which lands the final blow. If they do not, the boss wins and there is no winner: a **rematch** draws again among the others, who come back stronger, without a new sign-up. The panel can also give the win, or not wait.
- **Alerts and music** wait only while the fight goes on (the battle cry included). During the sign-up, whose background is transparent, and after a defeat, alerts show as always.
- **One at a time** per channel. It is in the database, so it survives a restart: a battle cry that was waiting starts its time again.
- **In the open**: the bot says in the chat who the panel removes from the sign-up (together, when they are several) and that a giveaway was cancelled after the fight began, which also stays as cancelled among the previous ones.
- What the bot says about it is in the language of the giveaway, Spanish or English.

### Battle pages

The battles are web pages of [apps/giveaways](apps/giveaways), published at `https://rungebot.app/giveaways/`. The server reads their catalog (`https://rungebot.app/giveaways/catalog.json`), so a new one shows up in the panel without updating RungeBot. They share a contract, [battle.ts](libs/contracts/src/battle.ts): the overlay opens the page in an iframe and tells it each phase with `postMessage`. [docs/ROADMAP-J.md](docs/ROADMAP-J.md) has it whole, with the rules every battle follows. Each one keeps its top left corner free of anything important, for the streamer's camera.

To add one: a folder in `apps/giveaways` with its `index.html` and its boss, its entry in [catalog.json](apps/giveaways/public/catalog.json), and its thumbnail. The battles must be published before a release of the app that needs them.

## Export and import

The whole configuration of a channel can be stored in one ZIP file: `data.json` with the commands (with their default values), reactions, events, timers, lists, settings, overlay (canvas, triggers, and elements), and [song requests](#song-requests) (settings, commands, and playlist), and `overlay-assets/<sha256>` with the overlay's files. Users, roles, tokens, the overlay URL token, [user variables](#user-variables), the YouTube key, and the queue of songs are never included. VIPs given by the bot are items of the `vips` list, so they are included.

```bash
yarn export <username> [file.zip]            # default file: backup/<username>.zip
yarn import <username> <file>                # add what is missing (.zip, or the .json of older exports)
yarn import:force <username> <file>          # replace the channel's data
```

- **`import`** keeps existing data: settings the channel already changed, commands whose aliases already exist, reactions with a phrase that is already taken, events, timers, lists, and overlay triggers stay as they are. It only adds what is missing, including settings still at their default, missing defaults of existing commands, list items with new keys, and overlay triggers the channel does not have.
- **`import:force`** replaces the channel's settings, commands, defaults, reactions, events, timers, lists (including their items), and overlay triggers with the file, so the database ends equal to the file. A command whose first alias in the file already exists keeps its ID; commands the file does not have are removed with their overlay triggers, so no trigger can end up on another command. The overlay goes back to its default canvas before loading the file. User variables, the overlay URL, and the overlay's file library are kept.
- The music's settings and commands are imported only when the channel never changed its own (or with `import:force`), and the songs its playlist lacks are always added. An imported command never takes a name the music uses.
- Overlay triggers point to commands by their first alias and to files by their SHA-256. The archive is validated before anything is written (each file must match its hash); its files are added to the library first, and the data is imported in one transaction: an invalid file changes nothing. A `.json` with overlay elements that use files can only be imported once those files are in the library.
- Importing for a channel that is not in the database yet asks for a Twitch login to resolve its ID.
- **Restart the bot after an import.**

Exports go by default to the `backup/` folder, which git ignores because it holds channel data, not code. A useful workflow is to change commands from the chat and run `yarn export <username>` to keep a backup.

In the panel, the download button on a row of **Commands**, **Reactions**, **Events**, **Timers**, or **Lists**, or on a saved alert in **Alerts**, exports just that as the same kind of ZIP, with everything it needs to work in another channel: the commands and lists it uses (transitively, list expirations included), the overlay triggers of those commands, an event's own trigger, and the files of the included triggers. A command's trigger brings its command along. Share it with someone else. During import, **Replace existing commands** updates commands with matching aliases and replaces the overlay triggers the file has for them; when it is off, existing commands and triggers stay as they are. Data missing from the file is always kept in the panel import.

When an imported trigger was made on a canvas of another size than the channel's, its elements are fitted: with the same proportions, their layouts and text sizes scale; with other proportions, their layout is dropped, so they take the default one.

File format (every section and field marked optional can be left out):

```json
{
  "settings": { "allowModAdminCommands": false, "aiUrl": "http://localhost:1234/v1" },
  "commands": [
    {
      "aliases": ["!hello", "!hi"],
      "description": "Greets the user",
      "allowedRoles": ["SUBSCRIPTOR", "MOD"],
      "isSubcommand": false,
      "definition": {
        "response": "Hello, @{USER.username}!",
        "argumentSeparator": " ",
        "optionalArguments": ["title"],
        "request": {
          "method": "GET",
          "url": "https://api.example.com/{name}",
          "headers": {},
          "body": {},
          "error": "template sent when the request fails"
        }
      },
      "defaults": [
        { "targetField": "$arguments", "lookupValues": ["void_arguments"], "values": { "name": "default" } }
      ]
    }
  ],
  "reactions": [{ "phrases": ["hello", "hi"], "action": "Hi, {USER.displayName}!", "description": "", "cooldownSeconds": 30 }],
  "events": [{ "sourceType": "eventsub", "eventKey": "onfollow", "action": "Thanks, {DATA.user_name}!", "description": "" }],
  "timers": [{ "name": "hydrate", "intervalMinutes": 60, "action": "Drink water!", "description": "" }],
  "lists": [
    { "name": "tips", "isAvailable": true, "items": [{ "key": "1", "value": "Stay hydrated" }] },
    {
      "name": "vips",
      "isAvailable": true,
      "expireAfterMinutes": 20160,
      "onExpire": "{command=(!vipquitar userid={ITEM.key} / usuario={ITEM.value})}",
      "items": [{ "key": "123", "value": "someone", "timestamp": 1764720000000 }]
    }
  ]
}
```

| Field | Notes |
| --- | --- |
| `settings` | Optional. The [channel settings](#channel-settings) the channel changed; the ones left out use their default. |
| `definition.response` | The only required part of a definition. |
| `definition.request` | Makes it an endpoint command; it runs before `response` is rendered. |
| `allowedRoles` | Optional, default everyone (`["BASIC"]`); `[]` is only the broadcaster. Exports from before `allowedRoles` have `requiredRole`, a single role, imported as that role alone. |
| `isSubcommand` | Optional, default `false`. |
| `defaults` | Optional. `lookupValues` lets several keys share the same values. |
| `reactions[].cooldownSeconds` | Optional, default 30. The wait of the [reaction](#reactions). Exports from before reactions do not have the section. |
| `events[].sourceType` | `eventsub` for Twitch events, `powerup` for channel-point rewards by title. |
| `lists[].expireAfterMinutes`, `lists[].onExpire` | Optional. Expiration of the list's items; `onExpire` requires `expireAfterMinutes`. |
| `music` | Optional. The [song requests](#song-requests): `settings`, `commands` (`{ name, enabled, allowedRoles }`, the changed ones), `disabledShortcuts` (`sr`, `currentsong`), and `playlist` (`{ provider, trackId, title, artist }`). |
| `lists[].items[].timestamp` | Optional. When the item was added, in milliseconds; items without it count as added during the import. Exports always include it, so expirations survive an export and import. |

## Panel

The panel is a web page to manage the bot, served by the server at `http://localhost:<PORT>/` (`yarn start` builds it; without the build the server starts anyway and says to run `yarn build:web`). Log in with Twitch: a new account first chooses its [username in the bot](#panel-api). Then it shows, for each channel the account can manage (see [who](#panel-api)):

- **Add your channel**: logging in to the panel already connects the account's channel (the panel login is the broadcaster login), so the panel only asks for the bot, its own account or another one (Twitch asks to log in as that account), through Twitch's authorization page and back to the panel. A channel whose broadcaster lost their tokens asks to connect it again first. Once both are logged in, the running bot starts the channel without a restart. If a login fails, the panel shows why.
- **Home**: whether the bot runs the channel and whether the stream is live, a form to send a chat message as the bot, and the commands and events the bot runs, live while the page is open (the last 50). While the channel has no bot that can run it (no bot yet, or one whose login stopped working), the broadcaster sees **Finish setup** here, to log in the bot.
- **Commands**: search, create, edit (aliases, response, role, and wait; the arguments its texts name show on their own, with their separator; **Advanced** has subcommand and the optional [request](#endpoint-commands) with its headers and JSON body, and opens by itself when the command uses them), and delete (every alias at once) the stored commands, and the [default values](#default-values) of each one that has arguments or a request. **New command** has ready-made **Twitch presets** in English and Spanish (title, category, clips, followage, VIP, timeouts, polls, raids...): picking one fills in the form, and creating the command also creates the subcommands it calls, unless the channel already has one that does the same, under any name.
- **Reactions**: create, edit, and delete [reactions](#reactions). The editor shows messages that fire the phrases and messages that do not, and the first one starts with a guided greeting.
- **Events**: the action of each [Twitch event](#twitch-events), and of each channel point reward by its title.
- **Timers**: create, edit (not the name), and delete [timers](#timers).
- **Lists**: create and delete [lists](#lists), open or close them, change their expiration and its action, and add, edit, and remove their items (key, value, and any other fields as JSON).
- **Settings → Private variables** (only the broadcaster): the names of the [user variables](#user-variables); set a value (never shown) or delete one.
- **Settings** (only the broadcaster): the [channel settings](#channel-settings). The moderator options save as soon as they change; each AI option (server URL, model, messages it remembers, trigger) saves with its button and, once changed, can go back to its default.
- **Alerts** (only the broadcaster): the [overlay URL](#obs-integration), hidden until **Show**, with **Copy**, and **Regenerate** (after confirming), which gives it a new token and disconnects the overlays that use the old one: update it in OBS. Below it, the canvas size, the file library, and the triggers: pick one, add its elements, place them on the canvas, save, and **Test alert**. Each text, HTML, or URL field has **Variables**: the variables of that trigger written out (`{DATA.user_name}`, `{EVENT.key}`, the command's arguments), with a search, **Insert** (at the cursor), and links to the overlay page of the guide (`/docs/overlay`).
- **Music**: [song requests](#song-requests), with a step-by-step guide. Moderators see the player, the queue, and the playlist; the rest (turning it on, commands, limits, the YouTube key, and the place of the video, on the same canvas as the overlay) is only the broadcaster's.
- **Giveaways**: [giveaways](#giveaways) with a boss fight, with a step-by-step guide: a preview of each battle, the sign-up, the battle live, the battle cry, the rematch, and the winners before.
- **Settings → Export & import** (only the broadcaster): **Download export** saves the channel's [export file](#export-and-import) as `<broadcaster>.zip`, the same one `yarn export` writes. The **Commands** page also downloads one command at a time. **Import** (a `.zip` or `.json`) adds missing data; **Replace existing commands** updates commands with matching aliases. The panel import keeps channel data missing from the file and reports added, replaced, and skipped items.

Moderators do not see the settings (with private variables and export/import) or the overlay.

The menu groups the sections with lines: the chat, what shows on stream, and the bot. The documentation opens from the account menu, and each screen has its **Guide** button.

**Documentation.** `/docs` is a usage guide that needs no session (in English and Spanish): getting started, connecting the channel and the bot (logins, moderators, settings, overlay, export), commands, variables, functions, subcommands, requests, default values, lists, reactions, events, timers, the overlay, built-in commands, and recipes, each with what to create in the panel and how it answers in chat. Every example is checked against the bot by the tests. The menu links to it from every section, and every page has a **Guide** button to its part of it. New commands, events, timers, and list expirations open with a short explanation, an example, and **See variables and functions**; each template field of the editors also has **Variables and functions**: what that field can use, with a search, **Insert** (at the cursor), and a link to its section of the guide; each editor links to its page of the guide too.

The server checks every change with the same rules as the chat and, when it refuses one, the panel shows the chat's message and keeps what was typed. The page keeps one WebSocket open to [`/api/events`](#panel-api): what another tab, the chat's admin commands, or the bot (expired list items) change shows up without reloading.

**Developing the panel.** With the server running (`yarn start` or `yarn dev`), `yarn dev:web` serves it with hot reload (Vite, port 5173) and forwards `/api`, `/events` (both WebSockets), `/auth`, `/overlay`, `/overlay-app`, and `/overlay-assets` to the server on `PORT`. This lets the overlay URL work through the panel's Vite port, including its WebSocket and static files. The Twitch login comes back to the server's own page (the redirect points there): the session cookie also works in Vite's tab, so open it again after logging in.

## Panel API

The server also serves the JSON API the [panel](#panel) uses, on the same `PORT`. Its request and response shapes are the Zod schemas in [`libs/contracts/`](libs/contracts/src/).

**Login.** Open `/auth/twitch/panel` (optionally `?returnTo=/some/path` of this server). Any Twitch account may log in. The panel login is also the broadcaster login: Twitch asks for the broadcaster scopes (`SCOPES_BY_ROLE` in [auth.ts](libs/twitch/src/auth.ts), which include `user:read:moderated_channels`; a login made before a scope was added lacks it until the broadcaster logs in again), the server stores the account's tokens, creates its channel (it still needs a bot), reads which channels that account moderates, and opens a session. An account that is also a bot (of its own channel or another) is sent to Twitch a second time for the scopes of every role, so storing its tokens never takes a scope away from its bot (when Twitch already has them authorized, that second page passes on its own). A browser that already has a session goes straight to `returnTo` without Twitch. The session is kept in an `HttpOnly`, `SameSite=Strict` cookie. Sessions are stored in the database (only a hash of the cookie's ID), so restarting the server keeps them. A session lasts as long as it is used: it ends after 400 days without use (the most a browser keeps a cookie; using the panel moves that forward and sends the cookie again, at most once a day), on logout, or when the account's stored tokens no longer work (the account disconnected the app or changed its password). Every hour the session reads again, with the account's tokens, which channels it moderates; if Twitch does not answer, it keeps the channels it had. `GET /api/session` returns the account and manageable channels with stable random UUIDs as their public `id`s, plus the Twitch identity, username, channel `access`, bot login, and `ready` state. These UUIDs appear in dashboard URLs and panel API requests; sequential database IDs stay inside the server. `POST /api/session/logout` ends the session. `POST /api/session/disconnect` [disconnects the account](#pausing-channels) from the bot and ends all its sessions.

**Accounts.** Everyone who logs in to the panel gets an account in the bot. Each account has a username in the bot, apart from its Twitch login: a new account (from the panel or from `yarn channel:add`) starts with a generic one (`user_` and 8 hex digits) and `GET /api/session` answers `usernameChosen: false` until the person changes it with `PUT /api/session/username` (`{ "username": "..." }`: 3 to 25 letters, numbers, or underscores, stored in lowercase, not taken by another account). Logging in again only updates the Twitch login, never the chosen username. Accounts from before this existed keep their Twitch login as their username.

**Who can manage a channel.** Its broadcaster, always. Its Twitch moderators only when the channel sets [`allowModPanel`](#channel-settings) to `true`; they can manage commands, reactions, events, timers, and lists, see the bot's status, and send chat messages, but not settings, variables, the overlay, or export/import. A route without a session answers `401`; a channel the session cannot manage (or that does not exist) answers `403`. Requests that change something from a page of another site (an `Origin` that is not this server) answer `403`.

Every route below is under `/api/channels/<channelId>`, where `<channelId>` is the channel's public UUID from `GET /api/session`. Numeric database IDs are not accepted. Validation errors answer `400` with the same messages as the chat.

| Route | Who | What |
| --- | --- | --- |
| `GET /commands`, `GET /commands/<alias>` | broadcaster, mods | The stored commands, subcommands included. Each `definition` carries its `argumentSeparator`: `/` when none is stored. |
| `POST /commands` | broadcaster, mods | Creates a command: `{ aliases, definition: { response, argumentSeparator?, optionalArguments?, request? }, description?, allowedRoles?, isSubcommand? }`. An `argumentSeparator` of `/` is the default and is not stored. |
| `PUT /commands/<alias>` | broadcaster, mods | Replaces the whole command, with the body of `POST` (aliases included); its default values stay. |
| `PATCH /commands/<alias>` | broadcaster, mods | Changes its `description`. |
| `DELETE /commands/<alias>` | broadcaster, mods | Removes one alias; the command goes with its last one. |
| `GET /commands/<alias>/defaults`, `PUT /commands/<alias>/defaults`, `DELETE /commands/<alias>/defaults?targetField=&lookupValue=` | broadcaster, mods | [Default values](#default-values): `{ targetField, lookupValue, values }`, where `targetField` is `$result`, `$arguments`, or a body field. |
| `GET /reactions`, `POST /reactions`, `PUT /reactions/<id>`, `DELETE /reactions/<id>` | broadcaster, mods | [Reactions](#reactions): `{ phrases, action, description?, cooldownSeconds? }`. `PUT` replaces the whole reaction. |
| `GET /events`, `PUT /events/<eventsub\|powerup>/<key>`, `DELETE /events/<source>/<key>` | broadcaster, mods | [Twitch events](#twitch-events): `{ action, description? }`. |
| `GET /timers`, `PUT /timers/<name>`, `DELETE /timers/<name>` | broadcaster, mods | [Timers](#timers): `{ intervalMinutes, action, description? }`. A running bot reschedules them at once. |
| `GET /lists`, `PUT /lists/<name>`, `DELETE /lists/<name>` | broadcaster, mods | [Lists](#lists): `GET` gives each list with `isAvailable`, `expiration` (`{ minutes, action }` or `null`), and its items; `PUT` creates the list or changes `{ initialItem?, expiration?: { minutes, action? } \| null }`. |
| `POST /lists/<name>/items`, `PATCH /lists/<name>/items/<key>`, `DELETE /lists/<name>/items/<key>` | broadcaster, mods | Items: `{ item }` (`409` when its key is already there), `{ changes }`. |
| `POST /lists/<name>/clean`, `PUT /lists/<name>/availability` | broadcaster, mods | Removes every item; opens or closes the list (`{ available }`). |
| `GET /status` | broadcaster, mods | `{ running, online, paused }`: whether the bot runs the channel, whether the stream is live, and why it is [paused](#pausing-channels) (`manual`, `inactive`, or `null`). |
| `POST /status/pause`, `POST /status/resume` | broadcaster | [Pauses](#pausing-channels) the bot in the channel, or resumes it; both answer the new status. |
| `POST /messages` | broadcaster, mods | The bot says `{ text }` in the chat (`503` when the bot does not run the channel). |
| `GET /variables`, `PUT /variables/<NAME>`, `DELETE /variables/<NAME>` | broadcaster | [User variables](#user-variables): only names are listed; `PUT` takes `{ value }`. |
| `GET /settings`, `PUT /settings/<key>`, `DELETE /settings/<key>` | broadcaster | [Settings](#channel-settings): `{ settings, stored }`; `PUT` takes `{ value }` of the setting's type; `DELETE` puts the default back. The bot uses them at once. |
| `GET /overlay`, `POST /overlay/token` | broadcaster | The [overlay URL](#obs-integration); `POST` replaces its token, and the overlays with the old one disconnect at once. |
| `GET /overlay/connections` | broadcaster | Whether the overlay is open anywhere, and the music's source (`null` while it has none of its own). |
| `GET /overlay/settings`, `PUT /overlay/settings` | broadcaster | Overlay canvas size; defaults to 1920×1080. |
| `GET /overlay/catalog` | broadcaster | Lists available triggers (built-in/channel commands, supported Twitch events, and channel rewards) together with their configured elements, if any. |
| `PUT /overlay/triggers`, `POST /overlay/triggers/remove` | broadcaster | Saves or removes a trigger configuration. A trigger has ordered, independent elements of type media, text, HTML/CSS/JS, or HTTPS iframe; each defaults to 10 seconds. A media element can use one library file. A trigger may have a cooldown (`cooldownSeconds`, up to a day): after an alert, it sends no other for that long, whoever fires it; the command or event still runs. With `queued`, its alerts wait for the other queued ones (up to 20) instead of showing at once. |
| `GET /overlay/assets`, `POST /overlay/assets`, `DELETE /overlay/assets/<assetId>` | broadcaster | Lists, uploads, and deletes assets. Uploads use a raw body with MIME type and `X-File-Name`; each file is limited to 50 MB, and each channel to 500 files / 250 MB total. |
| `GET /music` | broadcaster, mods | [Song requests](#song-requests): `settings`, `commands`, `shortcuts` (`taken`: a command has its name), `nameTaken`, `providers` (`{ id, hasKey }`), `queue` (the first one plays), and `playerConnected`. |
| `PUT /music/settings`, `PUT /music/commands/<name>`, `PUT /music/shortcuts/<name>` | broadcaster | Only the settings that change; `{ enabled, allowedRoles }`; `{ enabled }`. |
| `PUT /music/providers/<provider>/key`, `DELETE /music/providers/<provider>/key` | broadcaster | The key to search by name (`{ key }`). It is never sent back. |
| `POST /music/player` | broadcaster, mods | `{ action }`: `play`, `pause`, `skip`, or `volume` with its `volume`. |
| `POST /music/queue`, `DELETE /music/queue/<id>`, `POST /music/queue/<id>/promote`, `DELETE /music/queue` | broadcaster, mods | Adds `{ song }` (a link or a name) without the limits of the chat, removes a song, makes it the next one, or removes every song that waits. |
| `GET /music/playlist`, `POST /music/playlist`, `DELETE /music/playlist/<id>`, `DELETE /music/playlist` | broadcaster, mods | The playlist; the last one empties it. |
| `PUT /music/listen` | broadcaster | `{ on }`: the music sounds in RungeBot instead of the overlay. Answers `{ url }`, the only page that plays it, or null when it is turned off; refused while the channel is live. |
| `POST /music/playlist/import` | broadcaster, mods | Adds many songs by ID, `{ provider, trackIds }` (up to 500), and answers how many were `added`, `repeated`, `unplayable`, `noRoom`, and `failed` (YouTube stopped answering). `{ provider, playlistId }` makes the server read a playlist of YouTube, and `{ spotifyPlaylistId }` one of Spotify. |
| `GET /giveaways` | broadcaster, mods | [Giveaways](#giveaways): `current` (its settings, `phase`, `count`, the last people, the finalist, `secondsLeft`, and the `stage` the overlay shows), `last` (the settings of the last one), `past`, and `overlayConnected`. |
| `GET /giveaways/battles` | broadcaster, mods | The battles of the [catalog](#battle-pages), and `failed` when it could not be read. |
| `POST /giveaways` | broadcaster, mods | Opens one: `{ prize, command, allowedRoles, language, battleId, crySeconds, durationSeconds }`. `battleId: null` does it only in the chat; `crySeconds: 0` is without the battle cry. |
| `POST /giveaways/current` | broadcaster, mods | `{ action }`: `close`, `reopen`, `fight`, `win`, `lose`, `rematch`, `finish`, `cancel` (after the draw the bot says it in the chat, and it stays in `past` with `cancelled`), or `again` with its new `prize`. |
| `DELETE /giveaways/current/people/<id>` | broadcaster, mods | Removes somebody during the sign-up. |
| `POST /giveaways/test` | broadcaster, mods | Plays a battle of made-up people in the open overlays: `{ battleId, language }`. |
| `GET /export`, `POST /import` | broadcaster | The [export file](#export-and-import); `POST` takes `{ data, force?, replaceCommands? }` and answers, per part, `{ added, skipped }` (plus `replaced` for commands when requested). JSON bodies may be up to 5 MB. |

**Live events.** A WebSocket at `/api/events`, with the session cookie, receives JSON messages about the channels the session can manage: `channel.changed` (`resource`: what changed, through the API or, for commands, events, timers, lists, and settings, from the chat or by an expired list item), `channel.status` (the bot started, stopped, paused, or resumed the channel), and `command.executed` (a command or event action ran, with secrets redacted as in the overlay).

**Overlay configuration.** The bearer token is stored in `overlay`, directly associated with `user.id` (the internal `channel.id`). Stored rules are `overlay_trigger` rows and their ordered `overlay_element` rows. The public read-only config is `GET /overlay/<token>/config`; referenced files use random UUID paths at `/overlay-assets/<uuid>`. Overlay WebSocket messages include configured trigger keys in `value.overlayTriggers`; `OVERLAY_CONFIG_CHANGED` tells connected overlays to reload their config. Uploaded media files live under `DATA_DIR/overlay-assets`, outside SQLite. Each media element has at most one `asset_id`; deleting a referenced file is rejected until it is detached. HTML/CSS/JS is edited and stored in the element config, not uploaded. External iframe URLs must use HTTPS.

**Adding channels.** `GET /auth/twitch/login?role=broadcaster&username=<login>` and `?role=bot&username=<bot>&channel=<broadcaster>` log in the accounts of a channel. With `returnTo` (a path of this server) the browser comes back there after Twitch; when the login failed, with `loginError=<reason>` added. The account logins (`/auth/twitch/login`, `/auth/twitch/logins`) answer requests from this machine, or from a panel session of that same broadcaster (their own account, or the bot of their channel).

With `SERVER_MODE=api` there is no bot in the process: `GET /status` says it does not run, `POST /messages` answers `503`, and timer changes and pauses apply when the bot restarts.

## Security notes

- Keep `.env`, `database.db`, and the `backup/` folder out of public repositories.
- Use variables such as `{TWITCH_USER_ACCESS_TOKEN}` or a [user variable](#user-variables) instead of writing secrets in commands; secret values are hidden from logs and overlay events.
- `yarn variable:set` receives the value as a command-line argument, so it may stay in your shell history.
- **Be careful when a command open to viewers passes their input to an admin command.** For example, `!addcommand !delete / {command=(!removecommand !{name})}` would let any viewer remove any command. Keep such commands for moderators or the broadcaster, or call admin commands only with fixed arguments.
- `!allowmodsadmincommands on` gives every moderator full control over the bot's configuration.
- `allowModPanel` lets every Twitch moderator of the channel change its commands, reactions, events, timers, and lists from the panel, and send chat messages as the bot.

## Telemetry

RungeBot sends anonymous usage statistics and error reports to [PostHog](https://posthog.com) (PostHog Cloud, EU region), so the project knows how many installations and channels use it, which features they use, and what fails. The [privacy policy](https://rungebot.app/privacy/) lists what is sent; in short:

- **Nothing is sent** without `TELEMETRY_KEY` (a clone of the repository has none), with `TELEMETRY=off`, or until some account accepted the terms of use in the panel, which announces the statistics.
- **Identities are random**: one UUID per installation (`installation` table) and one per account (`user.telemetry_id`), never derived from Twitch and never shown in the panel. Channel events carry their `platform` (`twitch`).
- **Never sent**: Twitch names or IDs, chat messages, the text of commands, reactions, events, timers, and lists, variables, tokens, endpoint or overlay URLs, files, or IP addresses (the PostHog project discards them). Error messages, stack frames, and source lines go through a redactor ([telemetryRedaction.ts](libs/contracts/src/telemetryRedaction.ts)) that removes credentials, URLs of unknown hosts, overlay routes, the system user in paths, emails, channels, mentions, long tokens, and the logins and usernames of the installation's accounts.
- **Switches**: `TELEMETRY=off` for a whole server; each account turns off the statistics of its channel in the panel settings (`user.share_stats`), and the desktop app has its own switch in Settings.
- **The startup log says it**: with `TELEMETRY_KEY` set and `TELEMETRY` on, the server logs at startup whether it sends (or will once an account accepts) and how to turn it off.

**Errors** ([posthogTelemetry.ts](apps/server/src/services/posthogTelemetry.ts), [desktopTelemetry.ts](apps/desktop/src/desktopTelemetry.ts)): the server sends uncaught exceptions and unhandled rejections (then exits with code 1, as Node does), a failed startup with its reason, a channel that could not start (without its name), and a count of expired logins (without the account); the desktop app's main process sends its own uncaught exceptions, a server that could not start or stopped unexpectedly, and failed updates. A taken port is not an error: the desktop app counts it as `port_in_use`, with whether another RungeBot or another program (never which) had it. The same error is sent once an hour at most. The main process has no database: it sends only while the last status the server gave (kept in `telemetry.json` in its data folder) says an account accepted. Release builds inject chunk IDs into the bundles and upload their source maps to PostHog ([scripts/sourcemaps.mjs](scripts/sourcemaps.mjs), `release.yml` with the secret `POSTHOG_PERSONAL_API_KEY` and the variable `POSTHOG_PROJECT_ID`), so stacks read as the original TypeScript.

**Usage** ([usageStats.ts](apps/server/src/services/usageStats.ts)): at startup the server sends `app_started` (version, mode, system, the desktop app's package: setup, portable, or development, and how many channels run). Each channel counts, in memory and every 10 minutes in `telemetry_counter` (so closing the app loses nothing), the chat commands, Twitch events, and other runs (timers, actions) that ran, the overlay alerts shown, the hourly checks that found it live, and of the music, the songs and playlists added by where they came from, the ones that could not be read, and the times it was heard in RungeBot: counts only, never what ran nor which songs. Once a day (the first one at the first start) it sends the installation's `heartbeat` (how many channels, ready, paused manually or for inactivity, with AI, sharing) and a `channel_heartbeat` per channel whose account shares statistics: its random ID, `platform`, how many commands, events, timers, lists, variables, overlay triggers, elements, and files it has, whether its bot is its own or shared, and the day's counters. Then the counters start again; those of accounts that do not share never leave the installation.

**Acceptance and switches**: every account accepts the terms and the privacy policy the first time it opens the panel, and again when `LEGAL_VERSION` changes, with the statistics switch beside them (`PUT /api/session/terms`). Its switch stays in Settings (Privacy) and in About (`PUT /api/session/share-stats`; turning it off sends `stats_disabled` once). The desktop app's Settings has the installation's switch, kept in `preferences.json`: off, the server restarts with `TELEMETRY=off` and the main process stops sending.

**Panel and overlay** ([apps/web/src/telemetry/](apps/web/src/telemetry/)): `GET /api/session/telemetry` tells the panel whether it sends (the installation sends, and the account accepted and shares). Only then the panel loads posthog-js, with autocapture, session replay, heatmaps, page views, exception autocapture, feature flags, surveys, and external scripts off, `persistence: 'memory'` (no cookie, no storage), and a `before_send` that drops the address, title, referrer, and person properties and redacts errors. It sends `page_viewed` (the route's pattern, such as `/channels/$channelId/commands/$alias`, and the language), `panel_action` for each write (`commands/:id/defaults` with its method: names and IDs never go), its uncaught errors and broken pages, and the steps of a new channel, as counts and preset IDs only: `first_run_pack_shown`/`completed`/`skipped`/`obs_copied` (how many commands, events, and alerts were added), `home_idea_added` (kind and preset), `bot_notice_clicked`, `bot_own_account_chosen`, `bot_separate_login_started`, `bot_signup_opened`, and `device_login_link_copied`. A prompt that opens at once reports itself when posthog-js has loaded (`usePanelTelemetryActive`). The overlay page loads no SDK: it posts its errors (at most 5 per load) to `POST /overlay/<token>/errors`, and the server reports them, without the token and redacted, once every 10 seconds per overlay, only when the channel shares.

The terms and the privacy policy live in the landing ([apps/landing/src/i18n/](apps/landing/src/i18n/)) with one version, `LEGAL_VERSION` in [aboutInfo.ts](apps/web/src/about/aboutInfo.ts) (the date of their last change, which each page shows as "Last updated"). The Windows installer's license page is generated from them ([scripts/installer-license.mjs](scripts/installer-license.mjs)); the build fails when a page's date and `LEGAL_VERSION` disagree. Each account stores the version it accepted in `user.terms_accepted_version`.

**The landing** measures nothing itself and sets no cookie: Cloudflare Web Analytics counts its visits (page, referrer, country, browser, and system, without cookies or IP addresses; [analytics.mjs](apps/landing/analytics.mjs) adds its script to the landing and its guide only when the build has `CLOUDFLARE_ANALYTICS_TOKEN`), and the downloads come from GitHub's count per release file (`yarn downloads`, [release-downloads.mjs](scripts/release-downloads.mjs)).

## Database

All data is stored in `database.db` (SQLite), in the project folder or in [`DATA_DIR`](#twitch-and-authentication). The schema is built by versioned migrations in [`libs/db/src/migrations/`](libs/db/src/migrations/), applied at startup and by every script that opens the database (except `yarn backup`). Migration `009_public_user_id` adds a unique public UUID to each user and backfills existing accounts. New accounts get a UUID when created; the database enforces that it is present. The numeric `user.id` remains the internal primary and foreign key, while `user.public_id` is the ID returned to the panel and used in its routes and API. Before applying pending migrations to a database that has data, the bot writes a copy to `backup/database-<date>-<time>-pre-migration.db`. Each migration runs in a transaction; if one fails, its changes are rolled back and the error names that copy. A database from before migrations is recognized when its schema matches the first migration; otherwise the bot stops without changing it. Stop the bot before running a new version of a script on the same database: the running bot does not reload the schema.

Run `yarn backup` to keep a full copy of the database in `backup/`. A backup holds the encrypted tokens and user variables of every channel, so it can only be read with the same `ENCRYPTION_KEY`: keep that key with it.

```mermaid
erDiagram
    user ||--o{ chat_command_alias : owns
    chat_command_value ||--o{ chat_command_alias : exposed_as
    chat_command_value ||--o{ chat_command_default_value : has_defaults
    chat_command_value ||--o{ chat_command_role : allowed_roles
    chat_permission_role ||--o{ chat_command_role : allows
    chat_permission_role ||--o{ chat_permission_role_alias : named_by
    chat_permission_role ||--o{ chat_builtin_command_permission : required_by
    user ||--o| chat_channel_settings : configures
    user ||--o| channel_state : runs
    user ||--o| overlay : owns_overlay
    overlay ||--o{ overlay_trigger : configures
    overlay ||--o{ overlay_asset : owns_files
    overlay_trigger ||--o{ overlay_element : runs
    chat_command_value |o--o{ overlay_trigger : fires
    overlay_asset |o--o{ overlay_element : attached_to
    user ||--o{ user_variable : defines
    user ||--o{ chat_reaction : reacts_with
    chat_reaction ||--|{ chat_reaction_phrase : fired_by
    user ||--o{ chat_reaction_phrase : owns
    user ||--o{ chat_event : configures
    user ||--o{ chat_timer : schedules
    user ||--o{ chat_list : owns
    chat_list ||--o{ chat_list_item : contains
    user ||--o| oauth_tokens : authenticates
    user ||--o| bot : chats_as
    user ||--o{ panel_session : logs_in
    user ||--o{ telemetry_counter : counts
    user ||--o| music_settings : plays_with
    user ||--o{ music_provider_key : searches_with
    user ||--o{ music_command : changes
    user ||--o{ music_queue_item : queues
    user ||--o{ music_playlist_item : saves
    user ||--o{ giveaway : gives
    giveaway ||--o{ giveaway_entry : joined_by
    user ||--o| stream_summary : last_stream
    user ||--o{ stream_summary_viewer : counts
    user ||--o{ stream_summary_history : past_streams
    user ||--o{ discord_channel : posts_to
    user ||--o| discord_settings : posts_on_its_own
    music_command ||--o{ music_command_role : allows
    chat_permission_role ||--o{ music_command_role : granted_in
    music_settings ||--o{ music_exempt_role : exempts
    chat_permission_role ||--o{ music_exempt_role : exempt_in
    bot |o--o{ chat_channel_settings : chats_in

    bot {
        int id PK
        int user_id FK, UK
    }
    chat_builtin_command_permission {
        string alias PK
        int required_role_id FK
    }
    channel_state {
        int user_id PK, FK
        int last_active_at
        int paused_at "nullable"
        string pause_reason "nullable: manual, inactive"
    }
    chat_channel_settings {
        int user_id PK, FK
        int bot_id FK "nullable"
        boolean allow_mod_admin_commands "nullable"
        string ai_url "nullable"
        int ai_helper_enabled "nullable"
        string ai_model "nullable"
        int ai_memory_messages "nullable"
        string ai_trigger "nullable"
        boolean allow_mod_panel "nullable"
    }
    chat_command_alias {
        int user_id PK, FK
        string alias PK
        int chat_command_value_id FK
    }
    chat_command_default_value {
        int chat_command_value_id PK, FK
        string lookup_value PK
        string target_field PK
        string values_json "JSON"
    }
    chat_command_role {
        int chat_command_value_id PK, FK
        int role_id PK, FK
    }
    chat_command_value {
        int id PK
        string value "definition JSON"
        string description
        boolean is_subcommand "default false"
        integer counter
    }
    chat_event {
        int user_id PK, FK
        string source_type PK "eventsub | powerup"
        string event_key PK
        string action
        string description "default empty"
        string discord "nullable: JSON"
    }
    chat_list {
        int id PK
        int user_id FK "UK with name"
        string name "UK with user_id, lowercase a-z0-9_"
        boolean is_available "default true"
        int created_at
        int expire_after_minutes "nullable"
        string on_expire_action "nullable"
    }
    chat_list_item {
        int id PK
        int list_id FK "UK with position"
        int position "UK with list_id"
        string data_json "JSON"
        int created_at
    }
    chat_permission_role {
        int id PK
        string role_key UK
        string description
        int sort_order UK
    }
    chat_permission_role_alias {
        string alias PK
        int role_id FK
    }
    chat_reaction {
        int id PK
        int user_id FK
        string action
        string description "default empty"
        int cooldown_seconds "5 to 86400, default 30"
    }
    chat_reaction_phrase {
        int user_id PK, FK
        string phrase PK "lowercase"
        int chat_reaction_id FK
        int position
    }
    chat_timer {
        int user_id PK, FK
        string name PK
        int interval_minutes "1 to 1440"
        int min_chat_lines "default 0"
        string action
        string description "default empty"
    }
    installation {
        int id PK "always 1"
        string telemetry_id "random"
        int created_at
        int last_heartbeat_at "nullable"
    }
    oauth_tokens {
        int user_id PK, FK
        string access_token "encrypted"
        string refresh_token "encrypted"
    }
    overlay {
        int id PK
        int user_id FK, UK
        string token UK "secret of the overlay URL"
        int width "default 1920"
        int height "default 1080"
        int used "1 once a page of the overlay connected"
    }
    overlay_asset {
        int id PK
        int overlay_id FK "UK with sha256"
        string storage_key UK "file name on disk"
        string sha256 "UK with overlay_id"
        string original_name
        string media_type
        int size_bytes
        int created_at
    }
    overlay_element {
        int id PK
        int overlay_trigger_id FK "UK with position"
        int position "UK with overlay_trigger_id"
        string type "media | text | html | iframe"
        int duration_seconds "default 10"
        int delay_seconds "default 0"
        string config_json "default {}; layout and type settings"
        int asset_id FK "nullable; media elements"
    }
    overlay_trigger {
        int id PK
        int overlay_id FK "one trigger per command, built-in, or event"
        string source_type "command | builtin | eventsub | powerup"
        int chat_command_value_id FK "nullable; command triggers"
        string builtin_command "nullable; builtin triggers"
        string event_key "nullable; eventsub and powerup triggers"
        boolean enabled "default true"
        int cooldown_seconds "nullable; seconds without another alert"
        boolean queued "nullable; its alerts wait their turn"
    }
    panel_session {
        string id_hash PK "SHA-256 of the cookie"
        int user_id FK
        string moderated_twitch_ids "JSON"
        int moderation_checked_at
        int last_seen_at
        int expires_at
    }
    telemetry_counter {
        int user_id PK, FK
        string name PK
        int count "since the last heartbeat"
    }
    user {
        int id PK
        string twitch_id UK
        string username UK "name in the bot"
        string twitch_username UK "Twitch login"
        boolean username_chosen "default true"
        string public_id UK "nullable; random; panel URLs"
        string telemetry_id UK "random; telemetry only"
        string terms_accepted_version "nullable: date of the accepted terms"
        boolean share_stats "default true"
    }
    user_variable {
        int user_id PK, FK
        string name PK
        string value "encrypted"
    }
    music_settings {
        int user_id PK, FK
        boolean enabled "default false"
        boolean video_visible "default true"
        int x "default 1400"
        int y "default 770"
        int width "200 or more, default 480"
        int height "200 or more, default 270"
        int volume "0 to 100, default 50"
        boolean paused "default false"
        int queue_limit "1 to 100, default 20"
        int user_limit "1 to 100, default 3"
        int max_duration_seconds "nullable: any length"
        boolean playlist_enabled "default true"
        boolean playlist_only "default false"
        boolean separate_source "default false"
        int cooldown_seconds "0 to 86400, default 1"
    }
    music_exempt_role {
        int user_id PK, FK
        int role_id PK, FK
    }
    music_provider_key {
        int user_id PK, FK
        string provider PK "youtube"
        string api_key "encrypted"
    }
    music_command {
        int user_id PK, FK
        string command PK "request, skip... or sr, currentsong"
        boolean enabled "default true"
    }
    music_command_role {
        int user_id PK, FK
        string command PK, FK
        int role_id PK, FK
    }
    music_queue_item {
        int id PK "never used twice"
        int user_id FK
        int position "0 plays"
        string provider
        string track_id
        string title
        string artist
        string requester_twitch_id "nullable"
        string requester_name "nullable: from the playlist"
        int created_at "milliseconds"
    }
    music_playlist_item {
        int id PK
        int user_id FK
        int position
        string provider
        string track_id "unique per channel and provider"
        string title
        string artist
    }
    giveaway {
        int id PK
        int user_id FK "one not finished per channel"
        string prize
        string command "without !"
        string allowed_roles "JSON"
        string language "es or en"
        string battle_id "nullable: only in the chat"
        string battle_url "nullable"
        int cry_seconds "0 to 600; 0: without the battle cry"
        int duration_seconds "of the fight, as it was chosen"
        string phase "open, closed, fight, cry, won, or lost"
        int phase_at "milliseconds"
        int fought_at "milliseconds"
        int round "0, then one more per rematch"
        int fight_seconds "of the last fight: a rematch lasts a minute"
        int finalist_id "nullable"
        int fallen_id "nullable: who did not write"
        string cry "nullable: what the finalist wrote"
        string winner_name "nullable"
        int people
        int created_at "milliseconds"
        int ended_at "nullable, milliseconds"
    }
    giveaway_entry {
        int id PK
        int giveaway_id FK
        string twitch_id "unique per giveaway"
        string name
        string color "nullable: in the chat"
        string avatar_url "nullable"
        int place "nullable; drawn when the fight starts"
        boolean fallen "out of the rematches"
        int joined_at "milliseconds"
    }
    stream_summary {
        int user_id PK, FK
        int started_at "milliseconds"
        int twitch_started_at "milliseconds"
        int seen_at "milliseconds"
        int ended_at "nullable: it goes on"
        int followers
        int subs
        int raids
        int top_raid_viewers
        string top_raid_id "nullable"
        string top_raid_name "nullable"
    }
    stream_summary_history {
        int user_id PK, FK
        int started_at PK "milliseconds"
        string data_json "the summary of that stream"
    }
    stream_summary_viewer {
        int user_id PK, FK
        string twitch_id PK
        string name
        int messages
        int songs
    }
    discord_channel {
        int id PK
        int user_id FK
        string name
        string webhook "encrypted"
    }
    discord_settings {
        int user_id PK, FK
        boolean share_summary
        int shared_stream "nullable"
        string language "nullable"
        int summary_channel "nullable"
        boolean share_winners
        boolean share_quiet
        string winner_message "nullable"
        string summary_message "nullable"
        int winner_channel "nullable"
    }
```

- `user` stores the Twitch accounts: broadcasters and bots. Every per-channel table points to `user.id` (the internal id), not to the Twitch id. `username` is the account name in the bot and `twitch_username` the Twitch login linked to it; both hold the same value for now. Usernames are compared without case.
- A command (`chat_command_value`) stores its definition as JSON and can have several aliases. Each alias belongs to a channel: `(user_id, alias)` is unique. Default values point to the command, not to an alias.
- Permission roles (`chat_permission_*`) are global and are loaded at startup from [`data/command-permissions.json`](data/command-permissions.json). `chat_command_role` lists the roles that can run each command (none: only the broadcaster).
- `chat_channel_settings` has one row per channel, created when the broadcaster logs in. `bot_id` is the bot that chats in the channel (empty until the bot logs in). The other columns are the [channel settings](#channel-settings), changed from the chat (`!allowmodsadmincommands`) or with `yarn channel:config`; they are empty until changed, and empty means the default.
- `overlay` has at most one row per broadcaster user and owns the random URL token and canvas dimensions. Each `overlay_trigger` identifies a command (by `chat_command_value_id`, `ON DELETE CASCADE`: removing the command removes its trigger, and a reused ID inherits nothing), a built-in command, a Twitch event, or a channel reward, and owns ordered `overlay_element` rows. Each element is independent; a media element may reference one library file through `asset_id`, while type-specific settings such as layout, volume, rich text (`content` lines of text and variable pieces, plus a `style`), and HTML/CSS/JS live in `config_json`. Files are stored under `DATA_DIR/overlay-assets` with their metadata in SQLite, deduplicated by SHA-256 per channel.
- The `music_*` tables hold the [song requests](#song-requests). A channel without rows has the music off and every default; `music_command` only has the commands and shortcuts the channel changed. A song is its `provider` plus its `track_id` there.
- `giveaway` has the [giveaways](#giveaways) of each channel, with one that is not finished at most. The people of a finished one (`giveaway_entry`) are removed when the next opens; the winner's name stays in its row. They are not part of the export.
- `stream_summary` and `stream_summary_viewer` count the current or last stream of each channel, for the summary image the panel offers when it ends: how much each one wrote and how many songs they asked for, never what they wrote, and the new followers, subs, and raids. `stream_summary_history` keeps the summaries of the 29 streams before it. They are not part of the export.
- `discord_channel` has the Discord channels each channel posts in (their webhook, encrypted; never exported) and `discord_settings` what is posted on its own: the stream summary and the giveaway winners.
- `user_variable` stores each channel's user variables: uppercase names and values encrypted with `ENCRYPTION_KEY`.
- A reaction (`chat_reaction`) has one or more phrases (`chat_reaction_phrase`), in the order they were written. A phrase is unique per channel, `(user_id, phrase)`, so a message never has two reactions for the same words; removing a reaction removes its phrases.
- Events are unique per `(user_id, source_type, event_key)` and timers per `(user_id, name)`.
- Lists belong to a channel; `(user_id, name)` is unique, and removing a list removes its items. An item's `created_at` (milliseconds) is exposed to templates as its `timestamp` field.
- A `bot` is a `user` that chats for channels. One bot can serve several channels, and each channel has one bot. A bot still assigned to a channel cannot be removed. For now the bot must be a different Twitch account than the broadcaster.
- Every account's tokens, broadcaster or bot, are stored in `oauth_tokens`.
- Tokens, user variables, and the keys of the music providers are encrypted with `ENCRYPTION_KEY` (AES-256-GCM). Each value has its own random IV and is stored as `v1:<iv>:<auth tag>:<ciphertext>`. A value that was changed, or that was encrypted with another key, fails to decrypt.
- Removing a `user` row removes everything that channel owns (`ON DELETE CASCADE`).

## Project structure

```text
data/
  command-permissions.json      Roles, their names, and the role of the info and admin commands
backup/                         Database backups and exported channel data (generated, ignored by git; inside DATA_DIR when set)
scripts/
  run-vitest.mjs                Test runner wrapper used by the test scripts
libs/                           Libraries (Yarn workspaces, imported as @runge-bot/<name>)
  core/src/                     The core, without I/O: transport-free types and storage ports (domain/), use cases (useCases/), command dispatcher, built-in commands and event handlers (actions/), command names, descriptions, and template variables (configuration/), template engine and endpoint requests, timers, list expiration, AI assistant (services/), logger and text helpers (utils/)
  config/src/                   Deploy configuration from .env, validated once (appConfig.ts), and the data and asset paths (paths.ts)
  db/src/                       SQLite connection (database.ts), migrations, encryption, and the repositories (repositories.ts) for data access, export/import, and user variables
  contracts/src/                Zod schemas and types of the panel API and its events, shared with the front, and of the messages between the embedded server and its parent process (only Zod)
  twitch/src/                   Twitch tokens (auth.ts), logins (loginFlow.ts, loginPages.ts, panelLogin.ts), chat connection, EventSub, stream status
apps/                           Programs that wire the libraries together
  server/src/
    runServer.ts                runServer(): configuration, log file, database, permissions, startApplication(); stop() closes it all once. Startup failures are a ServerStartError with a reason (config, port-in-use, database, unknown)
    start.ts                    Command line entry point (yarn start): runServer() and shutdown on SIGTERM/SIGINT
    embedded.ts                 Entry point as a child process (the desktop app): runServer(), then ready/failed/stopped messages to the parent (contracts/serverProcess.ts)
    index.ts                    startApplication(): command runtime, then the Nest app of SERVER_MODE, listening on PORT
    modules/                    Nest modules: BotModule (the bot supervisor and BotControl), ApiModule (/health, the Twitch logins, the panel session and API under api/channels/, the panel events WebSocket, the overlay pages, the overlay events WebSocket), and the shared providers (repositories, token store, overlay events, event bus)
    runtime/                    Bot supervisor (every ready channel, one chat connection per bot) and the channel runtime (message handling, timers, list expiration, EventSub, and AI state of one channel)
    services/                   Channel contexts from the database, the HTTP client for command requests, the WebSocket that sends each channel's events to its overlays, and the in-memory event bus of the panel
  overlay/                      The overlay page (plain TypeScript and Tailwind, Vite): connects to /events/<token>, loads the config, and plays the elements. Built into overlay/dist/, served at /overlay/<token>
  cli/src/                      CLI scripts (channel:add, channel:config, overlay:url, export, import, backup, variables, chat-text, deleteUserTokens)
  giveaways/                    The battle pages of the giveaways (plain JavaScript and Canvas, Vite): engine/ (what all share), a folder per battle, and public/ (the catalog and the thumbnails). Published at rungebot.app/giveaways/
  alerts/                       The pages for alerts, plain files: alert/ and clipviewer/. Published at rungebot.app/alert/ and rungebot.app/clipviewer/
  web/                          The panel (React, Vite, TanStack Query and Router): aiHelper/ (the AI helper's button and chat), api/ (HTTP client and query keys), session/ (login, username), setup/ (add a channel), layout/, channel/ (the channel's home), content/ (commands, reactions, events, timers, lists, variables, music, giveaways), channelAdmin/ (settings, overlay, export and import), events/ (the live events WebSocket), ui/ and styles/ (the Midnight tokens). Built into web/dist/, served by the server at /
tests/
  unit/                         Unit tests
  integration/                  Integration tests (database, services, commands)
  web/                          Panel tests (happy-dom, Testing Library, MSW)
  setup/, helpers/              Test environment, test database, and shared helpers
database.db                     Local SQLite database (generated; inside DATA_DIR when set)
libs/*/dist/, apps/*/dist/      Compiled JavaScript (generated)
```

## License

RungeBot is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use, modify, and share it for noncommercial purposes as allowed by that license. It is not an open-source license because it does not permit commercial use.

For this project, commercial use includes incorporating any part of RungeBot into, bundling or distributing it with, or using it to provide or support a product or service offered commercially. This applies even when RungeBot itself is free, the larger product adds substantial functionality, or the service is hosted. Commercial use requires a separate written license from the copyright holder.

The license text governs. This project-specific statement clarifies the intended application of its noncommercial restriction; it does not grant additional permissions. Third-party components remain subject to their own licenses.
