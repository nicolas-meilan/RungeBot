import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The battle pages (apps/giveaways) as the overlay sees them: messages go in, and what is checked is what they paint. The canvas is a fake one that
 * keeps the texts; the boss tells its life, because the engine gives it to its drawing.
 */
const app = path.resolve(process.cwd(), 'apps/giveaways');
const scenes = readdirSync(app).filter((name) => existsSync(path.join(app, name, 'boss.js')));

interface Pose {
  t: number;
  life: number;
  off: number;
  wind: number;
  hit: number;
}
interface Boss {
  names: { es: string; en: string };
  core: [number, number] | ((pose: Pose) => [number, number]);
  mouth: (pose: Pose) => [number, number];
  draw: (pose: Pose) => void;
  stays?: boolean;
  [key: string]: unknown;
}
const load = async <T>(file: string): Promise<T> => (await import(/* @vite-ignore */ path.join(app, file))) as T;

/** World units: the canvas is 480 x 270 here, so one unit is one pixel. */
const CAMERA = { width: 164, height: 98 };
const FRAME = 0.05;

let pictures: { width: number; height: number; to: number[] }[];
let texts: { value: string; x: number; y: number }[];
let frames: ((now: number) => void)[];
let now: number;
let overlay: { postMessage: ReturnType<typeof vi.fn> };

const fakeContext = (canvas: HTMLCanvasElement) =>
  new Proxy({ canvas } as Record<string | symbol, unknown>, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'measureText') return (value: string) => ({ width: value.length * 6 });
      if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => ({ addColorStop: () => undefined });
      if (key === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) });
      if (key === 'drawImage') return (from: HTMLCanvasElement, ...to: number[]) => void (canvas.id && pictures.push({ width: from.width, height: from.height, to }));
      if (key === 'fillText') return (value: string, x: number, y: number) => void texts.push({ value, x, y });
      return () => undefined;
    },
  });

beforeEach(() => {
  vi.resetModules();
  texts = [];
  pictures = [];
  frames = [];
  now = 0;
  overlay = { postMessage: vi.fn() };
  let seed = 7;
  vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, fakeContext(this));
    return contexts.get(this) as never;
  });
  vi.stubGlobal('parent', overlay);
  vi.stubGlobal('requestAnimationFrame', (frame: (now: number) => void) => frames.push(frame));
  vi.stubGlobal('innerWidth', 480);
  vi.stubGlobal('innerHeight', 270);
  vi.stubGlobal('devicePixelRatio', 1);
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: () => Promise.resolve([]) } });
  document.body.innerHTML = '<canvas id="battle"></canvas>';
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const people = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `viewer${i}`, color: '#5fb0ff' }));

/** Opens the page of a battle, and gives the overlay's side of it. */
const open = async (boss: Boss) => {
  const poses: Pose[] = [];
  const watched = {
    ...boss,
    draw(pose: Pose) {
      poses.push(pose);
      boss.draw(pose);
    },
  };
  const { startBattle } = await load<{ startBattle: (boss: Boss) => Promise<void> }>('engine/battle.js');
  await startBattle(watched);
  const send = (message: Record<string, unknown>) =>
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'RUNGE_BATTLE', v: 1, lang: 'es', volume: 0, ...message }, source: overlay as never }));
  /** Lets time pass, and calls `each` after every frame with what it painted. */
  const pass = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) {
      now += FRAME * 1000;
      texts = [];
      for (const frame of frames.splice(0)) frame(now);
      each?.();
    }
  };
  const said = (type: string) => overlay.postMessage.mock.calls.filter(([message]) => (message as { type: string }).type === type).length;
  return { send, pass, said, poses, pose: () => poses[poses.length - 1], shows: (value: string) => texts.some((text) => text.value.includes(value)) };
};
const scene = async (id: string) => (await load<{ boss: Boss }>(`${id}/boss.js`)).boss;
const fight = (count: number, more = {}) => ({ phase: 'fight', title: 'Teclado', count, players: people(count), seconds: 30, cry: 45, ...more });
const blowNumbers = () => texts.filter(({ value, x, y }) => /^\d+$/.test(value) && !(x < 200 && y < 60)).length;

describe('the pace', () => {
  afterEach(() => window.history.replaceState(null, '', window.location.pathname));

  it('takes every frame of the screen, as an overlay asks for it, and waits between them only with fps', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const overlayPage = await open(await scene('dragon'));
    overlayPage.pass(FRAME);
    expect(frames).toHaveLength(1);

    vi.resetModules();
    frames = [];
    window.history.replaceState(null, '', '?fps=30');
    const panelPage = await open(await scene('dragon'));
    panelPage.pass(FRAME);
    expect(frames).toHaveLength(0);
    vi.advanceTimersByTime(34);
    expect(frames).toHaveLength(1);
  });
});

describe('the fight', () => {
  it('says it is ready, and shows how to join', async () => {
    const page = await open(await scene('dragon'));
    expect(page.said('RUNGE_BATTLE_READY')).toBe(1);
    page.send({ phase: 'lobby', title: 'Teclado', command: '!sorteo', count: 3, players: people(3) });
    page.pass(1);
    expect(page.shows('!sorteo')).toBe(true);
    expect(page.poses).toHaveLength(0);
  });

  it.each([
    ['1280 x 720', 1280, 720, 3, 1440, 810],
    ['1920 x 1080', 1920, 1080, 4, 1920, 1080],
    ['2560 x 1440', 2560, 1440, 6, 2880, 1620],
    ['3840 x 2160', 3840, 2160, 8, 3840, 2160],
    ['ultrawide', 2560, 1080, 4, 2560, 1080],
    ['vertical', 1080, 1920, 3, 1440, 2560],
    ['the size OBS gives a new source', 800, 600, 2, 960, 720],
  ])('fills a canvas of %s without stretching: every pixel of the world is the same size', async (_name, width, height, unit, viewWidth, viewHeight) => {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    const page = await open(await scene('dragon'));
    page.send(fight(5));
    page.pass(3);
    pictures = [];
    page.pass(FRAME);
    const canvas = document.querySelector('canvas')!;
    expect([canvas.width, canvas.height]).toEqual([viewWidth, viewHeight]);
    // The same shape as the screen, so the browser does not stretch it either.
    expect(canvas.width / canvas.height).toBeCloseTo(width / height, 2);
    const worlds = pictures.filter((picture) => picture.width === 480 && picture.height === 270 && picture.to.length === 4).map(({ to }) => to.slice(2));
    expect(worlds.length).toBeGreaterThan(0);
    for (const size of worlds) expect(size).toEqual([480 * unit, 270 * unit]);
  });

  it.each([1, 2, 14, 300])('takes life from the boss only when a blow lands, with %i people', async (count) => {
    const page = await open(await scene('dragon'));
    page.send(fight(count));
    let life = 1,
      sinceBlow = Infinity,
      blows = 0,
      before = 0;
    page.pass(29, () => {
      const numbers = blowNumbers();
      if (numbers > before) blows++;
      before = numbers;
      sinceBlow = numbers ? 0 : sinceBlow + FRAME;
      const next = page.pose().life;
      expect(next).toBeLessThanOrEqual(life);
      // The bar takes a moment to slide after each blow; with none, it stays where it is.
      if (life - next > 0.001) expect(sinceBlow).toBeLessThan(0.8);
      life = next;
    });
    expect(blows).toBeGreaterThan(3);
    expect(life).toBeLessThan(0.35);
  });

  it('keeps the boss whole until the first blow', async () => {
    const page = await open(await scene('dragon'));
    page.send(fight(2));
    page.pass(4);
    expect(page.pose().life).toBe(1);
    expect(blowNumbers()).toBe(0);
  });

  it('writes nothing in the corner of the camera', async () => {
    const page = await open(await scene('dragon'));
    page.send(fight(60));
    page.pass(29, () => expect(texts.filter(({ x, y }) => x < CAMERA.width && y < CAMERA.height)).toEqual([]));
  });

  it('catches up when the page opens late', async () => {
    const page = await open(await scene('dragon'));
    page.send(fight(14, { elapsed: 20 }));
    page.pass(FRAME);
    expect(page.pose().life).toBeLessThan(0.6);
    page.pass(11);
    expect(page.shows('ESCRIBE EN EL CHAT')).toBe(true);
  });
});

describe('who wins', () => {
  const names = () => texts.filter(({ value }) => value.startsWith('viewer')).map(({ value, x, y }) => ({ value, x, y }));
  /** What the screen shows of the people, a moment after they come in and when they are all in their places. */
  const seen = async (players: object[], more = {}) => {
    vi.resetModules();
    frames = [];
    const page = await open(await scene('dragon'));
    page.send({ ...fight(players.length, more), players });
    page.pass(1);
    const entering = names();
    page.pass(3);
    return { entering, placed: names() };
  };

  it.each([3, 12, 20])('is not told by the places of %i people, nor by whose name is in front', async (count) => {
    const list = people(count);
    const first = await seen(list, { round: '1-1' });
    expect(first.placed).toHaveLength(count);
    // The same people with another winner, and with the opposite order: nothing moves.
    expect(await seen([...list.slice(1), list[0]!], { round: '1-1' })).toEqual(first);
    expect(await seen([...list].reverse(), { round: '1-1' })).toEqual(first);
  });

  it('stands in another place in each fight', async () => {
    const places = new Set<string>();
    for (let round = 1; round <= 20; round++) {
      const { placed } = await seen(people(12), { round: `1-${round}` });
      const winner = placed.find(({ value }) => value === 'viewer0')!;
      places.add(`${Math.round(winner.x)},${Math.round(winner.y)}`);
    }
    expect(places.size).toBeGreaterThan(6);
  });

  it('is not told by a better picture: the big one of the finalist comes with the duel', async () => {
    const asked: string[] = [];
    vi.stubGlobal('Image', class {
      set src(value: string) { asked.push(value); }
    });
    const page = await open(await scene('dragon'));
    const players = people(70).map((player, i) => ({ ...player, avatar: `https://cdn.example/${i}-${i ? '70x70' : '300x300'}.png` }));
    page.send({ ...fight(70), players });
    page.pass(28);
    // The pages of the tests before this one hear the message too.
    const before = asked.length;
    expect(new Set(asked).size).toBe(70);
    expect(asked.every((url) => url.endsWith('-70x70.png'))).toBe(true);
    page.pass(4);
    expect(asked.slice(before)).toEqual(['https://cdn.example/0-300x300.png']);
  });
});

describe('a long fight', () => {
  it.each([1, 3, 40])('keeps the boss attacking all the time, with %i people', async (count) => {
    const page = await open(await scene('dragon'));
    page.send(fight(count, { seconds: 300 }));
    page.pass(8);
    let quiet = 0,
      longest = 0;
    page.pass(288, () => {
      quiet = page.pose().hit > 0.5 ? 0 : quiet + FRAME;
      longest = Math.max(longest, quiet);
    });
    expect(longest).toBeLessThan(5);
    expect(page.shows('ESCRIBE EN EL CHAT')).toBe(false);
    page.pass(6);
    expect(page.shows('ESCRIBE EN EL CHAT')).toBe(true);
  });
});

describe('the end', () => {
  it('calls the first of the list, and gives them the victory with their cry', async () => {
    const page = await open(await scene('dragon'));
    page.send(fight(14));
    page.pass(32);
    expect(page.shows('@viewer0')).toBe(true);
    const life = page.pose().life;
    page.pass(5);
    // Waiting for the cry takes no life.
    expect(page.pose().life).toBeCloseTo(life, 2);
    page.send({ phase: 'won', text: '¡Es mío!' });
    page.pass(1);
    expect(page.shows('¡Es mío!')).toBe(true);
    page.pass(5);
    expect(page.shows('viewer0') && page.shows('GANA EL SORTEO')).toBe(true);
    page.pass(12);
    expect(page.said('RUNGE_BATTLE_DONE')).toBe(1);
  });

  it('goes to the victory alone without a cry', async () => {
    const page = await open(await scene('dragon'));
    page.send(fight(14, { cry: 0 }));
    page.pass(39);
    expect(page.shows('GANA EL SORTEO')).toBe(true);
  });

  it('gives the boss the victory, and in the rematch its life goes up and falls with blows again', async () => {
    const page = await open(await scene('dragon'));
    page.send(fight(14));
    page.pass(32);
    page.send({ phase: 'lost' });
    page.pass(4);
    expect(page.shows('GANA LA CALAMIDAD')).toBe(true);
    const [fallen, ...rest] = people(14);
    page.send({ phase: 'fight', title: 'Teclado', count: 13, players: rest, fallen, seconds: 24, cry: 45 });
    page.pass(7);
    expect(page.pose().life).toBeCloseTo(0.6, 1);
    page.pass(18);
    expect(page.pose().life).toBeLessThan(0.3);
    expect(page.shows('@viewer1')).toBe(true);
  });

  it('breaks the boss to pieces, but not one that stays to draw its own end', async () => {
    for (const [id, stays] of [
      ['dragon', false],
      ['newyear', true],
    ] as const) {
      vi.resetModules();
      frames = [];
      const page = await open(await scene(id));
      page.send(fight(3, { cry: 0 }));
      page.pass(38);
      const painted = page.poses.length;
      page.pass(0.5);
      expect(page.poses.length > painted).toBe(stays);
      if (stays) {
        expect(page.pose().off).toBeGreaterThan(0);
        expect(page.pose().life).toBeCloseTo(0, 2);
      }
    }
  });
});

describe('the scenes', () => {
  it.each(scenes)('%s plays a whole fight, in both languages', async (id) => {
    const boss = await scene(id);
    const page = await open(boss);
    page.send(fight(24, { cry: 0 }));
    page.pass(6);
    expect(page.shows(boss.names.es)).toBe(true);
    page.send({ lang: 'en' });
    page.pass(FRAME);
    expect(page.shows(boss.names.en)).toBe(true);
    page.pass(33);
    expect(page.shows('WINS THE GIVEAWAY')).toBe(true);
  });

  it.each(scenes)('%s keeps its boss at the right, away from the people', async (id) => {
    const boss = await scene(id);
    for (const life of [1, 0.5, 0]) {
      const pose = { t: 1, life, off: -1, wind: 0, hit: 1 };
      const [x, y] = typeof boss.core === 'function' ? boss.core(pose) : boss.core;
      expect(x).toBeGreaterThan(300);
      expect(y).toBeGreaterThan(30);
      expect(y).toBeLessThan(200);
      expect(boss.mouth(pose)[0]).toBeGreaterThan(CAMERA.width);
    }
  });

  it('streamer shows the picture of the streamer and their name, and the others leave them out', async () => {
    const asked: string[] = [];
    vi.stubGlobal('Image', class {
      set src(value: string) { asked.push(value); }
    });
    const streamer = { name: 'nico', avatar: 'https://static-cdn.jtvnw.net/nico.png' };
    const page = await open(await scene('streamer'));
    page.send(fight(3, { streamer }));
    page.pass(6);
    expect(asked).toContain(streamer.avatar);
    expect(page.shows('nico')).toBe(true);

    vi.resetModules();
    frames = [];
    const other = await open(await scene('dragon'));
    other.send(fight(3, { streamer }));
    other.pass(6);
    expect(other.shows('nico')).toBe(false);
  });

  it('newyear lowers the ball as it loses life', async () => {
    const { core } = await scene('newyear');
    const height = (life: number) => (core as (pose: Pose) => [number, number])({ t: 0, life, off: -1, wind: 0, hit: 0 })[1];
    expect(height(1)).toBeLessThan(height(0.5));
    expect(height(0.5)).toBeLessThan(height(0));
  });

  it.each([
    ['2026-12-31T12:00:00', '2027'],
    ['2027-01-01T12:00:00', '2027'],
    ['2027-02-01T12:00:00', '2028'],
  ])('newyear says the year that comes: on %s, %s', async (date, year) => {
    vi.useFakeTimers({ now: new Date(date), toFake: ['Date'] });
    const { names } = await scene('newyear');
    expect(names.es).toContain(year);
    expect(names.en).toContain(year);
  });
});
