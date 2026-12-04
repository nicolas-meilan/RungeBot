import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMockNetwork } from '../../helpers/network';
import { createTestChannel } from '../../helpers/app';
import logger from '../../../src/utils/logger';
import type { ChannelContext } from '../../../src/domain/channel';

const auth = vi.hoisted(() => ({ getBroadcastTokens: vi.fn(), getBotTokens: vi.fn() }));
vi.mock('../../../src/services/twitch/auth', () => auth);

const network = useMockNetwork();
let streamStatus: typeof import('../../../src/services/twitch/streamStatus');
let channel: ChannelContext;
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
  streamStatus = await import('../../../src/services/twitch/streamStatus');
  channel = createTestChannel();
});

describe('fetchStreamOnline', () => {
  it("asks Twitch whether the channel's broadcaster is live and stores the answer in the channel", async () => {
    streams([{ started_at: '2026-01-01T00:00:00Z' }]);
    await expect(streamStatus.fetchStreamOnline(channel)).resolves.toBe(true);
    expect(channel.stream.isOnline).toBe(true);
    expect(auth.getBroadcastTokens).toHaveBeenCalledWith(channel.repos, { avoidLogin: true });
    expect(requests).toEqual([{
      url: 'https://api.twitch.tv/helix/streams?user_id=1001',
      headers: { clientId: 'test-client-id', authorization: 'Bearer user-token' },
    }]);

    streams([]);
    await expect(streamStatus.fetchStreamOnline(channel)).resolves.toBe(false);
    expect(channel.stream.isOnline).toBe(false);
  });

  it('only changes the channel it is given', async () => {
    const other = createTestChannel({ name: 'other', broadcaster: { twitchId: '7007', twitchUsername: 'other' } });
    streams([{ started_at: 'x' }]);
    await streamStatus.fetchStreamOnline(other);
    expect(requests[0].url).toBe('https://api.twitch.tv/helix/streams?user_id=7007');
    expect(other.stream.isOnline).toBe(true);
    expect(channel.stream.isOnline).toBe(false);
  });

  it('skips the check without broadcaster tokens', async () => {
    auth.getBroadcastTokens.mockResolvedValue(undefined);
    await expect(streamStatus.fetchStreamOnline(channel)).resolves.toBeUndefined();
    expect(requests).toEqual([]);
  });

  it('fails when Twitch fails', async () => {
    streams([], 500);
    await expect(streamStatus.fetchStreamOnline(channel)).rejects.toThrow('Error validating stream status');
    expect(logger.error).toHaveBeenCalledWith('Error validating stream status');
  });
});

describe('initializeStreamStatus', () => {
  it('loads both sessions and the stream state, swallowing errors', async () => {
    streams([{ started_at: 'x' }]);
    await streamStatus.initializeStreamStatus(channel);
    expect(auth.getBroadcastTokens).toHaveBeenCalledWith(channel.repos);
    expect(auth.getBotTokens).toHaveBeenCalledWith(channel.repos);
    expect(channel.stream.isOnline).toBe(true);

    auth.getBotTokens.mockRejectedValue(new Error('login failed'));
    await expect(streamStatus.initializeStreamStatus(channel)).resolves.toBeUndefined();
  });
});
