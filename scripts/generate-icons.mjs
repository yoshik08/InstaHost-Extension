// Generates public/icon/<size>.png without dependencies.
// Mark: an indigo rounded tile with two white slider tracks and knobs
// ("customize"), deliberately unlike Instagram's own logo.
// Run with: npm run icons
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const SIZES = [16, 32, 48, 96, 128];
const TILE = [75, 68, 214]; // --ih-accent (light)
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icon');

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Signed distance functions in unit space (0..1).
function roundedRect(x, y, half, radius) {
  const qx = Math.abs(x - 0.5) - (half - radius);
  const qy = Math.abs(y - 0.5) - (half - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return outside + Math.min(Math.max(qx, qy), 0) - radius;
}

function capsule(x, y, ax, bx, cy, r) {
  const px = Math.min(Math.max(x, ax), bx);
  return Math.hypot(x - px, y - cy) - r;
}

function circle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) - r;
}

function coverage(distance, pixel) {
  return Math.min(Math.max(0.5 - distance / pixel, 0), 1);
}

function render(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const pixel = 1 / size;
  const samples = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let tileA = 0;
      let whiteA = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (px + (sx + 0.5) / samples) / size;
          const y = (py + (sy + 0.5) / samples) / size;
          const tile = coverage(roundedRect(x, y, 0.5, 0.22), pixel);
          const track = size <= 16 ? 0.055 : 0.042;
          const knob = size <= 16 ? 0.12 : 0.105;
          const glyph = Math.max(
            coverage(capsule(x, y, 0.24, 0.76, 0.36, track), pixel) * 0.7,
            coverage(capsule(x, y, 0.24, 0.76, 0.64, track), pixel) * 0.7,
            coverage(circle(x, y, 0.38, 0.36, knob), pixel),
            coverage(circle(x, y, 0.62, 0.64, knob), pixel),
          );
          tileA += tile;
          whiteA += Math.min(glyph, tile);
        }
      }
      tileA /= samples * samples;
      whiteA /= samples * samples;
      const i = (py * size + px) * 4;
      const mix = tileA > 0 ? whiteA / tileA : 0;
      rgba[i] = Math.round(TILE[0] + (255 - TILE[0]) * mix);
      rgba[i + 1] = Math.round(TILE[1] + (255 - TILE[1]) * mix);
      rgba[i + 2] = Math.round(TILE[2] + (255 - TILE[2]) * mix);
      rgba[i + 3] = Math.round(tileA * 255);
    }
  }
  return encodePng(size, rgba);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  writeFileSync(join(OUT_DIR, `${size}.png`), render(size));
  console.log(`wrote public/icon/${size}.png`);
}
