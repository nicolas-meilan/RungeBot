import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDesktopTelemetry, TELEMETRY_STATE_FILE } from '../../../apps/desktop/src/desktopTelemetry';

interface SentEvent {
  event: string;
  distinct_id: string;
  properties: Record<string, unknown>;
}

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runge-telemetry-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const setup = (key = 'phc_test') => {
  const events: SentEvent[] = [];
  const fetch = vi.fn(async (_url: string, options: { body?: unknown }) => {
    const body = options.body;
    const text = typeof body === 'string' ? body : gunzipSync(Buffer.from(await new Response(body as ConstructorParameters<typeof Response>[0]).arrayBuffer())).toString();
    events.push(...(JSON.parse(text) as { batch: SentEvent[] }).batch);
    return { status: 200, text: async () => '{}', json: async () => ({}), headers: { get: () => null } };
  });
  const telemetry = createDesktopTelemetry({
    key,
    host: 'https://eu.i.posthog.com',
    dir,
    baseProperties: { version: '1.2.3', process: 'main' },
    knownValues: () => ['streamer'],
    fetch: fetch as never,
  });
  return { telemetry, events, fetch };
};

describe('createDesktopTelemetry', () => {
  it('sends nothing until the server says an account accepted, then remembers it for the next start', async () => {
    const first = setup();
    first.telemetry.captureError(new Error('before ready'));
    first.telemetry.update({ installationId: 'install-1', active: true });
    first.telemetry.captureError(new Error('Channel streamer failed at C:\\Users\\sebas\\x'), { source: 'server_start' });
    await first.telemetry.shutdown(1000);
    expect(first.events).toHaveLength(1);
    expect(first.events[0]).toMatchObject({ event: '$exception', distinct_id: 'install-1', properties: { version: '1.2.3', source: 'server_start' } });
    // The SDK also sends the source lines around each frame: here those of this file, so only the message is checked.
    const [exception] = first.events[0].properties.$exception_list as Array<{ value: string }>;
    expect(exception.value).toBe('Channel [redacted] failed at C:\\Users\\[user]\\x');

    const next = setup();
    next.telemetry.track('desktop_event');
    await next.telemetry.shutdown(1000);
    expect(next.events.map(({ event }) => event)).toEqual(['desktop_event']);
  });

  it('stops sending when the server says no account accepts any more', async () => {
    const { telemetry, events } = setup();
    telemetry.update({ installationId: 'install-1', active: true });
    telemetry.update({ installationId: 'install-1', active: false });
    telemetry.track('after');
    await telemetry.shutdown(1000);
    expect(events).toEqual([]);
    expect(JSON.parse(fs.readFileSync(path.join(dir, TELEMETRY_STATE_FILE), 'utf8'))).toEqual({ installationId: 'install-1', active: false });
  });

  it('forgets the state when the server has no telemetry, and ignores a broken file', async () => {
    fs.writeFileSync(path.join(dir, TELEMETRY_STATE_FILE), '{oops');
    const { telemetry, fetch } = setup();
    telemetry.track('broken_file');
    telemetry.update({ installationId: 'install-1', active: true });
    telemetry.update({ active: false });
    expect(fs.existsSync(path.join(dir, TELEMETRY_STATE_FILE))).toBe(false);
    telemetry.track('no_telemetry');
    await telemetry.shutdown(1000);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('without a key, never writes the state nor sends', async () => {
    const { telemetry, fetch } = setup('');
    telemetry.update({ installationId: 'install-1', active: true });
    telemetry.captureError(new Error('boom'));
    await telemetry.shutdown(1000);
    expect(fs.existsSync(path.join(dir, TELEMETRY_STATE_FILE))).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
