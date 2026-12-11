import { gunzipSync } from 'zlib';
import { describe, expect, it, vi } from 'vitest';
import { createPostHogTelemetry } from '../../../apps/server/src/services/posthogTelemetry';

interface SentEvent {
  event: string;
  distinct_id: string;
  properties: Record<string, unknown>;
  options?: Record<string, unknown>;
}

/** The real SDK with a fetch that keeps the batches instead of sending them. */
const setup = (now = () => 0) => {
  const events: SentEvent[] = [];
  const urls: string[] = [];
  const fetch = vi.fn(async (url: string, options: { body?: unknown }) => {
    urls.push(url);
    const body = options.body;
    const text = typeof body === 'string' ? body : gunzipSync(Buffer.from(await new Response(body as ConstructorParameters<typeof Response>[0]).arrayBuffer())).toString();
    events.push(...(JSON.parse(text) as { batch: SentEvent[] }).batch);
    return { status: 200, text: async () => '{}', json: async () => ({}), headers: { get: () => null } };
  });
  const telemetry = createPostHogTelemetry(
    { key: 'phc_test', host: 'https://eu.i.posthog.com', installationId: 'install-1', knownValues: () => ['streamer'] },
    { baseProperties: { version: '1.2.3', mode: 'desktop', unset: undefined }, fetch: fetch as never, now },
  );
  return { telemetry, events, urls };
};

describe('createPostHogTelemetry', () => {
  it('sends anonymous events of the installation with the base properties, without GeoIP', async () => {
    const { telemetry, events, urls } = setup();
    telemetry.track('app_started', { channels: 2 });
    await telemetry.shutdown(1000);

    expect(urls.every((url) => url.startsWith('https://eu.i.posthog.com/'))).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: 'app_started',
      distinct_id: 'install-1',
      properties: { version: '1.2.3', mode: 'desktop', channels: 2, $geoip_disable: true },
      // Without a person profile: the SDK moves $process_person_profile here.
      options: { process_person_profile: false },
    });
    expect(events[0].properties).not.toHaveProperty('unset');
  });

  it('redacts the message, paths, and source lines of an error, and sends the same error once an hour', async () => {
    let time = 0;
    const { telemetry, events } = setup(() => time);
    const error = new Error('Login of streamer failed: Bearer abc123def456 at C:\\Users\\sebas\\AppData\\x.db');
    error.stack = `Error: ${error.message}\n    at run (C:\\Users\\sebas\\AppData\\Local\\RungeBot\\server.js:10:5)\n    at next (/home/sebas/app/main.js:3:1)`;
    telemetry.captureError(error, { source: 'test' });
    telemetry.captureError(error, { source: 'test' });
    time += 60 * 60 * 1000;
    telemetry.captureError(error, { source: 'test' });
    await telemetry.shutdown(1000);

    expect(events.map(({ event }) => event)).toEqual(['$exception', '$exception']);
    const [exception] = events[0].properties.$exception_list as Array<{ value: string; stacktrace: { frames: Array<Record<string, unknown>> } }>;
    const sent = JSON.stringify(events[0]);
    for (const secret of ['sebas', 'streamer', 'abc123def456']) expect(sent).not.toContain(secret);
    expect(exception.value).toBe('Login of [redacted] failed: Bearer [redacted] at C:\\Users\\[user]\\AppData\\x.db');
    expect(exception.stacktrace.frames.map((frame) => frame.function)).toEqual(['next', 'run']);
    expect(events[0]).toMatchObject({ properties: { source: 'test', version: '1.2.3' }, options: { process_person_profile: false } });
  });

  it('never throws, also once stopped', async () => {
    const { telemetry } = setup();
    await telemetry.shutdown(100);
    expect(() => telemetry.track('late')).not.toThrow();
    expect(() => telemetry.captureError(new Error('late'))).not.toThrow();
  });
});
