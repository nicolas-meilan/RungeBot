import {
  serverProcessMessageSchema,
  type ServerControlMessage,
  type ServerStartFailure,
} from '@runge-bot/contracts/serverProcess';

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
}

export interface ServerHost {
  /** Starts the server and resolves once it listens. Rejects with ServerStartFailed or ServerStartCancelled. */
  start: () => Promise<ServerReady>;
  /** Asks the server to shut down and waits for it; after `timeoutMs` it is killed. Does nothing if none runs. */
  stop: (timeoutMs: number) => Promise<void>;
  /** Called when a server that was ready exits without being asked to. */
  onCrash: (listener: (code: number) => void) => void;
}

interface ServerRun {
  child: ServerChild;
  exited: Promise<number>;
  stopRequested: boolean;
}

/** Runs one server process at a time and follows its messages (@runge-bot/contracts/serverProcess). */
export const createServerHost = (fork: ForkServer): ServerHost => {
  let current: ServerRun | undefined;
  let crashListener: ((code: number) => void) | undefined;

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
    };
    current = run;
    let outcome: 'pending' | 'ready' | 'failed' = 'pending';

    child.onMessage((raw) => {
      const parsed = serverProcessMessageSchema.safeParse(raw);
      if (!parsed.success || outcome !== 'pending') return;
      const message = parsed.data;
      if (message.type === 'ready') {
        outcome = 'ready';
        resolve({ url: message.url, channels: message.channels });
      } else if (message.type === 'failed') {
        outcome = 'failed';
        reject(new ServerStartFailed(message.reason, message.message));
      }
    });
    child.onExit((code) => {
      if (current === run) current = undefined;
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

  return {
    start,
    stop,
    onCrash: (listener) => { crashListener = listener; },
  };
};
