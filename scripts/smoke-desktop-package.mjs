// Smoke test of the packaged desktop app (`yarn dist:desktop` first): starts the unpacked program from
// apps/desktop/release hidden in the tray, with a new temporary user data folder, waits for its server on port 6789,
// checks the health endpoint (and the version, when given), the panel, and the overlay page, then ends the app.
// Exits with 1 and prints the server log on any failure. Usage: node scripts/smoke-desktop-package.mjs [version]
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const releaseDir = path.join(root, 'apps', 'desktop', 'release');
const BASE_URL = 'http://127.0.0.1:6789';
const START_TIMEOUT_MS = 60_000;
const expectedVersion = process.argv[2];

const executables = {
  win32: path.join(releaseDir, 'win-unpacked', 'RungeBot.exe'),
  linux: path.join(releaseDir, 'linux-unpacked', 'rungebot'),
};
const executable = executables[process.platform];
if (!executable) throw new Error(`No packaged app to smoke test on ${process.platform}.`);

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const get = async (urlPath) => {
  const response = await fetch(BASE_URL + urlPath, { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`${urlPath} answered ${response.status}.`);
  return response;
};

const userData = await mkdtemp(path.join(os.tmpdir(), 'rungebot-package-'));
const app = spawn(executable, [`--user-data-dir=${userData}`, '--hidden'], { stdio: 'ignore' });
let exited = false;
app.once('exit', () => { exited = true; });

/** Ends the app and every process it started (the server's utility process too). */
const stopApp = () => {
  if (exited) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  else app.kill('SIGKILL');
};

try {
  let health;
  for (const started = Date.now(); !health; await sleep(1000)) {
    if (exited) throw new Error('The packaged app exited before its server answered.');
    if (Date.now() - started > START_TIMEOUT_MS) throw new Error('The packaged app did not answer /health in time.');
    health = await get('/health').then((response) => response.json(), () => undefined);
  }
  if (health.status !== 'ok') throw new Error(`/health answered ${JSON.stringify(health)}.`);
  if (expectedVersion && health.version !== expectedVersion) {
    throw new Error(`The packaged app reports version ${health.version}, expected ${expectedVersion}.`);
  }
  await get('/');
  await get('/overlay-app/');
  console.log(`Packaged app ${health.version} is up: /health, the panel, and the overlay page answer.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  const log = await readFile(path.join(userData, 'logs', 'server.log'), 'utf8').catch(() => '(no server log)');
  console.error(log);
  process.exitCode = 1;
} finally {
  stopApp();
  // The killed processes may hold the folder for a moment.
  await sleep(1000);
  await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => undefined);
}
