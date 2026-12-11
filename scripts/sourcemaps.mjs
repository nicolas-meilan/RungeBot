// Readable stack traces for the desktop app's errors in PostHog. `inject` gives the bundles (the server and the main
// process) a chunk ID that the PostHog SDK sends with each stack frame, and writes it into their source maps too; it
// needs no credentials. `upload` sends those source maps to PostHog under the release (rungebot + VERSION), with the
// personal API key of the release workflow (HOG_PERSONAL_API_KEY, scope error_tracking:write), HOG_PROJECT_ID, and
// HOG_HOST. dist-desktop.mjs runs `inject` when INJECT_SOURCEMAPS=1, before electron-builder packs the bundles;
// release.yml runs `upload` after the packages are built. Usage: node scripts/sourcemaps.mjs inject|upload
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** PostHog's command line (npm package `hog`), pinned so a release never runs an unreviewed version. */
const HOG = 'hog@1.2.1';
const RELEASE_NAME = 'rungebot';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join('apps', 'desktop', 'build');
/** The bundles with a source map: the preload script's map is inline and the panel's build ships none. */
const BUNDLES = ['server.js', 'main.js'].map((file) => path.join(buildDir, file));

const hog = (args) => {
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const result = spawnSync(npx, ['--yes', HOG, 'error-tracking', ...args], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const command = process.argv[2];
if (command === 'inject') {
  hog(['inject', ...BUNDLES]);
} else if (command === 'upload') {
  const version = process.env.VERSION?.trim();
  if (!version) throw new Error('Set VERSION (the release version, without the v).');
  for (const name of ['HOG_PERSONAL_API_KEY', 'HOG_PROJECT_ID']) {
    if (!process.env[name]?.trim()) throw new Error(`Set ${name} to upload the source maps.`);
  }
  hog(['upload', ...BUNDLES, '--release-name', RELEASE_NAME, '--release-version', version]);
} else {
  throw new Error('Usage: node scripts/sourcemaps.mjs inject|upload');
}
