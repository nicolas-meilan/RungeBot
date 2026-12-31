import type { StreamSummary } from '@runge-bot/contracts/streamSummary';
import { LOGO_URL } from '../ui/logo';

export const IMAGE_WIDTH = 1080;
export const IMAGE_HEIGHT = 1350;

const PADDING = 72;
const ROW_HEIGHT = 120;
const LIST_BOTTOM = 1215;
/** The most giveaways listed: the last ones. */
const MAX_WINNERS = 3;
const FONT = 'Inter, ui-sans-serif, system-ui, sans-serif';
const COLORS = {
  bg: '#0b0b12', surface: '#14141e', line: '#232332', fg: '#ecebf3', muted: '#9c9aae', accent: '#a98bff', onAccent: '#0e0e14',
};
/** First, second, and third: where each column of the podium goes and how it looks. */
const PODIUM = [
  { column: 1, color: '#a98bff', avatar: 80, block: 200 },
  { column: 0, color: '#7cc7ff', avatar: 60, block: 120 },
  { column: 2, color: '#7ee2a8', avatar: 52, block: 76 },
];

/** The texts of the image, already in the panel's language. */
export interface SummaryTexts {
  date: string;
  title: string;
  channel: (name: string) => string;
  chatters: string;
  messages: (count: number) => string;
  won: string;
  people: (count: number) => string;
  requester: string;
  songs: (count: number) => string;
}

interface Row {
  label: string;
  detail: string;
  value: string;
}

export const summaryRows = ({ winners, requester }: StreamSummary, texts: SummaryTexts): Row[] => [
  ...winners.slice(-MAX_WINNERS).map(({ prize, name, people }) => ({ label: texts.won, detail: `${prize} · ${texts.people(people)}`, value: name })),
  ...(requester ? [{ label: texts.requester, detail: texts.songs(requester.songs), value: requester.name }] : []),
];

const loadLogo = (): Promise<HTMLImageElement | null> => new Promise((resolve) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null);
  image.src = LOGO_URL;
});

/** Draws the image of a stream; only what happened that day appears. */
export const drawStreamSummary = async (
  canvas: HTMLCanvasElement, summary: StreamSummary, channelName: string, texts: SummaryTexts,
): Promise<void> => {
  const logo = await loadLogo();
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) return;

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
  const box = (x: number, y: number, width: number, height: number, radius: number | number[]) => {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
    context.fillStyle = COLORS.surface;
    context.fill();
    context.strokeStyle = COLORS.line;
    context.lineWidth = 2;
    context.stroke();
  };

  context.fillStyle = COLORS.bg;
  context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  const glow = context.createRadialGradient(650, -70, 0, 650, -70, 700);
  glow.addColorStop(0, '#8f6bff33');
  glow.addColorStop(1, '#8f6bff00');
  context.fillStyle = glow;
  context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);

  write(texts.date, PADDING, 100, { size: 28, weight: 600, color: COLORS.muted });
  write(texts.title, PADDING, 184, { size: 76, weight: 700 });
  write(texts.channel(channelName), PADDING, 266, { size: 76, weight: 700, color: COLORS.accent });

  const rows = summaryRows(summary, texts);
  const listHeight = rows.length * ROW_HEIGHT + 16;
  const listTop = summary.chatters.length ? LIST_BOTTOM - listHeight : 330 + (LIST_BOTTOM - 330 - listHeight) / 2;
  if (rows.length) {
    box(PADDING, listTop, IMAGE_WIDTH - 2 * PADDING, listHeight, 32);
    rows.forEach((row, index) => {
      const top = listTop + 8 + index * ROW_HEIGHT;
      if (index) context.fillRect(PADDING + 40, top, IMAGE_WIDTH - 2 * PADDING - 80, 2);
      write(row.label, PADDING + 40, top + 52, { size: 28, weight: 600, color: COLORS.muted, width: 430 });
      write(row.detail, PADDING + 40, top + 90, { size: 25, color: COLORS.muted, width: 430 });
      write(row.value, IMAGE_WIDTH - PADDING - 40, top + 76, { size: 44, weight: 700, align: 'right', width: 370 });
      context.fillStyle = COLORS.line;
    });
  }

  if (summary.chatters.length) {
    const bottom = rows.length ? listTop - 36 : 1080;
    // The podium takes the room the list leaves: bigger on a day of only chat.
    const scale = Math.min(1.4, Math.max(0.45, (bottom - 345 - 125) / 360));
    write(texts.chatters, IMAGE_WIDTH / 2, rows.length ? 335 : 390, { size: 28, weight: 600, color: COLORS.muted, align: 'center' });
    summary.chatters.forEach(({ name, messages }, place) => {
      const { column, color, avatar, block } = PODIUM[place];
      const width = 298;
      const x = PADDING + column * (width + 21);
      const center = x + width / 2;
      const blockTop = bottom - block * scale;
      const radius = avatar * scale;
      box(x, blockTop, width, block * scale, [24, 24, 0, 0]);
      write(String(place + 1), center, blockTop + (block * scale) / 2 + 22 * scale, { size: Math.round(64 * scale), weight: 800, color: COLORS.accent, align: 'center' });
      write(texts.messages(messages), center, blockTop - 20, { size: 26, color: COLORS.muted, align: 'center', width });
      write(name, center, blockTop - 60, { size: 36, weight: 700, align: 'center', width });
      context.beginPath();
      context.arc(center, blockTop - 110 - radius, radius, 0, 2 * Math.PI);
      context.fillStyle = color;
      context.fill();
      context.textBaseline = 'middle';
      write(name.charAt(0).toUpperCase(), center, blockTop - 110 - radius, { size: Math.round(radius * 0.85), weight: 800, color: COLORS.onAccent, align: 'center' });
      context.textBaseline = 'alphabetic';
    });
    context.fillStyle = COLORS.line;
    context.fillRect(PADDING, bottom, IMAGE_WIDTH - 2 * PADDING, 2);
  }

  write('rungebot.app', IMAGE_WIDTH - PADDING, 1290, { size: 26, color: COLORS.muted, align: 'right' });
  if (logo) context.drawImage(logo, IMAGE_WIDTH - PADDING - context.measureText('rungebot.app').width - 64, 1255, 52, 52);
};
