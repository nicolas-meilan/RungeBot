// Renders the share images (1200x630) with a local Chrome or Edge, headless: scripts/og-image.html to public/og.png, and
// scripts/og-guide.html to public/og/<page>-<language>.jpg, one for each main page of the guide with its own picture.
// Run it when the text or the look of one changes; they are committed. With names it renders only those (og, music-es...).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

const browser = BROWSERS.find((path) => path && existsSync(path));
if (!browser) {
  console.error('No Chrome or Edge found: set CHROME_PATH.');
  process.exit(1);
}

const file = (path) => fileURLToPath(new URL(path, import.meta.url));

const shoot = (source, output) => {
  execFileSync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--window-size=1200,630',
    '--allow-file-access-from-files',
    `--screenshot=${output}`,
    pathToFileURL(source).href,
  ], { stdio: 'inherit' });
  console.log(`Wrote ${output}`);
};

const FREE = { en: 'Free Twitch bot', es: 'Bot de Twitch gratis' };

// scripts/build-docs-site.mjs uses the image of a page when its file exists, and og.png otherwise.
const GUIDE = {
  'commands-en': { title: 'Twitch commands', shine: 'ready to use.', picture: 'command-presets-en.webp' },
  'commands-es': { title: 'Comandos de Twitch', shine: 'listos para usar.', picture: 'command-presets.webp' },
  'overlay-en': { title: 'Twitch alerts', shine: 'for OBS, with voice.', picture: 'alert-preview-en.webp' },
  'overlay-es': { title: 'Alertas de Twitch', shine: 'para OBS, con voz.', picture: 'alert-preview.webp' },
  'music-en': { title: 'Your chat', shine: 'picks the music.', picture: 'music-panel-en.webp' },
  'music-es': { title: 'Tu chat', shine: 'elige la música.', picture: 'music-panel.webp' },
  'giveaways-en': { title: 'Your chat', shine: 'fights for the prize.', picture: 'giveaway-fight-en.webp' },
  'giveaways-es': { title: 'Tu chat', shine: 'pelea por el premio.', picture: 'giveaway-fight.webp' },
};

const names = process.argv.slice(2);
const wanted = (name) => names.length === 0 || names.includes(name);

if (wanted('og')) shoot(file('og-image.html'), file('../public/og.png'));

const template = readFileSync(file('og-guide.html'), 'utf8');
const filled = file('og-guide.tmp.html');
try {
  for (const [name, texts] of Object.entries(GUIDE).filter(([name]) => wanted(name))) {
    const values = { ...texts, pill: FREE[name.slice(-2)] };
    writeFileSync(filled, template.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key]));
    shoot(filled, file(`../public/og/${name}.jpg`));
  }
} finally {
  rmSync(filled, { force: true });
}
