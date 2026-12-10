# Roadmap

Objetivo: un bot **multicanal** cuyo mismo código corra como **app de escritorio** (un streamer la instala y la usa sin tocar un `.env`) y en un **servidor** (AWS), con el panel y el overlay servidos por el mismo server.

> Para retomar en un chat nuevo: leer este archivo, el roadmap del plan en curso y [CLAUDE.md](../CLAUDE.md) (que describe la arquitectura actual). Cada paso se hace en una conversación nueva y, al terminarlo, se actualiza el roadmap del plan (✅ y "Cómo quedó") y la línea de estado. Cuando un plan termina, su roadmap se borra y acá queda una línea.
>
> **Estado (10/12/2026)**: hechos los Planes A (bot base), B (backend listo para empaquetar: monorepo, Kysely, migraciones, Nest en un puerto, login web, API), C (panel) y D (overlay), todos en `main`. `database.db` está en la migración `017_overlay_trigger_cooldown`. Entorno: Node 26 LTS para desarrollo (`.nvmrc`), `engines` `>=24.12` porque el server de escritorio corre en el Node de Electron 45 (24.23); Node 25+ no trae Corepack (`npm install -g corepack` + `corepack enable`). **En curso: Plan E** ([ROADMAP-E.md](ROADMAP-E.md)), rama `feat/desktop`: E1, E2 y E3 hechos; E4 implementado con su prueba manual pendiente (se decidió avanzar sin ella); E5 prioriza Windows y se cierra con su validación completa; Linux va después y macOS al final. Hay setup y portable generados y probados empaquetados (`yarn smoke:desktop`), pendientes de instalación en máquina limpia. E6 implementado para Windows (`release.yml`): la variable `PUBLIC_CLIENT_ID` ya está en el repo; falta publicar un pre-release de prueba. E7 (actualización al iniciar con electron-updater, Windows NSIS) implementado: falta probarlo de punta a punta con dos pre-releases. Siguiente: las validaciones pendientes de E4 a E7; después, Linux (E5 a E7) o E8. Planeados después de E: G (landing), H (medición) y F (servidor).

## Pendientes de prueba manual (de C y D)

- Con Twitch de verdad: login del panel, alta de canal y bot, edición de contenido, settings y export/import desde el panel.
- Overlay en OBS con eventos reales. Confirmar que los overlays viejos (`!tts`, `!eventtts`, `!clip`, `!topclip`, `!agenterandom`) están recreados como elementos y que `backup/<broadcaster>.zip` está al día (`yarn export`).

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
| Ejecutable | **Solo Electron**, con un instalador por sistema (Windows, macOS, Linux), releases en GitHub y aviso de versión nueva en el panel. Detalle en [ROADMAP-E.md](ROADMAP-E.md). | El server ya es Node + Nest + `better-sqlite3`, que Electron corre tal cual, y trae ventana, tray e instalador. |
| App de Twitch | `DISTRIBUTION=desktop` usa la app **Public** (`PUBLIC_CLIENT_ID`, sin secret); `server` la **Confidential**. Authorization Code + PKCE en las dos. | Un ejecutable no puede guardar un secret. Los refresh tokens de la Public son de un solo uso: un solo refresher por proceso. |
| Auth del panel | Login con Twitch; sesión en cookie `HttpOnly` + `SameSite=Strict`, sin CORS. Entran el broadcaster y, con `allowModPanel`, sus mods. | Un solo mecanismo para el ejecutable y el servidor. |
| Driver de SQLite | `better-sqlite3` (binarios precompilados N-API); en Electron se recompila con `@electron/rebuild`. | Kysely no trae dialecto para `sqlite3`. |

Decisión abierta: **cuándo sumar Postgres a CI** (F2); se adelanta si aparece SQL no portable.

## Plan E: app de escritorio (en curso)

Ver [ROADMAP-E.md](ROADMAP-E.md): E1 server embebible, E2 bundle del server, E3 `apps/desktop` mínimo, E4 comodidades y "Acerca de", E5 instaladores, E6 build en GitHub Releases, E7 actualización al iniciar, E8 firma y mejoras opcionales.

## Plan G: landing page

Ver [ROADMAP-G.md](ROADMAP-G.md): `apps/landing` con Astro + Tailwind en GitHub Pages (dominio propio opcional). G1 esqueleto, deploy y política de privacidad, G2 contenido (funciones, cómo empezar, FAQ, donaciones con Mercado Pago solo para Argentina), G3 botón de descarga según el sistema desde el último release, G4 link a la home desde Acerca de, el menú Ayuda, el README y los releases, G5 dominio (opcional), G6 guía publicada en la landing (opcional).

## Plan H: medición de uso y errores

Ver [ROADMAP-H.md](ROADMAP-H.md): PostHog Cloud UE (free tier, límites de facturación en cero) detrás de un port `Telemetry` del core, igual en escritorio, web, servidor y landing; anónimo (ID de instalación aleatorio, sin datos de Twitch ni IP), contadores agregados en un heartbeat diario; apagado por defecto en `yarn start` y servidores, y en el escritorio con aviso y switch (opt-out u opt-in, a confirmar). H1 base y privacidad, H2 errores de server y escritorio, H3 uso, H4 panel y overlay, H5 landing, H6 crashes nativos con Sentry (opcional).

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
