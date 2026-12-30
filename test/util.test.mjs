import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HttpError, csvEscape, hostFromReferrer, isValidSlug, normalizeUrl, parseCookies,
  parseExpiry, parseTags, randomSlug, toCsv
} from '../lib/util.mjs';

test('normalizeUrl adds protocol and normalizes', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl('  https://example.com/a?b=1  '), 'https://example.com/a?b=1');
  assert.equal(normalizeUrl('http://localhost:3000/x'), 'http://localhost:3000/x');
  assert.equal(normalizeUrl('HTTPS://EXAMPLE.COM/Path'), 'https://example.com/Path');
});

test('normalizeUrl rejects unsupported values', () => {
  assert.throws(() => normalizeUrl(''), HttpError);
  assert.throws(() => normalizeUrl('not a url'), HttpError);
  assert.throws(() => normalizeUrl('javascript:alert(1)'), HttpError);
  assert.throws(() => normalizeUrl('ftp://example.com/x'), HttpError);
  assert.throws(() => normalizeUrl('https://'), HttpError);
  assert.equal(normalizeUrl('http://localhost:3000/x'), 'http://localhost:3000/x');
  assert.throws(() => normalizeUrl(`https://example.com/${'a'.repeat(2100)}`), HttpError);
});

test('slug validation', () => {
  assert.ok(isValidSlug('launch'));
  assert.ok(isValidSlug('spring_2026-sale'));
  assert.ok(isValidSlug('A1'));
  assert.ok(!isValidSlug('a'));
  assert.ok(!isValidSlug('-leading'));
  assert.ok(!isValidSlug('two words'));
  assert.ok(!isValidSlug('sla/sh'));
  assert.ok(!isValidSlug('admin'));
  assert.ok(!isValidSlug('ADMIN'));
  assert.ok(!isValidSlug('login'));
  assert.ok(!isValidSlug(null));
  assert.match(randomSlug(), /^[a-z0-9]{7}$/);
});

test('tags are normalized and deduplicated', () => {
  assert.equal(parseTags('Launch, print, launch'), 'launch,print');
  assert.equal(parseTags([' A ', 'b', 'bad tag!']), 'a,b');
  assert.equal(parseTags('x'.repeat(30)), '');
  assert.equal(parseTags(''), '');
});

test('expiry parsing', () => {
  assert.equal(parseExpiry(undefined), null);
  assert.equal(parseExpiry(''), null);
  const future = Date.now() + 86400000;
  assert.equal(parseExpiry(new Date(future).toISOString()), Date.parse(new Date(future).toISOString()));
  assert.throws(() => parseExpiry('not-a-date'), HttpError);
  assert.throws(() => parseExpiry(Date.now() - 10 * 86400000), HttpError);
});

test('csv helpers quote dangerous values', () => {
  assert.equal(csvEscape('plain'), 'plain');
  assert.equal(csvEscape('a,b'), '"a,b"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  assert.equal(toCsv(['a', 'b'], [[1, 'x,y']]), 'a,b\r\n1,"x,y"\r\n');
});

test('referrer and cookie parsing', () => {
  assert.equal(hostFromReferrer('https://www.google.com/search?q=x'), 'google.com');
  assert.equal(hostFromReferrer('https://news.ycombinator.com/item?id=1'), 'news.ycombinator.com');
  assert.equal(hostFromReferrer(''), '');
  assert.equal(hostFromReferrer('not a url'), '');
  assert.deepEqual(parseCookies('a=1; b=hello%20world; empty='), { a: '1', b: 'hello world', empty: '' });
});
