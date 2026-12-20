import { http, HttpResponse } from 'msw';
import { gunzipSync } from 'node:zlib';
import posthog from 'posthog-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  capturePanelError, startPanelTelemetry, stopPanelTelemetry, trackPanelEvent, type EnabledPanelTelemetry,
} from '../../apps/web/src/telemetry/telemetryClient';
import { network } from './helpers';

/** The desktop window's user agent: posthog-js takes its "RungeBot/" for a crawler's "bot/". */
const DESKTOP_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) RungeBot/0.3.7 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36';
const KEY = 'phc_real';
const OPT_OUT_KEY = `__ph_opt_in_out_${KEY}`;

const settings = (accountId: string): EnabledPanelTelemetry => ({
  enabled: true, key: KEY, host: 'https://posthog.test', installationId: 'install-1', accountId,
});

/** PostHog answers any origin, the preflight of each request too. */
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

interface SentEvent { event: string; properties: Record<string, unknown> }
let sent: SentEvent[] = [];

const sentEvents = (name: string) => sent.filter(({ event }) => event === name);

beforeEach(() => {
  sent = [];
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(DESKTOP_USER_AGENT);
  network.use(http.options('https://posthog.test/*', () => new HttpResponse(null, { status: 204, headers: CORS })), http.post('https://posthog.test/*', async ({ request }) => {
    const body = Buffer.from(await request.arrayBuffer());
    const text = (body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body).toString('utf8');
    const parsed = JSON.parse(text) as SentEvent | SentEvent[] | { batch: SentEvent[] };
    sent.push(...(Array.isArray(parsed) ? parsed : 'batch' in parsed ? parsed.batch : [parsed]));
    return HttpResponse.json({ status: 1 }, { headers: CORS });
  }));
});

afterEach(() => {
  stopPanelTelemetry();
  vi.restoreAllMocks();
});

/** With the real posthog-js: what leaves the panel, not what the panel asks for. */
describe('panel telemetry with posthog-js', () => {
  it('sends from the desktop app, again after a logout, and clears an opt-out stored by older versions', async () => {
    window.localStorage.setItem(OPT_OUT_KEY, '0');
    const load = async () => ({ default: posthog });

    expect(await startPanelTelemetry(settings('account-1'), { mode: 'desktop', version: '0.3.8' }, () => ['first'], load)).toBe(true);
    trackPanelEvent('page_viewed', { page: '/channels/$channelId/', language: 'es' });
    await vi.waitFor(() => expect(sentEvents('page_viewed')).toHaveLength(1), { timeout: 8000 });
    expect(sentEvents('page_viewed')[0].properties).toMatchObject({
      distinct_id: 'install-1', channel_id: 'account-1', mode: 'desktop', version: '0.3.8', page: '/channels/$channelId/',
    });
    expect(sentEvents('page_viewed')[0].properties).not.toHaveProperty('$browser_type');
    expect(window.localStorage.getItem(OPT_OUT_KEY)).toBeNull();

    stopPanelTelemetry();
    trackPanelEvent('page_viewed', { page: 'stopped' });
    expect(window.localStorage.getItem(OPT_OUT_KEY)).toBeNull();

    // Another account of the same page: its events, and its names out of the errors.
    expect(await startPanelTelemetry(settings('account-2'), { mode: 'desktop', version: '0.3.8' }, () => ['second'], load)).toBe(true);
    trackPanelEvent('panel_action', { action: 'commands', method: 'POST' });
    capturePanelError(new Error('second broke'));
    await vi.waitFor(() => {
      expect(sentEvents('panel_action')).toHaveLength(1);
      expect(sentEvents('$exception')).toHaveLength(1);
    }, { timeout: 8000 });
    expect(sentEvents('panel_action')[0].properties).toMatchObject({ channel_id: 'account-2' });
    expect(JSON.stringify(sentEvents('$exception')[0].properties.$exception_list)).not.toContain('second');
    expect(sentEvents('page_viewed')).toHaveLength(1);
  }, 20_000);
});
