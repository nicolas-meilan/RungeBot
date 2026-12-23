import { http as mock, HttpResponse } from 'msw';
import type { SetupServer } from 'msw/node';

export const DEVICE_URL = 'https://id.twitch.tv/oauth2/device';
const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

/**
 * What Twitch answers when the app asks about a code: not yet, ask less often, a refusal (its message), no answer
 * (a 500), or authorized with a login code of mockTwitchAccounts (its tokens are `<code>-a` and `<code>-r`).
 */
export type DeviceAnswer = 'pending' | 'slow_down' | 'unavailable' | { refused: string } | { code: string };

export interface IssuedDeviceCode {
  deviceCode: string;
  userCode: string;
  clientId: string | null;
  scopes: string[];
}

/**
 * Twitch's Device Code Flow (POST /oauth2/device, and the device code grant of POST /oauth2/token). Codes are
 * `device-<n>` (shown as `CODE<n>`) and wait until `answer` says otherwise. Call it after mockTwitchAccounts: other
 * token requests (refreshes) go on to its handler.
 */
export const mockTwitchDevice = (network: SetupServer, { expiresIn = 1800, interval = 5 } = {}) => {
  const issued: IssuedDeviceCode[] = [];
  const polls: Record<string, string>[] = [];
  const answers = new Map<string, DeviceAnswer>();
  let failStart = false;
  network.use(
    mock.post(DEVICE_URL, async ({ request }) => {
      if (failStart) return HttpResponse.json({ status: 500, message: 'Internal Server Error' }, { status: 500 });
      const form = new URLSearchParams(await request.text());
      const n = issued.length + 1;
      const code = { deviceCode: `device-${n}`, userCode: `CODE${n}`, clientId: form.get('client_id'), scopes: (form.get('scopes') ?? '').split(' ').filter(Boolean) };
      issued.push(code);
      return HttpResponse.json({
        device_code: code.deviceCode,
        user_code: code.userCode,
        verification_uri: `https://www.twitch.tv/activate?public=true&device-code=${code.userCode}`,
        expires_in: expiresIn,
        interval,
      });
    }),
    mock.post(TOKEN_URL, async ({ request }) => {
      const form = new URLSearchParams(await request.clone().text());
      if (form.get('grant_type') !== DEVICE_GRANT) return undefined;
      polls.push(Object.fromEntries(form));
      const answer = answers.get(form.get('device_code') ?? '') ?? 'pending';
      if (answer === 'unavailable') return HttpResponse.json({ status: 500, message: 'Internal Server Error' }, { status: 500 });
      if (answer === 'pending' || answer === 'slow_down') {
        return HttpResponse.json({ status: 400, message: answer === 'pending' ? 'authorization_pending' : 'slow_down' }, { status: 400 });
      }
      if ('refused' in answer) return HttpResponse.json({ status: 400, message: answer.refused }, { status: 400 });
      // One use, as Twitch does.
      answers.set(form.get('device_code') ?? '', { refused: 'invalid device code' });
      return HttpResponse.json({ access_token: `${answer.code}-a`, refresh_token: `${answer.code}-r`, expires_in: 14_400, token_type: 'bearer' });
    }),
  );
  return {
    issued,
    polls,
    answer: (deviceCode: string, answer: DeviceAnswer) => { answers.set(deviceCode, answer); },
    failStart: () => { failStart = true; },
  };
};
