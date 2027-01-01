import type { StreamSummary } from '@runge-bot/contracts/streamSummary';
import { LOGO_URL } from '../ui/logo';

export const IMAGE_WIDTH = 1080;
export const IMAGE_HEIGHT = 1350;

const PADDING = 72;
const ROW_HEIGHT = 120;
const LIST_BOTTOM = 1215;
const FONT = 'Inter, ui-sans-serif, system-ui, sans-serif';
const COLORS = {
  bg: '#0b0b12', surface: '#14141e', raised: '#252237', line: '#232332', fg: '#ecebf3', muted: '#9c9aae', accent: '#a98bff', onAccent: '#0e0e14',
};
/** First, second, and third: where each column of the podium goes and how it looks. */
const PODIUM = [
  { column: 1, color: '#a98bff', avatar: 80, block: 200 },
  { column: 0, color: '#7cc7ff', avatar: 60, block: 120 },
  { column: 2, color: '#7ee2a8', avatar: 52, block: 76 },
];
const ROW_COLORS = { winner: '#fbbf77', requester: '#f28ad0', raids: '#7cc7ff' };
/** Where the four-pointed stars are: x, y, and size. */
const SPARKS = [[930, 120, 18], [820, 300, 11], [1010, 430, 9], [70, 380, 10], [990, 700, 12], [120, 1270, 14]];

export interface Star {
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

/** A sky like the public site's, from a fixed seed: every image has the same one. Only the big stars glow. */
export const summarySky = (): { small: Star[]; glowing: Star[] } => {
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const stars = (count: number, size: number): Star[] => Array.from({ length: count }, () => {
    const alpha = 0.25 + random() * 0.65;
    const x = random() * IMAGE_WIDTH;
    const y = random() * IMAGE_HEIGHT;
    return { x, y, alpha, radius: size * (0.6 + random() * 0.8) };
  });
  return { small: stars(150, 1.6), glowing: stars(34, 2.8) };
};

/** The texts of the image, already in the panel's language. */
export interface SummaryTexts {
  date: string;
  title: string;
  channel: string;
  /** How much the chat wrote, and the new followers and subs; empty when there were none. */
  activity: string;
  news: string;
  messages: (count: number) => string;
  winner: { label: string; detail: string };
  requester: { label: string; detail: string };
  raids: { label: string; detail: string };
}

/** A part of the image that moves under the mouse in the panel: a profile picture (round) or a row. */
export interface Sprite {
  x: number;
  y: number;
  width: number;
  height: number;
  round: boolean;
}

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
  return { logo, pictures: new Map(pictures) };
};

/**
 * Draws the image of a stream (only what happened that day appears) and returns where its moving parts are.
 * For the panel it is drawn in two layers, with the moving parts left out to be elements of their own: the
 * `sky` behind, and the `front`, transparent, so the stars that twinkle go between them.
 */
export const drawStreamSummary = (
  canvas: HTMLCanvasElement, summary: StreamSummary, texts: SummaryTexts,
  { logo, pictures }: Awaited<ReturnType<typeof loadSummaryImages>>, layer: 'all' | 'sky' | 'front' = 'all',
): Sprite[] => {
  const sprites: Sprite[] = [];
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) return sprites;

  const write = (text: string, x: number, y: number, { size, weight = 400, color = COLORS.fg, align = 'left', width = IMAGE_WIDTH - 2 * PADDING }: {
    size: number; weight?: number; color?: string; align?: CanvasRenderingContext2D['textAlign']; width?: number;
  }) => {
    context.fillStyle = color;
    context.textAlign = align;
    // A long name or prize gets smaller, and never leaves its place.
    let fitted = size;
    do context.font = `${weight} ${fitted}px ${FONT}`;
    while (context.measureText(text).width > width && --fitted > size * 0.6);
    context.fillText(text, x, y, width);
  };
  const path = (x: number, y: number, width: number, height: number, radius: number | number[]) => {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
  };
  const box = (x: number, y: number, width: number, height: number, radius: number | number[]) => {
    path(x, y, width, height, radius);
    context.fillStyle = COLORS.surface;
    context.fill();
    context.strokeStyle = COLORS.line;
    context.lineWidth = 2;
    context.stroke();
  };
  /** The profile picture, over its own background and with a ring; the first letter of the name without one. */
  const avatar = (twitchId: string | null, name: string, x: number, y: number, radius: number, color: string) => {
    const picture = twitchId ? pictures.get(twitchId) : undefined;
    context.save();
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.clip();
    context.fillStyle = picture ? COLORS.raised : color;
    context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
    if (picture) context.drawImage(picture, x - radius, y - radius, 2 * radius, 2 * radius);
    else {
      context.textBaseline = 'middle';
      write(name.charAt(0).toUpperCase(), x, y, { size: Math.round(radius * 0.85), weight: 800, color: COLORS.onAccent, align: 'center' });
    }
    context.restore();
    context.beginPath();
    context.arc(x, y, radius + 3, 0, 2 * Math.PI);
    context.strokeStyle = color;
    context.lineWidth = 6;
    context.stroke();
  };

  const sky = () => {
    context.fillStyle = COLORS.bg;
    context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
    const glow = context.createRadialGradient(650, -70, 0, 650, -70, 700);
    glow.addColorStop(0, '#8f6bff33');
    glow.addColorStop(1, '#8f6bff00');
    context.fillStyle = glow;
    context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);

    const { small, glowing } = summarySky();
    context.shadowColor = '#c8b4ff';
    context.fillStyle = '#d9ccff';
    // The glowing ones are elements of their own in the panel.
    for (const [stars, blur] of [[small, 0], [layer === 'all' ? glowing : [], 14]] as const) {
      context.shadowBlur = blur;
      for (const { x, y, radius, alpha } of stars) {
        context.globalAlpha = alpha;
        context.beginPath();
        context.arc(x, y, radius, 0, 2 * Math.PI);
        context.fill();
      }
    }
    context.shadowBlur = 0;
    context.globalAlpha = 0.8;
    context.fillStyle = '#c8b4ff';
    for (const [x, y, radius] of SPARKS) {
      context.beginPath();
      context.moveTo(x, y - radius);
      context.quadraticCurveTo(x, y, x + radius, y);
      context.quadraticCurveTo(x, y, x, y + radius);
      context.quadraticCurveTo(x, y, x - radius, y);
      context.quadraticCurveTo(x, y, x, y - radius);
      context.fill();
    }
    context.globalAlpha = 1;
  };
  if (layer !== 'front') sky();
  if (layer === 'sky') return sprites;

  write(texts.date, PADDING, 100, { size: 28, weight: 600, color: COLORS.muted });
  write(texts.title, PADDING, 176, { size: 68, weight: 700 });
  write(texts.channel, PADDING, 250, { size: 68, weight: 700, color: COLORS.accent });
  [texts.activity, texts.news].filter(Boolean).forEach((line, index) => write(line, PADDING, 312 + index * 44, { size: 32, weight: 600 }));

  const { winner, requester, raids, chatters } = summary;
  const rows = [
    ...(winner ? [{ ...texts.winner, twitchId: winner.twitchId, name: winner.name, color: ROW_COLORS.winner }] : []),
    ...(requester ? [{ ...texts.requester, twitchId: requester.twitchId, name: requester.name, color: ROW_COLORS.requester }] : []),
    ...(raids ? [{ ...texts.raids, twitchId: raids.top.twitchId, name: raids.top.name, color: ROW_COLORS.raids }] : []),
  ];
  const listHeight = rows.length * ROW_HEIGHT;
  // Without a podium, the rows go in the middle.
  const listTop = chatters.length ? LIST_BOTTOM - listHeight : 400 + (LIST_BOTTOM - 400 - listHeight) / 2;
  rows.forEach((row, index) => {
    const top = listTop + index * ROW_HEIGHT + 12;
    const height = ROW_HEIGHT - 12;
    sprites.push({ x: PADDING, y: top, width: IMAGE_WIDTH - 2 * PADDING, height, round: false });
    if (layer !== 'all') return;
    box(PADDING, top, IMAGE_WIDTH - 2 * PADDING, height, 28);
    const tint = context.createLinearGradient(PADDING, 0, PADDING + 620, 0);
    tint.addColorStop(0, `${row.color}40`);
    tint.addColorStop(1, `${row.color}00`);
    context.fillStyle = tint;
    path(PADDING, top, IMAGE_WIDTH - 2 * PADDING, height, 28);
    context.fill();
    avatar(row.twitchId, row.name, PADDING + 62, top + height / 2, 40, row.color);
    write(row.label, PADDING + 130, top + 46, { size: 32, weight: 800, color: row.color, width: 390 });
    write(row.detail, PADDING + 130, top + 84, { size: 24, color: COLORS.muted, width: 420 });
    write(row.name, IMAGE_WIDTH - PADDING - 32, top + 68, { size: 42, weight: 800, align: 'right', width: 340 });
  });

  if (chatters.length) {
    const bottom = rows.length ? listTop - 30 : 1130;
    // The podium takes the room the list leaves: bigger on a day of only chat.
    const scale = Math.min(1.4, Math.max(0.4, (bottom - 430 - 120) / 340));
    chatters.forEach(({ twitchId, name, messages }, place) => {
      const { column, color, avatar: size, block } = PODIUM[place];
      const width = 298;
      const x = PADDING + column * (width + 21);
      const center = x + width / 2;
      const blockTop = bottom - block * scale;
      const radius = size * scale;
      box(x, blockTop, width, block * scale, [24, 24, 0, 0]);
      write(String(place + 1), center, blockTop + (block * scale) / 2 + 22 * scale, { size: Math.round(64 * scale), weight: 800, color: COLORS.accent, align: 'center' });
      write(texts.messages(messages), center, blockTop - 20, { size: 26, color: COLORS.muted, align: 'center', width });
      write(name, center, blockTop - 60, { size: 36, weight: 700, align: 'center', width });
      const y = blockTop - 112 - radius;
      // Whole pixels, so the part cut out of the image lands exactly on its place.
      const side = Math.ceil(2 * radius + 14);
      sprites.push({ x: Math.round(center - side / 2), y: Math.round(y - side / 2), width: side, height: side, round: true });
      if (layer === 'all') avatar(twitchId, name, center, y, radius, color);
    });
    context.fillStyle = COLORS.line;
    context.fillRect(PADDING, bottom, IMAGE_WIDTH - 2 * PADDING, 2);
  }

  write('rungebot.app', IMAGE_WIDTH - PADDING, 1290, { size: 26, color: COLORS.muted, align: 'right' });
  if (logo) context.drawImage(logo, IMAGE_WIDTH - PADDING - context.measureText('rungebot.app').width - 64, 1255, 52, 52);
  return sprites;
};
