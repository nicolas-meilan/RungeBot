export interface RestartPolicyOptions {
  /** Restarts allowed inside the window. */
  maxRestarts?: number;
  windowMs?: number;
  now?: () => number;
}

export interface RestartPolicy {
  /** Whether the server may be started again after a crash. A yes counts as a restart. */
  tryRestart: () => boolean;
}

/** Restarts a crashed server up to `maxRestarts` times in any `windowMs` (by default, 3 per minute). */
export const createRestartPolicy = ({
  maxRestarts = 3,
  windowMs = 60_000,
  now = Date.now,
}: RestartPolicyOptions = {}): RestartPolicy => {
  let restarts: number[] = [];
  return {
    tryRestart: () => {
      const time = now();
      restarts = restarts.filter((restart) => time - restart < windowMs);
      if (restarts.length >= maxRestarts) return false;
      restarts.push(time);
      return true;
    },
  };
};
