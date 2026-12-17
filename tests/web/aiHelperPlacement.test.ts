import { describe, expect, it } from 'vitest';
import { chatBox, LAUNCHER_SIZE, launcherPoint, positionAt } from '../../apps/web/src/aiHelper/placement';

const DESKTOP = { width: 1920, height: 1080 };
const chatAt = (x: number, y: number, viewport = DESKTOP) => chatBox(launcherPoint({ x, y }, viewport), viewport)!;

describe('where the AI helper goes', () => {
  it('opens the chat from the button to the sides with more room', () => {
    expect(chatAt(1, 1)).toEqual({ left: 1494, top: 434, width: 400, height: 620 });
    expect(chatAt(0, 1)).toEqual({ left: 26, top: 434, width: 400, height: 620 });
    expect(chatAt(1, 0)).toEqual({ left: 1494, top: 26, width: 400, height: 620 });
    expect(chatAt(0, 0)).toEqual({ left: 26, top: 26, width: 400, height: 620 });
  });

  it.each([DESKTOP, { width: 1366, height: 768 }, { width: 1024, height: 500 }, { width: 640, height: 320 }])('keeps the chat whole on a screen of $width x $height', (viewport) => {
    for (const x of [0, 0.25, 0.49, 0.5, 0.75, 1]) {
      for (const y of [0, 0.25, 0.49, 0.5, 0.75, 1]) {
        const { left, top, width, height } = chatAt(x, y, viewport);
        expect(Math.min(left, top)).toBeGreaterThanOrEqual(16);
        expect(left + width).toBeLessThanOrEqual(viewport.width - 16);
        expect(top + height).toBeLessThanOrEqual(viewport.height - 16);
      }
    }
  });

  it('fills a phone', () => {
    expect(chatBox({ left: 16, top: 16 }, { width: 390, height: 800 })).toBeUndefined();
  });

  it('keeps the button on the screen, at the same edge when the window changes', () => {
    const position = positionAt({ left: 9999, top: -50 }, DESKTOP);
    expect(position).toEqual({ x: 1, y: 0 });
    expect(launcherPoint(position, { width: 1200, height: 700 })).toEqual({ left: 1200 - 26 - LAUNCHER_SIZE, top: 26 });
    expect(positionAt(launcherPoint({ x: 0.5, y: 0.5 }, DESKTOP), DESKTOP)).toEqual({ x: 0.5, y: 0.5 });
  });
});
