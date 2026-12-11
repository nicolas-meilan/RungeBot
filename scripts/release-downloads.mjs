// yarn downloads [--repo owner/name] [--json]: how many times each file of each GitHub release was downloaded, and the
// totals by kind (Windows installer, portable, macOS, Linux, and the update file the installed apps read at start).
// GitHub gives only the running count of each file, without dates or origin: compare two runs to see a period.
// Public API, no credentials; GITHUB_TOKEN, when set, only raises the rate limit.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** What a release file is, from electron-builder's artifact names (apps/desktop/package.json). */
export const assetKind = (name) => {
  if (/^RungeBot-Setup-.*\.exe$/i.test(name)) return 'windows-setup';
  if (/^RungeBot-Portable-.*\.exe$/i.test(name)) return 'windows-portable';
  if (/\.dmg$/i.test(name)) return 'macos';
  if (/\.AppImage$/i.test(name)) return 'linux-appimage';
  if (/\.deb$/i.test(name)) return 'linux-deb';
  // Every installed app reads its platform's update file at start: a rough count of starts of installed copies.
  if (/^latest(-[a-z]+)?\.yml$/i.test(name)) return 'update-check';
  if (/\.blockmap$/i.test(name)) return 'update-download';
  if (/^SHA256SUMS/i.test(name)) return 'checksums';
  return 'other';
};

/** The downloads of every release (newest first, as GitHub lists them) and the totals by kind. */
export const summarizeDownloads = (releases) => {
  const totals = {};
  const rows = releases.map((release) => ({
    tag: release.tag_name,
    publishedAt: release.published_at,
    prerelease: !!release.prerelease,
    assets: (release.assets ?? []).map((asset) => {
      const kind = assetKind(asset.name);
      totals[kind] = (totals[kind] ?? 0) + asset.download_count;
      return { name: asset.name, kind, downloads: asset.download_count };
    }),
  }));
  return { releases: rows, totals };
};

const readRepository = async () => {
  const root = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const match = /github\.com\/([^/]+\/[^/.]+)/.exec(String(root.repository ?? ''));
  if (!match) throw new Error('package.json has no GitHub repository: pass --repo owner/name.');
  return match[1];
};

/** Every release of the repository, page by page. */
const fetchReleases = async (repository) => {
  const releases = [];
  for (let page = 1; ; page += 1) {
    const response = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'rungebot-release-downloads',
        ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
      },
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for the releases of ${repository}.`);
    const batch = await response.json();
    releases.push(...batch);
    if (batch.length < 100) return releases;
  }
};

const main = async () => {
  const args = process.argv.slice(2);
  const repoIndex = args.indexOf('--repo');
  const repository = repoIndex >= 0 ? args[repoIndex + 1] : await readRepository();
  if (!repository || !/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('Usage: yarn downloads [--repo owner/name] [--json]');
  const summary = summarizeDownloads(await fetchReleases(repository));
  if (args.includes('--json')) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }
  for (const release of summary.releases) {
    console.log(`${release.tag}${release.prerelease ? ' (pre-release)' : ''} · ${release.publishedAt?.slice(0, 10) ?? 'draft'}`);
    for (const asset of release.assets) console.log(`  ${String(asset.downloads).padStart(7)}  ${asset.name}  [${asset.kind}]`);
  }
  console.log('\nTotals by kind:');
  for (const [kind, count] of Object.entries(summary.totals).sort(([, a], [, b]) => b - a)) console.log(`  ${String(count).padStart(7)}  ${kind}`);
};

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
