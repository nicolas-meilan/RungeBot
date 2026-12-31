import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattleStage } from '@runge-bot/contracts/battle';
import { VERSUS_BATTLE_ID } from '@runge-bot/contracts/battle';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import { VERSUS_BATTLE_ID as CORE_VERSUS, VERSUS_REMATCH_SECONDS, type GiveawaySettings } from '@runge-bot/core/domain/giveaway';
import type { GiveawayService } from '@runge-bot/core/useCases/giveaways';
import type { OverlayConnection } from '../../../apps/server/src/services/botEvents';
import type { GiveawayStage as Stage, GiveawayStageOptions } from '../../../apps/server/src/services/giveawayStage';
import { bootApp, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';

// The clock, the chat, the faces, and the music of the giveaway that goes on, over the real database.

let giveaways: GiveawayService;
let GiveawayStage: typeof Stage;
let stages: Stage[];
const announce = vi.fn<(channelId: number, message: string) => void>();
const holdMusic = vi.fn<(channelId: number, hold: boolean) => void>();
const fetchAvatars = vi.fn<NonNullable<GiveawayStageOptions['fetchAvatars']>>();

const start = (more: GiveawayStageOptions = {}) => {
  const stage = new GiveawayStage(giveaways, getBootedRepos().giveaways, { announce, holdMusic, fetchAvatars, ...more });
  stages.push(stage);
  return stage;
};
/** An overlay that opened: what it received. */
const openOverlay = (stage: Stage, source: OverlayConnection['source'] = 'alerts') => {
  const received: (BattleStage | null)[] = [];
  const connection = { source, send: (payload: string) => received.push((JSON.parse(payload) as { stage: BattleStage | null }).stage) } as unknown as OverlayConnection;
  stage.overlayMessage(OWNER_USER_ID, connection, { type: 'GIVEAWAY_READY' });
  return { received, close: () => stage.overlayClosed(OWNER_USER_ID, connection), last: () => received.at(-1) };
};
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const open = (changes: Partial<GiveawaySettings> = {}) => giveaways.open(OWNER_USER_ID, {
  prize: 'Key', command: 'join', allowedRoles: [UserRole.BASIC], language: 'en', battle: { id: 'dragon', url: 'https://rungebot.app/giveaways/dragon/' }, crySeconds: 45, durationSeconds: 60, ...changes,
});
const join = async (count: number) => {
  for (let i = 0; i < count; i += 1) await giveaways.join(OWNER_USER_ID, { twitchId: `9${i}`, name: `User${i}`, color: null });
};
const said = () => announce.mock.calls.map(([, message]) => message);

beforeEach(async () => {
  await bootApp();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const { createGiveawayService } = await import('@runge-bot/core/useCases/giveaways');
  ({ GiveawayStage } = await import('../../../apps/server/src/services/giveawayStage'));
  giveaways = createGiveawayService(getBootedRepos());
  stages = [];
  for (const mock of [announce, holdMusic, fetchAvatars]) mock.mockReset();
  fetchAvatars.mockImplementation(async (_channel, ids) => new Map(ids.map((id) => [id, `https://static-cdn.jtvnw.net/${id}-300x300.png`])));
});
afterEach(() => {
  stages.forEach((stage) => stage.beforeApplicationShutdown());
  vi.useRealTimers();
});

it('says nothing of one cancelled during the sign-up', async () => {
  const stage = start();
  await open();
  stage.cancelled(OWNER_USER_ID, await giveaways.cancel(OWNER_USER_ID));
  await pass(1000);
  expect(announce).not.toHaveBeenCalled();
});

it('tells the chat who was removed, the ones removed one after the other together', async () => {
  const stage = start();
  await open({ language: 'es', prize: 'un teclado' });
  await join(14);
  const people = (await giveaways.getLastPeople((await giveaways.getCurrent(OWNER_USER_ID))!, 100)).reverse();
  const remove = async (from: number, to: number) => {
    for (const { id } of people.slice(from, to)) {
      const { giveaway, name } = await giveaways.removePerson(OWNER_USER_ID, id);
      stage.removed(OWNER_USER_ID, giveaway, name);
      await pass(2000);
    }
    await pass(5000);
  };
  await remove(0, 1);
  await remove(1, 3);
  await remove(3, 13);
  expect(said()).toEqual([
    '⚠️ User0 quedó fuera del sorteo de un teclado.',
    '⚠️ User1 y User2 quedaron fuera del sorteo de un teclado.',
    '⚠️ User3, User4, User5, User6, User7, User8, User9, User10 y 2 más quedaron fuera del sorteo de un teclado.',
  ]);
});

it('tells the chat when a giveaway is cancelled after the draw, and clears the overlay', async () => {
  const stage = start();
  const overlay = openOverlay(stage);
  await open({ language: 'es', prize: 'un teclado' });
  await join(3);
  await giveaways.fight(OWNER_USER_ID);
  stage.sync(OWNER_USER_ID);
  await pass(1000);
  stage.cancelled(OWNER_USER_ID, await giveaways.cancel(OWNER_USER_ID));
  stage.sync(OWNER_USER_ID);
  await pass(1000);
  expect(said().at(-1)).toBe('⚠️ Se canceló el sorteo de un teclado con la pelea ya empezada. No hay ganador.');
  expect(overlay.last()).toBeNull();
});

describe('the streamer', () => {
  const nico = { name: 'nico', avatar: 'https://static-cdn.jtvnw.net/nico.png' };

  it('goes to the battle, asked once', async () => {
    const fetchStreamer = vi.fn(async () => nico);
    const stage = start({ fetchStreamer });
    const overlay = openOverlay(stage);
    await open();
    await join(2);
    stage.sync(OWNER_USER_ID);
    await pass(1000);
    expect(overlay.last()).toMatchObject({ phase: 'lobby', streamer: nico });
    await giveaways.fight(OWNER_USER_ID);
    stage.sync(OWNER_USER_ID);
    await pass(1000);
    expect(overlay.last()).toMatchObject({ phase: 'fight', streamer: nico });
    expect(fetchStreamer).toHaveBeenCalledTimes(1);
  });

  it('does not stop the giveaway when Twitch fails or never answers', async () => {
    for (const fetchStreamer of [() => Promise.reject(new Error('down')), () => new Promise<undefined>(() => undefined)]) {
      const asked = start({ fetchStreamer }).getStreamer(OWNER_USER_ID);
      await pass(2000);
      await expect(asked).resolves.toBeUndefined();
    }
  });
});

describe('the clock of a giveaway', () => {
  it('goes by itself from the fight to the cry and to the defeat, and tells the chat each one once', async () => {
    const stage = start();
    const overlay = openOverlay(stage);
    await open();
    await join(3);
    stage.sync(OWNER_USER_ID);
    await pass(1000);
    await giveaways.fight(OWNER_USER_ID);
    stage.sync(OWNER_USER_ID);
    await pass(1000);
    const { fightSeconds, finalist } = (await giveaways.getCurrent(OWNER_USER_ID))!;
    expect(overlay.last()).toMatchObject({ phase: 'fight', seconds: fightSeconds, cry: 45, players: [{ name: finalist!.name }, {}, {}] });

    await pass(fightSeconds * 1000);
    expect((await giveaways.getCurrent(OWNER_USER_ID))!.phase).toBe('cry');
    // The page of the battle keeps the time: it is not told again.
    const heard = overlay.received.length;
    await pass(30_000);
    expect(overlay.received).toHaveLength(heard);
    expect((await giveaways.getCurrent(OWNER_USER_ID))!.phase).toBe('cry');
    await pass(20_000);
    expect(overlay.last()).toMatchObject({ phase: 'lost' });
    stage.sync(OWNER_USER_ID);
    await pass(1000);
    expect(said()).toEqual([
      expect.stringContaining('!join'), expect.stringContaining('fight begins'), expect.stringContaining(`@${finalist!.name}, you are the last one`), expect.stringContaining('The boss wins'),
    ]);
  });

  it('goes on after a restart: it does not repeat what the chat heard, and gives the time to write again', async () => {
    const before = start();
    await open();
    await join(2);
    await giveaways.fight(OWNER_USER_ID);
    before.sync(OWNER_USER_ID);
    await pass(65_000);
    expect((await giveaways.getCurrent(OWNER_USER_ID))!.phase).toBe('cry');
    before.beforeApplicationShutdown();
    announce.mockClear();
    await pass(10 * 60_000);

    const after = start();
    await after.onApplicationBootstrap();
    await pass(40_000);
    expect((await giveaways.getCurrent(OWNER_USER_ID))!.phase).toBe('cry');
    expect(said()).toEqual([]);
    await pass(10_000);
    expect(said()).toEqual([expect.stringContaining('The boss wins')]);
  });

  it('says who won when the battle shows it, or at once when there is no battle', async () => {
    const stage = start();
    for (const [battle, wait] of [[{ id: 'dragon', url: 'https://rungebot.app/giveaways/dragon/' }, 5000], [null, 0]] as const) {
      await open({ battle });
      await join(2);
      await giveaways.fight(OWNER_USER_ID);
      await getBootedRepos().giveaways.setPhase((await giveaways.getCurrent(OWNER_USER_ID))!.id, ['fight'], 'cry', Date.now());
      await giveaways.decide(OWNER_USER_ID, true);
      stage.sync(OWNER_USER_ID);
      await pass(600);
      if (wait) {
        expect(said()).toEqual([]);
        await pass(wait);
      }
      expect(said()).toEqual([expect.stringMatching(/^🏆 @User[01] wins Key!$/)]);
      announce.mockClear();
    }
  });
});

describe('what the overlays of a giveaway receive', () => {
  it('shows the last who joined, only in the source of the alerts, and nothing of a victory that ended', async () => {
    const stage = start();
    await open();
    await join(30);
    const music = openOverlay(stage, 'music');
    const overlay = openOverlay(stage);
    await pass(0);
    expect(music.received).toEqual([]);
    expect(overlay.last()).toMatchObject({ phase: 'lobby', count: 30, command: '!join' });
    expect(overlay.last()!.players.map(({ name }) => name)).toEqual(Array.from({ length: 24 }, (_, i) => `User${i + 6}`));

    await giveaways.fight(OWNER_USER_ID);
    await getBootedRepos().giveaways.setPhase((await giveaways.getCurrent(OWNER_USER_ID))!.id, ['fight'], 'won', Date.now());
    const late = openOverlay(stage);
    await pass(0);
    expect(late.last()).toMatchObject({ phase: 'won' });
    await pass(60_000);
    const tooLate = openOverlay(stage);
    await pass(0);
    expect(tooLate.received).toEqual([null]);
  });

  it('holds the music during the battle, and gives it back when it ends or when no overlay is left', async () => {
    const stage = start();
    const overlay = openOverlay(stage);
    await open();
    await join(2);
    stage.sync(OWNER_USER_ID);
    await pass(600);
    expect(holdMusic).toHaveBeenLastCalledWith(OWNER_USER_ID, false);
    await giveaways.fight(OWNER_USER_ID);
    stage.sync(OWNER_USER_ID);
    await pass(600);
    expect(holdMusic).toHaveBeenLastCalledWith(OWNER_USER_ID, true);
    overlay.close();
    expect(holdMusic).toHaveBeenLastCalledWith(OWNER_USER_ID, false);

    openOverlay(stage);
    await getBootedRepos().giveaways.setPhase((await giveaways.getCurrent(OWNER_USER_ID))!.id, ['fight'], 'won', Date.now());
    stage.sync(OWNER_USER_ID);
    await pass(600);
    expect(holdMusic).toHaveBeenLastCalledWith(OWNER_USER_ID, true);
    await pass(20_000);
    expect(holdMusic).toHaveBeenLastCalledWith(OWNER_USER_ID, false);
  });
});

describe('the faces of who joined', () => {
  it('asks a hundred at a time, once each, and gives a crowd the small ones', async () => {
    const stage = start();
    const overlay = openOverlay(stage);
    await open();
    await join(130);
    stage.sync(OWNER_USER_ID);
    await pass(3000);
    expect(fetchAvatars.mock.calls.map(([, ids]) => ids.length)).toEqual([100, 30]);
    await giveaways.fight(OWNER_USER_ID);
    stage.sync(OWNER_USER_ID);
    await pass(1000);
    const [finalist, second] = overlay.last()!.players;
    expect(finalist!.avatar).toMatch(/-300x300\.png$/);
    expect(second!.avatar).toMatch(/-70x70\.png$/);
  });

  it('leaves Twitch alone for a while when it does not answer, and the giveaway goes on', async () => {
    fetchAvatars.mockResolvedValue(undefined);
    const stage = start();
    const overlay = openOverlay(stage);
    await open();
    await join(1);
    for (let i = 0; i < 5; i += 1) {
      stage.sync(OWNER_USER_ID);
      await pass(1000);
    }
    expect(fetchAvatars).toHaveBeenCalledTimes(1);
    expect(overlay.last()!.players).toEqual([{ name: 'User0' }]);
    await pass(30_000);
    stage.sync(OWNER_USER_ID);
    await pass(1000);
    expect(fetchAvatars).toHaveBeenCalledTimes(2);
  });
});

describe('chat vs chat', () => {
  const versus = { id: VERSUS_BATTLE_ID, url: 'https://rungebot.app/giveaways/versus/' };
  const current = async () => (await giveaways.getCurrent(OWNER_USER_ID))!;

  it('begins the rematch by itself after a defeat, until nobody else is left', async () => {
    expect(VERSUS_BATTLE_ID).toBe(CORE_VERSUS);
    const stage = start();
    await open({ battle: versus });
    await join(2);
    await giveaways.fight(OWNER_USER_ID);
    stage.sync(OWNER_USER_ID);
    await pass(1000);
    const { finalist } = await current();

    await pass(107_000);
    expect((await current()).phase).toBe('lost');
    await pass(VERSUS_REMATCH_SECONDS * 1000 + 1000);
    expect(await current()).toMatchObject({ phase: 'fight', round: 2, fallen: { name: finalist!.name } });
    expect(said()).toContainEqual(expect.stringContaining('badly hurt'));
    expect(said()).toContainEqual(expect.stringContaining('did not make it'));

    // Only the second one is left: their defeat is the end of it, and nothing keeps trying.
    await pass(200_000);
    expect(await current()).toMatchObject({ phase: 'lost', round: 2 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for the streamer after a defeat against a boss', async () => {
    const stage = start();
    await open();
    await join(2);
    await giveaways.fight(OWNER_USER_ID);
    stage.sync(OWNER_USER_ID);
    await pass(200_000);
    expect(await current()).toMatchObject({ phase: 'lost', round: 1 });
  });
});
