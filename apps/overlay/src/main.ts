import './tailwind.css';
import { createElementNode, type Canvas, type OverlayElement } from './elements';
import { installErrorReporting } from './errorReports';
import { templateContext, type OverlayBotMessage } from './template';

/** A saved trigger: `key` is the same string the events list in `overlayTriggers`. */
interface OverlayTrigger {
  key: string;
  enabled: boolean;
  elements: OverlayElement[];
}

interface OverlayConfig extends Canvas {
  triggers: OverlayTrigger[];
}

/** Written into the page by the server (or by Vite in development). */
interface OverlayRuntime {
  token: string;
  eventsUrl: string;
  configUrl: string;
  /** Where the page reports its errors (the server forwards them only with telemetry on). */
  errorsUrl?: string;
}

/** Sent by the panel's editor: to its preview iframe, and to the open overlays of the same token. */
interface PreviewMessage {
  type: 'RUNGE_OVERLAY_PREVIEW';
  token: string;
  config: OverlayConfig;
  event: OverlayBotMessage;
}

declare global {
  interface Window {
    RUNGE_OVERLAY?: OverlayRuntime;
  }
}

export const PREVIEW_CHANNEL = 'runge-overlay-preview';
const MAX_ACTIVE_ELEMENTS = 40;
const POLICY_VIOLATION = 1008;

const isConfig = (value: unknown): value is OverlayConfig => {
  if (!value || typeof value !== 'object') return false;
  const config = value as Partial<OverlayConfig>;
  return Number.isInteger(config.width) && Number.isInteger(config.height) && Array.isArray(config.triggers);
};

const isPreview = (value: unknown, token: string): value is PreviewMessage => {
  const message = value as Partial<PreviewMessage> | null;
  return !!message && message.type === 'RUNGE_OVERLAY_PREVIEW' && message.token === token
    && isConfig(message.config) && !!message.event && typeof message.event === 'object';
};

const start = (root: HTMLElement, runtime: OverlayRuntime): void => {
  const previewMode = new URLSearchParams(window.location.search).get('preview') === '1';
  const active = new Map<number, HTMLElement>();
  let nextId = 0;
  let config: OverlayConfig | undefined;
  let socket: WebSocket | undefined;
  let reconnectDelay = 500;
  let stopped = false;
  const report = runtime.errorsUrl ? installErrorReporting(runtime.errorsUrl) : () => undefined;

  const applyCanvas = ({ width, height }: Canvas): void => {
    document.documentElement.style.setProperty('--overlay-width', String(width));
    document.documentElement.style.setProperty('--overlay-height', String(height));
  };

  const loadConfig = async (): Promise<void> => {
    const response = await fetch(runtime.configUrl, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error(`Overlay config returned ${response.status}`);
    const next: unknown = await response.json();
    if (!isConfig(next)) throw new Error('Overlay config has an invalid shape.');
    config = next;
    applyCanvas(next);
    document.body.dataset.state = 'ready';
  };

  const show = (element: OverlayElement, canvas: Canvas, message: OverlayBotMessage): void => {
    if (active.size >= MAX_ACTIVE_ELEMENTS) {
      const [oldest] = active.keys();
      active.get(oldest)?.remove();
      active.delete(oldest);
    }
    const id = nextId++;
    const node = createElementNode(element, canvas, templateContext(message, window.location.hostname));
    node.dataset.elementId = String(id);
    active.set(id, node);
    root.append(node);
    node.querySelectorAll<HTMLMediaElement>('audio, video').forEach((media) => { void media.play().catch(() => undefined); });
    window.setTimeout(() => {
      node.remove();
      active.delete(id);
    }, Math.min(3600, Math.max(1, element.durationSeconds)) * 1000);
  };

  /** Shows the elements of every enabled trigger the event fired, each after its delay. */
  const run = (triggers: OverlayTrigger[], canvas: Canvas, message: OverlayBotMessage): void => {
    if (message.type !== 'COMMAND_EXECUTED' || !Array.isArray(message.value?.overlayTriggers)) return;
    const fired = new Set(message.value.overlayTriggers.filter((key): key is string => typeof key === 'string'));
    for (const trigger of triggers) {
      if (!trigger.enabled || !fired.has(trigger.key)) continue;
      for (const element of [...trigger.elements].sort((a, b) => a.position - b.position)) {
        const delay = Math.min(3600, Math.max(0, element.delaySeconds ?? 0)) * 1000;
        if (delay) window.setTimeout(() => show(element, canvas, message), delay);
        else show(element, canvas, message);
      }
    }
  };

  const connect = (): void => {
    if (stopped) return;
    socket = new WebSocket(runtime.eventsUrl);
    socket.onopen = () => { reconnectDelay = 500; };
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let message: OverlayBotMessage;
      try { message = JSON.parse(event.data) as OverlayBotMessage; } catch { return; }
      if (message.type === 'OVERLAY_CONFIG_CHANGED') void loadConfig().catch(() => undefined);
      else if (message.type === 'RUNGE_OVERLAY_PREVIEW') {
        if (isPreview(message, runtime.token)) preview(message);
      } else if (config) run(config.triggers, config, message);
    };
    socket.onclose = (event) => {
      if (event.code === POLICY_VIOLATION) {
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

  /** The editor's test: the preview iframe shows only it; the open overlays show it over what they have. */
  const preview = ({ config: previewConfig, event }: PreviewMessage): void => {
    if (previewMode) {
      root.replaceChildren();
      active.clear();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      config = previewConfig;
      applyCanvas(previewConfig);
    }
    run(previewConfig.triggers, config ?? previewConfig, event);
  };

  void loadConfig().catch((error: unknown) => {
    document.body.dataset.state = 'config-error';
    report(error, 'config');
  });
  if (previewMode) {
    window.addEventListener('message', (event: MessageEvent) => {
      if (event.source === window.parent && event.origin === window.location.origin && isPreview(event.data, runtime.token)) preview(event.data);
    });
    return;
  }
  connect();
  const previews = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(PREVIEW_CHANNEL);
  previews?.addEventListener('message', (event: MessageEvent) => {
    if (isPreview(event.data, runtime.token)) preview(event.data);
  });
  window.addEventListener('pagehide', () => {
    stopped = true;
    socket?.close();
    previews?.close();
  }, { once: true });
};

const root = document.querySelector<HTMLElement>('#overlay');
if (root && window.RUNGE_OVERLAY) start(root, window.RUNGE_OVERLAY);
else document.body.dataset.state = 'unavailable';
