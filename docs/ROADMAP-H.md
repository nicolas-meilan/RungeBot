# Plan H: medición de uso y errores

Objetivo: saber, gratis y sin datos personales, **cuántas instalaciones usan RungeBot y qué funciones usan**, y **enterarse de los errores** (server, app de escritorio, panel, overlay) con stack trace, versión y sistema, en todos los modos: escritorio, web (`yarn start`), servidor y landing. Va después del Plan G: la landing aloja la política de privacidad que esto necesita y suma su propia analítica.

> Cada paso se hace en una conversación nueva y en la rama del plan. Al terminar un paso: ✅, "Cómo quedó" y actualizar el estado del [ROADMAP](ROADMAP.md).

## Herramienta

Opciones evaluadas (cuotas gratis al 10/12/2026; volver a confirmarlas en H1):

| Herramienta | Gratis | Sirve para | Contras |
|---|---|---|---|
| **PostHog Cloud** (EU) | 1M eventos/mes + 100K excepciones/mes, sin tarjeta, con límite de facturación configurable | Uso (eventos, embudos, retención), errores (`$exception` con stack), web analytics de la landing. SDK JS (panel, overlay, landing) y Node (server, main de Electron) | Sin SDK oficial de Electron (se usa el de Node en el main y el de JS en el panel); no procesa minidumps de crashes nativos |
| Sentry (Developer) | 5K errores/mes, 1 usuario | Errores muy completos; SDK oficial de Electron con minidumps de crashes nativos | 5K se acaban rápido con muchas instalaciones; no es analítica de uso (habría que sumar otra herramienta) |
| Aptabase | 20K eventos/mes | Analítica de escritorio sin datos personales, SDK de Electron | No mide errores; cuota chica; sin métricas por instalación |
| Cloudflare Web Analytics | Gratis | Solo la landing, sin cookies | Solo páginas web |

**Recomendación: PostHog** para todo (uso y errores, en los cuatro modos y en la landing): una sola herramienta, cuota grande, región UE y límites de facturación en cero para no pagar nunca. Si hiciera falta ver crashes nativos de Electron (el proceso entero se muere sin pasar por JS), se suma **Sentry** solo para eso en un paso opcional (H6).

## Decisiones

| Tema | Decisión | Motivo |
|---|---|---|
| Una base de código | Un **port `Telemetry`** en `libs/core` (`track(event, props)`, `captureError(error, context)`), sin I/O. El adapter de PostHog vive en `apps/server` (Node) y en el panel/overlay (JS). Sin telemetría configurada, un adapter que no hace nada. El main de Electron usa el mismo cliente Node para sus propios eventos. | Regla 4 del ROADMAP: nada de `if (electron)` en el core; los tests no mandan nada. |
| Config | Variable de deploy `TELEMETRY` (`on`/`off`) y la clave pública del proyecto (`TELEMETRY_KEY`, se inyecta en el build como `PUBLIC_CLIENT_ID`; las claves de proyecto de PostHog son de solo escritura y pueden ser públicas). En `yarn start` y servidores, **apagada si no se configura**. En la app de escritorio, prendida por defecto con un aviso en el primer arranque y un switch en Settings (ver consentimiento). | El que deploya un server decide; el streamer de la app ve el aviso y lo apaga con un click. |
| Consentimiento (**a confirmar por el usuario**) | Escritorio: **opt-out** con aviso claro en el primer arranque ("RungeBot manda estadísticas anónimas de uso y errores; podés apagarlo en Settings") y el switch siempre visible. Alternativa más conservadora: **opt-in** (apagado hasta que el usuario acepta), con mucho menos dato. | Sin datos personales ni IP guardada, opt-out con aviso es lo habitual; opt-in es más seguro legalmente (UE) pero mide poco. |
| Qué **no** se manda nunca | Nombres o IDs de Twitch, mensajes del chat, textos de comandos, variables, tokens, URLs de endpoints o del overlay, rutas con el usuario del sistema, IP (PostHog: "discard IP" en el proyecto). Los errores pasan por el mismo redactor que los logs (`TWITCH_*`, tokens, API keys) más uno de rutas de archivo. | Privacidad, y el bot maneja tokens. |
| Identidad | Un **ID de instalación aleatorio** (UUID en la base o en `userData`), sin relación con la cuenta de Twitch. Eventos anónimos de PostHog (sin perfiles de persona) para gastar menos cuota. | Contar instalaciones activas y retención sin saber quién es nadie. |
| Volumen | Nada por mensaje de chat: los contadores (comandos ejecutados, eventos, alertas de overlay) se **agregan** y se mandan en un heartbeat diario. Errores deduplicados por huella (el mismo error, una vez por hora por instalación). | Mantenerse holgado dentro del free tier con muchas instalaciones. |

## Eventos (primera versión)

- `app_started`: modo (`desktop`, `web`, `server`), versión, sistema y arquitectura, distribución (setup, portable), idioma del panel.
- `heartbeat` diario: canales listos, comandos/eventos/timers/listas configurados (cantidades), elementos y triggers de overlay, IA configurada (sí/no), y contadores del día (comandos ejecutados, eventos de Twitch, alertas de overlay mostradas).
- Uso del panel: páginas vistas (sin IDs en la ruta) y acciones clave (crear comando, crear trigger de overlay, importar, exportar).
- Escritorio: actualización ofrecida / aceptada / pospuesta / fallida, iniciar con el sistema, backup manual.
- Errores: excepciones no capturadas del server, del main y del panel (error boundary), canal que no arrancó (`channel-failed`), login vencido (`login-expired`, sin la cuenta), fallos de migración.

## Pasos

### H1. Base: port, config y privacidad

- Crear el proyecto en PostHog (UE), descartar IPs, límites de facturación en cero. Confirmar cuotas.
- Port `Telemetry` en el core, adapter no-op, `TELEMETRY` / `TELEMETRY_KEY` en `appConfig.ts`, ID de instalación, redactor de errores.
- Política de privacidad de la landing (G1) actualizada con lo que se mide y cómo apagarlo; sección en el README.
- **Hecho cuando**: tests del redactor y de que sin config no sale nada; la web y el escritorio se comportan igual que antes con `TELEMETRY=off`.

### H2. Errores del server y del escritorio

- Adapter Node de PostHog en `apps/server` (errores no capturados, `ServerStartError`, migraciones, avisos `channel-failed`/`login-expired` sin identidades) y en el main de Electron (fallas de arranque, caídas del server, updates fallidos). Source maps del bundle subidos en `release.yml` para ver stacks legibles.
- **Hecho cuando**: un error forzado en dev aparece en PostHog con versión, modo y stack legible, sin datos sensibles.

### H3. Uso: arranque y heartbeat

- `app_started` y `heartbeat` diario con contadores agregados (en memoria y, para no perderlos al cerrar, en la base).
- **Hecho cuando**: tests de los contadores; un dashboard en PostHog con instalaciones activas por versión y modo.

### H4. Panel y overlay

- posthog-js en el panel (páginas sin IDs, acciones clave, error boundary) y errores del overlay, respetando el switch. Aviso del primer arranque y switch en Settings (vía bridge en la app; en la web, según `TELEMETRY` del server).
- **Hecho cuando**: tests web del switch y de que en el navegador sin telemetría no se carga el SDK.

### H5. Landing

- Web analytics de PostHog sin cookies (o Cloudflare Web Analytics) en la landing: visitas, clics de descarga por sistema, idioma.
- **Hecho cuando**: dashboard de visitas → descargas.

### H6. Crashes nativos (opcional)

- Si PostHog no alcanza para ver cierres del proceso de Electron, Sentry (free) solo con el `crashReporter` / minidumps del escritorio.

## Riesgos

- **Cuotas que cambian**: los límites de facturación en cero evitan cargos; si se llega al tope, se dejan de recibir datos hasta el mes siguiente, la app sigue igual.
- **Un dato sensible que se escapa en un stack o mensaje de error**: el redactor tiene tests con tokens, logins y rutas reales; revisar los primeros eventos a mano.
- **Firewall o bloqueadores**: los envíos fallan en silencio, nunca bloquean ni ensucian el log de más.
- **Percepción del usuario**: un ejecutable sin firma que "manda datos" puede espantar; el aviso, la política y el switch tienen que ser claros desde el primer arranque.
