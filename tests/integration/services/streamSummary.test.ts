import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, createTestChannel, getBootedRepos, getBootedServices, OWNER_ID } from '../../helpers/app';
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
    const last = () => getBootedServices().streamSummary.getLast(channel.id, OWNER_ID);

    await tracker.sync(2000);
    tracker.noteMessage(viewer('1', 'Lola'));
    tracker.noteMessage(viewer('1', 'Lola'));
    tracker.noteMessage(viewer('2', 'Juan'));
    tracker.noteMessage(viewer(OWNER_ID, 'streamer'));
    tracker.noteMessage(viewer('3', 'Nightbot'));
    await tracker.sync(3000);
    await streamSummary.addSong(channel.id, { twitchId: '2', name: 'Juan' });
    await expect(last()).resolves.toBeNull();

    channel.stream.isOnline = false;
    await tracker.sync(5000);
    await expect(last()).resolves.toEqual({
      startedAt: 1000,
      endedAt: 5000,
      chatters: [{ name: 'Lola', messages: 2 }, { name: 'Juan', messages: 1 }],
      winners: [],
      requester: { name: 'Juan', songs: 1 },
    });
  });

  it('names the winners of the giveaways won during the stream', async () => {
    const channel = createTestChannel();
    const { streamSummary, giveaways } = getBootedRepos();
    await streamSummary.open(channel.id, 1000, 1000);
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

    const summary = await getBootedServices().streamSummary.getLast(channel.id, OWNER_ID);
    expect(summary?.winners).toEqual([{ prize: 'Keyboard', name: expect.stringMatching(/Lola|Juan/), people: 2 }]);
    vi.useRealTimers();
  });

  it('goes on after a dropped connection, starts over on another stream, and closes one the app missed', async () => {
    const channel = createTestChannel();
    const { streamSummary } = getBootedRepos();
    await streamSummary.open(channel.id, HOUR, HOUR);
    await streamSummary.addMessages(channel.id, [{ twitchId: '1', name: 'Lola', messages: 4 }]);
    await streamSummary.close(channel.id, 2 * HOUR);

    await streamSummary.open(channel.id, 2 * HOUR + 60_000, 2 * HOUR + 60_000);
    await expect(streamSummary.get(channel.id)).resolves.toMatchObject({ startedAt: HOUR, endedAt: null, viewers: [{ messages: 4 }] });

    // A new process finds it offline: it ended when it was last seen.
    await new StreamTracker(channel).sync(9 * HOUR);
    await expect(streamSummary.get(channel.id)).resolves.toMatchObject({ endedAt: 2 * HOUR + 60_000 });

    await streamSummary.open(channel.id, 10 * HOUR, 10 * HOUR);
    await expect(streamSummary.get(channel.id)).resolves.toMatchObject({ startedAt: 10 * HOUR, viewers: [] });
  });
});
