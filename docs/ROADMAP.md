# Roadmap de reestructuración

Objetivo: que el bot sea **multicanal** y que el mismo código corra en **local** (más adelante empaquetado en **Electron** y distribuido a otros streamers) y en **remoto** (**AWS**), con una **API** y un **front** separados.

> Para retomar en un chat nuevo: leer este archivo y [CLAUDE.md](../CLAUDE.md). **A1 + A1b** está hecho: `database.db` migrada (backup previo en `backup/database-20261204-155734.db`) y `yarn start` probado. El paso siguiente es **A2**.

## Estado actual (04/12/2026)

- `main` en `70a978a` ("refactor of code"): incluye `bot_user` (fila única con la cuenta del bot) y `user.twitch_username`. Está pusheado.
- Branch de trabajo: `chore/structure-upgrade`, con `c204a85` ("add scripts for db backups"): `yarn backup`, exports en `backup/` y README actualizado.
- `database.db` (raíz del proyecto) es la base que usa el bot ([src/db/index.ts](../src/db/index.ts) abre `./database.db`). Coincide exactamente con [src/db/schema.ts](../src/db/schema.ts) (17 tablas) y sus comandos coinciden con [data/seed.json](../data/seed.json). **No borrarla.**
- Backup previo a la reestructuración: `backup/database-20261204-152235.db` (también hay una copia anterior fuera del repo, en `../twitchBot-backups/`).
- `yarn verify` en verde (698 tests).

## Decisiones tomadas

| Tema | Decisión | Motivo |
|---|---|---|
| Arquitectura | **Core** en TypeScript puro + **adapters** (Twitch, DB, HTTP, IA) mediante *ports*. | El core se testea sin I/O, y la CLI, la API y el bot lo comparten. |
| Casos de uso | El chat y la API REST llaman a los **mismos servicios** (`!addcommand` y `POST /commands` terminan en `CommandService.create`). | No duplicar validaciones ni reglas. |
| Framework | **Nest**, solo en las apps (`apps/api`, `apps/bot`). El core no usa decorators. | El autor ya conoce Nest. Hay que sumar `unplugin-swc` en Vitest por `emitDecoratorMetadata`. |
| Procesos | Dos procesos posibles, **`api`** y **`bot`**, más un modo **`all`** (uno solo). El core es una librería, no un servicio. | Deployar la API sin cortar el chat. El bot no se replica: cada canal tiene una sola conexión. |
| Comunicación | Port `EventBus` / `BotControl`: en memoria en modo `all`; Redis o Postgres `LISTEN/NOTIFY` en modo separado. | Recargar timers, mandar mensajes desde el panel y emitir eventos en vivo al front. |
| Base de datos | **SQLite** en local y Electron, **Postgres** en cloud separado. Queries con **Kysely** y schema portable. | Electron necesita SQLite; con procesos separados en AWS no se puede compartir un archivo. |
| Bot ↔ canal | Tabla **`bot (id, user_id UNIQUE → user)`**, como extensión de `user` (sin identidad propia). `chat_channel_settings.bot_id → bot`, **sin UNIQUE y nullable**: cada canal tiene 1 bot y 1 bot puede servir N canales. La fila del canal se crea en el login del broadcaster con `bot_id` en `NULL`, y el bot se asigna cuando se loguea. La FK no tiene `ON DELETE`: no se puede borrar un bot que todavía tiene canales. Hasta A9, el bot tiene que ser otra cuenta. | Un bot es una cuenta de Twitch más: comparte `user` y `oauth_tokens`, y no se duplican tokens ni identidad. El mismo streamer va a poder ser su propio bot cuando A9 pida los scopes combinados. |
| Settings del canal | Las columnas de settings son `NULL` hasta que el broadcaster las cambia, y `NULL` significa el default. El import nunca borra la fila del canal, porque tiene `bot_id` y `overlay_token`. | Como la fila del canal existe siempre, sin esto el import sin `--force` nunca aplicaría los settings del archivo. |
| WS de eventos | Un solo servidor con ruta **`/events/<overlay_token>`**. El token es **aleatorio** (32 bytes de `crypto.randomBytes`, base64url), está en `chat_channel_settings.overlay_token UNIQUE`, se puede **regenerar** y al regenerarlo se cortan las conexiones abiertas. Permite varios clientes por canal. Solo va del servidor al cliente. | Se descartó el hash del `id`: el `id` es autoincremental y el repo es público, así que se puede adivinar. El token aleatorio no necesita además un password. |
| Config | **Del deploy** (env, validada con Zod) separada de **la del canal** (en la base y editable desde el front: `OBS_*`, `AI_*`, `VALORANT_*`). | Un streamer que instala la app no edita un `.env`. |
| Migraciones | **No hay migraciones versionadas por ahora.** `schema.ts` describe solo el schema actual. Los cambios en la base local se hacen con un script único fuera del repo, o con export, base nueva e import. Las migraciones se suman en B2 con el `Migrator` de Kysely. | Todavía no hay deploy ni bases ajenas. Un runner propio sobre `sqlite3` se iba a tirar al pasar a Kysely. |
| Distribución | La app de Electron **se distribuye**. El tema del client secret y el Device Code Flow **queda para el final** (B8). | Cambia mucho la lógica de auth y hoy limitaría lo que puede hacer el bot. |

## Hallazgos para tener en cuenta

- **Cifrado** ([src/utils/encryption.ts](../src/utils/encryption.ts)): AES-256-CBC sin autenticación. El access token y el refresh token **comparten IV** ([src/db/tokensdb.ts](../src/db/tokensdb.ts)). Si falta `ENCRYPTION_KEY`, cifra con `sha256('')` sin avisar. Se resuelve en A1b y A2.
- **Estado global**: `process.env` se modifica en runtime (`BROADCAST_USERNAME`, `BROADCAST_ACCOUNT_ID`), y hay singletons (`Stream.shared`, `TwitchChatService.shared`) y estado de módulo en `events.ts`. Por eso `start.ts` usa imports dinámicos en un orden fijo.
- **tmi.js**: el core solo usa `chat.say`, así que el `ChatPort` es chico.
- **Overlay**: el mismo `BOT_EVENTS_PASSWORD` se usa como password de obs-websocket y se inyecta en el HTML que se sirve sin autenticación ([obsViews/botEventsHandler.html](../obsViews/botEventsHandler.html)). En cloud el servidor nunca debe servir el password de OBS.
- **Endpoint commands**: en cloud multi-tenant son un riesgo de SSRF y de abuso (hacen falta allowlist o bloqueo de IPs privadas y metadata, timeouts, tamaño máximo y cuotas).
- **Schema**: hoy las bases viejas no se migran (`CREATE TABLE IF NOT EXISTS`). Se resuelve en B2, y tiene que estar resuelto antes del primer release o deploy.

## Plan A: core inicial (multicanal)

Cada paso es un PR chico, con los tests en verde y el README actualizado. Antes de cada paso que toque la base: `yarn backup`.

| # | Paso | Detalle |
|---|---|---|
| A1 | Schema multicanal | Tabla `bot`. `chat_channel_settings` suma `bot_id` y `overlay_token`. La fila de `bot_user` pasa a ser un `user` (con `twitch_id` y `username`) más un `bot`. Los tokens de `bot_tokens` pasan a `oauth_tokens` de ese `user`. Se eliminan `bot_user` y `bot_tokens`, y se asigna el bot al canal existente. Ajustar export/import y [src/db/botUser.ts](../src/db/botUser.ts). |
| A1b | Cifrado | AES-256-GCM con un IV de 12 bytes nuevo **por campo**. Una sola columna por valor con formato `v1:<iv>:<tag>:<ciphertext>`, sin las columnas `iv_*`. El código solo conoce GCM. Los datos cifrados de la base local (`oauth_tokens` y `user_variable`) se pasan a GCM con un script único fuera del repo, o se vuelven a cargar (re-login y `yarn variable:set`). La clave queda preparada para versionarse y rotarse. Va junto con A1 o justo después, para no tocar los tokens dos veces. |
| A2 | Config centralizada | `AppConfig` validado con Zod (**dependencia nueva: pedir aprobación**) y cargado una sola vez. Se eliminan los `process.env` que se modifican en runtime y los imports dinámicos de `start.ts`. El bot no arranca si `ENCRYPTION_KEY` falta o es débil. |
| A3 | Tipos de dominio | `ChatMessage`, `ChatUser` y `TwitchEvent`. La traducción desde tmi y EventSub se hace en los bordes, y `tmi` desaparece de las acciones y del dispatcher. |
| A4 | `ChatPort` | Reemplaza los `chat.say` directos. |
| A5 | `ChannelContext` | Broadcaster, bot, settings y estado online del canal. Reemplaza `Stream.shared` y las lecturas de `BROADCAST_*` / `BOT_*`. |
| A6 | Repos con interfaz | Las funciones de `src/db/*` se agrupan en repos que se inyectan (todavía con sqlite3). |
| A7 | Runtime por canal | Un `ChannelRuntime` por canal (EventSub del broadcaster con su deduplicación y reintentos, timers, expiración de listas, conversación de IA) y un `ChatConnection` por bot que entra a N canales. |
| A8 | `BotSupervisor` | Arranca todos los canales habilitados; `yarn start` deja de recibir un username. Apagado limpio con `SIGTERM`. |
| A9 | Alta de canales | `yarn channel:add <broadcaster> [bot]` con el login actual parametrizado por canal. Si el bot es el mismo broadcaster, se piden los scopes combinados. |
| A10 | WS de eventos multicanal | Lo descrito en "Decisiones tomadas". Al HTML solo le cambia la URL; el resto del overlay se revisa en B5. |

## Plan B: largo plazo

1. **Monorepo con Nest**: `apps/api`, `apps/bot`; `libs/core`, `libs/db`, `libs/twitch`, `libs/contracts`. Modos de arranque `all`, `api` y `bot`, con el bus en memoria. Una sola imagen Docker con tres entrypoints.
2. **Datos**: Kysely con schema portable entre SQLite y Postgres. Migraciones versionadas con el `Migrator` de Kysely, donde la `001` es el schema de ese momento (**obligatorio antes del primer release o deploy**). Sacar lo propio de SQLite (`COLLATE NOCASE`, `CHECK ... GLOB`, `AUTOINCREMENT`). Los tests de CI también corren contra Postgres. La config del canal pasa del `.env` a la base.
3. **API**: OAuth web (`/auth/twitch/login` y `/auth/twitch/callback`; el servidor arranca aunque no haya tokens). CRUD de comandos, eventos, timers, listas y variables, estado del bot, `/health`, gateway WS, y login con Twitch para el panel (el broadcaster y los mods que habilite). Un **único dueño del refresh** de tokens: el bot-worker.
4. **Front**: React + Vite + TanStack Query, con los contratos tipados desde `libs/contracts`. Settings, comandos, onboarding y URL del overlay.
5. **Overlay HTML**: el password de OBS pasa al lado del cliente y deja de salir del servidor.
6. **Cloud (AWS)**: primero la variante simple (EC2 o Lightsail con docker compose, SQLite, Litestream a S3, y S3 + CloudFront para el front). Después ECS (api con N réplicas, bot con 1 task) + RDS + bus + Secrets Manager. EventSub chat con bot compartido (`user:bot` / `channel:bot`) en lugar de tmi.js. Reforzar el multi-tenant (SSRF, cuotas, sharding por canal).
7. **Electron**: Nest en modo `all` dentro de un `utilityProcess`, SQLite en `userData`, `safeStorage` para la clave, electron-builder, `@electron/rebuild`, firma (Azure Trusted Signing / Apple notarization), `electron-updater`, backup antes de migrar y onboarding.
8. **Client secret / Device Code Flow**: app de Twitch **Public** para desktop (sin secret; los refresh tokens son de un solo uso) y **Confidential** para cloud.

## Backups

- `yarn backup [file.db]` deja un snapshot consistente (`VACUUM INTO`) en `backup/database-<fecha>-<hora>.db`. Se puede correr con el bot andando.
- `yarn export <username>` escribe en `backup/<username>.json`.
- `backup/` está ignorado por git. Un backup solo se puede leer con la misma `ENCRYPTION_KEY`.
