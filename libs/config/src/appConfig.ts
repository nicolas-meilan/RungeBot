import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';
import { PACKAGE_ROOT } from './packageRoot';

const MIN_ENCRYPTION_KEY_LENGTH = 32;
const DEFAULT_AI_TIMEOUT_MS = 30_000;
const DEFAULT_PORT = 6789;

/** Path of the server route that receives the Twitch login redirect. */
export const LOGIN_CALLBACK_PATH = '/auth/twitch/callback';

/** What one process runs: everything, only the HTTP API (with the overlay), or only the bot. */
export const SERVER_MODES = ['all', 'api', 'bot'] as const;
export type ServerMode = typeof SERVER_MODES[number];

/** Empty or blank values count as missing, so a "KEY=" line in .env means "not set". */
const blankToUndefined = (value: unknown) => (
  typeof value === 'string' && value.trim() === '' ? undefined : value
);

const requiredText = z.preprocess(blankToUndefined, z.string({ error: 'is required' }).trim());
const optionalText = z.preprocess(blankToUndefined, z.string().trim().default(''));
const port = z.coerce.number({ error: 'must be a port number' }).int().min(0).max(65_535);
const positiveInteger = (defaultValue: number) => z.preprocess(
  blankToUndefined,
  z.coerce.number({ error: 'must be a number' }).int().positive().default(defaultValue),
);

const envSchema = z.object({
  ENVIRONMENT: optionalText,
  DATA_DIR: optionalText,
  ENCRYPTION_KEY: z.preprocess(
    blankToUndefined,
    z.string({ error: 'is required' })
      .min(MIN_ENCRYPTION_KEY_LENGTH, `must have at least ${MIN_ENCRYPTION_KEY_LENGTH} characters`),
  ),
  CLIENT_ID: requiredText,
  CLIENT_SECRET: requiredText,
  LOGIN_REDIRECT_URI: z.preprocess(blankToUndefined, z.url({ error: 'must be a URL' }).optional()),
  PORT: z.preprocess(blankToUndefined, port.default(DEFAULT_PORT)),
  SERVER_MODE: z.preprocess(
    blankToUndefined,
    z.enum(SERVER_MODES, { error: `must be one of ${SERVER_MODES.join(', ')}` }).default('all'),
  ),
  BOT_EVENTS_PASSWORD: optionalText,
  BOT_EVENTS_URL: optionalText,
  AI_TIMEOUT_MS: positiveInteger(DEFAULT_AI_TIMEOUT_MS),
  AI_LOG_TOKEN_USAGE: z.preprocess(
    blankToUndefined,
    z.stringbool({ error: 'must be true or false' }).default(false),
  ),
});

/** Deploy configuration, read from the environment (and .env) once. Channel settings live in the database. */
export type AppConfig = {
  /** "local" (or empty) opens the browser for Twitch logins; any other value prints the URL. */
  environment: string;
  /** Folder for the database, backups, and exports, as written in DATA_DIR. Empty means the package root; resolve it with getDataDir(). */
  dataDir: string;
  encryptionKey: string;
  twitch: {
    clientId: string;
    clientSecret: string;
    /**
     * Where Twitch sends the browser after a login: LOGIN_REDIRECT_URI, or the server's own callback
     * (http://localhost:<PORT>/auth/twitch/callback). It must be registered in the Twitch app.
     */
    loginRedirectUri: string;
  };
  /** The single HTTP port serves the API, the overlay pages, and the overlay events WebSocket. */
  server: {
    port: number;
    mode: ServerMode;
  };
  overlay: {
    botEventsPassword: string;
    /** Base URL of the events WebSocket written into the overlay page. Empty means the host the page was requested from. */
    botEventsUrl: string;
  };
  /** Applies to every channel; each channel sets its own AI endpoint, model, memory, and trigger. */
  ai: {
    timeoutMs: number;
    logTokenUsage: boolean;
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
  if (!result.success) {
    throw new AppConfigError(result.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`));
  }

  const values = result.data;
  return {
    environment: values.ENVIRONMENT,
    dataDir: values.DATA_DIR,
    encryptionKey: values.ENCRYPTION_KEY,
    twitch: {
      clientId: values.CLIENT_ID,
      clientSecret: values.CLIENT_SECRET,
      loginRedirectUri: values.LOGIN_REDIRECT_URI ?? `http://localhost:${values.PORT}${LOGIN_CALLBACK_PATH}`,
    },
    server: {
      port: values.PORT,
      mode: values.SERVER_MODE,
    },
    overlay: {
      botEventsPassword: values.BOT_EVENTS_PASSWORD,
      botEventsUrl: values.BOT_EVENTS_URL,
    },
    ai: {
      timeoutMs: values.AI_TIMEOUT_MS,
      logTokenUsage: values.AI_LOG_TOKEN_USAGE,
    },
  };
};

let appConfig: AppConfig | undefined;

/** The .env file read at startup: the one in the package root, wherever the process runs from. */
export const ENV_FILE = path.join(PACKAGE_ROOT, '.env');

/** The deploy configuration. The first call loads .env and validates it; later calls reuse the result. */
export const getAppConfig = (): AppConfig => {
  if (!appConfig) {
    dotenv.config({ path: ENV_FILE });
    appConfig = Object.freeze(parseAppConfig(process.env));
  }
  return appConfig;
};
