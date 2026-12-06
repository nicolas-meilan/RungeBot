# Roadmap del Plan C: UI

Detalle del Plan C del [roadmap general](ROADMAP.md): el panel web (`apps/web`) sobre la API de B9.

> Para retomar en un chat nuevo: leer este archivo, el [roadmap general](ROADMAP.md) y [CLAUDE.md](../CLAUDE.md). Cada paso se hace en una conversación nueva, en la rama `feat/panel-ui` (sale de `main` después del merge del Plan B, PR #4), con commit y push al terminar cada parte, y al terminarlo se actualiza este archivo (✅ y "Cómo quedó") y la línea de estado del roadmap general.
>
> **Estado (06/12/2026)**: C0 ✅ (estilo A, Midnight) y C1a ✅ (username propio). **Paso siguiente: C1b** (`apps/web`). `database.db` está en `004`: el próximo `yarn start` le aplica la `005_user_chosen_username` (con backup `pre-migration`; se ensayó sobre una copia). Propuestas de estilo en el canvas [Panel del bot: propuestas de estilo](https://claude.ai/artifact/Weth5KiwA46KsYYW4Zu99M) (privado del autor).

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
| Contratos en el front | Vite importa `@twitch-bot/contracts` desde su `src` (alias, como Vitest), no desde `dist` (CommonJS). | Evita compilar antes de cada cambio y el interop CJS. |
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
- **C1b. Front**:
  - `apps/web` (workspace `@twitch-bot/web`): Vite, React, TanStack Query y Router, `apiClient`, el hook del WS de eventos, tokens de C0.
- Login: pantalla con un único botón "Log in with Twitch" → `/auth/twitch/panel?returnTo=<ruta actual>`; `GET /api/session` decide si hay sesión; logout. Con `usernameChosen: false`, la pantalla "Choose your username" va antes que todo lo demás.
- Layout: navegación por secciones, selector de canal (los de la sesión, con su `access`), secciones ocultas para mods (las `@BroadcasterOnly`).
- Inicio del canal: estado del bot y del stream, mandar un mensaje como el bot (503 en modo `api`: explicarlo), feed de actividad en vivo.
- Server: estáticos y fallback de la SPA en modo `all`; `yarn dev:web`.
- **Bot en local**: `yarn start` sigue igual y además sirve el panel en `http://localhost:<PORT>/`. **Hecho cuando**: se entra con Twitch de verdad, se ve el estado, se manda un mensaje y el feed muestra comandos del chat; tests del cliente, del login y del layout por rol.

### C2. Onboarding

- Sin canales en la sesión: pantalla de alta. El broadcaster se loguea como cuenta del canal y elige el bot (su propia cuenta u otra), usando `GET /auth/twitch/login`. Hay que ver si la API necesita algo más (por ejemplo, saber que el canal quedó listo sin recargar: `channel.status` ya lo cubre si el canal está en la sesión).
- Reemplaza a `yarn channel:add` para el usuario final; la CLI queda.
- **Hecho cuando**: un canal nuevo se da de alta desde el navegador con el bot andando y arranca sin reiniciar.

### C3. Contenido

- Comandos (con defaults y requests), eventos, timers, listas e ítems, variables (solo nombres; el valor se escribe, nunca se lee).
- Editor de templates: los errores vienen del servidor (la validación del core); evaluar si conviene exponer un endpoint de validación sin guardar.
- **Hecho cuando**: cada recurso se crea, edita y borra desde la UI, y un cambio hecho en otra pestaña aparece solo.

### C4. Settings y overlay

- Settings del canal (incluye `allowModPanel` y los de IA), URL del overlay con copiar y regenerar (avisando que corta los overlays), export (descarga) e import (subir archivo, con `force` explícito).
- **Hecho cuando**: todo lo que hoy se hace con `channel:config`, `overlay:url`, `export` e `import` se puede hacer desde la UI.

## Pendientes y riesgos

- **Login con Twitch de verdad**: B8 y B9 no se probaron contra Twitch. C1 es el primer lugar donde se prueba el flujo completo; requiere el redirect registrado (ver la línea de estado del roadmap general).
- **Sesiones en memoria**: reiniciar el server desloguea el panel. Está bien para local; en F3 pasan a la base o a Redis.
- **Built-ins del chat**: lo que cambian `!addcommand` y compañía no se publica en el bus (pendiente de B9), así que el panel no lo ve en vivo hasta recargar. Conviene resolverlo en C3.
- **Ejecutable sin client secret (E3)**: Twitch no deja usar el authorization code flow sin secret; una app **Public** usa Device Code Flow (código en `twitch.tv/activate`), refresca sin secret y sus refresh tokens son de un solo uso. Son dos apps de Twitch distintas (Public para el ejecutable, Confidential para el servidor), elegidas por la config del deploy. El front solo tiene que poder mostrar "entrá a este link y poné este código" en lugar de redirigir.
- **Electron (E1)**: la ventana carga `http://localhost:<PORT>/`, así que no hace falta nada especial en el front; solo no asumir `window.open` para el login (abre el navegador del sistema o una ventana propia: decidirlo en E1).
