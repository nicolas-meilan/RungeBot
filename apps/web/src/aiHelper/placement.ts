/** Where the AI helper's button and its chat go on the screen, in pixels. */

export interface Viewport { width: number; height: number }
/** Where the button is within the room it can move in: 0 is the left or top, 1 the right or bottom. */
export interface LauncherPosition { x: number; y: number }
export interface Point { left: number; top: number }
export interface Box extends Point { width: number; height: number }

/** The button's side (size-14.5). */
export const LAUNCHER_SIZE = 58;
export const DEFAULT_POSITION: LauncherPosition = { x: 1, y: 1 };
const CHAT_WIDTH = 400;
const CHAT_HEIGHT = 620;
/** The free space between the chat and the button, and between the chat and the edges. */
const CHAT_GAP = 12;
const CHAT_MARGIN = 16;
/** Below this width (Tailwind's `sm`) the chat fills the screen. */
const FULL_SCREEN_BELOW = 640;

/** The free space kept against the edges. */
const marginOf = ({ width }: Viewport): number => (width >= 1024 ? 26 : 16);

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/** How far the button can go from the first margin, per axis. */
const roomOf = (viewport: Viewport) => {
  const taken = LAUNCHER_SIZE + marginOf(viewport) * 2;
  return { x: Math.max(0, viewport.width - taken), y: Math.max(0, viewport.height - taken) };
};

export const launcherPoint = (position: LauncherPosition, viewport: Viewport): Point => {
  const margin = marginOf(viewport);
  const room = roomOf(viewport);
  return { left: Math.round(margin + position.x * room.x), top: Math.round(margin + position.y * room.y) };
};

/** The position for a button dropped at this point, inside the screen. */
export const positionAt = ({ left, top }: Point, viewport: Viewport): LauncherPosition => {
  const margin = marginOf(viewport);
  const room = roomOf(viewport);
  return {
    x: room.x ? clamp((left - margin) / room.x, 0, 1) : 1,
    y: room.y ? clamp((top - margin) / room.y, 0, 1) : 1,
  };
};

/** Whether the button is in the left half: what opens from it goes to the right. */
export const opensRight = (launcher: Point, viewport: Viewport): boolean => launcher.left + LAUNCHER_SIZE / 2 < viewport.width / 2;

/**
 * The chat goes next to the button and never over it: above or below, on the side with more room, or beside
 * it when its whole height does not fit there. It shrinks only when it fits nowhere. Undefined: it fills the screen.
 */
export const chatBox = (launcher: Point, viewport: Viewport): Box | undefined => {
  if (viewport.width < FULL_SCREEN_BELOW) return undefined;
  const right = launcher.left + LAUNCHER_SIZE;
  const bottom = launcher.top + LAUNCHER_SIZE;
  const width = Math.min(CHAT_WIDTH, viewport.width - CHAT_MARGIN * 2);
  const height = Math.min(CHAT_HEIGHT, viewport.height - CHAT_MARGIN * 2);
  const toRight = opensRight(launcher, viewport);
  const below = launcher.top + LAUNCHER_SIZE / 2 < viewport.height / 2;
  const roomTall = (below ? viewport.height - bottom : launcher.top) - CHAT_GAP - CHAT_MARGIN;
  const roomWide = (toRight ? viewport.width - right : launcher.left) - CHAT_GAP - CHAT_MARGIN;

  const stacked = (tall: number): Box => ({
    left: clamp(toRight ? launcher.left : right - width, CHAT_MARGIN, viewport.width - CHAT_MARGIN - width),
    top: below ? bottom + CHAT_GAP : launcher.top - CHAT_GAP - tall,
    width,
    height: tall,
  });
  const beside = (wide: number): Box => ({
    left: toRight ? right + CHAT_GAP : launcher.left - CHAT_GAP - wide,
    top: clamp(below ? launcher.top : bottom - height, CHAT_MARGIN, viewport.height - CHAT_MARGIN - height),
    width: wide,
    height,
  });
  if (roomTall >= height) return stacked(height);
  if (roomWide >= width) return beside(width);
  return roomTall * width >= roomWide * height ? stacked(roomTall) : beside(roomWide);
};
