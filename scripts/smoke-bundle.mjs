// Smoke test of the bundled server (`yarn bundle:server` first): copies apps/desktop/build outside the repository,
// runs server.js as a child process with plain Node and only the environment a parent would give it, waits for
// `ready`, checks the health endpoint, the panel, and the overlay page, stops it with `shutdown`, and checks that a
// new database was migrated. Exits with 1 and prints the server log on any failure. Run it with `yarn smoke:bundle`.
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'apps', 'desktop', 'build');
const START_TIMEOUT_MS = 60_000;
const STOP_TIMEOUT_MS = 15_000;

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const withTimeout = (promise, ms, what) => Promise.race([
  promise,
  new Promise((_, reject) => { setTimeout(() => reject(new Error(`Timed out waiting for ${what}.`)), ms).unref(); }),
]);

const check = (condition, message) => {
  if (!condition) throw new Error(message);
};

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'runge-bot-smoke-'));
const appDir = path.join(tempDir, 'app');
const dataDir = path.join(tempDir, 'data');
const logFile = path.join(dataDir, 'server.log');
let child;

try {
  await cp(buildDir, appDir, { recursive: true });
  // The native module goes next to the bundle, as in the packaged app (there it is rebuilt for Electron).
  await cp(path.join(root, 'node_modules', 'better-sqlite3'), path.join(appDir, 'node_modules', 'better-sqlite3'), { recursive: true });
  // The parent creates the data folder (Electron's userData already exists).
  await mkdir(dataDir);

  const port = await freePort();
  const messages = [];
  child = fork(path.join(appDir, 'server.js'), [], {
    cwd: tempDir,
    // Only what a parent would pass: no .env, nothing from the developer's shell but what Node needs to run.
    env: {
      PATH: process.env.PATH,
      SYSTEMROOT: process.env.SYSTEMROOT,
      DATA_DIR: dataDir,
      ASSETS_DIR: path.join(appDir, 'assets'),
      LOG_FILE: logFile,
      DISTRIBUTION: 'desktop',
      PUBLIC_CLIENT_ID: 'smoke-test-client-id',
      ENCRYPTION_KEY: randomBytes(32).toString('hex'),
      PORT: String(port),
    },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  const exited = new Promise((resolve) => { child.once('exit', (code) => resolve(code)); });
  const nextMessage = (type) => new Promise((resolve, reject) => {
    const onMessage = (message) => {
      messages.push(message);
      if (message.type === 'failed') reject(new Error(`The server failed to start (${message.reason}): ${message.message}`));
      if (message.type === type) {
        child.off('message', onMessage);
        resolve(message);
      }
    };
    child.on('message', onMessage);
    void exited.then((code) => reject(new Error(`The server exited with ${code} before sending ${type}.`)));
  });

  const ready = await withTimeout(nextMessage('ready'), START_TIMEOUT_MS, 'ready');
  console.log(`Ready at ${ready.url} with ${ready.channels.length} channels.`);
  const base = `http://localhost:${port}`;

  const health = await fetch(`${base}/health`);
  check(health.ok, `/health answered ${health.status}.`);
  check((await health.json()).status === 'ok', '/health did not answer ok.');

  for (const page of ['/', '/overlay-app/']) {
    const response = await fetch(`${base}${page}`);
    const body = await response.text();
    check(response.ok, `${page} answered ${response.status}.`);
    check((response.headers.get('content-type') ?? '').includes('text/html') && body.includes('<html'), `${page} is not an HTML page.`);
  }
  console.log('Health, panel, and overlay page answer.');

  const stopped = nextMessage('stopped');
  child.send({ type: 'shutdown' });
  await withTimeout(stopped, STOP_TIMEOUT_MS, 'stopped');
  const code = await withTimeout(exited, STOP_TIMEOUT_MS, 'the process to exit');
  check(code === 0, `The server exited with ${code}.`);

  // The repository's copy: loading the one in the temporary folder would lock it on Windows.
  const Database = createRequire(import.meta.url)('better-sqlite3');
  const db = new Database(path.join(dataDir, 'database.db'), { readonly: true });
  try {
    const migrations = db.prepare('SELECT name FROM kysely_migration ORDER BY name').all().map((row) => row.name);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
    check(migrations.length > 0, 'No migration ran.');
    check(['user', 'bot', 'chat_channel_settings', 'oauth_tokens'].every((table) => tables.includes(table)), 'The database is missing tables.');
    console.log(`Migrated a new database: ${migrations.at(-1)} (${migrations.length} migrations).`);
  } finally {
    db.close();
  }
  console.log('Smoke test of the bundled server passed.');
} catch (error) {
  console.error(`Smoke test of the bundled server failed: ${error instanceof Error ? error.message : error}`);
  const log = await readFile(logFile, 'utf8').catch(() => '(no log file)');
  console.error(`--- ${logFile} ---\n${log}`);
  child?.kill();
  process.exitCode = 1;
} finally {
  await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
}
