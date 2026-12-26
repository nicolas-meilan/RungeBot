import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattleStage } from '@runge-bot/contracts/battle';
import { createGiveawayPlayer, isGiveawayMessage } from '../../apps/overlay/src/giveaway';

const URL_A = 'https://rungebot.app/giveaways/dragon/';
const stage = (changes: Partial<BattleStage> = {}): BattleStage => ({
  round: '1-0', url: URL_A, lang: 'es', phase: 'lobby', title: 'Key', command: '!join', count: 2, players: [{ name: 'Ana' }, { name: 'Beto' }], seconds: 24, cry: 45, elapsed: 0, ...changes,
});
const show = (next: BattleStage | null) => player.apply({ type: 'GIVEAWAY_STATE', stage: next });

let player: ReturnType<typeof createGiveawayPlayer>;
let holds: boolean[];
let sent: Record<string, unknown>[];

const frame = () => document.querySelector<HTMLIFrameElement>('#battle');
const pageSays = (type: string) => window.dispatchEvent(Object.assign(new MessageEvent('message', { data: { type } }), { source: frame()!.contentWindow }));
/** The page of the battle opens and answers. */
const ready = () => {
  // happy-dom does not load pages, so the frame has no window of its own.
  const page = {
    postMessage: (message: Record<string, unknown>, origin: string) => {
      expect(origin).toBe('https://rungebot.app');
      sent.push(message);
    },
  };
  Object.defineProperty(frame(), 'contentWindow', { value: page });
  pageSays('RUNGE_BATTLE_READY');
};
const phases = () => sent.map(({ phase }) => phase);

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<main id="overlay"></main>';
  holds = [];
  sent = [];
  player = createGiveawayPlayer(document.body, (held) => holds.push(held));
});
afterEach(() => {
  player.stop();
  vi.useRealTimers();
});

describe('the battle of a giveaway in the overlay', () => {
  it('only opens pages of the website, behind the alerts', () => {
    expect(isGiveawayMessage({ type: 'GIVEAWAY_STATE', stage: stage() })).toBe(true);
    expect(isGiveawayMessage({ type: 'GIVEAWAY_STATE', stage: null })).toBe(true);
    expect(isGiveawayMessage({ type: 'GIVEAWAY_STATE', stage: stage({ url: 'https://evil.example/giveaways/dragon/' }) })).toBe(false);
    expect(isGiveawayMessage({ type: 'GIVEAWAY_TEST', url: 'javascript:alert(1)', lang: 'es' })).toBe(false);
    show(stage());
    expect(document.body.firstElementChild).toBe(frame());
    expect(frame()!.src).toBe(URL_A);
    expect(frame()!.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
  });

  it('holds the alerts only from the fight to the end of the victory, not in the sign-up nor after a defeat', () => {
    show(stage());
    ready();
    expect(holds).toEqual([]);
    show(stage({ round: '1-1', phase: 'fight' }));
    expect(holds).toEqual([true]);
    show(stage({ round: '1-1', phase: 'lost' }));
    // The finalist falls, and it says who won, before any alert covers it.
    vi.advanceTimersByTime(4_000);
    expect(holds).toEqual([true]);
    vi.advanceTimersByTime(1_000);
    expect(holds).toEqual([true, false]);
    show(stage({ round: '1-2', phase: 'fight', fallen: { name: 'Beto' } }));
    show(stage({ round: '1-2', phase: 'won', text: 'mine!' }));
    expect(holds).toEqual([true, false, true]);
    expect(phases()).toEqual(['lobby', 'fight', 'lost', 'fight', 'won']);
    pageSays('RUNGE_BATTLE_DONE');
    expect(holds).toEqual([true, false, true, false]);
    expect(frame()).toBeNull();
    // The same state again, after a reconnection, does not show it twice.
    show(stage({ round: '1-2', phase: 'won', text: 'mine!' }));
    expect(frame()).toBeNull();
  });

  it('does not let the alerts go in a rematch that begins right after the defeat', () => {
    show(stage({ round: '1-1', phase: 'fight' }));
    ready();
    show(stage({ round: '1-1', phase: 'lost' }));
    vi.advanceTimersByTime(2_000);
    show(stage({ round: '1-2', phase: 'fight', fallen: { name: 'Beto' } }));
    vi.advanceTimersByTime(20_000);
    expect(holds).toEqual([true]);
  });

  it('gets to a fight that already began, and to one that already ended', () => {
    show(stage({ round: '1-1', phase: 'won', elapsed: 50, text: 'mine!' }));
    ready();
    expect(sent).toMatchObject([{ phase: 'fight', elapsed: 50 }, { phase: 'won', text: 'mine!' }]);
  });

  it('tells the page who the streamer is, in the sign-up and in the fight', () => {
    const streamer = { name: 'nico', avatar: 'https://static-cdn.jtvnw.net/a.png' };
    show(stage({ streamer }));
    ready();
    show(stage({ round: '1-1', phase: 'fight', streamer }));
    expect(sent).toMatchObject([{ phase: 'lobby', streamer }, { phase: 'fight', streamer }]);
  });

  it('gives the alerts back when the page does not open or never says it ended', () => {
    show(stage({ round: '1-1', phase: 'fight' }));
    vi.advanceTimersByTime(8_000);
    expect(holds).toEqual([true, false]);
    expect(frame()).toBeNull();
    show(stage({ round: '1-2', phase: 'fight' }));
    ready();
    vi.advanceTimersByTime(60_000);
    expect(holds.at(-1)).toBe(true);
    show(stage({ round: '1-2', phase: 'won' }));
    vi.advanceTimersByTime(21_000);
    expect(holds.at(-1)).toBe(false);
  });

  it('lowers its sound while an alert shows, and leaves when there is no giveaway', () => {
    show(stage());
    ready();
    expect(sent.at(-1)).toMatchObject({ volume: 60 });
    player.setQuiet(true);
    expect(sent.at(-1)).toMatchObject({ volume: 12 });
    player.setQuiet(false);
    expect(sent.at(-1)).toMatchObject({ volume: 60 });
    show(null);
    expect(frame()).toBeNull();
  });

  it('plays a test, which a real one replaces and never the other way', () => {
    const test = { type: 'GIVEAWAY_TEST', url: URL_A, lang: 'en' } as const;
    player.apply(test);
    expect(frame()!.src).toBe(`${URL_A}?demo=24&lang=en&volume=60`);
    show(stage());
    expect(frame()!.src).toBe(URL_A);
    player.apply(test);
    expect(frame()!.src).toBe(URL_A);
    show(null);
    player.apply({ ...test, streamer: { name: 'nico', avatar: 'https://static-cdn.jtvnw.net/a.png' } });
    expect(new URL(frame()!.src).searchParams.get('streamer')).toBe('nico');
    expect(new URL(frame()!.src).searchParams.get('avatar')).toBe('https://static-cdn.jtvnw.net/a.png');
    vi.advanceTimersByTime(45_000);
    expect(frame()).toBeNull();
  });
});
