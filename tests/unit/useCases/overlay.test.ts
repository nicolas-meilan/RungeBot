import { describe, expect, it } from 'vitest';
import { normalizeOverlayElement } from '@runge-bot/core/useCases/overlay';

const iframe = (layout: unknown) => ({ type: 'iframe', config: { url: 'https://example.com', layout } });

describe('overlay element layout', () => {
  it('accepts a box of 1 x 1 px', () => {
    expect(normalizeOverlayElement(iframe({ x: 0, y: 0, width: 1, height: 1 })).config.layout).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it('rejects an empty box', () => {
    expect(() => normalizeOverlayElement(iframe({ x: 0, y: 0, width: 0, height: 10 }))).toThrow('Element layout must contain valid');
  });
});
