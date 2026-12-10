# Roadmap

Objetivo: un bot **multicanal** cuyo mismo código corra como **ejecutable local** (un streamer lo instala y lo usa sin tocar un `.env`) y en un **servidor** (AWS), con una **API** y un **front** separados del bot.

> Para retomar en un chat nuevo: leer este archivo y [CLAUDE.md](../CLAUDE.md). Cada paso se hace en una conversación nueva y, al terminarlo, se actualiza este archivo (✅, "Cómo quedó" y esta línea).
>
> **Estado (08/12/2026)**: los Planes A y B están en `main` (el B entró con el PR #4). **El Plan C se hace en la rama `feat/panel-ui`**, en el repo principal (nada de worktrees), con su propio roadmap: [ROADMAP-C.md](ROADMAP-C.md). `database.db` está en `004`: el próximo `yarn start` aplica las migraciones pendientes, incluida `010_overlay_configuration`, que mueve el token desde `chat_channel_settings` a `overlay` preservando las URLs; el runner genera su backup antes de migrar. Entorno: Node 26 LTS (`.nvmrc`); Node 25+ no trae Corepack, así que Yarn se instala con `npm install -g corepack` + `corepack enable`. Al actualizar a B8/B9, revisar las instrucciones de callback OAuth de arriba. **El Plan C está completo** (C0 a C4); falta probar con Twitch de verdad el login del panel, el alta, la edición de contenido y las páginas de C4 antes de mergear `feat/panel-ui`. **El Plan D está implementado en `chore/overlay`** (ver [ROADMAP-OVERLAY.md](ROADMAP-OVERLAY.md)): el overlay ya no llama a OBS (D1 se resolvió borrando obsViews y `BOT_EVENTS_PASSWORD`), los triggers son tipados (comando por ID con FK en cascada), y el export es un ZIP con los archivos del overlay. Falta aplicar las migraciones `010`–`015` a `database.db` (con backup y el bot parado), recrear como elementos los overlays viejos (`!tts`, `!eventtts`, `!clip`, `!topclip`, `!agenterandom`), correr `yarn export` y probar en OBS con eventos reales. **El Plan E (app de escritorio, solo Electron) está planificado** en [ROADMAP-E.md](ROADMAP-E.md), en la rama `feat/desktop` (sale de `main` cuando entre `chore/overlay`); el próximo paso es E1.

## Reglas para cada paso

1. **El bot sigue andando en local al terminar cada paso**: `yarn start` levanta todos los canales listos, y los scripts (`channel:add`, `export`, `import`, `backup`, etc.) siguen funcionando. No hay pasos "a medio camino" que dejen el bot roto hasta el siguiente.
2. Cada paso es un PR chico, con `yarn verify` en verde, y el README y CLAUDE.md actualizados. Antes de cada paso que toque la base: `yarn backup`.
3. **Pensado para empaquetar**: nada depende del `cwd` ni de que exista el repo (rutas de datos y de assets resueltas desde un lugar configurable), nada corre con `ts-node` en producción, no se suman dependencias nativas sin confirmar que se pueden recompilar para Electron, y todo lo que arranca algo tiene su `stop()`.
4. **Una sola base de código, varias formas de correr** (ver "Modos de ejecución"). Nada de `if (electron)` en el core: las diferencias viven en la app que arma todo.
5. Lo que es por canal se indexa por `channel.id` (el `user.id` de la base), no por el Twitch ID. No hay estado de módulo por canal.
6. Sin SQL propio de SQLite en código nuevo (ver B3).

## Estructura actual (`chore/structure-upgrade`, 06/12/2026)

Monorepo con yarn workspaces (`@runge-bot/*`) y project references (`yarn build` = `tsc -b`). Un solo proceso Node (TypeScript, salida CommonJS con `module: nodenext`): un server Nest que, en modo `all`, corre todos los canales listos (puede no haber ninguno) y sirve el panel (`apps/web`), el login de Twitch, la API del panel con su WS de eventos, el overlay y sus eventos en un solo puerto (`PORT`). `yarn verify` en verde (1075 tests). `database.db` (raíz) es la base que usa el bot: **no borrarla**.

```mermaid
flowchart LR
  start[start.ts] --> db[(database.db<br/>SQLite)]
  start --> nest[Nest app<br/>SERVER_MODE]
  nest --> sup[BotModule<br/>BotSupervisor]
  sup --> cc[ChatConnection<br/>una por bot]
  cc --> irc[Twitch IRC<br/>tmi.js]
  sup --> rt[ChannelRuntime<br/>uno por canal]
  rt --> es[EventSub WS<br/>del broadcaster]
  rt --> core[core: dispatcher,<br/>acciones, timers,<br/>listas, IA]
  core -->|ChatPort| cc
  core -->|ChannelOverlay| bev[BotEventsServer<br/>WS /events/token]
  nest --> api[ApiModule, PORT<br/>/health, /auth/twitch/*,<br/>/api/*, /overlay/token]
  api -->|upgrade| bev
  api -->|upgrade| pev[PanelEventsGateway<br/>WS /api/events]
  api -->|BotControl| sup
  sup -->|EventBus| pev
  web[apps/web<br/>panel] -->|cookie de sesión| api
  api -->|estáticos en /| web
  cli[scripts CLI] --> db
  cli -->|server andando| api
  cli -->|si no| login[callback efímero<br/>127.0.0.1:PORT]
```

### Carpetas

| Workspace | Qué tiene | Depende de |
|---|---|---|
| [libs/core](../libs/core/src/) | `domain/` (tipos sin transporte, `ChannelContext`, entidades, ports de storage, `HttpClient`), `useCases/` (servicios), `commandDispatcher.ts`, `actions/` (built-ins, acciones de eventos, roles), `configuration/` (constantes del dominio), `services/` (templates y requests, timers, expiración de listas, IA) y `utils/` (logger, texto, `delay`). | nada propio (`winston`) |
| [libs/config](../libs/config/src/) | `appConfig.ts` (el `.env` de la raíz validado con Zod; único lector de `process.env`), `paths.ts` (único lugar que arma rutas: `DATA_DIR`, y assets desde la raíz del repo) y `overlayUrls.ts` (`getOverlayPageUrl`). | nada propio (`dotenv`, `zod`) |
| [libs/contracts](../libs/contracts/src/) | Schemas Zod y tipos de la API del panel: `session.ts`, `channels.ts` (cuerpos y respuestas de `/api/channels/:channelId/...`) y `events.ts` (mensajes del WS `/api/events`). | nada propio (`zod`) |
| [libs/db](../libs/db/src/) | `Database` (Kysely sobre `better-sqlite3`), un `createXRepository` por grupo de tablas que implementa su port, `createRepositories`, migraciones (`migrate.ts` + `migrations/`), export/import, cifrado (`encryption.ts`). | core, config |
| [libs/twitch](../libs/twitch/src/) | Tokens (`auth.ts`: validar, refrescar, `createAccountTokenStore` con un lock por cuenta), login (`loginFlow.ts`: `LoginFlow`; `loginPages.ts`: páginas del callback y el server efímero de los scripts, que imprimen la URL del login), EventSub, chat (`chatConnection.ts`), estado del stream, mappers de tmi.js y EventSub, login del panel (`panelLogin.ts`). | core, config |
| [apps/server](../apps/server/src/) | `start.ts` + `index.ts` (arranque de la app Nest según `SERVER_MODE` y apagado), `modules/` (`AppModule`, `SharedModule` con repos, tokens, `BotEventsServer` y `EventBus`; `BotModule` con `BotService` = `BotControl`; `ApiModule` con health, logins, sesión y API del panel (`api/channels/`), WS del panel y overlay), `runtime/` (`BotSupervisor`, `ChannelRuntime`), `services/` (`channelContext.ts`, `httpClient.ts` con axios, `botEvents.ts`, `eventBus.ts`). | todo |
| [apps/cli](../apps/cli/src/) | Los scripts (`accountLogin.ts`: login delegado al server o con callback propio): `channel:add`, `channel:config`, `export`, `import`, `backup`, `variable:*`, `overlay:url`, `chat-text`, `deleteUserTokens`. Corren desde `apps/cli/dist/`. | core, config, db, twitch |
| [apps/web](../apps/web/src/) | El panel (C1b): React + Vite + TanStack Query y Router, `apiClient`, sesión y login, layout, inicio del canal y el WS de eventos. Fuera de `tsc -b`: `yarn build:web` lo deja en `apps/web/dist`, que el server sirve en `/`. | contracts |

Fuera de los workspaces: [data/](../data/) (`command-permissions.json`, seed de roles y permisos), [tests/](../tests/) (Vitest con proyectos `unit` e `integration`, base en memoria, MSW; importan las libs como `@runge-bot/...` resueltas a `src/`), `.env`, `database.db` y `backup/`.

### Base de datos

Tablas: `user`, `bot`, `oauth_tokens`, `chat_channel_settings` (settings por canal y `bot_id`), `overlay` (uno por canal: token y lienzo), `overlay_trigger`, `overlay_element`, `overlay_asset`, `chat_permission_role`, `chat_permission_role_alias`, `chat_permission_access`, `chat_builtin_command_permission`, `chat_command_value`, `chat_command_alias`, `chat_command_default_value`, `chat_event`, `chat_timer`, `chat_list`, `chat_list_item` y `user_variable`. Diagrama ER en el [README](../README.md).

### Config (`.env`)

- **Del deploy**: `DATA_DIR`, `ENCRYPTION_KEY`, `DISTRIBUTION` (`server` | `desktop`, default `server`), `PRIVATE_CLIENT_ID` + `PRIVATE_CLIENT_SECRET` (con `server`), `PUBLIC_CLIENT_ID` (con `desktop`), `LOGIN_REDIRECT_URI` (opcional; default `http://localhost:<PORT>/auth/twitch/callback`), `PORT` (default 6789), `SERVER_MODE` (`all` | `api` | `bot`, default `all`), `AI_TIMEOUT_MS`, `AI_LOG_TOKEN_USAGE`.
- **Del deploy, opcional**: `BOT_EVENTS_URL` (vacía, el overlay se conecta al mismo host y puerto del que cargó).
- **Settings del canal** (en la base, con `yarn channel:config` o `PUT /api/channels/:id/settings/:key`): `allowModAdminCommands`, `aiUrl`, `aiModel`, `aiMemoryMessages`, `aiTrigger`, `allowModPanel`.
- **Overlay**: todo lo que muestra vive en la base (`overlay*`), editado desde el panel.

### Lo que hoy impide empaquetar o deployar

| Problema | Dónde | Se resuelve en |
|---|---|---|
| (nada pendiente del overlay: el password de OBS se fue con D1) | | |

## A dónde vamos

### Estructura objetivo

Monorepo con yarn workspaces. El core es una librería; las apps la arman.

```
libs/
  core/        dominio, ports, casos de uso (CommandService, ...), dispatcher, templates, IA. Sin I/O ni decorators.
  db/          Kysely: repos que implementan los ports del core, migraciones, dialectos SQLite y Postgres.
  twitch/      OAuth, EventSub, chat (tmi.js; más adelante EventSub chat), estado del stream.
  contracts/   tipos y schemas Zod compartidos por la API, el front y el overlay.
apps/
  server/      Nest: módulos Bot (supervisor) y Api (REST, WS, OAuth, estáticos). Modos all | api | bot.
  cli/         los scripts actuales, sobre los mismos casos de uso.
  web/         front (React + Vite + TanStack Query).            → Plan C
  overlay/     overlay para OBS.                                 → Plan D
  desktop/     Electron: levanta apps/server en modo all.        → Plan E
```

### Modos de ejecución

| Modo | Procesos | Base | Bus | Front y overlay |
|---|---|---|---|---|
| **Dev local** (`yarn start`) | uno, modo `all` | SQLite (`DATA_DIR`) | en memoria | servidos por el server en un solo puerto |
| **Ejecutable** (Electron) | uno, modo `all` en un `utilityProcess` | SQLite en `userData` | en memoria | el server; la ventana abre el front |
| **Servidor simple** | uno, modo `all` en Docker | SQLite + Litestream a S3 | en memoria | S3 + CloudFront, o el server |
| **Servidor separado** | `api` (N réplicas) + `bot` (1) | Postgres | Postgres `LISTEN/NOTIFY` o Redis | S3 + CloudFront |

```mermaid
flowchart TB
  subgraph server[apps/server]
    api[ApiModule<br/>REST, WS, OAuth]
    bot[BotModule<br/>BotSupervisor]
    api <-->|EventBus / BotControl| bot
  end
  web[apps/web] --> api
  overlay[apps/overlay] --> api
  cli[apps/cli] --> core
  api --> core[libs/core<br/>casos de uso]
  bot --> core
  core -->|ports| db[libs/db]
  bot --> twitch[libs/twitch]
  db --> sqlite[(SQLite)]
  db --> pg[(Postgres)]
```

## Decisiones tomadas

| Tema | Decisión | Motivo |
|---|---|---|
| Orden | **Local primero.** El backend queda listo para empaquetar (B); después UI (C), overlay (D), ejecutable (E) y servidor (F). | El caso principal es el streamer que instala la app; el servidor reusa lo mismo. |
| Arquitectura | **Core** en TypeScript puro + **adapters** (Twitch, DB, HTTP, IA) mediante *ports*. | El core se testea sin I/O, y la CLI, la API y el bot lo comparten. |
| Casos de uso | El chat, la CLI y la API llaman a los **mismos servicios** (`!addcommand`, `yarn ...` y `POST /commands` terminan en `CommandService.create`). | No duplicar validaciones ni reglas. |
| Framework | **Nest** 12, solo en `apps/server`. El core no usa decorators. Inyección con `@Inject(token)` explícito en cada parámetro, sin `emitDecoratorMetadata`. | El autor ya conoce Nest. Sin metadata, Vitest (oxc de Vite 8) compila los decorators solo: no hace falta `unplugin-swc` ni `@swc/core` (nativo). Nest 12 es solo ESM y el server es CommonJS: lo carga `require(esm)` (Node ≥22.12, también en Electron). |
| Procesos | Modos **`all`**, **`api`** y **`bot`** del mismo server. El core es una librería, no un servicio. | Deployar la API sin cortar el chat. El bot no se replica: cada canal tiene una sola conexión. |
| Comunicación | Port `EventBus` / `BotControl`: en memoria en modo `all`; Postgres `LISTEN/NOTIFY` o Redis en modo separado. | Recargar timers, mandar mensajes desde el panel y emitir eventos en vivo al front. |
| Un puerto | En modo `all`, API, WS de eventos, overlay, callback de OAuth y front van por **un solo puerto HTTP**. | Un ejecutable no puede pedirle al usuario que abra o configure tres puertos. |
| Base de datos | **SQLite** en local, Electron y servidor simple; **Postgres** en servidor separado. Queries con **Kysely** y schema portable. | Electron necesita SQLite; con procesos separados no se puede compartir un archivo. |
| Migraciones | Versionadas con el `Migrator` de Kysely desde B3 (la `001` es el schema actual). Hasta entonces, los cambios en `database.db` se hacen con un script único fuera del repo. | Tienen que estar antes del primer release o deploy. Un runner propio sobre `sqlite3` se iba a tirar. |
| Bot ↔ canal | Tabla **`bot (id, user_id UNIQUE → user)`**. `chat_channel_settings.bot_id → bot`, nullable y sin UNIQUE: cada canal tiene 1 bot y un bot sirve N canales. La FK no tiene `ON DELETE`. El bot puede ser la cuenta del broadcaster. | Un bot es una cuenta más: comparte `user` y `oauth_tokens`. El token de una cuenta lleva los scopes de todos sus roles. |
| Settings del canal | Columnas `NULL` hasta que el broadcaster las cambia (`NULL` = default). El import nunca borra la fila del canal, que contiene `bot_id`; el token del overlay vive en su propia tabla. | Sin esto, el import sin `--force` nunca aplicaría los settings del archivo. |
| WS de eventos | Ruta **`/events/<overlay_token>`**; token aleatorio de 32 bytes (base64url) en `overlay.overlay_token UNIQUE`, regenerable (corta las conexiones). Varios clientes por canal, solo del servidor al cliente. | El `id` es autoincremental y el repo es público: un hash del `id` se puede adivinar. |
| Config | **Del deploy** (env validada con Zod; en Electron la arma la app) separada de **la del canal** (en la base, editable desde la CLI y el front). | Un streamer que instala la app no edita un `.env`. |
| Ejecutable | **Solo Electron**: no hay otra forma de distribuir la app de escritorio (ni Tauri, ni `pkg`/SEA, ni `yarn start` para el usuario final). Releases en GitHub con instaladores y aviso de versión nueva en el panel (detalle en [ROADMAP-E.md](ROADMAP-E.md)). | El server ya es Node + Nest + `better-sqlite3`, que Electron corre tal cual, y trae ventana, tray e instalador. |
| Distribución | Electron. `DISTRIBUTION` elige la app de Twitch: **pública** (sin secret) en el ejecutable, **privada** en el servidor. Login con Authorization Code + **PKCE** en las dos (sin Device Code Flow). | Un ejecutable no puede guardar un secret; PKCE mantiene el mismo callback y las mismas pantallas. |
| Auth del panel | **Login con Twitch** en local y en el servidor (`GET /auth/twitch/panel`, scope `user:read:moderated_channels`, mismo callback que los logins de cuentas). Sesión en memoria en una cookie `HttpOnly` + `SameSite=Strict`, sin CORS, y las escrituras con un `Origin` ajeno dan 403. Entran el broadcaster y, si el canal activa `allowModPanel`, sus mods de Twitch (sin settings, variables, overlay ni export/import). | Un solo mecanismo para el ejecutable y el servidor; los mods se leen de Twitch al loguearse, así que no hay que mantener una lista. |
| Driver de SQLite | **`better-sqlite3`** con el `SqliteDialect` de Kysely. Trae binarios precompilados (N-API): `dependenciesMeta` evita que Yarn intente compilarlo. En E1 se recompila para Electron con `@electron/rebuild`. | Kysely no trae dialecto para `sqlite3`, y uno propio era código para mantener sin ganar nada (los dos son nativos). |

## Decisiones abiertas

- **Cuándo sumar Postgres a CI** (F2): se puede adelantar si aparece SQL que no sea portable.

## Plan B: backend listo para empaquetar

Al terminar B, `yarn start` levanta un único server en modo `all` con API, bot y overlay en un puerto, el alta de canales se puede hacer por HTTP, y la base se migra sola. Todo sigue andando por CLI.

### B1. Carpeta de datos y assets ✅

- `DATA_DIR` (config del deploy; default: la raíz del repo, para que `database.db` y `backup/` no se muevan en dev) para la base, los backups y los exports. Los assets (`data/command-permissions.json`, `obsViews/`) se resuelven desde un único módulo de rutas, no con `__dirname` sueltos.
- Todos los scripts corren desde `dist/` (sin `ts-node` en producción; `yarn dev` puede seguir usándolo).
- **Bot en local**: igual que hoy. **Hecho cuando**: ningún módulo arma rutas por su cuenta y los tests cubren `DATA_DIR` distinto del cwd.

### B2. Kysely sobre SQLite ✅

- Reemplazar `Database` (`sqlite3`) por Kysely con el driver elegido. Los repos mantienen sus interfaces; cambian las implementaciones.
- Tipos de tablas de Kysely generados a mano desde `schema.ts` (todavía sin migraciones).
- **Bot en local**: misma `database.db`, mismo schema. **Hecho cuando**: no queda `sqlite3` en el código y los tests de integración pasan sin cambios de comportamiento.

### B3. Migraciones versionadas y schema portable ✅

- `Migrator` de Kysely. La `001` crea el schema actual exacto. Al arrancar sobre una base existente sin tabla de migraciones, se verifica que el schema coincide con la `001` y se la marca como aplicada; si no coincide, se aborta sin tocar nada.
- Backup automático (`VACUUM INTO` en `DATA_DIR/backup`) antes de aplicar migraciones pendientes.
- `002`: sacar `COLLATE NOCASE` (normalizar a minúsculas en el código), `CHECK ... GLOB` (validar en el código y con `CHECK` portables) y `AUTOINCREMENT`.
- Se borra `initializeDatabase` y la regla de "script único fuera del repo" de CLAUDE.md.
- **Bot en local**: `yarn start` migra `database.db` solo. **Hecho cuando**: una base creada con el schema de hoy migra a la última versión y queda igual que una base nueva.
- **Cómo quedó**: `migrateDatabase` en `src/db/migrate.ts`; las migraciones en `src/db/migrations/` (listadas en código). El adaptador de SQLite de Kysely no corre las migraciones en transacción, así que cada una se envuelve en la suya. La `002` también sacó los `DEFAULT (unixepoch() * 1000)` y vació `sqlite_sequence` (SQLite no deja borrarla); los `INSERT OR IGNORE` pasaron a `ON CONFLICT DO NOTHING`.

### B4. Ports en el core y casos de uso

Partido en tres commits en la rama, cada uno con `yarn verify` en verde.

- **Bot en local**: sin cambios de comportamiento. **Hecho cuando**: el core no importa nada de `src/db`, `src/services/twitch` ni librerías de I/O, y los built-ins solo llaman a servicios.

#### B4a. Tipos y ports en `src/domain` ✅

- Los tipos de dominio que vivían en `src/db` pasan a `src/domain`, junto con las interfaces de los repos (ports). `src/db` implementa esos ports: la dependencia se invierte. Los ports reciben `channelId` (no el Twitch ID).
- **Cómo quedó**: entidades y errores en `domain/{commands,events,timers,lists,settings,dataTransfer,accounts,permissions}.ts`; los ports y `Repositories` en `domain/ports.ts`. `users` y `permissions` devuelven `DbUserRepository` / `DbCommandPermissionRepository`, que suman el executor opcional (`trx`) que solo usa `src/db`, así Kysely no aparece en los ports. Los repos de contenido filtran por `user_id = channelId` (sin join a `user`); las cachés de comandos y settings se indexan por `channelId`. `ChatCommand` tiene `channelId` (ya no `twitchId`/`username`), y `addChatCommand` ya no recibe el username ni crea el usuario. Dos ports nuevos en el `ChannelContext`: `accessTokens.get(account)` (lo arma `channelContext.ts` sobre `getAccountTokens`; `chatCommandVariables.ts` ya no importa `twitch/auth`) y `http` (`HttpClient` en `domain/http.ts`, adapter de axios en `services/httpClient.ts`; el executor lo recibe como opción `http` y sin él un comando con request falla). El chequeo de IPs del executor ya no usa `net.isIP` (`URL` normaliza las IPv4 a dotted quad). `no-restricted-imports` en `eslint.config.mjs` impide que el core importe adapters o librerías de I/O; `aiService/aiClient.ts` queda excluido hasta B5. En los tests, `createTestChannel` trae `TEST_ACCESS_TOKENS` y el cliente de axios (MSW), y se fueron los mocks de `twitch/auth` del core.

#### B4b. Servicios de casos de uso ✅

- `src/useCases/` con `CommandService`, `EventService`, `TimerService`, `ListService`, `VariableService`, `ChannelSettingsService` y `ChannelService` (`createServices(repos)`, en el `ChannelContext` como `channel.services`), con las validaciones que hoy están repartidas entre built-ins, repos y `dataTransfer`. Los repos quedan como persistencia (el de comandos conserva su caché y su lock).
- Los built-ins quedan en parsear el texto del chat → llamar al servicio → responder, con los mismos mensajes. `!addtimer`/`!removetimer` siguen llamando a `channel.timers.reload()` (el bus es de B9).
- Tests unitarios de los servicios con repos falsos; los tests de validación de los repos pasan a los servicios.
- **Cómo quedó**: los servicios en `src/useCases/` (más `chatActions.ts` con `normalizeChatAction` y `exportFormat.ts` con `parseExportedData`, que salieron de `adminCommands` y `db/dataTransfer`). Los ports de escritura reciben valores ya normalizados (`addChatCommand(channelId, NewChatCommand)`, `addChatEvent(channelId, ChatEvent)`, `saveChatCommandDefaultValue`/`removeChatCommandDefaultValues` por `commandId`, etc.) y devuelven `boolean` donde antes tiraban "not found"; ese error lo arma el servicio. `src/db` importa las reglas puras de `useCases` (normalizar ítems y nombres), que es la dirección permitida. Los mensajes de error son los mismos; lo único nuevo es que el vencimiento de una lista se valida también fuera del chat (entero entre 1 y 527040). Los tests de integración escriben por `getBootedServices()` (helper nuevo), salvo los que simulan una acción guardada que apunta a un comando borrado, que escriben por el repo. Unitario nuevo: `tests/unit/useCases/lists.test.ts`.

#### B4c. Scripts sobre los servicios ✅

- `variable:*` → `VariableService`, `overlay:url` → `ChannelService`, `export`/`import` → `ChannelService` (envuelve a `dataTransfer`). `channel:add` y `chat-text` siguen igual (login y transporte).
- **Cómo quedó**: `variables.ts`, `overlayUrl.ts`, `exportData.ts` e `importData.ts` arman `createServices(repos)` y buscan la cuenta con `channels.findAccount`; ninguno llama a métodos de escritura de los repos.

### B5. Config del canal a la base ✅

- `OBS_*`, `VALORANT_RANDOM_PICKER_URL`, `AI_*` y el trigger de la IA pasan a columnas (o una tabla) de settings del canal, con migración. `BOT_EVENTS_PASSWORD` y `BOT_EVENTS_URL` se van en D1 (hasta entonces quedan en el env).
- Se cargan con `yarn channel:config <broadcaster> <clave> <valor>` y viajan en export/import. Los valores sensibles (claves de IA) se cifran como las variables.
- El estado de `aiClient.ts` (modelo y límite de contexto) pasa a una caché por endpoint dentro de la `AiSession` o de un servicio inyectado.
- **Bot en local**: un script único copia los valores del `.env` actual a la base. **Hecho cuando**: `AppConfig` solo tiene config del deploy.
- **Punto de partida** (lo que dejó B4):
  - Settings del canal: el tipo y los defaults en `domain/settings.ts` (hoy solo `allowModAdminCommands`), el repo con caché en `db/channelSettings.ts`, el servicio en `useCases/channelSettings.ts` y el formato de export en `useCases/exportFormat.ts` (`parseSettings`). Las columnas nuevas van en la migración `003` (más `db/tables.ts`, el ER del README y el test `creates every table`).
  - Overlay: `obsViewsServer.ts` reemplaza los `__OBS_*__`, `__VALORANT_RANDOM_PICKER_URL__` y `__AITUM_DENY_LIST__` del HTML con `getAppConfig().overlay`, igual para todos los canales; ya resuelve el canal por el token (`getChannelIdByOverlayToken`), así que puede leer los settings de ese canal. `OBS_VIEWS_PORT` y `BOT_EVENTS_PORT` son del deploy y se quedan en el env.
  - IA: `aiClient.ts` lee `getAiConfig()` y usa `axios` directo, con el modelo elegido y el límite de contexto en variables de módulo. Al pasarlo a un port (`channel.http` o uno propio), sacar su excepción de `eslint.config.mjs`. `AI_TIMEOUT_MS` y `AI_LOG_TOKEN_USAGE` pueden quedar como config del deploy; decidirlo al planear.
  - Valores sensibles: cifrar con `utils/encryption.ts`, como `db/userVariables.ts`.
- **Cómo quedó**: los valores que solo usaba el handler del overlay (`OBS_VIEWS_WS_URL`, `OBS_CLIPS_FONT_NAME`, `OBS_OFFLINE_SCENE_NAME`, `OBS_COUNTDOWN_URL`, `OBS_AITUM_OUTPUT_DENY_LIST`, `VALORANT_RANDOM_PICKER_URL`) no pasaron a la base: quedaron escritos en el HTML, y `obsViewsServer.ts` solo inyecta la URL de eventos y `BOT_EVENTS_PASSWORD`. La migración `003_channel_ai_settings` suma `ai_url`, `ai_model`, `ai_memory_messages` (`CHECK` 1 a 50) y `ai_trigger` a `chat_channel_settings`. `ChannelSettings` (`domain/settings.ts`) tiene `CHANNEL_SETTING_KEYS`; el repo pasó a `saveChannelSettings(channelId, cambios)` (`null` = default) y `getStoredChannelSettings` (solo lo seteado), con `CHANNEL_SETTING_COLUMNS` como mapa a columnas. `ChannelSettingsService` suma `setSetting`/`resetSetting` y `normalizeChannelSetting`, que también valida el export. El export lleva solo los settings seteados (antes mandaba `allowModAdminCommands: false` aunque fuera default) y el import sin `--force` completa columna por columna las que están en `NULL`. La IA: `aiClient.ts` usa `channel.http` (salió su excepción de ESLint); `HttpRequestError` suma `timedOut`; el modelo elegido y el límite de contexto viven en `AiSession.models` y se invalidan si cambian `aiUrl` o `aiModel`; sin `aiUrl` la IA está apagada; el trigger se escapa en el regex. `AI_TIMEOUT_MS` y `AI_LOG_TOKEN_USAGE` quedaron en el env como config global. `aiApiKey` quedó para más adelante. El script único (fuera del repo) copió `AI_URL` y `AI_MEMORY_MESSAGES` a `database.db` (`AI_MODEL` estaba vacío); las variables viejas del `.env` se ignoran y se pueden borrar.

### B6. Monorepo ✅

- Yarn workspaces: `libs/core`, `libs/db`, `libs/twitch`, `libs/contracts`, `apps/bot` (lo que hoy es `start.ts` + `index.ts` + `runtime/`) y `apps/cli` (los scripts). Solo se mueven archivos y se ajustan imports, tsconfig (project references) y Vitest.
- Los comandos de la raíz (`yarn start`, `yarn verify`, `yarn channel:add`, ...) siguen existiendo.
- **Bot en local**: igual. **Hecho cuando**: cada lib compila sola y sus dependencias respetan el diagrama (core no depende de nadie).
- **Cómo quedó**: workspaces `libs/core`, `libs/config` (nuevo: el core no puede depender de la config del deploy, y db, twitch y las apps la comparten), `libs/db`, `libs/twitch`, `apps/bot` y `apps/cli`, con `git mv` (se conserva el historial). `libs/contracts` no se creó: llega con su contenido en B9. Cada lib exporta `"./*"` → `dist/*.js` (más `"."` en db), así que se importa `@runge-bot/core/domain/channel`; dentro de un workspace los imports siguen relativos. `tsconfig.base.json` común, un `tsconfig.json` `composite` por workspace con sus `references`, y el de la raíz es la solución (`yarn build` = `tsc -b`); cada uno compila solo con `tsc -b <workspace>`. Para que el core no dependa de nadie hubo tres cambios de código: `ChannelContext.twitchClientId` (antes `chatCommandVariables` leía `CLIENT_ID` de la config; sin canal, `TWITCH_APP_CLIENT_ID` ahora es "unavailable" como las demás), `createAiSession(options)` con `AI_TIMEOUT_MS`/`AI_LOG_TOKEN_USAGE` que pasa `ChannelRuntime` (se fue `getAiConfig`), y `openBrowser` salió de `utils/system.ts` a `libs/twitch/src/browser.ts`. `getOverlayPageUrl` pasó de `obsViewsServer` a `libs/config` (la CLI lo usa). `.env`, `data/`, `obsViews/`, `database.db` y `backup/` siguen en la raíz: `PACKAGE_ROOT` es la raíz del repo, resuelta desde `libs/config`. Los tests quedaron en `tests/`: importan las libs por nombre de paquete (alias de Vitest y `paths` de `tsconfig.test.json` al `src`) y las apps por ruta relativa. ESLint: `libs/core` sin I/O ni otros workspaces, `libs/config` sin otros workspaces, y ninguna lib importa apps (también por ruta relativa). `yarn dev` compila todo y corre `apps/bot/src/start.ts` con ts-node-dev (solo vigila el bot, no las libs).

### B7. Server Nest en modo `all` ✅

- `apps/server` reemplaza a `apps/bot`: `BotModule` (supervisor y runtimes), `ApiModule` (por ahora `/health` y el overlay). Modos `all`, `api` y `bot`; solo `all` se usa.
- Un solo puerto HTTP: el WS de eventos y el overlay se montan en el server de Nest (`BOT_EVENTS_PORT` y `OBS_VIEWS_PORT` se reemplazan por `PORT`).
- **Bot en local**: `yarn start` levanta el server. **Hecho cuando**: el apagado con `SIGTERM` sigue cerrando todo y los tests de arranque cubren el modo `all`.
- **Cómo quedó**: `git mv apps/bot apps/server` (paquete `@runge-bot/server`). `startApplication(repos)` arma `AppModule.forMode(mode, repos)`: `SharedModule` (global: `REPOSITORIES` y `BotEventsServer`) + `ApiModule` (salvo en `bot`) + `BotModule` (salvo en `api`). En `all`/`api`, `NestFactory.create` con `ExpressAdapter` explícito, `forceCloseConnections` y `app.listen(PORT, '0.0.0.0')`; en `bot`, `createApplicationContext` (no escucha, así que los overlays no reciben eventos hasta que haya bus). `BotService` carga el supervisor en `onApplicationBootstrap` (sigue rechazando sin canales listos) y lo para en `beforeApplicationShutdown`; `OverlayEventsGateway` monta el `BotEventsServer` sobre el `upgrade` del server HTTP (`WebSocketServer({ noServer: true })`, `attach`/`stop`; se fue el reintento de arranque) y cierra los overlays antes que el HTTP. Si el init o el `listen` fallan (sin canales, puerto ocupado), se cierra la app y `startApplication` rechaza: antes, con el puerto ocupado el bot seguía sin overlay; ahora no arranca. `OverlayController` reemplaza a `obsViewsServer.ts`: `GET /overlay/:token` (404 y 500 con el JSON de Nest) y la URL del WS sale de `BOT_EVENTS_URL` o, si está vacía, del `Host` del pedido (validado; si no, `localhost:<PORT>`). `PORT` (default 6789, el puerto que ya usaba el overlay) y `SERVER_MODE` en `AppConfig.server`; `getOverlayPageUrl` usa `PORT`. `NestLogger` pasa warnings y errores de Nest al logger (descarta el log de rutas) y `abortOnError: false` evita el `process.abort()` de Nest ante un error de DI. Nest 12 es ESM: `require(esm)` lo carga desde el CommonJS, también con `yarn dev`. `experimentalDecorators` en `apps/server/tsconfig.json` y `tsconfig.test.json`. **`EventBus` / `BotControl` no se crearon**: nadie los usaba todavía; entran con su primer uso (B8: arranque en caliente de un canal; B9: recarga de timers y mensajes desde el panel). Tests: `entryPoints.test.ts` levanta Nest de verdad en `PORT=0` con el `BotSupervisor` mockeado (modos, WS en el mismo puerto, apagado, puerto ocupado) y `tests/integration/server/overlayPage.test.ts` cubre la página y las URLs; el env de tests usa `PORT=7788`. Se probó a mano el build en modo `api` sobre una copia de `database.db` (`/health`, overlay, WS con token válido y 1008 con token malo) y `yarn dev`.

### B8. Login por la web y onboarding ✅

- **Punto de partida** (lo que dejó B7): las rutas nuevas van en `ApiModule` (`apps/server/src/modules/api/`), con `@Inject(REPOSITORIES)`. El login hoy vive en `libs/twitch/src/auth.ts` (`ensureBroadcasterLogin`, `ensureBotLogin`, server temporal en `LOGIN_PORT`). `BotService` (`modules/bot/botService.ts`) es dueño del `BotSupervisor` y hoy rechaza el arranque sin canales listos (`BotSupervisor.load`): para arrancar vacío y sumar canales en caliente hace falta que el supervisor sepa agregar uno (y ahí nace `BotControl`, en memoria). `SERVER_MODE=api` sirve para probar a mano sin conectar el bot a Twitch.

- `/auth/twitch/login?role=broadcaster|bot` y `/auth/twitch/callback` en el server; desaparece el server temporal de `LOGIN_PORT` (el redirect pasa a ser `http://localhost:<PORT>/auth/twitch/callback`). Se mantienen las reglas de A9: cuenta explícita, `force_verify`, scopes por roles.
- El server arranca aunque no haya canales listos; cuando un canal queda listo, el supervisor lo arranca sin reiniciar (vía `BotControl`).
- `yarn channel:add` abre el navegador contra el server (o levanta uno efímero si no está corriendo).
- Un **único dueño del refresh** de tokens (el `BotModule`) con un lock por cuenta: se arregla el doble refresh simultáneo.
- **Bot en local**: se puede dar de alta un canal con el bot andando. **Hecho cuando**: hay tests del callback (cuenta equivocada, scopes faltantes) y del arranque en caliente de un canal.
- **Cómo quedó**: se fue `LOGIN_PORT`; `LOGIN_REDIRECT_URI` es opcional (default `http://localhost:<PORT>/auth/twitch/callback`, `LOGIN_CALLBACK_PATH` en `libs/config`). `auth.ts` quedó con los tokens: `getScopesForRoles`, `buildLoginUrl(scopes, state)`, `fetchTokens`, `validateAccessToken`, `getAccountTokens` (one-off, para scripts) y `createAccountTokenStore(repos)` (`load`/`get` con una carga en vuelo por cuenta: el **único dueño del refresh** del proceso, `ACCOUNT_TOKENS` en `SharedModule`; no cubre otro proceso). `ensureBroadcasterLogin`/`ensureBotLogin` y el server temporal se reemplazaron por `LoginFlow` (`libs/twitch/src/loginFlow.ts`): `begin` devuelve `ready` (tokens guardados con todos los scopes; `reuseStoredTokens: false` lo saltea) o `pending` con la URL; el ID del login es el `state` de OAuth (32 bytes, un solo uso, vence a los 10 minutos); `complete(state, code)` hace las mismas validaciones de A9 y llama a `onChannelReady` sin esperarlo; `fail` para los redirects con `error`; `status`/`wait` para quien sigue el login. Rutas (`AuthController`, solo loopback por `LocalRequestsGuard` hasta B9): `GET /auth/twitch/login?role=&username=&channel=` (siempre redirige a Twitch, así nadie reasigna un bot sin autorizar en Twitch), `GET /auth/twitch/callback` (HTML escapado, 400 para errores del login y 500 genérico), `POST /auth/twitch/logins` y `GET /auth/twitch/logins/:id` (JSON, para la CLI). `BotControl` (`startChannel(channelId)`) lo implementa `BotService`; `BotModule` es global y lo exporta como `BOT_CONTROL`, que el `ApiModule` inyecta opcional (en modo `api` solo loguea que hay que reiniciar el bot). `BotSupervisor.load(repos, { overlays, tokens })` ya no rechaza sin canales; `startChannel` carga el contexto, para el canal si corría (`part` del chat y desconecta un bot que quedó sin canales) y lo arranca; `start` y `startChannel` van en una cola. `ChatConnection` recibe un `AccessTokens` (no los repos) y hace `join`/`part` en vivo; `EventSubConnection` y `fetchStreamOnline` leen el token por `channel.accessTokens`. La CLI usa `openLoginSession(repos)` (`apps/cli/src/accountLogin.ts`): si `/health` responde en `PORT`, delega en el server y consulta el estado cada 500 ms; si no, corre su propio `LoginFlow` y escucha en `127.0.0.1:<PORT>` solo mientras hay un login pendiente (si el puerto está ocupado por otro programa, lo dice). `channel:add` avisa si el server ya arrancó el canal. Sin canales, `start.ts` dice cómo agregar uno (salvo en modo `api`). Tests nuevos: `tests/integration/server/authRoutes.test.ts` (Nest de verdad, base en memoria, supervisor mockeado: alta desde el navegador con arranque en caliente, cuenta equivocada, scope faltante, state desconocido, `error` de Twitch, modo `api`), `tests/integration/scripts/accountLogin.test.ts`, `tests/unit/server/localRequestsGuard.test.ts`, y `twitchAuth.test.ts` reescrito sobre `LoginFlow` (más el lock del refresh). Se probó a mano el build en modo `api` sobre una copia de `database.db` (redirect a Twitch con `state`, callback con `state` malo, `POST` inválido, login desconocido). **Falta probar con Twitch de verdad**: requiere registrar el redirect nuevo en la app.

### B9. API REST y gateway WS ✅

- **Punto de partida** (lo que dejó B8): `LoginFlow` ya sabe de cuentas y canales, pero las rutas no tienen auth (solo loopback). La auth del panel (decisión abierta) tiene que cubrir también `/auth/twitch/*`, o reemplazar el guard. `BotControl` existe con `startChannel`: la recarga de timers y el envío de mensajes se suman ahí (o en el bus). Los servicios de B4 están en `channel.services`/`createServices(repos)`.

- CRUD de comandos, eventos, timers, listas, variables y settings sobre los servicios de B4; estado del bot por canal; mandar un mensaje; regenerar el token del overlay (corta las conexiones en el momento).
- Contratos en `libs/contracts` (Zod), usados para validar y para tipar el front.
- Auth del panel (ver "Decisiones abiertas"): el broadcaster y los mods que habilite.
- Gateway WS para eventos en vivo al panel (distinto del WS del overlay).
- **Bot en local**: lo que se cambia por la API se ve en el chat sin reiniciar (timers recargados por el bus). **Hecho cuando**: cada endpoint tiene tests de integración y de permisos.
- **Cómo quedó** (dos commits: auth y CRUD + eventos):
  - **Contratos**: `libs/contracts` (solo Zod; ESLint le impide importar otros workspaces) con `session.ts`, `channels.ts` y `events.ts`. El server valida los cuerpos con `ZodBody(schema)`; las reglas siguen en los servicios del core, y `runUseCase` pasa sus errores a 400 con el mismo mensaje del chat (`{ validation: true }` para los validadores de settings, variables y export, que tiran `Error` común).
  - **Auth**: `PanelLoginFlow` (`libs/twitch/src/panelLogin.ts`): cualquier cuenta, scope `user:read:moderated_channels`, sin `force_verify` (`buildLoginUrl` suma `{ forceVerify }`); con el token se leen los canales que modera (`GET /helix/moderation/channels`, paginado) y se descarta. Comparte el callback: `AuthController.callback` pregunta `panelLogins.owns(state)`; con `returnTo` (solo rutas del propio server, `isLocalPath`) redirige, si no muestra una página. `PanelSessions` (memoria, 12 h, cookie `runge_bot_session`, `Secure` si el redirect es https). `PanelGuard` en cada controller de `/api`: sesión (401), escrituras del mismo origen (403) y acceso a `:channelId` por `PanelAccess` (403 también para canales que no existen); `@BroadcasterOnly()` para settings, variables, overlay y export/import. Setting nuevo `allowModPanel` (migración `004_channel_mod_panel`, columna `allow_mod_panel`). `LocalRequestsGuard` pasó a `AccountLoginGuard`: los logins de cuentas aceptan pedidos locales (loopback **y** `Host` local, contra DNS rebinding) o la sesión de ese broadcaster (su cuenta o el bot de su canal); el callback quedó abierto (lo protege el `state`). Port nuevo `channels.getChannels()` (todos los canales, listos o no).
  - **CRUD** (`apps/server/src/modules/api/channels/`): comandos (con defaults), eventos (port nuevo `chatEvents.getChatEvents`), timers, listas e ítems, variables (solo nombres), settings (`ChannelSettingsService.updateSetting` con valor tipado), overlay (`getOverlayPageUrlFor` usa el `Host` del pedido; regenerar el token corta los overlays en el momento con `BotEventsServer.disconnectChannel`), export/import (el import recarga las cachés de comandos y settings, que el `dataTransfer` saltea), `GET status` y `POST messages`. Se lee por `REPOSITORIES` y se escribe por `SERVICES` (`createServices(repos)` sobre los mismos repos: en modo `all` las cachés del bot ven el cambio al instante).
  - **Bot y bus**: `BotControl` suma `reloadTimers`, `say` y `getChannelStatus` (`BotSupervisor` y `ChannelRuntime` los implementan; `false` si el canal no corre). Es opcional en la API (`@Optional()`): en modo `api` los timers se aplican al reiniciar (se loguea) y los mensajes dan 503. `EventBus` en memoria (`SharedModule`) con `channel.changed` (`ChannelChangesInterceptor`, tras cada escritura bajo `/api/channels/:id/<recurso>`), `channel.status` (`onStatusChange` del supervisor) y `command.executed` (`onCommandExecuted` del `BotEventsServer`, redactado). `PanelEventsGateway` los sirve en `/api/events` (cookie, sin `Origin` ajeno, solo los canales de la sesión; cierra con 1008 si la sesión terminó); el WS del overlay ignora los upgrades bajo `/api/`.
  - **Tests**: `tests/helpers/server.ts` (`stubServerEnv` antes de `bootApp`, `startTestServer`, `mockTwitchAccounts`, `panelLogin`, `request` con `Host`/`Origin`), `tests/integration/server/panelAuth.test.ts` (login, mods con y sin `allowModPanel`, logout, `Origin`, logins de cuentas desde afuera, DNS rebinding), `tests/integration/server/channelApi.test.ts` (matriz de permisos de cada ruta, CRUD, overlay, import, estado, mensajes, modo `api` y el WS del panel), `tests/unit/server/requests.test.ts`, el supervisor y la migración `004`. Se probó a mano el build en modo `api` sobre una copia de `database.db`: migró a `004` con backup, el schema quedó igual al de una base nueva, `integrity_check` ok, y las rutas responden (401 sin sesión, 302 a Twitch, 403 a un `Host` remoto, 401 en el WS). **Falta probar con Twitch de verdad** el login del panel (el `LOGIN_REDIRECT_URI` del `.env` tiene que reenviar `code` y `state`).
  - **Pendientes**: las sesiones en memoria no sirven con réplicas (F3: guardarlas en la base o en Redis); los mods se leen al loguearse (un mod que deja de serlo mantiene el acceso hasta que vence la sesión, 12 h); lo que cambian los built-ins del chat no se publica todavía en el bus (resuelto en C3).

## Plan C: UI

`apps/web`: React + Vite + TanStack Query, con los tipos de `libs/contracts`. En modo `all` el server sirve el build como estáticos, en el mismo puerto. **El detalle (decisiones, pasos y riesgos) está en [ROADMAP-C.md](ROADMAP-C.md)**; acá queda el resumen.

0. **C0. Estilo visual** ✅: estilo A (Midnight), tokens en ROADMAP-C.
1. **C1. Base** ✅ (falta probar con Twitch de verdad): username propio (genérico al crear la cuenta, se elige en el panel), proyecto, login del panel, layout, estado del bot por canal.
2. **C2. Onboarding** ✅ (falta probar con Twitch de verdad): alta del canal y del bot desde la UI (reemplaza a `yarn channel:add` para el usuario final; la CLI queda).
3. **C3. Contenido** ✅ (falta probar con Twitch de verdad): comandos (con defaults y requests), eventos, timers, listas e ítems y variables, con la validación del core (los errores del servidor se muestran en el formulario). La API suma el reemplazo de comandos, sus defaults y el estado de las listas; lo que cambia el chat se publica en el bus.
4. **C4. Settings y overlay** ✅ (falta probar con Twitch de verdad): settings del canal (B5), URL del overlay y su regeneración, export/import desde la UI. El body JSON acepta hasta 5 MB.

## Plan D: Overlay

1. **D1. Password de OBS del lado del cliente**: ✅ resuelto por eliminación: el overlay no llama a OBS (ni a obs-websocket); todo son elementos que aparecen y desaparecen. Se borraron `obsViews/` y `BOT_EVENTS_PASSWORD`.
2. **D2. Overlay como app**: ✅ `apps/overlay` se sirve en `/overlay-app/` y la URL compatible `/overlay/<overlay_token>` lo inicializa; runtime con WebSocket, reconexión, layout por acción y ejecución. Falta verificación manual en OBS.
3. **D3. Configuración desde la UI**: ✅ según [ROADMAP-OVERLAY.md](ROADMAP-OVERLAY.md). Triggers tipados (`015_overlay_typed_triggers`: comando por `chat_command_value_id` con `ON DELETE CASCADE`, built-ins, eventos y recompensas), así que un comando nuevo no requiere rebuild y ningún comando puede heredar el trigger de otro. Elementos con delay y TTS con voz. Las páginas externas se cargan sin sandbox para que funcionen normalmente.
4. **D4. Export/import del overlay**: ✅ el export es un ZIP (`data.json` + `overlay-assets/<sha256>`); el import acepta `.zip` o `.json`, valida hashes y agrega los archivos antes de la transacción. `import:force` conserva el ID de cada comando por su primer alias (sus triggers siguen con él) y resetea el overlay (la biblioteca queda).
5. **Pendiente (datos)**: aplicar `010`–`015` a `database.db`, recrear los overlays viejos como elementos y `yarn export`; probar en OBS con eventos reales de Twitch.

## Plan E: Ejecutable local

Solo Electron, todo en un instalador por sistema (Windows, macOS y Linux). **El detalle (decisiones, pasos y riesgos) está en [ROADMAP-E.md](ROADMAP-E.md)**; acá queda el resumen.

- **Hecho antes**: client secret (app **Public** con PKCE en `DISTRIBUTION=desktop`), ver abajo.
- **E1. Server embebible**: `runServer()` con `stop()`, `ASSETS_DIR`, logs a archivo, señal de listo.
- **E2. Bundle del server**: esbuild a un solo JS con `better-sqlite3` externo, probado con Node plano fuera del repo.
- **E3. `apps/desktop` mínimo**: server en `utilityProcess`, `DATA_DIR` en `userData`, `ENCRYPTION_KEY` con `safeStorage`, single instance, ventana con el panel.
- **E4. Comodidades**: tray, cerrar al tray, iniciar con el sistema, notificaciones, logs y backups desde el menú, y "Acerca de" (versión, contacto, repo y donaciones).
- **E5. Instalador**: con todo adentro (server, panel, overlay, SQLite y el runtime): `.exe` (NSIS) en Windows, `.dmg` arm64/x64 en macOS, `.AppImage` y `.deb` en Linux; `@electron/rebuild`.
- **E6. Build en GitHub Releases**: publicar un release dispara el workflow que sube los instaladores.
- **E7. Aviso de actualización**: pill roja en el panel y en el tray que abre la página del release.
- **E8. Más adelante**: firma de Windows, notarización de macOS y auto-update con `electron-updater`.

**Client secret** (adelantado en Plan C): `DISTRIBUTION=desktop` usa la app **Public** (`PUBLIC_CLIENT_ID`, sin secret) y `server` la **Confidential** (`PRIVATE_CLIENT_ID` + `PRIVATE_CLIENT_SECRET`). No hizo falta el Device Code Flow: todos los logins usan Authorization Code con **PKCE**, que Twitch acepta en las dos. Los refresh tokens de la pública son de un solo uso y vencen a los 30 días: el lock de B8 los cubre dentro del proceso, y un refresh rechazado relee la base por si otro proceso refrescó antes. `validateAccessToken` descarta tokens de la otra app (al cambiar de distribución hay que loguearse de nuevo). Falta: que E3 ponga `DISTRIBUTION=desktop` y `PUBLIC_CLIENT_ID`, y probarlo con Twitch de verdad.

## Plan F: Servidor

1. **F1. Servidor simple**: una imagen Docker con los tres entrypoints (`all`, `api`, `bot`), EC2 o Lightsail con docker compose, SQLite con Litestream a S3, front en S3 + CloudFront.
2. **F2. Postgres**: dialecto Postgres en `libs/db`, las migraciones corren en los dos y CI corre los tests de integración contra Postgres. Pendientes conocidos: las migraciones `001`/`002` son DDL crudo de SQLite (Postgres necesita su propia línea base, con `GENERATED ... AS IDENTITY` para los IDs), y el export ordena por `rowid` (hay que sumar columnas de orden en alias, defaults, eventos y timers).
3. **F3. Procesos separados**: bus con Postgres `LISTEN/NOTIFY` (o Redis), ECS (api con N réplicas, bot con 1 task), RDS y Secrets Manager.
4. **F4. Multi-tenant**: EventSub chat con bot compartido (`user:bot` / `channel:bot`) en lugar de tmi.js; endpoints de comandos con allowlist o bloqueo de IPs privadas y metadata, timeouts, tamaño máximo y cuotas; sharding por canal.

## Hallazgos para tener en cuenta

- **Endpoint commands**: en un servidor multi-tenant son un riesgo de SSRF y de abuso (F4). En el ejecutable el riesgo es del propio streamer.
- **Bot = broadcaster**: el trigger de la IA es `@<bot username>` por defecto, así que si el bot es el propio streamer, cualquier viewer que lo arrobe dispara la IA. Desde B5 se cambia con `yarn channel:config <canal> aiTrigger <texto>`.
- **Clave de IA**: el cliente de IA no manda auth. Cuando haga falta (`aiApiKey`), va cifrada con `utils/encryption.ts` y fuera del export, como las variables. Pendiente de decidir.
- **Settings cambiados desde la CLI**: el bot los lee en una caché al arrancar, así que se aplican al reiniciar. Por la API (B9) se aplican al instante en modo `all` (misma caché); con procesos separados hace falta el bus de F3.
- **Transacciones en una conexión compartida** (resuelto en B2): con `sqlite3`, una query de otro canal podía correr dentro de un `BEGIN IMMEDIATE` ajeno, y dos transacciones a la vez fallaban con "cannot start a transaction within a transaction". `Database.transaction` retiene la conexión. Dentro de una transacción, todo pasa por `trx`.
- **Doble refresh** (resuelto en B8 dentro de un proceso): el server comparte una carga en vuelo por cuenta. Un script (`chat-text`, o `channel:add` sin server) que refresca mientras el bot corre todavía puede usar el refresh token a la vez; con la app Public de E3 (refresh tokens de un solo uso) hay que delegarlo al server.
- **Token regenerado desde la CLI**: el bot cierra los overlays viejos recién con el siguiente evento del canal, porque el script corre en otro proceso. Por la API (B9) se cortan en el momento.

## Backups

- `yarn backup [file.db]` deja un snapshot consistente (`VACUUM INTO`) en `backup/database-<fecha>-<hora>.db`. Se puede correr con el bot andando.
- `yarn export <username>` escribe en `backup/<username>.zip` (datos y archivos del overlay).
- `backup/` está ignorado por git. Un backup solo se puede leer con la misma `ENCRYPTION_KEY`.
