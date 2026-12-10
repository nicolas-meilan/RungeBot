// Creates the platform icon containers from the panel's transparent 256px logo without image tooling.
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

const source = await readFile(path.join(root, 'apps', 'web', 'public', 'logo.png'));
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
if (width !== 256 || height !== 255 || header[8] !== 8 || header[9] !== 6 || header[12] !== 0) {
  throw new Error('Expected a 256x255, 8-bit RGBA, non-interlaced panel logo.');
}
const pixels = inflateSync(Buffer.concat(chunks.filter(({ type }) => type === 'IDAT').map(({ data }) => data)));
// Add a transparent bottom row so the installer icons are square, preserving the source pixels exactly.
const squarePixels = Buffer.concat([pixels, Buffer.alloc(width * 4 + 1)]);
header.writeUInt32BE(256, 4);
const squarePng = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', header),
  pngChunk('IDAT', deflateSync(squarePixels)),
  pngChunk('IEND', Buffer.alloc(0)),
]);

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
console.log(`Prepared installer icons in ${path.relative(root, iconDir)}.`);
