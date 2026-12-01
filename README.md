# Twitch Bot

A Twitch chat bot built with TypeScript. It handles channel commands, Twitch events, OBS integrations, Valorant data, and an optional OpenAI-compatible AI assistant.

## Requirements

- Node.js 20 or newer
- Yarn 4.5.3 or a compatible Yarn 4 installation
- A Twitch application and bot account
- A SQLite-compatible runtime (SQLite is bundled through `sqlite3`)
- An OpenAI-compatible AI server if the AI assistant is enabled
- A Valorant API key if Valorant external data is enabled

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

The assistant keeps a limited in-memory conversation history per channel. It returns structured JSON internally and can either answer, execute a supported bot command, or start the external-information workflow.

## External information sources

External sources are registered in `src/services/aiService/aiExternalEndpoints.ts`. Each source provides:

- A source name used by the AI
- A base API URL
- Optional headers and request body defaults
- An OpenAPI documentation URL
- A description and source-specific rules
- Optional response URL filtering

Example source:

```typescript
const exampleEndpoint: AiExternalEndpoint = {
  endpoint: 'https://api.example.com',
  baseHeader: {
    Authorization: process.env.EXAMPLE_API_KEY || '',
    Accept: 'application/json',
  },
  documentation: 'https://api.example.com/openapi.json',
  description: 'Example data source for public account information.',
  extraInformation: `
- Prefer the v1 routes.
- Use the smallest supported result size.
`,
};

const getExampleEndpoint = async () => exampleEndpoint;

export const AiExternalEndpoints = {
  example: {
    ...exampleEndpoint,
    baseEndpoint: exampleEndpoint,
    endpointGetter: getExampleEndpoint,
  },
};
```

When adding a source, also add any required credentials to `.env.example` and keep secrets in `.env`. The source name (`example` in the sample) is the key used by the AI workflow.

### Generate external endpoint documentation

The bot reads the source's OpenAPI document and stores compact local documentation under `aiExtraData/`:

```bash
yarn fetchAiExternalDocs
```

Run this command after adding a source or when its API documentation changes. The generated files are used by the mandatory external-information flow:

1. List the available endpoints.
2. Retrieve the exact documentation for the selected endpoint.
3. Execute the documented request.
4. Build the final answer from the returned data only.

The AI is not allowed to invent routes, parameters, response fields, or results during this flow.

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
| `yarn initializeChatCommands <twitch-username>` | Initialize the selected user's chat command database and import the initial command catalog |
| `yarn start <twitch-username>` | Build and start a session for the selected Twitch user |
| `yarn lint` | Run ESLint |
| `yarn lint:fix` | Apply ESLint fixes |
| `yarn fetchAiExternalDocs` | Download and generate external API documentation |
| `yarn deleteUserTokens <twitch-username>` | Build and delete bot and selected-user Twitch tokens |

## Chat commands

Text and endpoint chat commands belong to a Twitch user and are stored in `database.db` with their aliases, value, description, kind, required execution role, and subcommand flag. Defaults are stored against the canonical command value, so aliases share them; SQLite removes them when the final alias and its command are deleted. Existing text commands remain text commands. At startup, schema migrations add the new fields to older databases and give existing commands the most permissive role (`BASIC`). The subcommand migration updates the previous seeded `!categoria`/`!game` definition and adds hidden `!gameid`; later custom edits are preserved. Run the initializer manually with `yarn initializeChatCommands <twitch-username>`.

The selected broadcaster can add a text command with aliases, a response, a description, and an optional permission:

```text
!addcommand !kick,!starvios / Síganme en https://starvios.com/rungekutta93 / description: Enlace del canal / permission=BASIC
```

Use `/` between command sections and `,` between aliases or array values. The supported permission values are `BASIC`, `SUBSCRIPTOR`, `VIP`, `MOD`, `BOT`, and `BROADCASTER`; `BASIC` (any chat user) is the default. For compatibility with text responses containing URLs, the labeled form `/description:` is also supported.

Endpoint commands use a `$(urlfetch ...)` response. Arguments supplied when invoking an endpoint command use `name=value` sections separated by `/`; comma-separated values become arrays. A single first argument may be positional when the endpoint has a primary input. `optional="title,tags"` marks body fields that are omitted if not provided. Request fields and URL arguments are substituted only after validation. The supported credentials are:

- `TWITCH_BOT_ACCESS_TOKEN` and `TWITCH_USER_ACCESS_TOKEN` (loaded from the bot's encrypted token store at request time)
- `TWITCH_BOT_CLIENT_ID`, `TWITCH_USER_CLIENT_ID`, and `TWITCH_CLIENT_ID` (from `CLIENT_ID`)
- `TWITCH_BROADCASTER_ID`/`TWITCH_USER_ID` and `TWITCH_BOT_USER_ID` (from the configured Twitch account IDs)

Credential placeholders can be written bare or inside braces. Do not put access tokens or client secrets directly in command definitions. Endpoint requests require HTTPS, reject literal IPs and local hostnames, do not follow redirects, and have bounded time and response size. `response` can reference values such as `ENDPOINT_RESPONSE.data.object1.value2`; `error` can reference `ENDPOINT_ERROR.status` or `ENDPOINT_ERROR.data.message`.

Subcommands are created with the normal `!addcommand` syntax and a final `/ subcommand` option (or `/ subcommand=true`). They are persisted in the same table, but are excluded from help, command listings, and AI command discovery. Writing their alias directly in chat is a silent no-op. In endpoint request bodies, reference a stored command directly with `!alias {argument}`; for example, `"game_id":"!gameid {game}"`. A bare `"!alias"` forwards matching input arguments. When argument names differ or multiple inputs are needed, use an explicit mapping such as `{"$command":"!command2","arguments":{"query":"{game}"}}`. Use `$subcommand` when the target must specifically be a hidden subcommand.

The referenced command runs internally without posting its response to chat. Its permission must be compatible with the parent command: every viewer allowed to run the parent must also be allowed to run the referenced command. The viewer's actual role is checked at runtime too. For example, a VIP command cannot reference a MOD-only command, while a MOD command can reference a VIP command.

The seeded `!categoria` and `!game` commands use the broadcaster's user token because Twitch requires broadcaster authorization to update channel information. They use stored defaults for known games and resolve other category names through the hidden `!gameid` endpoint subcommand. This accepts the simple form:

```text
!categoria valorant
```

The category is searched through Twitch's category API before the channel update. Optional title and comma-separated tags can also be supplied:

```text
!categoria valorant / title=Valorant en directo / tags=spanish,gaming,valorant
```

Defaults are looked up case-insensitively after sanitization. All persisted lookup keys and default values are lowercased; command descriptions retain their casing while extra whitespace is collapsed. For the single-input `!gameid` subcommand, use:

```text
!adddefaultvalue gameid / valorant / 516575
```

A matching internal invocation returns the stored ID without making the category-search request. For endpoint body defaults, provide a lookup key followed by values for body fields in declaration order beginning at the named field:

```text
!adddefaultvalue categoria.game_id / valorant / 516575 / Valorant en directo / spanish,gaming,valorant
```

For the seeded category command, these values map to `game_id`, `title`, and `tags`; `.game` is also accepted as an alias for the `game_id` body field. Comma-separated tags are stored as an array. Explicit `title` or `tags` arguments supplied to `!categoria` override their stored defaults. `!categoria` and its `!game` alias share the same records, so `categoria.game` and `game.game` address the same defaults. The initializer seeds `!gameid` and `!categoria`/`!game` for every entry in `GAMES`.

Remove one entry with `!removedefaultvalue categoria.game_id / valorant`. Omitting the key removes all entries for that field; omitting both field and key removes all defaults for the command:

```text
!removedefaultvalue categoria.game_id
!removedefaultvalue categoria
```

Username arguments for Twitch-user commands accept a username with or without a leading `@`; values are normalized and validated before lookup. Multi-part built-in arguments such as `!timeout usuario / 5m` and `!agregar usuario / prioritario` also use `/`.

Remove one alias with `!removecommand !hello` or `!removecommand hello`. If it was the last alias pointing to that response, the response is deleted too; otherwise it remains available through its other aliases. Removing a catalog-provided alias persists across restarts, while adding that alias again enables it. Aliases accept either form, with or without `!`, and are stored as lowercase letters and numbers only. Existing aliases and built-in action commands cannot be overwritten. New aliases are immediately available to chat, `!help`, command lists, and the AI without restarting.
Use `!help addcommand` in chat to see the accepted syntax.

## Data and generated files

- `database.db` stores local SQLite data.
- `aiExtraData/` stores generated external API documentation.
- `dist/` contains compiled JavaScript and is generated by the build.
- `.env` contains local secrets and must remain private.
