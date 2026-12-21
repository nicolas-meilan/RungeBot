import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '../../../apps/desktop/src/messages';
import { identifyPortHolder, portInUseDialog } from '../../../apps/desktop/src/portInUse';

const PANEL = '<!doctype html><html><head><title>RungeBot</title></head></html>';

/** Answers each path with its body; any other path is a 404 page. */
const answering = (bodies: Record<string, string>) => vi.fn(async (url: unknown) => {
  const body = bodies[new URL(String(url)).pathname];
  return new Response(body ?? '<h1>Not found</h1>', { status: body === undefined ? 404 : 200 });
}) as unknown as typeof fetch;

let server: http.Server | undefined;
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((resolve) => { if (server) server.close(resolve); else resolve(undefined); });
  server = undefined;
});

describe('identifyPortHolder', () => {
  it('recognizes another RungeBot and its version', async () => {
    server = http.createServer((request, response) => {
      response.end(request.url === '/health' ? '{"status":"ok","version":"0.4.1"}' : PANEL);
    });
    await new Promise<void>((resolve) => { server!.listen(0, '127.0.0.1', resolve); });
    expect(await identifyPortHolder((server.address() as AddressInfo).port)).toEqual({ kind: 'rungebot', version: '0.4.1' });
  });

  it.each([
    ['a web page at every path', { '/health': '<h1>Hi</h1>', '/': '<h1>Hi</h1>' }],
    ['a similar /health but another page', { '/health': '{"status":"ok","version":"2.0"}', '/': '<title>Router</title>' }],
    ['another JSON', { '/health': '{"status":"UP"}', '/': PANEL }],
    ['nothing at those paths', {}],
  ])('takes %s for another program', async (_case, bodies) => {
    expect(await identifyPortHolder(6789, answering(bodies as Record<string, string>))).toEqual({ kind: 'other' });
  });

  it('takes a program that does not answer for another one', async () => {
    const failing = vi.fn(async () => { throw new Error('timeout'); }) as unknown as typeof fetch;
    expect(await identifyPortHolder(6789, failing)).toEqual({ kind: 'other' });
  });
});

describe('portInUseDialog', () => {
  it('for another RungeBot offers its panel, and recommends a single installation', () => {
    const { options, choices } = portInUseDialog({ kind: 'rungebot', version: '0.4.1' }, 6789, getMessages('es-AR').portInUse);
    expect(choices).toEqual(['open-panel', 'retry', 'quit']);
    expect(options).toMatchObject({
      message: 'RungeBot ya está abierto', buttons: ['Abrir su panel', 'Reintentar', 'Salir'], cancelId: 2,
    });
    expect(options.detail).toContain('versión 0.4.1');
    expect(options.detail).toContain('una sola instalación');
  });

  it('for another program names the port, and does not offer a panel', () => {
    const { options, choices } = portInUseDialog({ kind: 'other' }, 6789, getMessages('en-US').portInUse);
    expect(choices).toEqual(['retry', 'quit']);
    expect(options).toMatchObject({ buttons: ['Retry', 'Quit'], cancelId: 1 });
    expect(options.detail).toContain('port 6789');
    expect(options.detail).not.toContain('installation');
  });
});
