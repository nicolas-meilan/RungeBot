import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Chat vs chat (apps/giveaways/engine/melee.js) as the overlay sees it: messages go in, and what is checked is what it paints. The canvas is a
 * fake one that keeps the texts.
 */
const FRAME = 0.05;
const CAMERA = { width: 164, height: 98 };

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
      if (key === 'fillText') return (value: string, x: number, y: number) => void texts.push({ value, x, y });
      return () => undefined;
    },
  });

beforeEach(() => {
  vi.resetModules();
  texts = [];
  frames = [];
  now = 0;
  overlay = { postMessage: vi.fn() };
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
  document.body.innerHTML = '';
});

const people = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `viewer${i}`, color: '#5fb0ff' }));
const open = async () => {
  const { startMelee } = (await import(/* @vite-ignore */ path.resolve(process.cwd(), 'apps/giveaways/engine/melee.js'))) as { startMelee: () => Promise<void> };
  await startMelee();
  const send = (message: Record<string, unknown>) =>
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'RUNGE_BATTLE', v: 1, lang: 'es', volume: 0, ...message }, source: overlay as never }));
  const pass = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) {
      now += FRAME * 1000;
      texts = [];
      for (const frame of frames.splice(0)) frame(now);
      each?.();
    }
  };
  return { send, pass, shows: (value: string) => texts.some((text) => text.value.includes(value)) };
};
const fight = (players: object[], more = {}) => ({ phase: 'fight', round: '1', title: 'Teclado', count: players.length, players, seconds: 30, cry: 45, ...more });
const names = () => texts.filter(({ value }) => value.startsWith('viewer')).map(({ value, x, y }) => ({ value, x, y }));

describe('chat vs chat', () => {
  it('does not tell who wins by where people are nor how they move, whatever the order of the draw', async () => {
    const list = people(12);
    const seen = async (players: object[]) => {
      vi.resetModules();
      frames = [];
      const page = await open();
      page.send(fight(players));
      page.pass(2.5);
      return names();
    };
    const first = await seen(list);
    expect(first).toHaveLength(12);
    expect(await seen([...list].reverse())).toEqual(first);
    expect(await seen([...list.slice(1), list[0]!])).toEqual(first);
  });

  it.each([1, 2, 14, 300])('ends with the finalist badly hurt, and writes nothing on the camera, with %i people', async (count) => {
    const page = await open();
    page.send(fight(people(count)));
    page.pass(34, () => expect(texts.filter(({ x, y }) => x < CAMERA.width && y < CAMERA.height)).toEqual([]));
    expect(page.shows('@viewer0')).toBe(true);
    expect(page.shows('¡RECIBISTE MUCHO DAÑO!')).toBe(true);
    page.send({ phase: 'won', text: '¡Acá estoy!' });
    page.pass(2);
    expect(page.shows('¡SALVADO!') && page.shows('¡Acá estoy!')).toBe(true);
    page.pass(4);
    expect(page.shows('GANA EL SORTEO')).toBe(true);
    page.pass(12);
    expect(overlay.postMessage).toHaveBeenCalledWith({ type: 'RUNGE_BATTLE_DONE' }, '*');
  });

  it('saves the finalist by itself when nobody has to write', async () => {
    const page = await open();
    page.send(fight(people(5), { cry: 0 }));
    page.pass(42);
    expect(page.shows('viewer0') && page.shows('GANA EL SORTEO')).toBe(true);
  });

  it('keeps the soul of who did not write until the rematch, where the others fight again', async () => {
    const page = await open();
    const [fallen, ...rest] = people(6);
    page.send(fight([fallen!, ...rest]));
    page.pass(32);
    page.send({ phase: 'lost' });
    page.pass(4);
    expect(page.shows('viewer0 no sobrevivió')).toBe(true);
    page.send(fight(rest, { round: '2', fallen }));
    page.pass(3);
    expect(page.shows('LA FURIA DEL CHAT')).toBe(true);
    page.pass(29);
    expect(page.shows('@viewer1')).toBe(true);
  });

  it('catches up when the page opens late', async () => {
    const page = await open();
    page.send(fight(people(8), { elapsed: 40 }));
    page.pass(FRAME);
    expect(page.shows('@viewer0')).toBe(true);
  });
});
