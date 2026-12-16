// Bundles the desktop app's main process and preload script (apps/desktop/src) into apps/desktop/build, next to the
// server bundle of `yarn bundle:server`, and copies its static pages. The public Twitch app's client ID is written
// into the main process: PUBLIC_CLIENT_ID from the environment (the release build), or from the .env in the repository
// root (a development run). It is not a secret. So is the telemetry project's write-only key (TELEMETRY_KEY): without
// it, the app sends nothing. electron-updater (and builder-util-runtime) go inside main.js, so they
// are devDependencies of apps/desktop and electron-builder does not copy them again. It also writes the installer's
// license page (build/license.txt) from the landing's terms and privacy policy. Run it with `yarn build:desktop`.
import { cp, readFile, rm, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { writeInstallerLicense } from './installer-license.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktopDir = path.join(root, 'apps', 'desktop');
const outDir = path.join(desktopDir, 'build');

/** The Node and Chromium inside Electron 45. */
const NODE_TARGET = 'node24';
const CHROME_TARGET = 'chrome156';

/** A build variable of the environment, or of the repository's .env (only that line is read). */
const readBuildVariable = async (name) => {
  const fromEnv = process.env[name]?.trim();
  if (fromEnv) return fromEnv;
  const envFile = await readFile(path.join(root, '.env'), 'utf8').catch(() => '');
  const line = envFile.split(/\r?\n/).find((entry) => new RegExp(`^\\s*${name}\\s*=`).test(entry));
  return line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2') ?? '';
};

const serverBuilt = await stat(path.join(outDir, 'server.js')).then(() => true, () => false);
if (!serverBuilt) throw new Error('apps/desktop/build/server.js is missing: run yarn bundle:server first.');

const publicClientId = await readBuildVariable('PUBLIC_CLIENT_ID');
const telemetryKey = await readBuildVariable('TELEMETRY_KEY');
if (!publicClientId) {
  console.warn('PUBLIC_CLIENT_ID is not set (environment or .env): the app will not be able to start the server.');
}

await Promise.all([
  build({
    entryPoints: [path.join(desktopDir, 'src', 'main.ts')],
    outfile: path.join(outDir, 'main.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: NODE_TARGET,
    sourcemap: true,
    external: ['electron'],
    define: { __PUBLIC_CLIENT_ID__: JSON.stringify(publicClientId), __TELEMETRY_KEY__: JSON.stringify(telemetryKey) },
    logLevel: 'warning',
  }),
  build({
    // A sandboxed preload script can require only 'electron': everything else goes inside the bundle.
    entryPoints: [path.join(desktopDir, 'src', 'preload.ts')],
    outfile: path.join(outDir, 'preload.js'),
    bundle: true,
    platform: 'browser',
    format: 'cjs',
    target: CHROME_TARGET,
    // Every page of the window loads it again: minified and without a source map, the renderer takes less memory.
    minify: true,
    external: ['electron'],
    logLevel: 'warning',
  }),
]);

await rm(path.join(outDir, 'static'), { recursive: true, force: true });
await cp(path.join(desktopDir, 'static'), path.join(outDir, 'static'), { recursive: true });
// Use the full-size shared logo asset for windows, tray icons, and notifications.
const icons = spawnSync(process.execPath, [path.join(root, 'scripts', 'prepare-desktop-icons.mjs')], { cwd: root, stdio: 'inherit' });
if (icons.error) throw icons.error;
if (icons.status !== 0) process.exit(icons.status ?? 1);
await cp(path.join(desktopDir, 'build', 'icons', '256x256.png'), path.join(outDir, 'static', 'icon.png'));
await writeInstallerLicense(path.join(outDir, 'license.txt'));

const missing = [publicClientId ? '' : 'PUBLIC_CLIENT_ID', telemetryKey ? '' : 'TELEMETRY_KEY'].filter(Boolean);
console.log(`Bundled the desktop app into ${path.relative(root, outDir)}${missing.length ? ` (without ${missing.join(' and ')})` : ''}.`);
