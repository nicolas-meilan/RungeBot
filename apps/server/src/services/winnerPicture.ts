import { canvasLibrary, font } from './summaryPicture';

const WIDTH = 960;
const HEIGHT = 540;
const CENTER = WIDTH / 2;
const AVATAR = 156;
const GOLD = '#fcd34d';
const VIOLET = '#a98bff';
const EDGE = 16;
const PINK = '#f28ad0';
const SKY = '#7cc7ff';

export interface WinnerCard {
  /** The picture of the battle that was fought. */
  battle: Buffer;
  /** Without one, its initial. */
  avatar: Buffer | null;
  name: string;
  /** "Winner", in the language of the giveaway. */
  heading: string;
  prize: string;
  /** RungeBot's, beside the address. */
  logo: string;
}

/** Where the confetti falls, beside the middle: x, y, turn, and color. */
const CONFETTI: [number, number, number, string][] = [
  [84, 74, 0.5, GOLD], [150, 148, -0.7, VIOLET], [96, 250, 1.1, PINK], [178, 318, -0.3, SKY], [70, 372, 0.8, GOLD], [196, 82, -1, SKY],
  [236, 226, 0.4, GOLD], [876, 96, -0.5, PINK], [806, 156, 0.9, GOLD], [866, 260, -1.1, SKY], [778, 318, 0.3, VIOLET], [892, 380, -0.8, GOLD],
  [756, 70, 1, VIOLET], [722, 240, -0.4, GOLD],
];

/**
 * The PNG of who won: a rounded card, on a plain dark edge, with the battle that was fought behind, out of focus
 * (it shows made-up people), confetti, and over it the face, the name, and the prize.
 */
export const drawWinnerPicture = async ({ battle, avatar, name, heading, prize, logo }: WinnerCard): Promise<Buffer> => {
  const { createCanvas, loadImage } = await canvasLibrary();
  const [background, face, mark] = await Promise.all([
    loadImage(battle), avatar ? loadImage(avatar).catch(() => null) : null, loadImage(logo).catch(() => null),
  ]);
  const canvas = createCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext('2d');
  const box = (x: number, y: number, width: number, height: number, radius: number) => {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
  };
  const disc = (y: number, radius: number) => {
    context.beginPath();
    context.arc(CENTER, y, radius, 0, Math.PI * 2);
  };
  const gradient = (x0: number, x1: number, colors: string[]) => {
    const fill = context.createLinearGradient(x0, 0, x1, HEIGHT);
    colors.forEach((color, index) => fill.addColorStop(index / (colors.length - 1), color));
    return fill;
  };
  const frame = gradient(0, WIDTH, [VIOLET, GOLD, PINK, VIOLET]);
  const card = () => box(EDGE, EDGE, WIDTH - 2 * EDGE, HEIGHT - 2 * EDGE, 40);

  // No transparent corners: the edge is solid, so the rounded card looks the same wherever it is shown.
  context.fillStyle = '#0d0b17';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.save();
  card();
  context.clip();
  context.filter = 'blur(5px)';
  context.drawImage(background, 0, 0, WIDTH, HEIGHT);
  context.filter = 'none';
  const shade = context.createRadialGradient(CENTER, 230, 80, CENTER, 270, 560);
  shade.addColorStop(0, 'rgba(20, 12, 44, 0.9)');
  shade.addColorStop(0.55, 'rgba(16, 10, 34, 0.72)');
  shade.addColorStop(1, 'rgba(10, 8, 20, 0.45)');
  context.fillStyle = shade;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  for (const [x, y, turn, color] of CONFETTI) {
    context.save();
    context.translate(x, y);
    context.rotate(turn);
    context.fillStyle = color;
    box(-11, -4, 22, 8, 3);
    context.fill();
    context.restore();
  }
  context.restore();

  context.save();
  context.shadowColor = 'rgba(169, 139, 255, 0.75)';
  context.shadowBlur = 16;
  card();
  context.strokeStyle = frame;
  context.lineWidth = 6;
  context.stroke();
  context.restore();

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  /** The size at which a text fits, which is left as the context's font. */
  const fit = (text: string, size: number, weight: number, room: number) => {
    let fitted = size;
    for (; fitted > 20; fitted -= 2) {
      context.font = font(weight, fitted);
      if (context.measureText(text).width <= room) break;
    }
    context.font = font(weight, fitted);
    return Math.min(context.measureText(text).width, room);
  };
  const write = (text: string, y: number, size: number, weight: number, color: string, room = WIDTH - 160) => {
    fit(text, size, weight, room);
    context.fillStyle = color;
    context.fillText(text, CENTER, y, room);
  };
  const pill = (text: string, y: number, size: number, height: number, fill: string | ReturnType<typeof gradient>, color: string) => {
    const width = fit(text, size, 800, WIDTH - 220) + 60;
    box(CENTER - width / 2, y - height / 2, width, height, height / 2);
    context.fillStyle = fill;
    context.fill();
    context.fillStyle = color;
    context.fillText(text, CENTER, y + 1, width - 60);
  };

  pill(`🏆  ${heading.toUpperCase()}`, 70, 28, 54, gradient(CENTER - 200, CENTER + 200, ['#fde68a', '#f5b942']), '#2a1a00');

  const middle = 200;
  context.save();
  context.shadowColor = GOLD;
  context.shadowBlur = 44;
  disc(middle, AVATAR / 2 + 6);
  context.fillStyle = '#7c3aed';
  context.fill();
  context.restore();
  context.save();
  disc(middle, AVATAR / 2);
  context.clip();
  if (face) context.drawImage(face, CENTER - AVATAR / 2, middle - AVATAR / 2, AVATAR, AVATAR);
  else write(name.slice(0, 1).toUpperCase(), middle, 78, 800, '#ffffff');
  context.restore();
  context.strokeStyle = gradient(CENTER - AVATAR, CENTER + AVATAR, ['#fff1b8', '#f5c451', '#c98a1e']);
  context.lineWidth = 9;
  disc(middle, AVATAR / 2 + 5);
  context.stroke();

  write(name, 342, 70, 800, '#ffffff');
  pill(`🎁  ${prize}`, 424, 34, 62, 'rgba(169, 139, 255, 0.28)', '#f5f3ff');

  context.textAlign = 'right';
  context.font = font(700, 22);
  const address = 'rungebot.app';
  const right = WIDTH - 44;
  context.fillStyle = 'rgba(245, 243, 255, 0.85)';
  context.fillText(address, right, HEIGHT - 42);
  if (mark) context.drawImage(mark, right - context.measureText(address).width - 40, HEIGHT - 59, 32, 32);
  return canvas.encode('png');
};
