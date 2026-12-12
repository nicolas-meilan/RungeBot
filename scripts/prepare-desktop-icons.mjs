// Creates the platform icon containers from the full-size RungeBot asset without image tooling.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const iconDir = path.join(root, 'apps', 'desktop', 'build', 'icons');
await mkdir(iconDir, { recursive: true });

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let value = n;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  crcTable[n] = value >>> 0;
}
const crc32 = (buffer) => {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};
const pngChunk = (type, data) => {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
};

const source = await readFile(path.join(root, 'assets', 'rungebot.png'));
if (source.toString('hex', 0, 8) !== '89504e470d0a1a0a') throw new Error('The desktop logo must be a PNG.');
const chunks = [];
for (let offset = 8; offset < source.length;) {
  const length = source.readUInt32BE(offset);
  const type = source.toString('ascii', offset + 4, offset + 8);
  chunks.push({ type, data: source.subarray(offset + 8, offset + 8 + length) });
  offset += length + 12;
}
const header = Buffer.from(chunks.find(({ type }) => type === 'IHDR').data);
const width = header.readUInt32BE(0);
const height = header.readUInt32BE(4);
if (width < 1 || height < 1 || header[8] !== 8 || header[9] !== 6 || header[12] !== 0) {
  throw new Error('Expected an 8-bit RGBA, non-interlaced RungeBot PNG.');
}
const packed = inflateSync(Buffer.concat(chunks.filter(({ type }) => type === 'IDAT').map(({ data }) => data)));
const pixels = Buffer.alloc(width * height * 4);
let cursor = 0;
for (let y = 0; y < height; y++) {
  const filter = packed[cursor++];
  for (let x = 0; x < width * 4; x++) {
    const i = y * width * 4 + x;
    const raw = packed[cursor++];
    const left = x >= 4 ? pixels[i - 4] : 0;
    const above = y ? pixels[i - width * 4] : 0;
    const upperLeft = y && x >= 4 ? pixels[i - width * 4 - 4] : 0;
    let predictor = 0;
    if (filter === 1) predictor = left;
    else if (filter === 2) predictor = above;
    else if (filter === 3) predictor = Math.floor((left + above) / 2);
    else if (filter === 4) {
      const p = left + above - upperLeft;
      const a = Math.abs(p - left), b = Math.abs(p - above), c = Math.abs(p - upperLeft);
      predictor = a <= b && a <= c ? left : b <= c ? above : upperLeft;
    } else if (filter !== 0) throw new Error(`Unsupported PNG filter ${filter}.`);
    pixels[i] = (raw + predictor) & 0xff;
  }
}

// Fit the original artwork, centered, into a canvas without cropping or stretching it: a box of `fit` pixels, by
// default the whole canvas (the Store's wide tile has the logo in a square in the middle).
const renderPng = (canvasWidth, canvasHeight, fit = Math.min(canvasWidth, canvasHeight)) => {
  const scale = fit / Math.max(width, height);
  const outputWidth = Math.round(width * scale), outputHeight = Math.round(height * scale);
  const offsetX = Math.floor((canvasWidth - outputWidth) / 2), offsetY = Math.floor((canvasHeight - outputHeight) / 2);
  const stride = canvasWidth * 4 + 1;
  const rows = Buffer.alloc(canvasHeight * stride);
  for (let y = 0; y < outputHeight; y++) for (let x = 0; x < outputWidth; x++) {
    const xStart = x / scale, xEnd = (x + 1) / scale;
    const yStart = y / scale, yEnd = (y + 1) / scale;
    let totalWeight = 0, alpha = 0, red = 0, green = 0, blue = 0;
    for (let sy = Math.floor(yStart); sy < Math.min(height, Math.ceil(yEnd)); sy++) {
      const wy = Math.min(yEnd, sy + 1) - Math.max(yStart, sy);
      for (let sx = Math.floor(xStart); sx < Math.min(width, Math.ceil(xEnd)); sx++) {
        const wx = Math.min(xEnd, sx + 1) - Math.max(xStart, sx);
        const weight = wx * wy;
        const sourceIndex = (sy * width + sx) * 4;
        const pixelAlpha = pixels[sourceIndex + 3] / 255;
        totalWeight += weight;
        alpha += pixelAlpha * weight;
        red += pixels[sourceIndex] * pixelAlpha * weight;
        green += pixels[sourceIndex + 1] * pixelAlpha * weight;
        blue += pixels[sourceIndex + 2] * pixelAlpha * weight;
      }
    }
    const target = (offsetY + y) * stride + 1 + (offsetX + x) * 4;
    if (totalWeight > 0 && alpha > 0) {
      rows[target] = Math.round(red / alpha);
      rows[target + 1] = Math.round(green / alpha);
      rows[target + 2] = Math.round(blue / alpha);
      rows[target + 3] = Math.round((alpha / totalWeight) * 255);
    }
  }
  const outputHeader = Buffer.from(header);
  outputHeader.writeUInt32BE(canvasWidth, 0);
  outputHeader.writeUInt32BE(canvasHeight, 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', outputHeader),
    pngChunk('IDAT', deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
};

const squarePng = renderPng(256, 256);

await writeFile(path.join(iconDir, '256x256.png'), squarePng);

// ICO with one 256px PNG image (the zero width/height bytes denote 256 in the ICO format).
const icoHeader = Buffer.alloc(22);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(1, 4);
icoHeader.writeUInt16LE(1, 10);
icoHeader.writeUInt16LE(32, 12);
icoHeader.writeUInt32LE(squarePng.length, 14);
icoHeader.writeUInt32LE(22, 18);
await writeFile(path.join(iconDir, 'rungebot.ico'), Buffer.concat([icoHeader, squarePng]));

// ICNS ic08 is the standard 256x256 PNG slot.
const icnsChunk = Buffer.concat([Buffer.from('ic08'), Buffer.alloc(4), squarePng]);
icnsChunk.writeUInt32BE(icnsChunk.length, 4);
const icnsHeader = Buffer.concat([Buffer.from('icns'), Buffer.alloc(4)]);
icnsHeader.writeUInt32BE(icnsChunk.length + icnsHeader.length, 4);
await writeFile(path.join(iconDir, 'rungebot.icns'), Buffer.concat([icnsHeader, icnsChunk]));
// The Microsoft Store package's logos (electron-builder reads build/icons/appx; without them it uses Electron's).
const appxDir = path.join(iconDir, 'appx');
await mkdir(appxDir, { recursive: true });
const appxLogos = {
  'StoreLogo.png': [50, 50],
  'Square44x44Logo.png': [44, 44],
  'Square150x150Logo.png': [150, 150, 120],
  'Wide310x150Logo.png': [310, 150, 120],
  'LargeTile.png': [310, 310, 248],
  'SmallTile.png': [71, 71, 56],
};
// The taskbar, Start, and the title bar show Square44x44Logo at these sizes. Without an "unplated" version Windows
// draws it on a plate of the accent color; these keep it transparent, as the installer's icon (makepri indexes them).
for (const size of [16, 24, 32, 48, 256]) {
  appxLogos[`Square44x44Logo.targetsize-${size}_altform-unplated.png`] = [size, size];
  appxLogos[`Square44x44Logo.targetsize-${size}_altform-lightunplated.png`] = [size, size];
}
for (const [name, [canvasWidth, canvasHeight, fit]] of Object.entries(appxLogos)) {
  await writeFile(path.join(appxDir, name), renderPng(canvasWidth, canvasHeight, fit));
}
console.log(`Prepared installer icons in ${path.relative(root, iconDir)}.`);
