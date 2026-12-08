# Roadmap del overlay

Objetivo: permitir que cada canal configure un overlay para OBS con resolución configurable (1920×1080 por defecto) y acciones visuales asociadas a los eventos del bot. La gestión se hace desde la sección Overlay del panel.

## Estado de implementación

- **Backend implementado**: migración `010_overlay_configuration`, repositorio/servicio de overlay, API protegida para settings, catálogo, eventos y biblioteca de recursos, endpoint público de configuración por token, almacenamiento de archivos bajo `DATA_DIR`, cuotas y notificaciones por WebSocket. El token se migra conservando su valor.
- **Frontend implementado**: el panel permite copiar/regenerar la URL, editar el lienzo, buscar y filtrar el catálogo completo, activar disparadores y ordenar varias acciones con una o más cargas, duración editable, HTML/CSS/JS aislado o URL HTTPS en iframe. Incluye subida, asignación, vista previa y borrado de recursos. `apps/overlay` sirve de runtime OBS, reconecta al WebSocket, recibe cambios de configuración y ejecuta las acciones por evento.
- Cada acción ahora guarda `x`, `y`, `width` y `height` en `config.layout`, medidos en píxeles del lienzo; el panel permite arrastrar y redimensionar la caja o editar sus valores. No requiere migración de DB porque se persiste en el JSON existente de la acción.
- Las páginas HTTPS en iframe se cargan sin `sandbox` para permitir scripts y consultas de red normales; CORS y demás políticas del sitio remoto todavía aplican. El HTML/CSS/JS subido permanece en iframe aislado con CSP restrictiva. La revisión de seguridad de iframes externos queda pendiente.
- El servidor sirve el runtime compilado en `/overlay-app/` y lo inyecta en la URL existente `/overlay/:token`; `yarn start` construye panel y runtime. Para desarrollo están `yarn dev:web` y `yarn dev:overlay`.
- El catálogo se genera desde los comandos built-in y propios, los tipos EventSub soportados y las recompensas del canal.
- Las acciones persistidas admiten medios, HTML/CSS/JS e iframe; duración editable de 1 a 3600 segundos, 10 por defecto. Los recursos subidos admiten PNG, GIF, JPG, MP3, WAV, OGG, AAC, MP4, WebM, HTML, CSS y JavaScript. Límite de 50 MB por archivo, 2 MB por archivo de código y 250 MB/500 archivos por canal.
- El adaptador actual guarda los archivos en el filesystem bajo `DATA_DIR`, adecuado para ejecución local y un servidor con disco persistente. El almacenamiento de objetos para despliegues S3/CDN queda para el trabajo de servidor del Plan F.
- La migración `010_overlay_configuration` reconstruye `chat_channel_settings` en vez de eliminar directamente `overlay_token` (SQLite no permite quitar una columna `UNIQUE` con `DROP COLUMN`). Se verificó sobre una copia del backup pre-migración y con una prueba de integración: conserva tokens y todos los settings, recrea el índice de bot y termina sin violaciones de claves foráneas. El intento fallido previo quedó revertido por la transacción; la base local sigue en el esquema anterior.
- **Tests de regresión añadidos y ejecutados**: migración 010 y preservación de settings/token, repositorios/API y permisos, catálogo y configuración pública, carga/lectura/borrado de assets y headers, entrega del runtime y assets estáticos, editor del panel (resolución, tipo de acción, URL y geometría), y runtime del navegador (config inicial/refresco, evento, iframe, posición y expiración del token). `yarn test --pool=threads --maxWorkers=1`: 69 archivos y 1.292 tests pasaron. `yarn typecheck` también pasó. La suite muestra logs esperables de errores HTTP probados y Happy DOM avisa que no navega iframes externos; las pruebas verifican el `src` sin abrir la web.
- La base local no fue migrada durante estas verificaciones; la migración se ejecutará en el próximo arranque y hará su backup automático. La regresión de migración se verifica en una DB temporal/de prueba.
- **Pendiente**: probar OBS/browser source y la migración con una base de respaldo real; probar las acciones con eventos de Twitch reales; revisar el riesgo de ejecutar sitios externos sin sandbox. El runtime del navegador no permite imponer cuotas confiables de CPU/memoria a código JavaScript que entra en bucle.

## Contexto actual

- Hoy cada canal tiene un `overlay_token` en `chat_channel_settings`; la propuesta mueve esa responsabilidad a una tabla `overlay`, con una fila por canal y el token junto a su configuración visual.
- El servidor sirve el HTML actual en `/overlay/:token`.
- Los comandos y las acciones de eventos ya notifican al overlay mediante `COMMAND_EXECUTED`.
- La sección Overlay del panel muestra y permite regenerar la URL; el acceso de configuración es solo para el broadcaster.
- El Plan D de `docs/ROADMAP.md` ya contempla separar el overlay como aplicación y configurar por evento qué muestra.

## Plan de trabajo

### Backend

1. **Definir el modelo y el catálogo de eventos.** El panel debe recibir un catálogo completo y actual de los disparadores que el canal puede seleccionar: todos los comandos (incluidos built-in y aliases/subcomandos propios), todos los eventos EventSub que el bot procesa y todas las recompensas/eventos configurados por el canal. La configuración usa una identidad estable `source + key`; no exige guardar una fila de overlay para cada disparador sin configurar.
2. **Persistencia y migración.** Crear `overlay` con una fila por canal, `user_id` único que referencia directamente `user.id`, `overlay_token` único, ancho y alto (1920×1080 por defecto). `user.id` ya es el `channel.id` del dominio; la API limita su administración a broadcasters con canal configurado. Mover los tokens existentes desde `chat_channel_settings` preservando las URLs. Crear `overlay_event` para los disparadores configurados y `overlay_action` para una o varias acciones ordenadas. Cada acción tiene una duración editable en segundos, con valor inicial de 10 segundos. Una acción puede asociarse a uno o varios recursos mediante `overlay_action_asset`, con orden y rol.
3. **Contratos, repositorio y API del panel.** Añadir schemas Zod y rutas protegidas para consultar y actualizar la configuración general del overlay y sus acciones. Solo el broadcaster podrá gestionarlas, siguiendo el acceso actual a la sección Overlay.
4. **Conectar eventos con acciones.** Al llegar un evento por el WebSocket existente, el overlay determina qué acciones ejecutar para ese canal y disparador. Definir y validar el payload y protocolo de sincronización, con límites de tamaño y contenido.
5. **Multimedia y recursos por acción.** Una acción puede tener varios archivos y ejecutar una secuencia o combinación de recursos; no se limita a un único audio, video o imagen por overlay. Definir validación, almacenamiento y cuotas para imágenes (PNG, GIF, JPG), audio y video (MP4, WebM). Limitar tamaño, duración y cantidad. Los archivos no van en la DB: usar `DATA_DIR` en local y almacenamiento adecuado en servidor.
6. **HTML/CSS/JS e iframes.** Permitir acciones con un paquete HTML/CSS/JS personalizado y acciones que carguen una URL externa en iframe. Aislarlas por origen y evitar que accedan al token o al contexto principal; restringir APIs, navegación y comunicaciones con el host. Definir límites de tamaño, recursos y tiempo. OBS/browser no ofrece una cuota fiable de CPU/memoria por iframe; donde no se pueda garantizar un límite, restringir capacidades o no habilitar esa modalidad en ese runtime.
7. **Compatibilidad y valores iniciales.** Mantener la URL y regeneración del token actuales. Si no hay configuración guardada, usar 1920×1080. Los cambios deben llegar al overlay conectado sin reiniciar el bot.

### Frontend

8. **Configuración general.** ✅ Resolución configurable, 1920×1080 por defecto y vista previa del lienzo.
9. **Catálogo y gestión de acciones por evento.** ✅ Catálogo agrupado, buscable y filtrable, con disparadores configurados y sin configurar; activación, varias acciones y varios archivos por acción.
10. **Editor de acciones.** ✅ Agregar, quitar y ordenar acciones multimedia, HTML/CSS/JS e iframe HTTPS; recursos de la biblioteca, duración editable de 1–3600 s (10 s iniciales), posición y tamaño editables y lienzo arrastrable/redimensionable.
11. **Guardar y aplicar cambios.** ✅ Errores de validación/carga visibles; la conexión del overlay recibe la notificación y recarga configuración sin reiniciar el bot.

## Decisiones y límites de seguridad

- El token de overlay permite conectarse al WebSocket del canal. No se debe ejecutar código personalizado en el mismo contexto que conoce o usa ese token.
- Los archivos multimedia se validan por contenido y tamaño, además de extensión; se sirven con tipos MIME controlados y nombres generados por el servidor.
- El almacenamiento debe tener cuotas por canal y límites de duración/dimensiones para evitar consumo desmedido de disco y memoria.
- El modelo soporta varias acciones por disparador y varios recursos por acción. HTML/CSS/JS e iframes forman parte del alcance funcional, sujetos al aislamiento y capacidades que permita el runtime.
- El catálogo visible es la unión de definiciones de comandos built-in, comandos/aliases del canal, tipos de eventos procesados por el bot y recompensas configuradas. Se calcula desde las fuentes reales del sistema; no se mantiene una segunda lista manual que pueda quedar desactualizada.
- Las claves se guardan como identidad de origen y clave (`command + alias`, `eventsub + event type`, `powerup + reward key`). Si una acción queda apuntando a un disparador que se elimina o deja de estar disponible, la UI la muestra como huérfana para corregirla o borrarla.

## Esquema propuesto

```mermaid
erDiagram
    USER ||--o| CHAT_CHANNEL_SETTINGS : "configura el canal"
    USER ||--o| OVERLAY : "posee el overlay del canal"
    OVERLAY ||--o{ OVERLAY_EVENT : "configura disparadores"
    OVERLAY ||--o{ OVERLAY_ASSET : "posee archivos"
    OVERLAY_EVENT ||--o{ OVERLAY_ACTION : "ejecuta acciones"
    OVERLAY_ACTION ||--o{ OVERLAY_ACTION_ASSET : "usa recursos ordenados"
    OVERLAY_ASSET ||--o{ OVERLAY_ACTION_ASSET : "se reutiliza"

    USER {
      int id PK
      string twitch_id
      string username
    }
    OVERLAY {
      int id PK
      int user_id UK,FK
      string overlay_token UK
      int width
      int height
    }
    OVERLAY_EVENT {
      int id PK
      int overlay_id FK
      string source
      string event_key
      boolean enabled
    }
    OVERLAY_ACTION {
      int id PK
      int overlay_event_id FK
      int position
      string type
      int duration_seconds
      string config_json
    }
    OVERLAY_ASSET {
      int id PK
      int overlay_id FK
      string storage_key
      string media_type
      int size_bytes
    }
    OVERLAY_ACTION_ASSET {
      int overlay_action_id PK,FK
      int overlay_asset_id PK,FK
      int position
      string role
    }
```

`OVERLAY.user_id` referencia directamente `user.id`, el identificador que el dominio ya usa como `channel.id`; `chat_channel_settings` permanece para settings del canal/bot y deja de ser dueño del token. `OVERLAY_EVENT` es configuración opcional, no el catálogo maestro. El catálogo se arma desde los comandos disponibles, tipos de eventos conocidos y recompensas del canal. Las claves `(overlay_id, source, event_key)` son únicas. Cada acción tiene duración en segundos (por defecto 10, editable) y puede usar varios recursos ordenados, reutilizables dentro del overlay. Los archivos se guardan fuera de la DB y `storage_key` apunta a ellos.

## Boceto del apartado Overlay

```text
Overlay del canal                                      [Copiar URL] [Regenerar]
Resolución   [1920] × [1080]       Vista previa: 16:9

Disparadores
[Buscar...] [Todos v] [Configurados v]

Comandos (N)                       Estado       Acción
  !so                                Sin configurar  [Configurar]
  !uptime                            Imagen + sonido [Editar]
  !mi comando                        Sin configurar  [Configurar]

Eventos de Twitch (N)
  channel.follow                     Sin configurar  [Configurar]
  channel.subscribe                  Video           [Editar]

Recompensas (N)
  Elegir recompensa                  Sonido          [Editar]

Editor al seleccionar un disparador:
  [Activado]  Acciones
  1. [Multimedia] Imagen [logo.png] + Audio [alerta.mp3] [10 s] [Editar] [↑↓] [Quitar]
  2. [Video] [clip.webm]                                      [10 s] [Editar] [↑↓] [Quitar]
  3. [HTML/CSS/JS] [abrir editor/paquete]                     [10 s] [Editar] [↑↓] [Quitar]
  4. [URL externa] [https://ejemplo.com/overlay]               [10 s] [Editar] [↑↓] [Quitar]
  [Agregar acción] [Vista previa] [Guardar]
```

La lista debe incluir todos los comandos y eventos, no solo los que ya tienen configuración. Buscar y filtros ayudan a navegar listas largas; las recompensas se limitan a las conocidas para ese canal. Cada disparador puede tener varias acciones y cada acción combinar varios archivos, como una imagen con sonido o una secuencia de clips.

## Criterios de cierre

- Cada canal tiene una configuración independiente y un solo overlay asociado; el token vive en `overlay`, referencia directamente `user.id` y conserva su valor durante la migración.
- Un overlay sin ajustes explícitos se renderiza en 1920×1080.
- El broadcaster ve todos los comandos y eventos disponibles, configurados o no, y puede administrar sus acciones desde el panel.
- Cada disparador puede ejecutar varias acciones y cada acción puede usar varios recursos multimedia, HTML/CSS/JS o una URL externa.
- Los eventos de comandos, Twitch y recompensas configurados activan las acciones correspondientes por WebSocket.
- Los archivos respetan los formatos y cuotas acordados, y un canal no puede leer ni modificar los recursos de otro.
- Los cambios se aplican en overlays conectados y la URL/token existente continúa funcionando.
- La verificación y migraciones siguen las reglas generales de `docs/ROADMAP.md`.
