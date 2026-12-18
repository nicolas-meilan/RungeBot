import { describe, expect, it } from 'vitest';
import { decideWindowClose } from '../../../apps/desktop/src/windowClose';

describe('decideWindowClose', () => {
  it('keeps the bot running in the tray when "Keep running when closed" is on', () => {
    expect(decideWindowClose({ quitting: false, hasTray: true, keepRunning: true })).toBe('background');
  });

  it('quits RungeBot when it is off, with a tray or without one', () => {
    expect(decideWindowClose({ quitting: false, hasTray: true, keepRunning: false })).toBe('quit');
    expect(decideWindowClose({ quitting: false, hasTray: false, keepRunning: false })).toBe('quit');
  });

  it('only closes the window while quitting, or when there is no tray to stay in', () => {
    expect(decideWindowClose({ quitting: true, hasTray: true, keepRunning: true })).toBe('close');
    expect(decideWindowClose({ quitting: true, hasTray: true, keepRunning: false })).toBe('close');
    expect(decideWindowClose({ quitting: false, hasTray: false, keepRunning: true })).toBe('close');
  });

  it('lets the panel ask first when it has unsaved changes, but never while quitting', () => {
    expect(decideWindowClose({ quitting: false, hasTray: true, keepRunning: true, unsavedChanges: true })).toBe('confirm');
    expect(decideWindowClose({ quitting: false, hasTray: false, keepRunning: false, unsavedChanges: true })).toBe('confirm');
    expect(decideWindowClose({ quitting: true, hasTray: true, keepRunning: true, unsavedChanges: true })).toBe('close');
    expect(decideWindowClose({ quitting: false, hasTray: true, keepRunning: true, unsavedChanges: false })).toBe('background');
  });
});
