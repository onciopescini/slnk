import { deflateSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function parseColor(value, fallback) {
  if (Array.isArray(value)) return value.slice(0, 3);
  const match = String(value ?? '').match(/^#?([0-9a-f]{6})$/i);
  if (!match) return fallback;
  const hex = parseInt(match[1], 16);
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

export function encodePng(width, height, rgbRows) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(height * (width * 3 + 1));
  let offset = 0;
  for (let row = 0; row < height; row += 1) {
    raw[offset++] = 0;
    rgbRows[row].copy(raw, offset);
    offset += width * 3;
  }
  const pixels = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

export function qrPng(qr, options = {}) {
  const scale = Math.max(1, Math.min(24, Number(options.scale) || 8));
  const margin = options.margin ?? 4;
  const dark = parseColor(options.dark, [11, 15, 12]);
  const light = parseColor(options.light, [255, 255, 255]);
  const dimension = (qr.size + margin * 2) * scale;
  const rows = [];
  const lightPixel = Buffer.from(light);
  for (let pixelRow = 0; pixelRow < dimension; pixelRow += 1) {
    const moduleRow = Math.floor(pixelRow / scale) - margin;
    const row = Buffer.alloc(dimension * 3);
    for (let pixelCol = 0; pixelCol < dimension; pixelCol += 1) {
      const moduleCol = Math.floor(pixelCol / scale) - margin;
      const isDark = moduleRow >= 0 && moduleCol >= 0 && moduleRow < qr.size && moduleCol < qr.size
        && qr.modules[moduleRow][moduleCol];
      (isDark ? Buffer.from(dark) : lightPixel).copy(row, pixelCol * 3);
    }
    rows.push(row);
  }
  return encodePng(dimension, dimension, rows);
}
