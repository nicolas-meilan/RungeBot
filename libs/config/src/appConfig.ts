import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';
import { PACKAGE_ROOT } from './packageRoot';

const MIN_ENCRYPTION_KEY_LENGTH = 32;
const DEFAULT_AI_TIMEOUT_MS = 30_000;
const DEFAULT_PORT = 6789;
/** Every network interface: a server in a container or a VM is reached from outside it. */
const DEFAULT_HOST = '0.0.0.0';
const DEFAULT_CHANNEL_INACTIVITY_DAYS = 30;
/** PostHog's ingestion host in the EU region, where the RungeBot project lives. */
const DEFAULT_TELEMETRY_HOST = 'https://eu.i.posthog.com';

/** Path of the server route that receives the Twitch login redirect. */
export const LOGIN_CALLBACK_PATH = '/auth/twitch/callback';

/** What one process runs: everything, only the HTTP API (with the overlay), or only the bot. */
export const SERVER_MODES = ['all', 'api', 'bot'] as const;
export type ServerMode = typeof SERVER_MODES[number];

/**
 * How RungeBot is distributed, which picks the Twitch app it logs in with: a server keeps the
 * private (confidential) app's secret; the desktop app ships the public app's client ID only.
 */
export const DISTRIBUTIONS = ['server', 'desktop'] as const;
export type Distribution = typeof DISTRIBUTIONS[number];

/** Whether this installation may send anonymous usage statistics and errors (still only with a key and accepted terms). */
export const TELEMETRY_SWITCHES = ['on', 'off'] as const;

/** How the desktop app was installed, which it tells its server for the statistics. */
export const DESKTOP_PACKAGES = ['setup', 'portable', 'store', 'development'] as const;
export type DesktopPackage = typeof DESKTOP_PACKAGES[number];

/** Empty or blank values count as missing, so a "KEY=" line in .env means "not set". */
const blankToUndefined = (value: unknown) => (
  typeof value === 'string' && value.trim() === '' ? undefined : value
);

const optionalText = z.preprocess(blankToUndefined, z.string().trim().default(''));
const port = z.coerce.number({ error: 'must be a port number' }).int().min(0).max(65_535);
const positiveInteger = (defaultValue: number) => z.preprocess(
  blankToUndefined,
  z.coerce.number({ error: 'must be a number' }).int().positive().default(defaultValue),
);

const envSchema = z.object({
  DATA_DIR: optionalText,
  ASSETS_DIR: optionalText,
  LOG_FILE: optionalText,
  APP_VERSION: optionalText,
  ENCRYPTION_KEY: z.preprocess(
    blankToUndefined,
    z.string({ error: 'is required' })
      .min(MIN_ENCRYPTION_KEY_LENGTH, `must have at least ${MIN_ENCRYPTION_KEY_LENGTH} characters`),
  ),
  DISTRIBUTION: z.preprocess(
    blankToUndefined,
    z.enum(DISTRIBUTIONS, { error: `must be one of ${DISTRIBUTIONS.join(', ')}` }).default('server'),
  ),
  PRIVATE_CLIENT_ID: optionalText,
  PRIVATE_CLIENT_SECRET: optionalText,
  PUBLIC_CLIENT_ID: optionalText,
  LOGIN_REDIRECT_URI: z.preprocess(blankToUndefined, z.url({ error: 'must be a URL' }).optional()),
  PORT: z.preprocess(blankToUndefined, port.default(DEFAULT_PORT)),
  HOST: z.preprocess(blankToUndefined, z.string().trim().default(DEFAULT_HOST)),
  SERVER_MODE: z.preprocess(
    blankToUndefined,
    z.enum(SERVER_MODES, { error: `must be one of ${SERVER_MODES.join(', ')}` }).default('all'),
  ),
  BOT_EVENTS_URL: optionalText,
  AI_TIMEOUT_MS: positiveInteger(DEFAULT_AI_TIMEOUT_MS),
  AI_LOG_TOKEN_USAGE: z.preprocess(
    blankToUndefined,
    z.stringbool({ error: 'must be true or false' }).default(false),
  ),
  CHANNEL_INACTIVITY_DAYS: z.preprocess(
    blankToUndefined,
    z.coerce.number({ error: 'must be a number' }).int().min(0, 'must be 0 or more').default(DEFAULT_CHANNEL_INACTIVITY_DAYS),
  ),
  TELEMETRY: z.preprocess(
    blankToUndefined,
    z.enum(TELEMETRY_SWITCHES, { error: `must be one of ${TELEMETRY_SWITCHES.join(', ')}` }).default('on'),
  ),
  TELEMETRY_KEY: optionalText,
  TELEMETRY_HOST: z.preprocess(blankToUndefined, z.url({ error: 'must be a URL' }).default(DEFAULT_TELEMETRY_HOST)),
  TELEMETRY_DISTRIBUTION: z.preprocess(
    blankToUndefined,
    z.enum(DESKTOP_PACKAGES, { error: `must be one of ${DESKTOP_PACKAGES.join(', ')}` }).optional(),
  ),
});

/**
 * The Twitch app variables the distribution needs and the environment lacks. Checked apart from the
 * schema so they are listed with every other problem (Zod skips refinements of an invalid object).
 */
const missingClientVariables = (env: Record<string, string | undefined>): string[] => {
  const distribution = blankToUndefined(env.DISTRIBUTION) ?? 'server';
  const required = distribution === 'desktop' ? ['PUBLIC_CLIENT_ID']
    : distribution === 'server' ? ['PRIVATE_CLIENT_ID', 'PRIVATE_CLIENT_SECRET']
      : [];
  return required.filter((name) => blankToUndefined(env[name]) === undefined);
};

/** Deploy configuration, read from the environment (and .env) once. Channel settings live in the database. */
export type AppConfig = {
  /** Folder for the database, backups, and exports, as written in DATA_DIR. Empty means the package root; resolve it with getDataDir(). */
  dataDir: string;
  /** Folder with the files shipped with the bot (data/, the panel and overlay builds), as written in ASSETS_DIR. Empty means the package root; resolve it with getAssetPath(). */
  assetsDir: string;
  /** File the server also logs to, rotated by size, as written in LOG_FILE. Empty means the console only; resolve it with getLogFile(). */
  logFile: string;
  /** The version shown to users, as written in APP_VERSION (the desktop app passes its own). Empty means the package.json one; read it with getAppVersion(). */
  appVersion: string;
  encryptionKey: string;
  distribution: Distribution;
  twitch: {
    /** The Twitch app of the distribution: PRIVATE_CLIENT_ID on a server, PUBLIC_CLIENT_ID on the desktop. */
    clientId: string;
    /** PRIVATE_CLIENT_SECRET on a server; undefined for the public app, which has no secret. */
    clientSecret?: string;
    /**
     * Where Twitch sends the browser after a login: LOGIN_REDIRECT_URI, or the server's own callback
     * (http://localhost:<PORT>/auth/twitch/callback). It must be registered in the Twitch app.
     */
    loginRedirectUri: string;
  };
  /** The single HTTP port serves the API, the overlay pages, and the overlay events WebSocket. */
  server: {
    port: number;
    /** HOST: the address the HTTP server listens on (every interface by default; the desktop app, only this computer). */
    host: string;
    mode: ServerMode;
  };
  overlay: {
    /** Base URL of the events WebSocket written into the overlay page. Empty means the host the page was requested from. */
    botEventsUrl: string;
  };
  /** Applies to every channel; each channel sets its own AI endpoint, model, memory, and trigger. */
  ai: {
    timeoutMs: number;
    logTokenUsage: boolean;
  };
  channels: {
    /**
     * Days without activity (no stream and no panel use) after which the bot pauses a channel until it
     * goes live again, from CHANNEL_INACTIVITY_DAYS. 0 never pauses.
     */
    inactivityDays: number;
  };
  /**
   * Anonymous usage statistics and errors. Nothing is sent without a key, with TELEMETRY=off, or before an
   * account accepts the terms.
   */
  telemetry: {
    /** TELEMETRY (on by default): the installation's switch. */
    enabled: boolean;
    /** TELEMETRY_KEY: the project's write-only key (public). Empty sends nothing (development, tests). */
    key: string;
    /** TELEMETRY_HOST: where events go. */
    host: string;
    /** TELEMETRY_DISTRIBUTION: how the desktop app that started this server was installed (set by the app). */
    distribution?: DesktopPackage;
  };
};

/** Thrown when the environment is invalid. The message names the variables, never their values. */
export class AppConfigError extends Error {
  constructor(problems: string[]) {
    super(`Invalid configuration. Check your .env file:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'AppConfigError';
  }
}

/** Validates an environment and builds the configuration from it. Does not read .env. */
export const parseAppConfig = (env: Record<string, string | undefined>): AppConfig => {
  const result = envSchema.safeParse(env);
  const problems = [
    ...(result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`)),
    ...missingClientVariables(env).map((name) => `${name} is required`),
  ];
  if (!result.success || problems.length) throw new AppConfigError(problems);

  const values = result.data;
  return {
    dataDir: values.DATA_DIR,
    assetsDir: values.ASSETS_DIR,
    logFile: values.LOG_FILE,
    appVersion: values.APP_VERSION,
    encryptionKey: values.ENCRYPTION_KEY,
    distribution: values.DISTRIBUTION,
    twitch: {
      ...(values.DISTRIBUTION === 'desktop'
        ? { clientId: values.PUBLIC_CLIENT_ID }
        : { clientId: values.PRIVATE_CLIENT_ID, clientSecret: values.PRIVATE_CLIENT_SECRET }),
      loginRedirectUri: values.LOGIN_REDIRECT_URI ?? `http://localhost:${values.PORT}${LOGIN_CALLBACK_PATH}`,
    },
    server: {
      port: values.PORT,
      host: values.HOST,
      mode: values.SERVER_MODE,
    },
    overlay: {
      botEventsUrl: values.BOT_EVENTS_URL,
    },
    ai: {
      timeoutMs: values.AI_TIMEOUT_MS,
      logTokenUsage: values.AI_LOG_TOKEN_USAGE,
    },
    channels: {
      inactivityDays: values.CHANNEL_INACTIVITY_DAYS,
    },
    telemetry: {
      enabled: values.TELEMETRY === 'on',
      key: values.TELEMETRY_KEY,
      host: values.TELEMETRY_HOST.replace(/\/+$/, ''),
      ...(values.TELEMETRY_DISTRIBUTION ? { distribution: values.TELEMETRY_DISTRIBUTION } : {}),
    },
  };
};

let appConfig: AppConfig | undefined;
let readEnvFile = true;

/** The .env file read at startup: the one in the package root, wherever the process runs from. */
export const ENV_FILE = path.join(PACKAGE_ROOT, '.env');

/**
 * Makes the configuration come from the process environment only, without ENV_FILE. For a process whose parent
 * builds its environment (the embedded server): a .env next to the bundle would belong to someone else. Call it
 * before the first getAppConfig().
 */
export const skipEnvFile = (): void => {
  readEnvFile = false;
};

/** The deploy configuration. The first call loads .env (unless skipEnvFile() ran) and validates it; later calls reuse the result. */
export const getAppConfig = (): AppConfig => {
  if (!appConfig) {
    if (readEnvFile) dotenv.config({ path: ENV_FILE });
    appConfig = Object.freeze(parseAppConfig(process.env));
  }
  return appConfig;
};
