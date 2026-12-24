/*
 * Nothing the process prints or writes to its log may carry a secret. Two nets: the values this process knows to be
 * secret (every one it encrypts or decrypts, and the ones of its configuration), hidden wherever they appear, and the
 * shapes secrets have (credentials, `name=value` pairs, keys), for the ones it does not know.
 */

const REDACTED = '[redacted]';
/** Shorter values would hide common words and numbers. */
const MIN_SECRET_LENGTH = 6;
/** Tokens change every few hours: the oldest values go first. */
const MAX_SECRETS = 2_000;

const secrets = new Set<string>();

/** Hides the value in every line logged from now on. */
export const hideFromLogs = (...values: Array<string | undefined>): void => {
  for (const value of values) {
    if (!value || value.length < MIN_SECRET_LENGTH) continue;
    // Out and in again, so the ones in use are the newest.
    secrets.delete(value);
    secrets.add(value);
    if (secrets.size > MAX_SECRETS) secrets.delete(secrets.values().next().value!);
  }
};

const SECRET_NAMES = 'TWITCH_[A-Z0-9_]+|ENCRYPTION_KEY|(?:access|refresh|id)_token|client_secret|device_code|code_verifier|(?:x-)?(?:goog-)?api[_-]?key|authorization|password';

const SHAPES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(Bearer|Basic|OAuth)\s+[A-Za-z0-9._~+/=-]{6,}/gi, `$1 ${REDACTED}`],
  [/\boauth:[A-Za-z0-9]+/gi, `oauth:${REDACTED}`],
  [new RegExp(String.raw`\b(${SECRET_NAMES})(["']?\s*[:=]\s*["']?)[^\s"',;&)}\]]+`, 'gi'), `$1$2${REDACTED}`],
  // The single-use code of a login, in the address Twitch sends the browser to.
  [/([?&]code=)[^\s&#"']+/gi, `$1${REDACTED}`],
  // The overlay's address is a secret too: whoever has it sees the alerts.
  [/\/(overlay|events)\/[A-Za-z0-9_-]{16,}/g, `/$1/${REDACTED}`],
  [/\b(?:sk|pk|rk|phx)[_-][A-Za-z0-9_-]{8,}/g, REDACTED],
  [/\bAIza[A-Za-z0-9_-]{20,}/g, REDACTED],
];

/** The text without the secrets the process knows, nor anything that looks like one. */
export const redactLogText = (text: string): string => {
  let result = text;
  for (const secret of [...secrets].sort((left, right) => right.length - left.length)) {
    result = result.split(secret).join(REDACTED);
    const encoded = encodeURIComponent(secret);
    if (encoded !== secret) result = result.split(encoded).join(REDACTED);
  }
  return SHAPES.reduce((current, [shape, replacement]) => current.replace(shape, replacement), result);
};
