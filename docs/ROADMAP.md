# Roadmap

Objetivo: un bot **multicanal** cuyo mismo código corra como **app de escritorio** (un streamer la instala y la usa sin tocar un `.env`) y en un **servidor** (AWS), con el panel y el overlay servidos por el mismo server.

> Para retomar en un chat nuevo: leer este archivo, el roadmap del plan en curso y [CLAUDE.md](../CLAUDE.md) (que describe la arquitectura actual). Cada paso se hace en una conversación nueva y, al terminarlo, se actualiza el roadmap del plan (✅ y "Cómo quedó") y la línea de estado. Cuando un plan termina, su roadmap se borra y acá queda una línea.
>
> **Estado (10/12/2026)**: hechos los Planes A (bot base), B (backend listo para empaquetar: monorepo, Kysely, migraciones, Nest en un puerto, login web, API), C (panel), D (overlay) y E (app de escritorio para Windows: server embebido en Electron, tray, instalador NSIS y portable, release en GitHub Actions y actualización al iniciar; entró a `main` con el PR #11). `database.db` está en la migración `020_user_public_id_triggers` (rama `feat/telemetry`, aplicada el 11/12/2026); una rama sin las migraciones 019 y 020 no arranca con esa base (volver al backup `backup/database-20261211-134336-pre-migration.db`). Entorno: Node 26 LTS para desarrollo (`.nvmrc`), `engines` `>=24.12` porque el server de escritorio corre en el Node de Electron 45 (24.23); Node 25+ no trae Corepack (`npm install -g corepack` + `corepack enable`). **Plan G** (terminado; el detalle por paso quedó en el historial de git, `docs/ROADMAP-G.md`), la landing, publicada en `rungebot.app` desde el merge del PR #11 (10/12/2026): G1 hecho; G2 hecho (contenido del mockup, privacidad y términos completos, SEO; falta la revisión del usuario); G3 hecho (el botón descarga el instalador del sistema del visitante desde el último release, con versión, fecha y ayuda de SmartScreen; falta probarlo en un celular con la página publicada); G4 hecho (Acerca de, el menú Ayuda de la app, el README y cada release llevan a la home; falta un release con esa versión); G6 hecho (la guía del panel, prerenderizada con sus propios componentes en `/docs/` y `/es/docs/` de la landing). G5 hecho (`rungebot.app`, con `rungebot.com` redirigiendo, HTTPS forzado). Después, la landing pasa a español si el navegador lo prefiere (rama `feat/landing-language`). Ciclo de vida de los canales (rama `feat/channel-lifecycle`, 10/12/2026): pausa manual del bot desde el panel, pausa sola tras `CHANNEL_INACTIVITY_DAYS` (30) sin stream ni uso del panel y vuelta sola al salir en vivo, tokens rechazados que se borran y frenan sus canales, y "Desconectar mi cuenta" (revoca en Twitch). Después H (medición y aceptación de términos, terminado; el detalle por paso y el manual quedaron en el historial de git, `docs/ROADMAP-H.md` y `docs/ROADMAP-H-manual.md`; rama `feat/telemetry`: plan revisado el 11/12/2026; H1 hecho el 11/12/2026 (port, redactor, config, migración `019_telemetry`, textos legales con `LEGAL_VERSION`, licencia con check en el instalador, links); falta que el usuario pruebe el instalador y apruebe los textos; H2 hecho el 11/12/2026 (errores del server y del main de Electron a PostHog, redactados y deduplicados; el redactor pasó a `libs/contracts`; source maps inyectados y subidos en `release.yml`); falta que el usuario revise el error de prueba en PostHog y que un release suba los maps; H3 hecho el 11/12/2026 (`app_started`, contadores por canal en `telemetry_counter`, migración `021_usage_counters`, `heartbeat` y `channel_heartbeat` diarios; `database.db` recibe la 021 en el próximo arranque; dashboard "RungeBot uso" creado en PostHog el 11/12/2026); H4 hecho el 11/12/2026 (pantalla de términos por cuenta, switches de cuenta y de instalación, posthog-js en el panel solo con permiso, errores del overlay por el server); falta probarlo en la app; H5 hecho el 11/12/2026 (Cloudflare Web Analytics en la landing y su guía con `CLOUDFLARE_ANALYTICS_TOKEN`, `yarn downloads` con las descargas por archivo de cada release); falta ver las visitas en Cloudflare después del próximo deploy; H6 descartado; el Plan H queda completo salvo esas verificaciones manuales) y F (servidor). **Plan I** (12/12/2026, en curso): Windows sin SmartScreen con la Microsoft Store y winget; Linux, macOS y la firma quedan en "Escritorio: lo que sigue".

## Pendientes de prueba manual (de C, D, E, G y H)

- Con Twitch de verdad: login del panel, alta de canal y bot, edición de contenido, settings y export/import desde el panel.
- Overlay en OBS con eventos reales. Confirmar que los overlays viejos (`!tts`, `!eventtts`, `!clip`, `!topclip`, `!agenterandom`) están recreados como elementos y que `backup/<broadcaster>.zip` está al día (`yarn export`).
- Escritorio en dev o empaquetado: tray (cada ítem), esconder y reabrir la ventana, primera notificación, reiniciar bot, copiar URL del overlay, backup ahora, guardar e importar la clave de recuperación, iniciar con el sistema, Acerca de desde el menú, y las notificaciones de avisos (por ejemplo, revocar la app de un bot en Twitch).
- Instalador en una máquina o VM Windows sin Node ni el repo: instalar, login, alta, overlay en OBS, instalar una versión mayor encima con los datos intactos, y desinstalar conservando y borrando datos.
- Ciclo de vida de los canales con Twitch de verdad: pausar y reanudar desde Bot (el bot sale y vuelve al chat), pausa por inactividad (bajar `last_active_at` en una copia con `DATA_DIR`) y vuelta al salir en vivo, "Desconectar mi cuenta" (la app desaparece de las conexiones de Twitch) y quitar la app desde Twitch con el bot corriendo (al próximo refresh se frena el canal).
- Landing (Plan G): revisar los textos de la home, privacidad y términos; probar el botón de descarga en un celular con la página publicada; publicar un release con los links a la home (Acerca de, menú Ayuda) y confirmar que el job `notes` de `release.yml` suma el link a las notas.
- Telemetría (Plan H, PostHog proyecto `395076`, región UE; nunca cargar tarjeta en PostHog ni en Cloudflare): en el proyecto, confirmar "Discard client IP data" activado, autocapture, session replay y heatmaps apagados y error tracking prendido; anotar las cuotas gratis vigentes. Revisar los textos legales (privacidad y términos) y el mail de contacto. Probar el instalador NSIS (muestra los términos y no deja seguir sin el check). En Error tracking, el error de prueba (`source = h2_test`, instalación `dev-test-h2`) con `version`, `mode` y stack, y el login, el `Bearer` y el usuario de Windows tapados. En un release, que pase el paso "Upload the source maps to PostHog" y aparezcan los Symbol sets. En la app: la pantalla de términos aparece con una cuenta nueva y no vuelve, y los switches "Compartir estadísticas anónimas de mi canal" y "Estadísticas anónimas de esta app" funcionan. Revisar a mano los primeros eventos (`page_viewed`, `panel_action`, errores): sin tokens, logins, rutas con el usuario ni URLs del overlay. Ver las visitas en Cloudflare Web Analytics después del próximo deploy de la landing, y anotar la foto inicial de `yarn downloads` después del primer release. Borrar la clave personal de PostHog que se usó para crear el dashboard.
- Releases: publicar el pre-release `v0.1.0-beta.1` (setup, portable y `latest.yml`), instalarlo, publicar `v0.1.0-beta.2` y probar el diálogo de actualización: "Ahora no" y volver a abrir, el aviso en el tray y el panel, cancelar la descarga y aceptar (reinicia en la versión nueva con los datos intactos).

## Reglas para cada paso

1. **El bot sigue andando en local al terminar cada paso**: `yarn start` levanta todos los canales listos y los scripts siguen funcionando. No hay pasos "a medio camino".
2. Cada paso es un PR chico, con `yarn verify` en verde, y el README y CLAUDE.md actualizados. Antes de cada paso que toque la base: `yarn backup`.
3. **Pensado para empaquetar**: nada depende del `cwd` ni de que exista el repo, nada corre con `ts-node` en producción, no se suman dependencias nativas sin confirmar que se pueden recompilar para Electron, y todo lo que arranca algo tiene su `stop()`.
4. **Una sola base de código, varias formas de correr**. Nada de `if (electron)` en el core: las diferencias viven en la app que arma todo.
5. Lo que es por canal se indexa por `channel.id` (el `user.id` de la base), no por el Twitch ID. No hay estado de módulo por canal.
6. Sin SQL propio de SQLite en código nuevo (para que F2 pueda sumar Postgres).

## Modos de ejecución

| Modo | Procesos | Base | Bus | Front y overlay |
|---|---|---|---|---|
| **Dev local** (`yarn start`) | uno, modo `all` | SQLite (`DATA_DIR`) | en memoria | el server, un solo puerto |
| **App de escritorio** (Electron, Plan E) | uno, modo `all` en un `utilityProcess` | SQLite en `userData` | en memoria | el server; la ventana abre el panel |
| **Servidor simple** (F1) | uno, modo `all` en Docker | SQLite + Litestream a S3 | en memoria | S3 + CloudFront, o el server |
| **Servidor separado** (F3) | `api` (N réplicas) + `bot` (1) | Postgres | Postgres `LISTEN/NOTIFY` o Redis | S3 + CloudFront |

## Decisiones vigentes

| Tema | Decisión | Motivo |
|---|---|---|
| Orden | **Local primero**: escritorio (E), después la landing (G) y la medición de uso y errores (H), y por último el servidor (F). Las letras no siguen el orden: F ya estaba planeado. | El caso principal es el streamer que instala la app; la landing es donde la descarga, la medición necesita la política de privacidad de la landing, y el servidor reusa todo lo anterior. |
| Arquitectura | Core en TypeScript puro + adapters (Twitch, DB, HTTP, IA) mediante ports. El chat, la CLI y la API llaman a los mismos servicios. | El core se testea sin I/O y no se duplican validaciones. |
| Framework | Nest 12 solo en `apps/server`, con `@Inject(token)` explícito y sin `emitDecoratorMetadata`. | Vitest compila los decorators sin SWC nativo. Nest 12 es ESM y el server CommonJS: lo carga `require(esm)` (Node ≥ 22.12, también en Electron). |
| Procesos | Modos `all`, `api` y `bot` del mismo server. `EventBus` / `BotControl` en memoria en `all`; Postgres o Redis en modo separado. | Deployar la API sin cortar el chat; el bot no se replica. |
| Un puerto | API, WS, overlay, callback de OAuth y panel por un solo puerto HTTP. | Un ejecutable no puede pedir que se abran varios puertos. |
| Base de datos | SQLite en local, escritorio y servidor simple; Postgres en servidor separado. Kysely, schema portable, migraciones versionadas con backup previo. | Electron necesita SQLite; procesos separados no comparten un archivo. |
| Config | La del deploy (env validada con Zod; en Electron la arma la app) separada de la del canal (en la base, editable desde el panel y la CLI). | Un streamer no edita un `.env`. |
| Ejecutable | **Solo Electron**, con un instalador por sistema (Windows hoy; macOS y Linux después), releases en GitHub (`release.yml`, al publicar un release) y actualización al iniciar con electron-updater (solo el setup NSIS instala; el portable y los demás abren la página de descarga). | El server ya es Node + Nest + `better-sqlite3`, que Electron corre tal cual, y trae ventana, tray e instalador. |
| App de Twitch | `DISTRIBUTION=desktop` usa la app **Public** (`PUBLIC_CLIENT_ID`, sin secret); `server` la **Confidential**. Authorization Code + PKCE en las dos. | Un ejecutable no puede guardar un secret. Los refresh tokens de la Public son de un solo uso: un solo refresher por proceso. |
| Auth del panel | Login con Twitch; sesión en cookie `HttpOnly` + `SameSite=Strict`, sin CORS. Entran el broadcaster y, con `allowModPanel`, sus mods. | Un solo mecanismo para el ejecutable y el servidor. |
| Driver de SQLite | `better-sqlite3` (binarios precompilados N-API); Electron carga el mismo prebuild, sin recompilar (va en `app.asar.unpacked`). | Kysely no trae dialecto para `sqlite3`. |

Decisión abierta: **cuándo sumar Postgres a CI** (F2); se adelanta si aparece SQL no portable.

## Plan E: app de escritorio (hecho para Windows)

Server embebible y bundleado con esbuild, `apps/desktop` (Electron 45: `utilityProcess`, tray, menús, notificaciones, iniciar con el sistema, backup diario, clave en `safeStorage`), Acerca de en el panel, instalador NSIS y portable con electron-builder, `release.yml` y actualización al iniciar. La arquitectura está en [CLAUDE.md](../CLAUDE.md); el detalle de cada paso, en el historial de git (`docs/ROADMAP-E.md`).

### Escritorio: lo que sigue

- **Linux x64**: AppImage y `.deb` (ya configurados en electron-builder), job en `release.yml`, validación en Ubuntu (instalar, usar, actualizar; el AppImage se actualiza con electron-updater, el `.deb` abre la página del release). `safeStorage` sin keyring guarda la clave casi en claro (avisar) y el tray depende del escritorio (GNOME necesita AppIndicator).
- **macOS**: DMG arm64 y x64 (firma ad-hoc), empezando por Apple Silicon; si el build x64 falla en un runner ARM, runner Intel. Sin notarizar, Gatekeeper pide "Abrir igualmente" y el Llavero puede volver a pedir permiso después de cada actualización.
- **Firma y extras (ex E8, opcional)**: lo gratis (Store, winget) va en el Plan I; acá queda lo pago: certificado Authenticode en Windows y Developer ID + notarización en macOS (con costo; SmartScreen puede seguir avisando hasta ganar reputación), y release notes dentro de la app después de actualizar.

## Plan G: landing page

Terminado (el detalle por paso quedó en el historial de git, `docs/ROADMAP-G.md`): `apps/landing` con Astro + Tailwind en GitHub Pages con el dominio `rungebot.app`. G1 esqueleto, deploy y política de privacidad (✅), G2 contenido (funciones, cómo empezar, FAQ, donaciones con Mercado Pago solo para Argentina) (✅), G3 botón de descarga según el sistema desde el último release (✅), G4 link a la home desde Acerca de, el menú Ayuda, el README y los releases (✅), G5 dominio `rungebot.app` (✅), G6 guía del panel publicada en la landing (✅).

## Plan H: medición de uso y errores

Terminado (el detalle por paso quedó en el historial de git, `docs/ROADMAP-H.md`): PostHog Cloud UE (free tier, límites de facturación en cero) detrás de un port `Telemetry` del core, igual en escritorio, web, servidor y landing; anónimo (IDs aleatorios de instalación y de canal, sin datos de Twitch ni IP), contadores agregados en un heartbeat diario; opt-out en todos los modos (`TELEMETRY`, prendido por defecto), sin mandar nada hasta que alguna cuenta acepta los términos en el panel, con switch por cuenta y de la instalación. La landing mide con Cloudflare Web Analytics y los contadores de descarga de GitHub. H1 base y privacidad, H2 errores de server y escritorio, H3 uso, H4 panel y overlay, H5 landing (H6, crashes nativos con Sentry, descartado).

## Plan I: Windows sin SmartScreen (lo gratis)

Objetivo: que quien instala en Windows no vea el aviso de SmartScreen (o lo vea lo menos posible y sepa qué hacer), sin pagar un certificado. Canales: **Microsoft Store** (MSIX que firma Microsoft), **winget** (el NSIS de GitHub) y la landing que los recomienda. La firma paga (Authenticode) sigue en "Escritorio: lo que sigue".

> Para retomar: rama `feat/microsoft-store` (salida de `main` el 12/12/2026; el Plan I no se trabaja en `main`). I1 hecho salvo la identidad de Partner Center y la prueba manual; sigue **I3** (winget) mientras el usuario hace I0 e I2.

Decisiones (12/12/2026):
- Paquete AppX/MSIX con electron-builder (target `appx`), sin firmar: lo firma la Store. Se detecta con `process.windowsStore`; ese build no crea el `UpdateController` (actualiza la Store, y la certificación rechaza apps que se actualizan solas), no llama a `setAppUserModelId` y reporta `distribution = 'store'`.
- Iniciar con Windows en la Store: `StartupTask` del manifiesto (`addAutoLaunchExtension`), que el usuario activa en Configuración → Aplicaciones → Inicio; el toggle del tray abre `ms-settings:startupapps`. La tarea no pasa argumentos: arranca con ventana (sin `--hidden`), aceptado por ahora.
- Datos: en un paquete AppX `%APPDATA%` está virtualizado, así que desinstalar la versión de la Store borra la base y los backups diarios, y la Store y el NSIS tienen datos separados. Se avisa en la ficha y en la FAQ (exportar antes); no se mueven los datos.
- El `.appx` no va al release de GitHub (sin firma no se instala fuera de la Store): `release.yml` lo sube como artifact del workflow y el primer envío a Partner Center es manual.
- Datos de la Store en la carpeta real del paquete (`%LOCALAPPDATA%\Packages\<familia>\LocalCache\Roaming\RungeBot`, `storePackage.ts`), no en el `%APPDATA%` virtualizado: el Explorador no ve la redirección y "Abrir carpeta de datos", los logs y los backups abrirían una carpeta vacía. Consecuencia aceptada: la app de la Store nunca lee los datos del instalador NSIS (se pasa un canal exportando e importando), y desinstalarla borra todo, backups incluidos. Documentado en el README ("Microsoft Store package") y CLAUDE.md.

Pasos:
1. **I0. Cuentas (usuario)**: cuenta individual de Partner Center (gratis), nombre "RungeBot" reservado, y de *Product identity* `Package/Identity/Name`, `Publisher` (`CN=…`) y `PublisherDisplayName` (públicos). Para winget: fork de `microsoft/winget-pkgs` y PAT clásico con `public_repo` como secret `WINGET_TOKEN`.
2. ✅ **I1. Build de la Store** (12/12/2026): bloque `appx` en `apps/desktop/package.json` (identidad, logos desde `prepare-desktop-icons.mjs`, `addAutoLaunchExtension`), `yarn dist:desktop:store`, las diferencias de runtime en `main.ts`/`autoStart.ts`/`serverEnv.ts` con tests, y el artifact en `release.yml`. Verificación: `yarn verify`; en Modo desarrollador, `Add-AppxPackage -Register` del manifiesto y probar server, overlay en OBS (`localhost:6789`, sin aviso nuevo del firewall: el server escucha en `0.0.0.0`), notificaciones e inicio con Windows.
   - Cómo quedó: `yarn dist:desktop:store` arma `RungeBot-Store-<versión>.appx` (logos generados por `prepare-desktop-icons.mjs` en `build/icons/appx/`); `release.yml` lo arma con `--prepackaged release/win-unpacked` solo en releases estables y lo guarda como artifact. El puente suma `startWithSystem: 'switch' | 'settings'` y `openStartupSettings()`; el panel muestra un botón en vez del switch y el tray un ítem "Iniciar con Windows…". `DESKTOP_PACKAGES` suma `store`.
   - Pendiente: completar en `apps/desktop/package.json` (`build.appx`) `identityName` (hoy `RungeBot`, provisorio), `publisher` (hoy sale `CN=ms`) y `publisherDisplayName` con los de Partner Center. electron-builder pone la `StartupTask` con `Enabled="true"` (arranca con Windows por defecto después de abrirla una vez; el NSIS arranca apagado): decidir si queda así o se pasa a un manifiesto propio (`customManifestPath`). Prueba manual del usuario: modo desarrollador, descomprimir el `.appx` y `Add-AppxPackage -Register <carpeta>\AppxManifest.xml` (pasos en el README).
3. **I2. Primer envío (usuario, manual)**: subir el `.appx`, ficha (descripción, capturas, privacidad de la landing, aviso de datos al desinstalar), cuestionario de edad, certificación. Con la app publicada, winget la ofrece sola por la fuente `msstore`. Después, opcional: automatizar con `msstore` CLI en `release.yml`.
4. **I3. winget**: primer manifiesto a mano con `wingetcreate` (ID tipo `NicolasMeilan.RungeBot`, `nullsoft`, scope `user`, silencioso `/S`); job en `release.yml` (`winget-releaser` con `WINGET_TOKEN`) que abre el PR en cada release estable, después de subir `latest.yml`. No depende de la Store.
5. **I4. Landing y docs**: en Windows el botón principal pasa a la Store, con el `.exe`, el portable y `winget install` como alternativas (`download.ts`, `en.ts`/`es.ts`, tests); la FAQ de SmartScreen recomienda Store o winget y muestra capturas de "Más información → Ejecutar de todas formas" (las saca el usuario, Windows en inglés y en español); README y CLAUDE.md (distribución `store`).
6. **I5. WDSI (usuario, sin código)**: subir cada `.exe` como "Software developer" en el portal de envío de archivos de Microsoft; queda en la checklist de release del README.

## Plan F: Servidor

1. **F1. Servidor simple**: una imagen Docker con los tres entrypoints (`all`, `api`, `bot`), EC2 o Lightsail con docker compose, SQLite con Litestream a S3, front en S3 + CloudFront.
2. **F2. Postgres**: dialecto Postgres en `libs/db`, las migraciones corren en los dos y CI corre los tests de integración contra Postgres. Pendientes conocidos: las migraciones `001`/`002` son DDL crudo de SQLite (Postgres necesita su propia línea base, con `GENERATED ... AS IDENTITY`), y el export ordena por `rowid` (hay que sumar columnas de orden en alias, defaults, eventos y timers).
3. **F3. Procesos separados**: bus con Postgres `LISTEN/NOTIFY` (o Redis), ECS (api con N réplicas, bot con 1 task), RDS y Secrets Manager. Las sesiones del panel ya están en la base (`panel_session`).
4. **F4. Multi-tenant**: EventSub chat con bot compartido (`user:bot` / `channel:bot`) en lugar de tmi.js; endpoints de comandos con allowlist o bloqueo de IPs privadas y metadata, timeouts, tamaño máximo y cuotas; sharding por canal.

## Hallazgos para tener en cuenta

- **Endpoint commands**: en un servidor multi-tenant son un riesgo de SSRF y de abuso (F4). En el ejecutable el riesgo es del propio streamer.
- **Bot = broadcaster**: el trigger de la IA es `@<bot username>` por defecto, así que si el bot es el propio streamer, cualquier viewer que lo arrobe dispara la IA. Se cambia con el setting `aiTrigger`.
- **Clave de IA**: el cliente de IA no manda auth. Cuando haga falta (`aiApiKey`), va cifrada y fuera del export, como las variables.
- **Settings cambiados desde la CLI**: se aplican al reiniciar el bot; desde la API, al instante (en modo `all`). Con procesos separados hace falta el bus de F3.
- **Doble refresh entre procesos**: un script que refresca tokens mientras el bot corre puede quemar un refresh token de un solo uso (app Public). En el ejecutable no hay CLI.
- **Token del overlay regenerado desde la CLI**: el bot cierra los overlays viejos recién con el siguiente evento del canal; desde la API se cortan en el momento.
