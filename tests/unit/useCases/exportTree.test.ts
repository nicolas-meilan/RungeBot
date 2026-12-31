import { describe, expect, it } from 'vitest';
import type { ExportedData, ExportedOverlayTrigger, ExportedOverlayTriggerRef } from '@runge-bot/core/domain/dataTransfer';
import { exportDataTree } from '@runge-bot/core/useCases/exportTree';
import { fitElementToCanvas } from '@runge-bot/core/useCases/overlay';

const asset = (sha256: string) => ({ sha256, originalName: `${sha256}.png`, mediaType: 'image/png' as const, sizeBytes: 10 });
const alert = (trigger: ExportedOverlayTriggerRef, file?: string): ExportedOverlayTrigger => ({
  ...trigger,
  enabled: true,
  elements: [{ type: file ? 'media' : 'text', durationSeconds: 5, config: {}, ...(file ? { asset: file } : {}) }],
} as ExportedOverlayTrigger);

/** A channel whose pieces call each other: commands, lists, events, and alerts with files. */
const channelData = (): ExportedData => ({
  settings: { allowModPanel: true },
  commands: [
    { aliases: ['!root', '!r'], description: '', definition: { response: '{if=({command=(!inner)} / {LIST.queue.value})}' } },
    { aliases: ['!inner'], description: '', isSubcommand: true, definition: { response: '{withevent=(!leaf)} {LIST.roster.name}' } },
    { aliases: ['!leaf'], description: '', isSubcommand: true, definition: { response: 'Done {command=(!root)}' } },
    { aliases: ['!expiry'], description: '', isSubcommand: true, definition: { response: 'Expired' } },
    { aliases: ['!thanks'], description: '', isSubcommand: true, definition: { response: 'Thanks!' } },
    { aliases: ['!unused'], description: '', definition: { response: 'Unrelated' } },
  ],
  reactions: [
    { phrases: ['hola', 'qué tal'], action: '{withevent=(!thanks)} {LIST.roster.name}', description: '', cooldownSeconds: 30 },
    { phrases: ['chau'], action: 'Chau', description: '', cooldownSeconds: 30 },
  ],
  events: [
    { sourceType: 'eventsub', eventKey: 'onfollow', action: '{command=(!thanks)}', description: '' },
    { sourceType: 'powerup', eventKey: 'Hydrate', action: 'Drink', description: '' },
    { sourceType: 'eventsub', eventKey: 'onraid', action: 'Raid!', description: '' },
  ],
  timers: [{ name: 'ad', intervalMinutes: 10, minChatLines: 0, action: '{command=(!root)}', description: '' }],
  lists: [
    { name: 'queue', isAvailable: true, items: [], onExpire: '{command=(!expiry)}' },
    { name: 'roster', isAvailable: true, items: [] },
    { name: 'unused', isAvailable: true, items: [] },
  ],
  overlay: {
    width: 1280,
    height: 720,
    triggers: [
      alert({ sourceType: 'command', command: '!leaf' }, 'leaf-file'),
      alert({ sourceType: 'command', command: '!thanks' }, 'shared-file'),
      alert({ sourceType: 'command', command: '!unused' }, 'unused-file'),
      alert({ sourceType: 'eventsub', eventKey: 'onfollow' }, 'shared-file'),
      alert({ sourceType: 'powerup', eventKey: 'Hydrate' }),
      alert({ sourceType: 'builtin', command: '!help' }, 'help-file'),
    ],
    assets: ['leaf-file', 'shared-file', 'unused-file', 'help-file', 'library-only'].map(asset),
  },
});

const names = (data: ExportedData | undefined) => ({
  commands: data?.commands.map(({ aliases }) => aliases[0]),
  events: data?.events.map(({ eventKey }) => eventKey),
  lists: data?.lists.map(({ name }) => name),
  alerts: data?.overlay?.triggers.map((trigger) => ('command' in trigger ? trigger.command : trigger.eventKey)),
  files: data?.overlay?.assets.map(({ sha256 }) => sha256),
});

describe('exportDataTree', () => {
  it('exports a command with what it calls, its lists, list expirations, and the alerts and files of all of them', () => {
    const result = exportDataTree(channelData(), { command: 'R' });
    expect(names(result)).toEqual({
      commands: ['!root', '!inner', '!leaf', '!expiry'],
      events: [],
      lists: ['queue', 'roster'],
      alerts: ['!leaf'],
      files: ['leaf-file'],
    });
    // Never the channel's settings or timers, and the overlay keeps its canvas.
    expect(result?.settings).toBeUndefined();
    expect(result?.timers).toEqual([]);
    expect(result?.overlay).toMatchObject({ width: 1280, height: 720 });
  });

  it('exports the lists a command changes with list functions', () => {
    const data = channelData();
    data.commands.push({
      aliases: ['!join'],
      description: '',
      definition: { response: '{if=({addlistitem=( Roster , {USER.username})} == true / in / {listoff=(unused)})}' },
    });
    expect(names(exportDataTree(data, { command: '!join' }))).toMatchObject({ commands: ['!join'], lists: ['roster', 'unused'] });
  });

  it('leaves the overlay out of a command with no alert in its tree', () => {
    const result = exportDataTree(channelData(), { command: '!expiry' });
    expect(names(result)).toMatchObject({ commands: ['!expiry'], alerts: undefined });
    expect(result?.overlay).toBeUndefined();
  });

  it('exports an event with its own alert and the commands its action runs, with their alerts', () => {
    expect(names(exportDataTree(channelData(), { event: { sourceType: 'eventsub', eventKey: 'onfollow' } }))).toEqual({
      commands: ['!thanks'],
      events: ['onfollow'],
      lists: [],
      alerts: ['!thanks', 'onfollow'],
      files: ['shared-file'],
    });
    expect(names(exportDataTree(channelData(), { event: { sourceType: 'powerup', eventKey: 'Hydrate' } }))).toMatchObject({
      events: ['Hydrate'], alerts: ['Hydrate'], files: [],
    });
    expect(exportDataTree(channelData(), { event: { sourceType: 'eventsub', eventKey: 'onraid' } })?.overlay).toBeUndefined();
  });

  it('exports an alert alone, or a command\'s alert with its command and that command\'s tree', () => {
    expect(names(exportDataTree(channelData(), { overlayTrigger: { sourceType: 'builtin', command: '!help' } }))).toEqual({
      commands: [], events: [], lists: [], alerts: ['!help'], files: ['help-file'],
    });
    expect(names(exportDataTree(channelData(), { overlayTrigger: { sourceType: 'eventsub', eventKey: 'onfollow' } }))).toEqual({
      commands: [], events: [], lists: [], alerts: ['onfollow'], files: ['shared-file'],
    });
    // By any alias of the command.
    expect(names(exportDataTree(channelData(), { overlayTrigger: { sourceType: 'command', command: '!LEAF' } }))).toEqual({
      commands: ['!root', '!inner', '!leaf', '!expiry'],
      events: [],
      lists: ['queue', 'roster'],
      alerts: ['!leaf'],
      files: ['leaf-file'],
    });
  });

  it('exports a timer with the commands its action runs, their lists, and their alerts', () => {
    const result = exportDataTree(channelData(), { timer: 'AD' });
    expect(result?.timers.map(({ name }) => name)).toEqual(['ad']);
    expect(names(result)).toEqual({
      commands: ['!root', '!inner', '!leaf', '!expiry'], events: [], lists: ['queue', 'roster'], alerts: ['!leaf'], files: ['leaf-file'],
    });
  });

  it('exports a reaction, by any of its phrases, with the commands and lists its action uses and their alerts', () => {
    const result = exportDataTree(channelData(), { reaction: 'QUE TAL' });
    expect(result?.reactions.map(({ phrases }) => phrases)).toEqual([['hola', 'qué tal']]);
    expect(names(result)).toEqual({ commands: ['!thanks'], events: [], lists: ['roster'], alerts: ['!thanks'], files: ['shared-file'] });
    expect(exportDataTree(channelData(), { command: '!root' })?.reactions).toEqual([]);
    expect(exportDataTree(channelData(), { reaction: 'que' })).toBeUndefined();
  });

  it('exports a list with its items and what its expiration runs', () => {
    const data = channelData();
    data.lists[0]!.items = [{ name: 'ana' }];
    const result = exportDataTree(data, { list: 'Queue' });
    expect(result?.lists).toEqual([data.lists[0]]);
    expect(names(result)).toEqual({ commands: ['!expiry'], events: [], lists: ['queue'], alerts: undefined, files: undefined });
    expect(names(exportDataTree(data, { list: 'roster' }))).toMatchObject({ commands: [], lists: ['roster'] });
  });

  it('returns undefined for what the channel does not have', () => {
    expect(exportDataTree(channelData(), { timer: 'missing' })).toBeUndefined();
    expect(exportDataTree(channelData(), { list: 'missing' })).toBeUndefined();
    const data = channelData();
    expect(exportDataTree(data, { command: 'missing' })).toBeUndefined();
    expect(exportDataTree(data, { event: { sourceType: 'eventsub', eventKey: 'onsub' } })).toBeUndefined();
    expect(exportDataTree(data, { overlayTrigger: { sourceType: 'eventsub', eventKey: 'onraid' } })).toBeUndefined();
    expect(exportDataTree(data, { overlayTrigger: { sourceType: 'command', command: '!root' } })).toBeUndefined();
    expect(exportDataTree(data, { overlayTrigger: { sourceType: 'builtin', command: '!uptime' } })).toBeUndefined();
    expect(exportDataTree({ commands: [], reactions: [], events: [], timers: [], lists: [] }, { command: 'root' })).toBeUndefined();
  });
});

describe('fitElementToCanvas', () => {
  const config = { layout: { x: 960, y: 540, width: 480, height: 270 }, style: { preset: 'classic', size: 48 }, volume: 80 };

  it('keeps an element of a canvas of the same size as it is', () => {
    expect(fitElementToCanvas(config, { width: 1920, height: 1080 }, { width: 1920, height: 1080 })).toBe(config);
  });

  it('scales the box and the text size to a canvas of the same proportions', () => {
    expect(fitElementToCanvas(config, { width: 1920, height: 1080 }, { width: 1280, height: 720 })).toEqual({
      layout: { x: 640, y: 360, width: 320, height: 180 }, style: { preset: 'classic', size: 32 }, volume: 80,
    });
    expect(fitElementToCanvas({ ...config, layout: { x: 640, y: 360, width: 480, height: 270 } }, { width: 1280, height: 720 }, { width: 2560, height: 1440 })).toEqual({
      layout: { x: 1280, y: 720, width: 960, height: 540 }, style: { preset: 'classic', size: 96 }, volume: 80,
    });
  });

  it('keeps a scaled box inside the canvas and the text size within its limits', () => {
    expect(fitElementToCanvas(
      { layout: { x: 1919, y: 1079, width: 1, height: 1 }, style: { size: 8 } },
      { width: 1920, height: 1080 },
      { width: 640, height: 360 },
    )).toEqual({ layout: { x: 639, y: 359, width: 1, height: 1 }, style: { size: 8 } });
  });

  it('drops the box on a canvas of other proportions, so the element takes the default one', () => {
    expect(fitElementToCanvas(config, { width: 1920, height: 1080 }, { width: 1080, height: 1920 })).toEqual({
      style: { preset: 'classic', size: 48 }, volume: 80,
    });
  });
});
