# Plan E: app de escritorio

Objetivo: un streamer descarga **un solo instalador para su sistema** desde GitHub Releases (Windows `RungeBot-Setup-x.y.z.exe`, macOS `.dmg`, Linux `.AppImage`/`.deb`), lo instala, abre **RungeBot**, se loguea con Twitch y el bot corre, sin Node, sin `.env` y sin terminal. Prioridad de entrega: Windows primero, Linux después y macOS al final. El primer cierre del plan se considera alcanzado cuando Windows funciona correctamente; Linux y macOS son ampliaciones posteriores que no bloquean ese cierre. En cada inicio, si hay una actualización, RungeBot ofrece instalarla y reiniciarse o posponerla hasta el próximo inicio.

> Cada paso se hace en una conversación nueva y en la rama del plan (`feat/desktop`, salida de `main` cuando entre `chore/overlay`). Al terminar un paso: ✅, "Cómo quedó" y actualizar el estado del [ROADMAP](ROADMAP.md).

## Decisiones

| Tema | Decisión | Motivo |
|---|---|---|
| Un solo ejecutable | **Todo va empaquetado dentro de la app instalada**: server (API, bot, overlay, WS), panel, página del overlay, `data/`, SQLite con su binario nativo y el runtime de Node (el de Electron). No se instala ni se descarga nada aparte: ni Node, ni Yarn, ni `.env`, ni el repo. El proceso del server es el mismo ejecutable de RungeBot lanzado como `utilityProcess`, no otro programa. | Lo que se instala es lo que corre; no hay pasos manuales ni dependencias del sistema. |
| Tecnología | **Solo Electron.** No hay otra forma de distribuir el ejecutable (nada de Tauri, `pkg`, Node SEA ni "instalá Node y corré `yarn start`" para el usuario final). | El server ya es Node + Nest + `better-sqlite3`: Electron lo corre tal cual. Tauri obligaría a un sidecar de Node igual, y SEA no trae ventana, tray ni instalador. |
| Proceso del server | El server corre en un **`utilityProcess`** de Electron (Node de Electron), en modo `all`. El proceso principal solo maneja ventana, tray, updates y ciclo de vida. | Si el server se cae, la ventana sigue y lo puede reiniciar; el main no se bloquea con SQLite. |
| **Compatible desktop y web** (muy importante) | Todo lo que se haga en este plan tiene que seguir funcionando en las dos versiones: la **desktop** (Electron) y la **web** (`yarn start`, servidor/Docker, panel abierto en un navegador común). Cada paso se prueba en ambas. Las variables nuevas (`ASSETS_DIR`, `LOG_FILE`, ...) son opcionales y sus defaults dejan la versión web igual que antes. Lo exclusivo del escritorio vive en `apps/desktop` o detrás del bridge opcional, y el panel funciona completo sin él. | El mismo código sirve al streamer que instala la app y al deploy en servidor (Plan F). Si algo se rompe en una de las dos, el paso no está terminado. |
| Una base de código | El server no sabe que corre en Electron (regla 4 del ROADMAP). `apps/desktop` lo arranca con env y un mensaje de apagado. El panel solo ve un **bridge opcional** (`window.rungeDesktop`) que en el navegador no existe. | El mismo build del server sirve para `yarn start`, el ejecutable y Docker. |
| Datos | `DATA_DIR` = `app.getPath('userData')` (Windows `%APPDATA%\RungeBot`, macOS `~/Library/Application Support/RungeBot`, Linux `~/.config/RungeBot`): base, backups, exports, `overlay-assets` y logs. Desinstalar **no** borra los datos. | Reinstalar o actualizar no pierde canales. |
| `ENCRYPTION_KEY` | Se genera al primer arranque (32 bytes aleatorios) y se guarda cifrada con `safeStorage` (DPAPI en Windows, Llavero en macOS, libsecret/KWallet en Linux) en `userData`. Se puede exportar desde el menú ("Guardar clave de recuperación") para restaurar un backup en otra máquina. | Sin la clave, tokens y variables de un backup no se leen. En Linux sin keyring `safeStorage` cae a texto plano: se avisa en el primer arranque. |
| App de Twitch | `DISTRIBUTION=desktop` y `PUBLIC_CLIENT_ID` (app **Public**, sin secret, PKCE; ya implementado, ver "App de Twitch" en el ROADMAP). El client ID se inyecta en el build desde una variable del repo, no es secreto. | Un ejecutable no puede guardar un secret. |
| Puerto | `PORT` fijo **6789**. Si está ocupado, diálogo con el motivo y salida (no se busca otro). | El redirect de Twitch (`http://localhost:6789/auth/twitch/callback`) y las URLs del overlay en OBS tienen que ser estables. |
| Login del panel | Dentro de la ventana: se permite navegar a `id.twitch.tv` / `www.twitch.tv` para el login; cualquier otro origen externo se abre en el navegador del sistema. | La cookie de sesión queda en la ventana; los links de la guía o de releases van afuera. |
| Empaquetado | El server se **bundlea** (esbuild) a un solo JS con `better-sqlite3` como única dependencia externa; electron-builder empaqueta `apps/desktop` con ese bundle, `apps/web/dist`, `apps/overlay/dist` y `data/`. `better-sqlite3` no se recompila: sus prebuilds son N-API y cargan en Electron; va en `asarUnpack` solo con `lib/` y el `.node` de la plataforma. | Empaquetar los workspaces con sus symlinks y todo `node_modules` es frágil y pesado. |
| Releases | **Publicar un release en GitHub dispara el build** (`on: release: types: [published]`): un workflow por plataforma compila, empaqueta y sube los instaladores a ese mismo release. La versión sale del tag (`v1.4.0` → `1.4.0`). | Es el flujo que se pidió: armar el release en GitHub y que se buildee solo. |
| Actualizaciones | Al iniciar, si existe un release estable más nuevo y ya tiene el paquete completo de la plataforma (su archivo de update, `latest.yml`, que se sube al final), mostrar un diálogo **Actualizar y reiniciar / Ahora no**. Posponer no se guarda: se vuelve a ofrecer al próximo inicio. Al aceptar, descargar, cerrar el server ordenadamente, aplicar e iniciar la nueva versión. Con **electron-updater** (proveedor GitHub), bundleado en el main. | El usuario controla cuándo actualiza; si lo pospone puede seguir usando el bot, y la base no se toca durante una descarga/aplicación. |
| Plataformas y prioridad | **1. Windows x64** (NSIS y portable), **2. Linux x64** (AppImage y deb), **3. macOS arm64 y x64** (un `.dmg` por arquitectura). Windows es el tramo principal y se considera terminado cuando el flujo completo funciona en Windows; Linux y macOS quedan como ampliaciones posteriores y no bloquean ese cierre. | Se valida primero el sistema que se va a distribuir antes; Linux es el siguiente y macOS el último. |
| Firma | Primera versión sin certificado pago. **Windows**: el ejecutable sin firma puede activar SmartScreen. Un certificado muestra el editor verificado, pero no garantiza quitar de inmediato el aviso de reputación para descargas nuevas. **macOS**: firma ad-hoc en los builds actuales; distribución sin el paso de “Abrir igualmente” requiere Developer ID y notarización. **Linux**: no necesita firma de código para el flujo planeado. Costos y límites están documentados en README; firma de Windows y notarización de Apple siguen opcionales en E8. | Poder instalar y usar Windows no depende de pagar certificado; la firma se evalúa aparte. |

## Arquitectura

```mermaid
flowchart LR
  subgraph electron[RungeBot app]
    main[main process<br/>ventana, tray, updates,<br/>clave, ciclo de vida]
    win[BrowserWindow<br/>panel en localhost:6789]
    pre[preload<br/>window.rungeDesktop]
    srv[utilityProcess<br/>server bundle, modo all]
    main -->|fork + env| srv
    main -->|shutdown / exit| srv
    main --> win
    pre --- win
    pre <-->|IPC| main
  end
  srv --> db[(userData/database.db)]
  srv --> twitch[Twitch IRC + EventSub]
  obs[OBS] -->|localhost:6789/overlay/token| srv
  main -->|electron-updater: releases/latest + latest.yml| gh[GitHub Releases]
  win -->|aviso rojo: actualizar o abrir releases/tag/vX| pre
```

## Pasos

Cada paso deja `yarn start`, los scripts y `yarn verify` andando (reglas del ROADMAP). Los pasos E1 y E2 no suman Electron todavía: preparan el server para que se pueda embeber.

### E1. Server embebible ✅

- Separar `start.ts` en `runServer(options): Promise<{ stop() }>` (en `apps/server/src/runServer.ts`) y el entrypoint de CLI que lo llama y engancha `SIGTERM`/`SIGINT`. `apps/desktop` va a tener su propio entrypoint que lo llama y escucha el mensaje de apagado del `parentPort`.
- **Assets configurables**: `paths.ts` deja de depender solo de `PACKAGE_ROOT` (que sale de `__dirname` y se rompe al bundlear). Variable de deploy nueva `ASSETS_DIR` (opcional; default `PACKAGE_ROOT`) para `data/`, `apps/web/dist` y `apps/overlay/dist`. El `.env` se sigue leyendo de `PACKAGE_ROOT` solo si existe (en el ejecutable no hay `.env`: la env la arma el main).
- **Logs a archivo**: variable `LOG_FILE` (opcional) que suma un transport de archivo con rotación (por tamaño, ~5 MB × 5) al logger. Sin dependencias nativas.
- Señal de "listo": el server ya responde `/health`; el entrypoint del desktop además manda `{ type: 'ready' }` o `{ type: 'failed', reason }` por `parentPort` (puerto ocupado, config inválida, migración fallida).
- **Compatible desktop y web**: `runServer` lo usan tanto el entrypoint de CLI (`yarn start`, servidor) como el embebido (desktop). Sin `ASSETS_DIR` ni `LOG_FILE`, todo se comporta igual que antes.
- **Hecho cuando**: tests de `runServer` (arranque, `stop()` idempotente, error de puerto con motivo), de `ASSETS_DIR` distinto del repo y del logger a archivo. Además, `yarn start` probado a mano con el panel en el navegador, sin cambios de comportamiento.

**Cómo quedó**

- [runServer.ts](../apps/server/src/runServer.ts): `runServer()` arranca todo (config → log a archivo → base → permisos → limpieza de archivos del overlay → `startApplication`) y devuelve `{ channels, url, stop() }`. `stop()` es idempotente: para la app, cierra la base, loguea "Server stopped." y cierra el archivo de log. Si el arranque falla, cierra lo que abrió, loguea el motivo y tira `ServerStartError` con `reason` (`config`, `port-in-use`, `database` o `unknown`) y un mensaje para el usuario.
- [start.ts](../apps/server/src/start.ts) (versión web, `yarn start`) y [embedded.ts](../apps/server/src/embedded.ts) (proceso hijo) solo envuelven `runServer`. El embebido, en [embeddedServer.ts](../apps/server/src/embeddedServer.ts), habla con el padre por `process.parentPort` (`utilityProcess` de Electron) o por el IPC de un `fork` de Node: manda `ready` (`url`, `channels`), `failed` (`reason`, `message`, y sale con 1) o `stopped` (después de un `shutdown`, y sale con 0 o con 1 si el apagado falló). Un `shutdown` que llega durante el arranque espera a que termine. Los schemas están en [contracts/serverProcess.ts](../libs/contracts/src/serverProcess.ts). Corrido sin padre, avisa y sale con 1.
- `ASSETS_DIR` (`getAssetsDir`/`getAssetPath`): `data/`, `apps/web/dist` y `apps/overlay/dist` con la misma estructura del repo. `LOG_FILE` (`getLogFile`, relativo a `DATA_DIR`): transport propio en [logFile.ts](../apps/server/src/logFile.ts) que escribe sincrónico (el `File` de winston perdía las últimas líneas si el proceso salía enseguida) y rota a 5 MB × 5 archivos. Dependencia nueva de `apps/server`: `winston-transport`, que ya venía con winston.
- Probado a mano: `yarn start` con una `DATA_DIR` nueva (health, panel y overlay en el navegador) y `embedded.js` con un `fork` de Node (`ready` → `shutdown` → `stopped`, puerto ocupado → `failed`/`port-in-use`, todo en el archivo de log).
- Para E2 y E3: `openDatabase` no crea `DATA_DIR` (falla con `database`): el main tiene que pasar una carpeta que exista (`userData` ya existe). El `.env` se sigue buscando en `PACKAGE_ROOT`, que en el bundle sale de `__dirname`: revisar en E2 que no levante un `.env` ajeno (la env que arma el main igual tiene prioridad).

### E2. Bundle del server ✅

- `yarn bundle:server`: esbuild empaqueta `runServer` + el entrypoint del desktop en `apps/desktop/build/server.js` (CJS, `platform: node`), con `better-sqlite3` externo y los `require` opcionales de Nest (`@nestjs/microservices`, `@nestjs/websockets/socket-module`, `class-validator`, `class-transformer`, ...) marcados como ignorados. Copia `data/`, `apps/web/dist` y `apps/overlay/dist` a `apps/desktop/build/assets`.
- Verificar con **Node plano fuera del repo**: copiar `apps/desktop/build` a una carpeta temporal, `node server.js` con `DATA_DIR`, `ASSETS_DIR`, `DISTRIBUTION=desktop`, `PUBLIC_CLIENT_ID` y `ENCRYPTION_KEY` en la env; responde `/health`, sirve el panel y el overlay, migra una base nueva.
- Primer chequeo de la versión de Node que trae el Electron elegido: tiene que ser ≥ 22.12 (`require(esm)` para Nest 12) y soportar lo que usa el código (el repo pide Node 26; si Electron trae uno menor, bajar `engines` o el target es parte de este paso).
- **Hecho cuando**: test de humo en CI que corre el bundle con Node y pega a `/health`.

**Cómo quedó**

- [scripts/bundle-server.mjs](../scripts/bundle-server.mjs) (`yarn bundle:server`, que antes hace `build`, `build:web` y `build:overlay`): esbuild (devDependency de la raíz) toma `apps/server/dist/embedded.js` y arma `apps/desktop/build/server.js` (CJS, `target: node24`, `keepNames`, sourcemap; ~7 MB más 12 MB del map) y copia `data/`, `apps/web/dist` y `apps/overlay/dist` a `apps/desktop/build/assets/` (el `ASSETS_DIR` del desktop). Externos: `better-sqlite3` y los opcionales que no están instalados (`@nestjs/microservices`, `@nestjs/websockets`, `class-validator`, `class-transformer`, `bufferutil`, `utf-8-validate`). Nest 12 (ESM) bundleado a CJS anduvo sin más ajustes. `apps/desktop/build/` está en `.gitignore` y fuera de ESLint.
- **`.env`**: el server embebido no lo lee nunca (`skipEnvFile()` de [appConfig.ts](../libs/config/src/appConfig.ts), que llama `runEmbeddedServer`): en el bundle `PACKAGE_ROOT` apunta a la raíz del repo y levantaba el `.env` del desarrollador. La env la arma el padre entera. `yarn start`, `yarn dev` y los scripts lo siguen leyendo. Ojo: en el bundle `PACKAGE_ROOT` no significa nada, así que `DATA_DIR`, `ASSETS_DIR` y `LOG_FILE` tienen que ser absolutas (`LOG_FILE` puede ser relativa a `DATA_DIR`).
- **Node**: Electron 45.7 (el estable al 10/12/2026) trae Node 24.23. No había APIs de Node 26 en el código; `engines` bajó a `>=24.12` y el bundle apunta a `node24`. `.nvmrc` sigue en 26 para desarrollo.
- [scripts/smoke-bundle.mjs](../scripts/smoke-bundle.mjs) (`yarn smoke:bundle`): copia `apps/desktop/build` y `better-sqlite3` a una carpeta temporal fuera del repo, hace `fork` de `server.js` con solo la env que daría el padre (`DATA_DIR` nueva, `ASSETS_DIR`, `LOG_FILE`, `DISTRIBUTION=desktop`, `PUBLIC_CLIENT_ID`, `ENCRYPTION_KEY`, puerto libre), espera `ready`, chequea `/health`, el panel (`/`) y el overlay (`/overlay-app/`), manda `shutdown`, espera `stopped` y exit 0, y revisa que la base quedó migrada. Si falla, muestra el log. Probado en Windows con Node 26.14 y 24.13.
- [.github/workflows/ci.yml](../.github/workflows/ci.yml) (PRs, push a `main` y manual): job `verify` (Node del `.nvmrc`, `yarn verify` + `build:overlay`) y job `bundle` con **Node 24** (`bundle:server` + `smoke:bundle`). Corepack se instala con npm (Node 25+ no lo trae). E6 suma `release.yml` aparte.
- Para E5: `better-sqlite3` 13 trae binarios **N-API** precompilados para todas las plataformas (`prebuilds/win32-x64.node`, `darwin-arm64`, `linux-x64`, ...); el mismo `.node` anduvo con Node 26 y 24, así que en Electron probablemente no haga falta `@electron/rebuild`: alcanza con copiar el paquete a `app.asar.unpacked`. Confirmarlo en E3 con `utilityProcess`.

### E3. `apps/desktop` mínimo ✅

- Workspace nuevo `apps/desktop` (Electron, TypeScript, fuera de `tsc -b` como `apps/web`; ESLint le impide importar código del server: solo arranca el bundle).
- Main:
  - `app.requestSingleInstanceLock()`: abrir otra vez enfoca la ventana existente.
  - Clave: lee o genera `ENCRYPTION_KEY` con `safeStorage`.
  - `utilityProcess.fork(server.js, { env })` con `DATA_DIR`, `ASSETS_DIR`, `LOG_FILE`, `DISTRIBUTION=desktop`, `PUBLIC_CLIENT_ID`, `PORT=6789`.
  - Espera `ready`; mientras, una pantalla de carga local (HTML empaquetado). Con `failed`, diálogo con el motivo y botón "Abrir logs".
  - Si el server se cae después de arrancar, lo reinicia hasta 3 veces por minuto; después, diálogo.
  - Al salir: manda `shutdown`, espera hasta 10 s a que cierre (chat, overlays, base) y recién ahí termina.
- Ventana: `contextIsolation`, `sandbox`, sin `nodeIntegration`; carga `http://localhost:6789`; política de navegación del cuadro de decisiones; guarda tamaño y posición.
- Preload: `window.rungeDesktop = { version, platform, openExternal(url), onUpdate(cb), ... }`. El tipo y su schema van en `libs/contracts/src/desktop.ts`, así el panel lo usa sin importar nada de Electron.
- `yarn dev:desktop`: bundle + `electron .` contra un `DATA_DIR` de desarrollo (nunca el `database.db` de la raíz).
- **Hecho cuando**: en Windows, `yarn dev:desktop` abre la ventana, login del panel con Twitch de verdad (app Public, redirect `http://localhost:6789/auth/twitch/callback` registrado), alta de canal y bot desde el panel, overlay en OBS desde `localhost:6789`, y cerrar la app apaga todo limpio.

**Cómo quedó**

- Workspace [apps/desktop](../apps/desktop/) (`electron@45.7.0`; el binario se baja la primera vez que se usa, no en el `yarn install`). [scripts/bundle-desktop.mjs](../scripts/bundle-desktop.mjs) arma con esbuild `build/main.js` (`node24`) y `build/preload.js` (`chrome156`, con todo adentro porque un preload con `sandbox` solo puede pedir `electron`) y copia `static/` (pantalla de carga). `PUBLIC_CLIENT_ID` queda escrito en el main con `define`: el de la env del build o, si no está, el del `.env` de la raíz (solo esa línea). `yarn build:desktop` = `bundle:server` + eso; `yarn dev:desktop` además abre `electron .`. Tipado aparte (`apps/desktop/tsconfig.json`, en `yarn typecheck`); ESLint le permite solo `@runge-bot/contracts`.
- [main.ts](../apps/desktop/src/main.ts): instancia única (la segunda sale con 0 y enfoca la primera); en dev `userData` es `%APPDATA%\RungeBot-dev`. Clave en [encryptionKey.ts](../apps/desktop/src/encryptionKey.ts) (`userData/encryption-key.json`, API **asincrónica** de `safeStorage`: la sincrónica está deprecada en Electron 45): si existe y no se puede leer, diálogo y salida, nunca se regenera; sin cifrado del sistema queda en claro y se avisa al crearla; si el sistema rotó su clave, se vuelve a guardar.
- Server en [serverHost.ts](../apps/desktop/src/serverHost.ts) (un `utilityProcess` por vez, `start` / `stop(timeout)` / `onCrash`, `stop` durante el arranque cancela) con la env de [serverEnv.ts](../apps/desktop/src/serverEnv.ts): solo variables del sistema más las nuestras, así nada de la shell (`SERVER_MODE`, `NODE_OPTIONS`, secretos) le llega. `failed` → diálogo con el motivo (textos propios en [messages.ts](../apps/desktop/src/messages.ts), inglés o castellano según el sistema) y "Abrir logs" (`userData/logs`). Caída después de `ready` → pantalla de carga y reinicio, hasta 3 por minuto ([restartPolicy.ts](../apps/desktop/src/restartPolicy.ts)). Salir: `shutdown`, hasta 10 s, después `kill`. Hasta el tray (E4), cerrar la ventana sale en todos los sistemas.
- Ventana: `contextIsolation`, `sandbox`, sin `nodeIntegration`, menú escondido; tamaño y posición en `userData/window-state.json` ([windowState.ts](../apps/desktop/src/windowState.ts), se descarta la posición si la pantalla ya no está). [navigation.ts](../apps/desktop/src/navigation.ts): la ventana principal solo muestra el panel (`http://localhost:6789`). Todo login (`/auth/twitch/panel`, `/auth/twitch/login` o una página de Twitch) se abre en una **ventana de login modal** ([loginWindow.ts](../apps/desktop/src/loginWindow.ts)) encima del panel, donde quedan `https://id.twitch.tv`, `https://auth.twitch.tv` (cambio de cuenta) y `https://www.twitch.tv`. Cerrarla (X o Esc) es "volver" sin loguear; cuando Twitch vuelve a la app (el callback), se cierra y la ventana principal carga esa URL. Otros http(s) y `mailto:` van al sistema (el main loguea origen y ruta); lo demás se bloquea; `window.open` nunca abre ventana propia. Los pedidos de permisos solo se aceptan del panel.
- Sesión de Twitch ([twitchSession.ts](../apps/desktop/src/twitchSession.ts)): el login del panel la reutiliza (entrar y salir rápido), pero antes del login de un bot (`/auth/twitch/login?role=bot`) la ventana de login espera a que se borren las cookies de `twitch.tv` y el almacenamiento de las páginas de login, así Twitch pide la cuenta del bot de cero en vez de ofrecer la del streamer. La cookie del panel no se toca. Después de un logout del panel (`POST /api/session/logout` con 204, visto con `webRequest.onCompleted`) se borran **todas** las cookies de la ventana y el almacenamiento de las páginas de Twitch; lo que el panel guarda en su propio almacenamiento (el idioma) queda. Solo en el escritorio: en la web los datos son del navegador del usuario.
- Bridge: [contracts/desktop.ts](../libs/contracts/src/desktop.ts) (`DesktopBridge`: `version`, `platform`, `openExternal`) y [preload.ts](../apps/desktop/src/preload.ts), que lo expone solo si la página es del panel (las de Twitch en la misma ventana no lo ven); el main solo atiende `openExternal` desde el panel. El panel todavía no lo usa.
- `better-sqlite3` (N-API) cargó en el `utilityProcess` sin `@electron/rebuild`.
- Sesión del panel: probado con el depurador remoto que la cookie `runge_bot_session` sobrevive a cerrar y abrir la app y a pasar por el login del bot. Para diagnosticar cierres, el server (las dos versiones) loguea el logout, la sesión vencida y la cookie que no coincide con ninguna sesión.
- Tests en [tests/unit/desktop](../tests/unit/desktop/) (navegación, reintentos, env, clave, ventana, host del server). CI: el job `bundle` corre `build:desktop` + `smoke:bundle`.
- Probado a mano en Windows: arranca, migra una base nueva en `RungeBot-dev`, panel y `/health` responden, segunda instancia sale, matar el proceso del server lo reinicia, cerrar la ventana loguea "Server stopped." y guarda la ventana. El usuario probó el login con Twitch dentro de la ventana (panel y bot), el alta y los diálogos. Si el login pasa por otro host de Twitch, aparece en la consola ("Opened outside the app") y se suma a `TWITCH_LOGIN_ORIGINS`.

### E4. Comodidades de escritorio (falta la prueba manual)

- **Tray** (barra de menú en macOS): estado (corriendo / con errores / detenido), "Abrir panel", "Copiar URL del overlay", "Reiniciar bot", "Salir". Cerrar la ventana la esconde al tray (la primera vez avisa con una notificación); "Salir" apaga de verdad. En macOS además: menú de la app estándar (Cmd+Q apaga limpio) y click en el Dock reabre la ventana. En GNOME el tray necesita la extensión AppIndicator: si no hay tray, cerrar la ventana minimiza en vez de esconder.
- **Iniciar con el sistema**, apagado por defecto, con toggle en el tray y en Settings del panel (vía bridge). Arranca minimizado al tray. Windows y macOS con `app.setLoginItemSettings`; Linux escribiendo un `.desktop` en `~/.config/autostart` (Electron no lo soporta ahí; con AppImage apunta a `$APPIMAGE`).
- **Notificaciones nativas** para lo que hoy solo ve el log y requiere acción: token de una cuenta inválido (hay que volver a loguear), canal que no pudo arrancar, server reiniciado. Salen de eventos del `EventBus` que el main escucha por el WS del panel o por mensajes del `utilityProcess` (a definir al planear el paso; sin `if (electron)` en el core).
- Menú "Ayuda": abrir carpeta de datos, abrir logs, hacer backup ahora (`yarn backup` por dentro), guardar clave de recuperación y "Acerca de RungeBot".
- **Acerca de**: página del panel (`/about`, también en el navegador) que abren el menú "Ayuda → Acerca de RungeBot" (en macOS, el ítem estándar del menú de la app) y un link al pie del menú lateral. Muestra:
  - nombre (**RungeBot**) y logo;
  - versión instalada (la del bridge en la app; en el navegador, la que devuelve el server en `/health`, que suma `version`);
  - contacto: `sebastian.nicolas.meilan@gmail.com` (`mailto:`);
  - repositorio: `https://github.com/nicolas-meilan/RungeBot`;
  - donaciones:
    - Mercado Pago: alias **`rungekutta`**, con botón de copiar;
    - PayPal: `https://www.paypal.com/donate/?hosted_button_id=83U8QE9H5UFMS`;
  - licencia (PolyForm Noncommercial 1.0.0).
  Los datos viven en una sola constante del panel; los links externos se abren en el navegador del sistema (la política de navegación de la ventana deja pasar `mailto:`, `github.com/nicolas-meilan/RungeBot` y `paypal.com` hacia afuera). Textos en i18next.
- **Backup automático** diario en `userData/backup` (se conservan los últimos 7), además del que ya hace la migración.
- **Hecho cuando**: tests del main con los módulos de Electron mockeados (ciclo de vida, reintentos, single instance, política de navegación) y prueba manual de cada ítem.

**Cómo quedó**

- **Avisos y pedidos entre server y main** (se decidió por el `utilityProcess`, no por el WS del panel, que pide sesión): [contracts/serverProcess.ts](../libs/contracts/src/serverProcess.ts) suma `notice` (`login-expired` con la cuenta, `channel-failed` con el canal) y pedidos con `id` (`backup` con `label` `manual`/`daily` → `backup-done`; `overlay-urls` → `overlay-urls`; error → `request-failed`). `runServer({ onNotice })` → `startApplication` → `SERVER_NOTICES` (Nest, [serverNotices.ts](../apps/server/src/services/serverNotices.ts), un listener que tira no rompe nada); los disparan `BotSupervisor` (`onChannelFailed`) y el token store (`createAccountTokenStore(repos, { onLoginExpired })`, cuando Twitch rechaza el refresh token). `RunningServer` suma `backup(label)` y `overlayUrls()`; el embebido los atiende y `start.ts` no (quedan en el log). `pruneBackups` en [backup.ts](../libs/db/src/backup.ts): después de cada diario deja los últimos 7 `*-daily.db`; los manuales y los de migración no se tocan.
- **Versión**: `APP_VERSION` (opcional; el main pasa `app.getVersion()`) o el `package.json` de la raíz, con `getAppVersion()` ([appVersion.ts](../libs/config/src/appVersion.ts)). `/health` = `{ status, version }` (`healthSchema` en contracts/session).
- **Main** ([main.ts](../apps/desktop/src/main.ts)): tray con estado (iniciando / corriendo / con problemas / detenido, más una línea por aviso hasta que se abre el panel), abrir panel, copiar URL del overlay (submenú con varios canales; se relee cada 30 s), reiniciar bot (stop + start, no cuenta como caída), iniciar con el sistema, Ayuda y Salir; menús armados en [menus.ts](../apps/desktop/src/menus.ts) (puros, testeados). Cerrar la ventana la esconde (la primera vez, notificación; `preferences.json` en userData); sin tray, cierra la app como antes. Menú de la app: Edit/View/Window y Ayuda (en Windows y Linux aparece con Alt); en macOS, menú RungeBot con Acerca de y Salir, y click en el Dock reabre. Notificaciones de avisos (la misma cuenta o canal, una vez por hora: [noticeThrottle.ts](../apps/desktop/src/noticeThrottle.ts)) y de server reiniciado; click abre el panel. Backup diario: al quedar listo y cada hora, si pasaron 24 h desde `lastDailyBackupAt`.
- **Iniciar con el sistema** ([autoStart.ts](../apps/desktop/src/autoStart.ts)): Windows/macOS con `setLoginItemSettings` (ruta + `--hidden`; en dev, Electron + la carpeta de la app), Linux con `~/.config/autostart/rungebot.desktop` (`$APPIMAGE` si existe). Con `--hidden` (o `wasOpenedAtLogin` en macOS) la ventana no se muestra. Bridge: `getStartWithSystem()` / `setStartWithSystem(on)`, solo desde el panel.
- **Clave**: "Guardar clave de recuperación" escribe un `.txt` con la clave y una advertencia; "Importar clave de recuperación" acepta ese archivo o un `.env` con `ENCRYPTION_KEY` (migrar desde `yarn start`), guarda una copia de la anterior (`encryption-key-<ms>.json.bak`) y reinicia el server con la nueva.
- **Panel**: `/about` pública ([AboutPage.tsx](../apps/web/src/about/AboutPage.tsx), datos en [aboutInfo.ts](../apps/web/src/about/aboutInfo.ts)), versión del bridge o de `/health`; link al pie del menú; tarjeta "App de escritorio" en Settings solo con bridge ([DesktopSettings.tsx](../apps/web/src/desktop/DesktopSettings.tsx)). Ícono de ventana, tray y notificaciones: `logo.png` del panel copiado a `build/static/icon.png`.
- Probado a mano (Windows, dev): arranca, `/health` con versión, `/about`, backup diario escrito. **Falta** (lo hace el usuario): tray (cada ítem), esconder y reabrir, primera notificación, reiniciar bot, copiar URL, backup ahora, guardar/importar clave, iniciar con el sistema (reiniciar Windows o cerrar sesión), Acerca de desde el menú y desde Ayuda, y las notificaciones de avisos (por ejemplo, revocar la app de un bot en Twitch).

### E5. Instalador

- electron-builder en `apps/desktop`:
  - **Windows x64**, un único `RungeBot-Setup-<versión>.exe` (NSIS asistido): elegir carpeta, instalación por usuario (sin pedir admin), accesos directos en escritorio y menú inicio, entrada en "Aplicaciones instaladas" con desinstalador que pregunta si se borra `%APPDATA%\RungeBot` (por defecto se conserva). Instalar una versión nueva encima reemplaza la anterior (cierra la app si está abierta).
  - **macOS**: `RungeBot-<versión>-arm64.dmg` y `RungeBot-<versión>-x64.dmg` (arrastrar a Aplicaciones), firma ad-hoc, `LSUIElement` no (la app aparece en el Dock), categoría `public.app-category.utilities`.
  - **Linux x64**: `RungeBot-<versión>.AppImage` (corre sin instalar; se integra al menú si el usuario quiere) y `rungebot_<versión>_amd64.deb` (Ubuntu/Debian, con dependencias de libsecret declaradas).
  - Todo dentro del `app.asar` (server bundleado, panel, overlay, `data/`), salvo el `.node` de `better-sqlite3` en `app.asar.unpacked`.
  - `appId` `com.rungebot.app`, nombre de producto **RungeBot**, íconos generados desde el logo del panel (`.ico`, `.icns` y PNGs).
  - `asarUnpack` para `better-sqlite3`, con solo el prebuild N-API de la plataforma y arquitectura que se empaqueta (el `.node` es distinto en cada una; no hace falta recompilar).
- `yarn dist:desktop`: bundle + build de web y overlay + electron-builder para la plataforma actual (en macOS, las dos arquitecturas), en `apps/desktop/release/`.
- README: sección "Instalar la app" por sistema (descarga, avisos de SmartScreen y Gatekeeper, dónde quedan los datos, cómo migrar desde `yarn start`: copiar `database.db`, `overlay-assets/` y usar la misma `ENCRYPTION_KEY` → menú "Importar clave").
- **Hecho para cerrar el tramo principal**: en una máquina o VM Windows x64 **sin Node ni nada del repo**: instalar, abrir, usar (login, alta, overlay en OBS), instalar una versión mayor encima comprobando que la base y los datos siguen, y desinstalar comprobando la opción de conservar o borrar datos. Al completar ese flujo, E5 queda cerrado para Windows.
- **Ampliaciones posteriores, en este orden**: repetir el flujo de instalación/uso/actualización en Ubuntu x64 (AppImage y deb); después producir y validar ambos DMG en macOS, empezando por Apple Silicon. Estas pruebas no bloquean el cierre de Windows.

**Implementación actual (10/12/2026)**

- `yarn dist:desktop` empaqueta la plataforma actual; en macOS prepara arm64 y x64. Prioridad de validación: Windows, Linux, macOS. `electron-builder` configura NSIS, DMG, AppImage y deb (siempre `--publish never`).
- En Windows están disponibles `yarn dist:desktop:setup` (NSIS), `yarn dist:desktop:portable` (un único `.exe`, sin instalar) y `yarn dist:desktop:windows` (los dos con un solo bundle).
- **Revisión (10/12/2026)**: se sacó `@electron/rebuild`. Sin toolchain "pasaba" sin compilar nada (dejaba `build/Release/obj`), y con toolchain el binario compilado le ganaría al prebuild. `better-sqlite3` carga primero `build/Release` y después `prebuilds/<plataforma>-<arquitectura>.node` (N-API), que anda en Electron. `files` excluye `deps/`, `src/`, `build/`, `binding.gyp` y los prebuilds de otras plataformas: en `app.asar.unpacked` quedan `lib/` y `win32-x64.node`, ~27 MB menos. El portable usa `PORTABLE_EXECUTABLE_FILE` para "Iniciar con el sistema" (`execPath` es una carpeta temporal que cambia en cada arranque).
- [scripts/smoke-desktop-package.mjs](../scripts/smoke-desktop-package.mjs) (`yarn smoke:desktop [versión]`): arranca `release/win-unpacked/RungeBot.exe` (o `linux-unpacked/rungebot`) con `--user-data-dir` temporal y `--hidden`, espera `/health` en `127.0.0.1:6789` (y la versión, si se pasa), chequea el panel y el overlay, y mata el árbol de procesos. Probado en Windows: el paquete arranca, migra una base nueva y sirve todo. Con PowerShell 5.1, `Invoke-RestMethod` a `localhost` se vencía aunque el server respondía; por eso es Node.
- Los iconos `.ico`, `.icns` y PNG se generan desde `apps/web/public/logo.png`. README documenta instalación y migración desde `yarn start`.
- Generados `apps/desktop/release/RungeBot-Setup-1.0.0.exe` (~127 MB) y `RungeBot-Portable-1.0.0.exe` (~115 MB) en Windows x64. **Siguiente para cerrar Windows:** instalación en una máquina limpia, login/alta/OBS, actualización sobre una versión anterior con datos conservados y desinstalación. Después: Linux y, por último, macOS; no bloquean el cierre del tramo Windows.

### E6. Build en GitHub Releases

- `.github/workflows/release.yml`, `on: release: types: [published]`:
  - Fases secuenciales: **Windows x64 primero** (NSIS y portable); al validar ese flujo, añadir **Linux x64** (AppImage y deb); **macOS arm64/x64 al final**. Un fallo en una plataforma posterior no debe retirar ni bloquear los assets Windows ya generados.
  - Cada fase usa `actions/setup-node` con el `.nvmrc`, Corepack, `yarn install --immutable`, versión desde `github.event.release.tag_name` escrita en `apps/desktop/package.json` y el comando de empaquetado de esa plataforma.
  - Primero sube Windows al release con su checksum; después adjunta Linux y, por último, macOS, cada una con sus checksums. E7 solo ofrece una versión cuando el paquete requerido por esa instalación está completo.
  - `PUBLIC_CLIENT_ID` sale de `vars.PUBLIC_CLIENT_ID` del repo; no hay secretos en el build.
- **Hecho para el primer cierre**: un release de prueba (`v0.1.0-beta.1`, pre-release) publica instalador, portable y checksum Windows. Linux y macOS se agregan en las fases posteriores, en ese orden.

**Implementación actual (10/12/2026)**: [release.yml](../.github/workflows/release.yml), job `windows` en `windows-latest`. Valida el tag (`vX.Y.Z[-pre]`; si tiene `-`, el release tiene que ser pre-release) y que exista `vars.PUBLIC_CLIENT_ID`, si no falla antes de buildear. Después: Node del `.nvmrc`, Corepack, `yarn install --immutable`, versión del tag en `apps/desktop/package.json`, `yarn dist:desktop:windows`, `yarn smoke:desktop <versión>` sobre el paquete y `gh release upload --clobber` del setup, el portable y `SHA256SUMS-windows.txt`. `concurrency` por tag. Linux y macOS van a ser jobs aparte e independientes. **Falta**: publicar (la variable `PUBLIC_CLIENT_ID` ya está en el repo) el pre-release `v0.1.0-beta.1` para probarlo de punta a punta.
- `.github/workflows/ci.yml` (si todavía no existe): `yarn verify` en cada PR, más el test de humo del bundle de E2.
- Convención: tags `vMAJOR.MINOR.PATCH`; un tag con `-beta` se publica como *pre-release* y la app estable no lo ofrece.

### E7. Actualización con confirmación al iniciar (falta la prueba de punta a punta)

- Main: al iniciar, revisar `GET /repos/nicolas-meilan/RungeBot/releases/latest` sin auth, con `User-Agent: RungeBot` y timeout. Ignorar drafts y pre-releases, comparar semver y exigir que el release tenga el paquete de la plataforma ya publicado. No mostrar diálogo si no hay una versión nueva o si falla la red.
- Diálogo en Windows: **"Actualizar y reiniciar"** descarga el instalador NSIS, cierra el server de forma ordenada, aplica la versión y vuelve a abrir RungeBot. La actualización conserva `%APPDATA%\RungeBot`. **"Ahora no"** cierra el diálogo y deja iniciar la versión instalada; la decisión no se persiste, así que se vuelve a preguntar en el siguiente arranque mientras siga disponible esa versión.
- Mantener el aviso en panel/tray durante la sesión pospuesta, con enlace a Releases como alternativa. El bridge ofrece estado, progreso, cancelar mientras descarga y reiniciar para aplicar. Nunca se reemplaza la app mientras el server esté usando su base.
- Alcance por prioridad: Windows primero (NSIS); Linux después (AppImage, con actualización propia del formato; `.deb` puede abrir la página del release); macOS al final, cuando firma/notarización y el artefacto de actualización estén resueltos. El portable de Windows se actualiza reemplazando manualmente el `.exe` y no ofrece auto-update.
- **Hecho para el primer cierre**: Windows muestra el diálogo al iniciar; "Ahora no" deja usar el bot y vuelve a preguntar tras cerrar/abrir; aceptar descarga, instala y reinicia sin perder datos. Validar semver, pre-release, paquete ausente, error/red interrumpida y actualización instalada en Windows. Linux y, por último, macOS se incorporan después sin reabrir el cierre Windows.

**Cómo quedó**

- Se usa **electron-updater** 6.8 (proveedor GitHub, `publish` en el `build` de [apps/desktop/package.json](../apps/desktop/package.json)) en vez de pegarle a mano a la API: verifica el sha512, ignora los pre-releases si la versión instalada es estable (una beta instalada recibe betas; `allowDowngrade` apagado), instala NSIS en silencio en la misma carpeta y permite cancelar. Va bundleado en `main.js` (con `builder-util-runtime` para el `CancellationToken`), así que los dos son devDependencies y electron-builder no los copia. electron-builder genera `latest.yml`, el `.blockmap` y `resources/app-update.yml` aunque corra con `--publish never`.
- [updates.ts](../apps/desktop/src/updates.ts) (sin Electron, testeado): estados `none` / `available` / `downloading` (porcentaje entero) / `installing` / `failed` (`UpdateState` en [contracts/desktop.ts](../libs/contracts/src/desktop.ts)). `check` nunca rechaza: sin red, sin releases o sin `latest.yml` es "sin update" y solo queda en el log. `install` descarga, después corre `beforeInstall` y recién ahí el instalador; cancelar vuelve a `available`; un fallo queda en `failed` y se puede reintentar. [electronUpdater.ts](../apps/desktop/src/electronUpdater.ts) adapta electron-updater (`autoDownload` y `autoInstallOnAppQuit` apagados, `quitAndInstall(true, true)`).
- Main: solo en la app empaquetada. Chequea en paralelo al arranque del server; diálogo **Actualizar y reiniciar / Ahora no**, o una notificación si arrancó con `--hidden`. Solo el setup NSIS de Windows instala (`canInstallUpdates`); el portable y, por ahora, Linux y macOS ofrecen **Abrir la página de descarga**. Antes del instalador (`stopForUpdate`): `quitting`, `server.stop`, `readyToQuit` y se destruye el tray, así `quitAndInstall` cierra la ventana y sale sin trabas. Tray: actualizar / descargando N% + cancelar / instalando / reintentar; progreso en la barra de tareas; diálogo de error si falla.
- Bridge: `getUpdate`, `onUpdate` (evento `updateChanged` del main, validado con el schema en el preload), `installUpdate` y `cancelUpdate`. Panel: [UpdateNotice.tsx](../apps/web/src/desktop/UpdateNotice.tsx) al pie del menú (rojo, con "Novedades" → página del release), solo con bridge.
- [release.yml](../.github/workflows/release.yml): sube setup, portable, `.blockmap` y checksums; chequea que `latest.yml` sea de la versión del tag y lo sube **al final**.
- Probado: tests (controlador, tray, aviso del panel), `yarn dist:desktop:windows` + `smoke:desktop`, y la app empaquetada corriendo: chequea GitHub y, sin releases publicados ("No published versions on GitHub"), sigue sin diálogo.
- **Falta (lo hace el usuario)**: publicar `v0.1.0-beta.1`, instalarla, publicar `v0.1.0-beta.2` y comprobar el diálogo al iniciar; "Ahora no" y volver a abrir (tiene que preguntar otra vez); el aviso en el tray y en el panel; cancelar la descarga; y aceptar (instala, reabre en la versión nueva, con los datos intactos). Mientras `beta.2` no tenga su `latest.yml` (el job sigue corriendo), no se ofrece.

### E8. Firma y mejoras opcionales

- **Firma de código** (opcional y con costo): un certificado Authenticode confiable en Windows identifica al editor; SmartScreen puede seguir advirtiendo hasta que el editor/archivo acumulen reputación. En macOS, Apple Developer ID y notarización eliminan el paso habitual de "Abrir igualmente"; la disponibilidad de esos builds se aborda después de Windows y Linux.
- La firma no es requisito técnico para el actualizador de Windows, pero sí mejora la confianza y la distribución; macOS requiere Developer ID/notarización para una experiencia distribuible. No prometer que firmar por sí solo elimine todo aviso de reputación.
- Release notes dentro de la app (el `body` del release en un modal "Novedades" después de actualizar).
- El reporte de errores y la medición de uso pasaron al [Plan H](ROADMAP-H.md) (iguales para todos los modos). El link a la home en Acerca de es G4 del [Plan G](ROADMAP-G.md).

## Riesgos

- **Nest bundleado**: los `require` opcionales y el ESM de Nest 12 dentro de un bundle CJS pueden romper en runtime aunque compile. E2 lo verifica con Node plano antes de sumar Electron.
- **Node de Electron**: si es menor que el que usa el repo, puede faltar alguna API. Se decide en E2.
- **`better-sqlite3` para Electron**: hay que recompilar para su ABI y sacarlo del asar; un error acá solo se ve en el ejecutable empaquetado. E5 se prueba instalado, no solo en dev.
- **Login de Twitch dentro de la ventana**: si Twitch empezara a bloquear navegadores embebidos, el plan B es abrir el login en el navegador del sistema y pasar la sesión a la ventana con un código de un solo uso.
- **Refresh tokens de un solo uso** (app Public): un script de CLI corriendo contra la misma base mientras la app está abierta puede quemar un refresh token. En el ejecutable no hay CLI; para dev, documentarlo.
- **macOS sin notarizar**: además del paso de Gatekeeper, la firma ad-hoc cambia en cada versión, así que el Llavero puede volver a pedir permiso para leer la clave después de actualizar. Molesto, no rompe nada; se va con la notarización (E8).
- **Linux**: `safeStorage` sin keyring guarda la clave casi en claro (aviso), y el tray depende del escritorio. El `.deb` y el AppImage se prueban en Ubuntu; otras distros, a pedido.
- **Build cruzado de macOS x64** en un runner Apple Silicon: `@electron/rebuild` tiene que bajar el binario x64 de `better-sqlite3`. Si falla, se usa un runner Intel para ese `.dmg`.
- **Puerto 6789 ocupado** (otra instancia de `yarn start`): diálogo claro; no se cambia de puerto porque rompería el redirect de Twitch y las URLs de OBS.
