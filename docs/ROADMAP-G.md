# Plan G: landing page

Objetivo: una página pública de RungeBot donde un streamer entiende en un minuto qué hace el bot, lo descarga para su sistema con un botón, encuentra la guía, y puede contactar o donar. Es la "home" a la que apuntan la app (Acerca de), el README y los releases. Va después del Plan E (necesita releases publicados) y antes del Plan H (medición), que suma la analítica de la landing y necesita su política de privacidad.

> Cada paso se hace en una conversación nueva y en la rama del plan (a definir al empezar, salida de `main` cuando entre `feat/desktop`). Al terminar un paso: ✅, "Cómo quedó" y actualizar el estado del [ROADMAP](ROADMAP.md).

## Decisiones

| Tema | Decisión | Motivo |
|---|---|---|
| Dónde vive | Workspace nuevo `apps/landing` en el monorepo. Fuera de `tsc -b` (como `apps/web`), con su propio typecheck y build en `yarn verify`. | Comparte versión, logo, colores y textos con el panel; un cambio de la app y de su landing va en el mismo PR. |
| Tecnología | **Astro** (sitio estático, sin JS salvo donde haga falta: botón de descarga, selector de idioma) con **Tailwind v4** y los mismos tokens de color que el panel. | Una página de contenido no necesita React en el cliente; Astro genera HTML estático, rápido y bueno para SEO, y admite islas si algo lo pide. |
| Hosting | **GitHub Pages**, con deploy desde un workflow (`on: push` a `main` con cambios en `apps/landing/**`, más manual). Gratis. Alternativa equivalente: Cloudflare Pages. | Sin servidor ni costo; el repo ya está en GitHub. |
| Dominio | Primero `nicolas-meilan.github.io/RungeBot` (gratis). Un dominio propio (por ejemplo `rungebot.app`, ~10-20 USD/año) queda como decisión del usuario; la página se arma con `base` configurable para mudarla sin cambios. | Lanzar sin gastar; el dominio se suma cuando valga la pena. |
| Idiomas | Español e inglés (`/` en inglés y `/es/`, o detección con link visible para cambiar). Mismo criterio que el panel. | El público principal es hispanohablante, pero el proyecto y el README están en inglés. |
| Descarga | El botón principal detecta el sistema (`navigator.userAgentData` / `userAgent`) y apunta al asset del **último release estable** (GitHub API desde el navegador, sin auth; si falla, link a la página de Releases). Debajo, "Otras descargas": portable, y Linux/macOS cuando existan. | La versión no se hardcodea; un release nuevo aparece solo. |
| Guía | La guía pública (`/docs` del panel) se enlaza; publicarla también en la landing (build estático de las mismas páginas) es un paso aparte y opcional (G6). | Evita duplicar el contenido; la guía ya tiene tests que corren cada ejemplo. |
| Donaciones | PayPal (internacional) y Mercado Pago **solo para Argentina**, aclarado en el texto. Mismos datos que `aboutInfo.ts` (una sola fuente si es práctico). | Mercado Pago no sirve fuera de Argentina. |
| Privacidad | Página `/privacy` desde G1, aunque todavía no haya analítica: dice qué guarda la app (todo local), qué no se manda a ningún lado, y se actualiza en H con lo que se mida. | La medición del Plan H la necesita, y genera confianza para descargar un ejecutable sin firma. |

## Pasos

### G1. Esqueleto y deploy

- `apps/landing` con Astro + Tailwind, layout base (header con logo, idioma, link a GitHub; footer con licencia, contacto y privacidad), página vacía en inglés y español, `/privacy` inicial.
- Workflow `landing.yml`: build y deploy a GitHub Pages. `yarn dev:landing`, `yarn build:landing`; build y typecheck en `yarn verify`.
- **Hecho cuando**: la URL pública sirve la página en los dos idiomas y un push a `main` la vuelve a publicar.

### G2. Contenido

- Hero: qué es (bot de chat + overlay para OBS, todo en tu compu, gratis), captura o GIF del panel y del overlay, botón de descarga (G3) y link a la guía.
- Secciones: funciones (comandos, eventos, timers, listas, IA, overlay con TTS), "cómo empezar" en 3 pasos (instalar, loguearse con Twitch, agregar el overlay en OBS), FAQ (aviso de SmartScreen, dónde quedan los datos, requisitos, es gratis, licencia no comercial), donaciones (PayPal; Mercado Pago solo Argentina), contacto.
- Imágenes optimizadas (Astro `<Image>`), Open Graph y Twitter cards, favicon desde el logo, `sitemap.xml` y `robots.txt`.
- **Hecho cuando**: Lighthouse ≥ 95 en performance, accesibilidad, buenas prácticas y SEO en móvil, y el contenido revisado por el usuario.

### G3. Descarga según el sistema

- Script mínimo: lee `releases/latest` de la API de GitHub (con caché en `sessionStorage`), elige el asset según el sistema (`RungeBot-Setup-<v>.exe` en Windows; AppImage/deb y DMG cuando existan; si no hay para ese sistema, lo dice y ofrece Releases) y muestra versión y fecha. Sin JS o con error: link a Releases.
- Texto de ayuda junto al botón: qué hacer con el aviso de SmartScreen (y de Gatekeeper cuando haya macOS).
- **Hecho cuando**: tests del selector de asset (sistemas, release sin el asset, API caída) y prueba manual en Windows y un móvil.

### G4. Links desde la app y el repo

- `aboutInfo.ts` suma `homeUrl`; la página Acerca de (panel y app) muestra "Sitio web"; la política de navegación de la ventana ya lo abre en el navegador del sistema. El menú Ayuda de la app suma "Sitio web de RungeBot".
- README (arriba de todo) y el cuerpo de los releases (plantilla en `release.yml` o en la descripción) enlazan la home.
- **Hecho cuando**: tests de Acerca de con el link; versión de la app con el link publicada en un release.

### G5. Dominio propio (opcional, decide el usuario)

- Comprar el dominio, `CNAME` en Pages, HTTPS, redirección desde la URL de github.io, y actualizar `homeUrl`, README y metadatos.

### G6. Guía en la landing (opcional)

- Publicar las páginas de `/docs` del panel como estáticas dentro de la landing (mismo contenido, sin duplicarlo), para que la guía se lea sin instalar nada y aparezca en buscadores.

## Riesgos

- **Rate limit de la API de GitHub** (60 pedidos/hora por IP sin auth) en G3: la caché y el link de respaldo a Releases lo cubren.
- **Capturas desactualizadas** cuando cambia el panel: tenerlas en una carpeta y anotarlas en el checklist de release.
- **Ejecutable sin firma**: la landing tiene que explicar el aviso de SmartScreen sin que parezca algo raro; la firma sigue siendo E8.
