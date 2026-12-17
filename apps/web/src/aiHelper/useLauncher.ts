import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { DEFAULT_POSITION, launcherPoint, positionAt, type LauncherPosition, type Point, type Viewport } from './placement';

export const POSITION_KEY = 'runge_bot_ai_helper_position';
/** A press that moves less than this is a click. */
const DRAG_THRESHOLD = 5;
const ARROW_STEP = 24;
/** How long a click waits for a second one. */
const DOUBLE_CLICK_MS = 250;

const ARROWS: Record<string, Point> = {
  ArrowLeft: { left: -ARROW_STEP, top: 0 },
  ArrowRight: { left: ARROW_STEP, top: 0 },
  ArrowUp: { left: 0, top: -ARROW_STEP },
  ArrowDown: { left: 0, top: ARROW_STEP },
};

const isFraction = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;

const readPosition = (): LauncherPosition | undefined => {
  try {
    const stored = JSON.parse(localStorage.getItem(POSITION_KEY) ?? 'null') as Partial<LauncherPosition> | null;
    return isFraction(stored?.x) && isFraction(stored.y) ? { x: stored.x, y: stored.y } : undefined;
  } catch {
    return undefined;
  }
};

const savePosition = (position: LauncherPosition | undefined) => {
  try {
    if (position) localStorage.setItem(POSITION_KEY, JSON.stringify(position));
    else localStorage.removeItem(POSITION_KEY);
  } catch { /* The position lasts for this page view. */ }
};

const readViewport = (): Viewport => ({ width: window.innerWidth, height: window.innerHeight });

/**
 * The helper's button: where it is (kept in this browser), and the handlers that move it by dragging or
 * with the arrows, take it back to its corner with a double click, and open or close the chat with a click.
 */
export const useLauncher = (open: boolean, onToggle: () => void) => {
  const [viewport, setViewport] = useState(readViewport);
  const [position, setPosition] = useState(readPosition);
  const [dragging, setDragging] = useState(false);
  const press = useRef<{ pointerId: number; x: number; y: number; from: Point; position?: LauncherPosition }>(undefined);
  // The browser sends a click after a drag too: that one does not open the chat.
  const dragged = useRef(false);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const update = () => setViewport(readViewport());
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      clearTimeout(waiting.current);
    };
  }, []);

  const point = launcherPoint(position ?? DEFAULT_POSITION, viewport);
  const stopWaiting = () => {
    clearTimeout(waiting.current);
    waiting.current = undefined;
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || press.current) return;
    dragged.current = false;
    press.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, from: point };
    // Keeps the drag going over iframes and out of the window.
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const current = press.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const left = event.clientX - current.x;
    const top = event.clientY - current.y;
    if (!dragged.current) {
      if (Math.hypot(left, top) < DRAG_THRESHOLD) return;
      dragged.current = true;
      stopWaiting();
      setDragging(true);
    }
    current.position = positionAt({ left: current.from.left + left, top: current.from.top + top }, viewport);
    setPosition(current.position);
  };
  const onPointerEnd = (event: PointerEvent<HTMLButtonElement>) => {
    const current = press.current;
    if (!current || current.pointerId !== event.pointerId) return;
    press.current = undefined;
    setDragging(false);
    if (current.position) savePosition(current.position);
  };

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    // A click from the keyboard has no count.
    const fromKeyboard = event.detail === 0;
    if (dragged.current && !fromKeyboard) {
      dragged.current = false;
      return;
    }
    if (waiting.current !== undefined && !fromKeyboard) {
      stopWaiting();
      setPosition(undefined);
      savePosition(undefined);
      return;
    }
    // A second click only matters to open the chat from another place than its corner.
    if (open || !position || fromKeyboard) {
      stopWaiting();
      onToggle();
      return;
    }
    waiting.current = setTimeout(() => {
      waiting.current = undefined;
      onToggle();
    }, DOUBLE_CLICK_MS);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = ARROWS[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const next = positionAt({ left: point.left + step.left, top: point.top + step.top }, viewport);
    setPosition(next);
    savePosition(next);
  };

  return {
    viewport, point, dragging,
    handlers: { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd, onClick, onKeyDown },
  };
};
