import type { MusicSettings } from '@runge-bot/contracts/music';
import type { OverlayAsset, OverlayCatalogItem } from '@runge-bot/contracts/overlay';
import { draftFromCatalog, elementLayout, hasCanvasBox, triggerLabel, type Layout } from '../overlay/overlayModel';

/** The command every music command hangs from (libs/core/src/configuration/musicCommands.ts). */
export const MUSIC_COMMAND = '!songs';
/** What each shortcut runs. */
export const MUSIC_SHORTCUT_TARGETS: Readonly<Record<string, string>> = { sr: 'request', currentsong: 'current' };

/** YouTube does not allow a smaller player (libs/core/src/domain/music.ts). */
export const MIN_VIDEO_SIZE = 200;
export const MAX_QUEUE = 100;

/** A box an alert shows on the canvas. */
export interface AlertBox {
  key: string;
  name: string;
  layout: Layout;
}

/** The boxes of the alerts that are on; elements in the same place show once. */
export const alertBoxes = (catalog: readonly OverlayCatalogItem[], assets: readonly OverlayAsset[], width: number, height: number): AlertBox[] => {
  const boxes = new Map<string, AlertBox>();
  for (const item of catalog) {
    if (!item.configured?.enabled) continue;
    for (const element of draftFromCatalog(item).elements) {
      if (!hasCanvasBox(element, assets.find(({ id }) => id === element.assetId))) continue;
      const layout = elementLayout(element.config, width, height);
      const key = `${item.key}:${layout.x},${layout.y},${layout.width},${layout.height}`;
      boxes.set(key, { key, name: triggerLabel(item), layout });
    }
  }
  return [...boxes.values()];
};

const overlap = (a: Layout, b: Layout): boolean => (
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
);

/** The alerts the video would cover, each once. */
export const coveredAlerts = (video: Layout, boxes: readonly AlertBox[]): string[] => (
  [...new Set(boxes.filter(({ layout }) => overlap(video, layout)).map(({ name }) => name))]
);

export const sameLayout = (a: Layout, b: Layout): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** The limits as their form edits them; the duration in minutes, empty for any. */
export interface LimitsForm {
  queueLimit: string;
  userLimit: string;
  exemptRole: string;
  maxMinutes: string;
}

export const toLimitsForm = ({ queueLimit, userLimit, exemptRole, maxDurationSeconds }: MusicSettings): LimitsForm => ({
  queueLimit: String(queueLimit),
  userLimit: String(userLimit),
  exemptRole: exemptRole ?? '',
  maxMinutes: maxDurationSeconds === null ? '' : String(Math.round(maxDurationSeconds / 6) / 10),
});

export const toLimits = ({ queueLimit, userLimit, exemptRole, maxMinutes }: LimitsForm): Partial<MusicSettings> => ({
  queueLimit: Number(queueLimit),
  userLimit: Number(userLimit),
  exemptRole: (exemptRole || null) as MusicSettings['exemptRole'],
  maxDurationSeconds: maxMinutes.trim() === '' ? null : Math.round(Number(maxMinutes) * 60),
});
