import {
  serverProcessMessageSchema,
  type BackupLabel,
  type OverlayUrl,
  type ServerControlMessage,
  type ServerNotice,
  type ServerProcessMessage,
  type ServerStartFailure,
  type TelemetryStatus,
} from '@runge-bot/contracts/serverProcess';

/** How long a request may take: a backup copies the whole database. */
const REQUEST_TIMEOUT_MS = { backup: 60_000, 'overlay-urls': 10_000 } as const;

/** The server's child process (an Electron utility process), as far as the host uses it. */
export interface ServerChild {
  send: (message: ServerControlMessage) => void;
  onMessage: (listener: (message: unknown) => void) => void;
  onExit: (listener: (code: number) => void) => void;
  kill: () => void;
}

/** Starts a new server process. */
export type ForkServer = () => ServerChild;

/** The server could not start: it said why (`failed`), or it exited before `ready`. */
export class ServerStartFailed extends Error {
  constructor(readonly reason: ServerStartFailure, message: string) {
    super(message);
    this.name = 'ServerStartFailed';
  }
}

/** stop() ran before the server got ready. */
export class ServerStartCancelled extends Error {
  constructor() {
    super('The server was stopped while it started.');
    this.name = 'ServerStartCancelled';
  }
}

export interface ServerReady {
  url?: string;
  channels: string[];
  /** Whether the server sends anonymous statistics, and the installation's ID (absent without telemetry). */
  telemetry?: TelemetryStatus;
}

export interface ServerHost {
  /** Starts the server and resolves once it listens. Rejects with ServerStartFailed or ServerStartCancelled. */
  start: () => Promise<ServerReady>;
  /** Asks the server to shut down and waits for it; after `timeoutMs` it is killed. Does nothing if none runs. */
  stop: (timeoutMs: number) => Promise<void>;
  /** Called when a server that was ready exits without being asked to. */
  onCrash: (listener: (code: number) => void) => void;
  /** Called with each notice of the running server (an account that has to log in again, a channel that failed). */
  onNotice: (listener: (notice: ServerNotice) => void) => void;
  /** Whether a server is ready and not stopping: only then it answers requests. */
  isReady: () => boolean;
  /** Asks the running server for a database backup; resolves with its path. */
  backup: (label: BackupLabel) => Promise<string>;
  /** Asks the running server for every channel's overlay URL. */
  overlayUrls: () => Promise<OverlayUrl[]>;
}

interface PendingRequest {
  resolve: (message: ServerProcessMessage) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface ServerRun {
  child: ServerChild;
  exited: Promise<number>;
  stopRequested: boolean;
  ready: boolean;
  pending: Map<number, PendingRequest>;
}

/** Runs one server process at a time and follows its messages (@runge-bot/contracts/serverProcess). */
export const createServerHost = (fork: ForkServer): ServerHost => {
  let current: ServerRun | undefined;
  let crashListener: ((code: number) => void) | undefined;
  let noticeListener: ((notice: ServerNotice) => void) | undefined;
  let nextRequestId = 1;

  const settle = (run: ServerRun, message: ServerProcessMessage & { id: number }) => {
    const request = run.pending.get(message.id);
    if (!request) return;
    run.pending.delete(message.id);
    clearTimeout(request.timer);
    request.resolve(message);
  };

  const rejectPending = (run: ServerRun, message: string) => {
    for (const request of run.pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error(message));
    }
    run.pending.clear();
  };

  const start = () => new Promise<ServerReady>((resolve, reject) => {
    if (current) {
      reject(new Error('The server is already running.'));
      return;
    }
    const child = fork();
    let markExited: (code: number) => void = () => undefined;
    const run: ServerRun = {
      child,
      exited: new Promise<number>((resolveExit) => { markExited = resolveExit; }),
      stopRequested: false,
      ready: false,
      pending: new Map(),
    };
    current = run;
    let outcome: 'pending' | 'ready' | 'failed' = 'pending';

    child.onMessage((raw) => {
      const parsed = serverProcessMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const message = parsed.data;
      if (message.type === 'notice') {
        if (outcome === 'ready') noticeListener?.(message.notice);
        return;
      }
      if ('id' in message) {
        settle(run, message);
        return;
      }
      if (outcome !== 'pending') return;
      if (message.type === 'ready') {
        outcome = 'ready';
        run.ready = true;
        resolve({ url: message.url, channels: message.channels, telemetry: message.telemetry });
      } else if (message.type === 'failed') {
        outcome = 'failed';
        reject(new ServerStartFailed(message.reason, message.message));
      }
    });
    child.onExit((code) => {
      if (current === run) current = undefined;
      run.ready = false;
      rejectPending(run, 'The server stopped.');
      markExited(code);
      if (outcome === 'pending') {
        reject(run.stopRequested
          ? new ServerStartCancelled()
          : new ServerStartFailed('unknown', `The server stopped while starting (exit code ${code}).`));
      } else if (outcome === 'ready' && !run.stopRequested) {
        crashListener?.(code);
      }
    });
  });

  const stop = async (timeoutMs: number) => {
    const run = current;
    if (!run) return;
    if (!run.stopRequested) {
      run.stopRequested = true;
      run.ready = false;
      rejectPending(run, 'The server is stopping.');
      run.child.send({ type: 'shutdown' });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), timeoutMs); });
    const result = await Promise.race([run.exited, timedOut]);
    clearTimeout(timer);
    if (result === 'timeout') {
      run.child.kill();
      await run.exited;
    }
  };

  /** Sends a request to the ready server and waits for its answer (same id). */
  const request = (control: Exclude<ServerControlMessage, { type: 'shutdown' }>['type'], build: (id: number) => ServerControlMessage) => (
    new Promise<ServerProcessMessage>((resolve, reject) => {
      const run = current;
      if (!run?.ready) {
        reject(new Error('The server is not running.'));
        return;
      }
      const id = nextRequestId++;
      const timer = setTimeout(() => {
        run.pending.delete(id);
        reject(new Error(`The server did not answer the ${control} request.`));
      }, REQUEST_TIMEOUT_MS[control]);
      run.pending.set(id, { resolve, reject, timer });
      run.child.send(build(id));
    })
  );

  const failedRequest = (message: ServerProcessMessage) => (
    new Error(message.type === 'request-failed' ? message.message : `Unexpected answer: ${message.type}.`)
  );

  return {
    start,
    stop,
    onCrash: (listener) => { crashListener = listener; },
    onNotice: (listener) => { noticeListener = listener; },
    isReady: () => current?.ready ?? false,
    backup: async (label) => {
      const answer = await request('backup', (id) => ({ type: 'backup', id, label }));
      if (answer.type !== 'backup-done') throw failedRequest(answer);
      return answer.file;
    },
    overlayUrls: async () => {
      const answer = await request('overlay-urls', (id) => ({ type: 'overlay-urls', id }));
      if (answer.type !== 'overlay-urls') throw failedRequest(answer);
      return answer.urls;
    },
  };
};
