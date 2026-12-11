# Plan H: medición de uso y errores

Objetivo: saber, gratis y sin datos personales, **cuántas instalaciones usan RungeBot y qué funciones usan**, y **enterarse de los errores** (server, app de escritorio, panel, overlay) con stack trace, versión y sistema, en todos los modos: escritorio, web (`yarn start`) y servidor; además, **visitas y descargas de la landing**. Con esto, el usuario de la app **acepta los términos y la política de privacidad** (instalador, primer arranque, Acerca de). Va después del Plan G: la landing aloja la política de privacidad y los términos que esto necesita.

> Cada paso se hace en una conversación nueva y en la rama del plan (`feat/telemetry`). Al terminar un paso: ✅, "Cómo quedó" y actualizar el estado del [ROADMAP](ROADMAP.md).

## Herramienta

Opciones evaluadas (cuotas gratis al 10/12/2026; volver a confirmarlas en H1):

| Herramienta | Gratis | Sirve para | Contras |
|---|---|---|---|
| **PostHog Cloud** (EU) | 1M eventos/mes + 100K excepciones/mes, sin tarjeta, con límite de facturación configurable | Uso (eventos, retención), errores (`$exception` con stack). SDK JS (panel, overlay) y Node (server, main de Electron) | Sin SDK oficial de Electron (se usa el de Node en el main y el de JS en el panel); no procesa minidumps de crashes nativos |
| Sentry (Developer) | 5K errores/mes, 1 usuario | Errores muy completos; SDK oficial de Electron con minidumps de crashes nativos | 5K se acaban rápido con muchas instalaciones; no es analítica de uso (habría que sumar otra herramienta) |
| Aptabase | 20K eventos/mes | Analítica de escritorio sin datos personales, SDK de Electron | No mide errores; cuota chica; sin métricas por instalación |
| **Cloudflare Web Analytics** | Gratis, sin tope de visitas | Solo la landing: visitas, páginas, referentes, país, navegador y sistema, Web Vitals. Sin cookies ni datos personales (sin banner). Funciona en GitHub Pages con un script, sin mover el DNS | Sin eventos propios (no cuenta clics); retención de meses; muestrea con mucho tráfico; los bloqueadores lo frenan |
| **GitHub Releases** | Gratis | `download_count` exacto por archivo del release (instalador, portable, cada sistema) | Solo descargas, sin origen ni fecha (se compara contra una foto anterior) |

**Decisión**:
- **App (los tres modos): PostHog**, solo para errores y para el arranque y el heartbeat diario. Región UE y límites de facturación en cero para no pagar nunca.
- **Landing: Cloudflare Web Analytics** para las visitas, más los **contadores de descarga de GitHub Releases** para las descargas por sistema. Así no se mide nada en la página, la landing sigue sin cookies y la política de privacidad queda más simple.
- Si hiciera falta ver crashes nativos de Electron (el proceso entero se muere sin pasar por JS), se suma **Sentry** solo para eso en un paso opcional (H6).

## Decisiones

| Tema | Decisión | Motivo |
|---|---|---|
| Una base de código | Un **port `Telemetry`** en `libs/core` (`track(event, props)`, `captureError(error, context)`), sin I/O. El adapter de PostHog vive en `apps/server` (Node) y en el panel/overlay (JS). Sin telemetría configurada, un adapter que no hace nada. El main de Electron usa el mismo cliente Node para sus propios eventos. | Regla 4 del ROADMAP: nada de `if (electron)` en el core; los tests no mandan nada. |
| Config | Variable de deploy `TELEMETRY` (`on`/`off`) y la clave pública del proyecto (`TELEMETRY_KEY`, se inyecta en el build como `PUBLIC_CLIENT_ID`; las claves de proyecto de PostHog son de solo escritura y pueden ser públicas). En `yarn start` y servidores, **apagada si no se configura**. En la app de escritorio, prendida por defecto con un aviso en el primer arranque y un switch en Settings. | El que deploya un server decide; el streamer de la app ve el aviso y lo apaga con un click. |
| Consentimiento | Escritorio: **opt-out** (decidido 11/12/2026) con aviso claro en el primer arranque ("RungeBot manda estadísticas anónimas de uso y errores; podés apagarlo en Settings") y el switch siempre visible. | Sin datos personales ni IP guardada, opt-out con aviso es lo habitual; opt-in mediría a una minoría y con sesgo. |
| Términos y privacidad | **Una sola fuente**: los textos de la landing (`privacy` y `terms` en `apps/landing/src/i18n/en.ts`/`es.ts`). De ahí salen: (1) la **página de licencia del instalador NSIS** (`nsis.license`, archivo generado en el build, con check vía `MUI_LICENSEPAGE_CHECKBOX` en `installer.nsh` y links a `rungebot.app/privacy` y `/terms`); (2) la **pantalla del primer arranque** de la app, que es la aceptación que cuenta: términos, privacidad, check de aceptación y el switch de estadísticas, con la **versión de los términos aceptada guardada** y vuelta a pedir solo si cambia; (3) **links permanentes** en Acerca de del panel (`aboutInfo.ts`, web y escritorio) y en el menú Ayuda de la app. Nunca se bajan de la landing al instalar. En la web y en servidores no hay pantalla de aceptación (decide el que deploya), pero sí los links en Acerca de. | El instalador funciona sin internet y muestra el texto publicado para esa versión. El portable no tiene instalador y las actualizaciones instalan sin pantallas: por eso la aceptación va en la app. Los links dejan los textos siempre a mano, como pide la UE para la política de privacidad. |
| Qué **no** se manda nunca | Nombres o IDs de Twitch, mensajes del chat, textos de comandos, variables, tokens, URLs de endpoints o del overlay, rutas con el usuario del sistema, IP (PostHog: "discard IP" en el proyecto). Los errores pasan por el mismo redactor que los logs (`TWITCH_*`, tokens, API keys) más uno de rutas de archivo. | Privacidad, y el bot maneja tokens. |
| Identidad | Un **ID de instalación aleatorio** (UUID en la base o en `userData`), sin relación con la cuenta de Twitch. Eventos anónimos de PostHog (sin perfiles de persona) para gastar menos cuota. | Contar instalaciones activas y retención sin saber quién es nadie. |
| Volumen | Nada por mensaje de chat: los contadores (comandos ejecutados, eventos, alertas de overlay) se **agregan** y se mandan en un heartbeat diario. Errores deduplicados por huella (el mismo error, una vez por hora por instalación). Sin páginas vistas ni acciones del panel. | Mantenerse holgado dentro del free tier con muchas instalaciones; lo que se usa del panel ya se ve en las cantidades del heartbeat. |

## Eventos (primera versión)

- `app_started`: modo (`desktop`, `web`, `server`), versión, sistema y arquitectura, distribución (setup, portable), idioma del panel.
- `heartbeat` diario: canales listos, comandos/eventos/timers/listas configurados (cantidades), elementos y triggers de overlay, IA configurada (sí/no), y contadores del día (comandos ejecutados, eventos de Twitch, alertas de overlay mostradas).
- Escritorio: actualización ofrecida / aceptada / pospuesta / fallida, iniciar con el sistema, backup manual.
- Errores: excepciones no capturadas del server, del main, del panel (error boundary) y del overlay, canal que no arrancó (`channel-failed`), login vencido (`login-expired`, sin la cuenta), fallos de migración.
- Fuera de esta versión: páginas vistas y acciones del panel. Se suman solo si hace falta para decidir algo concreto.

## Pasos

### H1. Base: port, config, privacidad y términos

- Crear el proyecto en PostHog (UE), descartar IPs, límites de facturación en cero. Confirmar cuotas.
- Port `Telemetry` en el core, adapter no-op, `TELEMETRY` / `TELEMETRY_KEY` en `appConfig.ts`, ID de instalación, redactor de errores.
- Política de privacidad de la landing (G1) actualizada con lo que se mide (PostHog en la app, Cloudflare en la landing) y cómo apagarlo; términos con su versión (fecha); sección en el README.
- Script de build que genera el archivo de licencia del instalador desde los textos de la landing; página de licencia con check en el instalador NSIS.
- Links a privacidad y términos en Acerca de del panel y en el menú Ayuda de la app.
- **Hecho cuando**: tests del redactor y de que sin config no sale nada; test de que el archivo de licencia sale de los textos de la landing; la web y el escritorio se comportan igual que antes con `TELEMETRY=off`; el instalador muestra los términos y no deja seguir sin el check.

### H2. Errores del server y del escritorio

- Adapter Node de PostHog en `apps/server` (errores no capturados, `ServerStartError`, migraciones, avisos `channel-failed`/`login-expired` sin identidades) y en el main de Electron (fallas de arranque, caídas del server, updates fallidos). Source maps del bundle subidos en `release.yml` para ver stacks legibles.
- **Hecho cuando**: un error forzado en dev aparece en PostHog con versión, modo y stack legible, sin datos sensibles.

### H3. Uso: arranque y heartbeat

- `app_started` y `heartbeat` diario con contadores agregados (en memoria y, para no perderlos al cerrar, en la base).
- **Hecho cuando**: tests de los contadores; un dashboard en PostHog con instalaciones activas por versión y modo.

### H4. Panel, overlay y primer arranque

- Errores del panel (error boundary) y del overlay con posthog-js, respetando el switch; sin páginas vistas ni acciones.
- Pantalla del primer arranque en la app de escritorio: términos y privacidad (links a la landing), check de aceptación, aviso de estadísticas con su switch. Guarda la versión de los términos aceptada y vuelve a aparecer si cambia. Switch de estadísticas en Settings (vía bridge en la app; en la web, según `TELEMETRY` del server).
- **Hecho cuando**: tests web del switch, de la pantalla (aparece la primera vez y con términos nuevos, no después de aceptar) y de que en el navegador sin telemetría no se carga el SDK.

### H5. Landing

- Cloudflare Web Analytics (script sin cookies) en la landing: visitas, páginas, idioma, país, sistema.
- Descargas por sistema desde los `download_count` de los assets de GitHub Releases (un script o comando documentado que los lista por versión y archivo).
- **Hecho cuando**: las visitas se ven en Cloudflare y las descargas por archivo salen del script; la política de privacidad menciona Cloudflare.

### H6. Crashes nativos (opcional)

- Si PostHog no alcanza para ver cierres del proceso de Electron, Sentry (free) solo con el `crashReporter` / minidumps del escritorio.

## Riesgos

- **Cuotas que cambian**: los límites de facturación en cero evitan cargos; si se llega al tope, se dejan de recibir datos hasta el mes siguiente, la app sigue igual.
- **Un dato sensible que se escapa en un stack o mensaje de error**: el redactor tiene tests con tokens, logins y rutas reales; revisar los primeros eventos a mano.
- **Firewall o bloqueadores**: los envíos fallan en silencio, nunca bloquean ni ensucian el log de más.
- **Percepción del usuario**: un ejecutable sin firma que "manda datos" puede espantar; el aviso, la política y el switch tienen que ser claros desde el primer arranque.
- **Check del instalador**: `MUI_LICENSEPAGE_CHECKBOX` con el instalador de electron-builder hay que probarlo; si no anda, queda el botón "I Agree" (la aceptación que cuenta es la del primer arranque).
