import type { z } from 'zod';
import i18n from '../i18n';
import { trackApiAction } from '../telemetry/telemetryClient';

/** A failed API call: its HTTP status and the message to show (the server's, which is the chat's). */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export const isApiError = (error: unknown, status?: number): error is ApiError => (
  error instanceof ApiError && (status === undefined || error.status === status)
);

const FALLBACK_MESSAGES = {
  401: 'errors.status401',
  403: 'errors.status403',
  404: 'errors.status404',
  503: 'errors.status503',
} as const;

/** A message for a status the server sent no message with. */
const statusMessage = (status: number): string => (
  status in FALLBACK_MESSAGES
    ? i18n.t(FALLBACK_MESSAGES[status as keyof typeof FALLBACK_MESSAGES])
    : i18n.t('errors.status', { status })
);

/** Nest answers errors with `{ message }`, a string or (for validation) a list. */
const readErrorMessage = async (response: Response): Promise<string> => {
  try {
    const body: unknown = await response.json();
    const message = (body as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message) return message;
    if (Array.isArray(message) && message.length) return message.join(' ');
  } catch {
    // Not JSON: fall back to a message for the status.
  }
  return statusMessage(response.status);
};

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** A POST that writes nothing, so it is not counted as something the person did. */
  silent?: boolean;
}

/**
 * Calls the panel API with the session cookie. Answers that are not 2xx throw an ApiError; with a
 * schema, the body is validated, so a change in the API fails here and not deep in a screen.
 */
export async function apiRequest<T>(path: string, schema: z.ZodType<T>, options?: RequestOptions): Promise<T>;
export async function apiRequest(path: string, schema?: undefined, options?: RequestOptions): Promise<void>;
export async function apiRequest<T>(path: string, schema?: z.ZodType<T>, options: RequestOptions = {}): Promise<T | void> {
  const hasBody = options.body !== undefined;
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(options.body) : undefined,
  });
  if (!response.ok) throw new ApiError(response.status, await readErrorMessage(response));
  if (options.method && options.method !== 'GET' && !options.silent) trackApiAction(options.method, path);
  if (!schema) return;
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new ApiError(response.status, i18n.t('errors.badAnswer'));
  return parsed.data;
}

/**
 * Sends a file as the raw body (no JSON) with the panel session and validates the answer. A file
 * upload names itself through `X-File-Name` and `X-File-Type`; an import sends only the bytes.
 */
export const apiUpload = async <T>(path: string, file: File, schema: z.ZodType<T>, options: { named?: boolean } = {}): Promise<T> => {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/octet-stream',
      ...(options.named === false ? {} : {
        'X-File-Name': encodeURIComponent(file.name),
        ...(file.type ? { 'X-File-Type': file.type } : {}),
      }),
    },
    body: file,
  });
  if (!response.ok) throw new ApiError(response.status, await readErrorMessage(response));
  trackApiAction('POST', path);
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new ApiError(response.status, i18n.t('errors.badAnswer'));
  return parsed.data;
};

/** Sends bytes as the raw body with the panel session; the answer has nothing to read. */
export const apiSend = async (path: string, body: Blob): Promise<void> => {
  const response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body });
  if (!response.ok) throw new ApiError(response.status, await readErrorMessage(response));
  trackApiAction('POST', path.split('?')[0]!);
};

/** Downloads a file answer (an export archive) with the panel session. */
export const apiDownload = async (path: string): Promise<Blob> => {
  const response = await fetch(path, { credentials: 'same-origin' });
  if (!response.ok) throw new ApiError(response.status, await readErrorMessage(response));
  trackApiAction('GET', path);
  return response.blob();
};
