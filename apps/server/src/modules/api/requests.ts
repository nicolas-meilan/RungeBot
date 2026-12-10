import type { IncomingMessage } from 'http';
import { PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { PanelSession } from './panelSessions';

/** A request as the API guards see it: Node's request, plus what Express parsed and the guards found. */
export type ApiRequest = IncomingMessage & {
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: unknown;
  panelSession?: PanelSession;
};

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

const hostnameOf = (host: string | undefined): string | undefined => {
  if (!host) return undefined;
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return undefined;
  }
};

/**
 * A request from this machine, addressed to this machine: the loopback address, and a local Host
 * (so a site that rebinds its DNS to 127.0.0.1 is not taken for a local script).
 */
export const isLocalRequest = (request: IncomingMessage): boolean => (
  LOOPBACK_ADDRESSES.has(request.socket.remoteAddress ?? '')
  && LOCAL_HOSTNAMES.has(hostnameOf(request.headers.host) ?? '')
);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whether a request was sent by a page of another site (its Origin is not this host). Without Origin (scripts), it was not. */
export const hasForeignOrigin = (request: IncomingMessage): boolean => {
  const { origin, host } = request.headers;
  if (origin === undefined) return false;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
};

/**
 * Whether a request that changes something comes from a page of this same server: browsers send
 * Origin with every cross-site POST, PUT, PATCH, and DELETE.
 */
export const isSameOriginWrite = (request: IncomingMessage): boolean => (
  SAFE_METHODS.has(request.method ?? 'GET') || !hasForeignOrigin(request)
);

/** A cookie of the request, by name. */
export const readCookie = (request: IncomingMessage, name: string): string | undefined => {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return undefined;
};

/**
 * Reads a raw request body up to `limit` bytes. Controllers call it after the guards, so a request
 * without a session never gets its body buffered; past the limit it fails with 413.
 */
export const readRequestBody = (request: IncomingMessage, limit: number): Promise<Buffer> => new Promise((resolve, reject) => {
  // The JSON parser of the app already read a body sent as application/json.
  if (request.readableEnded) {
    reject(new UnsupportedMediaTypeException('Send the file as the raw body (application/octet-stream), not as JSON.'));
    return;
  }
  const declared = Number(request.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    reject(new PayloadTooLargeException());
    return;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  request.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > limit) {
      request.removeAllListeners('data');
      request.resume();
      reject(new PayloadTooLargeException());
      return;
    }
    chunks.push(chunk);
  });
  request.on('end', () => resolve(Buffer.concat(chunks)));
  request.on('error', reject);
});
