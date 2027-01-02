import type { StreamSummary } from '@runge-bot/contracts/streamSummary';
import {
  drawStreamSummary as drawOn, IMAGE_HEIGHT, IMAGE_WIDTH, type NameSpot, type Sprite, type SummaryTexts,
} from '@runge-bot/contracts/streamSummaryImage';
import { LOGO_URL } from '../ui/logo';

const FONT = 'Inter, ui-sans-serif, system-ui, sans-serif';

const loadImage = (source: string): Promise<HTMLImageElement | null> => new Promise((resolve) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null);
  image.src = source;
});

/** The logo and the profile pictures of a summary, ready to draw. */
export const loadSummaryImages = async (photos: Record<string, string>) => {
  const [logo, pictures] = await Promise.all([
    loadImage(LOGO_URL),
    Promise.all(Object.entries(photos).map(async ([id, source]) => [id, await loadImage(source)] as const)),
  ]);
  return { logo, pictures: new Map(pictures), font: (weight: number, size: number) => `${weight} ${size}px ${FONT}` };
};

/** The drawing shared with the server, on a canvas of the page. */
export const drawStreamSummary = (
  canvas: HTMLCanvasElement, summary: StreamSummary, texts: SummaryTexts,
  images: Awaited<ReturnType<typeof loadSummaryImages>>, layer: 'all' | 'sky' | 'front' = 'all',
): { sprites: Sprite[]; name: NameSpot | null } => {
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const context = canvas.getContext('2d');
  return context ? drawOn(context, summary, texts, images, layer) : { sprites: [], name: null };
};
