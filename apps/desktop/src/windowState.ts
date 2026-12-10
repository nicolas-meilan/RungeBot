import fs from 'node:fs';
import path from 'node:path';

/** Size and place of the main window, kept in userData between runs. */
export interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const WINDOW_STATE_FILE = 'window-state.json';
export const DEFAULT_WINDOW_STATE: WindowState = { width: 1280, height: 820, maximized: false };
export const MIN_WINDOW_SIZE = { width: 900, height: 600 };

/** How much of the window's title bar must be on a screen for the saved place to be used. */
const MIN_VISIBLE = 100;

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const overlaps = (window: Rectangle, area: Rectangle) => (
  Math.min(window.x + window.width, area.x + area.width) - Math.max(window.x, area.x) >= MIN_VISIBLE
  && window.y >= area.y && window.y < area.y + area.height
);

/**
 * The saved state, checked against the screens (`workAreas`) of now: a place where the window would not show
 * (a screen that was unplugged) is dropped, and a broken or missing file gives the default size.
 */
export const loadWindowState = (dir: string, workAreas: Rectangle[]): WindowState => {
  let saved: Record<string, unknown>;
  try {
    saved = JSON.parse(fs.readFileSync(path.join(dir, WINDOW_STATE_FILE), 'utf8'));
  } catch {
    return DEFAULT_WINDOW_STATE;
  }
  if (typeof saved !== 'object' || saved === null || !isFiniteNumber(saved.width) || !isFiniteNumber(saved.height)) {
    return DEFAULT_WINDOW_STATE;
  }
  const state: WindowState = {
    width: Math.max(MIN_WINDOW_SIZE.width, Math.round(saved.width)),
    height: Math.max(MIN_WINDOW_SIZE.height, Math.round(saved.height)),
    maximized: saved.maximized === true,
  };
  if (isFiniteNumber(saved.x) && isFiniteNumber(saved.y)) {
    const place = { x: Math.round(saved.x), y: Math.round(saved.y), width: state.width, height: state.height };
    if (workAreas.some((area) => overlaps(place, area))) return { ...state, x: place.x, y: place.y };
  }
  return state;
};

export const saveWindowState = (dir: string, state: WindowState): void => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, WINDOW_STATE_FILE), `${JSON.stringify(state, null, 2)}\n`);
};
