import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import type { RunningApplication } from '../../../apps/server/src/index';
import { createSummarySharer, SHARE_AFTER_MS, SHARE_UNTIL_MS } from '../../../apps/server/src/services/discordSummary';
import { winnerMessage } from '../../../apps/server/src/services/discordWinner';
import { drawWinnerPicture } from '../../../apps/server/src/services/winnerPicture';
import { bootApp, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import { createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv, type TestRequest } from '../../helpers/server';

const WEBHOOK = 'https://discord.com/api/webhooks/1/first-token';
const OTHER = 'https://discord.com/api/webhooks/2/other-token';

const network = useMockNetwork();
let application: RunningApplication | undefined;
let url: string;
let cookie: string;
let base: string;
/** What each webhook got: the text, and whether it came with a picture. */
let posts: { to: string; content: string; picture: boolean }[];

beforeEach(async () => {
  posts = [];
  mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' }, botty: { user_id: '2002', login: 'botty' } });
  network.use(http.post('https://discord.com/api/webhooks/:id/:token', async ({ request: sent }) => {
    const form = sent.headers.get('Content-Type')?.startsWith('multipart/') ? await sent.formData() : undefined;
    const body = JSON.parse(form ? String(form.get('payload_json')) : await sent.text()) as { content: string };
    posts.push({ to: sent.url, content: body.content, picture: !!form });
    return new HttpResponse(null, { status: 204 });
  }));
  // Every webhook exists unless a test says otherwise.
  network.use(http.get('https://discord.com/api/webhooks/:id/:token', () => HttpResponse.json({ type: 1 })));
  stubServerEnv();
  await bootApp();
  base = `/api/channels/${(await getBootedRepos().users.getUserByTwitchId('1001'))!.publicId}/discord`;
  ({ application, url } = await startTestServer(createSupervisorMock()));
  cookie = await panelLogin(url, 'streamer');
});

afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
});

const api = (path = '', options: TestRequest = {}) => request(url, `${base}${path}`, { ...options, cookie });
const add = async (name: string, webhook: string) => (await api('/channels', { method: 'POST', body: { name, url: webhook } })).body as { channels: { id: number; name: string }[] };

describe('Discord API', () => {
  it('does not repeat a name within a channel, whatever its capitals, spaces, or #', async () => {
    await add('Clips', WEBHOOK);
    await expect(api('/channels', { method: 'POST', body: { name: ' #clips ', url: OTHER } })).resolves.toMatchObject({ status: 400 });
    // Another streamer of the installation may have a channel with that name.
    const { discord, users } = getBootedRepos();
    const other = (await users.getUserByTwitchId('2002'))!.id;
    await discord.addChannel(other, 'clips', OTHER);
    await expect(discord.getChannels(other)).resolves.toHaveLength(1);
    await expect(discord.getChannels(OWNER_USER_ID)).resolves.toHaveLength(1);
  });

  it('posts by name when the ID is gone, and nowhere when no channel has it', async () => {
    const { discord } = getBootedRepos();
    await add('stream', WEBHOOK);
    await add('clips', OTHER);
    await expect(discord.getPostWebhook(OWNER_USER_ID, {})).resolves.toBe(WEBHOOK);
    await expect(discord.getPostWebhook(OWNER_USER_ID, { channelName: 'CLIPS' })).resolves.toBe(OTHER);
    await expect(discord.getPostWebhook(OWNER_USER_ID, { channelId: 1, channelName: 'clips' })).resolves.toBe(OTHER);
    await expect(discord.getPostWebhook(OWNER_USER_ID, { channelName: 'avisos' })).resolves.toBeUndefined();
    await expect(discord.getPostWebhook(OWNER_USER_ID, { channelId: 1 })).resolves.toBeUndefined();
  });

  it('takes the language of the panel with the first channel, and keeps it', async () => {
    await api('/channels', { method: 'POST', body: { name: 'stream', url: WEBHOOK, language: 'es' } });
    await api('/channels', { method: 'POST', body: { name: 'clips', url: OTHER, language: 'en' } });
    await expect(api()).resolves.toMatchObject({ body: { language: 'es' } });
    await api('', { method: 'PUT', body: { language: 'en' } });
    await expect(api()).resolves.toMatchObject({ body: { language: 'en' } });
  });

  it('saves channels without ever giving their address, and settings one by one', async () => {
    await expect(api('/channels', { method: 'POST', body: { name: 'x', url: 'https://example.com/hook' } })).resolves.toMatchObject({ status: 400 });
    await add('# stream', WEBHOOK);
    const { channels } = await add('clips', OTHER);
    expect(channels.map(({ name }) => name)).toEqual(['stream', 'clips']);
    await api('', { method: 'PUT', body: { shareSummary: true } });
    await api('', { method: 'PUT', body: { summaryChannelId: channels[1]!.id, shareWinners: true, winnerMessage: '  ', summaryMessage: ' Thanks ' } });
    const saved = await api();
    expect(saved.body).toEqual({ channels, shareSummary: true, shareQuiet: false, summaryChannelId: channels[1]!.id, shareWinners: true, summaryMessage: 'Thanks', winnerMessage: '' });
    expect(JSON.stringify(saved.body)).not.toContain('token');

    await expect(api('/test', { method: 'POST', body: { channelId: channels[1]!.id, message: 'Hi' } })).resolves.toMatchObject({ status: 204 });
    expect(posts).toEqual([{ to: OTHER, content: 'Hi', picture: false }]);
    await expect(api(`/channels/${channels[1]!.id}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 200 });
  });

  it('posts the picture of a finished stream once, in its channel, and not long after', async () => {
    const repos = getBootedRepos();
    await repos.discord.addChannel(OWNER_USER_ID, 'stream', WEBHOOK);
    const { id } = await repos.discord.addChannel(OWNER_USER_ID, 'summaries', OTHER);
    await repos.discord.saveSettings(OWNER_USER_ID, { shareSummary: true, summaryChannelId: id });
    const startedAt = Date.now() - 2 * 60 * 60_000;
    const endedAt = startedAt + 60 * 60_000;
    await repos.streamSummary.open(OWNER_USER_ID, startedAt, startedAt, false);
    await repos.streamSummary.addEvent(OWNER_USER_ID, { type: 'follow' });
    await repos.streamSummary.close(OWNER_USER_ID, endedAt);
    const sharer = createSummarySharer({ repos, tokens: { get: async () => undefined } as never });

    await sharer.share(endedAt + SHARE_AFTER_MS - 1000);
    await sharer.share(endedAt + SHARE_UNTIL_MS + 1000);
    // Nobody wrote: it does not go on its own unless the channel asks for quiet streams too.
    await sharer.share(endedAt + SHARE_AFTER_MS);
    expect(posts).toEqual([]);
    await repos.discord.saveSettings(OWNER_USER_ID, { shareQuiet: true, summaryMessage: 'Thanks @everyone' });
    await sharer.share(endedAt + SHARE_AFTER_MS);
    await sharer.share(endedAt + SHARE_AFTER_MS + 60_000);
    expect(posts).toEqual([{ to: OTHER, content: 'Thanks @everyone', picture: true }]);
  });
});

describe('the winner of a giveaway', () => {
  it('keeps the name as it is, in the text and in a link', () => {
    expect(winnerMessage('{WINNER} won {PRIZE} ({PEOPLE}) twitch.tv/{WINNER}', { winner: 'a_b_', prize: 'Key', people: 3 }))
      .toBe('a\\_b\\_ won Key (3) twitch.tv/a_b_');
  });

  it('is drawn over the picture of the battle', async () => {
    const { createCanvas } = await import('@napi-rs/canvas');
    const battle = await createCanvas(480, 270).encode('png');
    const picture = await drawWinnerPicture({ battle, avatar: null, name: 'Viewer', heading: 'Winner', logo: 'nowhere.png', prize: 'Key' });
    expect(picture.subarray(1, 4).toString()).toBe('PNG');
  });
});

describe('a deleted webhook', () => {
  const answer = (webhook: string, response: () => Response) => network.use(http.get(webhook, response));

  it('is the one Discord does not know; a failure says nothing, and its channel takes a new address', async () => {
    const [stream] = (await add('stream', WEBHOOK)).channels;
    await add('clips', OTHER);
    answer(WEBHOOK, () => HttpResponse.json({ message: 'Unknown Webhook', code: 10015 }, { status: 404 }));
    answer(OTHER, () => new HttpResponse(null, { status: 500 }));
    await expect(api('/deleted')).resolves.toMatchObject({ body: { deleted: [stream!.id] } });
    await expect(add('Stream', 'https://discord.com/api/webhooks/3/new-token')).resolves.toMatchObject({
      channels: [{ id: stream!.id, name: 'stream' }, { name: 'clips' }],
    });
    await expect(getBootedRepos().discord.getWebhook(OWNER_USER_ID, stream!.id)).resolves.toBe('https://discord.com/api/webhooks/3/new-token');
  });
});
