# Roadmap de reestructuración

Objetivo: que el bot sea **multicanal** y que el mismo código corra en **local** (más adelante empaquetado en **Electron** y distribuido a otros streamers) y en **remoto** (**AWS**), con una **API** y un **front** separados.

> Para retomar en un chat nuevo: leer este archivo y [CLAUDE.md](../CLAUDE.md). El Plan A está completo (**A1 a A10**; sus detalles quedan en el historial de git y en CLAUDE.md). El paso siguiente es **B1**.

## Estado actual (04/12/2026)

- Branch de trabajo: `chore/structure-upgrade` (no es `main`). A2 está en `ad0f60f`; A3 y A4, en `8f07209`; A5, en `c2b2dda`; A6, en `4a8c256`; A7, en `bc74df5`; A8, en `6b611a3`; A9, en `9193d47`; A10, en `c7a1f48`.
- `database.db` (raíz) es la base que usa el bot y coincide con [src/db/schema.ts](../src/db/schema.ts). **No borrarla.** Último backup: `backup/database-20261204-155734.db`.
- `yarn verify` en verde (799 tests).
- A3 y A4 dejaron:
  - [src/domain/](../src/domain/): `ChatUser`, `ChatMessage`, `ChatPort` y `TwitchEvent`. El core (acciones, dispatcher, permisos, IA, timers y listas) ya no importa tmi.js.
  - Bordes: [chatMapper.ts](../src/services/twitch/chatMapper.ts) (de los tags de tmi a `ChatUser`, con el canal sin `#`) y [eventSubMapper.ts](../src/services/twitch/eventSubMapper.ts) (de la notificación de EventSub a `TwitchEvent`). `ChatConnection.chat` es un `ChatPort` que nunca rechaza; si el chat no está conectado, avisa con un warning.
  - Cambio de comportamiento: los founders con la suscripción activa ahora tienen el rol `SUBSCRIPTOR` (antes quedaban en `BASIC`).
- A5 dejó:
  - [src/domain/channel.ts](../src/domain/channel.ts): `ChannelContext` (`name`, `broadcaster`, `bot`, `stream.isOnline`). Lo arma [src/services/channelContext.ts](../src/services/channelContext.ts) desde la base, después de los logins, y `start.ts` lo pasa a `startApplication(channel)`.
  - El core (dispatcher, acciones, eventos, timers, listas, IA, roles y variables de request) recibe el canal explícito. Se borraron `Stream.ts` (pasó a [streamStatus.ts](../src/services/twitch/streamStatus.ts)), la caché `accounts.ts` y `getConfiguredChatCommandOwner*`. La IA arma los comandos ejecutables por canal, en vez de usar un `Set` global.
  - Los settings no se copian al contexto: se leen con `channel.repos.channelSettings.getChannelSettings(channel.broadcaster.twitchId)` hasta B2.
- A6 dejó:
  - [src/db/database.ts](../src/db/database.ts): `Database` (`run`, `get`, `all`, `close` con promesas) sobre una conexión de sqlite3. [src/db/index.ts](../src/db/index.ts) ya no abre nada al importarse: exporta `openDatabase()`.
  - Cada módulo de `src/db/*` exporta una interfaz `XRepository` y `createXRepository(db, deps)`. Las cachés (permisos, settings, comandos) viven en cada instancia. [src/db/repositories.ts](../src/db/repositories.ts) arma todos con `createRepositories(db)`. Los helpers puros, constantes y errores siguen exportados a nivel de módulo.
  - `ChannelContext.repos` lleva los repos al core (`channel.repos.chatCommands...`). `auth.ts` y la conexión del chat reciben `repos`; `loadChannelContext(repos, username)`.
  - `start.ts` abre la conexión, crea el schema y los repos, y la cierra solo si el arranque falla. Los scripts validan los argumentos antes de abrir la base y la cierran en un `finally`.
  - `src/domain/channel.ts` importa el tipo `Repositories` de `src/db`: en B1 los ports pasan al core y la dependencia se invierte.
- A7 dejó:
  - [src/services/twitch/chatConnection.ts](../src/services/twitch/chatConnection.ts): `ChatConnection` reemplaza al singleton `TwitchChatService`. Hay una por bot; `join(canal, handler)` registra canales, un solo cliente de tmi.js entra a todos y cada mensaje va al handler de su canal. Tiene `stop()`.
  - [src/runtime/channelRuntime.ts](../src/runtime/channelRuntime.ts): `ChannelRuntime` por canal, con `handleMessage`, `ChatTimerScheduler`, `ChatListExpiration`, `EventSubConnection` (deduplicación y reintentos propios) y su `AiSession` (cola y memoria). `start()` y `stop()` (`stop` cancela intervals, el WebSocket y las reconexiones pendientes).
  - `ChannelContext.timers` es el port `ChannelTimers`: el runtime pone su scheduler y `!addtimer`/`!removetimer` llaman `channel.timers.reload()`. Sin runtime es `IDLE_CHANNEL_TIMERS` (no hace nada; el runtime carga los timers al arrancar).
  - [src/bot.ts](../src/bot.ts) arma una `ChatConnection` y un `ChannelRuntime` para el canal de `yarn start`. Arrancar varios canales y el apagado con `SIGTERM` quedan para A8.
  - Errores del handler de mensajes, sincrónicos o rechazos, ahora se loguean con el error (antes un rechazo quedaba sin manejar).
- A8 dejó:
  - [src/runtime/botSupervisor.ts](../src/runtime/botSupervisor.ts): `BotSupervisor.load(repos)` arma un contexto por canal listo (`channels.getReadyChannels()`: bot asignado y tokens guardados del broadcaster y del bot; sin columna `enabled` ni cambio de schema) y rechaza si no hay ninguno. `start()` chequea cada stream, conecta una `ChatConnection` por bot (entra a todos sus canales) y arranca un `ChannelRuntime` por canal; uno que falla se loguea y no frena a los demás. `stop()` frena todo. `src/bot.ts` se borró.
  - Tokens en tiempo de ejecución por cuenta: `getAccountTokens(repos, account)` (`auth.ts`) carga por Twitch ID, valida que el token sea de esa cuenta, refresca y nunca abre un login. Lo usan EventSub, el stream, el chat, las variables `{TWITCH_*_ACCESS_TOKEN}` y `chat-text` (que ya no usa `activeChannel`).
  - Apagado: `SIGTERM`/`SIGINT` (una vez) frenan el supervisor, cierran el WS del overlay (`stopBotEventsServer`) y el servidor HTTP (`startObsViewsServer` devuelve el server), y después la base.
  - Pendiente: dos refresh simultáneos de la misma cuenta pueden pedir tokens dos veces.
- A9 dejó:
  - `yarn channel:add <broadcaster> <bot>` ([src/scripts/addChannel.ts](../src/scripts/addChannel.ts)): loguea al broadcaster (crea la fila del canal) y después al bot (lo asigna). `yarn start` no recibe argumentos; se borró `src/config/activeChannel.ts` (y su mock en los tests).
  - Login por cuenta explícita (`ensureBroadcasterLogin`, `ensureBotLogin` en `auth.ts`), con `force_verify=true`. Si Twitch autoriza otra cuenta, o la cuenta guardada con ese username tiene otro Twitch ID, o faltan scopes, no se guarda nada.
  - Scopes por cuenta = unión de sus roles (`getScopesForRoles`, roles con `channels.getAccountRoles`): un broadcaster que además es bot de otro canal tiene un solo token con todos los scopes. Si los tokens guardados ya tienen todos, no se pide login. Los scopes se chequean solo en el login (con `/oauth2/validate`), no en tiempo de ejecución.
  - El bot puede ser la misma cuenta del broadcaster. En ese caso `ChannelRuntime` solo toma como del bot lo que tiene `self`, así que los mensajes del broadcaster siguen corriendo comandos (con rol `BROADCASTER`) y la IA.
  - `tokensdb.ts` es por cuenta: `loadAccountTokens(twitchId)`, `saveAccountTokens(identity, tokens)`, `deleteAccountTokens(twitchId)`. `yarn deleteUserTokens <username>` borra solo los tokens de esa cuenta. `yarn import` de un canal que no está en la base loguea solo al broadcaster.
- A10 dejó:
  - `ChannelContext.id`: el `user.id` del broadcaster en la base (no el Twitch ID), para todo lo que es por canal y no es una llamada a Twitch. Así no depende de la plataforma (Kick, multiplataforma).
  - [botEvents.ts](../src/services/botEvents.ts): `BotEventsServer` (sin estado de módulo) acepta overlays en `/events/<overlay_token>`, agrupados por `channel.id`, varios por canal y solo del servidor al cliente. Un token inválido o desconocido se corta con 1008. Se sacó el handshake con password del WS y el reinicio del server cuando falla un envío.
  - El core manda los eventos por el port `channel.overlay.commandExecuted` (`ChannelOverlay`; sin server es `IDLE_CHANNEL_OVERLAY`). `BotSupervisor.load(repos, overlays)`.
  - La página del overlay se sirve en `/overlay/<overlay_token>` (`/` da 404). Al HTML solo le cambió la URL del WS y dejó de mandarle el password al bot.
  - `yarn overlay:url <broadcaster> [--regenerate]` imprime la URL (y `yarn channel:add` también). Como el script corre en otro proceso, el bot cierra los overlays con un token regenerado cuando manda el siguiente evento del canal (relee el token en cada envío). Con la API (B3) se puede cortar en el momento.

## Decisiones tomadas

| Tema | Decisión | Motivo |
|---|---|---|
| Arquitectura | **Core** en TypeScript puro + **adapters** (Twitch, DB, HTTP, IA) mediante *ports*. | El core se testea sin I/O, y la CLI, la API y el bot lo comparten. |
| Casos de uso | El chat y la API REST llaman a los **mismos servicios** (`!addcommand` y `POST /commands` terminan en `CommandService.create`). | No duplicar validaciones ni reglas. |
| Framework | **Nest**, solo en las apps (`apps/api`, `apps/bot`). El core no usa decorators. | El autor ya conoce Nest. Hay que sumar `unplugin-swc` en Vitest por `emitDecoratorMetadata`. |
| Procesos | Dos procesos posibles, **`api`** y **`bot`**, más un modo **`all`** (uno solo). El core es una librería, no un servicio. | Deployar la API sin cortar el chat. El bot no se replica: cada canal tiene una sola conexión. |
| Comunicación | Port `EventBus` / `BotControl`: en memoria en modo `all`; Redis o Postgres `LISTEN/NOTIFY` en modo separado. | Recargar timers, mandar mensajes desde el panel y emitir eventos en vivo al front. |
| Base de datos | **SQLite** en local y Electron, **Postgres** en cloud separado. Queries con **Kysely** y schema portable. | Electron necesita SQLite; con procesos separados en AWS no se puede compartir un archivo. |
| Bot ↔ canal | Tabla **`bot (id, user_id UNIQUE → user)`**, como extensión de `user` (sin identidad propia). `chat_channel_settings.bot_id → bot`, **sin UNIQUE y nullable**: cada canal tiene 1 bot y 1 bot puede servir N canales. La fila del canal se crea en el login del broadcaster con `bot_id` en `NULL`, y el bot se asigna cuando se loguea. La FK no tiene `ON DELETE`: no se puede borrar un bot que todavía tiene canales. El bot puede ser la misma cuenta del broadcaster (A9). | Un bot es una cuenta de Twitch más: comparte `user` y `oauth_tokens`, y no se duplican tokens ni identidad. El token de una cuenta lleva los scopes de todos sus roles. |
| Settings del canal | Las columnas de settings son `NULL` hasta que el broadcaster las cambia, y `NULL` significa el default. El import nunca borra la fila del canal, porque tiene `bot_id` y `overlay_token`. | Como la fila del canal existe siempre, sin esto el import sin `--force` nunca aplicaría los settings del archivo. |
| WS de eventos | Un solo servidor con ruta **`/events/<overlay_token>`**. El token es **aleatorio** (32 bytes de `crypto.randomBytes`, base64url), está en `chat_channel_settings.overlay_token UNIQUE`, se puede **regenerar** y al regenerarlo se cortan las conexiones abiertas. Permite varios clientes por canal. Solo va del servidor al cliente. | Se descartó el hash del `id`: el `id` es autoincremental y el repo es público, así que se puede adivinar. El token aleatorio no necesita además un password. |
| Config | **Del deploy** (env, validada con Zod) separada de **la del canal** (en la base y editable desde el front: `OBS_*`, `AI_*`, `VALORANT_*`). | Un streamer que instala la app no edita un `.env`. |
| Migraciones | **No hay migraciones versionadas por ahora.** `schema.ts` describe solo el schema actual. Los cambios en la base local se hacen con un script único fuera del repo, o con export, base nueva e import. Las migraciones se suman en B2 con el `Migrator` de Kysely. | Todavía no hay deploy ni bases ajenas. Un runner propio sobre `sqlite3` se iba a tirar al pasar a Kysely. |
| Distribución | La app de Electron **se distribuye**. El tema del client secret y el Device Code Flow **queda para el final** (B8). | Cambia mucho la lógica de auth y hoy limitaría lo que puede hacer el bot. |

## Hallazgos para tener en cuenta

- **Estado global**: la IA todavía guarda a nivel de módulo el modelo elegido y su límite de contexto (`aiClient.ts`), que dependen de `AI_URL` y no del canal.
- **Settings del canal en el env**: `OBS_*`, `AI_*`, `VALORANT_*` y `BOT_EVENTS_*` siguen en `AppConfig` (secciones `overlay` y `ai`). Pasan a la base en B2.
- **tmi.js**: el core solo usa `chat.say`, así que el `ChatPort` es chico.
- **Overlay**: el mismo `BOT_EVENTS_PASSWORD` se usa como password de obs-websocket y se inyecta en el HTML que se sirve sin autenticación ([obsViews/botEventsHandler.html](../obsViews/botEventsHandler.html)). En cloud el servidor nunca debe servir el password de OBS.
- **Endpoint commands**: en cloud multi-tenant son un riesgo de SSRF y de abuso (hacen falta allowlist o bloqueo de IPs privadas y metadata, timeouts, tamaño máximo y cuotas).
- **Bot = broadcaster**: el trigger de la IA es `@<bot username>`, así que si el bot es el propio streamer, cualquier viewer que lo arrobe dispara la IA. Si molesta, hace falta un trigger configurable por canal (B2).
- **Schema**: hoy las bases viejas no se migran (`CREATE TABLE IF NOT EXISTS`). Se resuelve en B2, y tiene que estar resuelto antes del primer release o deploy.

## Plan A: core inicial (multicanal)

Cada paso es un PR chico, con los tests en verde y el README actualizado. Antes de cada paso que toque la base: `yarn backup`.

| # | Paso | Detalle |
|---|---|---|
| ~~A3~~ | Tipos de dominio (**hecho**) | `ChatMessage`, `ChatUser` y `TwitchEvent`. La traducción desde tmi y EventSub se hace en los bordes, y `tmi` desaparece de las acciones y del dispatcher. |
| ~~A4~~ | `ChatPort` (**hecho**) | Reemplaza los `chat.say` directos. |
| ~~A5~~ | `ChannelContext` (**hecho**) | Broadcaster, bot y estado online del canal. Reemplaza `Stream.shared`, la caché de cuentas y el uso de `getBroadcasterUsername` en el core. |
| ~~A6~~ | Repos con interfaz (**hecho**) | Las funciones de `src/db/*` se agrupan en repos que se inyectan (todavía con sqlite3). La conexión se abre al arrancar, no al importar `src/db/index.ts`. |
| ~~A7~~ | Runtime por canal (**hecho**) | Un `ChannelRuntime` por canal (EventSub del broadcaster con su deduplicación y reintentos, timers, expiración de listas, conversación de IA) y un `ChatConnection` por bot que entra a N canales. |
| ~~A8~~ | `BotSupervisor` (**hecho**) | Arranca todos los canales habilitados; `yarn start` deja de recibir un username. Apagado limpio con `SIGTERM`. |
| ~~A9~~ | Alta de canales (**hecho**) | `yarn channel:add <broadcaster> <bot>` con login por cuenta explícita; se borró `activeChannel.ts`. Scopes por cuenta = unión de sus roles, así que el bot puede ser el mismo broadcaster. |
| ~~A10~~ | WS de eventos multicanal (**hecho**) | Lo descrito en "Decisiones tomadas". Al HTML solo le cambia la URL; el resto del overlay se revisa en B5. |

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
