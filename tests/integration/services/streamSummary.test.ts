import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, createTestChannel, getBootedRepos, getBootedServices, OWNER_ID } from '../../helpers/app';
import executeTwitchEvent from '@runge-bot/core/actions/eventActions';
import { StreamTracker } from '../../../apps/server/src/runtime/streamTracker';

const HOUR = 3_600_000;
const viewer = (id: string, name: string) => ({
  id, username: name.toLowerCase(), displayName: name, isBroadcaster: false, isMod: false, isVip: false, isSubscriber: false,
});

describe('stream summary', () => {
  beforeEach(async () => { await bootApp(); });

  it('counts who wrote and asked for songs, and shows it once the stream ends', async () => {
    const channel = createTestChannel({ stream: { isOnline: true, startedAt: 1000 } });
    const tracker = new StreamTracker(channel);
    const { streamSummary } = getBootedRepos();
    const last = async () => (await getBootedServices().streamSummary.getAt(channel.id, OWNER_ID, 0)).summary;

    await tracker.sync(2000);
    tracker.noteMessage(viewer('1', 'Lola'));
    tracker.noteMessage(viewer('1', 'Lola'));
    tracker.noteMessage(viewer('2', 'Juan'));
    tracker.noteMessage(viewer(OWNER_ID, 'streamer'));
    tracker.noteMessage(viewer('3', 'Nightbot'));
    await tracker.sync(3000);
    // Both ask for two songs (Lola wrote more); someone else asks for only one.
    for (const [twitchId, name] of [['2', 'Juan'], ['2', 'Juan'], ['1', 'Lola'], ['1', 'Lola'], ['4', 'Ana']]) {
      await streamSummary.addSong(channel.id, { twitchId, name });
    }
    await expect(last()).resolves.toBeNull();

    channel.stream.isOnline = false;
    await tracker.sync(5000);
    await expect(last()).resolves.toEqual({
      startedAt: 1000,
      endedAt: 5000,
      messages: 3,
      people: 2,
      followers: 0,
      subs: 0,
      chatters: [{ twitchId: '1', name: 'Lola', messages: 2 }, { twitchId: '2', name: 'Juan', messages: 1 }],
      winner: null,
      giveaways: 0,
      requester: { twitchId: '1', name: 'Lola', songs: 2 },
      raids: null,
    });
  });

  it('names the winners of the giveaways won during the stream', async () => {
    const channel = createTestChannel();
    const { streamSummary, giveaways } = getBootedRepos();
    await streamSummary.open(channel.id, 1000, 1000, false);
    const id = (await giveaways.create(channel.id, {
      prize: 'Keyboard', command: 'join', allowedRoles: [], language: 'en', battle: null, crySeconds: 0, durationSeconds: 60,
    }, 1500))!.id;
    await giveaways.addPerson(id, { twitchId: '1', name: 'Lola', color: null }, 1600);
    await giveaways.addPerson(id, { twitchId: '2', name: 'Juan', color: null }, 1600);
    await getBootedServices().giveaways.setOpen(channel.id, false);
    await getBootedServices().giveaways.fight(channel.id);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + HOUR });
    await getBootedServices().giveaways.advance(channel.id);
    await streamSummary.close(channel.id, Date.now() + 1000);

    const { summary } = await getBootedServices().streamSummary.getAt(channel.id, OWNER_ID, 0);
    expect(summary).toMatchObject({ giveaways: 1, winner: { prize: 'Keyboard', name: expect.stringMatching(/Lola|Juan/), twitchId: expect.stringMatching(/1|2/), people: 2 } });
    vi.useRealTimers();
  });

  it('goes on after a dropped connection, starts over on another stream, and closes one the app missed', async () => {
    const channel = createTestChannel();
    const { streamSummary } = getBootedRepos();
    const open = (at: number) => getBootedServices().streamSummary.open(channel.id, OWNER_ID, at, at);
    await open(HOUR);
    await streamSummary.addMessages(channel.id, [{ twitchId: '1', name: 'Lola', messages: 4 }]);
    await streamSummary.close(channel.id, 2 * HOUR);

    await open(2 * HOUR + 60_000);
    await expect(streamSummary.get(channel.id)).resolves.toMatchObject({ startedAt: HOUR, endedAt: null, viewers: [{ messages: 4 }] });

    // A new process finds it offline: it ended when it was last seen.
    await new StreamTracker(channel).sync(9 * HOUR);
    await expect(streamSummary.get(channel.id)).resolves.toMatchObject({ endedAt: 2 * HOUR + 60_000 });

    await open(10 * HOUR);
    await expect(streamSummary.get(channel.id)).resolves.toMatchObject({ startedAt: 10 * HOUR, viewers: [] });
  });

  it('counts the follows, subs, and raids of the stream', async () => {
    const channel = createTestChannel({ repos: getBootedRepos() });
    const { streamSummary } = getBootedRepos();
    const happen = (type: string, data: Record<string, unknown> = {}) => executeTwitchEvent({
      chat: { say: vi.fn(async () => {}) }, channel, event: { type, username: '', message: '', rewardTitle: '', data },
    });
    const raid = (id: string, name: string, viewers: number) => happen('channel.raid', { from_broadcaster_user_id: id, from_broadcaster_user_name: name, viewers });

    await happen('channel.follow');
    await getBootedServices().streamSummary.open(channel.id, OWNER_ID, HOUR, HOUR);
    await happen('channel.follow');
    await happen('channel.subscribe');
    await happen('channel.subscription.gift');
    await raid('7', 'Small', 5);
    await raid('8', 'Big', 84);
    await raid('9', 'Other', 12);
    await streamSummary.close(channel.id, 2 * HOUR);
    await happen('channel.follow');

    const { summary } = await getBootedServices().streamSummary.getAt(channel.id, OWNER_ID, 0);
    expect(summary).toMatchObject({ followers: 1, subs: 1, raids: { count: 3, top: { twitchId: '8', name: 'Big', viewers: 84 } } });
  });

  it('keeps the last 30 streams, newest first', async () => {
    const channel = createTestChannel();
    const { streamSummary } = getBootedRepos();
    const at = (index: number) => getBootedServices().streamSummary.getAt(channel.id, OWNER_ID, index);
    for (let stream = 1; stream <= 32; stream++) {
      await getBootedServices().streamSummary.open(channel.id, OWNER_ID, stream * HOUR, stream * HOUR);
      await streamSummary.addMessages(channel.id, [{ twitchId: '1', name: 'Lola', messages: stream }]);
      await streamSummary.close(channel.id, stream * HOUR + 60_000);
    }

    await expect(at(0)).resolves.toMatchObject({ at: 0, total: 30, summary: { messages: 32 } });
    await expect(at(1)).resolves.toMatchObject({ at: 1, summary: { messages: 31 } });
    await expect(at(99)).resolves.toMatchObject({ at: 29, summary: { messages: 3 } });
  });
});
