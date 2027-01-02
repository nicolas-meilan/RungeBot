import { getAssetPath, getPanelDir } from '@runge-bot/config/paths';
import type { StreamSummary } from '@runge-bot/contracts/streamSummary';
import { drawStreamSummary, IMAGE_HEIGHT, IMAGE_WIDTH, summaryTexts, type SummaryLanguage } from '@runge-bot/contracts/streamSummaryImage';
import path from 'node:path';

const SUBSETS = ['latin', 'latin-ext'];
export const FONT_WEIGHTS = [400, 600, 700, 800];

/** The canvas library, loaded only when a picture is drawn: it is a native module. */
const loadCanvas = async () => {
  const canvas = await import('@napi-rs/canvas');
  for (const subset of SUBSETS) {
    for (const weight of FONT_WEIGHTS) {
      // A family of its own for each file: registered under one, every weight comes out the same.
      canvas.GlobalFonts.registerFromPath(
        getAssetPath('node_modules', '@fontsource', 'inter', 'files', `inter-${subset}-${weight}-normal.woff2`), `Runge ${subset} ${weight}`,
      );
    }
  }
  return canvas;
};
let library: ReturnType<typeof loadCanvas> | undefined;

/** Loaded once. */
export const canvasLibrary = () => (library ??= loadCanvas());

export const font = (weight: number, size: number): string => {
  const nearest = FONT_WEIGHTS.find((each) => each >= weight) ?? 800;
  return `${size}px ${SUBSETS.map((subset) => `"Runge ${subset} ${nearest}"`).join(', ')}, sans-serif`;
};

/** The PNG of a stream, the same drawing the panel shows. */
export const drawSummaryPicture = async (
  summary: StreamSummary, channelName: string, language: SummaryLanguage, photos: Record<string, string>,
): Promise<Buffer> => {
  const { createCanvas, loadImage } = await canvasLibrary();
  const load = (source: string | Buffer) => loadImage(source).catch(() => null);
  const [logo, pictures] = await Promise.all([
    load(path.join(getPanelDir(), 'logo.png')),
    Promise.all(Object.entries(photos).map(async ([id, source]) => [id, await load(source)] as const)),
  ]);
  const canvas = createCanvas(IMAGE_WIDTH, IMAGE_HEIGHT);
  drawStreamSummary(canvas.getContext('2d'), summary, summaryTexts(summary, channelName, language), { logo, pictures: new Map(pictures), font });
  return canvas.encode('png');
};
