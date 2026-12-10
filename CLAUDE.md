# CLAUDE.md

RungeBot: a chat bot (Twitch today, other platforms later) that runs every ready channel in one process. Twitch-specific code keeps the Twitch name (`libs/twitch`, `TWITCH_*`); the project, its packages (`@runge-bot/*`), and the panel use RungeBot. Yarn 4 workspaces, TypeScript (CommonJS with `module: nodenext`, ES2020), SQLite (`better-sqlite3` through Kysely), `tmi.js` chat, EventSub over WebSocket, a Nest server (one port for the API, the panel, the overlay pages, and the overlay WebSocket), a React panel (`apps/web`), a Vite overlay page (`apps/overlay`), and an AI responder. Commands, events, timers, lists, and overlays live in the database; [README.md](README.md) documents the template language for users.

## Working rules

- Answer in Rioplatense Spanish. Code, comments, README, and the bot's chat messages are in English. The texts of stored commands, events, timers, and lists are in Spanish.
- Before any change (editing files, scripts that write, the database, dependencies), present a short plan (goal, files or data, approach, verification, risks) and wait for explicit approval ("dale", "ok", "aprobado"). Reading code to build it is fine; questions and explanations need no plan. If the scope changes, plan again.
- Standing approval from the user: when a change is done and `yarn verify` passes, commit it and push it to the working branch without asking (never to `main`, never force-push).
- Never commit, push, or change `.env`, `database.db`, or `backup/` without separate, explicit approval.
- Channel content lives only in `database.db` (the repo ships none). After changing it (with a backup in `backup/` first), run `yarn export <broadcaster>` so `backup/<broadcaster>.zip` matches.
- Fix the root cause with the smallest coherent change: no unrelated refactors, silenced errors, or disabled validations.
- Run `yarn verify` (and `yarn build:overlay` when `apps/overlay` changed) before calling a change done; report what changed, what was verified, and what remains.

## Commands

```sh
yarn verify                      # lint + build + build:web + build:landing + typecheck (src, tests, panel, overlay, desktop, landing) + all tests
yarn test [file]                 # Vitest via scripts/run-vitest.mjs (never call vitest directly on Windows)
yarn test:unit | test:integration | test:web | test:coverage
yarn lint | lint:fix | build | typecheck   # build = tsc -b over every workspace but apps/web and apps/overlay
yarn build:web | dev:web         # panel; Vite on 5173 proxies /api (WS too), /auth, /overlay to PORT
yarn build:overlay | dev:overlay # overlay page (apps/overlay/dist)
yarn build:landing | dev:landing # public site (apps/landing/dist; LANDING_SITE/LANDING_BASE, default github.io/RungeBot), plus the panel's guide prerendered into docs/ and es/docs/ (build only)
yarn start                       # build everything and run apps/server/dist/start.js
yarn bundle:server | smoke:bundle # apps/desktop/build (server.js + assets/) for Electron; run it with plain Node outside the repo
yarn build:desktop | dev:desktop  # + the Electron main/preload bundle; dev:desktop opens the app (userData: %APPDATA%\RungeBot-dev)
yarn dist:desktop[:setup|:portable|:windows] | smoke:desktop [version]  # electron-builder into apps/desktop/release; start the packaged app and check it
yarn channel:add <broadcaster> <bot>       # log both accounts in and assign the bot (may be the broadcaster)
yarn export <user> [file.zip]              # backup/<user>.zip: data.json + overlay-assets/<sha256>
yarn import <user> <file> | import:force   # .zip, or the .json of older exports
yarn variable:set|remove|list <user> ...  | yarn overlay:url <broadcaster> [--regenerate]
yarn channel:config <broadcaster> [<setting> <value> | <setting> --reset]
yarn chat-text <user> "message" | yarn deleteUserTokens <user> | yarn backup
```

- `yarn -s` does not exist (Yarn Berry). The pre-push hook lints changed files, builds everything, typechecks, and runs `vitest --changed`.
- Windows: no Python, use `node` for scripted edits. `core.autocrlf=true`: normalize `\r\n` before string replacements.

## Workspaces

| Workspace | Holds | Depends on |
|---|---|---|
| [libs/core](libs/core/src/) | domain types and ports, use cases, dispatcher, built-ins, templates, timers, lists, AI, overlay rules, logger | nothing of ours |
| [libs/config](libs/config/src/) | `.env` config (Zod, cached), paths | nothing of ours |
| [libs/contracts](libs/contracts/src/) | Zod schemas of the panel API, its events, and the overlay | `zod` only |
| [libs/db](libs/db/src/) | Kysely repositories, migrations, encryption, export/import, overlay files and archive | core, config |
| [libs/twitch](libs/twitch/src/) | tokens, login flow, EventSub, chat, stream status, mappers | core, config |
| [apps/server](apps/server/src/) | `start.ts`, Nest app (`index.ts`, `modules/`), `runtime/`, overlay events WebSocket | everything |
| [apps/cli](apps/cli/src/) | the scripts | core, config, db, twitch |
| [apps/web](apps/web/src/) | the panel (React, TanStack Query/Router, Tailwind v4, Radix, i18next) | contracts only |
| [apps/overlay](apps/overlay/src/) | the OBS browser source page (plain TS + Tailwind) | `contracts/overlayText` only |
| [apps/desktop](apps/desktop/src/) | the Electron app: main process (key, server utility process, window, navigation policy, tray, menus, notifications, autostart), preload bridge | contracts only |
| [apps/landing](apps/landing/src/) | the public site (Astro, static, Tailwind v4; en at `/`, es at `/es/`; privacy and terms), published to GitHub Pages by `landing.yml`; [build-docs-site.mjs](scripts/build-docs-site.mjs) adds the panel's guide to its build | the panel's `theme.css` and `aboutInfo.ts` (`@panel/about`) only |

Libraries export subpaths (`@runge-bot/core/domain/channel`); inside a workspace imports are relative. `no-restricted-imports` ([eslint.config.mjs](eslint.config.mjs)) keeps core, config, and contracts free of other workspaces, the core free of I/O libraries, libraries free of apps, the panel on contracts only, and the overlay page on `contracts/overlayText` only. `.env`, `database.db`, `backup/`, `data/`, and `overlay-assets/` live in the data folder (the repo root by default).

## Architecture invariants

- **Startup** ([runServer.ts](apps/server/src/runServer.ts)): `getAppConfig()` → log file (`LOG_FILE`) → `openDatabase()` → `migrateDatabase` → `createRepositories` → permissions → remove overlay files no row uses → `startApplication(repos)` ([index.ts](apps/server/src/index.ts)) → Nest app for `SERVER_MODE` (`all` = API + bot, `api`, `bot` without HTTP). A failure closes what it opened and throws `ServerStartError` with a `reason` (`config`, `port-in-use`, `database`, `unknown`). `stop()` (idempotent) closes the app (channels, overlays, HTTP), then the database and the log file. Entry points only wrap it: [start.ts](apps/server/src/start.ts) (`yarn start`, signals) and [embedded.ts](apps/server/src/embedded.ts) (a child process of the desktop app or a Node fork: `ready`/`failed`/`stopped` to the parent, `shutdown` from it, schemas in [contracts/serverProcess.ts](libs/contracts/src/serverProcess.ts); it never imports Electron and never reads `.env`: `skipEnvFile()`). `yarn bundle:server` ([scripts/bundle-server.mjs](scripts/bundle-server.mjs), esbuild) packs it into `apps/desktop/build/server.js` (CJS, `node24`, `better-sqlite3` external) plus `assets/`; server code must run on Node 24 (Electron 45), and CI checks the bundle with [scripts/smoke-bundle.mjs](scripts/smoke-bundle.mjs). The desktop main process ([apps/desktop](apps/desktop/src/main.ts), bundled by [scripts/bundle-desktop.mjs](scripts/bundle-desktop.mjs)) forks it as a `utilityProcess` with an environment built whole (system variables plus `DATA_DIR`=userData, `ASSETS_DIR`, `LOG_FILE`, `DISTRIBUTION=desktop`, `PUBLIC_CLIENT_ID`, the `safeStorage`-protected `ENCRYPTION_KEY`, `PORT=6789`), restarts it up to 3 times a minute (the tray's "Restart bot" does not count), sends it requests by id (`backup`, `overlay-urls`) and gets its notices (`login-expired`, `channel-failed`, from `runServer({ onNotice })` → `SERVER_NOTICES`) as notifications, keeps a tray (closing the window hides it), starts with the system on request (`--hidden`), offers newer GitHub releases at startup ([updates.ts](apps/desktop/src/updates.ts) over electron-updater, bundled into main.js; only the NSIS install installs them, after stopping the server; `latest.yml` is uploaded last by release.yml), and exposes `window.rungeDesktop` ([contracts/desktop.ts](libs/contracts/src/desktop.ts)) to the panel only; the panel must work without it. Everything must keep working both as the web version (`yarn start`, a server, the panel in a browser) and as the desktop app.
- **Nest** only in `apps/server`. Every constructor parameter uses explicit `@Inject(token)` (tokens in `modules/tokens.ts`; no `emitDecoratorMetadata`). `abortOnError: false`, `NestLogger`, explicit `ExpressAdapter`. JSON bodies up to 5 MB; file bodies (overlay uploads, imports) are read raw by the handler after the guards with `readRequestBody` (415 if sent as JSON).
- **Config and paths**: only [appConfig.ts](libs/config/src/appConfig.ts) reads `process.env` (validated once, frozen); read config at call time, never at import. Only [paths.ts](libs/config/src/paths.ts) builds paths (`getDataDir`, `getDatabasePath`, `getBackupDir`, `getOverlayAssetsDir`, `getAssetsDir`/`getAssetPath` (`ASSETS_DIR`, default the package root), `getPanelDir`, `getOverlayAppDir`, `getLogFile`); nothing depends on the cwd except `resolveUserPath` for typed paths. Scripts run compiled; only `yarn dev` uses ts-node.
- **Twitch app**: `DISTRIBUTION` = `server` (`PRIVATE_CLIENT_ID` + secret) or `desktop` (`PUBLIC_CLIENT_ID`, no secret). Every login is authorization code + PKCE; `validateAccessToken` rejects tokens of another app.
- **Channel context** ([channel.ts](libs/core/src/domain/channel.ts)): the core gets `ChannelContext` explicitly (`id` = database user ID, `name`, `broadcaster`/`bot`, `twitchClientId`, `stream`, `repos`, `services`, `accessTokens`, `http`, `timers`, `overlay`). Reads go through `channel.repos`, writes through `channel.services`. Never read identities from module state. Built by [channelContext.ts](apps/server/src/services/channelContext.ts).
- **Core purity**: `libs/core` imports no workspace and no I/O library and does not read the deploy config. tmi.js and EventSub payloads are translated only in [chatMapper.ts](libs/twitch/src/chatMapper.ts) and [eventSubMapper.ts](libs/twitch/src/eventSubMapper.ts). Channels are logins without `#`.
- **Use cases** ([useCases/](libs/core/src/useCases/), `createServices(repos, { onChange? })`): validate and normalize raw input and throw the user-facing errors (`ChatCommandError`, `OverlayError`, ...); repositories only persist and check what depends on stored data. Built-ins and scripts call services.
- **Logins**: `LoginFlow` ([loginFlow.ts](libs/twitch/src/loginFlow.ts)) — explicit account, `force_verify`, union of the account's role scopes, single-use `state`. `AuthController` serves `/auth/twitch/login|callback|logins`; account logins pass `AccountLoginGuard` (local request or that broadcaster's panel session). Scripts log in through `openLoginSession` (delegates to a running server on `PORT`). `PanelLoginFlow` is the panel and broadcaster login; an account that is also a bot gets an extended login so its bot keeps its scopes.
- **Tokens while running**: `createAccountTokenStore(repos)` (`ACCOUNT_TOKENS`) is the only refresher in a process (one in-flight load per account); it never opens a login. Scripts use `getAccountTokens`.
- **Runtime**: [botSupervisor.ts](apps/server/src/runtime/botSupervisor.ts) loads ready channels (bot assigned, both tokens stored), one `ChatConnection` per bot, one [ChannelRuntime](apps/server/src/runtime/channelRuntime.ts) per channel (messages, timers, list expiration, EventSub, AI session); `start`/`startChannel` run one at a time. `BotControl` (optional, absent in `api` mode): `startChannel`, `reloadTimers`, `say`, `getChannelStatus`.
- **Panel API** ([modules/api/](apps/server/src/modules/api/)): sessions in `panel_session` (SHA-256 of a cookie, 400 days rolling, moderated channels re-read hourly). `PanelGuard` on every `/api` controller (401 without session, 403 for foreign-origin writes or no access); `@BroadcasterOnly()` for settings, variables, overlay, export/import. Controllers read through `REPOSITORIES`, write through `SERVICES`, validate with `ZodBody(schema)`, map user errors to 400 with `runUseCase`. `EventBus` → `/api/events` WebSocket: `channel.changed`, `channel.status`, `command.executed` (redacted). Imports refresh the command and settings caches and reload timers.
- **Panel front** ([apps/web/src/](apps/web/src/)): `apiRequest`/`apiUpload`/`apiDownload` validate answers with the contracts; query keys under `channelKey(id)`; `useChannelQuery`/`useChannelWrite` invalidate by resource; any 401 returns to the login. Texts in i18next (`en.ts` typed, `es.ts` same shape); server messages stay English. Shared UI in `ui/`. Public guide in `docs/`, also published on the landing by `docs/site/` (the same routes and components, prerendered and hydrated; `useDocsSite()` swaps the panel's ways in for the landing's, so they must render without a server, a session, or `window`) (tests run every example against the engine; `docsReference.test.ts` fails on undocumented variables, functions, events, built-ins, or overlay variables; the overlay editor and `/docs/overlay` share `OVERLAY_VARIABLES` in `docs/reference.ts`).
- **Overlay**:
  - A trigger is `OverlayTriggerRef`: `{ command, commandId }` (FK to `chat_command_value`, `ON DELETE CASCADE`, so removing a command removes its trigger and a reused ID inherits nothing), `{ builtin, command }`, or `{ eventsub | powerup, eventKey }`. Its wire key is `overlayTriggerKey(ref)` (`command:12`, `builtin:help`, `eventsub:onfollow`, `powerup:<reward>`).
  - The core puts the fired refs in `CommandExecutedEvent.overlayTriggers` ([overlayTriggers.ts](libs/core/src/services/overlayTriggers.ts); a redemption fires its reward, `onpowerup`, and `onpowerupclaim`). `BotEventsServer` ([botEvents.ts](apps/server/src/services/botEvents.ts)) sends only runs that fire an enabled trigger, with their keys, redacted and capped at 16 KB (the keys always go whole), to `/events/<token>`; it closes overlays of a regenerated token.
  - Elements: `media` (exactly one library file), `html`, `iframe` (https or a leading variable), `text` (rich text: `content` lines of `{ text }`/`{ variable }` pieces with marks, a `style` preset, optional TTS with volume and voice; stored as validated JSON, never HTML); each has duration, delay, and layout. [contracts/overlayText.ts](libs/contracts/src/overlayText.ts) holds its shape and `renderRichText`, shared by the panel and the overlay; the core repeats its validation in [useCases/overlayText.ts](libs/core/src/useCases/overlayText.ts) and a test keeps both equal. Rules in [useCases/overlay.ts](libs/core/src/useCases/overlay.ts); the runtime fills variables in [apps/overlay/src/template.ts](apps/overlay/src/template.ts) (URL values after `?`/`#` encoded; final URL must be https). Custom HTML runs in a sandboxed iframe without same-origin.
  - Files: `createOverlayAssetLibrary` ([overlayAssets.ts](libs/db/src/overlayAssets.ts)) detects the type from bytes, dedupes by SHA-256 per channel, writes the file before its row and removes it after; quotas 50 MB/file, 250 MB and 500 files per channel; a file in use cannot be deleted (409). Served at `/overlay-assets/<uuid>` with Range.
  - `/overlay/<token>` serves the built overlay page with `window.RUNGE_OVERLAY = { token, eventsUrl, configUrl }`; `/overlay/<token>/config` is the public config. The panel's test sends `RUNGE_OVERLAY_PREVIEW` with the token to its preview iframe and over the `runge-overlay-preview` BroadcastChannel.
- **Export/import** ([channelArchive.ts](libs/db/src/channelArchive.ts), [dataTransfer.ts](libs/db/src/dataTransfer.ts)): the export is a ZIP (`data.json` + `overlay-assets/<sha256>`); overlay triggers reference commands by first alias and files by hash. Import reads `.zip` or `.json`, validates everything (hashes too) and adds the files before the database transaction. Without force it adds only what is missing; `replaceCommands` replaces commands with matching aliases; `force` replaces the channel's data, keeping the ID of each command matched by the file's first alias (unmatched commands and their triggers go) and resetting the overlay (the file library stays).

## Twitch identities

- Broadcaster and bot IDs and logins come from the database, written when a token is validated. The bot is a row in `bot`, assigned in `chat_channel_settings.bot_id`; it may be the broadcaster, and one bot may serve several channels. One token per account (`oauth_tokens`) with the scopes of all its roles. No identity env var.
- When the bot is the broadcaster, only `self` messages are the bot's.
- `"user"` has `username` (chosen in the panel, `user_<8 hex>` until then) and `twitch_username`. Everything Twitch-facing and every CLI argument looks accounts up by Twitch login, never by `username`. Anything per channel is keyed by the database ID, not the Twitch ID.

## Database

- Schema only through versioned migrations ([migrations/](libs/db/src/migrations/), listed in `MIGRATIONS`; never edit an applied one). `migrateDatabase` runs at startup and in every script (except `yarn backup`), backs up to `backup/database-<date>-<time>-pre-migration.db` first, runs each migration in its own transaction with foreign keys off, then requires a clean `foreign_key_check`. Data changes go in migrations too; runtime code never adapts old data. Migrations never delete files (they may roll back).
- To change the schema: add a migration, update [tables.ts](libs/db/src/tables.ts), test it from the previous schema with data, rebuild tables the SQLite way (new table, copy keeping IDs, drop, rename, recreate indexes). Rehearse on a copy with `DATA_DIR` pointing to it, compare `sqlite_master` with a fresh database, run `integrity_check`. Stop the bot before the first real run. Update the README ER diagram and `creates every table` in [coreTables.test.ts](tests/integration/db/coreTables.test.ts).
- Tokens and user variables are AES-256-GCM with `ENCRYPTION_KEY` (`v1:<iv>:<tag>:<ciphertext>`).
- Settings columns in `chat_channel_settings` are NULL until set (NULL = default); each maps through `CHANNEL_SETTING_COLUMNS` and `normalizeChannelSetting`. The bot caches them at startup: script changes apply after a restart, API changes at once. The overlay (token, canvas, triggers, elements, files) lives in the `overlay*` tables.
- better-sqlite3 ships prebuilt binaries (`dependenciesMeta` skips node-gyp). `transaction(work)` holds the connection: inside it, query only through `trx`.

## Template request variables

- Built-ins (`BUILTIN_REQUEST_VARIABLES`, always braced): `TWITCH_USER_ACCESS_TOKEN`, `TWITCH_BOT_ACCESS_TOKEN`, `TWITCH_APP_CLIENT_ID`, `TWITCH_BROADCASTER_ID`, `TWITCH_BROADCASTER_USERNAME`, `TWITCH_BOT_USER_ID`, `TWITCH_BOT_USERNAME`. Any other uppercase `{NAME}` is a per-broadcaster user variable. Sensitive values go only in request headers.
- Renaming a built-in means rewriting the stored templates (`chat_command_value.value`, `chat_event.action`, `chat_timer.action`, `chat_list.on_expire_action`) with a one-off script, then `yarn export` and the README table.

## Tests

- Root `tests/`: Vitest projects `unit`, `integration`, `web` (happy-dom, Testing Library, MSW with `onUnhandledFrame: 'error'`). Libraries are imported as `@runge-bot/<lib>/...` (aliased to `src/`), apps by relative path. [tests/setup/env.ts](tests/setup/env.ts) sets a fake env (`PORT=7788`, never the real bot's); [globalMocks.ts](tests/setup/globalMocks.ts) gives `openDatabase()` an in-memory database and mocks the logger.
- Helpers: [app.ts](tests/helpers/app.ts) (`bootApp()` seeds `1001`/`streamer` and bot `2002`/`botty`; `createTestChannel`, `getBootedRepos/Services`), [server.ts](tests/helpers/server.ts) (`stubServerEnv(mode)` before `bootApp()`, `startTestServer`, `mockTwitchAccounts`, `panelLogin`, `request` with raw `Host`/`Origin`), [chat.ts](tests/helpers/chat.ts), [network.ts](tests/helpers/network.ts), [web helpers](tests/web/helpers.tsx) (`renderApp`, `mockSession`, `mockPanelEvents`, `chooseOption`).
- `getAppConfig()` is cached per module instance: `vi.stubEnv`, then `vi.resetModules()` and re-import. Anything that touches files (overlay assets, backups) must stub `DATA_DIR` to a temp folder or mock the file code: the default data folder is the developer's real one.

## Style

- ESLint: 2-space indent (`case` at the `switch` level), semicolons, no unused variables (no `_` escape). Follow local patterns; user-facing errors through the domain error classes; no secrets in logs (overlay events and logs redact `TWITCH_*`, tokens, and API keys).
- When touching Twitch APIs, check scopes, IDs, rate limits, pagination, and errors; never invent endpoints or scopes.
- The working branch is usually not `main`. [.github/agents/runge-bot-senior.agent.md](.github/agents/runge-bot-senior.agent.md) has the user's full guidance.
