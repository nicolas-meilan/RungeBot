import { canvasLibrary, font } from './summaryPicture';

const WIDTH = 960;
const HEIGHT = 540;
const CENTER = WIDTH / 2;
const AVATAR = 152;
const GOLD = '#fcd34d';
const VIOLET = '#a98bff';
const EDGE = 10;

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

/**
 * The PNG of who won: the battle that was fought behind, out of focus (it shows made-up people), and over it a card
 * with the face, the name, and the prize, in a frame.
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
  const frame = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
  frame.addColorStop(0, VIOLET);
  frame.addColorStop(0.5, GOLD);
  frame.addColorStop(1, VIOLET);

  // The frame fills the corners and the picture is rounded inside it: nothing shows through, on any background.
  context.fillStyle = frame;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.save();
  box(EDGE, EDGE, WIDTH - 2 * EDGE, HEIGHT - 2 * EDGE, 20);
  context.clip();
  context.filter = 'blur(4px)';
  context.drawImage(background, -12, -8, WIDTH + 24, HEIGHT + 16);
  context.filter = 'none';
  context.fillStyle = 'rgba(10, 8, 20, 0.35)';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.restore();

  box(160, 32, WIDTH - 320, HEIGHT - 112, 24);
  context.fillStyle = 'rgba(14, 11, 28, 0.82)';
  context.fill();
  context.strokeStyle = 'rgba(169, 139, 255, 0.55)';
  context.lineWidth = 2;
  context.stroke();

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const write = (text: string, y: number, size: number, weight: number, color: string) => {
    const room = WIDTH - 380;
    context.fillStyle = color;
    let fitted = size;
    for (; fitted > 20; fitted -= 2) {
      context.font = font(weight, fitted);
      if (context.measureText(text).width <= room) break;
    }
    context.font = font(weight, fitted);
    context.fillText(text, CENTER, y, room);
  };

  write(`🏆 ${heading.toUpperCase()}`, 82, 28, 800, GOLD);
  const top = 118;
  const middle = top + AVATAR / 2;
  context.save();
  context.shadowColor = GOLD;
  context.shadowBlur = 32;
  context.beginPath();
  context.arc(CENTER, middle, AVATAR / 2 + 3, 0, Math.PI * 2);
  context.fillStyle = '#7c3aed';
  context.fill();
  context.restore();
  context.save();
  context.beginPath();
  context.arc(CENTER, middle, AVATAR / 2, 0, Math.PI * 2);
  context.clip();
  if (face) context.drawImage(face, CENTER - AVATAR / 2, top, AVATAR, AVATAR);
  else write(name.slice(0, 1).toUpperCase(), middle, 76, 800, '#ffffff');
  context.restore();
  context.strokeStyle = GOLD;
  context.lineWidth = 6;
  context.beginPath();
  context.arc(CENTER, middle, AVATAR / 2 + 3, 0, Math.PI * 2);
  context.stroke();

  write(name, 328, 60, 800, '#ffffff');
  context.fillStyle = frame;
  context.fillRect(CENTER - 40, 370, 80, 4);
  write(prize, 416, 36, 600, '#ede9fe');

  context.textAlign = 'right';
  context.font = font(700, 24);
  const address = 'rungebot.app';
  const width = context.measureText(address).width;
  const right = WIDTH - 32;
  box(right - width - 66, HEIGHT - 66, width + 80, 44, 22);
  context.fillStyle = 'rgba(14, 11, 28, 0.85)';
  context.fill();
  context.fillStyle = '#ecebf3';
  context.fillText(address, right, HEIGHT - 43);
  if (mark) context.drawImage(mark, right - width - 46, HEIGHT - 61, 34, 34);
  return canvas.encode('png');
};
