// Bundles the embedded server (apps/server/dist/embedded.js, from `yarn build`) into apps/desktop/build/server.js,
// a single CommonJS file for the Node that Electron ships, and copies the files it serves (data/, the panel and
// overlay builds) to apps/desktop/build/assets with the repository layout (ASSETS_DIR). Run it with `yarn bundle:server`.
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'apps', 'desktop', 'build');

/** The Node version inside the Electron the desktop app uses (Electron 45: Node 24). */
const NODE_TARGET = 'node24';

const EXTERNAL = [
  // Native module: it ships next to the bundle, rebuilt for Electron.
  'better-sqlite3',
  // Native too: it draws the picture of a stream.
  '@napi-rs/canvas',
  // Optional packages that Nest, ws, and others load only when installed. None is.
  '@nestjs/microservices',
  '@nestjs/microservices/*',
  '@nestjs/websockets',
  '@nestjs/websockets/*',
  'class-validator',
  'class-transformer',
  'bufferutil',
  'utf-8-validate',
];

/** The files the server reads at runtime through getAssetPath(), relative to the repository root. */
const ASSETS = [
  'data',
  path.join('apps', 'web', 'dist'),
  path.join('apps', 'overlay', 'dist'),
  // The font of the picture of a stream.
  ...['latin', 'latin-ext'].flatMap((subset) => [400, 600, 700, 800].map((weight) => (
    path.join('node_modules', '@fontsource', 'inter', 'files', `inter-${subset}-${weight}-normal.woff2`)
  ))),
];

const requireBuilt = async (relative, command) => {
  const exists = await stat(path.join(root, relative)).then(() => true, () => false);
  if (!exists) throw new Error(`${relative} is missing: run ${command} first.`);
};

await requireBuilt(path.join('apps', 'server', 'dist', 'embedded.js'), 'yarn build');
await requireBuilt(path.join('apps', 'web', 'dist', 'index.html'), 'yarn build:web');
await requireBuilt(path.join('apps', 'overlay', 'dist', 'index.html'), 'yarn build:overlay');

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const result = await build({
  entryPoints: [path.join(root, 'apps', 'server', 'dist', 'embedded.js')],
  outfile: path.join(outDir, 'server.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: NODE_TARGET,
  sourcemap: true,
  // Node keeps the source in memory while the bot runs: minified, the server takes about 10 MB less.
  minify: true,
  external: EXTERNAL,
  // Nest and its dependencies read class names (dependency injection, logs): keep them.
  keepNames: true,
  logLevel: 'warning',
  metafile: true,
});

for (const asset of ASSETS) {
  await cp(path.join(root, asset), path.join(outDir, 'assets', asset), { recursive: true });
}

const bytes = Object.values(result.metafile.outputs).reduce((total, output) => total + output.bytes, 0);
console.log(`Bundled the server into ${path.relative(root, outDir)} (${(bytes / 1024 / 1024).toFixed(1)} MB with its source map).`);
