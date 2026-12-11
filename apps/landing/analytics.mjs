// Cloudflare Web Analytics: counts the site's visits without cookies or IP addresses (the privacy policy says so).
// The build adds its script only with CLOUDFLARE_ANALYTICS_TOKEN (the public token of the site's beacon, which
// landing.yml takes from the repository variable): a local build or a fork counts nothing. It goes in the head of
// every page of the landing (Base.astro) and of its guide (scripts/build-docs-site.mjs).

/** The script that counts a visit, or nothing without a token. Fails the build on a token that is not one. */
export function analyticsScript(token = process.env.CLOUDFLARE_ANALYTICS_TOKEN) {
  const value = (token ?? '').trim();
  if (!value) return '';
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(value)) throw new Error('CLOUDFLARE_ANALYTICS_TOKEN is not a Cloudflare Web Analytics token.');
  return `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${value}"}'></script>`;
}
