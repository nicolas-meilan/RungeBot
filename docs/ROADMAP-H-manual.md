# Plan H: lo que hacés vos

Cuentas, claves, revisiones y pruebas del [Plan H](ROADMAP-H.md) que no puede hacer Claude. Cada tarea dice para qué paso hace falta. Tildá lo que vayas haciendo; si un nombre de menú no coincide (los paneles cambian), buscá la opción equivalente y anotalo acá.

## Antes de H1

### PostHog (app: errores y uso)

- [x] Crear la cuenta en **https://eu.posthog.com** (región **UE**: se elige al registrarse y no se puede cambiar después). Plan gratis, **sin cargar tarjeta**: sin tarjeta, al pasar la cuota gratis deja de recibir datos y no cobra.
- [ ] Crear el proyecto `RungeBot`.
- [ ] En la configuración del proyecto:
  - [ ] Activar **descartar la IP del cliente** ("Discard client IP data").
  - [ ] Apagar **autocapture**, **session replay** y **heatmaps** (la app los apaga también, esto es por las dudas).
  - [ ] Activar **error tracking** (excepciones).
- [ ] Anotar acá las cuotas gratis vigentes (eventos y excepciones por mes) y la fecha: ______
- [x] Copiar la **clave de proyecto** (`phc_...`, es pública) y la **URL de envío** de la región UE. (11/12/2026: `phc_pMUr3p3t6DopHebUgsuJ8tC66UFKd7qg4Vewq9aMBkYQ`, envío a `https://eu.i.posthog.com`.)
- [x] Anotar el **ID del proyecto** (número en la URL o en settings): `395076`.

### GitHub (repo `RungeBot`, Settings → Secrets and variables → Actions)

- [x] Variable `TELEMETRY_KEY` = la clave de proyecto `phc_...` (variable, no secret: es pública). Cargada el 11/12/2026.
- [x] Host de envío: está cargado como variable `POSTHOG_HOST` = `https://eu.i.posthog.com` (11/12/2026). Es opcional (la app usa ese valor por defecto); si el workflow de H2 la usa, la pasa a la app como `TELEMETRY_HOST`.
- [x] Nombres confirmados en H1: `TELEMETRY`, `TELEMETRY_KEY`, `TELEMETRY_HOST`.

### Textos legales

- [ ] En H1 Claude actualiza la política de privacidad y los términos de la landing (qué se mide, los IDs aleatorios, cómo apagarlo, PostHog y Cloudflare). **Revisarlos y aprobarlos vos**: sos el responsable de lo que dicen.
- [ ] Confirmar que el mail de contacto de la landing (`ABOUT.contactEmail`) es el que querés para pedidos de privacidad.

## Durante H1

- [ ] Probar el instalador generado en Windows: que muestre los términos y no deje seguir sin el check.

## Antes de H2

- [x] En PostHog, crear una **clave personal** (`phx_...`) con el **mínimo permiso** para subir source maps (según la doc de PostHog de ese momento). No la pegues en la conversación ni en ningún archivo.
- [x] Cargarla en GitHub como **secret** `POSTHOG_PERSONAL_API_KEY`, y el ID del proyecto como variable `POSTHOG_PROJECT_ID` (nombres a confirmar en H2). Hecho el 11/12/2026; H2 confirma que el permiso alcanza para subir source maps.

## Durante H2

- [ ] En PostHog → Error tracking, buscar el error de prueba de H2 (`source = h2_test`, instalación `dev-test-h2`, mensaje "H2 test: login of ... failed"), y en Activity el evento `h2_test_event`. Confirmar que traen `version`, `mode` y el stack, y que el login (`streamer`), el token del `Bearer` y tu usuario de Windows llegaron como `[redacted]`/`[user]`.
- [ ] Correr un release y confirmar que el paso "Upload the source maps to PostHog" de `release.yml` pasó (si la clave no tiene el permiso `error_tracking:write`, falla con aviso sin frenar los paquetes) y que los símbolos aparecen en PostHog (Error tracking → Symbol sets).
- [ ] **Revisar a mano los primeros errores y eventos** en PostHog: que no haya tokens, logins de Twitch, rutas con tu usuario de Windows ni URLs del overlay. Si aparece algo, avisar antes de seguir.

## Durante H3

- [x] Armar en PostHog el dashboard (hecho el 11/12/2026 con un script por la API; borrar la clave personal que se usó para eso) (Dashboards → New dashboard "RungeBot uso"; cada ítem es Product analytics → New insight → Trends, y "Add to dashboard"):
  - **Instalaciones activas por día**: evento `heartbeat`, medida "Unique users" (el usuario es la instalación), intervalo día, últimos 30 días. Duplicarlo con breakdown por `version` y otro por `mode`.
  - **Canales activos por día**: evento `channel_heartbeat`, medida "Unique values of property" → `channel_id` (si no aparece, "Count distinct" de `channel_id` en las fórmulas), breakdown por `platform`; otro con breakdown por `version`.
  - **Arranques por modo y distribución**: evento `app_started`, total, breakdown por `mode` y otro por `distribution`.
  - **Uso diario**: evento `channel_heartbeat`, medidas "Property value sum" de `chat_commands`, `twitch_events`, `overlay_alerts` y `live_hours`.
  - **Retención por semana**: Product analytics → New insight → Retention, evento inicial y de retorno `heartbeat`, período semana (cuenta instalaciones).

## Después de H4

- [ ] En la app (o `yarn dev:desktop`) con una cuenta nueva o con `terms_accepted_version` en NULL en una copia: que aparezca la pantalla de términos, que no deje seguir sin el check, y que después no vuelva a aparecer.
- [ ] Apagar y prender "Compartir estadísticas anónimas de mi canal" (Configuración → Privacidad) y "Estadísticas anónimas de esta app" (el bot se reinicia).
- [ ] En PostHog → Activity, mirar los primeros `page_viewed` y `panel_action`: que `page` sea un patrón (`/channels/$channelId/...`) y que no haya URLs, títulos, logins ni el token del overlay.

## Antes de H5

### Cloudflare (landing: visitas)

- [x] Crear la cuenta en **https://dash.cloudflare.com** (plan gratis).
- [x] Web Analytics → agregar el sitio `rungebot.app` con la opción de **script JS** (no hace falta mover el DNS a Cloudflare).
- [x] Copiar el **token** del script (el valor de `"token"` en el snippet; es público) y cargarlo como variable del repo `CLOUDFLARE_ANALYTICS_TOKEN` (nombre confirmado en H5). Cargado el 11/12/2026.

### Después de H5

- [ ] Cuando la landing se publique de nuevo (merge a `main`), abrir `rungebot.app` y confirmar en Cloudflare → Web Analytics que aparecen las visitas (tarda unos minutos).
- [ ] Después del primer release, correr `yarn downloads` y anotar la foto inicial (GitHub solo da totales acumulados).

### Descargas de GitHub

- [ ] Nada que crear: los contadores de descarga salen de la API pública de releases.

## Después de cada paso

- [ ] Hacer el release que corresponda para que los cambios lleguen a la app instalada (Claude no publica releases sin tu OK).

## Nunca

- No cargar tarjeta en PostHog ni en Cloudflare (así nunca cobran).
- No pegar la clave personal `phx_...` ni ningún secret en una conversación, un commit o un issue.
