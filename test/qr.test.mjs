import test from 'node:test';
import assert from 'node:assert/strict';
import { capacity, encodeQr, qrSvg } from '../lib/qr.mjs';
import { qrPng, encodePng } from '../lib/png.mjs';

const URL = 'https://slnk.example/abc1234';

test('encodes a URL in a small version', () => {
  const qr = encodeQr(URL, { ecc: 'M' });
  assert.equal(qr.size, 21 + (qr.version - 1) * 4);
  assert.ok(qr.version >= 2);
  assert.ok(qr.mask >= 0 && qr.mask <= 7);
  assert.equal(qr.modules.length, qr.size);
  assert.ok(qr.modules.every((row) => row.length === qr.size && row.every((cell) => typeof cell === 'boolean')));
});

test('grows the version as payload grows', () => {
  const small = encodeQr('hello', { ecc: 'M' });
  const big = encodeQr('x'.repeat(150), { ecc: 'M' });
  assert.ok(big.version > small.version);
});

test('respects capacity limits per version and level', () => {
  for (let version = 1; version <= 10; version += 1) {
    const limit = capacity(version, 'M');
    const qr = encodeQr('a'.repeat(limit), { ecc: 'M', version });
    assert.equal(qr.version, version);
    assert.throws(() => encodeQr('a'.repeat(limit + 1), { ecc: 'M', version }));
  }
  assert.throws(() => encodeQr('a'.repeat(214), { ecc: 'M' }));
});

test('renders function patterns', () => {
  const qr = encodeQr(URL, { ecc: 'M', version: 4 });
  const { modules, size } = qr;
  const finder = (ox, oy) => {
    for (let y = 0; y < 7; y += 1) {
      for (let x = 0; x < 7; x += 1) {
        const expected = Math.max(Math.abs(x - 3), Math.abs(y - 3)) !== 2;
        assert.equal(modules[oy + y][ox + x], expected);
      }
    }
  };
  finder(0, 0);
  finder(size - 7, 0);
  finder(0, size - 7);
  assert.equal(modules[size - 8][8], true);
  for (let x = 8; x < 16; x += 1) {
    assert.equal(modules[6][x], x % 2 === 0);
  }
});

test('honours forced masks and levels', () => {
  for (const ecc of ['L', 'M', 'Q', 'H']) {
    for (const mask of [0, 3, 7]) {
      const qr = encodeQr(URL, { ecc, mask, version: 4 });
      assert.equal(qr.mask, mask);
      assert.equal(qr.ecc, ecc);
    }
  }
});

test('handles unicode payloads', () => {
  const text = 'https://example.com/caffè/☕?q=àèìòù';
  const qr = encodeQr(text, { ecc: 'Q' });
  assert.ok(qr.version > 1);
  assert.equal(qr.text, text);
});

test('renders compact svg', () => {
  const qr = encodeQr(URL);
  const svg = qrSvg(qr, { margin: 4, size: 320 });
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(svg, /viewBox="0 0 \d+ \d+"/);
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.match(svg, /<path d="M/);
  assert.ok(svg.length < 12000);
});

test('renders a valid png header', () => {
  const qr = encodeQr(URL, { ecc: 'M' });
  const png = qrPng(qr, { scale: 4, margin: 4 });
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const expected = (qr.size + 8) * 4;
  assert.equal(width, expected);
  assert.equal(height, expected);
  assert.equal(png.readUInt8(24), 8);
  assert.equal(png.readUInt8(25), 2);
});

test('png encoder rejects nothing and produces chunks', () => {
  const rows = [Buffer.from([255, 0, 0]), Buffer.from([0, 255, 0])];
  const png = encodePng(1, 2, rows);
  const text = png.toString('latin1');
  assert.ok(text.includes('IHDR'));
  assert.ok(text.includes('IDAT'));
  assert.ok(text.includes('IEND'));
});
