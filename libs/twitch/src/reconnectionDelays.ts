/** The longest wait before each reconnection in a row (ms): quick after a short drop, one minute during a long outage. */
export const RECONNECTION_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000, 60_000];
/** A connection that lasted this long worked: the next drop starts again from the shortest wait. */
export const STABLE_CONNECTION_MS = 60_000;

/**
 * How long to wait before each reconnection. It never gives up: the last wait repeats. Each wait is a
 * random time between half and all of its step, so the channels of a server that lost its connection
 * do not come back all at once.
 */
export class ReconnectionDelays {
  private attempts = 0;
  private connectedAt?: number;

  /** The connection is open and working. */
  public connected(): void {
    this.connectedAt ??= Date.now();
  }

  /** The wait before the next attempt (ms). */
  public next(): number {
    if (this.connectedAt !== undefined && Date.now() - this.connectedAt >= STABLE_CONNECTION_MS) this.attempts = 0;
    this.connectedAt = undefined;
    const longest = RECONNECTION_DELAYS_MS[Math.min(this.attempts, RECONNECTION_DELAYS_MS.length - 1)]!;
    this.attempts += 1;
    return Math.round(longest * (0.5 + Math.random() / 2));
  }
}
