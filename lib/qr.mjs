const LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 };

const BLOCKS = {
  1: { L: [7, 1, 19], M: [10, 1, 16], Q: [13, 1, 13], H: [17, 1, 9] },
  2: { L: [10, 1, 34], M: [16, 1, 28], Q: [22, 1, 22], H: [28, 1, 16] },
  3: { L: [15, 1, 55], M: [26, 1, 44], Q: [18, 2, 17], H: [22, 2, 13] },
  4: { L: [20, 1, 80], M: [18, 2, 32], Q: [26, 2, 24], H: [16, 4, 9] },
  5: { L: [26, 1, 108], M: [24, 2, 43], Q: [18, 2, 15, 2], H: [22, 2, 11, 2] },
  6: { L: [18, 2, 68], M: [16, 4, 27], Q: [24, 4, 19], H: [28, 4, 15] },
  7: { L: [20, 2, 78], M: [18, 4, 31], Q: [18, 2, 14, 4], H: [26, 4, 13, 1] },
  8: { L: [24, 2, 97], M: [22, 2, 38, 2], Q: [22, 4, 18, 2], H: [26, 4, 14, 2] },
  9: { L: [30, 2, 116], M: [22, 3, 36, 2], Q: [20, 4, 16, 4], H: [24, 4, 12, 4] },
  10: { L: [18, 2, 68, 2], M: [26, 4, 43, 1], Q: [24, 6, 19, 2], H: [28, 6, 15, 2] }
};

const ALIGNMENT = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
  7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
};

const MAX_VERSION = 10;

function buildBlocks(version, level) {
  const entry = BLOCKS[version][level];
  const [ec, n1, d1, n2 = 0] = entry;
  const blocks = [];
  for (let i = 0; i < n1; i += 1) blocks.push({ dataLength: d1 });
  for (let i = 0; i < n2; i += 1) blocks.push({ dataLength: d1 + 1 });
  return { ec, blocks };
}

function dataCodewords(version, level) {
  const { blocks } = buildBlocks(version, level);
  return blocks.reduce((sum, block) => sum + block.dataLength, 0);
}

function countBits(version) {
  return version <= 9 ? 8 : 16;
}

export function capacity(version, level) {
  const bits = dataCodewords(version, level) * 8 - 4 - countBits(version);
  return Math.max(0, Math.floor(bits / 8));
}

function gfTables() {
  const exp = new Uint8Array(512);
  const log = new Uint8Array(256);
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    exp[i] = value;
    log[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) exp[i] = exp[i - 255];
  return { exp, log };
}

const GF = gfTables();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF.exp[GF.log[a] + GF.log[b]];
}

function generatorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF.exp[i]);
    }
    poly = next;
  }
  return poly;
}

function reedSolomon(data, ecLength) {
  const gen = generatorPoly(ecLength);
  const remainder = new Uint8Array(ecLength);
  for (const byte of data) {
    const factor = byte ^ remainder[0];
    remainder.copyWithin(0, 1);
    remainder[ecLength - 1] = 0;
    if (factor !== 0) {
      for (let i = 0; i < ecLength; i += 1) {
        remainder[i] ^= gfMul(gen[i + 1], factor);
      }
    }
  }
  return remainder;
}

class BitBuffer {
  constructor() {
    this.bits = [];
  }

  put(value, length) {
    for (let i = length - 1; i >= 0; i -= 1) this.bits.push((value >>> i) & 1);
  }

  putBytes(bytes) {
    for (const byte of bytes) this.put(byte, 8);
  }

  get length() {
    return this.bits.length;
  }
}

function encodeData(bytes, version, level) {
  const capacityBits = dataCodewords(version, level) * 8;
  const buffer = new BitBuffer();
  buffer.put(0b0100, 4);
  buffer.put(bytes.length, countBits(version));
  buffer.putBytes(bytes);
  const terminator = Math.min(4, capacityBits - buffer.length);
  buffer.put(0, Math.max(0, terminator));
  while (buffer.length % 8 !== 0) buffer.bits.push(0);
  const pad = [0xec, 0x11];
  for (let i = 0; buffer.length < capacityBits; i += 1) buffer.put(pad[i % 2], 8);
  const codewords = new Uint8Array(capacityBits / 8);
  for (let i = 0; i < buffer.length; i += 1) {
    codewords[i >> 3] |= buffer.bits[i] << (7 - (i & 7));
  }
  return codewords;
}

function interleave(data, version, level) {
  const { ec, blocks } = buildBlocks(version, level);
  let offset = 0;
  const dataBlocks = [];
  const ecBlocks = [];
  for (const block of blocks) {
    const chunk = data.slice(offset, offset + block.dataLength);
    offset += block.dataLength;
    dataBlocks.push(chunk);
    ecBlocks.push(reedSolomon(chunk, ec));
  }
  const out = [];
  const maxData = Math.max(...dataBlocks.map((block) => block.length));
  for (let i = 0; i < maxData; i += 1) {
    for (const block of dataBlocks) if (i < block.length) out.push(block[i]);
  }
  for (let i = 0; i < ec; i += 1) {
    for (const block of ecBlocks) out.push(block[i]);
  }
  return Uint8Array.from(out);
}

function bchFormat(data) {
  let value = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((value >>> i) & 1) value ^= 0x537 << (i - 10);
  }
  return ((data << 10) | value) ^ 0x5412;
}

function bchVersion(version) {
  let value = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((value >>> i) & 1) value ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | value;
}

function blank(size) {
  return Array.from({ length: size }, () => new Array(size).fill(false));
}

function drawFinder(modules, reserved, ox, oy, size) {
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const x = ox + dx;
      const y = oy + dy;
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const dist = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      modules[y][x] = dist <= 3 && dist !== 2;
      reserved[y][x] = true;
    }
  }
}

function drawAlignment(modules, reserved, cx, cy, size) {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      modules[y][x] = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
      reserved[y][x] = true;
    }
  }
}

function buildFunctionPatterns(version) {
  const size = 21 + (version - 1) * 4;
  const modules = blank(size);
  const reserved = blank(size);

  drawFinder(modules, reserved, 0, 0, size);
  drawFinder(modules, reserved, size - 7, 0, size);
  drawFinder(modules, reserved, 0, size - 7, size);

  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    if (!reserved[6][i]) {
      modules[6][i] = dark;
      reserved[6][i] = true;
    }
    if (!reserved[i][6]) {
      modules[i][6] = dark;
      reserved[i][6] = true;
    }
  }

  const positions = ALIGNMENT[version];
  for (let i = 0; i < positions.length; i += 1) {
    for (let j = 0; j < positions.length; j += 1) {
      const last = positions.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      drawAlignment(modules, reserved, positions[j], positions[i], size);
    }
  }

  modules[size - 8][8] = true;
  reserved[size - 8][8] = true;

  for (let i = 0; i <= 8; i += 1) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  if (version >= 7) {
    for (let i = 0; i < 18; i += 1) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      reserved[b][a] = true;
      reserved[a][b] = true;
    }
  }

  return { size, modules, reserved };
}

function placeData(modules, reserved, codewords, size) {
  let bitIndex = 0;
  let upward = true;
  for (let column = size - 1; column > 0; column -= 2) {
    let col = column;
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset += 1) {
        const x = col - offset;
        if (reserved[row][x]) continue;
        const byte = codewords[bitIndex >> 3] ?? 0;
        const bit = bitIndex < codewords.length * 8 ? (byte >> (7 - (bitIndex & 7))) & 1 : 0;
        modules[row][x] = Boolean(bit);
        bitIndex += 1;
      }
    }
    upward = !upward;
  }
}

function maskBit(mask, row, col) {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function applyMask(modules, reserved, mask, size) {
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (!reserved[row][col] && maskBit(mask, row, col)) {
        modules[row][col] = !modules[row][col];
      }
    }
  }
}

function penalty(modules, size) {
  let score = 0;
  const runs = (getter) => {
    for (let outer = 0; outer < size; outer += 1) {
      let runColor = getter(outer, 0);
      let runLength = 1;
      for (let inner = 1; inner < size; inner += 1) {
        const color = getter(outer, inner);
        if (color === runColor) {
          runLength += 1;
        } else {
          if (runLength >= 5) score += 3 + (runLength - 5);
          runColor = color;
          runLength = 1;
        }
      }
      if (runLength >= 5) score += 3 + (runLength - 5);
    }
  };
  runs((row, col) => modules[row][col]);
  runs((col, row) => modules[row][col]);

  for (let row = 0; row < size - 1; row += 1) {
    for (let col = 0; col < size - 1; col += 1) {
      const color = modules[row][col];
      if (color === modules[row][col + 1] && color === modules[row + 1][col] && color === modules[row + 1][col + 1]) {
        score += 3;
      }
    }
  }

  const patternA = [true, false, true, true, true, false, true, false, false, false, false];
  const patternB = [false, false, false, false, true, false, true, true, true, false, true];
  const scan = (getter) => {
    for (let outer = 0; outer < size; outer += 1) {
      for (let inner = 0; inner <= size - 11; inner += 1) {
        let matchA = true;
        let matchB = true;
        for (let k = 0; k < 11; k += 1) {
          const value = getter(outer, inner + k);
          if (value !== patternA[k]) matchA = false;
          if (value !== patternB[k]) matchB = false;
          if (!matchA && !matchB) break;
        }
        if (matchA || matchB) score += 40;
      }
    }
  };
  scan((row, col) => modules[row][col]);
  scan((col, row) => modules[row][col]);

  let dark = 0;
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) if (modules[row][col]) dark += 1;
  }
  const total = size * size;
  const percent = (dark * 100) / total;
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

function drawFormat(modules, size, level, mask) {
  const bits = bchFormat((LEVEL_BITS[level] << 3) | mask);
  const get = (index) => ((bits >> index) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) modules[i][8] = get(i);
  modules[7][8] = get(6);
  modules[8][8] = get(7);
  modules[8][7] = get(8);
  for (let i = 9; i < 15; i += 1) modules[8][14 - i] = get(i);
  for (let i = 0; i < 8; i += 1) modules[8][size - 1 - i] = get(i);
  for (let i = 8; i < 15; i += 1) modules[size - 15 + i][8] = get(i);
  modules[size - 8][8] = true;
}

function drawVersion(modules, size, version) {
  if (version < 7) return;
  const bits = bchVersion(version);
  for (let i = 0; i < 18; i += 1) {
    const bit = ((bits >> i) & 1) === 1;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    modules[b][a] = bit;
    modules[a][b] = bit;
  }
}

export function encodeQr(text, options = {}) {
  const level = String(options.ecc ?? 'M').toUpperCase();
  if (!(level in LEVEL_BITS)) throw new Error(`Unsupported ECC level: ${level}`);
  const bytes = Buffer.from(String(text), 'utf8');
  let version = options.version ?? 0;
  if (version) {
    if (!BLOCKS[version]) throw new Error(`Unsupported QR version: ${version}`);
    if (bytes.length > capacity(version, level)) throw new Error('Payload too long for requested version');
  } else {
    for (let candidate = 1; candidate <= MAX_VERSION; candidate += 1) {
      if (bytes.length <= capacity(candidate, level)) {
        version = candidate;
        break;
      }
    }
    if (!version) throw new Error(`Payload too long (max ${capacity(MAX_VERSION, level)} bytes at ECC ${level})`);
  }

  const { size, modules, reserved } = buildFunctionPatterns(version);
  const data = encodeData(bytes, version, level);
  const codewords = interleave(data, version, level);
  placeData(modules, reserved, codewords, size);
  drawVersion(modules, size, version);

  const forcedMask = options.mask === undefined ? null : Number(options.mask);
  if (forcedMask !== null && (!Number.isInteger(forcedMask) || forcedMask < 0 || forcedMask > 7)) {
    throw new Error('Mask must be an integer from 0 to 7');
  }
  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = modules.map((row) => row.slice());
    applyMask(candidate, reserved, mask, size);
    drawFormat(candidate, size, level, mask);
    if (forcedMask !== null) {
      if (mask === forcedMask) {
        bestMask = mask;
        bestModules = candidate;
      }
      continue;
    }
    const score = penalty(candidate, size);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return { version, ecc: level, mask: bestMask, size, modules: bestModules, text: String(text) };
}

export function qrSvg(qr, options = {}) {
  const margin = options.margin ?? 4;
  const dimension = qr.size + margin * 2;
  const dark = options.dark ?? '#0b0f0c';
  const light = options.light ?? '#ffffff';
  const paths = [];
  for (let row = 0; row < qr.size; row += 1) {
    let col = 0;
    while (col < qr.size) {
      if (!qr.modules[row][col]) {
        col += 1;
        continue;
      }
      let width = 1;
      while (col + width < qr.size && qr.modules[row][col + width]) width += 1;
      paths.push(`M${col + margin} ${row + margin}h${width}v1h-${width}z`);
      col += width;
    }
  }
  const background = light ? `<rect width="${dimension}" height="${dimension}" fill="${light}"/>` : '';
  const sizeAttr = options.size ? ` width="${options.size}" height="${options.size}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dimension} ${dimension}"${sizeAttr} shape-rendering="crispEdges" role="img" aria-label="QR code">${background}<path d="${paths.join('')}" fill="${dark}"/></svg>`;
}
