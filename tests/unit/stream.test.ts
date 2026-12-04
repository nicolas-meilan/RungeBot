import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMockNetwork } from '../helpers/network';
import logger from '../../src/utils/logger';

const auth = vi.hoisted(() => ({ getBroadcastTokens: vi.fn(), getBotTokens: vi.fn() }));
vi.mock('../../src/services/twitch/auth', () => auth);

const network = useMockNetwork();
let Stream: typeof import('../../src/Stream').default;
const requests: { url: string; headers: Record<string, string | null> }[] = [];

const streams = (data: unknown[], status = 200) => network.use(http.get('https://api.twitch.tv/helix/streams', ({ request }) => {
  requests.push({
    url: request.url,
    headers: { clientId: request.headers.get('client-id'), authorization: request.headers.get('authorization') },
  });
  return HttpResponse.json({ data }, { status });
}));

beforeEach(async () => {
  vi.resetModules();
  requests.splice(0);
  auth.getBroadcastTokens.mockReset().mockResolvedValue({ access_token: 'user-token', refresh_token: 'r' });
  auth.getBotTokens.mockReset().mockResolvedValue({ access_token: 'bot', refresh_token: 'r' });
  vi.mocked(logger.error).mockClear();
  ({ default: Stream } = await import('../../src/Stream'));
  const { setBroadcasterAccount } = await import('../../src/services/twitch/accounts');
  setBroadcasterAccount({ twitchId: '1001', twitchUsername: 'streamer' });
});

describe('Stream', () => {
  it('starts offline and is a single shared instance', () => {
    expect(Stream.shared.isOnline).toBe(false);
    expect(Stream.offlineImage).toMatch(/^https:\/\/static-cdn\.jtvnw\.net\//);
  });

  it('asks Twitch whether the broadcaster is live', async () => {
    streams([{ started_at: '2026-01-01T00:00:00Z' }]);
    await expect(Stream.shared.fetchStreamOnline()).resolves.toBe(true);
    expect(Stream.shared.isOnline).toBe(true);
    expect(auth.getBroadcastTokens).toHaveBeenCalledWith({ avoidLogin: true });
    expect(requests).toEqual([{
      url: 'https://api.twitch.tv/helix/streams?user_id=1001',
      headers: { clientId: 'test-client-id', authorization: 'Bearer user-token' },
    }]);

    streams([]);
    await expect(Stream.shared.fetchStreamOnline()).resolves.toBe(false);
    expect(Stream.shared.isOnline).toBe(false);
  });

  it('skips the check without broadcaster tokens', async () => {
    auth.getBroadcastTokens.mockResolvedValue(undefined);
    await expect(Stream.shared.fetchStreamOnline()).resolves.toBeUndefined();
    expect(requests).toEqual([]);
  });

  it('fails when Twitch fails or the account id is missing', async () => {
    streams([], 500);
    await expect(Stream.shared.fetchStreamOnline()).rejects.toThrow('Error validating stream status');
    expect(logger.error).toHaveBeenCalledWith('Error validating stream status');

    vi.stubEnv('BROADCAST_USERNAME', 'otherchannel');
    await expect(Stream.shared.fetchStreamOnline()).rejects.toThrow('Error validating stream status');
  });

  it('initializes both sessions and the stream state, swallowing errors', async () => {
    streams([{ started_at: 'x' }]);
    await Stream.shared.initialize();
    expect(auth.getBroadcastTokens).toHaveBeenCalledWith();
    expect(auth.getBotTokens).toHaveBeenCalledWith();
    expect(Stream.shared.isOnline).toBe(true);

    auth.getBotTokens.mockRejectedValue(new Error('login failed'));
    await expect(Stream.shared.initialize()).resolves.toBeUndefined();
  });
});
