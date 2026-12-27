import './tailwind.css';
import { GIVEAWAY_READY } from '@runge-bot/contracts/battle';
import { createElementNode, type Canvas, type OverlayElement } from './elements';
import { installErrorReporting } from './errorReports';
import { createGiveawayPlayer, isGiveawayMessage } from './giveaway';
import { createMusicPlayer, isMusicState } from './music';
import { templateContext, type OverlayBotMessage } from './template';

/** A saved trigger: `key` is the same string the events list in `overlayTriggers`. */
interface OverlayTrigger {
  key: string;
  enabled: boolean;
  /** Its alerts wait for the other queued ones; the rest show at once. */
  queued?: boolean;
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
/** What a web page element posts to the overlay when it has nothing else to show, so the queue goes on. */
const PAGE_DONE = 'RUNGE_PAGE_DONE';
const MAX_ACTIVE_ELEMENTS = 40;
/** Alerts waiting for their turn; the ones that come after are dropped. The ones a battle holds are never dropped, and do not count. */
const MAX_WAITING_ALERTS = 20;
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
  const params = new URLSearchParams(window.location.search);
  const previewMode = params.get('preview') === '1';
  /** What this page is for (contracts/overlay.ts, overlaySourceSchema). Only the music, in a source of its own or in RungeBot: the server sends it no alerts. */
  const source = params.get('source');
  const inPanel = source === 'panel';
  const musicOnly = inPanel || source === 'music';
  const active = new Map<number, { node: HTMLElement; done: () => void }>();
  const waiting: Array<() => void> = [];
  /** The battle of a giveaway goes on: every alert, queued or not, waits for its end, and then they show one at a time. */
  let holding = false;
  /** The first alerts of `waiting` that a battle held. */
  let held = 0;
  let queueBusy = false;
  let nextId = 0;
  let config: OverlayConfig | undefined;
  let socket: WebSocket | undefined;
  let reconnectDelay = 500;
  let stopped = false;
  const report = runtime.errorsUrl ? installErrorReporting(runtime.errorsUrl) : () => undefined;

  const music = createMusicPlayer(document.body, () => config, (message) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }, inPanel);

  const giveaway = createGiveawayPlayer(document.body, (next) => {
    holding = next;
    // Once it ends, the ones that waited leave room for the new ones.
    if (!next) held = waiting.length;
    if (!next && !queueBusy) playNext();
  });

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
    music.place();
    document.body.dataset.state = 'ready';
  };

  /** Takes an element off the screen, once: its time is up, its page ended, or there are too many. */
  const finish = (id: number): void => {
    const shown = active.get(id);
    if (!shown) return;
    active.delete(id);
    if (!active.size) giveaway.setQuiet(false);
    shown.node.remove();
    shown.done();
  };

  const show = (element: OverlayElement, canvas: Canvas, message: OverlayBotMessage, done: () => void): void => {
    if (active.size >= MAX_ACTIVE_ELEMENTS) finish([...active.keys()][0]!);
    const id = nextId++;
    const node = createElementNode(element, canvas, templateContext(message, window.location.hostname));
    node.dataset.elementId = String(id);
    active.set(id, { node, done });
    giveaway.setQuiet(true);
    root.append(node);
    node.querySelectorAll<HTMLMediaElement>('audio, video').forEach((media) => { void media.play().catch(() => undefined); });
    window.setTimeout(() => finish(id), Math.min(3600, Math.max(1, element.durationSeconds)) * 1000);
  };

  /** Shows the elements of a trigger, each after its delay, and says when the last one ends. */
  const play = (trigger: OverlayTrigger, canvas: Canvas, message: OverlayBotMessage, ended: () => void): void => {
    let left = trigger.elements.length;
    const done = (): void => {
      left -= 1;
      if (left === 0) ended();
    };
    const showNow = (element: OverlayElement): void => {
      try {
        show(element, canvas, message, done);
      } catch (error) {
        // An element that cannot be shown must not stop the queue.
        report(error, 'error');
        done();
      }
    };
    for (const element of [...trigger.elements].sort((a, b) => a.position - b.position)) {
      const delay = Math.min(3600, Math.max(0, element.delaySeconds ?? 0)) * 1000;
      if (delay) window.setTimeout(() => showNow(element), delay);
      else showNow(element);
    }
  };

  const playNext = (): void => {
    const next = holding ? undefined : waiting.shift();
    if (next && held > 0) held -= 1;
    queueBusy = !!next;
    next?.();
  };

  /** Shows every enabled trigger the event fired: at once, or in its turn when it is queued (never in a test). */
  const run = (triggers: OverlayTrigger[], canvas: Canvas, message: OverlayBotMessage, test = false): void => {
    if (message.type !== 'COMMAND_EXECUTED' || !Array.isArray(message.value?.overlayTriggers)) return;
    const fired = new Set(message.value.overlayTriggers.filter((key): key is string => typeof key === 'string'));
    for (const trigger of triggers) {
      if (!trigger.enabled || !fired.has(trigger.key)) continue;
      if (test || (!trigger.queued && !holding)) {
        play(trigger, canvas, message, () => undefined);
      } else if (trigger.elements.length && (holding || waiting.length - held < MAX_WAITING_ALERTS)) {
        waiting.push(() => play(trigger, canvas, message, playNext));
        if (!queueBusy) playNext();
      }
    }
  };

  const connect = (): void => {
    if (stopped) return;
    socket = new WebSocket(inPanel ? `${runtime.eventsUrl}?${new URLSearchParams({ source, key: params.get('key') ?? '' })}` : musicOnly ? `${runtime.eventsUrl}?source=music` : runtime.eventsUrl);
    socket.onopen = () => {
      reconnectDelay = 500;
      music.announce();
      if (!musicOnly) socket?.send(JSON.stringify({ type: GIVEAWAY_READY }));
    };
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let message: OverlayBotMessage;
      try { message = JSON.parse(event.data) as OverlayBotMessage; } catch { return; }
      if (message.type === 'OVERLAY_CONFIG_CHANGED') void loadConfig().catch(() => undefined);
      else if (isMusicState(message)) music.apply(message);
      else if (isGiveawayMessage(message)) giveaway.apply(message);
      else if (message.type === 'RUNGE_OVERLAY_PREVIEW') {
        if (isPreview(message, runtime.token)) preview(message);
      } else if (config) run(config.triggers, config, message);
    };
    socket.onclose = (event) => {
      if (event.code === POLICY_VIOLATION) {
        stopped = true;
        music.stop();
        giveaway.stop();
        document.body.dataset.state = 'token-expired';
        // The floating window of the desktop app: the music plays somewhere else now.
        if (inPanel && window.top === window) window.close();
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
      giveaway.setQuiet(false);
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      config = previewConfig;
      applyCanvas(previewConfig);
    }
    run(previewConfig.triggers, config ?? previewConfig, event, true);
  };

  void loadConfig().catch((error: unknown) => {
    document.body.dataset.state = 'config-error';
    report(error, 'config');
  });
  window.addEventListener('message', (event: MessageEvent) => {
    if ((event.data as { type?: unknown } | null)?.type !== PAGE_DONE || !event.source) return;
    for (const [id, { node }] of active) if (node.querySelector('iframe')?.contentWindow === event.source) finish(id);
  });
  if (previewMode) {
    window.addEventListener('message', (event: MessageEvent) => {
      if (event.source === window.parent && event.origin === window.location.origin && isPreview(event.data, runtime.token)) preview(event.data);
    });
    return;
  }
  connect();
  const previews = musicOnly || typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(PREVIEW_CHANNEL);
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
