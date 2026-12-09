// Чистая основа d2faketest: стираем вшитую медаль и ник. Фон здесь — вертикальный градиент,
// поэтому каждый столбец внутри области тянем по вертикали от чистого пикселя сверху к чистому снизу.
const fs = require('fs');
const zlib = require('zlib');

const SRC = process.argv[2];
const OUT = process.argv[3];

const buf = fs.readFileSync(SRC);
let pos = 8;
let width = 0;
let height = 0;
let colorType = 0;
const chunks = [];

while (pos + 8 <= buf.length) {
  const length = buf.readUInt32BE(pos);
  const type = buf.toString('ascii', pos + 4, pos + 8);
  const data = buf.slice(pos + 8, pos + 8 + length);
  if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); colorType = data[9]; }
  else if (type === 'IDAT') chunks.push(data);
  else if (type === 'IEND') break;
  pos += 12 + length;
}

const channels = colorType === 6 ? 4 : 3;
const stride = width * channels;
const raw = zlib.inflateSync(Buffer.concat(chunks));
const pixels = Buffer.alloc(height * stride);
let offset = 0;

for (let y = 0; y < height; y++) {
  const filter = raw[offset++];
  const row = raw.slice(offset, offset + stride);
  offset += stride;
  const prev = y > 0 ? pixels.slice((y - 1) * stride, y * stride) : Buffer.alloc(stride);
  const cur = pixels.slice(y * stride, (y + 1) * stride);

  for (let x = 0; x < stride; x++) {
    const a = x >= channels ? cur[x - channels] : 0;
    const b = prev[x];
    const c = x >= channels ? prev[x - channels] : 0;
    let v = row[x];
    if (filter === 1) v += a;
    else if (filter === 2) v += b;
    else if (filter === 3) v += (a + b) >> 1;
    else if (filter === 4) {
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      v += pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
    }
    cur[x] = v & 0xff;
  }
}

const px = (x, y, c) => pixels[y * stride + x * channels + c];

// Области вшитых элементов. Медаль и ник не пересекаются ни с текстом, ни с линией-разделителем.
const RECTS = [
  { name: 'медаль', x0: 402, y0: 121, x1: 495, y1: 211, top: 118, bottom: 214 },
  { name: 'ник', x0: 496, y0: 138, x1: 600, y1: 182, top: 135, bottom: 185 },
  { name: 'friend id', x0: 700, y0: 184, x1: 790, y1: 202, top: 181, bottom: 205 }
];

for (const r of RECTS) {
  const top = r.top;
  const bottom = r.bottom;

  for (let x = r.x0; x <= r.x1; x++) {
    for (let y = r.y0; y <= r.y1; y++) {
      const t = (y - top) / (bottom - top);

      for (let c = 0; c < channels; c++) {
        pixels[y * stride + x * channels + c] = Math.round(px(x, top, c) * (1 - t) + px(x, bottom, c) * t);
      }
    }
  }

  console.log(`${r.name}: стёрто ${r.x1 - r.x0 + 1}x${r.y1 - r.y0 + 1}`);
}

function crc32(data) {
  const table = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(width, 0);
ihdr.writeUInt32BE(height, 4);
ihdr[8] = 8;
ihdr[9] = colorType;

const rawOut = Buffer.alloc(height * (stride + 1));
for (let y = 0; y < height; y++) {
  rawOut[y * (stride + 1)] = 0;
  pixels.copy(rawOut, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(rawOut, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);

fs.writeFileSync(OUT, png);
console.log(`готово: ${OUT}, ${(png.length / 1024).toFixed(0)} КБ`);
