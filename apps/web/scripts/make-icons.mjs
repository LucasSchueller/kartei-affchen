// Generates the placeholder PNG icons (flat monkey face, own artwork) without dependencies.
// Usage: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};

// Shapes on a 512 grid, drawn back to front (same artwork as public/favicon.svg).
const BG = [0xb4, 0x53, 0x09];
const shapes = [
  ['c', 110, 250, 56, [0x78, 0x35, 0x0f]],
  ['c', 402, 250, 56, [0x78, 0x35, 0x0f]],
  ['c', 256, 270, 150, [0x92, 0x40, 0x0e]],
  ['e', 256, 320, 96, 76, [0xfd, 0xe6, 0x8a]],
  ['c', 210, 240, 20, [0xff, 0xfb, 0xeb]],
  ['c', 302, 240, 20, [0xff, 0xfb, 0xeb]],
  ['c', 210, 244, 9, [0x45, 0x1a, 0x03]],
  ['c', 302, 244, 9, [0x45, 0x1a, 0x03]],
];

function png(size) {
  const stride = size * 3 + 1;
  const raw = Buffer.alloc(size * stride);
  const scale = 512 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) * scale;
      const py = (y + 0.5) * scale;
      let colour = BG;
      for (const s of shapes) {
        if (s[0] === 'c') {
          if ((px - s[1]) ** 2 + (py - s[2]) ** 2 <= s[3] ** 2) colour = s[4];
        } else if (((px - s[1]) / s[3]) ** 2 + ((py - s[2]) / s[4]) ** 2 <= 1) colour = s[5];
      }
      raw.set(colour, y * stride + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [192, 512]) {
  writeFileSync(new URL(`../public/icon-${size}.png`, import.meta.url), png(size));
}
