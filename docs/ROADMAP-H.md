# Plan H: medición de uso y errores

Objetivo: saber, gratis y sin datos personales, **cuántas instalaciones y cuántos canales usan RungeBot y qué funciones usan**, y **enterarse de los errores** (server, app de escritorio, panel, overlay) con stack trace, versión y sistema, en todos los modos: escritorio, web (`yarn start`) y servidor; además, **visitas y descargas de la landing**. Con esto, cada cuenta **acepta los términos y la política de privacidad** (instalador, primer login al panel, Acerca de). Va después del Plan G: la landing aloja la política de privacidad y los términos que esto necesita.

> Lo que hace el usuario a mano (cuentas, claves, revisiones, pruebas) está en [ROADMAP-H-manual.md](ROADMAP-H-manual.md).
>
> Cada paso se hace en una conversación nueva y en la rama del plan (`feat/telemetry`). Al terminar un paso: ✅, "Cómo quedó" y actualizar el estado del [ROADMAP](ROADMAP.md).

## Herramienta

Opciones evaluadas (cuotas gratis al 10/12/2026; volver a confirmarlas en H1):

| Herramienta | Gratis | Sirve para | Contras |
|---|---|---|---|
| **PostHog Cloud** (EU) | 1M eventos/mes + 100K excepciones/mes, sin tarjeta, con límite de facturación configurable | Uso (eventos, embudos, retención), errores (`$exception` con stack). SDK JS (panel, overlay) y Node (server, main de Electron) | Sin SDK oficial de Electron (se usa el de Node en el main y el de JS en el panel); no procesa minidumps de crashes nativos |
| Sentry (Developer) | 5K errores/mes, 1 usuario | Errores muy completos; SDK oficial de Electron con minidumps de crashes nativos | 5K se acaban rápido con muchas instalaciones; no es analítica de uso (habría que sumar otra herramienta) |
| Aptabase | 20K eventos/mes | Analítica de escritorio sin datos personales, SDK de Electron | No mide errores; cuota chica; sin métricas por instalación |
| **Cloudflare Web Analytics** | Gratis, sin tope de visitas | Solo la landing: visitas, páginas, referentes, país, navegador y sistema, Web Vitals. Sin cookies ni datos personales (sin banner). Funciona en GitHub Pages con un script, sin mover el DNS | Sin eventos propios (no cuenta clics); retención de meses; muestrea con mucho tráfico; los bloqueadores lo frenan |
| **GitHub Releases** | Gratis | `download_count` exacto por archivo del release (instalador, portable, cada sistema) | Solo descargas, sin origen ni fecha (se compara contra una foto anterior) |

**Decisión**:
- **App (escritorio, web y servidor): PostHog** para errores, arranque, heartbeat diario y uso del panel. Región UE y límites de facturación en cero para no pagar nunca.
- **Landing: Cloudflare Web Analytics** para las visitas, más los **contadores de descarga de GitHub Releases** para las descargas por sistema. Así no se mide nada en la página, la landing sigue sin cookies y la política de privacidad queda más simple.
- Si hiciera falta ver crashes nativos de Electron (el proceso entero se muere sin pasar por JS), se suma **Sentry** solo para eso en un paso opcional (H6).

## Decisiones

| Tema | Decisión | Motivo |
|---|---|---|
| Una base de código | Un **port `Telemetry`** en `libs/core` (`track(event, props)`, `captureError(error, context)`), sin I/O. El adapter de PostHog vive en `apps/server` (Node) y en el panel/overlay (JS). Sin telemetría configurada, un adapter que no hace nada. El main de Electron usa el mismo cliente Node para sus propios eventos. | Regla 4 del ROADMAP: nada de `if (electron)` en el core; los tests no mandan nada. |
| Config | Variable de deploy `TELEMETRY` (`on`/`off`, **`on` por defecto en todos los modos**) y la clave pública del proyecto (`TELEMETRY_KEY`, se inyecta en el build como `PUBLIC_CLIENT_ID`; las claves de proyecto de PostHog son de solo escritura y pueden ser públicas). Sin `TELEMETRY_KEY` no sale nada (desarrollo y tests). | Más datos de todos los modos (decidido 11/12/2026); el que deploya un server lo apaga con una variable. |
| Consentimiento | **Opt-out** en escritorio y web (decidido 11/12/2026): la pantalla de aceptación (ver la fila siguiente) avisa "RungeBot manda estadísticas anónimas de uso y errores; podés apagarlo en Settings". **Hasta que alguna cuenta acepta, la instalación no manda nada.** Dos switches: el de la **instalación** (escritorio: Settings vía bridge; web y servidor: `TELEMETRY`) y el **de cada cuenta** en los settings del panel ("compartir estadísticas anónimas de mi canal": apaga el heartbeat de ese canal y los eventos del panel de esa cuenta). | Sin datos personales ni IP guardada, opt-out con aviso es lo habitual; opt-in mediría a una minoría y con sesgo. En un server con varios streamers, cada uno decide por su canal. |
| Términos y privacidad | **Una sola fuente**: los textos de la landing (`privacy` y `terms` en `apps/landing/src/i18n/en.ts`/`es.ts`), con una versión (la fecha de la última modificación). De ahí salen: (1) la **página de licencia del instalador NSIS** (`nsis.license`, archivo generado en el build, con check vía `MUI_LICENSEPAGE_CHECKBOX` en `installer.nsh` y links a `rungebot.app/privacy` y `/terms`); (2) la **pantalla de aceptación del panel**, que es la que cuenta: aparece **al primer login de cada cuenta, en escritorio y en web**, con términos, privacidad (links a la landing), check de aceptación y el aviso de estadísticas con su switch; guarda en la base la versión aceptada por usuario y vuelve a aparecer si cambia; (3) **links permanentes** en Acerca de del panel (`aboutInfo.ts`) y en el menú Ayuda de la app. Nunca se bajan de la landing al instalar. | El instalador funciona sin internet y muestra el texto publicado para esa versión. El portable no tiene instalador, las actualizaciones instalan sin pantallas y en la web no hay instalador: por eso la aceptación va en el panel, por cuenta (también lo necesita un server con muchos streamers, Plan F). Los links dejan los textos siempre a mano, como pide la UE para la política de privacidad. |
| Claves y configuración segura | (1) En la app y en el repo solo va la **clave de proyecto** de PostHog (`phc_...`): solo escribe eventos, no lee nada; si alguien la saca del ejecutable, lo peor es que mande eventos falsos, y sin tarjeta cargada no cuesta plata. La **clave personal** (`phx_...`, lee y administra) vive solo como secret de GitHub Actions, para subir source maps en `release.yml`; nunca en la app, el repo ni el log. (2) La telemetría **no lee** tokens, `ENCRYPTION_KEY` ni variables; todo error pasa por el redactor antes de salir (un token puede venir dentro de un mensaje o stack). (3) posthog-js en el panel con **todo lo automático apagado**: sin autocapture, sin session replay, sin heatmaps, sin `$current_url` ni `$pathname` completos (la URL del overlay lleva el token), `persistence: 'memory'` (sin cookies ni localStorage); solo eventos manuales con propiedades elegidas. Lo mismo apagado también en el proyecto de PostHog. | El panel muestra variables, URLs y el token del overlay: la captura automática o la grabación de sesión los mandaría. |
| Qué **no** se manda nunca | Nombres o IDs de Twitch, mensajes del chat, textos de comandos, variables, tokens, URLs de endpoints o del overlay, rutas con el usuario del sistema, IP (PostHog: "discard IP" en el proyecto). Los errores pasan por el mismo redactor que los logs (`TWITCH_*`, tokens, API keys) más uno de rutas de archivo. | Privacidad, y el bot maneja tokens. |
| Identidad | Dos IDs aleatorios, sin relación con Twitch: el **de instalación** (UUID en la base o en `userData`) y el **de canal** (UUID por usuario de la base, en una columna nueva; nunca derivado del Twitch ID). Todo evento de canal lleva además **`platform`** (hoy siempre `twitch`): si un usuario suma otra plataforma, el mismo ID de canal con otra `platform` muestra que es el mismo streamer en dos plataformas. Eventos anónimos de PostHog (sin perfiles de persona), con el ID de canal como propiedad. Sin Twitch ID ni login (decidido 11/12/2026); si algún día hace falta para soporte, iría aparte y con opt-in. | Contar instalaciones y canales activos, uso por canal y retención sin saber quién es nadie. Indexar por el ID de la base y no por el de la plataforma (regla 5 del ROADMAP) deja lugar a otras plataformas. |
| Volumen | Nada por mensaje de chat: los contadores (comandos ejecutados, eventos, alertas de overlay) se **agregan por canal** y se mandan en un heartbeat diario. Errores deduplicados por huella (el mismo error, una vez por hora por instalación). Las páginas vistas y acciones del panel van una por una (el panel se usa poco comparado con el chat). | Mantenerse holgado dentro del free tier con muchas instalaciones. |

## Eventos (primera versión)

Todos llevan el ID de instalación, el modo, la versión y, si son de un canal, el ID de canal y `platform`.

- `app_started`: modo (`desktop`, `web`, `server`), versión, sistema y arquitectura, distribución (setup, portable), cantidad de canales.
- `heartbeat` diario de la instalación: canales listos, pausados (manual o por inactividad), IA configurada (sí/no).
- `channel_heartbeat` diario por canal: comandos/eventos/timers/listas configurados (cantidades), elementos y triggers de overlay, bot propio o compartido, y contadores del día (comandos ejecutados, eventos de Twitch, alertas de overlay mostradas, si estuvo en vivo).
- Uso del panel (escritorio y web): páginas vistas (sin IDs en la ruta), idioma del panel y acciones clave (crear/editar/borrar comando, evento, timer, lista, elemento y trigger de overlay; subir archivo; importar; exportar; pausar/reanudar el bot; cambiar settings).
- Aceptación: términos aceptados (versión), switch de estadísticas apagado (se manda una sola vez, antes de apagar).
- Escritorio: actualización ofrecida / aceptada / pospuesta / fallida, iniciar con el sistema, backup manual.
- Errores: excepciones no capturadas del server, del main, del panel (error boundary) y del overlay, canal que no arrancó (`channel-failed`), login vencido (`login-expired`, sin la cuenta), fallos de migración.

## Pasos

### H1. Base: port, config, IDs, privacidad y términos ✅

- Crear el proyecto en PostHog (UE), descartar IPs, límites de facturación en cero. Confirmar cuotas.
- Port `Telemetry` en el core, adapter no-op, `TELEMETRY` / `TELEMETRY_KEY` en `appConfig.ts`, redactor de errores.
- Migración: ID de canal aleatorio por usuario, versión de términos aceptada y switch de estadísticas por usuario; ID de instalación.
- Política de privacidad de la landing (G1) actualizada con lo que se mide (PostHog en la app, Cloudflare en la landing), los IDs aleatorios y cómo apagarlo; términos con su versión; sección en el README.
- Script de build que genera el archivo de licencia del instalador desde los textos de la landing; página de licencia con check en el instalador NSIS.
- Links a privacidad y términos en Acerca de del panel y en el menú Ayuda de la app.
- **Hecho cuando**: tests del redactor, de la migración y de que sin config o sin aceptación no sale nada; test de que el archivo de licencia sale de los textos de la landing; la web y el escritorio se comportan igual que antes con `TELEMETRY=off`; el instalador muestra los términos y no deja seguir sin el check.

**Cómo quedó** (11/12/2026; falta que el usuario pruebe el instalador y apruebe los textos legales)

- PostHog: cuenta en la región UE, proyecto `395076`, clave de proyecto `phc_pMUr3p3t6DopHebUgsuJ8tC66UFKd7qg4Vewq9aMBkYQ` (pública, solo escribe). Todavía no está en ningún `.env` ni en el build: entra en H2.
- Core: port `Telemetry` y `noopTelemetry` en [domain/telemetry.ts](../libs/core/src/domain/telemetry.ts) (props planas: string, number, boolean); `redactTelemetryText`/`redactError` en [telemetryRedaction.ts](../libs/core/src/utils/telemetryRedaction.ts). El redactor tapa credenciales (`Bearer`, `oauth:`, pares `*_TOKEN`/`secret`/`api_key`/`TWITCH_*`), formas de clave (`phx_`, `sk-`, valores `v1:` cifrados), URLs (localhost, la API de Twitch, GitHub y rungebot.app conservan la ruta sin query, porque los stacks del panel la necesitan; cualquier otro host se tapa entero), las rutas `/overlay|events|overlay-assets/<id>`, el usuario del sistema en las rutas, mails, `#canal`, `@mención`, tokens largos y valores conocidos (los logins que le pase el server). No toca códigos de error (`ENOENT`, `SQLITE_BUSY`). Corta mensajes a 1000 caracteres y stacks a 8000.
- Config: `TELEMETRY` (`on`/`off`, `on` por defecto), `TELEMETRY_KEY` y `TELEMETRY_HOST` (por defecto `https://eu.i.posthog.com`) en `config.telemetry`; los tests los dejan vacíos, así un `.env` de desarrollo nunca manda nada.
- Migración `019_telemetry`: `user.telemetry_id` (UUID único y obligatorio con triggers, como `public_id`), `user.terms_accepted_version` (NULL hasta aceptar), `user.share_stats` (1 por defecto) y la tabla `installation` (una sola fila, `id = 1`, con su UUID). Ensayada sobre una copia de `database.db`: integridad y FKs bien. A esa base le faltaban los triggers `user_public_id_required_*` de la 009 (de antes de esta rama): la migración `020_user_public_id_triggers` los crea si faltan (y da un UUID a quien no tenga `public_id`). `database.db` quedó en la 020 el 11/12/2026, con esquema igual al de una base nueva (backup previo: `backup/database-20261211-134336-pre-migration.db`).
- `TelemetryRepository` (`getInstallationId`, `hasAcceptedTerms`) en `repos.telemetry`. [createServerTelemetry](../apps/server/src/services/telemetry.ts): sin el switch y la key devuelve uno inactivo que nunca crea el adapter; con ellos, `refreshConsent()` crea el adapter cuando alguna cuenta aceptó y deja de mandar si ya no queda ninguna. Nunca tira error. Todavía no está conectado al arranque: H2 lo conecta con el adapter de PostHog.
- Versión legal: `LEGAL_VERSION = '2026-12-11'` en [aboutInfo.ts](../apps/web/src/about/aboutInfo.ts). La leen el panel, la landing y el script del instalador; el server no la necesita, porque en H4 el panel compara la versión aceptada que le devuelve la API.
- Textos (en/es): privacidad con PostHog UE, qué se manda, lo que nunca se manda, cómo apagarlo y Cloudflare en la landing; términos con la aceptación por cuenta y una sección de estadísticas; el punto "Todo queda en tu compu" de la home aclara lo de las estadísticas. El README tiene la sección "Telemetry", las variables y el diagrama ER.
- Instalador: [scripts/installer-license.mjs](../scripts/installer-license.mjs) compila `en.ts`/`es.ts` con esbuild y arma `apps/desktop/build/license.txt` (UTF-8 con BOM, CRLF; términos y privacidad en inglés y en español, con los links). Falla si el "Last updated" de una página no coincide con `LEGAL_VERSION`. Lo escribe `bundle-desktop.mjs`; `nsis.license` lo usa e [installer.nsh](../apps/desktop/installer.nsh) define `MUI_LICENSEPAGE_CHECKBOX` (texto en ASCII). `yarn dist:desktop:setup` lo arma sin errores. El portable no tiene esta página: la aceptación que cuenta es la del panel (H4).
- Links: "Terms and privacy" en Acerca de del panel (con `/es/` si el panel está en español, `legalPageUrl`), y "Términos de uso" y "Política de privacidad" en el menú Ayuda y el tray (`legalPageUrl` en [updates.ts](../apps/desktop/src/updates.ts); un test verifica que coinciden con los del panel).

### H2. Errores del server y del escritorio ✅

- Adapter Node de PostHog en `apps/server` (errores no capturados, `ServerStartError`, migraciones, avisos `channel-failed`/`login-expired` sin identidades) y en el main de Electron (fallas de arranque, caídas del server, updates fallidos). Source maps del bundle subidos en `release.yml` para ver stacks legibles.
- **Hecho cuando**: un error forzado en dev aparece en PostHog con versión, modo y stack legible, sin datos sensibles.

**Cómo quedó** (11/12/2026; falta que el usuario revise en PostHog el error de prueba y que un release confirme la subida de source maps)

- El redactor pasó de `libs/core` a [contracts/telemetryRedaction.ts](../libs/contracts/src/telemetryRedaction.ts) (decidido 11/12/2026): el main de Electron y el panel solo importan `contracts`. Suma `redactTelemetryPath` (tapa el usuario también en rutas relativas, `../../Users/<x>`) y `redactExceptionProperties`, que redacta todo `$exception_list` (mensaje, frames, nombres de función y líneas de código) y deja `chunk_id`, `platform` y `lang`. La deduplicación (`createErrorDeduper`: tipo, mensaje y primer frame, una vez por hora, hasta 500 huellas) está en [contracts/telemetry.ts](../libs/contracts/src/telemetry.ts). El core se queda solo con el port.
- Adapter: `posthog-node` 6.9 en [posthogTelemetry.ts](../apps/server/src/services/posthogTelemetry.ts). Eventos sin perfil de persona (`distinctId` = ID de instalación, `$process_person_profile: false`), sin GeoIP, sin captura automática. El SDK resuelve los `chunk_id` con las rutas reales y después el `beforeSend` redacta: así el source map sirve aunque la ruta salga tapada. `TelemetryRepository.getAccountNames()` da los logins y usernames de las cuentas, que se tapan donde aparezcan (se releen con el consentimiento, cada hora).
- Server ([runServer.ts](../apps/server/src/runServer.ts)): crea la telemetría al abrir la base, lee el consentimiento después de migrar y lo vuelve a leer cada hora. Propiedades fijas: `version`, `mode` (`desktop` con `DISTRIBUTION=desktop`, si no `server`: hoy no se distingue `yarn start` de un deploy), `server_mode`, `os`, `os_version`, `arch`, `node`. Manda: excepciones no capturadas y rechazos sin manejar ([crashReporting.ts](../apps/server/src/services/crashReporting.ts), solo con telemetría configurada: loguea, manda, espera hasta 2 s y sale con 1, como Node), un arranque fallido con la base ya abierta (la causa y el `reason`, antes de cerrar la base), `channel_failed` (el error de fondo, sin el canal) y el evento `login_expired` (sin la cuenta). `stop()` vacía la cola. Con la key y `TELEMETRY` prendida, el log de arranque dice si manda y cómo apagarlo. Nest la recibe como `TELEMETRY`.
- Escritorio: la key entra al bundle como `__TELEMETRY_KEY__` (`TELEMETRY_KEY` del entorno o del `.env`, igual que `PUBLIC_CLIENT_ID`) y pasa al server con `TELEMETRY=on`. El `ready` del server suma `telemetry: { installationId, active }`. [desktopTelemetry.ts](../apps/desktop/src/desktopTelemetry.ts) lo guarda en `userData/telemetry.json` y manda solo con `active`, también en los arranques siguientes antes de que el server esté listo. Manda: no pudo arrancar, el server no arrancó (`reason`), el server se cayó (`exit_code`), fallas de updates (el paso) y excepciones no capturadas del main (`uncaughtExceptionMonitor`: Electron sigue mostrando su diálogo). Propiedades: `version`, `mode: desktop`, `process: main`, `distribution` (`setup`, `portable`, `development`), sistema y versión de Electron. Antes de salir o de instalar un update vacía la cola.
- Source maps: [scripts/sourcemaps.mjs](../scripts/sourcemaps.mjs) con la CLI `hog@1.2.1` de PostHog. `inject` (sin credenciales) agrega el chunk ID a `server.js` y `main.js` y a sus maps; lo corre `dist-desktop.mjs` con `INJECT_SOURCEMAPS=1`. `upload` los sube como release `rungebot` + la versión. En `release.yml`: `TELEMETRY_KEY` desde la variable del repo, inject en el build y un paso de subida con `HOG_PERSONAL_API_KEY` = secret `POSTHOG_PERSONAL_API_KEY`, `HOG_PROJECT_ID` = `POSTHOG_PROJECT_ID` y `HOG_HOST=https://eu.posthog.com`; si falla, no frena los paquetes (`continue-on-error`). Los stacks de `yarn start` salen del `tsc` y se leen sin maps.
- Prueba real (11/12/2026): un error forzado desde el código compilado, con el ID de instalación `dev-test-h2` y `source: h2_test` (más un evento `h2_test_event`), se mandó a PostHog sin errores. Llevaba un login, un `Bearer` y el home del usuario en el mensaje, que tienen que llegar tapados.
- Tests: redacción de rutas y de `$exception_list`, deduper, adapter con el SDK real y un fetch falso (sin perfil, sin GeoIP, todo redactado, una vez por hora), handler de crash, `runServer` con telemetría (manda con aceptación, nada sin ella, arranque fallido antes de cerrar la base, flush al parar, quita el handler), `ready` con el estado, `serverEnv` y el cliente del escritorio (espera al server, recuerda el estado, sin key no escribe ni manda).

### H3. Uso: arranque y heartbeats

- `app_started`, `heartbeat` de la instalación y `channel_heartbeat` por canal, con contadores agregados (en memoria y, para no perderlos al cerrar, en la base), respetando el switch de cada cuenta.
- **Hecho cuando**: tests de los contadores y del switch por cuenta; un dashboard en PostHog con instalaciones y canales activos por versión, modo y plataforma.

### H4. Panel, overlay y aceptación

- Pantalla de aceptación al primer login de cada cuenta (escritorio y web): términos y privacidad, check, aviso de estadísticas; vuelve a aparecer con términos nuevos. Switch por cuenta en los settings del panel; switch de la instalación en Settings de la app (vía bridge).
- posthog-js en el panel (escritorio y web): páginas sin IDs, acciones clave, error boundary; errores del overlay. Respetando los dos switches.
- **Hecho cuando**: tests web de la pantalla (aparece la primera vez y con términos nuevos, no después de aceptar), de los switches, de que en el navegador sin telemetría no se carga el SDK y de la configuración de posthog-js (autocapture, session replay y heatmaps apagados, persistencia en memoria, sin URLs completas).

### H5. Landing

- Cloudflare Web Analytics (script sin cookies) en la landing: visitas, páginas, idioma, país, sistema.
- Descargas por sistema desde los `download_count` de los assets de GitHub Releases (un script o comando documentado que los lista por versión y archivo).
- **Hecho cuando**: las visitas se ven en Cloudflare y las descargas por archivo salen del script; la política de privacidad menciona Cloudflare.

### H6. Crashes nativos (opcional)

- Si PostHog no alcanza para ver cierres del proceso de Electron, Sentry (free) solo con el `crashReporter` / minidumps del escritorio.

## Riesgos

- **Cuotas que cambian**: los límites de facturación en cero evitan cargos; si se llega al tope, se dejan de recibir datos hasta el mes siguiente, la app sigue igual.
- **Un dato sensible que se escapa en un stack o mensaje de error**: el redactor tiene tests con tokens, logins y rutas reales; revisar los primeros eventos a mano.
- **Firewall o bloqueadores**: los envíos fallan en silencio, nunca bloquean ni ensucian el log de más. En la web, los bloqueadores frenan posthog-js en el panel: los heartbeats del server no dependen de eso.
- **Percepción del usuario**: un ejecutable sin firma que "manda datos" puede espantar; el aviso, la política y el switch tienen que ser claros desde el primer login. Quien deploya un server con la telemetría prendida por defecto tiene que enterarse: el README y el log de arranque lo dicen.
- **Check del instalador**: `MUI_LICENSEPAGE_CHECKBOX` con el instalador de electron-builder hay que probarlo; si no anda, queda el botón "I Agree" (la aceptación que cuenta es la del panel).
