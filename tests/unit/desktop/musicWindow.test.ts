import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMusicWindow, MUSIC_WINDOW_FILE, parseListening, pauseListening, saveMusicWindow } from '../../../apps/desktop/src/musicWindow';

const ORIGIN = 'http://localhost:6789';
const SCREENS = [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 1920, y: 0, width: 1280, height: 1000 }];
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runge-music-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('parseListening', () => {
  it('takes only the player of this app', () => {
    const listening = { channelId: 'c', url: `${ORIGIN}/overlay/tok-en_1?source=panel&key=k` };
    expect(parseListening(listening, ORIGIN)).toEqual(listening);
    for (const url of [`https://evil.test/overlay/t?source=panel`, `${ORIGIN}/overlay/t`, `${ORIGIN}/overlay/t?source=music`, `${ORIGIN}/channels/1?source=panel`, `${ORIGIN}/overlay/../auth/twitch/login?source=panel`, 'file:///x', 'nothing', '']) {
      expect(parseListening({ channelId: 'c', url }, ORIGIN), url).toBeUndefined();
    }
    for (const value of [null, undefined, 'x', { url: listening.url }]) expect(parseListening(value, ORIGIN)).toBeUndefined();
  });
});

describe('pauseListening', () => {
  const run = async (state: Response, pause = new Response('{}')) => {
    const request = vi.fn(async (_url: string, init?: Parameters<typeof fetch>[1]) => (init ? pause : state));
    const done = await pauseListening(ORIGIN, 'chan', request).then(() => 'done', (error: Error) => error.message);
    return { done, asked: request.mock.calls.map(([url, init]) => [url, init?.method, init?.body]) };
  };
  const music = `${ORIGIN}/api/channels/chan/music`;

  it('pauses the music that sounded in RungeBot, and says when it could not', async () => {
    const asked = [[music, undefined, undefined], [`${music}/player`, 'POST', '{"action":"pause"}']];
    await expect(run(Response.json({ listening: true }))).resolves.toEqual({ done: 'done', asked });
    await expect(run(Response.json({ listening: true }), new Response('', { status: 500 }))).resolves.toEqual({ done: 'The server answered 500.', asked });
  });

  it('leaves the music of the stream alone, when going live closed the window', async () => {
    const asked = [[music, undefined, undefined]];
    await expect(run(Response.json({ listening: false }))).resolves.toEqual({ done: 'done', asked });
    await expect(run(new Response('', { status: 401 }))).resolves.toEqual({ done: 'done', asked });
  });
});

describe('the place of the floating window', () => {
  const corner = { x: 1536, y: 742, width: 360, height: 250 };

  it('starts in the corner and goes back to where it was left, also in another screen', () => {
    expect(loadMusicWindow(dir, SCREENS)).toEqual(corner);
    const place = { x: 2000, y: 50, width: 500, height: 320 };
    saveMusicWindow(dir, place);
    expect(loadMusicWindow(dir, SCREENS)).toEqual(place);
    // That screen is gone.
    expect(loadMusicWindow(dir, [SCREENS[0]!])).toEqual(corner);
  });

  it('is never too small, nor broken by its file', () => {
    saveMusicWindow(dir, { x: 10, y: 10, width: 20, height: 20 });
    expect(loadMusicWindow(dir, SCREENS)).toEqual({ x: 10, y: 10, width: 240, height: 250 });
    for (const text of ['', 'null', '[]', '{"x":"a"}']) {
      fs.writeFileSync(path.join(dir, MUSIC_WINDOW_FILE), text);
      expect(loadMusicWindow(dir, SCREENS)).toEqual(corner);
    }
  });
});
