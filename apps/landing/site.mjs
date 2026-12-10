// Where the site is served: rungebot.app (GitHub Pages with a custom domain) at the root by default. The landing
// workflow passes what Pages reports; another host (github.io/RungeBot, say) sets LANDING_SITE and LANDING_BASE.
// Read by astro.config.mjs and by scripts/build-docs-site.mjs, which adds the documentation to the build.
export const LANDING_SITE = process.env.LANDING_SITE ?? 'https://rungebot.app';
export const LANDING_BASE = process.env.LANDING_BASE ?? '/';
