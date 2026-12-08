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
  - `text`: texto visible u oculto, con TTS opcional (volumen y voz).
  - `html`: HTML/CSS/JS, en un iframe `sandbox="allow-scripts"` sin same-origin.
  - `iframe`: URL `https` o que empieza con una variable (`{ENDPOINT_RESPONSE.data.0.embed_url}`); la URL final tiene que ser https.
- El runtime ([template.ts](../apps/overlay/src/template.ts)) completa variables: `DATA`, `USER`, `VALUE`, `MESSAGE`, `RESPONSE`, `SILENT_RESPONSE`, `ENDPOINT_RESPONSE`, `EVENT_NAME`, `EVENT_TYPE`, `EVENT`, `OVERLAY_HOST`. Los valores después de `?`/`#` en una URL se codifican.

## Panel y biblioteca

- Lista de triggers agrupada (eventos, recompensas, comandos, subcomandos, built-ins) con filtro.
- Al elegir uno se editan sus elementos: tipo, duración, delay, layout en el lienzo (mover y redimensionar), y lo propio del tipo. El panel de variables inserta en el cursor.
- **Test** manda `RUNGE_OVERLAY_PREVIEW` (con el token) al iframe de preview y por el BroadcastChannel `runge-overlay-preview`.
- Biblioteca: PNG, GIF, JPEG, MP3, WAV, OGG, AAC, M4A, MP4 y WebM, detectados por bytes y deduplicados por SHA-256 por canal. Hasta 50 MB por archivo, 500 archivos y 250 MB por canal. Un archivo en uso no se puede borrar (409). Los bytes van en `DATA_DIR/overlay-assets`; se sirven en `/overlay-assets/<uuid>` con Range.

## API

Rutas del broadcaster bajo `/api/channels/:channelId`:

| Ruta | Uso |
| --- | --- |
| `GET /overlay`, `POST /overlay/token` | URL del overlay; regenerar el token corta las conexiones viejas. |
| `GET /overlay/settings`, `PUT /overlay/settings` | Tamaño del lienzo. |
| `GET /overlay/catalog` | Todos los triggers posibles (`{ key, trigger, ... }`) con su configuración guardada. |
| `PUT /overlay/triggers` | `{ trigger, enabled, elements }`: guarda un trigger con su lista completa de elementos. |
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

## Despliegue

`yarn start` construye backend, panel y overlay. El overlay usa el `PORT` del servidor; el puerto 6790 de Vite es solo para `yarn dev:overlay`. Falta probar en OBS con eventos reales de Twitch.
