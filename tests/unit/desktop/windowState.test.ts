import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_WINDOW_STATE,
  loadWindowState,
  saveWindowState,
  WINDOW_STATE_FILE,
} from '../../../apps/desktop/src/windowState';

const SCREEN = { x: 0, y: 0, width: 1920, height: 1040 };
let dir: string;

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runge-window-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('window state', () => {
  it('gives the default without a saved state or with a broken one', () => {
    expect(loadWindowState(dir, [SCREEN])).toEqual(DEFAULT_WINDOW_STATE);
    fs.writeFileSync(path.join(dir, WINDOW_STATE_FILE), 'not json');
    expect(loadWindowState(dir, [SCREEN])).toEqual(DEFAULT_WINDOW_STATE);
    fs.writeFileSync(path.join(dir, WINDOW_STATE_FILE), JSON.stringify({ width: 'big' }));
    expect(loadWindowState(dir, [SCREEN])).toEqual(DEFAULT_WINDOW_STATE);
  });

  it('restores what was saved on a screen that is still there', () => {
    saveWindowState(dir, { x: 100, y: 50, width: 1400, height: 900, maximized: true });
    expect(loadWindowState(dir, [SCREEN])).toEqual({ x: 100, y: 50, width: 1400, height: 900, maximized: true });
  });

  it('drops the place on a screen that is gone and keeps the minimum size', () => {
    saveWindowState(dir, { x: 2500, y: 100, width: 300, height: 200, maximized: false });
    expect(loadWindowState(dir, [SCREEN])).toEqual({ width: 900, height: 600, maximized: false });
    expect(loadWindowState(dir, [SCREEN, { x: 1920, y: 0, width: 1920, height: 1040 }])).toMatchObject({ x: 2500, y: 100 });
  });
});
