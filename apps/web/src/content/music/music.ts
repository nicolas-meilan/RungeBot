import type { OverlayAsset, OverlayCatalogItem } from '@runge-bot/contracts/overlay';
import { draftFromCatalog, elementLayout, hasCanvasBox, triggerLabel, type Layout } from '../overlay/overlayModel';

/** The command every music command hangs from (libs/core/src/configuration/musicCommands.ts). */
export const MUSIC_COMMAND = '!songs';
/** What each shortcut runs. */
export const MUSIC_SHORTCUT_TARGETS: Readonly<Record<string, string>> = { sr: 'request', currentsong: 'current' };

/** YouTube does not allow a smaller player (libs/core/src/domain/music.ts). */
export const MIN_VIDEO_SIZE = 200;
export const MAX_QUEUE = 100;
/** A day, in seconds, as the cooldown of a command. */
export const MAX_COOLDOWN = 86400;

/** A box of the canvas where alerts show; several often share the same one. */
export interface AlertBox {
  key: string;
  names: string[];
  layout: Layout;
}

/** The boxes of the alerts that are on; the ones in the same place are one, with every name. */
export const alertBoxes = (catalog: readonly OverlayCatalogItem[], assets: readonly OverlayAsset[], width: number, height: number): AlertBox[] => {
  const boxes = new Map<string, AlertBox>();
  for (const item of catalog) {
    if (!item.configured?.enabled) continue;
    for (const element of draftFromCatalog(item).elements) {
      if (!hasCanvasBox(element, assets.find(({ id }) => id === element.assetId))) continue;
      const layout = elementLayout(element.config, width, height);
      const key = `${layout.x},${layout.y},${layout.width},${layout.height}`;
      const box = boxes.get(key) ?? { key, names: [], layout };
      boxes.set(key, { ...box, names: [...new Set([...box.names, triggerLabel(item)])] });
    }
  }
  return [...boxes.values()];
};

const overlap = (a: Layout, b: Layout): boolean => (
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
);

/** The alerts the video would cover, each once. */
export const coveredAlerts = (video: Layout, boxes: readonly AlertBox[]): string[] => (
  [...new Set(boxes.filter(({ layout }) => overlap(video, layout)).flatMap(({ names }) => names))]
);

export const sameLayout = (a: Layout, b: Layout): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** A length in the minutes a person writes, with a decimal at most; empty for any. */
export const secondsToMinutes = (seconds: number | null): string => (seconds === null ? '' : String(Math.round(seconds / 6) / 10));
export const minutesToSeconds = (minutes: string): number | null => (minutes.trim() === '' ? null : Math.round(Number(minutes) * 60));
