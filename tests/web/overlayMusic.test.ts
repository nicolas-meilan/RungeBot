import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MusicPlayerMessage } from '@runge-bot/contracts/music';

type Events = { onReady: () => void; onStateChange: (event: { data: number }) => void; onError: (event: { data: number }) => void; onAutoplayBlocked: () => void };

/** YouTube's player, as its API makes it. */
class FakePlayer {
  static all: FakePlayer[] = [];
  static get last(): FakePlayer { return FakePlayer.all.at(-1)!; }
  loadVideoById = vi.fn();
  cueVideoById = vi.fn();
  playVideo = vi.fn();
  pauseVideo = vi.fn();
  setVolume = vi.fn();
  getCurrentTime = () => 12.5;
  getDuration = () => 200;
  getVideoData = () => ({ isLive: false });
  destroy = vi.fn();
  events: Events;
  playerVars: Record<string, unknown>;
  constructor(_node: HTMLElement, options: Record<string, unknown>) {
    this.events = options.events as Events;
    this.playerVars = options.playerVars as Record<string, unknown>;
    FakePlayer.all.push(this);
  }
}

const state = (changes: Partial<MusicPlayerMessage> = {}): MusicPlayerMessage => ({
  type: 'MUSIC_STATE', song: { id: 1, provider: 'youtube', trackId: 'aaaaaaaaaa1', startSeconds: 0 }, paused: false, volume: 50, visible: true,
  layout: { x: 1400, y: 770, width: 480, height: 270 }, ...changes,
});
const song = (id: number, startSeconds = 0) => ({ id, provider: 'youtube' as const, trackId: `aaaaaaaaaa${id}`, startSeconds });

let canvas = { width: 1920, height: 1080 };
let send: ReturnType<typeof vi.fn<(message: Record<string, unknown>) => void>>;
let music: ReturnType<typeof import('../../apps/overlay/src/music').createMusicPlayer>;

const layer = () => document.querySelector<HTMLElement>('#music');
const box = () => {
  const { left, top, width, height } = layer()!.style;
  return [left, top, width, height].map((value) => Math.round(Number.parseFloat(value) * 100) / 100);
};
/** Starts with this and waits for the player. */
const open = async (message = state()) => {
  music.apply(message);
  await vi.waitFor(() => expect(FakePlayer.all).toHaveLength(1));
  FakePlayer.last.events.onReady();
  return FakePlayer.last;
};
const windowSize = (width: number, height: number) => {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
};

beforeEach(async () => {
  vi.resetModules();
  document.body.innerHTML = '';
  FakePlayer.all = [];
  canvas = { width: 1920, height: 1080 };
  windowSize(1920, 1080);
  window.YT = { Player: FakePlayer as never };
  send = vi.fn();
  music = (await import('../../apps/overlay/src/music')).createMusicPlayer(document.body, () => canvas, send);
});

afterEach(() => {
  music.stop();
  delete window.YT;
  delete window.obsstudio;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the music player of the overlay', () => {
  it('opens only when there is a song, and tells how it goes', async () => {
    music.apply(state({ song: null }));
    expect(layer()).toBeNull();
    const player = await open();
    expect(player.playerVars).toMatchObject({ autoplay: 1, origin: window.location.origin });
    expect(player.setVolume).toHaveBeenCalledWith(50);
    expect(player.loadVideoById).toHaveBeenCalledWith({ videoId: 'aaaaaaaaaa1', startSeconds: 0 });
    player.events.onStateChange({ data: 1 });
    player.events.onStateChange({ data: 1 });
    player.events.onStateChange({ data: 0 });
    expect(send.mock.calls.map(([message]) => message)).toEqual([
      { type: 'MUSIC_STARTED', id: 1, duration: 200, live: false }, { type: 'MUSIC_ENDED', id: 1 },
    ]);
  });

  it('follows every change with the same player, and does not start again a song it already plays', async () => {
    const player = await open();
    music.apply(state({ volume: 20 }));
    expect(player.setVolume).toHaveBeenLastCalledWith(20);
    expect(player.loadVideoById).toHaveBeenCalledTimes(1);
    music.apply(state({ paused: true }));
    expect(player.pauseVideo).toHaveBeenCalledTimes(1);
    music.apply(state());
    expect(player.playVideo).toHaveBeenCalledTimes(1);
    music.apply(state({ song: song(2, 30) }));
    expect(player.loadVideoById).toHaveBeenLastCalledWith({ videoId: 'aaaaaaaaaa2', startSeconds: 30 });
    music.apply(state({ song: song(3), paused: true }));
    expect(player.cueVideoById).toHaveBeenLastCalledWith({ videoId: 'aaaaaaaaaa3', startSeconds: 0 });
    expect(FakePlayer.all).toHaveLength(1);
    music.apply(state({ song: null }));
    expect(player.destroy).toHaveBeenCalled();
    expect(layer()).toBeNull();
  });

  it('stays paused when YouTube starts the song by itself, as after an ad', async () => {
    const player = await open();
    music.apply(state({ paused: true }));
    player.events.onStateChange({ data: 1 });
    expect(player.pauseVideo).toHaveBeenCalledTimes(2);
    music.apply(state());
    player.events.onStateChange({ data: 1 });
    expect(player.playVideo).toHaveBeenCalledTimes(1);
    expect(player.pauseVideo).toHaveBeenCalledTimes(2);
  });

  it('closes the player after five minutes paused, and takes the song up where it was', async () => {
    const player = await open();
    player.events.onStateChange({ data: 1 });
    vi.useFakeTimers();
    music.apply(state({ paused: true }));
    vi.advanceTimersByTime(4 * 60_000);
    // Another state while paused does not start the count again.
    music.apply(state({ paused: true, volume: 20 }));
    vi.advanceTimersByTime(60_000);
    expect(player.destroy).toHaveBeenCalled();
    expect(layer()).toBeNull();
    expect(send).toHaveBeenLastCalledWith({ type: 'MUSIC_PROGRESS', id: 1, seconds: 12.5 });
    music.apply(state({ paused: true }));
    expect(layer()).toBeNull();
    vi.useRealTimers();
    music.apply(state());
    await vi.waitFor(() => expect(FakePlayer.all).toHaveLength(2));
    FakePlayer.last.events.onReady();
    expect(FakePlayer.last.loadVideoById).toHaveBeenCalledWith({ videoId: 'aaaaaaaaaa1', startSeconds: 12.5 });
  });

  it('keeps the player of a shorter pause', async () => {
    const player = await open();
    vi.useFakeTimers();
    music.apply(state({ paused: true }));
    vi.advanceTimersByTime(4 * 60_000);
    music.apply(state());
    vi.advanceTimersByTime(10 * 60_000);
    expect(player.destroy).not.toHaveBeenCalled();
  });

  it('says what fails, and that the browser wants a click', async () => {
    const player = await open();
    player.events.onError({ data: 150 });
    player.events.onAutoplayBlocked();
    expect(send.mock.calls.map(([message]) => message)).toEqual([{ type: 'MUSIC_ERROR', id: 1, code: 150 }, { type: 'MUSIC_BLOCKED' }]);
  });

  it('puts the video where the panel says, and hides it without stopping the song', async () => {
    const player = await open();
    expect(box()).toEqual([72.92, 71.3, 25, 25]);
    expect(layer()!.style.visibility).toBe('visible');
    music.apply(state({ visible: false }));
    expect(layer()!.style.visibility).toBe('hidden');
    expect(player.pauseVideo).not.toHaveBeenCalled();
    expect(player.destroy).not.toHaveBeenCalled();
  });

  it('shows no video while the music is paused, not even the one that waits when it starts', async () => {
    const player = await open(state({ paused: true }));
    expect(player.cueVideoById).toHaveBeenCalled();
    expect(layer()!.style.visibility).toBe('hidden');
    music.apply(state());
    expect(layer()!.style.visibility).toBe('visible');
    music.apply(state({ paused: true }));
    expect(layer()!.style.visibility).toBe('hidden');
    music.apply(state({ visible: false }));
    expect(layer()!.style.visibility).toBe('hidden');
  });

  it('keeps the whole video inside a canvas that became smaller', async () => {
    await open();
    canvas = { width: 640, height: 360 };
    windowSize(640, 360);
    music.place();
    expect(box()).toEqual([25, 25, 75, 75]);
    canvas = { width: 320, height: 240 };
    windowSize(320, 240);
    music.place();
    expect(box()).toEqual([0, 0, 100, 100]);
  });

  it('is never under 200 real pixels, even when OBS shows a big canvas in a small source', async () => {
    windowSize(960, 540);
    await open(state({ layout: { x: 1700, y: 0, width: 200, height: 200 } }));
    const [left, top, width, height] = box();
    expect((width! / 100) * 960).toBeCloseTo(200, 0);
    expect((height! / 100) * 540).toBeCloseTo(200, 0);
    expect(left! + width!).toBeLessThanOrEqual(100.01);
    expect(top).toBe(0);
    windowSize(1920, 1080);
    window.dispatchEvent(new Event('resize'));
    expect((box()[2]! / 100) * 1920).toBeCloseTo(200, 0);
  });

  it('tells the server when OBS shows or hides its source', () => {
    music.announce();
    window.dispatchEvent(new CustomEvent('obsSourceActiveChanged', { detail: { active: false } }));
    window.dispatchEvent(new CustomEvent('obsSourceActiveChanged', { detail: { active: false } }));
    window.dispatchEvent(new CustomEvent('obsSourceActiveChanged', { detail: { active: true } }));
    expect(send.mock.calls.map(([message]) => message)).toEqual([true, false, true].map((active) => ({ type: 'MUSIC_READY', active })));
  });

  it('plays nothing of a provider it does not know', async () => {
    music.apply(state({ song: { ...song(1), provider: 'spotify' as never } }));
    await Promise.resolve();
    expect(FakePlayer.all).toHaveLength(0);
  });

  it('closes a player that was still opening when the music stopped', async () => {
    music.apply(state());
    await vi.waitFor(() => expect(FakePlayer.all).toHaveLength(1));
    music.apply(state({ song: null }));
    FakePlayer.last.events.onReady();
    expect(FakePlayer.last.destroy).toHaveBeenCalled();
    expect(FakePlayer.last.loadVideoById).not.toHaveBeenCalled();
  });
});

describe('the player of RungeBot', () => {
  it('fills its page whatever the place on the canvas is, and is small while nobody sees it', async () => {
    const { createMusicPlayer } = await import('../../apps/overlay/src/music');
    music = createMusicPlayer(document.body, () => undefined, send, true);
    await open(state({ visible: false, paused: true }));
    const { style } = layer()!;
    expect([style.left, style.top, style.width, style.height, style.visibility]).toEqual(['0px', '0px', '100%', '100%', '']);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect([style.width, style.height]).toEqual(['200px', '200px']);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect([style.width, style.height]).toEqual(['100%', '100%']);
    visibility.mockRestore();
  });
});
