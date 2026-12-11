/*
 * Redaction of everything telemetry sends as free text (error messages and stacks). A token, a Twitch
 * login, or the system user can hide in any message, so every text goes through here before leaving.
 * Redacting too much is fine; leaking is not.
 */

const MAX_MESSAGE_LENGTH = 1_000;
const MAX_STACK_LENGTH = 8_000;
const REDACTED = '[redacted]';

/** Names whose value is a secret wherever they appear as `name=value` or `name: value`. */
const SECRET_NAMES = String.raw`TWITCH_[A-Z0-9_]+|ENCRYPTION_KEY|[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_?KEY)|access_token|refresh_token|id_token|client_secret|api[_-]?key|authorization|password|secret|token`;

/**
 * Hosts whose URLs keep their path (without query or fragment): the panel's own scripts (stack frames need them)
 * and the public services RungeBot talks to (not twitch.tv itself: its paths are logins). Any other host may be a user's endpoint: the whole URL goes.
 */
const KNOWN_HOSTS = /^(?:localhost|127\.0\.0\.1|\[::1\]|(?:api|id|eventsub\.wss)\.twitch\.tv|(?:[a-z0-9-]+\.)*(?:github\.com|githubusercontent\.com|rungebot\.app))(?::\d+)?$/i;

const redactUrl = (_url: string, scheme: string, host: string, rest: string): string => (
  KNOWN_HOSTS.test(host) ? `${scheme}://${host}${rest.replace(/[?#].*$/, '')}` : '[url]'
);

type Replacement = string | ((match: string, ...groups: string[]) => string);

const TEXT_RULES: ReadonlyArray<readonly [RegExp, Replacement]> = [
  // URLs: a known host keeps its path (routes with tokens are redacted below) without query or fragment; any other goes whole.
  [/\b(https?|wss?):\/\/([^/\s?#'"`<>]+)([^\s'"`<>)]*)/gi, redactUrl],
  [/\bfile:\/\/\/?[^\s'"`<>)]*/gi, 'file://[path]'],
  // Server routes that carry a token or an ID, written without a host.
  [/\/(overlay|events|overlay-assets)\/[^\s/'"`<>?#]+/gi, '/$1/[id]'],
  // Authorization headers and chat passwords.
  [/\b(Bearer|Basic|OAuth)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`],
  [/\boauth:[A-Za-z0-9]+/gi, `oauth:${REDACTED}`],
  // name=value and "name": "value" pairs of secrets.
  [new RegExp(String.raw`\b(${SECRET_NAMES})(["']?\s*[:=]\s*["']?)[^\s"',;&)}\]]+`, 'gi'), `$1$2${REDACTED}`],
  // Well-known key shapes: PostHog, OpenAI-style, and the encrypted values of the database.
  [/\b(?:phx|phc|sk|pk|rk)[_-][A-Za-z0-9_-]{8,}/g, REDACTED],
  [/\bv1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+/g, REDACTED],
  // Home folders: the system user's name. Windows (both slashes), macOS, Linux.
  [/\b([A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+)[^\\/\s'"`<>]+/gi, '$1[user]'],
  [/(^|[\s('"`=])(\/(?:Users|home))\/[^/\s'"`<>]+/g, '$1$2/[user]'],
  // Emails, Twitch channels (#login) and mentions (@login).
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/(^|[\s('"`])#[A-Za-z0-9_]{2,25}\b/g, '$1#[channel]'],
  [/(^|[\s('"`])@[A-Za-z0-9_]{2,25}\b/g, '$1@[user]'],
  // Long tokens that mix letters and digits (Twitch tokens are 30 characters, UUIDs 36).
  [/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}\b/g, REDACTED],
];

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Redacts a free text for telemetry: URLs (host kept), routes with tokens, credentials, key shapes, the system
 * user in paths, emails, channels and mentions, and long tokens. `knownValues` (for example the logins of the
 * channels this process runs) are replaced wherever they appear, whole words only, any case.
 */
export const redactTelemetryText = (text: string, knownValues: readonly string[] = []): string => {
  let result = text;
  const values = [...new Set(knownValues.map((value) => value.trim()).filter((value) => value.length >= 2))]
    .sort((left, right) => right.length - left.length);
  for (const value of values) {
    result = result.replace(new RegExp(String.raw`(?<![A-Za-z0-9_])${escapeRegExp(value)}(?![A-Za-z0-9_])`, 'gi'), REDACTED);
  }
  for (const [pattern, replacement] of TEXT_RULES) {
    result = typeof replacement === 'string' ? result.replace(pattern, replacement) : result.replace(pattern, replacement);
  }
  return result;
};

/** An error as telemetry sends it: its class name, and its message and stack redacted and capped. */
export interface RedactedError {
  type: string;
  message: string;
  stack?: string;
}

const errorName = (error: unknown): string => {
  if (error instanceof Error) return error.name || error.constructor?.name || 'Error';
  return typeof error;
};

/** Redacts any thrown value for telemetry. Non-Error values keep only their type: their content is unknown. */
export const redactError = (error: unknown, knownValues: readonly string[] = []): RedactedError => {
  const type = redactTelemetryText(errorName(error), knownValues);
  if (!(error instanceof Error)) {
    return { type, message: typeof error === 'string' ? redactTelemetryText(error, knownValues).slice(0, MAX_MESSAGE_LENGTH) : '' };
  }
  const message = redactTelemetryText(error.message ?? '', knownValues).slice(0, MAX_MESSAGE_LENGTH);
  const stack = typeof error.stack === 'string'
    ? redactTelemetryText(error.stack, knownValues).slice(0, MAX_STACK_LENGTH)
    : undefined;
  return stack ? { type, message, stack } : { type, message };
};

/**
 * Removes the system user from a file path wherever its home folder appears, relative paths too
 * (`../../Users/<name>/...`), then redacts it as any text. A relative path that climbs out of the working folder
 * also loses its first folder: the SDK makes `/home/<name>/app.js` relative, and from a working folder under
 * `/home` it becomes `../../<name>/app.js`, without the home folder that would name it.
 */
export const redactTelemetryPath = (filePath: string, knownValues: readonly string[] = []): string => redactTelemetryText(
  filePath
    .replace(/^((?:\.\.[\\/]+)+)(?!(?:\.\.|Users|home|Documents and Settings)[\\/])[^\\/]+(?=[\\/])/i, '$1[dir]')
    .replace(/(^|[\\/])(Users|home|Documents and Settings)([\\/]+)[^\\/]+/gi, '$1$2$3[user]'),
  knownValues,
);

/** Stack frame fields that hold a file path. */
const PATH_KEYS = new Set(['filename', 'abs_path', 'module']);
/** Fields kept as they are: IDs that map a frame to its uploaded source map, and fixed labels. */
const KEPT_KEYS = new Set(['chunk_id', 'platform', 'lang']);

const redactDeep = (value: unknown, knownValues: readonly string[], key?: string): unknown => {
  if (typeof value === 'string') {
    if (key && KEPT_KEYS.has(key)) return value;
    const redacted = key && PATH_KEYS.has(key) ? redactTelemetryPath(value, knownValues) : redactTelemetryText(value, knownValues);
    return redacted.slice(0, MAX_MESSAGE_LENGTH);
  }
  if (Array.isArray(value)) return value.map((entry) => redactDeep(entry, knownValues));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, redactDeep(entry, knownValues, name)]));
  }
  return value;
};

/** Exception properties kept as they are: the level (`error`, `fatal`) and a fingerprint chosen by the SDK. */
const KEPT_EXCEPTION_PROPERTIES = new Set(['$exception_level', '$exception_fingerprint']);

/**
 * Redacts the exception properties of an event as the PostHog SDKs build them (`$exception_list`: messages, frames
 * with file paths, function names, and source lines), keeping the chunk IDs that map frames to source maps. Other
 * properties stay as they are: they are chosen one by one, never free text.
 */
export const redactExceptionProperties = <T extends Record<string, unknown>>(properties: T, knownValues: readonly string[] = []): T => (
  Object.fromEntries(Object.entries(properties).map(([name, value]) => [
    name,
    name.startsWith('$exception') && !KEPT_EXCEPTION_PROPERTIES.has(name) ? redactDeep(value, knownValues) : value,
  ])) as T
);
