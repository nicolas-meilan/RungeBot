/**
 * Every variable a template can use. There are two kinds:
 * - Built-in variables, defined here: runtime values the bot fills for each execution, and request
 *   variables (credentials and IDs) resolved when a command makes a request.
 * - User variables: key-value pairs each broadcaster stores in the database (see src/db/userVariables.ts),
 *   for example an API key. Any uppercase {NAME} in a request that is not built-in refers to one.
 */

/** Values the bot provides to templates when a command, event, or timer runs. */
export const RUNTIME_VARIABLES = {
  /** The user who triggered the action: username, displayName, id, isMod, isVip, isSub, isBroadcaster. */
  USER: 'USER',
  /** The text sent after the command. */
  VALUE: 'VALUE',
  /** JSON received by a command, or the Twitch event payload. */
  DATA: 'DATA',
  /** The channel lists. */
  LIST: 'LIST',
  /** Milliseconds since the epoch when the command started. */
  TIMESTAMP: 'TIMESTAMP',
  /** The broadcaster's username. */
  BROADCASTER: 'BROADCASTER',
  /** Whether the stream is live. */
  STREAM_IS_ONLINE: 'STREAM_IS_ONLINE',
  /** Event message. */
  MESSAGE: 'MESSAGE',
  /** Event key that ran the action. */
  EVENT_NAME: 'EVENT_NAME',
  /** Event source: eventsub or powerup. */
  EVENT_TYPE: 'EVENT_TYPE',
  /** Name of the running timer. */
  TIMER_NAME: 'TIMER_NAME',
  ITEM: 'ITEM',
  LIST_NAME: 'LIST_NAME',
  /** Result of the command's request. */
  ENDPOINT_RESPONSE: 'ENDPOINT_RESPONSE',
  /** Error of the command's request. */
  ENDPOINT_ERROR: 'ENDPOINT_ERROR',
  /** Arguments the command received, available in its request and response. */
  ENDPOINT_ARGUMENT: 'ENDPOINT_ARGUMENT',
} as const;

export type RuntimeVariable = keyof typeof RUNTIME_VARIABLES;

/** Runtime values passed to a template; typing it catches misspelled variable names. */
export type TemplateRuntimeContext = Partial<Record<RuntimeVariable, unknown>>;

export const CHAT_COMMAND_DATA_KEY = RUNTIME_VARIABLES.DATA;
/** Argument that forwards the whole DATA object to a command, as in {command=(!onsub {DATA})}. */
export const CHAT_EVENT_DATA_ARGUMENT = `{${CHAT_COMMAND_DATA_KEY}}`;

export const isRuntimeVariable =(name: string): name is RuntimeVariable => (
  Object.prototype.hasOwnProperty.call(RUNTIME_VARIABLES, name)
);

export type RequestVariableSource =
  | 'environment'
  | 'botAccessToken'
  | 'userAccessToken'
  | 'broadcasterAccount'
  | 'botAccount'
  | 'userVariable';

export type RequestVariableDefinition = {
  name: string;
  source: RequestVariableSource;
  /** Environment key for environment variables. */
  key?: string;
  /** Field read from the stored Twitch account for broadcasterAccount and botAccount variables. */
  accountField?: 'twitchId' | 'twitchUsername';
  /** Sensitive values can only go in request headers, never in URLs, bodies, or chat responses. */
  sensitive: boolean;
  authorizationScheme?: 'Bearer';
};

/** Request variables provided by the bot. Account IDs and usernames come from the database. */
export const BUILTIN_REQUEST_VARIABLES: readonly RequestVariableDefinition[] = [
  { name: 'TWITCH_BOT_ACCESS_TOKEN', source: 'botAccessToken', sensitive: true, authorizationScheme: 'Bearer' },
  { name: 'TWITCH_USER_ACCESS_TOKEN', source: 'userAccessToken', sensitive: true, authorizationScheme: 'Bearer' },
  { name: 'TWITCH_APP_CLIENT_ID', source: 'environment', key: 'CLIENT_ID', sensitive: false },
  { name: 'TWITCH_BROADCASTER_ID', source: 'broadcasterAccount', accountField: 'twitchId', sensitive: false },
  { name: 'TWITCH_BROADCASTER_USERNAME', source: 'broadcasterAccount', accountField: 'twitchUsername', sensitive: false },
  { name: 'TWITCH_BOT_USER_ID', source: 'botAccount', accountField: 'twitchId', sensitive: false },
  { name: 'TWITCH_BOT_USERNAME', source: 'botAccount', accountField: 'twitchUsername', sensitive: false },
];

const BUILTIN_REQUEST_VARIABLES_BY_NAME = new Map(
  BUILTIN_REQUEST_VARIABLES.map((definition) => [definition.name, definition]),
);

export const isBuiltinVariable = (name: string): boolean => (
  isRuntimeVariable(name) || BUILTIN_REQUEST_VARIABLES_BY_NAME.has(name)
);

const USER_VARIABLE_NAME_PATTERN = /^[A-Z][A-Z0-9_]*$/;
export const MAX_USER_VARIABLE_NAME_LENGTH = 64;
export const MAX_USER_VARIABLE_VALUE_LENGTH = 2_000;

/** Whether a placeholder name can refer to a user variable: uppercase and not built-in. */
export const isUserVariableName = (name: string): boolean => (
  USER_VARIABLE_NAME_PATTERN.test(name)
  && name.length <= MAX_USER_VARIABLE_NAME_LENGTH
  && !isBuiltinVariable(name)
);

/** User variable names are stored in uppercase, with spaces replaced by underscores. */
export const normalizeUserVariableName = (rawName: string): string => {
  const name = rawName.trim().toUpperCase().replace(/\s+/g, '_');
  if (!USER_VARIABLE_NAME_PATTERN.test(name) || name.length > MAX_USER_VARIABLE_NAME_LENGTH) {
    throw new Error(`Invalid variable name "${rawName}". Use letters, numbers, and _, starting with a letter (up to ${MAX_USER_VARIABLE_NAME_LENGTH} characters).`);
  }
  if (isBuiltinVariable(name)) throw new Error(`${name} is a built-in variable.`);
  return name;
};

export const normalizeUserVariableValue = (rawValue: string): string => {
  const value = rawValue.trim();
  if (!value || value.length > MAX_USER_VARIABLE_VALUE_LENGTH) {
    throw new Error(`Variable values must contain between 1 and ${MAX_USER_VARIABLE_VALUE_LENGTH} characters.`);
  }
  return value;
};

/**
 * Definition of a request variable: a built-in one, or a user variable. User variables are always
 * sensitive because they usually hold secrets such as API keys.
 */
export const getRequestVariableDefinition = (name: string): RequestVariableDefinition | undefined => {
  const builtin = BUILTIN_REQUEST_VARIABLES_BY_NAME.get(name);
  if (builtin) return builtin;
  return isUserVariableName(name) ? { name, source: 'userVariable', sensitive: true } : undefined;
};
