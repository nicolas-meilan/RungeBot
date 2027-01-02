import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMockNetwork } from '../../helpers/network';
import { createTestChannel } from '../../helpers/app';
import logger from '@runge-bot/core/utils/logger';
import type { ChannelContext } from '@runge-bot/core/domain/channel';

const accessTokens = { get: vi.fn() };

const network = useMockNetwork();
let streamStatus: typeof import('@runge-bot/twitch/streamStatus');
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
  accessTokens.get.mockReset().mockResolvedValue('user-token');
  vi.mocked(logger.error).mockClear();
  streamStatus = await import('@runge-bot/twitch/streamStatus');
  channel = createTestChannel({ accessTokens });
});

describe('fetchStreamOnline', () => {
  it("asks Twitch whether the channel's broadcaster is live and stores the answer in the channel", async () => {
    streams([{ started_at: '2026-01-01T00:00:00Z' }]);
    await expect(streamStatus.fetchStreamOnline(channel)).resolves.toBe(true);
    expect(channel.stream.isOnline).toBe(true);
    expect(accessTokens.get).toHaveBeenCalledWith(channel.broadcaster);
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
    accessTokens.get.mockResolvedValue(undefined);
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
  it('loads the stream state, swallowing errors', async () => {
    streams([{ started_at: 'x' }]);
    await streamStatus.initializeStreamStatus(channel);
    expect(channel.stream.isOnline).toBe(true);

    accessTokens.get.mockRejectedValue(new Error('refresh failed'));
    await expect(streamStatus.initializeStreamStatus(channel)).resolves.toBeUndefined();
  });
});

describe('fetchStreamsOnline', () => {
  const channelOf = (id: number) => createTestChannel({
    id, name: `c${id}`, broadcaster: { twitchId: String(id), twitchUsername: `c${id}` }, accessTokens,
  });

  it('asks for up to 100 channels in each request and stores what each one is', async () => {
    const channels = Array.from({ length: 101 }, (_, index) => channelOf(index + 1));
    channels[1].stream.isOnline = true;
    streams([{ user_id: '1', started_at: '2026-01-01T00:00:00Z' }]);
    const online = await streamStatus.fetchStreamsOnline(channels);
    expect(requests.map(({ url }) => new URL(url).searchParams.getAll('user_id').length)).toEqual([100, 1]);
    expect(new URL(requests[0].url).searchParams.get('first')).toBe('100');
    expect([online.get(1), online.get(2), online.size]).toEqual([true, false, 101]);
    expect(channels[1].stream.isOnline).toBe(false);
  });

  it('leaves the channels as they were when Twitch fails', async () => {
    channel.stream.isOnline = true;
    streams([], 500);
    await expect(streamStatus.fetchStreamsOnline([channel])).resolves.toEqual(new Map());
    expect(channel.stream.isOnline).toBe(true);
  });
});
