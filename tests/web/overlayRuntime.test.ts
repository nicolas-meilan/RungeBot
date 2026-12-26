import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

class MockWebSocket {
  static instance: MockWebSocket | undefined;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  close = vi.fn();
  constructor(public url: string) { MockWebSocket.instance = this; }
}

class MockBroadcastChannel {
  static instance: MockBroadcastChannel | undefined;
  private listener: ((event: MessageEvent) => void) | undefined;
  close = vi.fn();
  constructor(public name: string) { MockBroadcastChannel.instance = this; }
  addEventListener(_type: string, listener: (event: MessageEvent) => void): void { this.listener = listener; }
  dispatch(data: unknown): void { this.listener?.(new MessageEvent('message', { data })); }
}

type Element = { id: number; position: number; type: string; durationSeconds: number; delaySeconds?: number; config: Record<string, unknown>; asset?: Record<string, unknown> };
type Config = { width: number; height: number; triggers: Array<{ key: string; enabled: boolean; queued?: boolean; elements: Element[] }> };

/** A text element's config with one plain line. */
const plainText = (text: string) => ({ content: [[{ text }]], style: { preset: 'classic', font: 'sans', size: 48, align: 'center', color: '#ffffff', background: '#000000cc', outline: '#000000' } });

const RUNTIME = { token: 'token', eventsUrl: 'ws://localhost/events/token', configUrl: '/overlay/token/config' };

const configWith = (elements: Element[], key = 'eventsub:onfollow'): Config => ({ width: 1280, height: 720, triggers: [{ key, enabled: true, elements }] });

const followFrame: Element = {
  id: 1, position: 0, type: 'iframe', durationSeconds: 10,
  config: { url: 'https://alerts.example/follow', layout: { x: 100, y: 50, width: 500, height: 300 } },
};

const fired = (keys: string[], value: Record<string, unknown> = {}) => ({ data: JSON.stringify({ type: 'COMMAND_EXECUTED', value: { ...value, overlayTriggers: keys } }) }) as MessageEvent;

/** Starts the runtime over a config and waits until it loaded. */
const startOverlay = async (config: Config, { preview = false } = {}) => {
  document.body.innerHTML = '<main id="overlay"></main>';
  if (preview) window.history.replaceState({}, '', '/overlay/token?preview=1');
  window.RUNGE_OVERLAY = RUNTIME;
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => config });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('WebSocket', MockWebSocket);
  await import('../../apps/overlay/src/main');
  await vi.waitFor(() => expect(document.body.dataset.state).toBe('ready'));
  return fetchMock;
};

describe('overlay browser runtime', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    delete window.RUNGE_OVERLAY;
    MockWebSocket.instance = undefined;
    MockBroadcastChannel.instance = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
    vi.resetModules();
  });

  it('reports a config it could not load to the server, without the page\'s content, a few times at most', async () => {
    document.body.innerHTML = '<main id="overlay"></main>';
    window.RUNGE_OVERLAY = { ...RUNTIME, errorsUrl: '/overlay/token/errors' };
    const fetchMock = vi.fn(async (url: string) => (url === RUNTIME.configUrl ? { ok: false, status: 500 } : { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('WebSocket', MockWebSocket);
    await import('../../apps/overlay/src/main');
    await vi.waitFor(() => expect(document.body.dataset.state).toBe('config-error'));
    const [url, init] = fetchMock.mock.calls.find(([called]) => called === '/overlay/token/errors') as unknown as [string, Parameters<typeof fetch>[1]];
    expect(url).toBe('/overlay/token/errors');
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(JSON.parse(String(init!.body))).toMatchObject({ name: 'Error', message: 'Overlay config returned 500', source: 'config' });

    const { createErrorReporter, MAX_ERROR_REPORTS } = await import('../../apps/overlay/src/errorReports');
    fetchMock.mockClear();
    const reportError = createErrorReporter('/overlay/token/errors');
    for (let index = 0; index < MAX_ERROR_REPORTS + 3; index += 1) reportError(new Error('again'), 'error');
    expect(fetchMock).toHaveBeenCalledTimes(MAX_ERROR_REPORTS);
  });

  it('keeps the browser-source document and canvas transparent', () => {
    const documentHtml = readFileSync(path.resolve(process.cwd(), 'apps/overlay/index.html'), 'utf8');
    const styles = readFileSync(path.resolve(process.cwd(), 'apps/overlay/src/tailwind.css'), 'utf8');
    expect(documentHtml).toContain('bg-transparent');
    expect(styles).toMatch(/html,\s*body,\s*#overlay\s*\{\s*background:\s*transparent\s*!important;/);
  });

  it('runs only the triggers an event names, refreshes the config, and stops on an expired token', async () => {
    const fetchMock = await startOverlay(configWith([followFrame]));
    expect(document.documentElement.style.getPropertyValue('--overlay-width')).toBe('1280');
    expect(MockWebSocket.instance!.url).toBe('ws://localhost/events/token');

    MockWebSocket.instance!.onmessage?.({ data: '{bad json' } as MessageEvent);
    MockWebSocket.instance!.onmessage?.(fired(['eventsub:onraid', 'command:7']));
    expect(document.querySelector('#overlay')?.childElementCount).toBe(0);

    MockWebSocket.instance!.onmessage?.(fired(['command:7', 'eventsub:onfollow']));
    const frame = document.querySelector<HTMLIFrameElement>('#overlay iframe')!;
    expect(frame.src).toBe('https://alerts.example/follow');
    expect(frame.allow).toBe('autoplay; fullscreen');
    expect(frame.getAttribute('sandbox')).toContain('allow-same-origin');
    expect(frame.parentElement?.style.left).toBe('7.8125%');

    MockWebSocket.instance!.onmessage?.({ data: JSON.stringify({ type: 'OVERLAY_CONFIG_CHANGED' }) } as MessageEvent);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    MockWebSocket.instance!.onclose?.({ code: 1008 } as CloseEvent);
    expect(document.body.dataset.state).toBe('token-expired');
  });

  it('reports a config error when the public configuration cannot be loaded', async () => {
    document.body.innerHTML = '<main id="overlay"></main>';
    window.RUNGE_OVERLAY = RUNTIME;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    vi.stubGlobal('WebSocket', MockWebSocket);
    await import('../../apps/overlay/src/main');
    await vi.waitFor(() => expect(document.body.dataset.state).toBe('config-error'));
  });

  it('shows an editor test of its own token over the saved config, and ignores other tokens', async () => {
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
    await startOverlay(configWith([followFrame]));
    expect(MockBroadcastChannel.instance!.name).toBe('runge-overlay-preview');
    const previewConfig = configWith([{ id: 2, position: 0, type: 'text', durationSeconds: 10, config: plainText('Test de overlay') }]);
    const event = { type: 'COMMAND_EXECUTED', value: { overlayTriggers: ['eventsub:onfollow'] } };

    MockBroadcastChannel.instance!.dispatch({ type: 'RUNGE_OVERLAY_PREVIEW', token: 'other', config: previewConfig, event });
    expect(document.querySelector('[aria-label="Overlay text"]')).toBeNull();
    MockBroadcastChannel.instance!.dispatch({ type: 'RUNGE_OVERLAY_PREVIEW', token: 'token', config: previewConfig, event });
    expect(document.querySelector('[aria-label="Overlay text"]')?.textContent).toBe('Test de overlay');

    MockWebSocket.instance!.onmessage?.(fired(['eventsub:onfollow']));
    expect(document.querySelector('#overlay iframe')?.getAttribute('src')).toBe('https://alerts.example/follow');
  });

  it('runs custom HTML sandboxed, with escaped variables and the event for its script', async () => {
    await startOverlay(configWith([{
      id: 1, position: 0, type: 'html', durationSeconds: 10,
      config: {
        html: '<div><h1>Hola {USER.displayName}</h1><p>{DATA.user_name}</p><script>const login = "{USER.username}";</script></div>',
        css: 'h1 { color: red; }',
        js: 'window.alertLoaded = true;',
      },
    }]));
    MockWebSocket.instance!.onmessage?.(fired(['eventsub:onfollow'], {
      source: 'event', data: { user_name: 'Ana' },
      user: { username: 'ana', displayName: 'Ana <script>alert(1)</script>' },
      event: { key: 'onfollow', sourceType: 'eventsub' },
    }));

    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Custom HTML"]')!;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.srcdoc).toContain('connect-src https: wss:;');
    expect(frame.srcdoc.indexOf('delete window.obsstudio')).toBeLessThan(frame.srcdoc.indexOf('window.RUNGE_EVENT='));
    expect(frame.srcdoc).toContain('h1 { color: red; }');
    expect(frame.srcdoc).toContain('Hola Ana &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(frame.srcdoc).toContain('<p>Ana</p>');
    expect(frame.srcdoc).toContain('const login = "{USER.username}";');
    expect(frame.srcdoc).toContain('window.RUNGE_EVENT=');
    expect(frame.srcdoc).not.toContain('<script>alert(1)');
    expect(frame.srcdoc).toContain('window.alertLoaded = true;');
  });

  it('draws rich text with its style and marks, filling variables as text, never as HTML', async () => {
    await startOverlay(configWith([{
      id: 1, position: 0, type: 'text', durationSeconds: 10,
      config: {
        content: [
          [{ text: 'Hola ', bold: true }, { variable: 'USER.displayName', color: '#ff0000', background: '#000000' }],
          [],
          [{ text: 'chau', italic: true, underline: true, strike: true }, { variable: 'DATA.missing' }],
        ],
        style: { preset: 'tiktok', font: 'mono', size: 64, align: 'left', color: '#00ff00', background: '#112233', outline: '#000000' },
      },
    }]));
    MockWebSocket.instance!.onmessage?.(fired(['eventsub:onfollow'], { user: { username: 'ana', displayName: '<b>Ana</b>' } }));

    const box = document.querySelector<HTMLElement>('[aria-label="Overlay text"]')!;
    const block = box.firstElementChild as HTMLElement;
    expect(block.style.getPropertyValue('font-family')).toContain('monospace');
    expect(block.style.getPropertyValue('text-align')).toBe('left');
    expect(block.style.getPropertyValue('color')).toBe('#00ff00');
    const rows = [...block.children] as HTMLElement[];
    expect(rows.map((row) => row.textContent)).toEqual(['Hola <b>Ana</b>', '', 'chau']);
    expect(box.querySelector('b')).toBeNull();
    expect((rows[0]!.firstElementChild as HTMLElement).style.getPropertyValue('background-color')).toBe('#112233');
    const [hello, name] = [...rows[0]!.querySelectorAll('span span')] as HTMLElement[];
    expect(hello!.style.getPropertyValue('font-weight')).toBe('800');
    expect(name!.style.getPropertyValue('color')).toBe('#ff0000');
    expect(name!.style.getPropertyValue('background-color')).toBe('#000000');
    expect(rows[1]!.querySelector('br')).not.toBeNull();
    const bye = rows[2]!.querySelector<HTMLElement>('span span')!;
    expect(bye.style.getPropertyValue('font-style')).toBe('italic');
    expect(bye.style.getPropertyValue('text-decoration')).toBe('underline line-through');
  });

  it('applies the element volume to its audio file', async () => {
    await startOverlay(configWith([{
      id: 1, position: 0, type: 'media', durationSeconds: 10, config: { volume: 42 },
      asset: { id: 1, url: '/assets/sound', mediaType: 'audio/mpeg', originalName: 'sound.mp3' },
    }]));
    MockWebSocket.instance!.onmessage?.(fired(['eventsub:onfollow']));
    const audio = document.querySelector('audio')!;
    expect(audio.volume).toBe(0.42);
    expect(audio.autoplay).toBe(true);
  });

  it('fills web page URLs from the event, encoding values after the query, and drops what is not https', async () => {
    await startOverlay(configWith([
      { id: 1, position: 0, type: 'iframe', durationSeconds: 60, config: { url: '{ENDPOINT_RESPONSE.data.0.embed_url}&parent={OVERLAY_HOST}&autoplay=true' } },
      { id: 2, position: 1, type: 'iframe', durationSeconds: 20, config: { url: 'https://clips.twitch.tv/embed?clip={ENDPOINT_RESPONSE.data.0.id}&parent={OVERLAY_HOST}' } },
      { id: 3, position: 2, type: 'iframe', durationSeconds: 20, config: { url: '{RESPONSE}' } },
    ], 'command:22'));
    MockWebSocket.instance!.onmessage?.(fired(['command:22'], {
      response: 'javascript:alert(1)',
      endpointResponse: { data: [{ id: 'Clip&x=1', embed_url: 'https://clips.twitch.tv/embed?clip=Top' }] },
    }));
    const sources = [...document.querySelectorAll('#overlay iframe')].map((frame) => frame.getAttribute('src'));
    expect(sources).toEqual([
      `https://clips.twitch.tv/embed?clip=Top&parent=${window.location.hostname}&autoplay=true`,
      `https://clips.twitch.tv/embed?clip=Clip%26x%3D1&parent=${window.location.hostname}`,
    ]);
    const sandbox = document.querySelector('#overlay iframe')!.getAttribute('sandbox')!.split(' ');
    expect(sandbox).toEqual(expect.arrayContaining(['allow-scripts', 'allow-same-origin']));
    expect(sandbox).not.toContain('allow-top-navigation');
    expect(sandbox).not.toContain('allow-downloads');
  });

  it('keeps a web page on the host its URL writes, whatever its variables hold', async () => {
    const { interpolateUrl } = await import('../../apps/overlay/src/template');
    const url = (template: string, VALUE: string) => interpolateUrl(template, { VALUE });
    expect(url('https://www.youtube.com/embed/{VALUE}', 'abc/def')).toBe('https://www.youtube.com/embed/abc/def');
    expect(url('https://twitch.tv{VALUE}', '/videos/1')).toBe('https://twitch.tv/videos/1');
    expect(url('https://twitch.tv{VALUE}', '.evil.example/x')).toBeUndefined();
    expect(url('https://{VALUE}.example.com/alert', 'streamer')).toBe('https://streamer.example.com/alert');
    expect(url('https://{VALUE}.example.com/alert', 'evil.example/#')).toBeUndefined();
    expect(url('https://{VALUE}/alert', 'any.example')).toBe('https://any.example/alert');
    expect(url('{VALUE}', 'https://any.example/page')).toBe('https://any.example/page');
  });

  it('fills custom HTML so a value never adds attributes, code, or a script URL', async () => {
    const { interpolateHtml } = await import('../../apps/overlay/src/template');
    const html = (template: string, VALUE: string) => interpolateHtml(template, { VALUE });
    expect(html('<p title="{VALUE}">{VALUE}</p>', 'Ana <b>')).toBe('<p title="Ana &lt;b&gt;">Ana &lt;b&gt;</p>');
    expect(html('<img alt={VALUE}>', 'a onerror=alert(1)')).toBe('<img alt=a&#32;onerror&#61;alert(1)>');
    expect(html('<div {VALUE}>', 'onclick=alert(1)')).toBe('<div onclick&#61;alert(1)>');
    expect(html("<img src=\"x\" onerror=\"show('{VALUE}')\">", "'); alert(1); ('"))
      .toBe("<img src=\"x\" onerror=\"show('\\u0027\\u0029\\u003b alert\\u00281\\u0029\\u003b \\u0028\\u0027')\">");
    expect(html('<img onload="show({VALUE})">', '12.5')).toBe('<img onload="show(12.5)">');
    expect(html('<iframe src="{VALUE}"></iframe>', ' javascript:alert(1)')).toBe('<iframe src=""></iframe>');
    expect(html('<a href="https://site.example/{VALUE}">x</a>', 'javascript:x')).toBe('<a href="https://site.example/javascript:x">x</a>');
    expect(html('<iframe srcdoc="{VALUE}"></iframe>', '<b>')).toBe('<iframe srcdoc="&amp;lt;b&amp;gt;"></iframe>');
    expect(html('<!-- <img alt={VALUE}> --><p>{VALUE}</p>', 'a b')).toBe('<!-- <img alt=a b> --><p>a b</p>');
  });

  it('shows each element after its delay and removes it when its time is up', async () => {
    await startOverlay(configWith([
      { id: 1, position: 0, type: 'text', durationSeconds: 5, config: plainText('first') },
      { id: 2, position: 1, type: 'text', durationSeconds: 5, delaySeconds: 3, config: plainText('second') },
    ]));
    vi.useFakeTimers();
    MockWebSocket.instance!.onmessage?.(fired(['eventsub:onfollow']));
    const texts = () => [...document.querySelectorAll('[aria-label="Overlay text"]')].map((node) => node.textContent);
    expect(texts()).toEqual(['first']);
    vi.advanceTimersByTime(3000);
    expect(texts()).toEqual(['first', 'second']);
    vi.advanceTimersByTime(2000);
    expect(texts()).toEqual(['second']);
    vi.advanceTimersByTime(3000);
    expect(texts()).toEqual([]);
  });

  describe('queue', () => {
    const page = (name: string, durationSeconds = 8): Element => ({ id: 1, position: 0, type: 'iframe', durationSeconds, config: { url: `https://alerts.example/${name}` } });
    const shown = () => [...document.querySelectorAll<HTMLIFrameElement>('#overlay iframe')].map((frame) => frame.src.split('/').at(-1));
    const startQueue = async () => {
      await startOverlay({ width: 1280, height: 720, triggers: [
        { key: 'eventsub:onfollow', enabled: true, queued: true, elements: [page('follow')] },
        { key: 'eventsub:onraid', enabled: true, queued: true, elements: [page('raid', 70), { ...page('late', 5), id: 2, position: 1, delaySeconds: 2 }] },
        { key: 'eventsub:onbits', enabled: true, queued: true, elements: [] },
        { key: 'command:7', enabled: true, elements: [page('command', 3)] },
      ] });
      vi.useFakeTimers();
    };
    const fire = (...keys: string[]) => MockWebSocket.instance!.onmessage?.(fired(keys));
    const pageDone = (source: Window) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'RUNGE_PAGE_DONE' }, source }));

    it('keeps every alert until the battle of a giveaway ends, and then shows them one at a time', async () => {
      await startQueue();
      const battle = (phase: string) => MockWebSocket.instance!.onmessage?.({ data: JSON.stringify({ type: 'GIVEAWAY_STATE', stage: {
        round: '1-1', url: 'https://rungebot.app/giveaways/dragon/', lang: 'es', phase, title: 'Key', command: '!join', count: 2, players: [{ name: 'Ana' }], seconds: 24, cry: 45, elapsed: 0,
      } }) } as MessageEvent);
      // The page of the battle opened: without it, the alerts would go on.
      const ready = () => pageDoneAs('RUNGE_BATTLE_READY');
      const pageDoneAs = (type: string) => {
        const frame = document.querySelector<HTMLIFrameElement>('#battle')!;
        if (!frame.contentWindow) Object.defineProperty(frame, 'contentWindow', { value: { postMessage: vi.fn() } });
        window.dispatchEvent(Object.assign(new MessageEvent('message', { data: { type } }), { source: frame.contentWindow }));
      };
      battle('lobby');
      ready();
      fire('command:7');
      expect(shown()).toEqual(['command']);
      vi.advanceTimersByTime(3000);

      battle('fight');
      fire('command:7');
      fire('eventsub:onfollow');
      expect(shown()).toEqual([]);
      vi.advanceTimersByTime(20_000);
      expect(shown()).toEqual([]);
      battle('lost');
      expect(shown()).toEqual([]);
      vi.advanceTimersByTime(5000);
      expect(shown()).toEqual(['command']);
      vi.advanceTimersByTime(3000);
      expect(shown()).toEqual(['follow']);
      // After the defeat they show as always.
      fire('command:7');
      expect(shown()).toEqual(['follow', 'command']);
    });

    it('shows queued alerts one at a time, whatever fired them, and the others at once', async () => {
      await startQueue();
      fire('eventsub:onfollow');
      fire('eventsub:onfollow');
      fire('eventsub:onraid');
      fire('command:7');
      expect(shown()).toEqual(['follow', 'command']);
      vi.advanceTimersByTime(8000);
      expect(shown()).toEqual(['follow']);
      vi.advanceTimersByTime(8000);
      expect(shown()).toEqual(['raid']);
      vi.advanceTimersByTime(2000);
      expect(shown()).toEqual(['raid', 'late']);
      vi.advanceTimersByTime(68_000);
      expect(shown()).toEqual([]);
      fire('eventsub:onfollow');
      expect(shown()).toEqual(['follow']);
    });

    it('goes on as soon as the page says it ended, once every element of the alert did', async () => {
      await startQueue();
      fire('eventsub:onraid');
      fire('eventsub:onfollow');
      pageDone(window);
      expect(shown()).toEqual(['raid']);
      // The test browser loads no page: a window of its own stands for it.
      const raid = {} as Window;
      Object.defineProperty(document.querySelector('#overlay iframe'), 'contentWindow', { value: raid });
      pageDone(raid);
      expect(shown()).toEqual([]);
      vi.advanceTimersByTime(7000);
      expect(shown()).toEqual(['follow']);
      // The time of the page that ended early does not take the next alert away.
      vi.advanceTimersByTime(7900);
      expect(shown()).toEqual(['follow']);
    });

    it('keeps up to 20 waiting, and a trigger without elements never holds the rest', async () => {
      await startQueue();
      fire('eventsub:onbits');
      for (let count = 0; count < 30; count += 1) fire('eventsub:onfollow');
      let alerts = 0;
      while (shown().length && alerts < 50) {
        alerts += 1;
        vi.advanceTimersByTime(8000);
      }
      expect(alerts).toBe(21);
    });

    it('loses no alert of a battle, however many wait, and then takes 20 more as always', async () => {
      await startQueue();
      const stage = { round: '1-1', url: 'https://rungebot.app/giveaways/dragon/', lang: 'es', phase: 'fight', title: '', command: '!join', count: 1, players: [{ name: 'Ana' }], seconds: 60, cry: 0, elapsed: 0 };
      const send = (message: object) => MockWebSocket.instance!.onmessage?.({ data: JSON.stringify(message) } as MessageEvent);
      send({ type: 'GIVEAWAY_STATE', stage });
      for (let count = 0; count < 50; count += 1) fire('eventsub:onfollow');
      expect(shown()).toEqual([]);
      send({ type: 'GIVEAWAY_STATE', stage: null });
      for (let count = 0; count < 30; count += 1) fire('eventsub:onfollow');
      let alerts = 0;
      while (shown().length && alerts < 100) {
        alerts += 1;
        vi.advanceTimersByTime(8000);
      }
      expect(alerts).toBe(70);
    });

    it('goes on when an element cannot be shown', async () => {
      await startQueue();
      const broken = vi.spyOn(document, 'createElement').mockImplementation(() => { throw new Error('broken'); });
      fire('eventsub:onfollow');
      broken.mockRestore();
      fire('eventsub:onfollow');
      expect(shown()).toEqual(['follow']);
    });

    it('does not make an editor test wait', async () => {
      vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
      await startQueue();
      fire('eventsub:onfollow');
      const config = configWith([page('test')]);
      config.triggers[0]!.queued = true;
      MockBroadcastChannel.instance!.dispatch({ type: 'RUNGE_OVERLAY_PREVIEW', token: 'token', config, event: { type: 'COMMAND_EXECUTED', value: { overlayTriggers: ['eventsub:onfollow'] } } });
      expect(shown()).toEqual(['follow', 'test']);
    });
  });

  it('takes same-origin editor tests in preview mode without the WebSocket, reading the text with its voice', async () => {
    const speak = vi.fn();
    vi.stubGlobal('speechSynthesis', { cancel: vi.fn(), speak, getVoices: () => [{ name: 'Microsoft Sabina - Spanish (Mexico)' }, { name: 'Google US English' }] });
    vi.stubGlobal('SpeechSynthesisUtterance', class { volume = 1; voice: unknown; constructor(readonly text: string) {} });
    await startOverlay(configWith([followFrame]), { preview: true });
    expect(MockWebSocket.instance).toBeUndefined();
    const message = {
      type: 'RUNGE_OVERLAY_PREVIEW',
      token: 'token',
      config: configWith([{
        id: 1, position: 0, type: 'text', durationSeconds: 10,
        config: {
          ...plainText(''),
          content: [[
            { text: 'Gracias ' }, { variable: 'USER.displayName' }, { text: ': ' }, { variable: 'MESSAGE' },
            { text: ' / ' }, { variable: 'DATA.user_name' }, { text: ' (' }, { variable: 'EVENT_NAME' }, { text: ')' },
          ]],
          tts: true, ttsVolume: 35, ttsVoice: 'sabina',
        },
      }]),
      event: {
        type: 'COMMAND_EXECUTED', key: null,
        value: {
          data: { user_name: 'ana' }, user: { username: 'ana', displayName: 'Ana' },
          event: { key: 'onfollow', sourceType: 'eventsub', username: 'ana', message: '¡te sigo!' },
          overlayTriggers: ['eventsub:onfollow'],
        },
      },
    };
    window.dispatchEvent(new MessageEvent('message', { origin: 'https://elsewhere.example', source: window, data: message }));
    expect(speak).not.toHaveBeenCalled();
    window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, source: window, data: message }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]![0]).toMatchObject({
      text: 'Gracias Ana: ¡te sigo! / ana (onfollow)', volume: 0.35, voice: { name: 'Microsoft Sabina - Spanish (Mexico)' },
    });
    expect(document.querySelector('[aria-label="Overlay text"]')?.textContent).toBe('Gracias Ana: ¡te sigo! / ana (onfollow)');
  });

  describe('voices the browser lists late', () => {
    const SABINA = { name: 'Microsoft Sabina - Spanish (Mexico)' };
    const ttsText = (text: string, voice?: string): Element => ({
      id: 1, position: 0, type: 'text', durationSeconds: 10, config: { ...plainText(text), tts: true, ttsVolume: 100, ttsVoice: voice },
    });
    const stubVoices = () => {
      const voices: Array<{ name: string }> = [];
      const listeners = new Set<() => void>();
      const speak = vi.fn();
      vi.stubGlobal('speechSynthesis', {
        cancel: vi.fn(),
        speak,
        getVoices: () => voices,
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
      });
      vi.stubGlobal('SpeechSynthesisUtterance', class { volume = 1; voice: unknown; constructor(readonly text: string) {} });
      const load = () => {
        voices.push(SABINA);
        [...listeners].forEach((listener) => listener());
      };
      return { speak, load, listeners };
    };
    const startWith = async (elements: Element[]) => {
      await startOverlay(configWith(elements));
      vi.useFakeTimers();
    };
    const fire = () => MockWebSocket.instance!.onmessage?.(fired(['eventsub:onfollow']));
    const spoken = (speak: ReturnType<typeof vi.fn>) => speak.mock.calls.map(([utterance]) => utterance as { text: string; voice?: { name: string } });

    it('waits for them before the first reading, so it uses the chosen voice, in order', async () => {
      const { speak, load, listeners } = stubVoices();
      await startWith([ttsText('first', 'sabina'), { ...ttsText('second'), id: 2, position: 1 }]);
      fire();
      await vi.advanceTimersByTimeAsync(0);
      expect(speak).not.toHaveBeenCalled();

      load();
      await vi.advanceTimersByTimeAsync(0);
      expect(spoken(speak).map(({ text, voice }) => [text, voice?.name])).toEqual([['first', SABINA.name], ['second', undefined]]);
      expect(listeners.size).toBe(0);

      fire();
      expect(spoken(speak)[2]).toMatchObject({ text: 'first', voice: SABINA });
    });

    it('waits 2 seconds only once when they never come, and then reads at once with the default voice', async () => {
      const { speak, listeners } = stubVoices();
      await startWith([ttsText('hola', 'sabina')]);
      fire();
      await vi.advanceTimersByTimeAsync(1999);
      expect(speak).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(spoken(speak)).toEqual([expect.objectContaining({ text: 'hola', voice: undefined })]);
      expect(listeners.size).toBe(0);

      fire();
      expect(speak).toHaveBeenCalledTimes(2);
    });
  });
});
