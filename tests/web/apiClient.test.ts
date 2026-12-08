import { http, HttpResponse } from 'msw';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { ApiError, apiRequest, apiUpload } from '../../apps/web/src/api/apiClient';
import { network } from './helpers';

const schema = z.object({ name: z.string() });

describe('apiRequest', () => {
  it('sends JSON with the cookie and validates the answer', async () => {
    let seen: { method: string; type: string | null; body: unknown; credentials: string } | undefined;
    network.use(http.put('/api/thing', async ({ request }) => {
      seen = { method: request.method, type: request.headers.get('content-type'), body: await request.json(), credentials: request.credentials };
      return HttpResponse.json({ name: 'ok', extra: 1 });
    }));
    await expect(apiRequest('/api/thing', schema, { method: 'PUT', body: { a: 1 } })).resolves.toEqual({ name: 'ok' });
    expect(seen).toEqual({ method: 'PUT', type: 'application/json', body: { a: 1 }, credentials: 'same-origin' });
  });

  it('answers nothing without a schema', async () => {
    network.use(http.delete('/api/thing', () => new HttpResponse(null, { status: 204 })));
    await expect(apiRequest('/api/thing', undefined, { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('throws the server message with the status', async () => {
    network.use(http.get('/api/thing', () => HttpResponse.json({ statusCode: 400, message: 'The command !hi already exists.' }, { status: 400 })));
    const error = await apiRequest('/api/thing', schema).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, message: 'The command !hi already exists.' });
  });

  it('joins a list of messages and falls back to one for the status', async () => {
    network.use(
      http.get('/api/list', () => HttpResponse.json({ message: ['a is wrong.', 'b is wrong.'] }, { status: 400 })),
      http.get('/api/text', () => new HttpResponse('Service Unavailable', { status: 503 })),
      http.get('/api/other', () => new HttpResponse(null, { status: 418 })),
    );
    await expect(apiRequest('/api/list', schema)).rejects.toMatchObject({ message: 'a is wrong. b is wrong.' });
    await expect(apiRequest('/api/text', schema)).rejects.toMatchObject({ status: 503, message: 'The bot is not running here.' });
    await expect(apiRequest('/api/other', schema)).rejects.toMatchObject({ message: 'The server answered 418.' });
  });

  it('rejects an answer that does not match the contract', async () => {
    network.use(http.get('/api/thing', () => HttpResponse.json({ name: 3 })));
    await expect(apiRequest('/api/thing', schema)).rejects.toMatchObject({
      message: 'The server answered something this panel does not understand.',
    });
  });
});

describe('apiUpload', () => {
  it('sends file bytes with their content type and encoded name, then validates the response', async () => {
    let seen: { method: string; type: string | null; name: string | null; fileType: string | null; body: string; credentials: string } | undefined;
    network.use(http.post('/api/overlay/assets', async ({ request }) => {
      seen = {
        method: request.method,
        type: request.headers.get('content-type'),
        name: request.headers.get('x-file-name'),
        fileType: request.headers.get('x-file-type'),
        body: await request.text(),
        credentials: request.credentials,
      };
      return HttpResponse.json({ name: 'alert.html' });
    }));
    const file = new File(['<h1>alert</h1>'], 'alerts/alert.wav', { type: 'audio/x-wav' });
    await expect(apiUpload('/api/overlay/assets', file, schema)).resolves.toEqual({ name: 'alert.html' });
    expect(seen).toEqual({
      method: 'POST', type: 'application/octet-stream', name: 'alerts%2Falert.wav', fileType: 'audio/x-wav', body: '<h1>alert</h1>', credentials: 'same-origin',
    });
  });

  it('sends only the bytes when the file needs no name', async () => {
    let headers: Headers | undefined;
    network.use(http.post('/api/import', ({ request }) => { headers = request.headers; return HttpResponse.json({ name: 'ok' }); }));
    await apiUpload('/api/import', new File(['zip'], 'streamer.zip', { type: 'application/zip' }), schema, { named: false });
    expect(headers?.get('x-file-name')).toBeNull();
    expect(headers?.get('x-file-type')).toBeNull();
    expect(headers?.get('content-type')).toBe('application/octet-stream');
  });

  it('surfaces upload failures and rejects an invalid response contract', async () => {
    network.use(
      http.post('/api/upload/error', () => HttpResponse.json({ message: 'Unsupported file.' }, { status: 400 })),
      http.post('/api/upload/invalid', () => HttpResponse.json({ name: 3 })),
    );
    const file = new File(['content'], 'test.html', { type: 'text/html' });
    await expect(apiUpload('/api/upload/error', file, schema)).rejects.toMatchObject({ status: 400, message: 'Unsupported file.' });
    await expect(apiUpload('/api/upload/invalid', file, schema)).rejects.toMatchObject({ message: 'The server answered something this panel does not understand.' });
  });
});
