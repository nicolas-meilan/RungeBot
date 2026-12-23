/**
 * The download buttons: they point at the installer of the visitor's system in the latest stable release.
 * Without JS, or if GitHub does not answer, they keep their link to the Releases page.
 */

export type Platform = 'windows' | 'mac' | 'linux' | 'mobile' | 'unknown';

export interface ReleaseAsset {
  name: string;
  url: string;
}

export interface LatestRelease {
  version: string;
  publishedAt: string;
  pageUrl: string;
  assets: ReleaseAsset[];
}

export interface Download {
  platform: 'windows' | 'mac' | 'linux';
  url: string;
  /** The other file for the same system: the Windows portable or the Linux AppImage. */
  alternate?: { kind: 'portable' | 'appImage'; url: string };
}

/** What detectPlatform reads of `navigator` (userAgentData exists only in Chromium browsers). */
export interface NavigatorLike {
  userAgent: string;
  maxTouchPoints?: number;
  userAgentData?: { platform: string; mobile: boolean };
}

export function detectPlatform(navigator: NavigatorLike): Platform {
  const data = navigator.userAgentData;
  if (data?.platform) {
    if (data.mobile || /android|ios/i.test(data.platform)) return 'mobile';
    if (/windows/i.test(data.platform)) return 'windows';
    if (/mac/i.test(data.platform)) return 'mac';
    if (/linux/i.test(data.platform)) return 'linux';
    return 'unknown';
  }
  const agent = navigator.userAgent;
  if (/android|iphone|ipad|ipod|mobile/i.test(agent)) return 'mobile';
  // iPadOS asks for desktop pages as a Mac; a touch screen gives it away.
  if (/macintosh|mac os x/i.test(agent)) return (navigator.maxTouchPoints ?? 0) > 1 ? 'mobile' : 'mac';
  if (/windows/i.test(agent)) return 'windows';
  if (/cros/i.test(agent)) return 'unknown';
  if (/linux|x11/i.test(agent)) return 'linux';
  return 'unknown';
}

const findAsset = (release: LatestRelease, pattern: RegExp): ReleaseAsset | undefined =>
  release.assets.find((asset) => pattern.test(asset.name));

/** The file to download for a system (names from electron-builder's artifactName), or null if the release has none. */
export function pickDownload(release: LatestRelease, platform: Platform): Download | null {
  switch (platform) {
  case 'windows': {
    const setup = findAsset(release, /^RungeBot-Setup-.*\.exe$/i);
    const portable = findAsset(release, /^RungeBot-Portable-.*\.exe$/i);
    if (!setup) return portable ? { platform, url: portable.url } : null;
    return { platform, url: setup.url, alternate: portable && { kind: 'portable', url: portable.url } };
  }
  case 'linux': {
    // The .deb first: Ubuntu opens it with a double click and it needs nothing else, while an AppImage needs FUSE 2,
    // which Ubuntu no longer installs. The AppImage is for other distributions (and it updates itself).
    const deb = findAsset(release, /_amd64\.deb$/i);
    const appImage = findAsset(release, /\.AppImage$/i);
    if (!deb) return appImage ? { platform, url: appImage.url } : null;
    return { platform, url: deb.url, alternate: appImage && { kind: 'appImage', url: appImage.url } };
  }
  case 'mac': {
    // The browser does not tell Apple Silicon from Intel without asking; most Macs sold today are Apple Silicon.
    const dmg = findAsset(release, /-arm64\.dmg$/i) ?? findAsset(release, /\.dmg$/i);
    return dmg ? { platform, url: dmg.url } : null;
  }
  default:
    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The fields we use of GitHub's release JSON, or null if it does not look like one. */
export function parseRelease(json: unknown): LatestRelease | null {
  if (!isRecord(json)) return null;
  const { tag_name: tag, published_at: publishedAt, html_url: pageUrl, assets } = json;
  if (typeof tag !== 'string' || typeof publishedAt !== 'string' || typeof pageUrl !== 'string' || !Array.isArray(assets)) {
    return null;
  }
  return {
    version: tag.replace(/^v/, ''),
    publishedAt,
    pageUrl,
    assets: assets.flatMap((asset) => (isRecord(asset) && typeof asset.name === 'string' && typeof asset.browser_download_url === 'string'
      ? [{ name: asset.name, url: asset.browser_download_url }]
      : [])),
  };
}

export const RELEASE_CACHE_KEY = 'rungebot:latest-release';
const CACHE_TTL_MS = 60 * 60 * 1000;

function readCache(storage: Storage | undefined, now: number): LatestRelease | null {
  try {
    const cached: unknown = JSON.parse(storage?.getItem(RELEASE_CACHE_KEY) ?? 'null');
    if (!isRecord(cached) || typeof cached.savedAt !== 'number' || now - cached.savedAt > CACHE_TTL_MS) return null;
    return parseCachedRelease(cached.release);
  } catch {
    return null;
  }
}

function parseCachedRelease(value: unknown): LatestRelease | null {
  if (!isRecord(value) || !Array.isArray(value.assets)) return null;
  return parseRelease({
    tag_name: value.version,
    published_at: value.publishedAt,
    html_url: value.pageUrl,
    assets: value.assets.map((asset) => (isRecord(asset) ? { name: asset.name, browser_download_url: asset.url } : null)),
  });
}

/**
 * The latest stable release (GitHub's `releases/latest` skips drafts and prereleases), cached for an hour in
 * sessionStorage: the API allows 60 requests an hour per IP without auth. Null if there is none or GitHub fails;
 * failures are not cached.
 */
export async function loadLatestRelease(apiUrl: string, now = Date.now()): Promise<LatestRelease | null> {
  let storage: Storage | undefined;
  try {
    storage = sessionStorage;
  } catch {
    storage = undefined; // storage blocked by the browser: no cache
  }
  const cached = readCache(storage, now);
  if (cached) return cached;
  try {
    const response = await fetch(apiUrl); // no custom headers: a simple CORS request, without a preflight
    if (!response.ok) return null;
    const release = parseRelease(await response.json());
    if (release) {
      try {
        storage?.setItem(RELEASE_CACHE_KEY, JSON.stringify({ savedAt: now, release }));
      } catch { /* storage full or blocked: the next page asks again */ }
    }
    return release;
  } catch {
    return null;
  }
}

const SYSTEM_NAMES = { windows: 'Windows', mac: 'macOS', linux: 'Linux' } as const;

const fill = (template: string, values: Record<string, string>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

function appendLink(parent: HTMLElement, text: string, href: string): void {
  if (parent.childNodes.length > 0) parent.append(' · ');
  const link = document.createElement('a');
  link.href = href;
  link.textContent = text;
  parent.append(link);
}

/**
 * Points every `[data-download]` link at the file for the platform and fills each `[data-download-meta]` line
 * (its texts come in data attributes, in the page's language). Only big buttons (`[data-download-button]`)
 * change their label and icon for another system. With `storeUrl` (the Microsoft Store), a Windows visitor's links
 * open the Store, also without a release, and the version line offers GitHub's installer instead.
 */
export function applyDownloads(
  root: Document | Element,
  release: LatestRelease | null,
  platform: Platform,
  locale: string,
  storeUrl = '',
): void {
  const download = release && (pickDownload(release, platform) ?? (platform === 'mobile' ? null : pickDownload(release, 'windows')));
  const toStore = !!storeUrl && platform === 'windows';
  const url = toStore ? storeUrl : download?.url;
  if (url) {
    root.querySelectorAll<HTMLAnchorElement>('a[data-download]').forEach((link) => { link.href = url; });
  }
  if (toStore) {
    root.querySelectorAll<HTMLElement>('[data-download-requirements]').forEach((line) => {
      if (line.dataset.storeRequirements) line.textContent = line.dataset.storeRequirements;
    });
  }

  if (download && download.platform !== 'windows') {
    root.querySelectorAll<HTMLElement>('[data-download-button]').forEach((button) => {
      const label = button.querySelector('[data-download-label]');
      const text = button.dataset[download.platform === 'mac' ? 'labelMac' : 'labelLinux'];
      if (label && text) label.textContent = text;
      const requirements = button.querySelector('[data-download-requirements]');
      const requirementsText = download.platform === 'linux' && download.url.endsWith('.deb') ? button.dataset.requirementsLinux : undefined;
      if (requirements && requirementsText) requirements.textContent = requirementsText;
      else requirements?.remove();
      button.querySelectorAll<HTMLElement>('[data-download-icon]').forEach((icon) => {
        icon.hidden = icon.dataset.downloadIcon !== download.platform;
      });
    });
  }

  // The SmartScreen hint is for whoever installs on Windows: not on a phone or with another system's file.
  if (platform === 'mobile' || (download && download.platform !== 'windows')) {
    root.querySelectorAll<HTMLElement>('[data-download-hint="windows"]').forEach((hint) => { hint.hidden = true; });
  }

  const date = release && new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(release.publishedAt));
  root.querySelectorAll<HTMLElement>('[data-download-meta]').forEach((meta) => {
    const texts = meta.dataset;
    meta.replaceChildren();
    if (platform === 'mobile') {
      meta.append(texts.mobile ?? '');
    } else if (release && date) {
      if (download?.platform !== platform && (platform === 'mac' || platform === 'linux')) {
        meta.append(fill(texts.unsupported ?? '', { system: SYSTEM_NAMES[platform] }), ' ');
      }
      meta.append(fill(texts.version ?? '', { version: release.version, date }));
      // The button opens the Store: GitHub's file is a link here (the installer, or the portable when there is none).
      if (toStore && download?.platform === 'windows') {
        appendLink(meta, (download.alternate ? texts.installer : texts.portable) ?? '', download.url);
      }
      if (download?.alternate) {
        appendLink(meta, (download.alternate.kind === 'portable' ? texts.portable : texts.appImage) ?? '', download.alternate.url);
      }
      appendLink(meta, texts.all ?? '', release.pageUrl);
    }
    meta.hidden = meta.childNodes.length === 0;
  });
}

/** Wires the page's download buttons; called once by the home script. */
export function setUpDownloads(apiUrl: string, storeUrl = ''): void {
  const platform = detectPlatform(navigator as NavigatorLike);
  const locale = document.documentElement.lang || 'en';
  void loadLatestRelease(apiUrl).then((release) => applyDownloads(document, release, platform, locale, storeUrl));
}
