/* ==========================================================================
   图标资产生成脚本（零依赖，纯 Node）
   生成：icons/logo.svg、icons/icon-16/32/48/128.png 与根目录 logo.png（128px）
   用法：node scripts/gen-icons.mjs
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const iconsDir = path.join(root, 'icons');
fs.mkdirSync(iconsDir, { recursive: true });

// 品牌渐变（indigo-500 -> purple-500）与闪电多边形（24x24 坐标系）
const GRAD_A = [99, 102, 241];
const GRAD_B = [168, 85, 247];
const BOLT = [
  [13, 2], [4, 14], [11, 14], [9, 22], [20, 10], [13, 10]
];

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function insideRoundedRect(x, y, inset, radius) {
  if (x < inset || y < inset || x > 1 - inset || y > 1 - inset) return false;
  const r = radius;
  const x0 = inset, y0 = inset, x1 = 1 - inset, y1 = 1 - inset;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx, dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function insidePolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function renderIcon(size) {
  const ss = 4;
  const S = size * ss;
  const inset = 0.035;
  const radius = 0.22;
  const boltScale = (size * 0.62) / 24;
  const boltPts = BOLT.map(([x, y]) => {
    const ux = 0.5 + ((x - 12) * boltScale) / size;
    const uy = 0.5 + ((y - 12) * boltScale) / size;
    return [ux, uy];
  });

  const acc = new Float64Array(size * size * 4);
  for (let sy = 0; sy < S; sy++) {
    for (let sx = 0; sx < S; sx++) {
      const x = (sx + 0.5) / S;
      const y = (sy + 0.5) / S;
      if (!insideRoundedRect(x, y, inset, radius)) continue;
      let r, g, b;
      const t = Math.min(1, Math.max(0, (x + y) / 2));
      if (insidePolygon(x, y, boltPts)) {
        r = 255; g = 255; b = 255;
      } else {
        r = Math.round(GRAD_A[0] + (GRAD_B[0] - GRAD_A[0]) * t);
        g = Math.round(GRAD_A[1] + (GRAD_B[1] - GRAD_A[1]) * t);
        b = Math.round(GRAD_A[2] + (GRAD_B[2] - GRAD_A[2]) * t);
      }
      const px = Math.floor(sx / ss), py = Math.floor(sy / ss);
      const idx = (py * size + px) * 4;
      acc[idx] += r; acc[idx + 1] += g; acc[idx + 2] += b; acc[idx + 3] += 255;
    }
  }

  const out = Buffer.alloc(size * size * 4);
  const total = ss * ss;
  for (let i = 0; i < size * size; i++) {
    const a = acc[i * 4 + 3] / total;
    out[i * 4 + 3] = Math.round(a);
    if (a > 0) {
      out[i * 4] = Math.round((acc[i * 4] / total) * (255 / a));
      out[i * 4 + 1] = Math.round((acc[i * 4 + 1] / total) * (255 / a));
      out[i * 4 + 2] = Math.round((acc[i * 4 + 2] / total) * (255 / a));
    }
  }
  return out;
}

for (const size of [16, 32, 48, 128]) {
  const png = encodePng(size, size, renderIcon(size));
  fs.writeFileSync(path.join(iconsDir, `icon-${size}.png`), png);
  console.log(`icons/icon-${size}.png`, png.length, 'bytes');
}
fs.writeFileSync(path.join(root, 'logo.png'), fs.readFileSync(path.join(iconsDir, 'icon-128.png')));

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6366f1"/>
      <stop offset="1" stop-color="#a855f7"/>
    </linearGradient>
  </defs>
  <rect x="4.5" y="4.5" width="119" height="119" rx="28" fill="url(#g)"/>
  <polygon points="69.3,15.9 27.7,75.5 61.5,75.5 53.3,112.1 100.3,53.5 68.2,53.5" fill="#ffffff"/>
</svg>
`;
fs.writeFileSync(path.join(iconsDir, 'logo.svg'), svg);
console.log('icons/logo.svg written; logo.png updated (128px)');
