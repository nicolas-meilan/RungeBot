// Build and package the desktop app for the current platform. macOS produces both supported architectures.
// better-sqlite3 is not rebuilt for Electron: its prebuilt binaries are N-API, so the one for the target platform and
// architecture (prebuilds/<platform>-<arch>.node) loads in Electron's Node as is. With INJECT_SOURCEMAPS=1 (the
// release workflow) the bundles get their chunk IDs before they are packed (scripts/sourcemaps.mjs).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktop = '@runge-bot/desktop';
const modes = { '--setup': 'setup', '--portable': 'portable', '--all': 'all', '--store': 'store' };
if (process.argv.length > 3 || (process.argv[2] && !modes[process.argv[2]])) {
  throw new Error('Usage: yarn dist:desktop[:setup|:portable|:windows|:store]');
}
const mode = modes[process.argv[2]] ?? 'setup';
const yarn = process.platform === 'win32' ? 'yarn.cmd' : 'yarn';
const runNode = (file) => {
  const result = spawnSync(process.execPath, [file], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const run = (args) => {
  const command = process.platform === 'win32' ? process.env.ComSpec ?? 'cmd.exe' : yarn;
  const commandArgs = process.platform === 'win32'
    ? ['/d', '/s', '/c', [yarn, ...args].join(' ')]
    : args;
  const result = spawnSync(command, commandArgs, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const architectures = process.platform === 'darwin' ? ['arm64', 'x64'] : [process.arch];
const platform = process.platform;
const builderPlatform = { win32: 'win', darwin: 'mac', linux: 'linux' }[platform];
if (!builderPlatform) throw new Error(`Desktop packaging is not configured for ${platform}.`);
if (platform === 'win32' && architectures[0] !== 'x64') throw new Error('The Windows installer is x64 only.');
if (platform === 'linux' && architectures[0] !== 'x64') throw new Error('Linux packages are x64 only.');
if (mode !== 'setup' && platform !== 'win32') throw new Error('The portable and Store builds are Windows x64 only.');

run(['build:desktop']);
if (process.env.INJECT_SOURCEMAPS === '1') {
  const result = spawnSync(process.execPath, ['scripts/sourcemaps.mjs', 'inject'], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
runNode('scripts/prepare-desktop-icons.mjs');

// The Microsoft Store package (appx) goes to the Store only, unsigned: the Store signs it (see storePackage.ts).
const windowsTargets = { setup: ['nsis'], portable: ['portable'], all: ['nsis', 'portable'], store: ['appx'] }[mode];
for (const arch of architectures) {
  run([
    'workspace', desktop, 'exec', 'electron-builder',
    ...(platform === 'win32' ? ['--win', ...windowsTargets] : ['--' + builderPlatform]),
    '--' + arch,
    '--publish', 'never',
  ]);
}
