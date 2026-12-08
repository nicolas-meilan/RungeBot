import { afterEach, describe, expect, it, vi } from 'vitest';

class MockWebSocket {
  static instance: MockWebSocket;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  close = vi.fn();
  constructor(public url: string) { MockWebSocket.instance = this; }
}

const sampleConfig = {
  width: 1280,
  height: 720,
  events: [{ source: 'eventsub', eventKey: 'onfollow', enabled: true, actions: [{
    id: 1, position: 0, type: 'iframe', durationSeconds: 10,
    config: { url: 'https://alerts.example/follow', layout: { x: 100, y: 50, width: 500, height: 300 } }, assets: [],
  }] }],
};

describe('overlay browser runtime', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    delete window.RUNGE_OVERLAY;
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('loads config, runs matching triggers in positioned iframes, refreshes config, and stops on expired token', async () => {
    document.body.innerHTML = '<main id="overlay"></main>';
    window.RUNGE_OVERLAY = { eventsUrl: 'ws://localhost/events/token', configUrl: '/overlay/token/config' };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => sampleConfig });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal('crypto', { randomUUID: () => 'action-id' });

    await import('../../apps/overlay/src/main');
    await vi.waitFor(() => expect(document.body.dataset.state).toBe('ready'));
    expect(document.documentElement.style.getPropertyValue('--overlay-width')).toBe('1280');
    expect(MockWebSocket.instance.url).toBe('ws://localhost/events/token');

    MockWebSocket.instance.onmessage?.({ data: '{bad json' } as MessageEvent);
    MockWebSocket.instance.onmessage?.({ data: JSON.stringify({ type: 'COMMAND_EXECUTED', value: { overlayTriggers: [{ source: 'eventsub', eventKey: 'ONFOLLOW' }] } }) } as MessageEvent);
    const frame = await vi.waitFor(() => {
      const node = document.querySelector<HTMLElement>('[data-action-id="action-id"]');
      expect(node).toBeTruthy();
      return node!.querySelector('iframe')!;
    });
    expect(frame.src).toBe('https://alerts.example/follow');
    expect(frame.hasAttribute('sandbox')).toBe(false);
    expect(frame.parentElement?.style.left).toBe('7.8125%');

    MockWebSocket.instance.onmessage?.({ data: JSON.stringify({ type: 'OVERLAY_CONFIG_CHANGED' }) } as MessageEvent);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    MockWebSocket.instance.onclose?.({ code: 1008 } as CloseEvent);
    expect(document.body.dataset.state).toBe('token-expired');
    expect(MockWebSocket.instance.close).not.toHaveBeenCalled();
  });

  it('reports a config error when the public configuration cannot be loaded', async () => {
    document.body.innerHTML = '<main id="overlay"></main>';
    window.RUNGE_OVERLAY = { eventsUrl: 'ws://localhost/events/token', configUrl: '/overlay/token/config' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    vi.stubGlobal('WebSocket', MockWebSocket);
    await import('../../apps/overlay/src/main');
    await vi.waitFor(() => expect(document.body.dataset.state).toBe('config-error'));
  });
});
