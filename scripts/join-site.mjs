// Puts the pages that open inside the overlay (apps/alerts, apps/giveaways) into the landing's build, so the whole website is
// published at once: GitHub Pages replaces everything on each deploy. Their addresses are saved in the alerts of every
// channel, so they never change. Run it after building the landing and the battles (`yarn build:site`).
import { cp, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(repo, 'apps/landing/dist');

/** Each folder of the site and where it comes from. */
const FOLDERS = {
  alert: join(repo, 'apps/alerts/alert'),
  clipviewer: join(repo, 'apps/alerts/clipviewer'),
  giveaways: join(repo, 'apps/giveaways/dist'),
};

if (!existsSync(join(site, 'index.html'))) throw new Error('Build the landing first (yarn build:landing).');
for (const [name, from] of Object.entries(FOLDERS)) {
  if (!existsSync(from) || !(await readdir(from)).length) throw new Error(`Nothing to publish at /${name}/: ${from} is missing or empty.`);
  // The landing empties its folder on every build, so whatever is already there is its own.
  if (existsSync(join(site, name))) throw new Error(`The landing has a /${name}/ of its own.`);
  await cp(from, join(site, name), { recursive: true });
}
console.log(`Added to the site: ${Object.keys(FOLDERS).map((name) => `/${name}/`).join(', ')}.`);
