import type { StreamSummary } from './streamSummary';

/*
 * The image of a stream, drawn on a 2D canvas: the panel draws it in the browser and the server draws the one that
 * is posted in Discord on its own, so there is one design. Also its texts, which both need.
 */

export const IMAGE_WIDTH = 1080;
export const IMAGE_HEIGHT = 1350;

const PADDING = 72;
const ROW_HEIGHT = 120;
const LIST_BOTTOM = 1215;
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
const GOLD = '#f5c451';
/** The color of each number. */
export const NUMBER_COLORS = { subs: '#fbbf77', followers: '#7ee2a8', messages: '#a98bff', people: '#7cc4ff' };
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

/** A piece of a line; the ones with a color are its numbers, drawn bigger. */
export interface TextPart {
  text: string;
  color?: string;
}

/** Where the channel's name goes, for the panel to write it over with a shine that crosses it. */
export interface NameSpot {
  text: string;
  x: number;
  /** Its baseline. */
  y: number;
  size: number;
}

/** The texts of the image, already in the panel's language. */
export interface SummaryTexts {
  date: string;
  title: string;
  /** The line with the channel's name, and what comes before and after the name in it. */
  channel: { before: string; name: string; after: string };
  /** The new subs and followers, and how much the chat wrote; empty when there were none. */
  news: TextPart[];
  activity: TextPart[];
  messages: (count: number) => string;
  /** In the place of the podium, on a day nobody wrote. */
  empty: { title: string; detail: string };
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

interface Gradient {
  addColorStop(offset: number, color: string): void;
}

/** What the drawing uses of a 2D context, the browser's or the server's. */
export interface SummaryContext {
  fillStyle: unknown;
  strokeStyle: unknown;
  font: string;
  textAlign: string;
  textBaseline: string;
  lineWidth: number;
  shadowBlur: number;
  shadowColor: string;
  globalAlpha: number;
  fillRect(x: number, y: number, width: number, height: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): { width: number };
  beginPath(): void;
  roundRect(x: number, y: number, width: number, height: number, radius: number | number[]): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  moveTo(x: number, y: number): void;
  quadraticCurveTo(controlX: number, controlY: number, x: number, y: number): void;
  fill(): void;
  stroke(): void;
  clip(): void;
  save(): void;
  restore(): void;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): Gradient;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): Gradient;
  drawImage(image: any, x: number, y: number, width: number, height: number): void;
}

/** The logo, the profile pictures by Twitch ID, and how a font of Inter is named where it is drawn. */
export interface SummaryAssets {
  logo: unknown;
  pictures: Map<string, unknown>;
  font: (weight: number, size: number) => string;
}

/**
 * Draws the image of a stream (only what happened that day appears) and returns where its moving parts are.
 * For the panel it is drawn in two layers, with the moving parts left out to be elements of their own: the
 * `sky` behind, and the `front`, transparent, so the stars that twinkle go between them.
 */
export const drawStreamSummary = (
  context: SummaryContext, summary: StreamSummary, texts: SummaryTexts,
  { logo, pictures, font }: SummaryAssets, layer: 'all' | 'sky' | 'front' = 'all',
): { sprites: Sprite[]; name: NameSpot | null } => {
  const sprites: Sprite[] = [];

  const write = (text: string, x: number, y: number, { size, weight = 400, color = COLORS.fg, align = 'left', width = IMAGE_WIDTH - 2 * PADDING }: {
    size: number; weight?: number; color?: string; align?: 'left' | 'center' | 'right'; width?: number;
  }) => {
    context.fillStyle = color;
    context.textAlign = align;
    // A long name or prize gets smaller, and never leaves its place.
    let fitted = size;
    do context.font = font(weight, fitted);
    while (context.measureText(text).width > width && --fitted > size * 0.6);
    // Far too long even at its smallest: cut, instead of squeezing the letters until they cannot be read.
    let shown = text;
    for (let end = text.length - 1; context.measureText(shown).width > width * 1.3 && end > 0; end -= 1) shown = `${text.slice(0, end).trimEnd()}…`;
    context.fillText(shown, x, y, width);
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
  if (layer === 'sky') return { sprites, name: null };

  write(texts.date, PADDING, 100, { size: 28, weight: 600, color: COLORS.muted });
  write(texts.title, PADDING, 176, { size: 68, weight: 700 });
  // The channel's name, as big as the title unless it does not fit, in violet.
  const { before, name: channelName, after } = texts.channel;
  context.textAlign = 'left';
  let size = 68;
  do context.font = font(700, size);
  while (context.measureText(before + channelName + after).width > IMAGE_WIDTH - 2 * PADDING && --size > 34);
  context.fillStyle = COLORS.fg;
  context.fillText(before, PADDING, 250);
  const name: NameSpot = { text: channelName, x: PADDING + context.measureText(before).width, y: 250, size };
  const nameWidth = context.measureText(channelName).width;
  context.fillText(after, name.x + nameWidth, 250);
  if (layer === 'all') {
    context.fillStyle = COLORS.accent;
    context.fillText(channelName, name.x, name.y);
  }

  const writeParts = (parts: TextPart[], y: number) => {
    let x = PADDING;
    context.textAlign = 'left';
    for (const { text, color } of parts) {
      context.font = color ? font(800, 48) : font(600, 32);
      context.fillStyle = color ?? COLORS.fg;
      context.fillText(text, x, y);
      x += context.measureText(text).width;
    }
  };
  [texts.news, texts.activity].filter((parts) => parts.length).forEach((parts, index) => writeParts(parts, 324 + index * 60));

  /** A picture of the podium: a part that moves in the panel. */
  const person = (twitchId: string, name: string, center: number, y: number, radius: number, color: string) => {
    // Whole pixels, so the part cut out of the image lands exactly on its place.
    const side = Math.ceil(2 * radius + 14);
    sprites.push({ x: Math.round(center - side / 2), y: Math.round(y - side / 2), width: side, height: side, round: true });
    if (layer === 'all') avatar(twitchId, name, center, y, radius, color);
  };

  const { winner, requester, raids, chatters } = summary;
  const rows = [
    ...(winner ? [{ ...texts.winner, twitchId: winner.twitchId, name: winner.name, color: ROW_COLORS.winner }] : []),
    ...(requester ? [{ ...texts.requester, twitchId: requester.twitchId, name: requester.name, color: ROW_COLORS.requester }] : []),
    ...(raids ? [{ ...texts.raids, twitchId: raids.top.twitchId, name: raids.top.name, color: ROW_COLORS.raids }] : []),
  ];
  const listHeight = rows.length * ROW_HEIGHT;
  const listTop = LIST_BOTTOM - listHeight;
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

  const bottom = rows.length ? listTop - 30 : 1130;
  // The middle of the room above the rows; of the whole image when there are none.
  const middle = rows.length ? (400 + bottom) / 2 : IMAGE_HEIGHT / 2;
  if (chatters.length > 1) {
    // The podium takes the room the list leaves: bigger on a day of only chat.
    const scale = Math.min(1.4, Math.max(0.4, (bottom - 475 - 120) / 340));
    chatters.forEach(({ twitchId, name, messages }, place) => {
      const { column, color, avatar: size, block } = PODIUM[place];
      const width = 298;
      // Two of them stand in the middle of the three places.
      const x = PADDING + column * (width + 21) + (chatters.length === 2 ? Math.round((width + 21) / 2) : 0);
      const center = x + width / 2;
      const blockTop = bottom - block * scale;
      const radius = size * scale;
      box(x, blockTop, width, block * scale, [24, 24, 0, 0]);
      write(String(place + 1), center, blockTop + (block * scale) / 2 + 22 * scale, { size: Math.round(64 * scale), weight: 800, color: COLORS.accent, align: 'center' });
      write(texts.messages(messages), center, blockTop - 20, { size: 26, color: COLORS.muted, align: 'center', width });
      write(name, center, blockTop - 60, { size: 36, weight: 700, align: 'center', width });
      person(twitchId, name, center, blockTop - 112 - radius, radius, color);
    });
    context.fillStyle = COLORS.line;
    context.fillRect(PADDING, bottom, IMAGE_WIDTH - 2 * PADDING, 2);
  } else if (chatters.length) {
    // One alone needs no podium: their picture, in gold, in the middle.
    const [{ twitchId, name, messages }] = chatters;
    // Between the numbers and the rows, with the name and the messages under the picture.
    const radius = Math.min(150, Math.max(60, (bottom - 480 - 150) / 2));
    const y = (480 + bottom - 130) / 2;
    person(twitchId, name, IMAGE_WIDTH / 2, y, radius, GOLD);
    write(name, IMAGE_WIDTH / 2, y + radius + 74, { size: 48, weight: 800, align: 'center' });
    write(texts.messages(messages), IMAGE_WIDTH / 2, y + radius + 116, { size: 30, color: COLORS.muted, align: 'center' });
  } else {
    write(texts.empty.title, IMAGE_WIDTH / 2, middle, { size: 84, weight: 800, color: COLORS.accent, align: 'center' });
    write(texts.empty.detail, IMAGE_WIDTH / 2, middle + 68, { size: 38, weight: 600, color: COLORS.muted, align: 'center' });
  }

  write('rungebot.app', IMAGE_WIDTH - PADDING, 1290, { size: 26, color: COLORS.muted, align: 'right' });
  if (logo) context.drawImage(logo, IMAGE_WIDTH - PADDING - context.measureText('rungebot.app').width - 64, 1255, 52, 52);
  return { sprites, name };
};

const TEXTS = {
  en: {
    minutes: '{{minutes}} min',
    hours: '{{hours}} h {{minutes}} min',
    date: 'Stream of {{day}} · {{length}}',
    title: 'This was the stream',
    channel: 'of {{channel}}',
    activity: '{{messages}} from {{people}}',
    winner: 'Giveaway champion',
    emptyTitle: 'Keep it up!',
    emptyDetail: 'People are on their way.',
    requester: 'Stream DJ',
    messages_one: '{{number}} message',
    messages_other: '{{number}} messages',
    people_one: '{{count}} person',
    people_other: '{{count}} people',
    followers_one: '{{count}} new follower',
    followers_other: '{{count}} new followers',
    subs_one: '{{count}} new sub',
    subs_other: '{{count}} new subs',
    giveaways_one: '{{count}} giveaway held',
    giveaways_other: '{{count}} giveaways held',
    entrants_one: '{{count}} entrant',
    entrants_other: '{{count}} entrants',
    songs_one: '{{count}} song',
    songs_other: '{{count}} songs',
    raids_one: 'Raid',
    raids_other: '{{count}} raids',
    raid_one: 'Brought {{count}} person',
    raid_other: 'Brought {{count}} people',
    biggestRaid_one: 'The biggest brought {{count}} person',
    biggestRaid_other: 'The biggest brought {{count}} people',
  },
  es: {
    minutes: '{{minutes}} min',
    hours: '{{hours}} h {{minutes}} min',
    date: 'Stream del {{day}} · {{length}}',
    title: 'Así fue el stream',
    channel: 'de {{channel}}',
    activity: '{{messages}} de {{people}}',
    winner: 'Campeón del sorteo',
    emptyTitle: '¡Seguí así!',
    emptyDetail: 'La gente ya va a venir.',
    requester: 'DJ del stream',
    messages_one: '{{number}} mensaje',
    messages_other: '{{number}} mensajes',
    people_one: '{{count}} persona',
    people_other: '{{count}} personas',
    followers_one: '{{count}} seguidor nuevo',
    followers_other: '{{count}} seguidores nuevos',
    subs_one: '{{count}} sub nueva',
    subs_other: '{{count}} subs nuevas',
    giveaways_one: 'se hizo {{count}} sorteo',
    giveaways_other: 'se hicieron {{count}} sorteos',
    entrants_one: '{{count}} participante',
    entrants_other: '{{count}} participantes',
    songs_one: '{{count}} canción',
    songs_other: '{{count}} canciones',
    raids_one: 'Raid',
    raids_other: '{{count}} raids',
    raid_one: 'Trajo {{count}} persona',
    raid_other: 'Trajo {{count}} personas',
    biggestRaid_one: 'La más grande trajo {{count}} persona',
    biggestRaid_other: 'La más grande trajo {{count}} personas',
  },
} as const;

export type SummaryLanguage = keyof typeof TEXTS;

const minutesOf = (summary: StreamSummary): number => Math.max(1, Math.round((summary.endedAt - summary.startedAt) / 60_000));

const fill = (text: string, values: Record<string, string | number>): string => (
  text.replace(/\{\{(\w+)\}\}/g, (match, name: string) => String(values[name] ?? match))
);

/** A text cut so its numbers, found in this order, get their colors. */
const colored = (text: string, numbers: [string, string][]): TextPart[] => {
  const parts: TextPart[] = [];
  let rest = text;
  for (const [number, color] of numbers) {
    const at = rest.indexOf(number);
    if (at < 0) continue;
    parts.push({ text: rest.slice(0, at) }, { text: number, color });
    rest = rest.slice(at + number.length);
  }
  return [...parts, { text: rest }].filter((part) => part.text);
};

export const summaryTexts = (summary: StreamSummary, channelName: string, language: SummaryLanguage): SummaryTexts => {
  const { messages, people, followers, subs, winner, giveaways, requester, raids } = summary;
  const texts = TEXTS[language];
  const say = (key: keyof typeof texts, values: Record<string, string | number> = {}) => fill(texts[key], values);
  type Counted = 'messages' | 'people' | 'followers' | 'subs' | 'giveaways' | 'entrants' | 'songs' | 'raids' | 'raid' | 'biggestRaid';
  const count = (key: Counted, value: number, values: Record<string, string | number> = {}) => (
    say(`${key}_${value === 1 ? 'one' : 'other'}`, { count: value, ...values })
  );
  const number = (value: number) => value.toLocaleString(language, { useGrouping: true });
  const messagesText = (value: number) => count('messages', value, { number: number(value) });
  const minutes = minutesOf(summary);
  const length = minutes < 60 ? say('minutes', { minutes }) : say('hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  const day = new Date(summary.startedAt).toLocaleDateString(language, { day: 'numeric', month: 'long' });
  const [before, after = ''] = say('channel', { channel: '\n' }).split('\n');
  return {
    date: say('date', { day, length }),
    title: say('title'),
    channel: { before: before!, name: channelName, after },
    news: [
      ...(subs ? colored(`+${count('subs', subs)}   `, [[`+${subs}`, NUMBER_COLORS.subs]]) : []),
      ...(followers ? colored(`+${count('followers', followers)}`, [[`+${followers}`, NUMBER_COLORS.followers]]) : []),
    ],
    activity: messages ? colored(
      say('activity', { messages: messagesText(messages), people: count('people', people) }),
      [[number(messages), NUMBER_COLORS.messages], [String(people), NUMBER_COLORS.people]],
    ) : [],
    messages: messagesText,
    empty: { title: say('emptyTitle'), detail: say('emptyDetail') },
    winner: {
      label: say('winner'),
      detail: winner ? `${winner.prize} · ${giveaways > 1 ? count('giveaways', giveaways) : count('entrants', winner.people)}` : '',
    },
    requester: { label: say('requester'), detail: count('songs', requester?.songs ?? 0) },
    raids: {
      label: count('raids', raids?.count ?? 0),
      detail: raids ? count(raids.count > 1 ? 'biggestRaid' : 'raid', raids.top.viewers) : '',
    },
  };
};
