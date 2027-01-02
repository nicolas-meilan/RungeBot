import { createHmac } from 'crypto';
import { getAppConfig } from './appConfig';

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The origin of a published server (LOGIN_REDIRECT_URI names another host than this computer), or undefined for the
 * desktop app and a server used on its own computer.
 */
export const getPublicOrigin = (): string | undefined => {
  const url = new URL(getAppConfig().twitch.loginRedirectUri);
  return LOCAL_HOSTNAMES.has(url.hostname) ? undefined : url.origin;
};

/** The header that proves a local request of a published server comes from one of this installation's scripts. */
export const LOCAL_SCRIPT_HEADER = 'x-runge-script';

/** Only who has this installation's ENCRYPTION_KEY can make it. */
export const getLocalScriptProof = (): string => (
  createHmac('sha256', getAppConfig().encryptionKey).update('local-script').digest('base64url')
);
