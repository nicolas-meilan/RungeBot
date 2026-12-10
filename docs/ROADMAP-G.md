# Plan G: landing page

Objetivo: una página pública de RungeBot donde un streamer entiende en un minuto qué hace el bot, lo descarga para su sistema con un botón, encuentra la guía, y puede contactar o donar. Es la "home" a la que apuntan la app (Acerca de), el README y los releases. Va después del Plan E (necesita releases publicados) y antes del Plan H (medición), que suma la analítica de la landing y necesita su política de privacidad.

> G1 a G6 se hicieron en la rama `feat/desktop` junto con E (la app de escritorio necesitaba la landing para cerrarse) y entraron a `main` con el PR #11 el 10/12/2026, cuando salió el primer deploy. Los cambios siguientes van en una rama propia con su PR. Al terminar un paso: ✅, "Cómo quedó" y actualizar el estado del [ROADMAP](ROADMAP.md).

## Decisiones

| Tema | Decisión | Motivo |
|---|---|---|
| Dónde vive | Workspace nuevo `apps/landing` en el monorepo. Fuera de `tsc -b` (como `apps/web`), con su propio typecheck y build en `yarn verify`. | Comparte versión, logo, colores y textos con el panel; un cambio de la app y de su landing va en el mismo PR. |
| Tecnología | **Astro** (sitio estático, sin JS salvo donde haga falta: botón de descarga, selector de idioma) con **Tailwind v4** y los mismos tokens de color que el panel. | Una página de contenido no necesita React en el cliente; Astro genera HTML estático, rápido y bueno para SEO, y admite islas si algo lo pide. |
| Hosting | **GitHub Pages**, con deploy desde un workflow (`on: push` a `main` con cambios en `apps/landing/**`, más manual). Gratis. Alternativa equivalente: Cloudflare Pages. | Sin servidor ni costo; el repo ya está en GitHub. |
| Dominio | **`rungebot.app`** en la raíz (G5), con `rungebot.com` redirigiendo a él. DNS en Cloudflare. El panel web (F) irá en un subdominio. La página se arma con `base` configurable, así que mudarla no cambia código. | `.app` obliga a HTTPS, que Pages y el panel web necesitan igual; el `.com` evita que otro lo use. |
| Idiomas | Español e inglés: `/` en inglés y `/es/`, con el selector EN/ES visible. Una página en inglés manda al navegador que prefiere español a la misma página en español; nunca al revés, y la elección del selector manda (ver "Idioma del navegador"). | El público principal es hispanohablante, pero el proyecto y el README están en inglés; los buscadores rastrean en inglés y tienen que ver las dos versiones. |
| Descarga | El botón principal detecta el sistema (`navigator.userAgentData` / `userAgent`) y apunta al asset del **último release estable** (GitHub API desde el navegador, sin auth; si falla, link a la página de Releases). Debajo, "Otras descargas": portable, y Linux/macOS cuando existan. | La versión no se hardcodea; un release nuevo aparece solo. |
| Guía | La guía pública (`/docs` del panel) se publica en la landing (G6) con los mismos componentes del panel, prerenderizados a HTML e hidratados: `<base>/docs/` y `<base>/es/docs/`. | Ni el contenido ni cómo se ve se duplican; la guía ya tiene tests que corren cada ejemplo. |
| Donaciones | PayPal (internacional) y Mercado Pago **solo para Argentina**, aclarado en el texto. Mismos datos que `aboutInfo.ts` (una sola fuente si es práctico). | Mercado Pago no sirve fuera de Argentina. |
| Privacidad y términos | Páginas `/privacy` y `/terms` (y sus versiones en `/es/`) desde G1, enlazadas en el pie. Privacidad: qué guarda la app (todo local), qué no se manda a ningún lado, qué datos de Twitch usa y para qué; se actualiza en H con lo que se mida y en F con el panel web. Términos: uso bajo la licencia PolyForm Noncommercial, software "tal cual" sin garantía, responsabilidad del streamer por lo que configura (comandos, endpoints, IA) y por cumplir las reglas de Twitch, sin afiliación con Twitch. Redactados por nosotros, sin asesoría legal: revisarlos antes de cobrar algo o de lanzar el panel web. | La medición del Plan H la necesita, genera confianza para descargar un ejecutable sin firma, y Twitch pide URLs de privacidad y términos para una app pública. |
| Diseño | Mockup aprobado en la conversación del 10/12/2026 (publicado como artifact "RungeBot landing mockup"): paleta Midnight y logo del panel, Inter, hero con escena animada en HTML (panel, chat con el bot respondiendo, alerta del overlay) y aparición de secciones al scrollear (apagada con `prefers-reduced-motion`). Secciones: hero, funciones (comandos, eventos, listas, overlay, IA), "Lo que viene", "Tus datos", tres pasos, preguntas (dos columnas independientes, abrir una no estira la otra), CTA final de descarga, donaciones y pie. Sin sección de lista de releases. | El usuario lo revisó y pidió estos cambios sobre la primera versión. |
| Botones | El de descarga es grande y bien visible (arriba, en el header y en el CTA final) con versión, fecha y link a la portable debajo. Al lado, "Panel web" con borde animado y etiqueta "Próximamente" que lleva a "Lo que viene". Ubuntu y macOS aparecen como "Muy pronto" con el mismo estilo. | El panel web, Linux y macOS tienen que generar expectativa, no parecer deshabilitados. |
| IA | El texto dice que acepta cualquier servidor compatible con la API de OpenAI (LM Studio, Ollama, vLLM) corriendo en la compu, no la nube de OpenAI: hoy el cliente no manda clave (`aiApiKey` sigue pendiente). | No prometer algo que el bot no hace. |
| Tus datos | Dos tarjetas: escritorio (todo local, tokens AES-256 con la clave en `safeStorage`, backup diario con los últimos 7, clave de recuperación, export) y panel web, "Próximamente" (login con Twitch sin contraseñas, cifrado en reposo, solo el broadcaster y los mods habilitados, export para pasarse al escritorio). Si F cambia algo de esto, se actualiza la tarjeta. | Explicar la diferencia entre las dos formas de correr sin sonar a letra chica. |

## Pasos

### G1. Esqueleto y deploy ✅

- `apps/landing` con Astro + Tailwind, layout base (header con logo, idioma, link a GitHub; footer con licencia, contacto, privacidad y términos), página vacía en inglés y español, `/privacy` y `/terms` iniciales en los dos idiomas.
- Workflow `landing.yml`: build y deploy a GitHub Pages. `yarn dev:landing`, `yarn build:landing`; build y typecheck en `yarn verify`.
- **Hecho cuando**: la URL pública sirve la página en los dos idiomas y un push a `main` la vuelve a publicar.

**Cómo quedó**

- `apps/landing`: Astro 7 estático + Tailwind v4 (`@tailwindcss/vite`), Inter de `@fontsource`. i18n de Astro: `en` en `/`, `es` en `/es/`, sin redirección automática (link EN/ES en el header que lleva a la misma página en el otro idioma, `hreflang` y `x-default`). Textos en `src/i18n/en.ts` y `es.ts` con el tipo `Messages` (`types.ts`); `pageUrl` y `currentPage` en `src/i18n/index.ts`.
- Una sola fuente con el panel: el `@theme` Midnight pasó a `apps/web/src/styles/theme.css` (lo importan el panel y la landing) y los datos de contacto, repo, licencia y donaciones salen de `aboutInfo.ts` por el alias `@panel/about`. ESLint no deja que la landing importe otra cosa nuestra.
- `Base.astro` (head con canonical, alternates, favicon y sitemap), `Header`, `Footer` (privacidad, términos, contacto, licencia, GitHub, "no afiliado a Twitch"). Las páginas en `src/pages` y `src/pages/es` solo montan `components/pages/Home` y `TextPage` (privacidad y términos salen de secciones en los textos). Home provisoria: título, bajada y link al último release.
- Privacidad y términos: primera versión en los dos idiomas con lo que fija la tabla de Decisiones (incluye qué tablas guarda la app: sin mensajes del chat). Revisarlas en G2.
- `site` y `base` salen de `LANDING_SITE`/`LANDING_BASE` (por defecto `https://nicolas-meilan.github.io` y `/RungeBot`); el workflow los toma de `configure-pages`, así que con dominio propio no hay que tocar nada (G5 solo cambió los valores por defecto). `@astrojs/sitemap` genera `sitemap-index.xml`; `robots.txt` todavía sin la línea `Sitemap` (G2). Telemetría de Astro apagada en los scripts.
- `.github/workflows/landing.yml`: push a `main` con cambios en `apps/landing/**`, `theme.css`, `aboutInfo.ts` o el workflow, más manual; build (`configure-pages`, `yarn build:landing`, `upload-pages-artifact`) y deploy (`deploy-pages`). Pages está habilitado en el repo con `build_type=workflow`.
- Raíz: `yarn dev:landing`, `yarn build:landing`; `verify` suma `build:landing` y `typecheck` suma `astro check`. Los `.astro` no se lintean (sin `eslint-plugin-astro`); `astro check` los tipa.
- Primer deploy: al mergear el PR #11 a `main` (10/12/2026); el environment `github-pages` solo acepta la rama por defecto.

### G2. Contenido ✅ (falta la revisión del usuario)

- Pasar el mockup (ver "Diseño" en Decisiones) a componentes de Astro, con los textos en inglés y español.
- Hero: qué es (bot de chat + overlay para OBS, todo en tu compu, gratis), escena animada, botón de descarga (G3), "Panel web: Próximamente" y Ubuntu/macOS "Muy pronto", y link a la guía.
- Secciones: funciones (comandos, eventos, timers, listas, IA compatible con OpenAI, overlay con TTS) con maquetas en HTML del panel y del overlay (no capturas: se traducen, pesan poco y no se desactualizan), "Lo que viene" (panel web, Linux, macOS; link a darle estrella al repo), "Tus datos" (escritorio y panel web), "cómo empezar" en 3 pasos, FAQ (SmartScreen, compu prendida, es gratis, costo de la IA), CTA final, donaciones (PayPal; Mercado Pago solo Argentina), contacto.
- Textos completos de `/privacy` y `/terms`.
- Imágenes optimizadas (Astro `<Image>`), Open Graph y Twitter cards, favicon desde el logo, `sitemap.xml` y `robots.txt`.
- **Hecho cuando**: Lighthouse ≥ 95 en performance, accesibilidad, buenas prácticas y SEO en móvil, y el contenido revisado por el usuario.

**Cómo quedó**

- Home en `components/home/`: `Hero` (+ `HeroStage`, la escena del panel, el chat y la alerta), `Features`, `Upcoming`, `YourData` y `Closing` (tres pasos, preguntas en dos columnas independientes, CTA final y donaciones); piezas comunes `DownloadButton`, `SoonBadge` e `Icon`. Estilos del mockup en `styles/home.css` con los tokens de `theme.css` (declara el orden de capas de Tailwind porque puede cargar antes que `global.css`). Textos en `home.*` de `en.ts`/`es.ts`; los ejemplos de comandos y del chat, en español en los dos idiomas y con la sintaxis real de las plantillas.
- Idioma por ruta (sin el selector por JS del mockup). El header suma los links a las secciones (apuntan a la home desde privacidad y términos) y "Descargar"; se esconden en pantallas chicas.
- `scripts/home.ts`: aparición al scrollear, chat que escribe de a un mensaje, alerta que rota y "Copiar" del alias (solo si hay portapapeles). Sin JS todo se ve quieto; `prefers-reduced-motion` apaga las animaciones. El `.js` del `<html>` lo pone un script inline en el head; el hero no usa aparición, para no demorar el LCP.
- Descarga: por ahora `releases/latest` (`RELEASES_URL` en `src/links.ts`, con `data-download` en cada botón para G3). "Guía" apunta al README (`GUIDE_URL`) hasta G6.
- Ajustes al mockup: la IA no tiene "personalidad" configurable, así que dice "elegí el modelo y cuántos mensajes recuerda"; el panel web no muestra un dominio que no tenemos.
- Privacidad y términos completos: suman cómo borrar los datos, donaciones, edad mínima (la de Twitch) y contacto.
- SEO: logo con `<Image>` (webp 1x/2x), Open Graph y Twitter cards con `public/og.png` (1200×630, se regenera con `yarn workspace @runge-bot/landing og-image`, que renderiza `scripts/og-image.html` con Chrome o Edge headless), `robots.txt` generado con la línea `Sitemap` según `site` y `base`.
- Lighthouse móvil (10/12/2026, `astro preview`): home en y es 97/100/100/100, privacidad 98/100/100/100. Lo que queda en performance es el CSS bloqueante (fuentes y estilos).

### G3. Descarga según el sistema ✅ (falta la prueba en un celular con la página publicada)

- Script mínimo: lee `releases/latest` de la API de GitHub (con caché en `sessionStorage`), elige el asset según el sistema (`RungeBot-Setup-<v>.exe` en Windows; AppImage/deb y DMG cuando existan; si no hay para ese sistema, lo dice y ofrece Releases) y muestra versión y fecha. Sin JS o con error: link a Releases.
- Texto de ayuda junto al botón: qué hacer con el aviso de SmartScreen (y de Gatekeeper cuando haya macOS).
- **Hecho cuando**: tests del selector de asset (sistemas, release sin el asset, API caída) y prueba manual en Windows y un móvil.

**Cómo quedó**

- `scripts/download.ts` (lo llama `home.ts`): `detectPlatform` (`userAgentData` si está, si no `userAgent`; iPad que pide la versión de escritorio cuenta como celular por `maxTouchPoints`; ChromeOS es "desconocido"), `pickDownload` (Windows: setup con la portable aparte, o la portable sola; Linux: AppImage con el `.deb` aparte; macOS: DMG arm64, si no x64), `loadLatestRelease` (API de GitHub sin headers propios, así no hay preflight; caché de una hora en `sessionStorage`; un 404, un 403 por límite o un error de red dan `null` y no se cachean) y `applyDownloads`.
- Comportamiento: con release, todos los `[data-download]` (header, hero y CTA) apuntan al archivo, y debajo del botón aparece "Versión X · fecha (en el idioma de la página) · Portable · Todas las descargas". En Linux o macOS con su archivo, el botón cambia texto e ícono. Sin archivo para ese sistema, el botón sigue siendo el de Windows y la línea dice que todavía no hay versión para ese sistema. En el celular el link queda en Releases y la línea pide abrir la página en la PC. Sin JS, sin release o con la API caída: Releases y sin línea.
- Ayuda de SmartScreen debajo de cada botón grande (también sin JS), con link a la pregunta de las FAQ (`#faq-smartscreen`; `home.ts` abre el `<details>` del hash). Se esconde en el celular y cuando se descarga el archivo de otro sistema. Gatekeeper se suma cuando haya DMG.
- `links.ts` suma `LATEST_RELEASE_API_URL` (armada desde `ABOUT.repositoryUrl`). Textos en `home.download` de `en.ts`/`es.ts`.
- Tests en `tests/web/landing/download.test.ts` (proyecto `web`, happy-dom, GitHub mockeado con MSW y CORS).
- Prueba manual (10/12/2026, `astro preview` + Chrome headless con un release falso en la caché): Windows en y es, macOS sin DMG, Android y sin release (la API real da 404 porque todavía no hay releases: queda Releases). Falta probarlo en un celular de verdad cuando la página esté publicada. Lighthouse no se volvió a correr: el script es chico, no bloquea y corre después de la carga.

### G4. Links desde la app y el repo ✅ (falta publicar un release con esta versión)

- `aboutInfo.ts` suma `homeUrl`; la página Acerca de (panel y app) muestra "Sitio web"; la política de navegación de la ventana ya lo abre en el navegador del sistema. El menú Ayuda de la app suma "Sitio web de RungeBot".
- README (arriba de todo) y el cuerpo de los releases (plantilla en `release.yml` o en la descripción) enlazan la home.
- **Hecho cuando**: tests de Acerca de con el link; versión de la app con el link publicada en un release.

**Cómo quedó**

- `aboutInfo.ts` suma `homeUrl` (`https://nicolas-meilan.github.io/RungeBot/`). Acerca de (página y diálogo, en el navegador y en la app) muestra "Sitio web" primero, con `ExternalAnchor`: en la app lo abre la política de navegación en el navegador del sistema.
- App de escritorio: `HelpActions.openWebsite` y el ítem "Sitio web de RungeBot" en Ayuda (menú de la app y de la bandeja), antes de "Acerca de". El escritorio no puede importar `aboutInfo.ts` (ESLint), así que `HOME_URL` vive en `updates.ts` junto a `RELEASES_REPOSITORY`, y un test en `updates.test.ts` las compara con `ABOUT`.
- README: línea con el sitio arriba de todo.
- `release.yml` suma el job `notes`: al publicarse un release, pone "Download, guide, and help: RungeBot website" al principio de las notas (si el link ya está, no hace nada). Se prueba en el primer release real.
- Con el dominio propio (G5) todos pasaron a `https://rungebot.app/`.
- **Falta**: publicar un release con esta versión (la URL ya responde desde el merge del PR #11).

### G5. Dominio propio ✅

- Comprar el dominio, `CNAME` en Pages, HTTPS, redirección desde la URL de github.io, y actualizar `homeUrl`, README y metadatos.

**Cómo quedó**

- El usuario compró `rungebot.app` y `rungebot.com` en Cloudflare (10/12/2026). Los dos están verificados en GitHub (TXT `_github-pages-challenge-nicolas-meilan` en cada zona; no borrarlos).
- `rungebot.app`: los 4 `A` y 4 `AAAA` de GitHub Pages en `@` y `www` como `CNAME` a `nicolas-meilan.github.io`, todos en **DNS only** (con el proxy, GitHub no emite el certificado).
- `rungebot.com`: `A` en `@` y `www` a `192.0.2.1` en **Proxied**, y una Redirect Rule ("Redirect to a different domain") de los dos hostnames a `concat("https://rungebot.app", http.request.uri.path)`, 301, con la query. Probado: `rungebot.com/privacy` → `rungebot.app/privacy`.
- Pages del repo con `cname` `rungebot.app` y "Enforce HTTPS" activado (por `gh api`, sin archivo `CNAME`: el deploy es por Actions; el certificado salió aprobado en minutos). `configure-pages` le pasa al build `https://rungebot.app` y `/`, y la URL de github.io redirige al dominio.
- La URL del sitio pasó a `https://rungebot.app/` en `aboutInfo.ts` (`homeUrl`), `updates.ts` (`HOME_URL`), `release.yml`, el README y el test de Acerca de; `site.mjs` usa el dominio y `/` por defecto. `yarn build:landing` da canonical, Open Graph, `robots.txt` y sitemaps en `https://rungebot.app/`.
- Publicado con el merge del PR #11 (10/12/2026): `rungebot.app`, `/es/privacy/` y `/docs/start/` dan 200; `www.rungebot.app`, `rungebot.com` y la URL de github.io redirigen con 301 conservando la ruta.
- **Falta**: si se cargaron URLs de privacidad y términos en la Twitch Developer Console, pasarlas al dominio.

### G6. Guía en la landing ✅

- Publicar las páginas de `/docs` del panel como estáticas dentro de la landing (mismo contenido, sin duplicarlo), para que la guía se lea sin instalar nada y aparezca en buscadores.

**Cómo quedó**

- La guía del panel, tal cual: `apps/web/src/docs/site/` monta solo las rutas de `/docs` (`DocsLayout`, `DocsPageRoute`, `RecipeRoute`, sin lazy) en un router con `basepath` `<base>` (inglés) o `<base>/es` (español) y `trailingSlash: 'always'` (Pages sirve `<ruta>/index.html`). Las direcciones son `/RungeBot/docs/<página>/` y `/RungeBot/docs/recipes/<receta>/` (y `/es/...`), las mismas que en el panel, así que los links del contenido (`/docs/x#y`) no se reescriben. `<base>/docs/` redirige a "Primeros pasos".
- Variante "sitio público" por contexto (`DocsSiteProvider`/`useDocsSite` en `site.ts`): en el header, EN/ES (la misma página en el otro idioma), "Descargar" (la home de la landing; solo ícono en el celular) y el corazón (`#donate` de la home) en lugar del selector de idioma, "Ir al panel/Iniciar sesión" y el diálogo de donaciones; el logo lleva a la home. En el panel no cambia nada. `LOGO_URL` sale de `import.meta.env.BASE_URL` (`/` en el panel).
- `scripts/build-docs-site.mjs` (lo corre `yarn build:landing` después de `astro build`): build de Vite para el navegador y para Node con la config del panel (`base` `<base>/docs/`), prerender con `renderToString` de cada página y receta en los dos idiomas (58), head con título, descripción, canonical, `hreflang` y Open Graph, `sitemap-docs.xml` sumado a `sitemap-index.xml`, y un chequeo que falla si algún link de la guía no llega a un archivo (o a su `#sección`). `site` y `base` salen de `apps/landing/site.mjs`, que también lee `astro.config.mjs`.
- Hidratación: la página está completa sin JS (el índice del celular es un `<details>`, los links cargan páginas). El script carga con la primera señal del visitante (mouse, toque, tecla, foco o scroll), así no compite con el texto ni las fuentes; agrega "Copiar" y la navegación sin recargar. El idioma sale de la dirección (el i18n del panel cambia `<html lang>` al cargar); `prepareDocsSiteHydration` marca el router como hidratando (`router.ssr`, como el hydrate de TanStack) para que no agregue `Suspense` que el servidor no puso, y devuelve la ventana a donde estaba después de su primer render; `useScrollToHash` no mueve la página a la que se llegó.
- La landing enlaza la guía desde el header, el hero y el pie (`guideUrl` en `src/i18n/index.ts`). `astro dev` no la sirve: se ve con `yarn build:landing` + `astro preview`. `landing.yml` publica también con cambios en `apps/web/**`, `libs/contracts/**` o el script.
- Tests en `tests/web/docsSite.test.tsx`: rutas por página, receta e idioma; direcciones desde la base; prerender en español con la landing en lugar del panel; hidratación sin diferencias (prerender con el router de servidor) y navegación después. Prueba manual en Chrome con `astro preview`: sin errores en consola, el scroll no salta al hidratar, navegar arranca arriba y "atrás" vuelve a donde estaba, "Copiar" copia.
- Lighthouse móvil (10/12/2026, `astro preview`): `docs/start` 98/95/100/100, `es/docs/recipes/dice` 98/98/100/100, `es/docs/functions` 96/95/100/100. Lo que baja accesibilidad viene de los componentes del panel y también está en su `/docs`: links dentro del texto que se distinguen solo por el color, y los títulos de los pasos en `<h4>` debajo de un `<h2>`.

### Idioma del navegador ✅

- Pedido después de G6: la landing elige el idioma del navegador y, si no tiene ninguno, queda en inglés.

**Cómo quedó**

- `apps/landing/language.mjs` (con sus tipos en `language.d.mts`): `preferredLanguage` (la elección guardada; si no, el primer idioma de `navigator.languages` que sea `en` o `es`; si no, inglés) y `languageScript(spanishUrl)`, el script inline que va antes del `<title>` de cada página: en una página en inglés hace `location.replace` a la misma en español (con la query y el `#`), y en todas guarda en `localStorage` (`rungebot-site-language`) el idioma de un link con `data-site-language` cuando se toca. Solo el selector guarda; la redirección automática no.
- Nunca de español a inglés: un link a `/es/...` se respeta y los buscadores (que rastrean en inglés) ven las dos versiones. Sin JS o sin `localStorage`, decide el navegador o nada.
- Lo insertan `Base.astro` (landing) y `scripts/build-docs-site.mjs` (cada página de la guía); los selectores EN/ES de `Header.astro` y de `SiteActions` (guía publicada) llevan `data-site-language`. El panel no cambia.
- Tests en `tests/web/landing/language.test.ts` (la regla y el script: redirección con query y hash, nunca desde español, elección guardada, sin storage). Prueba en Chrome headless contra `astro preview` con el idioma emulado: `es-AR` va de `/`, `/privacy?ref=x#data` y `/docs/start/#install` a sus versiones en español sin sumar entradas al historial; tocar EN deja la landing y la guía en inglés aunque el navegador sea español, y tocar ES vuelve; `en-US` y `fr-FR` quedan en inglés; `pt-BR,es` va a español.

## Riesgos

- **Rate limit de la API de GitHub** (60 pedidos/hora por IP sin auth) en G3: la caché y el link de respaldo a Releases lo cubren.
- **La guía publicada depende de los componentes del panel**: si alguno pasa a usar el servidor, la sesión o `window` al renderizar, falla el prerender del build de la landing o el test de hidratación.
- **Maquetas desactualizadas** cuando cambia el panel: son HTML aproximado, no capturas; revisarlas si cambia mucho el aspecto del panel o lo que hace el bot.
- **Ejecutable sin firma**: la landing tiene que explicar el aviso de SmartScreen sin que parezca algo raro; la firma sigue siendo E8.
