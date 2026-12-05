import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';
import { PACKAGE_ROOT } from './packageRoot';

const MIN_ENCRYPTION_KEY_LENGTH = 32;
const DEFAULT_AI_TIMEOUT_MS = 30_000;
const DEFAULT_AI_MEMORY_MESSAGES = 10;

/** Empty or blank values count as missing, so a "KEY=" line in .env means "not set". */
const blankToUndefined = (value: unknown) => (
  typeof value === 'string' && value.trim() === '' ? undefined : value
);

const requiredText = z.preprocess(blankToUndefined, z.string({ error: 'is required' }).trim());
const optionalText = z.preprocess(blankToUndefined, z.string().trim().default(''));
const port = z.coerce.number({ error: 'must be a port number' }).int().min(0).max(65_535);
const requiredPort = z.preprocess(blankToUndefined, z.any().refine((value) => value !== undefined, 'is required').pipe(port));
const optionalPort = z.preprocess(blankToUndefined, port.optional());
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
  LOGIN_REDIRECT_URI: z.preprocess(blankToUndefined, z.url({ error: 'must be a URL' })),
  LOGIN_PORT: requiredPort,
  BOT_EVENTS_PASSWORD: optionalText,
  BOT_EVENTS_PORT: optionalPort,
  BOT_EVENTS_URL: optionalText,
  OBS_VIEWS_PORT: optionalPort,
  OBS_VIEWS_WS_URL: optionalText,
  OBS_CLIPS_FONT_NAME: optionalText,
  OBS_OFFLINE_SCENE_NAME: optionalText,
  OBS_COUNTDOWN_URL: optionalText,
  OBS_AITUM_OUTPUT_DENY_LIST: optionalText,
  VALORANT_RANDOM_PICKER_URL: optionalText,
  AI_URL: optionalText,
  AI_MODEL: optionalText,
  AI_TIMEOUT_MS: positiveInteger(DEFAULT_AI_TIMEOUT_MS),
  AI_MEMORY_MESSAGES: positiveInteger(DEFAULT_AI_MEMORY_MESSAGES),
  AI_LOG_TOKEN_USAGE: z.preprocess(
    blankToUndefined,
    z.stringbool({ error: 'must be true or false' }).default(false),
  ),
});

/** Deploy configuration, read from the environment (and .env) once. Channel settings will move to the database. */
export type AppConfig = {
  /** "local" (or empty) opens the browser for Twitch logins; any other value prints the URL. */
  environment: string;
  /** Folder for the database, backups, and exports, as written in DATA_DIR. Empty means the package root; resolve it with getDataDir(). */
  dataDir: string;
  encryptionKey: string;
  twitch: {
    clientId: string;
    clientSecret: string;
    loginRedirectUri: string;
    /** Port of the local server that receives the OAuth redirect (the one in LOGIN_REDIRECT_URI). */
    loginPort: number;
  };
  overlay: {
    botEventsPassword: string;
    botEventsPort?: number;
    botEventsUrl: string;
    viewsPort?: number;
    viewsWsUrl: string;
    clipsFontName: string;
    offlineSceneName: string;
    countdownUrl: string;
    aitumOutputDenyList: string;
    valorantRandomPickerUrl: string;
  };
  ai: {
    url: string;
    model: string;
    timeoutMs: number;
    memoryMessages: number;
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
      loginRedirectUri: values.LOGIN_REDIRECT_URI,
      loginPort: values.LOGIN_PORT,
    },
    overlay: {
      botEventsPassword: values.BOT_EVENTS_PASSWORD,
      botEventsPort: values.BOT_EVENTS_PORT,
      botEventsUrl: values.BOT_EVENTS_URL,
      viewsPort: values.OBS_VIEWS_PORT,
      viewsWsUrl: values.OBS_VIEWS_WS_URL,
      clipsFontName: values.OBS_CLIPS_FONT_NAME,
      offlineSceneName: values.OBS_OFFLINE_SCENE_NAME,
      countdownUrl: values.OBS_COUNTDOWN_URL,
      aitumOutputDenyList: values.OBS_AITUM_OUTPUT_DENY_LIST,
      valorantRandomPickerUrl: values.VALORANT_RANDOM_PICKER_URL,
    },
    ai: {
      url: values.AI_URL,
      model: values.AI_MODEL,
      timeoutMs: values.AI_TIMEOUT_MS,
      memoryMessages: values.AI_MEMORY_MESSAGES,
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
