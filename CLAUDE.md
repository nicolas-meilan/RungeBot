# CLAUDE.md

Twitch chat bot that runs every ready channel in one process. TypeScript (CommonJS output with `module: nodenext`, so subpath exports such as `kysely/migration` resolve; ES2020), SQLite (`better-sqlite3` through Kysely), `tmi.js` for chat, EventSub over WebSocket, an OBS overlay server, and an AI responder. Custom commands, events, timers, and lists live in the database and use a template language; [README.md](README.md) is the full user-facing reference for that language.

## Working rules

- Always answer in Rioplatense Spanish. Code, comments, README, and the chat messages the bot sends are in English. Texts of the stored commands, events, timers, and lists are in Spanish.
- Before any change (editing files, running scripts that write, touching the database, installing dependencies), present a short action plan and wait for explicit approval ("dale", "ok", "aprobado"). The plan says: goal, files or data affected, approach, how it will be verified, and risks. Reading code to build the plan is fine. If the scope changes, present the plan again.
- Clarifying questions and pure explanations need no plan.
- Never commit, push, or change `.env`, `database.db`, or `backup/` without separate, explicit approval.
- Custom commands, events, timers, and lists live only in `database.db`; the repo ships no default configuration. Whenever you create or change one, apply it to `database.db` (after a backup in `backup/`), then run `yarn export <broadcaster>` so `backup/<broadcaster>.json` matches the database.
- Fix the root cause with the smallest coherent change. No unrelated refactors, no silenced errors, no disabled validations to make a test pass.
- Run `yarn verify` before saying a change is done. Report what changed, what was verified, and what remains.

## Commands

```sh
yarn verify                      # lint + build + typecheck (src and tests) + all tests
yarn test                        # all tests (Vitest via scripts/run-vitest.mjs; do not call vitest directly on Windows)
yarn test tests/unit/foo.test.ts # one file
yarn test:unit | yarn test:integration | yarn test:coverage
yarn lint | yarn lint:fix | yarn build | yarn typecheck
yarn start                       # build + start every ready channel (no arguments)
yarn channel:add <broadcaster> <bot>                       # log in both accounts when needed and assign the bot; the bot may be the broadcaster
yarn export <username> [file] | yarn import <username> <file> | yarn import:force <username> <file>  # channel data <-> backup/<username>.json
yarn variable:set|remove|list <twitch-username> ...         # per-broadcaster user variables
yarn overlay:url <broadcaster> [--regenerate]              # print the channel's overlay URL; --regenerate replaces its token
yarn chat-text <twitch-username> "message"                  # send one chat message as the bot
yarn deleteUserTokens <twitch-username>                    # delete only that account's tokens
```

- Yarn Berry (4.x): `yarn -s` does not exist.
- The `.husky/pre-push` hook runs lint, build, typecheck, and tests.
- Windows: Python is not installed, so use `node` for scripted edits. `core.autocrlf=true` means working-tree files use CRLF; scripted string replacements must normalize `\r\n` first.

## Architecture

Startup ([src/start.ts](src/start.ts), static imports, rejects any argument): `getAppConfig()` (fails fast on an invalid `.env`) → `openDatabase()` → `migrateDatabase(db)` → `createRepositories(db)` → permissions → `startApplication(repos)` from [src/index.ts](src/index.ts): command runtime, a `BotEventsServer`, `BotSupervisor.load(repos, botEvents)` (rejects without a ready channel), `supervisor.start()` in the background, then `botEvents.start()` and the OBS views server. It returns `{ channels, stop }`; `SIGTERM`/`SIGINT` call `stop()` once and then close the database.

- Paths: [src/config/paths.ts](src/config/paths.ts) is the only place that builds file paths: `getDataDir()` (`DATA_DIR`, default the package root), `getDatabasePath()`, `getBackupDir()`, and `getAssetPath(...)` for shipped files (`data/`, `obsViews/`), resolved from `PACKAGE_ROOT` ([src/config/packageRoot.ts](src/config/packageRoot.ts), the only `__dirname`). Nothing depends on the cwd except `resolveUserPath` for paths the user types. Every script runs from `dist/` (`yarn build && node dist/...`); only `yarn dev` uses ts-node.
- Config: [src/config/appConfig.ts](src/config/appConfig.ts) loads `.env` (from the package root) and validates it with Zod once (`getAppConfig()`, frozen and cached). Only that module reads `process.env`; nothing writes it. Read config at call time, never into module-level constants, and do not start servers or timers at import time.
- Channel: the core receives a `ChannelContext` ([src/domain/channel.ts](src/domain/channel.ts)) explicitly: `id` (the broadcaster's database user ID, not tied to Twitch: key anything per channel that is not a Twitch API call by it), `name` (the login passed to `ChatPort.say`), `broadcaster` and `bot` (`twitchId`, `twitchUsername`), and `stream.isOnline`, plus `repos` and `timers` (the `ChannelTimers` port the runtime fills; `!addtimer`/`!removetimer` call `channel.timers.reload()`), and `overlay` (`ChannelOverlay`: the dispatcher and event actions send `COMMAND_EXECUTED` through `channel.overlay.commandExecuted`, never importing `botEvents`). [src/services/channelContext.ts](src/services/channelContext.ts) builds it from the database after the logins. Built-in handlers, the dispatcher, event actions, timers, list expiration, the AI, roles (`getUserRole(user, channel)`), and request variables (`executeChatCommandDefinition(..., { channel })`) take it; the core reaches the database only through `channel.repos` (for example `channel.repos.channelSettings.getChannelSettings(channel.broadcaster.twitchId)`). Never read the broadcaster or the bot from module state in the core.
- Login: only `yarn channel:add` ([src/scripts/addChannel.ts](src/scripts/addChannel.ts)) and `yarn import` of a new channel log in, through `ensureBroadcasterLogin(repos, username)` and `ensureBotLogin(repos, broadcaster, botUsername)` in `auth.ts`. Each login is for an explicit account, uses `force_verify=true`, and must be authorized by that account. Its scopes are the union of every role the account has (`getScopesForRoles`, roles from `channels.getAccountRoles`); stored tokens that already have them skip the login.

- [src/domain/](src/domain/): transport-free types the core works with: `ChatUser`, `ChatMessage`, `ChatPort` (the only way the core sends chat messages: `say(channel, message)`, never rejects), `TwitchEvent`, and `ChannelContext`. Translation from tmi.js and EventSub happens only at the edges, in [src/services/twitch/chatMapper.ts](src/services/twitch/chatMapper.ts) and [src/services/twitch/eventSubMapper.ts](src/services/twitch/eventSubMapper.ts); tmi.js types never reach actions, the dispatcher, or the AI. Channels are logins without `#`.
- [src/runtime/botSupervisor.ts](src/runtime/botSupervisor.ts): loads the ready channels (`loadReadyChannelContexts`: a bot assigned, and tokens stored for the broadcaster and the bot), creates one `ChatConnection` per bot ([src/services/twitch/chatConnection.ts](src/services/twitch/chatConnection.ts): one tmi.js client that joins all of that bot's channels and routes each message to its channel's handler) and one `ChannelRuntime` per channel; checks each stream, connects the bots, then starts the runtimes. A channel that fails to start is logged and skipped. `stop()` stops everything.
- Tokens while running: `getAccountTokens(repos, account)` in `auth.ts` loads the tokens of `channel.broadcaster` or `channel.bot` by Twitch ID, checks they belong to that account, and refreshes them. It never opens a login: without usable tokens it returns undefined.
- [src/runtime/channelRuntime.ts](src/runtime/channelRuntime.ts): everything that runs for one channel, with no module state: `handleMessage` (AI mention or command), `ChatTimerScheduler`, `ChatListExpiration`, `EventSubConnection` (its own deduplication and retries), and its `AiSession` (queue and memory). `start()` and `stop()`.
- [src/commandDispatcher.ts](src/commandDispatcher.ts): parses chat messages and runs built-in or stored commands with permission checks; also runs event and timer actions.
- [src/services/chatCommandExecutor.ts](src/services/chatCommandExecutor.ts): template engine, endpoint requests (`url=(...)`), and definition validation. Large file: search it, don't read it whole.
- [src/services/chatCommandVariables.ts](src/services/chatCommandVariables.ts): resolves request variables (tokens, account fields, user variables).
- [src/actions/](src/actions/): built-in admin/info commands, event actions, user roles.
- [src/configuration/](src/configuration/): built-in command names and descriptions, runtime and request template variables, EventSub keys, overlay event names, constants.
- [src/db/](src/db/): nothing opens a connection at import. [src/db/database.ts](src/db/database.ts) opens a better-sqlite3 connection as a `Database`: `kysely` (the typed query builder over the tables in [src/db/tables.ts](src/db/tables.ts), written by hand from the schema: keep them in step), `transaction(work)` (BEGIN IMMEDIATE that holds the connection, so no other query runs in between; inside `work` query only through `trx`, otherwise it deadlocks, which is why `users.ensureUser` and `permissions.initializeCommandPermissions` take an optional executor), and `close()`. Repositories build queries with Kysely; raw SQL only through `sql` where Kysely has no syntax (`rowid`, `VACUUM INTO`, the DDL in `schema.ts`). better-sqlite3 ships prebuilt binaries: `dependenciesMeta` in package.json skips the node-gyp build Yarn would try (there is no C++ toolchain here); `openDatabase()` in [src/db/index.ts](src/db/index.ts) opens `database.db` in the data folder (`getDatabasePath()`) with foreign keys on. Each table-group module exports an `XRepository` interface and a `createXRepository(db, deps)` factory (caches live in the instance); pure helpers, constants, and errors stay module exports. [src/db/repositories.ts](src/db/repositories.ts) wires them all with `createRepositories(db)`. `start.ts` and every script open the connection; scripts validate their arguments first and close it in `finally`. Schema: the migrations in [src/db/migrations/](src/db/migrations/). Roles and built-in command permissions are seeded from [data/command-permissions.json](data/command-permissions.json).
- [src/services/twitch/](src/services/twitch/): OAuth (`auth.ts`), EventSub (`events.ts`, `EventSubConnection` per channel), the chat connection (`chatConnection.ts`), and the stream check (`streamStatus.ts`, which writes `channel.stream.isOnline`; `stream.online`/`stream.offline` events update it too).
- [src/services/botEvents.ts](src/services/botEvents.ts) + [src/services/obsViewsServer.ts](src/services/obsViewsServer.ts): `BotEventsServer` (created in `startApplication`, gives each channel its `ChannelOverlay` by channel ID) accepts overlays at `/events/<overlay_token>` (`chat_channel_settings.overlay_token`), several per channel, server to client only, and closes those whose token was regenerated on the channel's next event. The HTTP server serves [obsViews/botEventsHandler.html](obsViews/botEventsHandler.html) at `/overlay/<overlay_token>`; any other path is 404.
- [src/services/aiService/](src/services/aiService/): mentions of `@<bot username>` go to `AI_URL`, with the queue and conversation memory of the channel's `AiSession`.
- [src/scripts/](src/scripts/): CLI scripts. `addChannel` and `importData` (for a channel not in the database) log in; `deleteUserTokens` deletes one account's tokens; `chat-text` reads the bot tokens by account.

## Twitch identities

- Broadcaster and bot Twitch IDs and usernames come from the database. They are written when a token is validated (`/oauth2/validate` returns `user_id` and `login`): both accounts go in `"user"`. The bot is also a row in `bot` (`user_id`), assigned to the broadcaster's channel in `chat_channel_settings.bot_id`. The broadcaster logs in first, the bot after. The bot may be the broadcaster's own account, and one bot may serve several channels: an account has one token, with the scopes of all its roles. Every token is in `oauth_tokens`, keyed by account. There is no identity env var.
- When the bot is the broadcaster, `ChannelRuntime` treats only `self` messages as the bot's, so the broadcaster's own messages still run commands and the AI (mentions of `@<broadcaster>` go to the AI).
- The core reads identities only from its `ChannelContext`: `channel.broadcaster.twitchId` owns the commands, events, timers, lists, settings, and user variables.
- `"user"` has `username` plus `twitch_username` (same value for now; logins with other platforms are planned). The README ER diagram calls this table `USER_ACCOUNT`.

## Database

- The schema lives in versioned migrations ([src/db/migrations/](src/db/migrations/), listed in `MIGRATIONS` in its `index.ts`; never edit an applied one). `migrateDatabase(db)` ([src/db/migrate.ts](src/db/migrate.ts)) runs at startup and in every script that opens the database (except `yarn backup`, which copies it as it is). A database from before migrations (tables but no `kysely_migration`) is compared with `001_initial` (whitespace ignored): if it matches, `001` is recorded as applied; otherwise it aborts without changes. Before pending migrations on a database with tables it writes `<backup dir>/database-<date>-<time>-pre-migration.db`. Each migration runs in its own transaction (Kysely's SQLite adapter would run them without one), with foreign keys off; after them, `foreign_key_check` must be clean. The code never adapts old data at runtime: data changes go in migrations too.
- To change the schema: add the next migration, update [src/db/tables.ts](src/db/tables.ts), and test it on a database with the previous schema and data. Rebuild a table the SQLite way (create `x_new` with the new DDL, copy keeping the IDs, drop `x`, rename `x_new` to `x`, recreate its indexes). Rehearse on a copy: copy `database.db` to a scratchpad folder and run any script with `DATA_DIR` pointing to it, then compare `sqlite_master` with a new database and run `integrity_check`. The first run of the bot or of a script on the real `database.db` applies it: stop the bot first.
- When the schema changes, update the README mermaid ER diagram and the `creates every table` test in [tests/integration/db/coreTables.test.ts](tests/integration/db/coreTables.test.ts).
- Tokens and user variables are encrypted with `ENCRYPTION_KEY` ([src/utils/encryption.ts](src/utils/encryption.ts)): AES-256-GCM, one random IV per value, stored as `v1:<iv>:<tag>:<ciphertext>`.
- Settings columns in `chat_channel_settings` are NULL until the broadcaster changes them, and NULL means the default. The row also holds `bot_id` and `overlay_token`, which exports do not include, so import never deletes it.

## Template request variables

- Built-ins are defined in `BUILTIN_REQUEST_VARIABLES` in [src/configuration/chatCommandVariables.ts](src/configuration/chatCommandVariables.ts) and are always written braced (`{NAME}`): `TWITCH_USER_ACCESS_TOKEN`, `TWITCH_BOT_ACCESS_TOKEN`, `TWITCH_APP_CLIENT_ID`, `TWITCH_BROADCASTER_ID`, `TWITCH_BROADCASTER_USERNAME`, `TWITCH_BOT_USER_ID`, `TWITCH_BOT_USERNAME`.
- Any other uppercase `{NAME}` is a per-broadcaster user variable. Sensitive values (tokens, user variables) may only go in request headers.
- To rename a built-in: rewrite the stored templates in `database.db` (`chat_command_value.value`, `chat_event.action`, `chat_timer.action`, `chat_list.on_expire_action`) with a one-off script, then run `yarn export <broadcaster>` and update the README variable table, so only the new name exists anywhere.

## Tests

- Vitest has two projects, `tests/unit` and `tests/integration`. [tests/setup/env.ts](tests/setup/env.ts) sets a fake, valid env (`CLIENT_ID=test-client-id`). [tests/setup/globalMocks.ts](tests/setup/globalMocks.ts) makes `openDatabase()` return the in-memory test database ([tests/setup/testDatabase.ts](tests/setup/testDatabase.ts): `openTestDatabase()` / `getTestDatabase()`), and mocks the logger and dotenv.
- [tests/helpers/app.ts](tests/helpers/app.ts): `bootApp()` resets modules, opens a new in-memory database, creates the schema and the repositories, seeds the accounts (`1001`/`streamer`, bot `2002`/`botty`), and starts the command runtime; it returns `{ db, repos, chatCommands, channel }`. `bootSchemaOnly()` leaves the database empty. `seedTwitchAccounts()` seeds only the accounts. `getBootedRepos()` returns the repositories of the last boot, and `createTestChannel()` uses them unless `repos` is overridden (unit tests pass fakes).
- `getAppConfig()` is cached per module instance: to test another env, `vi.stubEnv` then `vi.resetModules()` and re-import. Pass the core a channel from `createTestChannel(overrides)` ([tests/helpers/app.ts](tests/helpers/app.ts)), which matches the seeded accounts and starts offline.
- HTTP is mocked with MSW ([tests/helpers/network.ts](tests/helpers/network.ts)). Chat helpers are in [tests/helpers/chat.ts](tests/helpers/chat.ts): `createFakeChat()` (a `ChatPort` that records messages), `CHAT_USERS`, and `chatUser(overrides)`.

## Style

- ESLint: 2-space indent, semicolons, `no-explicit-any` off (prefer real types anyway).
- Follow local patterns: repositories created from an injected `Database`, `ChatCommandError` for user-facing errors, no secrets in logs. Overlay events and logs redact `TWITCH_*`, token, and API key values.
- When touching Twitch APIs, check scopes, broadcaster/moderator IDs, rate limits, pagination, and error responses; don't invent endpoints or scopes.
- The working branch is usually not `main`.
- [.github/agents/twitch-bot-senior.agent.md](.github/agents/twitch-bot-senior.agent.md) holds the user's full guidance for this repo.
