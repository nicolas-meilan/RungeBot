# Roadmap

RungeBot aims to be a **multi-channel** chat bot whose single codebase runs as a **desktop app** (a streamer installs it and uses it without editing any configuration file) and on a **server**, with the panel and the overlay served by the same process. [CLAUDE.md](../CLAUDE.md) describes the current architecture; the [README](../README.md) documents how to use it; [IMPROVEMENTS.md](IMPROVEMENTS.md) lists what is coming for the people who use the app.

## Where it stands

Done: the bot (A), a backend ready to be packaged (B: monorepo, Kysely, migrations, one-port Nest server, web login, API), the web panel (C), the OBS overlay (D), the Windows desktop app (E: the server embedded in Electron, tray, NSIS installer and portable build, GitHub releases, updates at startup), the website at [rungebot.app](https://rungebot.app/) (G, with the panel's guide), channel lifecycle (manual pause, automatic pause after `CHANNEL_INACTIVITY_DAYS` without activity and resume when the channel goes live, disconnecting an account), anonymous usage and error statistics with consent (H), song requests from YouTube in the overlay (the core is ready for other providers), and giveaways where the chat fights a boss in the overlay (J).

In progress: **Plan I**, Windows installs without SmartScreen warnings through the Microsoft Store.

Next: macOS builds, then the server (F).

## Principles for every step

1. **The bot keeps working locally after every step**: `yarn start` runs every ready channel and the scripts keep working. No half-done steps.
2. Every step is a small change with `yarn verify` passing and the README and CLAUDE.md up to date. Before a step that touches the database: `yarn backup`.
3. **Built to be packaged**: nothing depends on the working directory or on the repository being present, nothing runs on `ts-node` in production, no native dependency is added without checking it works in Electron, and everything that starts something has its `stop()`.
4. **One codebase, several ways to run it**. No `if (electron)` in the core: the differences live in the app that assembles everything.
5. Anything per channel is keyed by the database ID (`channel.id`), not by a platform's ID. No per-channel module state.
6. No SQLite-specific SQL in new code, so that F2 can add Postgres.

## Ways to run it

| Mode | Processes | Database | Bus | Panel and overlay |
|---|---|---|---|---|
| **Local** (`yarn start`) | one, mode `all` | SQLite (`DATA_DIR`) | in memory | the server, one port |
| **Desktop app** (Electron) | one, mode `all` in a `utilityProcess` | SQLite in `userData` | in memory | the server; the window opens the panel |
| **Simple server** (F1) | one, mode `all` in Docker | SQLite + Litestream to S3 | in memory | S3 + CloudFront, or the server |
| **Split server** (F3) | `api` (N replicas) + `bot` (1) | Postgres | Postgres `LISTEN/NOTIFY` or Redis | S3 + CloudFront |

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Order | **Local first**: the desktop app (E), then the website (G) and usage and error statistics (H), and the server (F) last. The letters do not follow the order: F was planned earlier. | The main case is a streamer who installs the app; the website is where they download it, the statistics need the website's privacy policy, and the server reuses everything before it. |
| Architecture | A pure TypeScript core plus adapters (Twitch, database, HTTP, AI) behind ports. The chat, the CLI, and the API call the same services. | The core is tested without I/O and validations are not duplicated. |
| Framework | Nest 12 only in `apps/server`, with explicit `@Inject(token)` and no `emitDecoratorMetadata`. | Vitest compiles the decorators without native SWC. Nest 12 is ESM and the server CommonJS: `require(esm)` loads it (Node ≥ 22.12, Electron too). |
| Processes | Modes `all`, `api`, and `bot` of the same server. `EventBus` and `BotControl` in memory in `all`; Postgres or Redis when split. | Deploy the API without cutting the chat; the bot is not replicated. |
| One port | API, WebSocket, overlay, OAuth callback, and panel on a single HTTP port. | An executable cannot ask for several ports to be opened. |
| Database | SQLite locally, in the desktop app, and on a simple server; Postgres on a split server. Kysely, a portable schema, versioned migrations with a backup first. | Electron needs SQLite; separate processes cannot share a file. |
| Configuration | The deployment's (environment validated with Zod; the desktop app builds it) apart from each channel's (in the database, editable from the panel and the CLI). | A streamer does not edit a `.env` file. |
| Executable | **Electron only**, one installer per system (Windows and Linux today; macOS next), GitHub releases (`release.yml`), and updates at startup with electron-updater (the NSIS setup and the Linux AppImage install them; the portable build, the `.deb`, and other systems open the download page). | The server is already Node + Nest + `better-sqlite3`, which Electron runs as is, and Electron brings the window, the tray, and the installer. |
| Twitch app | `DISTRIBUTION=desktop` uses the **public** app (`PUBLIC_CLIENT_ID`, no secret); `server` the **confidential** one. Authorization code + PKCE in both. | An executable cannot keep a secret. The public app's refresh tokens are single-use: one refresher per process. |
| Panel sign-in | Twitch login; the session in an `HttpOnly` + `SameSite=Strict` cookie, no CORS. In the desktop app, every login uses a code (Twitch's Device Code Flow) authorized in the browser or on a phone, so Google and other services work. The broadcaster signs in and, with `allowModPanel`, their moderators. | One mechanism for the executable and the server. |
| SQLite driver | `better-sqlite3` (prebuilt N-API binaries); Electron loads the same prebuild without rebuilding it (in `app.asar.unpacked`). | Kysely has no dialect for `sqlite3`. |
| Windows distribution | The Microsoft Store (an MSIX package the Store signs), next to the unsigned installer on GitHub. A paid code-signing certificate is optional. | The Store is the most reliable way to avoid SmartScreen's warning, and it is free. |

Open decision: **when to run the tests against Postgres in CI** (F2); earlier if non-portable SQL shows up.

## Plan E: desktop app (done for Windows and Linux)

An embeddable server bundled with esbuild, `apps/desktop` (Electron 45: `utilityProcess`, tray, menus, notifications, start with the system, daily backup, the key in `safeStorage`), an About page in the panel, an NSIS installer and a portable build with electron-builder, `release.yml`, and updates at startup. The architecture is in [CLAUDE.md](../CLAUDE.md); the step-by-step plan is in the git history (`docs/ROADMAP-E.md`).

### Desktop: what comes next

- **Linux x64 (done)**: the `.deb` (Ubuntu/Debian, with an AppArmor profile for Chromium's sandbox) and the AppImage (other distributions; it updates itself), built and smoke-tested by the `linux` job of `release.yml`; the website offers the `.deb` first. Left: the tray depends on the desktop environment (GNOME needs AppIndicator), and an AppImage runtime without FUSE 2 once electron-builder's newer one is stable.
- **macOS**: arm64 and x64 DMGs (ad-hoc signed), Apple Silicon first; an Intel runner if the x64 build fails on an ARM one. Without notarization, Gatekeeper asks for "Open Anyway", and the Keychain may ask again after each update.
- **Paid signing and extras (optional)**: an Authenticode certificate on Windows and a Developer ID with notarization on macOS (SmartScreen may still warn until the publisher builds reputation), and release notes inside the app after an update.

## Plan G: website (done)

`apps/landing`, Astro + Tailwind on GitHub Pages at `rungebot.app` (`rungebot.com` redirects): features, getting started, questions, donations, privacy policy and terms, a download button for the visitor's system from the latest release, links from the app's About page and Help menu, and the panel's guide prerendered under `/docs/`. English and Spanish. The step-by-step plan is in the git history (`docs/ROADMAP-G.md`).

## Plan J: giveaways with a boss fight (done)

Viewers join with a command, fight a boss in the overlay, and the last one standing wins. How it goes and the contract with the battle pages are in [ROADMAP-J.md](ROADMAP-J.md).

## Plan K: Spotify links, and listening in RungeBot (done)

The link of a Spotify song or of a whole playlist works where a YouTube one does. Apart from that, a switch makes the music sound in the panel instead of the overlay. The decisions, and how it is tested, are in [ROADMAP-K.md](ROADMAP-K.md).

## Plan H: usage and error statistics (done)

PostHog Cloud (EU) behind a `Telemetry` port of the core, the same in the desktop app, the web version, the server, and the website. Anonymous (random installation and channel IDs, no Twitch data, no IP addresses), with counters added up in a daily heartbeat. Opt-out in every mode (`TELEMETRY`, on by default), nothing sent until an account accepts the terms in the panel, with a switch per account and one per installation. The website counts visits with Cloudflare Web Analytics and downloads with GitHub's counters. The step-by-step plan is in the git history (`docs/ROADMAP-H.md`).

## Plan I: Windows without SmartScreen warnings (in progress)

Goal: Windows users install RungeBot without SmartScreen's warning, or at least know what to do about it, without paying for a certificate. Channels: the **Microsoft Store** (an MSIX package the Store signs) and the website pointing to it. The README documents it ("Microsoft Store package", "Publishing a release").

Decisions:
- An AppX/MSIX package built by electron-builder (target `appx`), unsigned: the Store signs it. The app detects it with `process.windowsStore`; that build never looks for GitHub releases (the Store updates it, and does not accept apps that update themselves), skips `setAppUserModelId`, and reports `distribution = store`.
- Its data lives in the package's real folder (`%LOCALAPPDATA%\Packages\<family>\LocalCache\Roaming\RungeBot`), not in the redirected `%APPDATA%`, which Explorer does not see. So the Store app never reads the installer's data (a channel moves with an export and an import), and uninstalling it removes its data, backups included: the Store listing and the website say so.
- Starting with Windows is the manifest's startup task, on by default once the app has been opened; only Windows' startup settings turn it off, which the tray and the panel open. It passes no arguments, so the app starts with its window.
- The package is not a GitHub release file (unsigned, it installs only through the Store): `release.yml` keeps it as an artifact of the run and submits it from there (I6), or it is uploaded to Partner Center by hand.
- The desktop app's server listens on `127.0.0.1` only (`HOST`), so Windows' firewall does not ask; Chromium gets fake media devices, so Twitch's login pages listing them do not make Windows ask for camera access.

Steps:
1. ✅ **I1. Store build**: the `appx` block in `apps/desktop/package.json` (identity `Rungekutta.RungeBot`, logos and unplated taskbar icons from `prepare-desktop-icons.mjs`, startup task), `yarn dist:desktop:store`, the runtime differences in the main process with tests, the panel's and the tray's startup settings, and the package as an artifact in `release.yml`. Tried as an installed package.
2. **I2. First Store submission**: the listing, the age rating, and certification in Partner Center.
3. ✅ **I3. winget**: `Rungekutta.RungeBot` is in microsoft/winget-pkgs, and `winget.yml` proposes the installer of each stable release.
4. ✅ **I4. Website**: Windows visitors' download buttons open the Store (Store ID `9N3RD4F4XN9R`), with GitHub's installer and portable build below; the SmartScreen answer names the Store. It goes live with the merge to `main`, once the Store listing is published.
5. ✅ **I5. Release checklist**: after each stable release, submit the Store package and send the installers to Microsoft's file submission page (Defender), in the README's "Publishing a release".
6. **I6. Store submissions from `release.yml`**: after the Store package is built, the Windows job submits it to Partner Center with the `msstore` CLI (pinned), authenticated as a Microsoft Entra application; without its credentials the step only warns. The CLI publishes only `.msix` files and only updates an app that already has a published submission, so it starts after I2, and the release copies the `.appx` (the same format) as `.msix`. Order: once the first submission is published, the branch merges to `main` and the next stable release (0.1.6) is the first to reach the Store by itself, so the installer and the Store share a version from then on. If the automatic submission fails, the run artifact is still uploaded by hand. Written (the `store` job; set-up steps in the README, "Store submissions from the release"); pending its first run with 0.1.6.

## Plan F: server

1. **F1. Simple server** (with a daily backup outside the desktop app and a limit on the total disk the overlay files take): a Docker image with the three entry points (`all`, `api`, `bot`), EC2 or Lightsail with docker compose, SQLite with Litestream to S3, the front end on S3 + CloudFront.
2. **F2. Postgres**: a Postgres dialect in `libs/db`, migrations running on both, and CI running the integration tests against Postgres. Known work: migrations `001` and `002` are raw SQLite DDL (Postgres needs its own baseline, with `GENERATED ... AS IDENTITY`), and the export orders by `rowid` (aliases, defaults, events, and timers need order columns).
3. **F3. Split processes**: a bus over Postgres `LISTEN/NOTIFY` (or Redis), ECS (the API with N replicas, the bot with one task), RDS, and Secrets Manager. Panel sessions are already in the database (`panel_session`).
4. **F4. Multi-tenant**: EventSub chat with a shared bot (`user:bot` / `channel:bot`) instead of tmi.js; endpoint commands with an allowlist or blocked private and metadata addresses, timeouts, a size limit, and quotas; sharding by channel.
5. Review YouTube and Spotify for the web version: quotas, caching of found songs, and a queue per channel.
6. Discord with many channels (from reading the code, not measured):
   - Consider a RungeBot Discord app (bot) instead of one webhook per channel.
   - Opening Settings > Discord checks up to 20 webhooks each time.
   - Sending stream summaries goes through every channel each minute.
   - Pictures are drawn in the bot's process.
   - Every channel shares the server's IP for Discord's rate limits.

## Known limitations

- **Endpoint commands** call the URLs a channel configures. On the desktop app that is the streamer's own choice; a multi-tenant server needs the limits of F4 before offering them.
- **When the bot is the broadcaster's own account**, the AI's default trigger is `@<bot username>`, so any viewer who mentions the streamer reaches the AI. The `aiTrigger` setting changes it.
- **AI key**: the AI client sends no authentication yet. When it does (`aiApiKey`), the key will be encrypted and left out of exports, like user variables.
- **Settings changed from the CLI** apply when the bot restarts; from the panel, at once (in mode `all`). Split processes need F3's bus.
- **Token refreshes across processes**: a script that refreshes tokens while the bot runs can spend a single-use refresh token (public app). The desktop app has no CLI.
- **Regenerating an overlay token from the CLI** closes the old overlays only with the channel's next event; from the panel they close at once.
