// Renders scripts/og-image.html to public/og.png (1200x630) with a local Chrome or Edge, headless.
// Run it when the image's text or look changes; the PNG is committed.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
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

const page = pathToFileURL(fileURLToPath(new URL('og-image.html', import.meta.url))).href;
const output = fileURLToPath(new URL('../public/og.png', import.meta.url));

execFileSync(browser, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--force-device-scale-factor=1',
  '--window-size=1200,630',
  '--allow-file-access-from-files',
  `--screenshot=${output}`,
  page,
], { stdio: 'inherit' });
console.log(`Wrote ${output}`);
