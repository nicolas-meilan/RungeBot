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
