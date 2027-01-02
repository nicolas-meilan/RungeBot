import { canvasLibrary, font } from './summaryPicture';

const WIDTH = 960;
const HEIGHT = 540;
const CENTER = WIDTH / 2;
const AVATAR = 176;

export interface WinnerCard {
  /** The picture of the battle that was fought. */
  battle: Buffer;
  /** Without one, its initial. */
  avatar: Buffer | null;
  name: string;
  /** "Winner", in the language of the giveaway. */
  heading: string;
  prize: string;
}

/** The PNG of who won: the battle behind, out of focus (it shows made-up people), the face, the name, and the prize. */
export const drawWinnerPicture = async ({ battle, avatar, name, heading, prize }: WinnerCard): Promise<Buffer> => {
  const { createCanvas, loadImage } = await canvasLibrary();
  const [background, face] = await Promise.all([loadImage(battle), avatar ? loadImage(avatar).catch(() => null) : null]);
  const canvas = createCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext('2d');
  context.filter = 'blur(7px)';
  context.drawImage(background, -20, -12, WIDTH + 40, HEIGHT + 24);
  context.filter = 'none';
  context.fillStyle = 'rgba(10, 8, 20, 0.66)';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  const write = (text: string, y: number, size: number, weight: number, color: string) => {
    context.fillStyle = color;
    let fitted = size;
    for (; fitted > 20; fitted -= 2) {
      context.font = font(weight, fitted);
      if (context.measureText(text).width <= WIDTH - 80) break;
    }
    context.fillText(text, CENTER, y, WIDTH - 80);
  };

  write(`🏆 ${heading.toUpperCase()}`, 70, 30, 700, '#fcd34d');
  const top = 108;
  context.save();
  context.beginPath();
  context.arc(CENTER, top + AVATAR / 2, AVATAR / 2, 0, Math.PI * 2);
  context.clip();
  if (face) context.drawImage(face, CENTER - AVATAR / 2, top, AVATAR, AVATAR);
  else {
    context.fillStyle = '#7c3aed';
    context.fillRect(CENTER - AVATAR / 2, top, AVATAR, AVATAR);
    write(name.slice(0, 1).toUpperCase(), top + AVATAR / 2, 88, 800, '#ffffff');
  }
  context.restore();
  context.strokeStyle = '#fcd34d';
  context.lineWidth = 6;
  context.beginPath();
  context.arc(CENTER, top + AVATAR / 2, AVATAR / 2 + 3, 0, Math.PI * 2);
  context.stroke();
  write(name, 344, 68, 800, '#ffffff');
  write(prize, 430, 38, 600, '#ede9fe');
  write('RungeBot', 506, 18, 600, 'rgba(237, 233, 254, 0.6)');
  return canvas.encode('png');
};
