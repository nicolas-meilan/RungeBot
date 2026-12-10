# Overlay

Diseño implementado del overlay (fuente de navegador de OBS). Se configura desde la sección Overlay del panel; solo el broadcaster puede modificarla. El overlay no llama a OBS: todo son elementos que aparecen y desaparecen.

## Modelo

- Un canal tiene una fila `overlay`: su `token` (secreto de la URL) y el lienzo (1920 x 1080 por defecto).
- Un `overlay_trigger` es lo que dispara elementos. Es tipado (`source_type`) y solo una columna de referencia tiene valor:
  - `command`: `chat_command_value_id`, FK a `chat_command_value` con `ON DELETE CASCADE`. Borrar el comando (desde el chat, con `!removecommand`, o desde el panel) borra su trigger, y un ID reutilizado no hereda nada. Agregar o renombrar alias no lo toca.
  - `builtin`: `builtin_command` (`help`, ...).
  - `eventsub` y `powerup`: `event_key` (el evento de Twitch o el título de la recompensa).
  - Un índice único por `(overlay_id, source_type, referencia)` impide duplicados.
- En el cable cada trigger es `overlayTriggerKey(ref)`: `command:12`, `builtin:help`, `eventsub:onfollow`, `powerup:<recompensa>`. El core pone los refs disparados en `CommandExecutedEvent.overlayTriggers`; un canje dispara su recompensa, `onpowerup` y `onpowerupclaim`. `BotEventsServer` manda las claves de los habilitados en `value.overlayTriggers`.
- Cada trigger tiene `overlay_element` ordenados e independientes: tipo, `duration_seconds` (1 a 3600, 10 por defecto), `delay_seconds` (0 por defecto), `config_json` (layout y lo propio del tipo) y `asset_id` (solo `media`, un archivo).
- Tipos:
  - `media`: un archivo de imagen, audio o video de la biblioteca, con volumen.
  - `text`: texto enriquecido visible u oculto, con TTS opcional (volumen y voz). `config.content` son líneas de piezas `{ text }` o `{ variable }` con marcas opcionales (`bold`, `italic`, `underline`, `strike`, `color`, `background`); `config.style` es `{ preset, font, size, align, color, background, outline }` con presets `classic`, `tiktok` (fondo redondeado por línea), `outline` y `box`. Se guarda como JSON validado, nunca HTML. La forma y el dibujo (`renderRichText`) están en [overlayText.ts](../libs/contracts/src/overlayText.ts), compartido por el panel y el overlay; el core repite la validación en [useCases/overlayText.ts](../libs/core/src/useCases/overlayText.ts) y un test compara ambos.
  - `html`: HTML/CSS/JS, en un iframe `sandbox="allow-scripts"` sin same-origin.
  - `iframe`: URL `https` o que empieza con una variable (`{ENDPOINT_RESPONSE.data.0.embed_url}`); la URL final tiene que ser https.
- El runtime ([template.ts](../apps/overlay/src/template.ts)) completa variables: `DATA`, `USER`, `VALUE`, `MESSAGE`, `RESPONSE`, `SILENT_RESPONSE`, `ENDPOINT_RESPONSE`, `EVENT_NAME`, `EVENT_TYPE`, `EVENT`, `OVERLAY_HOST`. Los valores después de `?`/`#` en una URL se codifican.

## Panel y biblioteca

- Lista de triggers agrupada (eventos, recompensas, comandos, subcomandos, built-ins) con filtro.
- Al elegir uno se editan sus elementos: tipo, duración, delay, layout en el lienzo (mover y redimensionar), y lo propio del tipo. El panel de variables inserta en el cursor.
- Texto: editor Tiptap WYSIWYG con barra (negrita, cursiva, subrayado, tachado, color, fondo, deshacer) y estilos del bloque. Las variables son chips; escribir `{NOMBRE}` crea uno si el trigger la tiene. `DATA`, `EVENT` y `ENDPOINT_RESPONSE` piden su ruta; para comandos se sugieren los campos de `ENDPOINT_RESPONSE` que usan sus plantillas o las de los comandos que llama con `{command=(...)}` (hasta 3 niveles, `endpointFields` del catálogo).
- HTML/CSS/JS: editor CodeMirror 6 (carga diferida) con resaltado, cierre de etiquetas y completado; `{` sugiere variables en HTML y `RUNGE_EVENT.` en JS.
- **Test** manda `RUNGE_OVERLAY_PREVIEW` (con el token) al iframe de preview y por el BroadcastChannel `runge-overlay-preview`.
- Biblioteca: PNG, GIF, JPEG, MP3, WAV, OGG, AAC, M4A, MP4 y WebM, detectados por bytes y deduplicados por SHA-256 por canal. Hasta 50 MB por archivo, 500 archivos y 250 MB por canal. Un archivo en uso no se puede borrar (409). Los bytes van en `DATA_DIR/overlay-assets`; se sirven en `/overlay-assets/<uuid>` con Range.

## API

Rutas del broadcaster bajo `/api/channels/:channelId`:

| Ruta | Uso |
| --- | --- |
| `GET /overlay`, `POST /overlay/token` | URL del overlay; regenerar el token corta las conexiones viejas. |
| `GET /overlay/settings`, `PUT /overlay/settings` | Tamaño del lienzo. |
| `GET /overlay/catalog` | Todos los triggers posibles (`{ key, trigger, ... }`) con su configuración guardada; los comandos traen `arguments` y `endpointFields`. |
| `PUT /overlay/triggers` | `{ trigger, enabled, cooldownSeconds, elements }`: guarda un trigger con su lista completa de elementos. |
| `POST /overlay/triggers/remove` | `{ trigger }`. |
| `GET /overlay/assets`, `POST /overlay/assets`, `DELETE /overlay/assets/:assetId` | Biblioteca. La subida manda los bytes crudos (`application/octet-stream`) con `X-File-Name`. |

`trigger` es `{ sourceType: 'command', commandId }`, `{ sourceType: 'builtin', command }` o `{ sourceType: 'eventsub' | 'powerup', eventKey }`.

Público: `/overlay/<token>` sirve la página compilada con `window.RUNGE_OVERLAY = { token, eventsUrl, configUrl }`; `GET /overlay/<token>/config` devuelve lienzo y triggers; el WebSocket `/events/<token>` manda `COMMAND_EXECUTED` (redactado, máximo 16 KB, las claves siempre enteras) y `OVERLAY_CONFIG_CHANGED`. Un comando nuevo no necesita rebuild: el overlay recarga la config.

## Export e import

- El export es un ZIP: `data.json` (con `overlay: { width, height, triggers, assets }`) y `overlay-assets/<sha256>`. Los triggers de comandos van por el primer alias; los elementos referencian archivos por hash. El token no viaja.
- El import acepta `.zip` o `.json`, valida todo (hashes incluidos) y agrega los archivos a la biblioteca antes de la transacción. Sin force agrega los triggers que faltan. `import:force` conserva el ID de cada comando cuyo primer alias coincide (sus triggers siguen con él), borra los comandos que no están (y sus triggers en cascada) y resetea el overlay (la biblioteca queda).

## Migraciones

- `010_overlay_configuration`: tabla `overlay` con el token que vivía en `chat_channel_settings`.
- `011`–`014`: historia del diseño (IDs de comandos, texto, un archivo por elemento, renombre a triggers/elementos).
- `015_overlay_typed_triggers`: triggers tipados con FK al comando, `delay_seconds`, `sha256` de los archivos (los calcula desde el disco; deduplica y descarta filas sin archivo). Los triggers de comandos que ya no existen se descartan.
- `016_overlay_rich_text`: los textos planos (`config.text`) pasan a `content` (una línea por salto, cada `{VARIABLE}` completa como pieza; `{DATA}` solo queda como texto) y `style` clásico de 32 px.
- `017_overlay_trigger_cooldown`: `overlay_trigger.cooldown_seconds` (NULL = sin cooldown).

## Anti-spam (09/12/2026)

- **Eventos**: `{command=(!x)}` en un evento ya no dispara el trigger de `!x`; solo `{withevent=(!x)}` (el comando manda su propio `COMMAND_EXECUTED`). El evento dispara solo sus triggers (recompensa, `onpowerup`, `onpowerupclaim`, o `eventsub:<evento>`). El canje "agente random" pasó a `{withevent=(!agenterandom {DATA})}`.
- **Cooldown del trigger** (global, 0–86400 s): `BotEventsServer` deja afuera los triggers en cooldown (estado en memoria por ID de trigger, cuenta desde el último envío). Solo frena la alerta: el comando o evento corre igual.
- **Cooldown del comando** (`cooldownSeconds` en la definición JSON, 1–86400 s, sin migración): desde el chat, el comando no hace nada mientras dura, lo escriba quien lo escriba; mods y broadcaster no lo tienen; no frena eventos, timers ni `{command=}`/`{withevent=}`. Estado en `ChannelContext.commandCooldowns`.
- **Pendiente**: frenar el bot, aplicar `017` (lo hace `yarn start`, con backup), poner `!clip` (fila 24) en 30 s con backup + `yarn export`, y probarlo en OBS. La base real no tiene los triggers `user_public_id_required_insert/update` que sí crea una base nueva (diferencia previa a `017`; revisar en otro paso).

## Despliegue

`yarn start` construye backend, panel y overlay. El overlay usa el `PORT` del servidor; el puerto 6790 de Vite es solo para `yarn dev:overlay`. Falta probar en OBS con eventos reales de Twitch.
