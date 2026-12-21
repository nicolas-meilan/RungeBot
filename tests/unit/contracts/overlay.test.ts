import { describe, expect, it } from 'vitest';
import {
  overlayElementInputSchema, overlayTriggerInputSchema, overlayTriggerKey, overlayTriggerRefSchema,
} from '@runge-bot/contracts/overlay';

describe('overlay trigger and element contracts', () => {
  it('accepts a typed trigger whose elements take their position from the list', () => {
    const trigger = overlayTriggerInputSchema.parse({
      trigger: { sourceType: 'command', commandId: 12 },
      elements: [{ type: 'media', durationSeconds: 10, config: { volume: 40 }, assetId: 3 }],
    });
    expect(trigger).toEqual({
      trigger: { sourceType: 'command', commandId: 12 },
      enabled: true,
      cooldownSeconds: 0,
      queued: false,
      elements: [{ type: 'media', durationSeconds: 10, delaySeconds: 0, config: { volume: 40 }, assetId: 3 }],
    });
  });

  it.each([
    { sourceType: 'command', eventKey: 'hello' },
    { sourceType: 'command', commandId: 0 },
    { sourceType: 'builtin', commandId: 3 },
    { sourceType: 'eventsub', eventKey: '' },
    { sourceType: 'powerup', eventKey: 'x', commandId: 1 },
    { source: 'eventsub', triggerKey: 'onfollow' },
  ])('rejects a trigger that names no single thing: %o', (ref) => {
    expect(overlayTriggerRefSchema.safeParse(ref).success).toBe(false);
  });

  it('rejects elements with a position or unknown fields', () => {
    expect(overlayElementInputSchema.safeParse({ position: 0, type: 'text', durationSeconds: 5, config: { text: 'x' } }).success).toBe(false);
    expect(overlayElementInputSchema.safeParse({ type: 'video', durationSeconds: 5, config: {} }).success).toBe(false);
  });

  it('gives each trigger one key, the same in the config and in the events', () => {
    expect(overlayTriggerKey({ sourceType: 'command', commandId: 12 })).toBe('command:12');
    expect(overlayTriggerKey({ sourceType: 'builtin', command: 'help' })).toBe('builtin:help');
    expect(overlayTriggerKey({ sourceType: 'eventsub', eventKey: 'onfollow' })).toBe('eventsub:onfollow');
    expect(overlayTriggerKey({ sourceType: 'powerup', eventKey: 'Hydrate' })).toBe('powerup:Hydrate');
  });
});
