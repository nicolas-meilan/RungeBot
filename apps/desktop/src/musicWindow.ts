import fs from 'node:fs';
import path from 'node:path';
import { musicListeningSchema, type MusicListening } from '@runge-bot/contracts/desktop';

/**
 * The floating window that keeps the music of the panel while the panel is closed: only the page that plays it, without the
 * bridge. The panel says what it is hearing; closing the panel opens this window, and opening the panel takes the music back.
 */

interface Rectangle { x: number; y: number; width: number; height: number }

export const MUSIC_WINDOW_FILE = 'music-window.json';
/** With the frame of the window: YouTube allows no player under 200 x 200. */
export const MUSIC_WINDOW_MIN = { width: 240, height: 250 };
const DEFAULT_SIZE = { width: 360, height: 250 };
const MARGIN = 24;

/** What the panel says it hears, only when it is the player's page of this app. */
export const parseListening = (value: unknown, appOrigin: string): MusicListening | undefined => {
  const parsed = musicListeningSchema.safeParse(value);
  if (!parsed.success || !URL.canParse(parsed.data.url)) return undefined;
  const { origin, pathname, searchParams } = new URL(parsed.data.url);
  return origin === appOrigin && /^\/overlay\/[\w-]+$/.test(pathname) && searchParams.get('source') === 'panel' ? parsed.data : undefined;
};

/** The person closed the window: the music pauses at once, instead of when the server notices that nobody plays it. */
export const pauseListening = async (appOrigin: string, channelId: string, request: (url: string, init?: Parameters<typeof fetch>[1]) => Promise<Response>): Promise<void> => {
  const music = `${appOrigin}/api/channels/${encodeURIComponent(channelId)}/music`;
  const answer = await request(music);
  // The window also closes when the stream takes the music back, which goes on.
  if (!answer.ok || !(await answer.json() as { listening?: unknown }).listening) return;
  const paused = await request(`${music}/player`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'pause' }) });
  if (!paused.ok) throw new Error(`The server answered ${paused.status}.`);
};

/** Where it was left, whole inside a screen; the corner of the main one the first time, or when its screen is gone. */
export const loadMusicWindow = (dir: string, workAreas: readonly Rectangle[]): Rectangle => {
  let saved: Partial<Rectangle> = {};
  try {
    saved = (JSON.parse(fs.readFileSync(path.join(dir, MUSIC_WINDOW_FILE), 'utf8')) ?? {}) as Partial<Rectangle>;
  } catch {
    // The first time, or a broken file.
  }
  const number = (value: unknown, otherwise: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : otherwise);
  const width = Math.max(MUSIC_WINDOW_MIN.width, number(saved.width, DEFAULT_SIZE.width));
  const height = Math.max(MUSIC_WINDOW_MIN.height, number(saved.height, DEFAULT_SIZE.height));
  const x = number(saved.x, NaN);
  const y = number(saved.y, NaN);
  const isInside = workAreas.some((area) => x >= area.x && y >= area.y && x + width <= area.x + area.width && y + height <= area.y + area.height);
  if (isInside) return { x, y, width, height };
  const area = workAreas[0] ?? { x: 0, y: 0, width: 1280, height: 720 };
  return { x: area.x + area.width - DEFAULT_SIZE.width - MARGIN, y: area.y + area.height - DEFAULT_SIZE.height - MARGIN * 2, ...DEFAULT_SIZE };
};

export const saveMusicWindow = (dir: string, place: Rectangle): void => {
  fs.writeFileSync(path.join(dir, MUSIC_WINDOW_FILE), `${JSON.stringify(place, null, 2)}\n`);
};
