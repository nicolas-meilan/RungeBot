# Roadmap del Plan C: UI

Detalle del Plan C del [roadmap general](ROADMAP.md): el panel web (`apps/web`) sobre la API de B9.

> Para retomar en un chat nuevo: leer este archivo, el [roadmap general](ROADMAP.md) y [CLAUDE.md](../CLAUDE.md). Cada paso se hace en una conversación nueva, en la rama `feat/panel-ui` (sale de `main` después del merge del Plan B, PR #4), con commit y push al terminar cada parte, y al terminarlo se actualiza este archivo (✅ y "Cómo quedó") y la línea de estado del roadmap general.
>
> **Estado (06/12/2026)**: **el Plan C está completo**: C0 ✅ (estilo A, Midnight), C1a ✅ (username propio), C1b ✅ (`apps/web`: login, username, layout, inicio del canal), C2 ✅ (alta del canal desde el panel), C3 ✅ (comandos, eventos, timers, listas y variables) y C4 ✅ (settings, overlay y export/import), salvo la prueba con Twitch de verdad (ver C1b a C4). Antes del merge a `main` falta esa prueba. **Paso siguiente: Plan D** (D1, en el [roadmap general](ROADMAP.md)). `database.db` está en `004`: el próximo `yarn start` le aplica la `005_user_chosen_username` (con backup `pre-migration`; se ensayó sobre una copia). Propuestas de estilo en el canvas [Panel del bot: propuestas de estilo](https://claude.ai/artifact/Weth5KiwA46KsYYW4Zu99M) (privado del autor).

## Qué es el panel

Una SPA que usa la API del panel (B9) con la sesión de Twitch. La usan el broadcaster y, si el canal activa `allowModPanel`, sus mods. Corre en los cuatro modos de ejecución sin cambios: en `all` (dev local, ejecutable, servidor simple) la sirve el server en el mismo puerto; en el servidor separado (F) va a S3 + CloudFront detrás del mismo dominio que la API.

Lo que ya da la API (ver "Panel API" en el README):

| Pantalla | Rutas | Quién |
|---|---|---|
| Login y sesión | `GET /auth/twitch/panel?returnTo=`, `GET /api/session`, `POST /api/session/logout` | cualquiera |
| Inicio | `GET status`, `POST messages`, WS `/api/events` | broadcaster y mods |
| Comandos | `GET/POST commands`, `GET/PATCH/DELETE commands/:alias`, `PUT/DELETE commands/:alias/defaults` | broadcaster y mods |
| Eventos | `GET events`, `PUT/DELETE events/:sourceType/:eventKey` | broadcaster y mods |
| Timers | `GET timers`, `PUT/DELETE timers/:name` | broadcaster y mods |
| Listas | `GET lists`, `PUT/DELETE lists/:name`, `clean`, `availability`, ítems | broadcaster y mods |
| Variables | `GET variables` (solo nombres), `PUT/DELETE variables/:name` | broadcaster |
| Settings | `GET settings`, `PUT/DELETE settings/:key` | broadcaster |
| Overlay | `GET overlay`, `POST overlay/token` | broadcaster |
| Export/import | `GET export`, `POST import` | broadcaster |
| Alta de canal y bot | `GET /auth/twitch/login?role=&username=&channel=` (con la sesión del broadcaster) | broadcaster |

(Rutas relativas a `/api/channels/:channelId/`, salvo las que empiezan con `/`.)

## Decisiones

| Tema | Decisión | Motivo |
|---|---|---|
| Stack | **React + Vite + TanStack Query**, TypeScript estricto, tipos de `libs/contracts`. | Ya decidido en el roadmap general. |
| Router | **TanStack Router** (rutas tipadas, `channelId` en la URL: `/channels/:channelId/commands`). | Se lleva bien con Query (loaders) y tipa los params. Alternativa: React Router. |
| Estilos | **Estilo A, Midnight** (C0): oscuro, menú lateral, acento violeta. Solo modo oscuro por ahora. Se implementa con CSS propio (CSS Modules o vanilla-extract) y tokens en variables CSS, sin librería de componentes pesada. Para lo accesible que es difícil (diálogos, menús, selects) se usan primitivas sin estilo (Radix o React Aria). | El panel es chico; un kit completo pesa más de lo que ahorra, y las primitivas resuelven foco y teclado. |
| Username propio | Cada `user` tiene `username` (el nombre en el bot, lo elige la persona) y `twitch_username` (el login de Twitch, lo escribe la validación del token). Al crear una cuenta se le pone un username genérico y el panel pide cambiarlo antes de seguir. Lo que habla con Twitch (logins, `channel`, CLI) busca por `twitch_username`; un login nuevo solo actualiza `twitch_username`, nunca pisa el `username`. Detalle en C1. | Prepara el login con otras plataformas: el nombre en el bot no depende de Twitch. |
| Login | **Solo "Log in with Twitch"** en la pantalla de entrada. El botón no asume el flujo: hoy redirige (authorization code); en el ejecutable (E3) muestra un código para `twitch.tv/activate` (Device Code Flow). | El ejecutable no puede llevar el client secret. |
| Idioma de la UI | **Inglés**, como los mensajes del bot y el README. Los textos guardados (comandos, eventos) se muestran tal cual. i18n queda para después. | Una sola convención de idioma en el producto. |
| Cliente HTTP | `fetch` propio (`apiClient.ts`) con `credentials: 'same-origin'`; las respuestas se validan con los schemas de `libs/contracts`. Un 401 lleva al login; un 400 muestra el mensaje del servidor (es el mismo del chat). | Un solo lugar para errores, y si la API cambia el front falla claro. |
| Datos en vivo | Un único WS a `/api/events` por pestaña, con reconexión. `channel.changed` invalida las queries de ese recurso; `channel.status` actualiza el estado; `command.executed` alimenta el feed de actividad (en memoria, últimos N). | La API ya publica todo eso; el front no hace polling. |
| Cómo se sirve | En modo `all` el server sirve `apps/web/dist` (ruta con `getAssetPath`) en `/`, con fallback a `index.html` para las rutas del front, sin tocar `/api`, `/auth`, `/overlay`, `/events` ni `/health`. Si el build no existe, el server arranca igual y avisa. | Un puerto; nada depende del cwd (regla 3). |
| Dev | `yarn dev:web`: Vite con proxy a `http://localhost:<PORT>` para `/api` (con WS), `/auth` y `/overlay`, **sin `changeOrigin`** (el `PanelGuard` compara `Origin` con `Host`). La cookie de sesión no depende del puerto, así que el login hecho en el server sirve en Vite. | Hot reload sin tocar la auth. Verificarlo en C1. |
| Contratos en el front | Vite importa `@runge-bot/contracts` desde su `src` (alias, como Vitest), no desde `dist` (CommonJS). | Evita compilar antes de cada cambio y el interop CJS. |
| Tests | Proyecto `web` en Vitest (happy-dom o jsdom) con Testing Library y MSW (ya se usa en el repo). Componentes y hooks con la API mockeada; sin e2e por ahora. | Misma herramienta que el resto; `yarn verify` sigue siendo uno. |
| Build | `yarn build` = `tsc -b` + `vite build` de `apps/web`. ESLint con las reglas de React (hooks, a11y). `apps/web` solo depende de `libs/contracts` (regla de ESLint: nada del core, db, twitch ni apps). | El front no puede arrastrar código del server al bundle. |

## Pasos

Cada paso cumple las reglas del roadmap general: el bot sigue andando en local, `yarn verify` en verde, README y CLAUDE.md actualizados.

### C0. Estilo visual ✅

- **Cómo quedó**: se eligió **A, Midnight**, solo oscuro. Tokens (variables CSS en C1):

| Token | Valor | Uso |
|---|---|---|
| `--bg` | `#0e0e14` | fondo de la página |
| `--bg-nav` | `#14141d` | menú lateral |
| `--surface` | `#15151f` | tarjetas y paneles |
| `--surface-raised` | `#1c1c28` | selector de canal, ítem activo (`#22202f`) |
| `--border` / `--border-strong` | `#23232f` / `#2c2c3a` | separadores / inputs y botones secundarios |
| `--text` / `--text-soft` / `--text-muted` | `#e8e6f0` / `#c5c3d3` / `#a3a1b3` | texto principal / secundario / etiquetas (todos pasan 4.5:1 sobre `--surface`) |
| `--accent` / `--on-accent` | `#a98bff` / `#0e0e14` | botón primario, aliases, logo |
| `--link` | `#b9a3ff` (hover `#d8cbff`) | links |
| `--ok-bg` / `--ok` / `--ok-dot` | `#16261d` / `#7ee2a8` / `#4ade80` | "Bot running", WS conectado |
| `--idle-bg` / `--idle-dot` | `#1f1f2b` / `#6b6980` | "Stream offline", bot parado |
| `--error` | a definir en C1 (rojo que pase 4.5:1) | errores de validación |

- Tipografía: **Inter** 400/500/600/700, servida por el propio build (`@fontsource/inter`), no desde Google Fonts: el ejecutable no depende de la red. Tamaños 12/13/14 (base)/16 (títulos de panel)/24 (título de página)/28 (números).
- Radios: 14 px tarjetas, 9 a 10 px controles, píldoras redondas. Espaciado en múltiplos de 2 (gaps de 14/20/24, página con 28 × 32 de padding). Controles de al menos 44 px de alto donde se tocan.
- Layout: menú lateral de 232 px que pasa arriba en pantallas angostas; contenido fluido.

### C1. Base

- **C1a. Username propio** ✅ (antes del front, en su propio commit):
  - Migración `005`: columna `username_chosen` en `user` (booleana, `0`/`1` con `CHECK`); las cuentas que ya existen quedan como elegidas (su username es su login de Twitch).
  - `users.ensureUser` crea con un username genérico (`user_<8 hex>`) y en un conflicto solo actualiza `twitch_username`. Port nuevo `getUserByTwitchUsername`; `LoginFlow`, el `channel` del login del bot y los scripts de la CLI buscan por `twitch_username` (los argumentos de la CLI siguen siendo el login de Twitch).
  - Caso de uso `AccountService.setUsername` (validación: 3 a 25 caracteres `[a-z0-9_]`, en minúsculas, único).
  - El login del panel crea la cuenta (`ensureUser`) si no existe. `GET /api/session` suma `user.username` y `user.usernameChosen`; `PUT /api/session/username` lo cambia.
  - **Cómo quedó**: migración `005_user_chosen_username` (`username_chosen INTEGER NOT NULL DEFAULT 1 CHECK IN (0, 1)`: el default marca como elegidas las cuentas existentes; las nuevas se insertan con `0`). El port `UserRepository` cambió `getUserByUsername` por `getUserByTwitchUsername` y sumó `getProfile` y `setUsername` (`'updated' | 'taken' | 'missing'`); `ensureUser` busca por `twitch_id` y, si existe, solo actualiza `twitch_username` (el username genérico se elige al azar entre los libres, 5 intentos). `AccountService` en `useCases/accounts.ts` con `normalizeUsername` y `AccountError` (en `domain/accounts.ts`), que `runUseCase` pasa a 400. `PanelSession` guarda `userId` (lo crea `AuthController.panelCallback`). Contratos: `sessionUserSchema`, `setUsernameSchema`, `accountProfileSchema`. No hubo que tocar la CLI más allá de `deleteUserTokens`: los demás scripts ya iban por `ChannelService.findAccount`. Tests: usuarios en `coreTables.test.ts`, la `005` en `migrations.test.ts`, `tests/unit/useCases/accounts.test.ts` y "panel accounts" en `panelAuth.test.ts`. Ensayo sobre una copia de `database.db`: backup, migración, schema igual al de una base nueva, `integrity_check` ok, las dos cuentas quedaron con su username y `username_chosen = 1`.
- **C1b. Front** ✅ (falta la prueba con Twitch de verdad):
  - `apps/web` (workspace `@runge-bot/web`): Vite, React, TanStack Query y Router, `apiClient`, el hook del WS de eventos, tokens de C0.
  - Login: pantalla con un único botón "Log in with Twitch" → `/auth/twitch/panel?returnTo=<ruta actual>`; `GET /api/session` decide si hay sesión; logout. Con `usernameChosen: false`, la pantalla "Choose your username" va antes que todo lo demás.
  - Layout: navegación por secciones, selector de canal (los de la sesión, con su `access`), secciones ocultas para mods (las `@BroadcasterOnly`).
  - Inicio del canal: estado del bot y del stream, mandar un mensaje como el bot (503 en modo `api`: explicarlo), feed de actividad en vivo.
  - Server: estáticos y fallback de la SPA en modo `all`; `yarn dev:web`.
  - **Bot en local**: `yarn start` sigue igual y además sirve el panel en `http://localhost:<PORT>/`. **Hecho cuando**: se entra con Twitch de verdad, se ve el estado, se manda un mensaje y el feed muestra comandos del chat; tests del cliente, del login y del layout por rol.
  - **Cómo quedó**:
    - **Build**: `apps/web` no entra en `tsc -b` (no es CommonJS): tiene su `tsconfig.json` (`noEmit`, `jsx`, DOM, `Bundler`, `paths` a `libs/contracts/src`) y `yarn build:web` = `tsc -p apps/web/tsconfig.json && vite build apps/web`. Se decidió que **`yarn build` no compile el front** (los scripts de la CLI no lo necesitan): lo compilan `yarn start`, `yarn verify` y el pre-push. Inter sale de `@fontsource/inter`, solo el subset latin (400 a 700). `--error` quedó en `#ff8a8a` sobre `--error-bg` `#2a1619`.
    - **Server**: `PanelPages` (`apps/server/src/modules/api/panelPages.ts`) suma `express.static` sobre `getPanelDir()` (nuevo en `libs/config/src/paths.ts`: `apps/web/dist`) en su `onModuleInit`, que corre después de que Nest registra las rutas y antes de su 404: archivos (los de `assets/` con cache `immutable`), e `index.html` (`no-cache`) para cualquier GET sin extensión fuera de `/api`, `/auth`, `/overlay`, `/events` y `/health`. Un asset que falta da 404. Sin build arranca igual y loguea que hay que correr `yarn build:web`. `express` pasó a ser dependencia declarada de `apps/server` (ya venía con `@nestjs/platform-express`). Corre en `all` y en `api`. `/` y las rutas desconocidas ya no dan el 404 JSON de Nest: son del panel.
    - **Front**: `apiRequest(path, schema?, options)` valida la respuesta con el schema del contrato y tira `ApiError` (status + mensaje del server, que es el del chat; si no es JSON, uno por status). `createQueryClient` reintenta solo errores 5xx/de red, y ante cualquier 401 invalida la sesión, que con `null` muestra el login. `useSession` tiene `staleTime` de 5 minutos (si no, cada layout que se monta la volvía a pedir). Rutas en código (sin el plugin de rutas por archivo): `/` va al primer canal o explica `yarn channel:add` si no hay ninguno (hasta C2), `/channels/$channelId` arma el `Shell` (o "Channel not found" si el canal no es de la sesión), y hay una página para rutas desconocidas. Las secciones de C3/C4 aparecen como "Soon" deshabilitadas; las `@BroadcasterOnly` no se muestran a los mods. `PanelEventsProvider`: un WS por pestaña, reconexión de 1 s a 30 s, al reconectar invalida `['channels']` (pudo perder cambios), y si el server cierra con 1008 vuelve a pedir la sesión. El feed guarda los últimos 50 `command.executed` de todos los canales y cada inicio filtra el suyo. Se usan `<select>` nativo y formularios simples: Radix (o React Aria) queda para los diálogos de C3.
    - **Dev**: `yarn dev:web` (Vite, puerto 5173) con proxy sin `changeOrigin` a `localhost:<PORT>` (lee `PORT` del `.env` de la raíz solo para eso; `envDir: false`, nada del `.env` llega al bundle). El login de Twitch vuelve a la página del server (el redirect apunta ahí); la cookie sirve igual en la pestaña de Vite.
    - **Lint y tests**: ESLint con `react-hooks` y `jsx-a11y` para `apps/web` y `tests/web`, y `no-restricted-imports` deja al front importar solo `@runge-bot/contracts`. Proyecto `web` de Vitest (happy-dom, Testing Library, MSW también para el WS con `ws.link`) con su propio setup; `yarn typecheck` también corre `tsc -p apps/web/tsconfig.json`, que incluye `tests/web`. Tests: `tests/web/apiClient.test.ts`, `session.test.tsx` (login con `returnTo`, username, error, logout, 401, server caído), `channel.test.tsx` (primer canal, secciones por rol, canal ajeno, sin canales, ruta desconocida, mensaje con 503 y 400, feed, tope de 50, estado y recargas por eventos, cierre 1008) y `tests/integration/server/panelPages.test.ts`. Del test del overlay salieron los casos de `/` y `/other` (ahora son del panel).
    - **Prueba a mano**: el build en modo `api` sobre una copia de `database.db` (otro `PORT`): `/` y `/channels/1` dan el panel, los assets con cache larga, `/api/session` 401, `/api/nothing` y `/overlay/x` 404 JSON, `/auth/twitch/panel` 302 a Twitch. `yarn dev:web` contra ese server: sirve el front, el proxy pasa `/api` (401), `/auth` (302) y el upgrade del WS (401 sin sesión, igual que directo).
    - **Falta probar con Twitch de verdad** (no se puede sin la cuenta): entrar al panel, ver el estado, mandar un mensaje y ver en el feed un comando del chat. Requiere el redirect registrado (ver la línea de estado del roadmap general).

### C2. Onboarding ✅ (falta la prueba con Twitch de verdad)

- Sin canales en la sesión: pantalla de alta. El broadcaster se loguea como cuenta del canal y elige el bot (su propia cuenta u otra), usando `GET /auth/twitch/login`. Hay que ver si la API necesita algo más (por ejemplo, saber que el canal quedó listo sin recargar: `channel.status` ya lo cubre si el canal está en la sesión).
- Reemplaza a `yarn channel:add` para el usuario final; la CLI queda.
- **Hecho cuando**: un canal nuevo se da de alta desde el navegador con el bot andando y arranca sin reiniciar.
- **Cómo quedó**:
  - **API**: `GET /auth/twitch/login` acepta `returnTo` (`isLocalPath`, como el login del panel). `LoginFlow.begin(request, { returnTo })` lo guarda en el login pendiente y `returnToOf(state)` lo lee antes de completar; con él, `AuthController.callback` redirige a `returnTo` (sacándole un `loginError` viejo) o, si falla, a `returnTo?loginError=<motivo>` (el de `LoginError`; los inesperados, genérico y logueado: `loginErrorMessage` en `loginPages.ts`). Un login que no arranca (por ejemplo, un bot sin `channel`) también vuelve con `loginError`. Sin `returnTo` (la CLI, o uno externo) sigue la página HTML. `PanelChannel` suma `bot` (login de Twitch o `null`) y `ready` (está en `getReadyChannels`): `PanelAccess` los calcula solo para los canales accesibles (`accessTo` solo para el pedido). No hizo falta nada para "saber que quedó listo": el login vuelve con una navegación completa, así que la sesión se lee de nuevo, y el arranque llega por `channel.status`.
  - **Front** (`apps/web/src/setup/`): `/setup` ("Add your channel"): paso 1, "Connect with Twitch" (`role=broadcaster` con el login de la sesión, porque el `AccountLoginGuard` solo deja esa cuenta); paso 2, `BotLoginForm` ("My own account" u "Another Twitch account" con el login del bot y el aviso de que Twitch pide entrar con esa cuenta); con el canal propio `ready`, redirige al canal. `/` sin canales va a `/setup` (se fue el texto de `yarn channel:add`). El menú muestra "Add your channel" mientras la sesión no tiene canal propio (un mod). En el inicio de un canal propio sin `ready` (sin bot, o con un bot que perdió sus tokens) aparece "Finish setup" con el mismo formulario y `returnTo` al canal. El `loginError` se lee de la URL (`useLoginError`).
  - **Tests**: `authRoutes.test.ts` (ida y vuelta con `returnTo` y arranque en caliente, `loginError` por cuenta equivocada, por `error` de Twitch y por un login que no arranca, `returnTo` externo ignorado), `panelAuth.test.ts` (`bot` y `ready` en la sesión), `twitchAuth.test.ts` (`returnToOf`) y `tests/web/onboarding.test.tsx` (redirección a `/setup`, URLs de cada paso, error, "Finish setup" solo para el broadcaster, link para un mod sin canal).
  - **Prueba a mano**: el build en modo `api` sobre una copia de `database.db` (otro `PORT`; migró a `005` con backup): `/setup` da el panel, el login del broadcaster con `returnTo` va a Twitch, el del bot sin canal vuelve a `/setup?loginError=...`, un `returnTo` externo da la página de error, y un `Host` remoto sin sesión da 403.
  - **Falta probar con Twitch de verdad**: dar de alta un canal desde el panel con el bot andando (requiere el redirect registrado; ver la línea de estado del roadmap general).

### C3. Contenido ✅ (falta la prueba con Twitch de verdad)

- Comandos (con defaults y requests), eventos, timers, listas e ítems, variables (solo nombres; el valor se escribe, nunca se lee).
- Editor de templates: los errores vienen del servidor (la validación del core); evaluar si conviene exponer un endpoint de validación sin guardar.
- **Hecho cuando**: cada recurso se crea, edita y borra desde la UI, y un cambio hecho en otra pestaña aparece solo.
- **Cómo quedó**:
  - **API (C3a)**: `PUT /commands/:alias` reemplaza el comando entero (con el cuerpo del `POST`, aliases incluidos) con `CommandService.updateCommand`, que comparte la validación con `addCommand` (`normalizeCommand`); el port nuevo `updateChatCommand` conserva el `id` y los defaults, rechaza aliases de otro comando, y solo borra o inserta los aliases que cambian (los que quedan conservan su fila y su orden en el export: se ensayó reemplazando los 72 comandos de una copia de `database.db` por sí mismos y el export quedó idéntico). `GET /commands/:alias/defaults` (port `getChatCommandDefaults`, una entrada por campo y clave, el mismo formato del `PUT`). `GET /commands` ahora incluye los subcomandos (`getChatCommands(id, { includeSubcommands })`; el `!help` sigue sin ellos). `GET /lists` trae `isAvailable` y `expiration` (port `getChatListDetails`). Contratos: `COMMAND_ROLES`, `EVENTSUB_EVENT_KEYS` y `commandDefaultsSchema`, con un test que los compara con el core. **No se hizo endpoint de validación**: guardar ya devuelve 400 con el mensaje del chat y el formulario lo muestra sin perder lo escrito.
  - **Bus**: se resolvió el pendiente de B9. `createServices(repos, { onChange })` envuelve las escrituras de comandos, eventos, timers, listas y settings y avisa `(channelId, ChannelChange)` al terminar bien; los contextos del bot lo reciben (`loadReadyChannelContexts(..., onChange)`, `BotSupervisorOptions.onChannelChange`) y `BotService` lo publica como `channel.changed`. Los ítems vencidos pasan por `ListService.removeExpiredItem`, así también avisan. Los `SERVICES` de la API no reciben `onChange` (ya avisa el interceptor), así que nada se publica dos veces. Las variables no avisan (solo cambian por la API o la CLI).
  - **Front (C3b a C3d)**: `apps/web/src/content/` con una ruta por lista y por editor (`/commands`, `/commands/new`, `/commands/$alias`, `/events`, `/events/new`, `/events/$sourceType/$eventKey`, `/timers`, `/timers/new`, `/timers/$name`, `/lists`, `/lists/$name`, `/variables`) en lugar de diálogos: no hizo falta Radix. `content/resources.ts`: `useChannelQuery` (clave bajo `channelResourceKey`, así una escritura o un `channel.changed` recarga todas las lecturas del recurso) y `useChannelWrite`; `channelPath` codifica los nombres. Borrar pide confirmación en línea (`ui/ConfirmButton.tsx`). Comandos: tabla con búsqueda, formulario con request (método, URL, headers en filas, body JSON, mensaje de error), borrar elimina todos los aliases, y al cambiar el primer alias la URL lo sigue; los defaults se editan en la página del comando (valores en JSON). Eventos: los de Twitch con etiqueta y "cuándo" (del README) y las recompensas por título. Timers: el nombre no se cambia al editar. Listas: abrir/cerrar, vencimiento y su acción, ítems con columnas por campo, agregar (key, value y campos JSON), editar (JSON de los campos), quitar y vaciar. Variables: solo nombres, valor con `type="password"`; la página está envuelta en `BroadcasterOnly` (`router.tsx`). `sections.ts` pasó de `soon` a `path`. Estilos nuevos en `ui.module.css` (`textarea`, `danger`, `checkbox`, `badge`) y `content/content.module.css`; token `--font-mono`.
  - **Tests**: `channelApi.test.ts` (reemplazo de comandos con sus errores, defaults, detalle de listas, rutas nuevas en la matriz de permisos y `onChannelChange` en el WS), `channelContext.test.ts` (los servicios avisan solo lo que se escribió bien), `dataTransfer.test.ts` (orden de aliases al reemplazar), `tests/unit/contracts/channels.test.ts`, el supervisor y `entryPoints`; en el front, `commands.test.tsx`, `eventsTimers.test.tsx` y `listsVariables.test.tsx`.
  - **Prueba a mano**: el build en modo `api` sobre una copia de `database.db` (otro `PORT`): las rutas nuevas del panel dan el HTML y las de la API 401 sin sesión; sobre la copia, las lecturas nuevas devuelven los 72 comandos (36 subcomandos que antes no se listaban), 77 defaults y las 4 listas con su estado.
  - **Falta probar con Twitch de verdad**: editar contenido desde el panel con una sesión real, y ver en vivo un cambio hecho por un built-in del chat.

### C4. Settings y overlay ✅ (falta la prueba con Twitch de verdad)

- Settings del canal (incluye `allowModPanel` y los de IA), URL del overlay con copiar y regenerar (avisando que corta los overlays), export (descarga) e import (subir archivo, con `force` explícito).
- **Hecho cuando**: todo lo que hoy se hace con `channel:config`, `overlay:url`, `export` e `import` se puede hacer desde la UI.
- **Cómo quedó**:
  - **API**: casi nada, porque B9 ya tenía las rutas. `settingsSchema` (contratos) dejó de ser un `record` suelto: `channelSettingsSchema` tipa las 6 claves (`ChannelSettings`, `ChannelSettingKey`), con un test que las compara con `DEFAULT_CHANNEL_SETTINGS` del core. Se sumó `importSummarySchema` (`{ added, skipped }` por parte). El límite del body JSON pasó de los 100 KB de Express a 5 MB (`JSON_BODY_LIMIT` en `apps/server/src/index.ts`, `useBodyParser` antes del `listen`): el export de `database.db` ya pesa 57 KB. Hay un test que importa más de 100 KB (sin el cambio daba 413).
  - **Front** (`apps/web/src/channelAdmin/`), rutas `/settings`, `/overlay` y `/data` envueltas en `BroadcasterOnly`:
    - Settings: los booleanos (`allowModPanel`, `allowModAdminCommands`) guardan al tocarlos. Los de IA tienen un borrador que vuelve al valor del server al guardar (así un `channel.changed` se ve si no se está editando), "Save", y "Reset to default" mientras están guardados. El placeholder del trigger es `@<bot>`. Un número que no es número viaja como texto para que el server dé su mensaje.
    - Overlay: la URL en un input `password` de solo lectura hasta "Show"; "Copy" con `navigator.clipboard` (si falla, explica cómo copiarla a mano) y "Regenerate" con `ConfirmButton`.
    - Export/import: la descarga es un Blob `<broadcaster>.json` (el mismo formato de `yarn export`, con 2 espacios). El import lee el archivo en el navegador (un JSON inválido no llega al server); con "Replace everything" el botón pasa a ser un `ConfirmButton` y el submit del form no lo saltea. Al terminar muestra la tabla de agregados y salteados.
  - **Front, general**: `useChannelWrite(id, resource, schema?)` lee la respuesta si recibe un schema y acepta `settings`, `overlay` e `import`; `changedQueriesKey` (en `api/keys.ts`, compartido con `panelEvents`) invalida todo el canal tras un import. Como todas las secciones ya existen, se fue el "Soon" del menú y `Section.path` es obligatorio.
  - **Tests**: `tests/web/channelAdmin.test.tsx` (toggles, guardar, error 400 que conserva lo escrito, reset, cambio por `channel.changed`, URL oculta, copiar y su fallo, regenerar con y sin confirmar, descarga, error del export, import normal, con force solo tras confirmar, JSON inválido, error del server, y que un mod no entra a ninguna), el contrato de settings y el import grande en `channelApi.test.ts`.
  - **Prueba a mano**: el build en modo `api` sobre una copia de `database.db` (otro `PORT`): `/channels/1/settings`, `/overlay` y `/data` dan el panel, la API sin sesión da 401 y un body de 300 KB llega al guard (401, no 413). Los settings guardados del canal real pasan el contrato nuevo.
  - **Falta probar con Twitch de verdad**: cambiar settings, copiar y regenerar la URL del overlay con OBS abierto, y exportar e importar desde el panel con una sesión real.

## Pendientes y riesgos

- **Login con Twitch de verdad**: B8 y B9 no se probaron contra Twitch. C1 es el primer lugar donde se prueba el flujo completo; requiere el redirect registrado (ver la línea de estado del roadmap general).
- **Sesiones en memoria**: reiniciar el server desloguea el panel. Está bien para local; en F3 pasan a la base o a Redis.
- **Built-ins del chat** (resuelto en C3): lo que cambian `!addcommand` y compañía, y los ítems vencidos, se publican en el bus como `channel.changed`.
- **Ejecutable sin client secret (E3)** ✅: Twitch acepta el authorization code flow con **PKCE** sin secret en una app **Public**, así que no hizo falta el Device Code Flow ni cambiar el front. Son dos apps de Twitch distintas (Public para el ejecutable, Confidential para el servidor), elegidas por `DISTRIBUTION`. Los refresh tokens de la Public son de un solo uso: por eso las sesiones del panel ya no guardan uno propio (leen con los tokens de la cuenta).
- **Login unificado** ✅: el login del panel es el login del broadcaster (sus scopes, más `user:read:moderated_channels`): guarda los tokens de la cuenta y crea su canal, así el alta queda en dos logins (panel y bot). Una cuenta que además es bot vuelve a Twitch con los scopes de todos sus roles para no perderlos. Cualquiera que entra al panel queda con un canal (sin bot) aunque sea un mod. Un navegador con sesión que abre el login vuelve directo, y la pestaña que muestra el login vuelve a preguntar la sesión al recuperar el foco.
- **Electron (E1)**: la ventana carga `http://localhost:<PORT>/`, así que no hace falta nada especial en el front; solo no asumir `window.open` para el login (abre el navegador del sistema o una ventana propia: decidirlo en E1).
