# Twitch Bot

A Twitch chat bot built with TypeScript. It handles channel commands, Twitch events, OBS integrations, Valorant data, and an optional OpenAI-compatible AI assistant.

## Requirements

- Node.js 20 or newer
- Yarn 4.5.3 or a compatible Yarn 4 installation
- A Twitch application and bot account
- A SQLite-compatible runtime (SQLite is bundled through `sqlite3`)
- An OpenAI-compatible AI server if the AI assistant is enabled
- A Valorant API key for the Valorant rank commands

## Installation

```bash
yarn install
cp .env.example .env
```

On Windows, copy `.env.example` to `.env` using Explorer or PowerShell:

```powershell
Copy-Item .env.example .env
```

Fill in the required environment variables before starting the bot. Never commit `.env` or credentials to the repository.

## Configuration

The complete variable list is available in [.env.example](.env.example). The main groups are:

### Twitch and authentication

```dotenv
CLIENT_ID=your_twitch_client_id
CLIENT_SECRET=your_twitch_client_secret
BOT_USERNAME=your_bot_username
BOT_ACCOUNT_ID=your_bot_id
LOGIN_REDIRECT_URI=http://localhost:3339/callback
ENCRYPTION_KEY=long_random_secret
```

### AI assistant

The AI client uses the OpenAI-compatible endpoints `/v1/chat/completions` and `/v1/models`.

```dotenv
AI_URL=http://localhost:1234
AI_MODEL=qwen3-8b
AI_TIMEOUT_MS=90000
AI_MEMORY_MESSAGES=20
AI_LOG_TOKEN_USAGE=true
```

`AI_MODEL` is used for the chat completion request. For the context preflight, the bot looks for the matching model in `/v1/models`; if it is not listed, it uses the first returned model. Only that model's `context_length` field is accepted. The metadata is refreshed every 15 minutes. If the server does not provide `context_length`, the request is sent without a local context-length preflight.

Before every AI request, the bot estimates the prompt token count. When it exceeds the discovered context length, the request is rejected locally and the user receives a configured chat message from `src/configuration/chat.ts`.

To use the assistant, mention the bot in chat:

```text
@your_bot what was the broadcaster's last ranked match?
```

The assistant keeps a limited in-memory conversation history per channel. It returns structured JSON internally and can either answer or execute a supported bot command.

## Development

Start the bot with automatic TypeScript restart:

```bash
yarn dev your_channel_username
```

Build the production JavaScript output:

```bash
yarn build
node dist/start.js your_channel_username
```

`yarn start <twitch-username>` builds and starts the selected user's session; no broadcaster username or ID is stored in `.env`. The selected username is authenticated at startup, and its Twitch ID is resolved from the token. Bot OAuth credentials are stored separately from user OAuth credentials.

Run the configured linter:

```bash
yarn lint
```

Apply automatic ESLint fixes where available:

```bash
yarn lint:fix
```

## Available scripts

| Script | Purpose |
| --- | --- |
| `yarn dev <twitch-username>` | Run the selected user session through `ts-node-dev` |
| `yarn build` | Compile `src/` into `dist/` |
| `yarn run chat-text <twitch-username> "message"` | Send a one-time message to the selected Twitch channel without a full-project build or interrupting the running bot |
| `yarn export <twitch-username> [file.json]` | Export the user's commands, default values, events, timers, and lists to one JSON file (`data/seed.json` by default) |
| `yarn import <twitch-username> <file.json>` | Import an exported JSON file for the user, adding only what is missing |
| `yarn import:force <twitch-username> <file.json>` | Import an exported JSON file, replacing all of the user's data with the file |
| `yarn start <twitch-username>` | Build and start a session for the selected Twitch user |
| `yarn lint` | Run ESLint |
| `yarn lint:fix` | Apply ESLint fixes |
| `yarn deleteUserTokens <twitch-username>` | Build and delete bot and selected-user Twitch tokens |

## Chat commands

All database tables and indexes are created in `src/db/schema.ts`. At startup, the bot creates any missing tables and initializes the required permission roles, aliases, access matrix, and built-in command permissions from `data/command-permissions.json`. It does not load a broadcaster's custom commands. Previous database schemas are not migrated or supported; back up any data you need before replacing an old database.

Built-in commands are named in English. Everyone can use the listing commands:

- `!commands`, `!modcommands`, and `!vipcommands` list the commands available to every user, to moderators, and to VIPs.
- `!subcommands` lists the internal subcommands that other commands, events, and timers call.
- `!admincommands` lists the built-in commands that manage the bot, such as `!addcommand`, `!addlist`, or `!cleanlist`.
- `!help !command` shows a command's description, usage, and permission.

The admin commands listed by `!admincommands` (including `!online`, `!vip`, `!cleanlist`, `!liston`, and `!listoff`) require the broadcaster. `!allowmodsadmincommands on` lets moderators use them too, and `!allowmodsadmincommands off` keeps them for the broadcaster only; without an option it shows the current state. Only the broadcaster can run `!allowmodsadmincommands`, and it cannot be used from events or timers. The option is stored per broadcaster in `chat_channel_settings`; while it is on, `!help` and `!modcommands` show the admin commands as available to moderators.

Built-in commands called from an event, a timer, or a stored command template are authorized by whoever configured that action, not by the viewer who triggered it. This is how viewer commands such as `!unirme` write to a list with `{command=(!addlistitem ...)}`. Inside a template, what the built-in command says while it runs becomes its value (the list commands say `true` or `false`); anything it says later, such as the `!online` reminder, goes to the chat. The only exception is `!allowmodsadmincommands`, which only runs when the broadcaster types it in the chat.

**Be careful when a command open to viewers passes their input to an admin command.** For example, `!addcommand !borrar / {command=(!removecommand !{nombre})}` lets any viewer delete any command. Keep commands like that for moderators or the broadcaster, or call admin commands only with fixed arguments.

### Export and import

A broadcaster's configuration lives in one JSON file. `data/seed.json` holds the base configuration:

```json
{
  "settings": { "allowModAdminCommands": false },
  "commands": [
    {
      "aliases": ["!rango", "!elo"],
      "description": "...",
      "requiredRole": "mod",
      "isSubcommand": false,
      "definition": { "response": "..." },
      "defaults": [{ "targetField": "$arguments", "lookupValues": ["void_arguments"], "values": { "username": "..." } }]
    }
  ],
  "events": [{ "sourceType": "eventsub", "eventKey": "onfollow", "action": "...", "description": "..." }],
  "timers": [{ "name": "follow", "intervalMinutes": 25, "action": "...", "description": "..." }],
  "lists": [{ "name": "jugadores", "isAvailable": true, "items": [{ "key": "...", "value": "..." }] }]
}
```

`requiredRole` (default `basic`), `isSubcommand` (default `false`), `defaults`, and every section are optional. Users, permission roles, tokens, and VIPs are never exported or imported. `settings` holds the channel options changed from the chat, such as `!allowmodsadmincommands`.

- `yarn export <twitch-username> [file.json]` writes the user's current data. Without a file it overwrites `data/seed.json`, so changes made from the chat can be kept in the repository.
- `yarn import <twitch-username> <file.json>` adds what is missing and keeps what already exists: existing settings, commands whose aliases exist, events, timers, and lists are left as they are, but missing default values of an existing command and list items with a new `key` are added.
- `yarn import:force <twitch-username> <file.json>` deletes the user's settings, commands, default values, events, timers, and lists, including list items such as queued players, and loads the file, so the database ends up equal to the file.

The whole file is validated before anything is written, and the import runs in one transaction: an invalid file changes nothing. Importing for a user who is not in the database yet asks for a Twitch login to resolve the account ID. Restart the bot after an import so it loads the new data.

To edit a complex command, export, edit its `definition` in the file, and import it with `yarn import:force`.

### Database schema

```mermaid
erDiagram
    USER_ACCOUNT ||--o{ CHAT_COMMAND_ALIAS : owns
    CHAT_COMMAND_VALUE ||--o{ CHAT_COMMAND_ALIAS : exposed_as
    USER_ACCOUNT ||--o{ CHAT_COMMAND_ALIAS_EXCLUSION : excludes
    CHAT_COMMAND_VALUE ||--o{ CHAT_COMMAND_DEFAULT_VALUE : has_defaults
    CHAT_PERMISSION_ROLE ||--o{ CHAT_COMMAND_VALUE : required_by
    CHAT_PERMISSION_ROLE ||--o{ CHAT_PERMISSION_ROLE_ALIAS : named_by
    CHAT_PERMISSION_ROLE ||--o{ CHAT_PERMISSION_ACCESS : required_role
    CHAT_PERMISSION_ROLE ||--o{ CHAT_PERMISSION_ACCESS : viewer_role
    CHAT_PERMISSION_ROLE ||--o{ CHAT_BUILTIN_COMMAND_PERMISSION : required_by
    USER_ACCOUNT ||--o{ CHAT_EVENT : configures
    USER_ACCOUNT ||--o{ CHAT_TIMER : schedules
    USER_ACCOUNT ||--o{ CHAT_LIST : owns
    CHAT_LIST ||--o{ CHAT_LIST_ITEM : contains
    USER_ACCOUNT ||--o| OAUTH_TOKENS : authenticates
    USER_ACCOUNT ||--o{ VIP_STATUS : tracks

    USER_ACCOUNT {
        int id PK
        string twitch_id UK
        string username UK
    }
    CHAT_COMMAND_VALUE {
        int id PK
        string value
        string description
        int required_role_id FK
        boolean is_subcommand
    }
    CHAT_COMMAND_ALIAS {
        int user_id PK
        string alias PK
        int chat_command_value_id FK
    }
    CHAT_COMMAND_DEFAULT_VALUE {
        int chat_command_value_id PK
        string lookup_value PK
        string target_field PK
        string values_json
    }
    CHAT_COMMAND_ALIAS_EXCLUSION {
        int user_id PK
        string alias PK
    }
    CHAT_PERMISSION_ROLE {
        int id PK
        string role_key UK
        string description
        int sort_order UK
    }
    CHAT_PERMISSION_ROLE_ALIAS {
        string alias PK
        int role_id FK
    }
    CHAT_PERMISSION_ACCESS {
        int required_role_id PK, FK
        int viewer_role_id PK, FK
    }
    CHAT_BUILTIN_COMMAND_PERMISSION {
        string alias PK
        int required_role_id FK
    }
    CHAT_EVENT {
        int user_id PK
        string source_type PK
        string event_key PK
        string action
        string description
    }
    CHAT_TIMER {
        int user_id PK
        string name PK
        int interval_minutes
        string action
        string description
    }
    CHAT_LIST {
        int id PK
        int user_id FK
        string name
        int created_at
    }
    CHAT_LIST_ITEM {
        int id PK
        int list_id FK
        int position
        string data_json
    }
    OAUTH_TOKENS {
        int user_id PK
        string access_token
        string refresh_token
    }
    VIP_STATUS {
        int id PK
        int user_id FK
        string vip_user_id
        string vip_username
        int timestamp
        boolean is_vip
        int expiration_timestamp
    }
    BOT_TOKENS {
        int id PK
        string access_token
        string refresh_token
    }
```

Command aliases are names attached to a command value. Defaults do not point to aliases: `chat_command_default_value.chat_command_value_id` references `chat_command_value.id` directly. Exported files nest the defaults inside their command, so they do not depend on database IDs.

Every stored command has the same definition, stored as JSON in `chat_command_value.value` and written the same way in the `definition` of an exported command:

```json
{
  "response": "template sent to the chat",
  "argumentSeparator": " ",
  "optionalArguments": ["title"],
  "request": {
    "method": "GET",
    "url": "https://api.example.com/{name}",
    "headers": {},
    "body": {},
    "error": "template sent when the request fails"
  }
}
```

Only `response` is required. When `request` is present it runs once before `response` is rendered, and its result is available as `{ENDPOINT_RESPONSE...}` (or `{ENDPOINT_ERROR...}` in `error`). Arguments, separators, optional arguments, and default values work the same with or without a request. An argument used in the request URL or body is required unless it is optional; arguments used only in templates render as empty text when missing.

The selected broadcaster can add a command from the chat. Options such as permission and `subcommand` go before the final, optional description. If omitted, add the description later with `!addcommanddescription`:

Lists belong to the broadcaster's `user` profile. `chat_list` stores each normalized list name, its `is_available` boolean, and a reference to `user.id`; `(user_id, name)` is unique, so creating a normalized duplicate returns an error. It defaults to `1`. `chat_list_item` stores ordered JSON objects and references `chat_list.id`; deleting a list or profile cascades to its items. Only list names and top-level item property names normalize whitespace to `_`; other JSON stored by the application is unchanged. Each item must be an object with scalar `key` and `value`; additional properties are optional. `key` is unique inside a list: adding an item whose key already exists returns `false`. Base lists and their initial items are in [`data/seed.json`](./data/seed.json).

Create, empty, and remove lists with `!addlist`, `!cleanlist`, and `!removelist`. Add, remove, and edit items with `!addlistitem`, `!removelistitem`, and `!updatelistitem`. `!updatelistitem lista / key / {"campo":"valor"}` merges the given JSON into the existing item; it cannot change `key` and works even if the list is off. List configuration commands return `true` or `false`. Stored commands can call them inside a conditional, for example `{if=({command=(!cleanlist jugadores)} == true / Lista vaciada. / No se pudo vaciar la lista.)}`. When a stored command calls them, the stored command authorizes the call, so a `BASIC` command such as `!unirme` can write to a list; `{LIST...}` is refreshed after each call. `!liston` and `!listoff` persist availability; additions to an unavailable list fail. The state is exposed as `{LIST.jugadores.ison}`.

```text
!addlist jugadores del torneo
!addlistitem jugadores_del_torneo / {"key":"rk","value":"Runge","puntos":12}
!cleanlist jugadores_del_torneo
!updatelistitem jugadores_del_torneo / rk / {"puntos":15}
!removelistitem jugadores_del_torneo / rk
!removelist jugadores del torneo
```

In command templates, `{LIST.jugadores_del_torneo.value}` projects the `value` field from every entry. Missing optional properties render as `void`. `{separator=({LIST.jugadores.value}, " - ")}` joins arrays without sorting. `sortlist=(values, sort_property, separator, asc|desc, text|number, numbered)` sorts paired arrays by the property and joins the values. Direction and separator are required; type defaults to `text`; the optional `numbered` flag prefixes each value with its position (`1. `, `2. `...). For example, `{sortlist=({LIST.jugadores.value}, {LIST.jugadores.puntos}, ", ", desc, number)}` sorts by numeric points; omit `number` to sort as text. An empty list renders as empty text. `{LIST.jugadores.find(clave).campo}` reads one field of the item whose `key` matches; the key can be a template, as in `{LIST.jugadores.find({USER.username}).order}`, and a missing item renders as empty text. `{username=(texto)}` normalizes a Twitch username (it removes `@` and lowercases it) and renders empty text if it is invalid. `TIMESTAMP` is the server's current Unix timestamp in milliseconds when a stored command starts executing; it is available in every stored command. `BROADCASTER` is the broadcaster's username (from `BROADCAST_USERNAME`, lowercase and without `@`); it is available in commands, events, and timers, for example `@{BROADCASTER}` or `{if=({usuario} == {BROADCASTER} / ... / ...)}`.

The players queue is fully defined in `data/seed.json`: the `jugadores` list and every queue command. The broadcaster is not stored in the list: `!jugadores`, `!lista`, and every command that shows the queue print the broadcaster first as fixed text, then sort the stored `display` values by `order` and number them. `!unirme`, `!salir`, `!agregar`, `!borrar`, and `!mover` answer that the broadcaster is always first instead of changing the list. They read the broadcaster's username from `{BROADCASTER}`. `!unirme`/`!unirse` (any follower, while the list is on) and `!salir` are `BASIC`; `!agregar usuario [prioritario|prioridad|priority]`, `!borrar usuario`, `!mover usuario`, `!limpiar`, `!jugadoreson`, and `!jugadoresoff` are `MOD`. `!agregar` uses a space as its argument separator. `!mover` sends a player to the end of their own group. `!limpiar` empties the entire queue; the broadcaster is still shown first. The internal subcommands `!jugadororden` and `!jugadoretiqueta` compute each player's `order` and label: `order` is `TIMESTAMP` minus a band (20000000000000 for guests added with priority, 10000000000000 for mods) or minus the subscriber (10 min) or VIP (5 min) advantage.

`!userisfollower` is a seeded internal subcommand that checks the invoking user using `USER.id` and the broadcaster's Twitch token, and replies with `true` or `false`.

Templates have limits: at most 12 levels of nesting and 200 operations per command, and at most 5 chained subcommands. Each subcommand starts its own count, so split deep `if` chains into subcommands, as the queue commands do.

```text
!addcommand !kick / Síganme también en Kick / permission=BASIC / Enlace del canal de Kick
!addcommand !starvios / Síganme también en Starvios / permission=BASIC / Enlace del canal de Starvios
!addcommanddescription !kick / Enlace del canal de Kick; ¡seguime!
```

Use `/` between command sections and `,` between aliases or array values. The supported permission values are `BASIC`, `SUBSCRIPTOR`, `VIP`, `MOD`, `BOT`, and `BROADCASTER`; `BASIC` (any chat user) is the default. `subcommand` and `subcommand=true/false` are also optional flags before the description. When a text response contains `/` (for example a URL), write the description with the labeled `/ description:` form so the response is not split.

Commands with a request use `url=(HTTPS_URL METHOD ...)`: URL and method are positional, followed by optional `headers`, `body`, `optional`, `separator`, `response`, and `error` attributes. Write object fields as `{key=value,...}`; in a body, a bare field such as `title` is shorthand for `{title}`. Use `[...]` for literal arrays. Quote text values that contain spaces. Arguments supplied when invoking an endpoint command use `name=value` sections separated by `/`; comma-separated argument values become arrays. A single first argument may be positional when the endpoint has a primary input. `separator=#` splits one positional input into the endpoint's required argument order. No-argument defaults are stored in the database and exported with their command. `optional=title,tags` marks body fields that are omitted if not provided. String values are trimmed before the request. If a body is present, `Content-Type: application/json` is added unless explicitly supplied in `headers` (header names are matched case-insensitively). If `error` is omitted, the command uses a generic failure message. `response` and `error` templates use braced references such as `{ENDPOINT_RESPONSE.data.object1.value2}`, `{ENDPOINT_ERROR.status}`, and `{ENDPOINT_ARGUMENT.username}`. The same template expressions are available in text commands. Rendered command responses collapse consecutive `@` characters to one, so `@{VALUE}` does not produce `@@` when the supplied value starts with `@`.

Commands without a request receive arguments the same way. Any lowercase placeholder that is not a declared variable, such as `{usuario}`, is an argument, and positional arguments follow the order in which they first appear in the response. Without a separator, the first argument is positional and the rest use `name=value` sections separated by `/`, like endpoints. Add `separator="X"` before the description in `!addcommand` to split one positional input by that character; `separator=" "` splits by spaces. Add `optional=a,b` to mark arguments that can only be passed as `name=value`. `!help !comando` shows the command's description, its usage with these arguments (`<name>` for positional ones, `[/ name=...]` for optional ones, or `sin atributos`), and its permission. Built-in commands implemented in code have English descriptions in `src/configuration/commandDescriptions.ts`; stored commands use the description saved with them.

```text
!addcommand !saludar / Hola @{usuario}, bienvenido a {lugar} / separator=" " / Saluda a alguien
!saludar runge el_stream
```

`STREAM_IS_ONLINE` is a runtime boolean available in command and event templates. A text command whose whole value is an `if` expression can invoke a command in the selected branch; for example, `!clip` checks `{STREAM_IS_ONLINE}`, runs `{command=(!cliprequest)}` when true, and returns an offline message when false. Command calls must use `{command=(...)}`; unwrapped `!alias` text is never executed. The called command receives the parent data and its result is inserted into the template.

Variable names and their sources are declared in [`data/chat-command-variables.json`](./data/chat-command-variables.json); for example, `{TWITCH_USER_ACCESS_TOKEN}` resolves from the encrypted broadcaster-token store, while `{VALORANT_API_KEY}` resolves from its configured environment key. Add future variables there with an environment key or a supported runtime source; mark secrets as sensitive. Always use declared variables in braces, and never put secret values directly in command definitions. Endpoint requests require HTTPS, reject literal IPs and local hostnames, do not follow redirects, and have bounded time and response size. `USER` and `VALUE` are available in chat templates. `USER` exposes `username`, `displayName`, `id`, `isMod`, `isVip`, `isSub`, and `isBroadcaster`; use `@{USER.username}` to mention the chatter, or `{USER.displayName}` to show their display name. A custom command can also receive a JSON object as its argument, for example `!saludo {"user_name":"Runge","count":2}`; its fields are available under `DATA`, such as `{DATA.user_name}` and `{DATA.count}`. `math=(...)`, `random=(min,max)`, weighted `random=(value:weight,...,lastValue)`, and `if=(condition / trueValue / falseValue)` can be nested inside `{...}`. For example, `{math=(2 + 3 * 4)}` or `{if=({USER.username} == "sebas" / "hola" / "buenas")}`. The last weighted random value receives the remaining probability to reach 100%. Text comparisons are trimmed and case-normalized; numbers compare numerically.

The seeded Valorant rank aliases `!rangovalorant`, `!rango`, `!elo`, `!valorantrango`, `!valorant`, and `!id` share one endpoint. Invoke it as `!rango usuario#tag`; with no arguments, the seed supplies `rungekutta93#RK93`.

The latest-match aliases `!ultimarankedvalo`, `!ultimarankedvalorant`, `!ultimaranked`, and `!ultimapartida` also share one endpoint and the same no-argument account default. The response shows the point change without saying whether the player won or lost.

Subcommands are created with the normal `!addcommand` syntax and a `/ subcommand` option before the optional final description (or `/ subcommand=true`). They are persisted in the same table, but are excluded from help, command listings, AI command discovery, and direct chat execution. All calls in templates and endpoint bodies use `{command=(...)}`. For example, `{command=(!cliprequest)}` calls a no-argument subcommand, while `{command=(!cleanlist jugadores)}` passes an argument. Endpoint body values can map endpoint arguments explicitly, as in `game_id={command=(!gameid game={game})}`. Unwrapped `!alias` text is literal.

The referenced command runs internally without posting its response to chat. Its permission must be compatible with the parent command: every viewer allowed to run the parent must also be allowed to run the referenced command. The viewer's actual role is checked at runtime too. For example, a VIP command cannot reference a MOD-only command, while a MOD command can reference a VIP command.

## Twitch events

`!addevent <evento> / <acci?n>` adds or replaces a broadcaster event action, and `!removeevent <evento>` removes one. The action can be text, an endpoint, or an explicitly wrapped command such as `{command=(!ongift {DATA})}`; the command receives the Twitch event object under `DATA`. Event names are trimmed and stored in lowercase. `/` separates the event and action; commas retain the command DSL's array behavior.

EventSub aliases map to Twitch events as follows: `onfollow`, `onsub`, `ongift`, `onraid`, `onbits`, `onchannelupdate`, `onstreamonline`, and `onstreamoffline`. `onpowerup` is the fallback for channel-point rewards without a title-specific action. `onpowerupclaim` runs on every channel-point redemption before the reward's own action; the seeded one calls the `!oncanje` subcommand, which announces `💰 usuario canjeó: Power Up`. Change it with `!addevent onpowerupclaim / ...` or silence it with `!removeevent onpowerupclaim`. A Power Up can also be configured by its exact reward title; its key is normalized with trim and lowercase.

```text
!addevent onSub / {command=(!onsub {DATA})}
!addevent 🍀💀 Ritual de la Suerte 🔥🔮 / {command=(!clip)}
```

Event actions receive `USER.username`, `USER.displayName`, `MESSAGE`, `VALUE`, `EVENT_NAME`, `EVENT_TYPE`, and the sanitized Twitch event object under `DATA` (for example, `{DATA.user_name}` or `{DATA.reward.title}`). Event-only logic uses subcommands such as `!onsub`; actions that reuse a regular command point to that normal command, such as the seeded Power Ups that invoke `!clip`, `!topclip`, or `!agenterandom`.

The event configuration is broadcaster-owned, so referenced commands execute as trusted event actions; their normal chat permission checks still apply to direct chat invocations.

Command and event executions both emit `COMMAND_EXECUTED` with the same shape: `command` (or `null` when an event action is not a command), `source` (`chat` or `event`), sanitized `data`, chat `response`, and optional `endpointResponse` or `endpointError`. Event executions also include event metadata under `event`. OBS filters command actions through `command`; it dispatches `bot-command-executed` or `bot-event-executed` browser events based on `source`. Endpoint responses up to 8 KB are sent whole after secret-field filtering; larger responses include only the paths referenced by that endpoint's `response` template. Event payloads are capped at 16 KB. The VIP Power Up keeps its native handler because it needs stateful Twitch logic.

## Chat timers

`!addtimer <nombre> / <minutos> / <acción> [/ <descripción>]` adds or replaces a recurring chat action, and `!removetimer <nombre>` removes one. Both are broadcaster-only and apply immediately, without restarting the bot. Names are lowercase letters, numbers, and `_` (spaces become `_`); intervals are whole minutes from 1 to 1440. Timers only run while the stream is online.

The action accepts the same forms as event actions: template text, an endpoint, or a wrapped command such as `{command=(!mensajefollow)}`. Timer actions receive `TIMER_NAME`, `STREAM_IS_ONLINE`, `BROADCASTER`, `TIMESTAMP`, `LIST`, and `USER` (the broadcaster), and run with broadcaster permissions, so they can call subcommands.

```text
!addtimer follow / 25 / {command=(!mensajefollow)} / recordar seguir el canal
!addtimer hidratarse / 60 / 💧 ¡Tomen agua, chat!
!removetimer hidratarse
```

The follow and Prime Gaming reminders are defined in [`data/seed.json`](./data/seed.json): the `follow` (25 min) and `prime` (20 min) timers call the `!mensajefollow` and `!mensajeprime` subcommands, which pick a random message from the `mensajesfollow` and `mensajesprime` lists with `{LIST.mensajesfollow.find({random=(1,4)}).value}`. Add a message with `!addlistitem mensajesfollow / {"key":"5","value":"..."}` and raise the subcommand's random range to include it.

The seeded `!categoria` and `!game` commands use the broadcaster's user token because Twitch requires broadcaster authorization to update channel information. They use stored defaults for known games and resolve other category names through the hidden `!gameid` endpoint subcommand. This accepts the simple form:

```text
!categoria valorant
```

The category is searched through Twitch's category API before the channel update. Optional title and comma-separated tags can also be supplied:

```text
!categoria valorant / title=Valorant en directo / tags=spanish,gaming,valorant
```

The endpoint definition for this command uses the compact syntax:

```text
!addcommand !categoria,!game / url=(https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID} PATCH headers={Authorization={TWITCH_USER_ACCESS_TOKEN},Client-Id={TWITCH_USER_CLIENT_ID}} body={broadcaster_language=es,game_id={command=(!gameid game={game})},title,tags} optional=title,tags response="Categoría y título actualizados" error="No se pudo actualizar la categoría: {ENDPOINT_ERROR.status}") / MOD / Actualiza categoría, título y etiquetas del canal
```

The Authorization header automatically gets the `Bearer` prefix when its value is a supported Twitch access-token credential. The body shorthand maps `title` and `tags` to same-named command arguments. Keep the definition on one chat line; `/` inside `url=(...)` is protected by the parentheses, while command sections outside it use `/`.

Chat commands and event actions share the `COMMAND_EXECUTED` WebSocket payload. OBS uses the `command` field to recognize `!clip`, `!topclip`, and `!agenterandom`, regardless of whether the invocation came from chat or a Twitch event. Oversized endpoint responses include only fields referenced by the endpoint's `response` template.
Defaults are looked up case-insensitively after sanitization. Lookup keys and body defaults are lowercased; endpoint argument defaults preserve their casing. Command descriptions retain their casing while extra whitespace is collapsed. To configure defaults used when a command receives no arguments, provide one value per required positional argument in order:

```text
!addcommanddefaultvalue rango / VOID_ARGUMENTS / rungekutta93 / RK93
```

`VOID_ARGUMENTS` is reserved for this purpose; it is not a literal argument value. The Valorant defaults are included in `data/seed.json`. You can override them with `!addcommanddefaultvalue rango / VOID_ARGUMENTS / usuario / tag` and remove them with `!removedefaultvalue rango / VOID_ARGUMENTS`.

For the single-input `!gameid` subcommand, use:

```text
!addcommanddefaultvalue gameid / valorant / 516575
```

A matching internal invocation returns the stored ID without making the category-search request. For request body defaults, provide a lookup key followed by values for body fields in declaration order beginning at the named field:

```text
!addcommanddefaultvalue categoria.game_id / valorant / 516575 / Valorant en directo / spanish,gaming,valorant
```

For the seeded category command, these values map to `game_id`, `title`, and `tags`. Comma-separated tags are stored as an array. Explicit `title` or `tags` arguments supplied to `!categoria` override their stored defaults. `!categoria` and its `!game` alias share the same records, so `categoria.game_id` and `game.game_id` address the same defaults. Game category defaults are the `defaults` of `!gameid` and `!categoria` in `data/seed.json`. Use `lookupValues` to associate several lookup keys with one target field and its values.

Endpoint body defaults can also be looked up again as body values are resolved. When a root body field resolves to a string, the command checks its defaults using that resolved string and applies any matching defaults to later body fields; explicit command arguments still take priority. This lets `!categoria balorant` resolve a Twitch category ID through `!gameid`, then use that ID to load the seeded title and tags. Import the file again after adding defaults to it so the new lookup keys are stored.

Remove one entry with `!removedefaultvalue categoria.game_id / valorant`. Omitting the key removes all entries for that field; omitting both field and key removes all defaults for the command:

```text
!removedefaultvalue categoria.game_id
!removedefaultvalue categoria
```

Username arguments for Twitch-user commands accept a username with or without a leading `@`; values are normalized and validated before lookup. Multi-part built-in arguments such as `!timeout usuario / 5m` and `!agregar usuario / prioritario` also use `/`.

Remove one alias with `!removecommand !hello` or `!removecommand hello`. If it was the last alias pointing to that response, the response is deleted too; otherwise it remains available through its other aliases. Aliases accept either form, with or without `!`, and are stored as lowercase letters and numbers only. Existing aliases and built-in commands cannot be overwritten or reused, from the chat or from an import. New aliases are immediately available to chat, `!help`, command lists, and the AI without restarting.
Use `!addcommanddescription !alias / descripción` to add or change a stored command's description; aliases share the same description. Descriptions are sanitized by removing control characters and collapsing extra whitespace while preserving letter casing. Use `!help addcommand` in chat to see the accepted syntax.

## Data and generated files

- `database.db` stores local SQLite data.
- `dist/` contains compiled JavaScript and is generated by the build.
- `.env` contains local secrets and must remain private.
