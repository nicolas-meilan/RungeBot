import type { z } from 'zod';
import i18n from '../i18n';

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
  if (!schema) return;
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new ApiError(response.status, i18n.t('errors.badAnswer'));
  return parsed.data;
}

/** Uploads a raw file without JSON encoding while keeping the panel session and answer validation. */
export const apiUpload = async <T>(path: string, file: File, schema: z.ZodType<T>): Promise<T> => {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  });
  if (!response.ok) throw new ApiError(response.status, await readErrorMessage(response));
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new ApiError(response.status, i18n.t('errors.badAnswer'));
  return parsed.data;
};
