import { renderRichText, richTextOf, richTextPlain, textStyleOf } from '@runge-bot/contracts/overlayText';
import { interpolateHtml, interpolateUrl, resolveVariable, type TemplateContext } from './template';

export interface OverlayAsset {
  url: string;
  mediaType: string;
  originalName: string;
}

export interface OverlayElement {
  position: number;
  type: 'media' | 'html' | 'iframe' | 'text';
  durationSeconds: number;
  delaySeconds?: number;
  config: Record<string, unknown>;
  asset?: OverlayAsset;
}

export interface Canvas {
  width: number;
  height: number;
}

interface Layout {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DEFAULT_LAYOUT_SIZE = { width: 480, height: 270 };

export const clampVolume = (value: unknown): number => (
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 100
);

/** The element's box on the canvas, kept inside it; centered when it has none. */
const layoutOf = (element: OverlayElement, canvas: Canvas): Layout => {
  const layout = element.config.layout as Partial<Layout> | undefined;
  const valid = layout && [layout.x, layout.y, layout.width, layout.height].every((part) => typeof part === 'number' && Number.isFinite(part));
  const width = Math.round(Math.max(1, Math.min(canvas.width, valid ? layout.width! : DEFAULT_LAYOUT_SIZE.width)));
  const height = Math.round(Math.max(1, Math.min(canvas.height, valid ? layout.height! : DEFAULT_LAYOUT_SIZE.height)));
  const x = valid ? layout.x! : (canvas.width - width) / 2;
  const y = valid ? layout.y! : (canvas.height - height) / 2;
  return {
    x: Math.round(Math.max(0, Math.min(canvas.width - width, x))),
    y: Math.round(Math.max(0, Math.min(canvas.height - height, y))),
    width,
    height,
  };
};

const VOICES_WAIT_MS = 2000;
let voicesWait: Promise<void> | undefined;
let voicesSettled = false;

/** The browser lists its voices a moment after the page loads: waits for them once, at most 2 s. */
const waitForVoices = (): Promise<void> => new Promise((resolve) => {
  const done = () => {
    window.clearTimeout(timer);
    window.speechSynthesis.removeEventListener('voiceschanged', done);
    voicesSettled = true;
    resolve();
  };
  const timer = window.setTimeout(done, VOICES_WAIT_MS);
  window.speechSynthesis.addEventListener('voiceschanged', done);
});

/** Reads a text aloud, after whatever is already being read. */
export const speak = (text: string, volume: number, voiceName?: string): void => {
  if (!text.trim() || !('speechSynthesis' in window)) return;
  const read = () => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.volume = volume / 100;
    const wanted = voiceName?.trim().toLowerCase();
    const voice = wanted ? window.speechSynthesis.getVoices().find(({ name }) => name.toLowerCase().includes(wanted)) : undefined;
    if (voice) utterance.voice = voice;
    window.speechSynthesis.speak(utterance);
  };
  if (voicesSettled || window.speechSynthesis.getVoices().length > 0) {
    read();
    return;
  }
  voicesWait ??= waitForVoices();
  void voicesWait.then(read);
};

/**
 * Removes the OBS browser source API (`window.obsstudio`, which can switch scenes or stop the
 * stream when the source's page permissions allow it) before the element's own code runs.
 */
const WITHOUT_OBS = '<script>try{delete window.obsstudio}catch(e){}try{Object.defineProperty(window,"obsstudio",{value:undefined})}catch(e){}</script>';

/**
 * Sandbox of an external web page: everything a page or an embed needs except moving the window
 * above it (the overlay, or the panel's preview) and downloading files.
 */
const WEB_PAGE_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation allow-modals allow-pointer-lock allow-orientation-lock';

/**
 * The document of an HTML element: its CSS, the event as `window.RUNGE_EVENT`, its JS, and a CSP.
 * Its code may fetch https and open wss connections, nothing else: no http or ws (OBS's WebSocket,
 * the local network) and no other kind of resource from outside. It runs in an iframe sandboxed
 * without same-origin, so it cannot reach the overlay, its WebSocket, or the panel.
 */
const customDocument = (code: { html: string; css: string; js: string }, context: TemplateContext): string => {
  const security = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; media-src data: blob:; font-src data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; connect-src https: wss:; object-src \'none\'; form-action \'none\';">';
  const head = [
    '<meta name="color-scheme" content="dark">',
    security,
    WITHOUT_OBS,
    `<style>${code.css.replace(/<\/style/gi, '<\\/style')}</style>`,
    '<style>html,body{background:transparent!important}</style>',
    `<script>window.RUNGE_EVENT=${JSON.stringify(context).replace(/</g, '\\u003c')}</script>`,
  ].join('');
  const script = `<script>${code.js.replace(/<\/script/gi, '<\\/script')}</script>`;
  const html = interpolateHtml(code.html, context);
  const withHead = /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, (tag) => `${tag}${head}`) : `${head}${html}`;
  return /<\/body\s*>/i.test(withHead) ? withHead.replace(/<\/body\s*>/i, () => `${script}</body>`) : `${withHead}${script}`;
};

/**
 * Builds what an element shows on the canvas (nothing for invisible text or a web page whose URL
 * did not resolve) and starts its sound. The caller removes the node when its time is up.
 */
export const createElementNode = (element: OverlayElement, canvas: Canvas, context: TemplateContext): HTMLElement => {
  const wrapper = document.createElement('section');
  wrapper.className = 'pointer-events-none absolute inset-0 h-full w-full';
  const box = (label: string): HTMLElement => {
    const layout = layoutOf(element, canvas);
    const node = document.createElement('div');
    node.className = 'pointer-events-none absolute grid place-items-center overflow-hidden';
    node.setAttribute('aria-label', label);
    node.style.left = `${(layout.x / canvas.width) * 100}%`;
    node.style.top = `${(layout.y / canvas.height) * 100}%`;
    node.style.width = `${(layout.width / canvas.width) * 100}%`;
    node.style.height = `${(layout.height / canvas.height) * 100}%`;
    wrapper.append(node);
    return node;
  };
  const { config } = element;

  if (element.type === 'text') {
    const lines = richTextOf(config.content);
    const resolve = (name: string) => resolveVariable(context, name);
    if (config.visible !== false) {
      // Sizes are canvas pixels: the page may be shown smaller or bigger than the canvas.
      const scale = typeof window === 'undefined' || !window.innerWidth ? 1 : window.innerWidth / canvas.width;
      renderRichText(box('Overlay text'), lines, textStyleOf(config.style), resolve, scale);
    }
    if (config.tts === true) speak(richTextPlain(lines, resolve), clampVolume(config.ttsVolume), typeof config.ttsVoice === 'string' ? config.ttsVoice : undefined);
  }

  if (element.type === 'iframe') {
    const url = typeof config.url === 'string' ? interpolateUrl(config.url, context) : undefined;
    if (url) {
      const frame = document.createElement('iframe');
      frame.className = 'h-full w-full border-0 bg-transparent';
      frame.src = url;
      frame.title = 'Overlay web page';
      frame.allow = 'autoplay; fullscreen';
      // On this page's own origin, same-origin would undo the sandbox.
      frame.setAttribute('sandbox', new URL(url).origin === window.location.origin
        ? WEB_PAGE_SANDBOX.replace(' allow-same-origin', '')
        : WEB_PAGE_SANDBOX);
      frame.referrerPolicy = 'no-referrer';
      box('Web page').append(frame);
    }
  }

  if (element.type === 'html') {
    const frame = document.createElement('iframe');
    frame.className = 'h-full w-full border-0 bg-transparent';
    frame.title = 'Custom HTML';
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.referrerPolicy = 'no-referrer';
    frame.srcdoc = customDocument({
      html: typeof config.html === 'string' ? config.html : '',
      css: typeof config.css === 'string' ? config.css : '',
      js: typeof config.js === 'string' ? config.js : '',
    }, context);
    box('Custom HTML').append(frame);
  }

  const asset = element.type === 'media' ? element.asset : undefined;
  if (asset?.mediaType.startsWith('image/')) {
    const image = document.createElement('img');
    image.className = 'h-full w-full border-0 bg-transparent object-contain';
    image.src = asset.url;
    image.alt = '';
    image.draggable = false;
    box(asset.originalName).append(image);
  } else if (asset && (asset.mediaType.startsWith('video/') || asset.mediaType.startsWith('audio/'))) {
    const video = asset.mediaType.startsWith('video/');
    const media = document.createElement(video ? 'video' : 'audio');
    media.className = video ? 'h-full w-full border-0 bg-transparent object-contain' : 'hidden';
    media.src = asset.url;
    media.volume = clampVolume(config.volume) / 100;
    media.autoplay = true;
    media.controls = false;
    if (media instanceof HTMLVideoElement) media.playsInline = true;
    box(asset.originalName).append(media);
  }
  return wrapper;
};
