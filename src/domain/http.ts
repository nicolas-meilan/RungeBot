/** One HTTP request of a command (url=(...)). */
export type HttpRequest = {
  method: string;
  url: string;
  headers: Record<string, string>;
  /** Sent as JSON. */
  body?: unknown;
  timeoutMs: number;
  /** Largest request or response body, in bytes. */
  maxBytes: number;
};

/** Any status, including redirects (they are never followed) and errors. */
export type HttpResponse = {
  status: number;
  data: unknown;
};

/** The request failed without a usable response: network error, timeout, or a body too large. */
export class HttpRequestError extends Error {
  public constructor(
    message: string,
    /** The response, when the failure came after one arrived. */
    public readonly response?: HttpResponse,
    /** No response arrived within the request's timeoutMs. */
    public readonly timedOut = false,
  ) {
    super(message);
    this.name = 'HttpRequestError';
  }
}

/** Recognized by name, so it works across module instances (tests reset modules). */
export const isHttpRequestError = (error: unknown): error is HttpRequestError => (
  error instanceof Error && error.name === 'HttpRequestError'
);

/** Sends the HTTP requests of commands. Rejects only with HttpRequestError. */
export interface HttpClient {
  request: (request: HttpRequest) => Promise<HttpResponse>;
}
