// Where the site is served: GitHub Pages by default; a custom domain sets LANDING_SITE (and LANDING_BASE=/).
// Read by astro.config.mjs and by scripts/build-docs-site.mjs, which adds the documentation to the build.
export const LANDING_SITE = process.env.LANDING_SITE ?? 'https://nicolas-meilan.github.io';
export const LANDING_BASE = process.env.LANDING_BASE ?? '/RungeBot';
