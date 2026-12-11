/** Where the page caught an error: the server's schema (contracts/overlay.ts, overlayErrorReportSchema) has the same. */
export type OverlayErrorSource = 'error' | 'unhandledrejection' | 'config' | 'events';

/** How many errors one page load reports at most: a broken overlay in OBS must not flood the server. */
export const MAX_ERROR_REPORTS = 5;

const text = (value: unknown, max: number): string | undefined => (typeof value === 'string' && value ? value.slice(0, max) : undefined);

/**
 * Sends the page's errors to the server (POST `url`), which reports them only when the installation shares anonymous
 * statistics; the server takes the token out. Only a name, a message, and a stack: never the page's content.
 */
export const createErrorReporter = (url: string) => {
  let sent = 0;
  return (error: unknown, source: OverlayErrorSource): void => {
    if (sent >= MAX_ERROR_REPORTS) return;
    sent += 1;
    const known = error instanceof Error ? error : undefined;
    const body = {
      name: text(known?.name, 100),
      message: text(known ? known.message : String(error), 1000) ?? 'Unknown error',
      stack: text(known?.stack, 8000),
      source,
    };
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
    }).catch(() => undefined);
  };
};

/** Reports the uncaught errors and rejections of the page. Returns the reporter, for the errors the page catches. */
export const installErrorReporting = (url: string): ReturnType<typeof createErrorReporter> => {
  const report = createErrorReporter(url);
  window.addEventListener('error', (event: ErrorEvent) => report(event.error ?? event.message, 'error'));
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => report(event.reason, 'unhandledrejection'));
  return report;
};
