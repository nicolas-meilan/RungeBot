import './style.css';

type AssetRole = 'image' | 'audio' | 'video' | 'html' | 'css' | 'javascript' | 'resource';
type TriggerSource = 'command' | 'eventsub' | 'powerup';

interface OverlayAsset {
  id: number;
  position: number;
  role: AssetRole;
  url: string;
  mediaType: string;
  originalName: string;
}

interface OverlayAction {
  id: number;
  position: number;
  type: 'media' | 'html' | 'iframe';
  durationSeconds: number;
  config: Record<string, unknown>;
  assets: OverlayAsset[];
}

interface ActionLayout {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface OverlayTrigger {
  source: TriggerSource;
  eventKey: string;
  enabled: boolean;
  actions: OverlayAction[];
}

interface OverlayConfig {
  width: number;
  height: number;
  events: OverlayTrigger[];
}

interface OverlayRuntimeConfig {
  eventsUrl: string;
  configUrl: string;
}

declare global {
  interface Window {
    RUNGE_OVERLAY?: OverlayRuntimeConfig;
  }
}

const root = document.querySelector<HTMLElement>('#overlay');
const runtime = window.RUNGE_OVERLAY;
const MAX_ACTIVE_ACTIONS = 40;

if (!root || !runtime) {
  document.body.dataset.state = 'unavailable';
} else {
  const active = new Map<string, HTMLElement>();
  let config: OverlayConfig | undefined;
  let socket: WebSocket | undefined;
  let reconnectDelay = 500;
  let stopped = false;

  const validConfig = (value: unknown): value is OverlayConfig => {
    if (!value || typeof value !== 'object') return false;
    const configValue = value as Partial<OverlayConfig>;
    return Number.isInteger(configValue.width) && Number.isInteger(configValue.height) && Array.isArray(configValue.events);
  };

  const loadConfig = async (): Promise<void> => {
    const response = await fetch(runtime.configUrl, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error(`Overlay config returned ${response.status}`);
    const next: unknown = await response.json();
    if (!validConfig(next)) throw new Error('Overlay config has an invalid shape.');
    config = next;
    document.documentElement.style.setProperty('--overlay-width', String(next.width));
    document.documentElement.style.setProperty('--overlay-height', String(next.height));
    document.body.dataset.state = 'ready';
  };

  const removeAction = (id: string): void => {
    active.get(id)?.remove();
    active.delete(id);
  };

  const createActionNode = (action: OverlayAction): HTMLElement => {
    const wrapper = document.createElement('section');
    wrapper.className = 'overlay-action';
    wrapper.setAttribute('aria-label', action.type);
    const layout = layoutOf(action);
    const canvasWidth = config?.width ?? 1920;
    const canvasHeight = config?.height ?? 1080;
    wrapper.style.left = `${(layout.x / canvasWidth) * 100}%`;
    wrapper.style.top = `${(layout.y / canvasHeight) * 100}%`;
    wrapper.style.width = `${(layout.width / canvasWidth) * 100}%`;
    wrapper.style.height = `${(layout.height / canvasHeight) * 100}%`;

    if (action.type === 'iframe') {
      const url = typeof action.config.url === 'string' ? action.config.url : '';
      if (isHttpsUrl(url)) {
        const frame = document.createElement('iframe');
        frame.src = url;
        frame.title = 'Overlay web action';
        frame.allow = 'autoplay; fullscreen; clipboard-read; clipboard-write';
        frame.referrerPolicy = 'no-referrer';
        wrapper.append(frame);
      }
      return wrapper;
    }

    if (action.type === 'html') {
      const html = action.assets.find((asset) => asset.role === 'html');
      if (html) {
        const frame = document.createElement('iframe');
        frame.title = 'Custom overlay action';
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.referrerPolicy = 'no-referrer';
        frame.srcdoc = '<!doctype html><meta charset="utf-8"><p>Loading overlay action…</p>';
        wrapper.append(frame);
        void loadCustomDocument(frame, html, action.assets);
      }
      return wrapper;
    }

    for (const asset of [...action.assets].sort((a, b) => a.position - b.position)) {
      if (asset.role === 'image' && asset.mediaType.startsWith('image/')) {
        const image = document.createElement('img');
        image.src = asset.url;
        image.alt = '';
        image.draggable = false;
        wrapper.append(image);
      } else if (asset.role === 'video' && asset.mediaType.startsWith('video/')) {
        const video = document.createElement('video');
        video.src = asset.url;
        video.autoplay = true;
        video.muted = true;
        video.playsInline = true;
        video.controls = false;
        wrapper.append(video);
      } else if (asset.role === 'audio' && asset.mediaType.startsWith('audio/')) {
        const audio = document.createElement('audio');
        audio.src = asset.url;
        audio.autoplay = true;
        audio.controls = false;
        wrapper.append(audio);
      }
    }
    return wrapper;
  };

  const loadCustomDocument = async (frame: HTMLIFrameElement, htmlAsset: OverlayAsset, assets: OverlayAsset[]): Promise<void> => {
    try {
      const readText = async (asset: OverlayAsset): Promise<string> => {
        const response = await fetch(asset.url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!response.ok) throw new Error('Could not load custom overlay code.');
        return response.text();
      };
      const [html, styles, scripts] = await Promise.all([
        readText(htmlAsset),
        Promise.all(assets.filter((asset) => asset.role === 'css').map(readText)),
        Promise.all(assets.filter((asset) => asset.role === 'javascript').map(readText)),
      ]);
      const styleTags = styles.map((style) => `<style>${style.replace(/<\/style/gi, '<\\/style')}</style>`).join('');
      const scriptTags = scripts.map((script) => `<script>${script.replace(/<\/script/gi, '<\\/script')}</script>`).join('');
      const security = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; media-src data: blob:; font-src data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; connect-src \'none\'; object-src \'none\'; form-action \'none\';">';
      let documentHtml = /<\/head\s*>/i.test(html)
        ? html.replace(/<\/head\s*>/i, `${security}${styleTags}</head>`)
        : `${security}${styleTags}${html}`;
      documentHtml = /<\/body\s*>/i.test(documentHtml)
        ? documentHtml.replace(/<\/body\s*>/i, `${scriptTags}</body>`)
        : `${documentHtml}${scriptTags}`;
      frame.srcdoc = documentHtml;
    } catch {
      frame.srcdoc = '<!doctype html><meta charset="utf-8"><p>Overlay action could not be loaded.</p>';
    }
  };

  const activate = (action: OverlayAction): string => {
    const id = crypto.randomUUID();
    if (active.size >= MAX_ACTIVE_ACTIONS) {
      const oldest = active.keys().next().value;
      if (oldest) removeAction(oldest);
    }
    const node = createActionNode(action);
    node.dataset.actionId = id;
    active.set(id, node);
    root.append(node);
    node.querySelectorAll('audio').forEach((audio) => { void audio.play().catch(() => undefined); });
    return id;
  };

  const runActions = async (actions: OverlayAction[]): Promise<void> => {
    for (const action of [...actions].sort((a, b) => a.position - b.position)) {
      const duration = Math.min(3600, Math.max(1, action.durationSeconds || 10));
      const id = activate(action);
      await new Promise((resolve) => window.setTimeout(resolve, duration * 1000));
      removeAction(id);
    }
  };

  const handleBotMessage = (raw: unknown): void => {
    if (typeof raw !== 'string' || !config) return;
    let message: { type?: unknown; value?: { overlayTriggers?: unknown } };
    try { message = JSON.parse(raw) as typeof message; } catch { return; }
    if (message.type !== 'COMMAND_EXECUTED' || !Array.isArray(message.value?.overlayTriggers)) return;
    for (const rawTrigger of message.value.overlayTriggers) {
      if (!rawTrigger || typeof rawTrigger !== 'object') continue;
      const trigger = rawTrigger as { source?: unknown; eventKey?: unknown };
      const eventKey = trigger.eventKey;
      if (typeof trigger.source !== 'string' || typeof eventKey !== 'string') continue;
      const stored = config.events.find((event) => event.enabled
        && event.source === trigger.source
        && event.eventKey.toLowerCase() === eventKey.toLowerCase());
      if (stored?.actions.length) void runActions(stored.actions);
    }
  };

  const connect = (): void => {
    if (stopped) return;
    socket = new WebSocket(runtime.eventsUrl);
    socket.onopen = () => { reconnectDelay = 500; };
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let message: { type?: unknown };
      try { message = JSON.parse(event.data) as typeof message; } catch { return; }
      if (message.type === 'OVERLAY_CONFIG_CHANGED') {
        void loadConfig().catch(() => undefined);
      } else handleBotMessage(event.data);
    };
    socket.onclose = (event) => {
      if (event.code === 1008) {
        stopped = true;
        document.body.dataset.state = 'token-expired';
        return;
      }
      const delay = reconnectDelay;
      reconnectDelay = Math.min(15_000, reconnectDelay * 2);
      window.setTimeout(connect, delay);
    };
    socket.onerror = () => socket?.close();
  };

  const isHttpsUrl = (value: string): boolean => {
    try { return new URL(value).protocol === 'https:'; } catch { return false; }
  };

  const layoutOf = (action: OverlayAction): ActionLayout => {
    const canvasWidth = config?.width ?? 1920;
    const canvasHeight = config?.height ?? 1080;
    const value = action.config.layout;
    if (value && typeof value === 'object') {
      const layout = value as Partial<ActionLayout>;
      if ([layout.x, layout.y, layout.width, layout.height].every((part) => typeof part === 'number' && Number.isFinite(part))) {
        const width = Math.round(Math.max(1, Math.min(canvasWidth, layout.width as number)));
        const height = Math.round(Math.max(1, Math.min(canvasHeight, layout.height as number)));
        return {
          x: Math.round(Math.max(0, Math.min(canvasWidth - width, layout.x as number))),
          y: Math.round(Math.max(0, Math.min(canvasHeight - height, layout.y as number))),
          width,
          height,
        };
      }
    }
    return { x: 720, y: 405, width: 480, height: 270 };
  };

  void loadConfig().catch(() => { document.body.dataset.state = 'config-error'; });
  connect();
  window.addEventListener('pagehide', () => {
    stopped = true;
    socket?.close();
  }, { once: true });
}
