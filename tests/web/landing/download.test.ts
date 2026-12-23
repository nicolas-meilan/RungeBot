import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyDownloads,
  detectPlatform,
  loadLatestRelease,
  parseRelease,
  pickDownload,
  RELEASE_CACHE_KEY,
  type LatestRelease,
} from '../../../apps/landing/src/scripts/download';
import { network } from '../helpers';

const API_URL = 'https://api.github.com/repos/nicolas-meilan/RungeBot/releases/latest';
const DOWNLOAD = 'https://github.com/nicolas-meilan/RungeBot/releases/download/v1.4.0/';
const PAGE_URL = 'https://github.com/nicolas-meilan/RungeBot/releases/tag/v1.4.0';

const asset = (name: string) => ({ name, url: DOWNLOAD + name });
const release = (...names: string[]): LatestRelease => ({
  version: '1.4.0',
  publishedAt: '2026-12-08T15:00:00Z',
  pageUrl: PAGE_URL,
  assets: names.map(asset),
});
const WINDOWS_ONLY = release('RungeBot-Setup-1.4.0.exe', 'RungeBot-Setup-1.4.0.exe.blockmap', 'RungeBot-Portable-1.4.0.exe', 'latest.yml');
const EVERY_SYSTEM = release(
  'RungeBot-Setup-1.4.0.exe',
  'RungeBot-Portable-1.4.0.exe',
  'RungeBot-1.4.0.AppImage',
  'rungebot_1.4.0_amd64.deb',
  'RungeBot-1.4.0-x64.dmg',
  'RungeBot-1.4.0-arm64.dmg',
);

const githubJson = (value: LatestRelease) => ({
  tag_name: `v${value.version}`,
  published_at: value.publishedAt,
  html_url: value.pageUrl,
  prerelease: false,
  assets: value.assets.map(({ name, url }) => ({ name, browser_download_url: url, size: 1 })),
});

/** GitHub's API as the browser sees it: CORS open to any origin (happy-dom sends a preflight first). */
const CORS = { 'Access-Control-Allow-Origin': '*' };
const mockGitHub = (answer: () => Response, options?: { once: boolean }) => network.use(
  http.options(API_URL, () => new HttpResponse(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET' } }), options),
  http.get(API_URL, () => {
    const response = answer();
    if (response.type !== 'error') response.headers.set('Access-Control-Allow-Origin', '*');
    return response;
  }, options),
);

describe('detectPlatform', () => {
  it.each([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36', 'windows'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 'mac'],
    ['Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'linux'],
    ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36', 'mobile'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', 'mobile'],
    ['Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36', 'unknown'],
    ['SomeBot/1.0', 'unknown'],
  ])('reads the user agent %s', (userAgent, platform) => {
    expect(detectPlatform({ userAgent })).toBe(platform);
  });

  it('takes an iPad asking for the desktop page as mobile', () => {
    const userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    expect(detectPlatform({ userAgent, maxTouchPoints: 5 })).toBe('mobile');
  });

  it('prefers userAgentData when the browser has it', () => {
    const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
    expect(detectPlatform({ userAgent, userAgentData: { platform: 'macOS', mobile: false } })).toBe('mac');
    expect(detectPlatform({ userAgent, userAgentData: { platform: 'Linux', mobile: false } })).toBe('linux');
    expect(detectPlatform({ userAgent, userAgentData: { platform: 'Android', mobile: true } })).toBe('mobile');
    expect(detectPlatform({ userAgent, userAgentData: { platform: 'Chrome OS', mobile: false } })).toBe('unknown');
  });
});

describe('pickDownload', () => {
  it('gives Windows the installer, with the portable as the alternate', () => {
    expect(pickDownload(WINDOWS_ONLY, 'windows')).toEqual({
      platform: 'windows',
      url: `${DOWNLOAD}RungeBot-Setup-1.4.0.exe`,
      alternate: { kind: 'portable', url: `${DOWNLOAD}RungeBot-Portable-1.4.0.exe` },
    });
  });

  it('falls back to the portable when the release has no installer', () => {
    expect(pickDownload(release('RungeBot-Portable-1.4.0.exe'), 'windows')).toEqual({
      platform: 'windows',
      url: `${DOWNLOAD}RungeBot-Portable-1.4.0.exe`,
    });
  });

  it('gives Linux the .deb with the AppImage, and the Mac the Apple Silicon DMG', () => {
    expect(pickDownload(EVERY_SYSTEM, 'linux')).toEqual({
      platform: 'linux',
      url: `${DOWNLOAD}rungebot_1.4.0_amd64.deb`,
      alternate: { kind: 'appImage', url: `${DOWNLOAD}RungeBot-1.4.0.AppImage` },
    });
    expect(pickDownload(release('RungeBot-1.4.0.AppImage'), 'linux')).toEqual({ platform: 'linux', url: `${DOWNLOAD}RungeBot-1.4.0.AppImage` });
    expect(pickDownload(EVERY_SYSTEM, 'mac')).toEqual({ platform: 'mac', url: `${DOWNLOAD}RungeBot-1.4.0-arm64.dmg` });
    expect(pickDownload(release('RungeBot-1.4.0-x64.dmg'), 'mac')).toEqual({ platform: 'mac', url: `${DOWNLOAD}RungeBot-1.4.0-x64.dmg` });
  });

  it('gives nothing when the release has no file for the system, or for phones', () => {
    expect(pickDownload(WINDOWS_ONLY, 'linux')).toBeNull();
    expect(pickDownload(WINDOWS_ONLY, 'mac')).toBeNull();
    expect(pickDownload(EVERY_SYSTEM, 'mobile')).toBeNull();
    expect(pickDownload(EVERY_SYSTEM, 'unknown')).toBeNull();
  });
});

describe('parseRelease', () => {
  it('keeps the version without the v, the date, the page, and the assets', () => {
    expect(parseRelease(githubJson(WINDOWS_ONLY))).toEqual(WINDOWS_ONLY);
  });

  it('rejects anything that is not a release', () => {
    expect(parseRelease(null)).toBeNull();
    expect(parseRelease({ message: 'Not Found' })).toBeNull();
  });
});

describe('loadLatestRelease', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => sessionStorage.clear());

  it('asks GitHub and caches the answer for an hour', async () => {
    let requests = 0;
    mockGitHub(() => {
      requests += 1;
      return HttpResponse.json(githubJson(WINDOWS_ONLY));
    });

    expect(await loadLatestRelease(API_URL, 1_000)).toEqual(WINDOWS_ONLY);
    expect(await loadLatestRelease(API_URL, 1_000 + 59 * 60_000)).toEqual(WINDOWS_ONLY);
    expect(requests).toBe(1);

    expect(await loadLatestRelease(API_URL, 1_000 + 61 * 60_000)).toEqual(WINDOWS_ONLY);
    expect(requests).toBe(2);
  });

  it('gives null without caching when there is no release or GitHub fails', async () => {
    mockGitHub(() => HttpResponse.json({ message: 'Not Found' }, { status: 404 }), { once: true });
    expect(await loadLatestRelease(API_URL)).toBeNull();

    mockGitHub(() => HttpResponse.json({ message: 'API rate limit exceeded' }, { status: 403 }), { once: true });
    expect(await loadLatestRelease(API_URL)).toBeNull();

    mockGitHub(() => HttpResponse.error(), { once: true });
    expect(await loadLatestRelease(API_URL)).toBeNull();

    expect(sessionStorage.getItem(RELEASE_CACHE_KEY)).toBeNull();
  });

  it('asks again when the cache is broken', async () => {
    sessionStorage.setItem(RELEASE_CACHE_KEY, '{not json');
    mockGitHub(() => HttpResponse.json(githubJson(WINDOWS_ONLY)));
    expect(await loadLatestRelease(API_URL)).toEqual(WINDOWS_ONLY);
  });
});

describe('applyDownloads', () => {
  const RELEASES_URL = 'https://github.com/nicolas-meilan/RungeBot/releases/latest';

  const renderPage = () => {
    document.body.innerHTML = `
      <a id="header" href="${RELEASES_URL}" data-download>Download</a>
      <div>
        <a id="button" href="${RELEASES_URL}" data-download data-download-button data-label-mac="Download for macOS" data-label-linux="Download for Linux" data-requirements-linux="Ubuntu / Debian · .deb · 64-bit">
          <span data-download-icon="windows"></span>
          <span data-download-icon="mac" hidden></span>
          <span data-download-icon="linux" hidden></span>
          <span data-download-label>Download for Windows</span><small data-download-requirements data-store-requirements="Microsoft Store · Windows 10 / 11">Windows 10 / 11</small>
        </a>
        <p id="meta" hidden data-download-meta data-version="Version {version} · {date}" data-portable="Portable" data-installer="Installer (.exe)"
          data-app-image="AppImage (other distributions)" data-all="All downloads" data-unsupported="No version for {system} yet." data-mobile="Open this on your PC."></p>
        <p id="hint" data-download-hint="windows">Windows may warn you.</p>
      </div>`;
    const get = (id: string) => document.getElementById(id) as HTMLElement;
    return { header: get('header') as HTMLAnchorElement, button: get('button') as HTMLAnchorElement, meta: get('meta'), hint: get('hint') };
  };
  const shownIcon = (button: HTMLElement) =>
    [...button.querySelectorAll<HTMLElement>('[data-download-icon]')].filter((icon) => !icon.hidden).map((icon) => icon.dataset.downloadIcon);
  const links = (meta: HTMLElement) => [...meta.querySelectorAll('a')].map((link) => [link.textContent, link.href]);

  it('points every link at the Windows installer and shows the version, the portable, and all downloads', () => {
    const page = renderPage();
    applyDownloads(document, WINDOWS_ONLY, 'windows', 'en');

    expect(page.header.href).toBe(`${DOWNLOAD}RungeBot-Setup-1.4.0.exe`);
    expect(page.button.href).toBe(`${DOWNLOAD}RungeBot-Setup-1.4.0.exe`);
    expect(page.meta.hidden).toBe(false);
    expect(page.meta.textContent).toBe('Version 1.4.0 · Dec 8, 2026 · Portable · All downloads');
    expect(links(page.meta)).toEqual([['Portable', `${DOWNLOAD}RungeBot-Portable-1.4.0.exe`], ['All downloads', PAGE_URL]]);
    expect(page.button.querySelector('[data-download-label]')?.textContent).toBe('Download for Windows');
    expect(page.hint.hidden).toBe(false);
  });

  it('writes the date in the page language', () => {
    const page = renderPage();
    applyDownloads(document, WINDOWS_ONLY, 'windows', 'es');
    expect(page.meta.textContent).toMatch(/^Version 1\.4\.0 · 8 dic 2026/);
  });

  it('switches label and icon when the release has a file for Linux', () => {
    const page = renderPage();
    applyDownloads(document, EVERY_SYSTEM, 'linux', 'en');

    expect(page.button.href).toBe(`${DOWNLOAD}rungebot_1.4.0_amd64.deb`);
    expect(page.button.querySelector('[data-download-label]')?.textContent).toBe('Download for Linux');
    expect(page.button.querySelector('[data-download-requirements]')?.textContent).toBe('Ubuntu / Debian · .deb · 64-bit');
    expect(shownIcon(page.button)).toEqual(['linux']);
    expect(links(page.meta)[0]).toEqual(['AppImage (other distributions)', `${DOWNLOAD}RungeBot-1.4.0.AppImage`]);
    expect(page.hint.hidden).toBe(true);
  });

  it('keeps the Windows download on a Mac without a DMG, and says so', () => {
    const page = renderPage();
    applyDownloads(document, WINDOWS_ONLY, 'mac', 'en');

    expect(page.button.href).toBe(`${DOWNLOAD}RungeBot-Setup-1.4.0.exe`);
    expect(page.button.querySelector('[data-download-label]')?.textContent).toBe('Download for Windows');
    expect(shownIcon(page.button)).toEqual(['windows']);
    expect(page.meta.textContent).toMatch(/^No version for macOS yet\. Version 1\.4\.0 · /);
  });

  it('leaves the Releases page on a phone and asks to open the page on a PC', () => {
    const page = renderPage();
    applyDownloads(document, WINDOWS_ONLY, 'mobile', 'en');

    expect(page.button.href).toBe(RELEASES_URL);
    expect(page.header.href).toBe(RELEASES_URL);
    expect(page.meta.textContent).toBe('Open this on your PC.');
    expect(page.hint.hidden).toBe(true);
  });

  it('leaves the Releases page and no version line when there is no release', () => {
    const page = renderPage();
    applyDownloads(document, null, 'windows', 'en');

    expect(page.button.href).toBe(RELEASES_URL);
    expect(page.header.href).toBe(RELEASES_URL);
    expect(page.meta.hidden).toBe(true);
  });

  describe('with the Microsoft Store', () => {
    const STORE_URL = 'https://apps.microsoft.com/detail/9NTEST000000';

    it('opens the Store on Windows and offers GitHub\'s installer and portable below', () => {
      const page = renderPage();
      applyDownloads(document, WINDOWS_ONLY, 'windows', 'en', STORE_URL);

      expect(page.header.href).toBe(STORE_URL);
      expect(page.button.href).toBe(STORE_URL);
      expect(page.button.querySelector('[data-download-requirements]')?.textContent).toBe('Microsoft Store · Windows 10 / 11');
      expect(page.meta.textContent).toBe('Version 1.4.0 · Dec 8, 2026 · Installer (.exe) · Portable · All downloads');
      expect(links(page.meta)).toEqual([
        ['Installer (.exe)', `${DOWNLOAD}RungeBot-Setup-1.4.0.exe`],
        ['Portable', `${DOWNLOAD}RungeBot-Portable-1.4.0.exe`],
        ['All downloads', PAGE_URL],
      ]);
    });

    it('opens the Store on Windows also when GitHub does not answer', () => {
      const page = renderPage();
      applyDownloads(document, null, 'windows', 'en', STORE_URL);
      expect(page.button.href).toBe(STORE_URL);
      expect(page.meta.hidden).toBe(true);
    });

    it('names the portable as such when the release has no installer', () => {
      const page = renderPage();
      applyDownloads(document, release('RungeBot-Portable-1.4.0.exe'), 'windows', 'en', STORE_URL);
      expect(links(page.meta)[0]).toEqual(['Portable', `${DOWNLOAD}RungeBot-Portable-1.4.0.exe`]);
    });

    it('leaves other systems and phones as they were', () => {
      const linux = renderPage();
      applyDownloads(document, EVERY_SYSTEM, 'linux', 'en', STORE_URL);
      expect(linux.button.href).toBe(`${DOWNLOAD}rungebot_1.4.0_amd64.deb`);

      const mac = renderPage();
      applyDownloads(document, WINDOWS_ONLY, 'mac', 'en', STORE_URL);
      expect(mac.button.href).toBe(`${DOWNLOAD}RungeBot-Setup-1.4.0.exe`);
      expect(mac.button.querySelector('[data-download-requirements]')?.textContent).toBe('Windows 10 / 11');

      const phone = renderPage();
      applyDownloads(document, WINDOWS_ONLY, 'mobile', 'en', STORE_URL);
      expect(phone.button.href).toBe(RELEASES_URL);
    });
  });

  it('falls back to the release page when it has no file for Windows either', () => {
    const page = renderPage();
    applyDownloads(document, release('notes.txt'), 'windows', 'en');

    expect(page.button.href).toBe(RELEASES_URL);
    expect(links(page.meta)).toEqual([['All downloads', PAGE_URL]]);
  });
});
