import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

// ---------- Minimal PNG encoder ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(
    crc32(Buffer.concat([typeBuffer, data])),
    0,
  );
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- Artwork ----------

function mix(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function inRoundedRect(x, y, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(x - cx) - (halfW - radius);
  const dy = Math.abs(y - cy) - (halfH - radius);
  if (dx <= 0 && dy <= 0) return true;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return ox * ox + oy * oy <= radius * radius;
}

function inHeart(x, y) {
  const hx = (x - 0.5) / 0.161;
  const hy = (y - 0.487) / 0.161;
  const left = (hx + 0.46) ** 2 + (hy + 0.27) ** 2 <= 0.53 ** 2;
  const right = (hx - 0.46) ** 2 + (hy + 0.27) ** 2 <= 0.53 ** 2;
  const triangle =
    hy >= -0.12 &&
    hy <= 0.96 &&
    Math.abs(hx) <= 0.99 * (1 - (hy + 0.12) / 1.08);
  return left || right || triangle;
}

function sample(x, y, contentScale, withBackground) {
  // Background felt
  let color = [6, 56, 35];
  if (withBackground) {
    const dx = (x - 0.5) * 1.06;
    const dy = (y - 0.42) * 1.06;
    const distance = Math.min(1, Math.hypot(dx, dy) / 0.72);
    color = mix([18, 122, 79], [5, 52, 31], distance);
  }

  const cx = 0.5 + (x - 0.5) / contentScale;
  const cy = 0.5 + (y - 0.5) / contentScale;

  // Card shadow
  if (
    inRoundedRect(cx, cy - 0.016, 0.5, 0.5, 0.295, 0.375, 0.055)
  ) {
    color = mix(color, [0, 0, 0], 0.35);
  }

  if (inRoundedRect(cx, cy, 0.5, 0.5, 0.29, 0.37, 0.055)) {
    color = [255, 253, 246];
    // Soft inner edge so the card reads on small sizes
    if (!inRoundedRect(cx, cy, 0.5, 0.5, 0.29 - 0.012, 0.37 - 0.012, 0.045)) {
      color = [232, 226, 210];
    }
    if (inHeart(cx, cy)) {
      color = [193, 18, 31];
    }
  }

  return color;
}

function render(size, contentScale, withBackground) {
  const ss = 4;
  const big = size * ss;
  const accum = new Float32Array(size * size * 3);
  const weight = 1 / (ss * ss);

  for (let by = 0; by < big; by++) {
    const ny = (by + 0.5) / big;
    const outY = Math.floor(by / ss);
    for (let bx = 0; bx < big; bx++) {
      const nx = (bx + 0.5) / big;
      const color = sample(nx, ny, contentScale, withBackground);
      const outX = Math.floor(bx / ss);
      const offset = (outY * size + outX) * 3;
      accum[offset] += color[0] * weight;
      accum[offset + 1] += color[1] * weight;
      accum[offset + 2] += color[2] * weight;
    }
  }

  const rgba = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    rgba[i * 4] = Math.round(accum[i * 3]);
    rgba[i * 4 + 1] = Math.round(accum[i * 3 + 1]);
    rgba[i * 4 + 2] = Math.round(accum[i * 3 + 2]);
    rgba[i * 4 + 3] = 255;
  }
  return encodePNG(size, size, rgba);
}

const targets = [
  [512, 1, true, 'icon-512.png'],
  [192, 1, true, 'icon-192.png'],
  [180, 1, true, 'apple-touch-icon.png'],
  [512, 0.72, true, 'icon-maskable-512.png'],
];

for (const [size, scale, background, name] of targets) {
  const png = render(size, scale, background);
  writeFileSync(resolve(outDir, name), png);
  console.log(`public/icons/${name} (${png.length} bytes)`);
}
