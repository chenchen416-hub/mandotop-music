import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve('public/icons');
fs.mkdirSync(outDir, { recursive: true });

// Write crisp SVG favicon
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FF2D55"/>
      <stop offset="52%" stop-color="#D92662"/>
      <stop offset="100%" stop-color="#4A154B"/>
    </linearGradient>
    <radialGradient id="glow" cx="30%" cy="22%" r="65%">
      <stop offset="0%" stop-color="#FF9A8B" stop-opacity="0.65"/>
      <stop offset="100%" stop-color="#FF2D55" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <rect width="512" height="512" rx="112" fill="url(#glow)"/>
  <g fill="#FFFFFF">
    <path d="M214 342c0 28-26 50-58 50s-58-22-58-50 26-50 58-50c12 0 24 3 34 9V162c0-10 7-19 17-21l158-32c14-3 27 8 27 22v173c0 28-26 50-58 50s-58-22-58-50 26-50 58-50c12 0 24 3 34 9V174l-134 27v141z"/>
  </g>
</svg>`;
fs.writeFileSync(path.join(outDir, 'favicon.svg'), svg, 'utf8');

// Pure-Node PNG encoder for iOS apple-touch-icon & PWA manifest icons
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([lenBuf, body, crcBuf]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function noteAlpha(nx, ny) {
  // Coordinates normalized in [0, 1]
  // Left note head (tilted ellipse)
  const dx1 = (nx - 0.34) * 1.05;
  const dy1 = (ny - 0.69) * 1.32;
  const e1 = Math.hypot(dx1 * 0.94 - dy1 * 0.34, dx1 * 0.34 + dy1 * 0.94);

  // Right note head
  const dx2 = (nx - 0.68) * 1.05;
  const dy2 = (ny - 0.62) * 1.32;
  const e2 = Math.hypot(dx2 * 0.94 - dy2 * 0.34, dx2 * 0.34 + dy2 * 0.94);

  // Left stem
  const s1 = distToSegment(nx, ny, 0.425, 0.68, 0.425, 0.30);
  // Right stem
  const s2 = distToSegment(nx, ny, 0.765, 0.61, 0.765, 0.23);
  // Top beam connecting the two stems (thick bar)
  const b1 = distToSegment(nx, ny, 0.425, 0.305, 0.765, 0.235);
  const b2 = distToSegment(nx, ny, 0.425, 0.345, 0.765, 0.275);

  const sdf = Math.min(
    e1 - 0.115,
    e2 - 0.115,
    s1 - 0.032,
    s2 - 0.032,
    b1 - 0.044,
    b2 - 0.032,
  );
  // Smooth anti-aliasing
  const aa = 0.008;
  return Math.max(0, Math.min(1, 0.5 - sdf / aa));
}

function generateIconPng(size, filename) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    const ny = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      // Rich Apple Music crimson-to-plum gradient
      const t = Math.min(1, Math.max(0, nx * 0.55 + ny * 0.65));
      let r = 255 * (1 - t) + 74 * t;
      let g = 45 * (1 - t) + 21 * t;
      let b = 85 * (1 - t) + 75 * t;

      // Soft warm highlight top-left
      const glowD = Math.hypot(nx - 0.28, ny - 0.2);
      const glow = Math.max(0, 1 - glowD / 0.72) ** 2 * 0.42;
      r = Math.min(255, r + (255 - r) * glow);
      g = Math.min(255, g + (170 - g) * glow);
      b = Math.min(255, b + (155 - b) * glow);

      // Subtle vinyl ring decoration
      const ringD = Math.abs(Math.hypot(nx - 0.5, ny - 0.5) - 0.41);
      const ringA = Math.max(0, 1 - ringD / 0.009) * 0.14;
      r = r * (1 - ringA) + 255 * ringA;
      g = g * (1 - ringA) + 255 * ringA;
      b = b * (1 - ringA) + 255 * ringA;

      // Musical double-eighth note silhouette
      const a = noteAlpha(nx, ny);
      r = r * (1 - a) + 255 * a;
      g = g * (1 - a) + 255 * a;
      b = b * (1 - a) + 255 * a;

      const idx = rowStart + 1 + x * 4;
      raw[idx] = Math.round(r);
      raw[idx + 1] = Math.round(g);
      raw[idx + 2] = Math.round(b);
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(path.join(outDir, filename), png);
}

generateIconPng(180, 'apple-touch-icon.png');
generateIconPng(192, 'icon-192.png');
generateIconPng(512, 'icon-512.png');
console.log('Generated PNG & SVG icons in public/icons');
