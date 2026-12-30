import { createHash, randomInt, timingSafeEqual } from 'node:crypto';

export const SLUG_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
export const RESERVED_SLUGS = new Set([
  'admin', 'api', 'login', 'logout', 'qr', 'static', 'public', 'assets',
  'favicon.ico', 'robots.txt', 'health', 'healthz', 'index', 's', 'unlock',
  'dashboard', 'signin', 'signup', 'settings'
]);

export function randomSlug(length = 7) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += SLUG_ALPHABET[randomInt(SLUG_ALPHABET.length)];
  return out;
}

export function isValidSlug(slug) {
  return typeof slug === 'string'
    && /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,47}$/.test(slug)
    && !RESERVED_SLUGS.has(slug.toLowerCase());
}

export function normalizeUrl(raw) {
  if (typeof raw !== 'string') throw new HttpError(400, 'URL missing');
  const value = raw.trim();
  if (!value) throw new HttpError(400, 'URL missing');
  if (value.length > 2048) throw new HttpError(400, 'URL too long (max 2048)');
  const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) ? value : `https://${value}`;
  let url;
  try {
    url = new URL(withProto);
  } catch {
    throw new HttpError(400, 'That URL does not look valid');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new HttpError(400, 'Only http and https URLs are supported');
  }
  if (!url.hostname) {
    throw new HttpError(400, 'URL needs a valid hostname');
  }
  return url.toString();
}

export function safeEqual(a, b) {
  const ba = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

export function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return /[",\n\r]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
}

export function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) lines.push(row.map(csvEscape).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function hostFromReferrer(referrer) {
  if (!referrer) return '';
  try {
    const url = new URL(referrer);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

export function parseTags(raw) {
  if (raw === undefined || raw === null || raw === '') return '';
  const parts = Array.isArray(raw) ? raw : String(raw).split(',');
  const tags = parts
    .map((tag) => String(tag).trim().toLowerCase())
    .filter((tag) => /^[a-z0-9_-]{1,24}$/.test(tag));
  return [...new Set(tags)].slice(0, 8).join(',');
}

export function formatNumber(value, locale = 'en') {
  return new Intl.NumberFormat(locale).format(value ?? 0);
}

export function formatDate(ts, locale = 'en') {
  if (!ts) return '—';
  return new Date(ts).toLocaleString(locale, {
    year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit'
  });
}

export function dayStart(ts) {
  const date = new Date(ts);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

export function parseExpiry(raw) {
  if (raw === undefined || raw === null || raw === '' || raw === 0) return null;
  const ts = typeof raw === 'number' ? raw : Date.parse(String(raw));
  if (!Number.isFinite(ts)) throw new HttpError(400, 'Invalid expiry date');
  if (ts < Date.now() - 86400000) throw new HttpError(400, 'Expiry date is in the past');
  return ts;
}

export function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  const real = req.headers['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return real.trim();
  return req.socket?.remoteAddress ?? '';
}

export function send(res, status, body, headers = {}) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''));
  res.writeHead(status, {
    'Content-Length': payload.length,
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  res.end(payload);
}

export function sendJson(res, status, data, headers = {}) {
  send(res, status, JSON.stringify(data), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
}

export function redirect(res, location, status = 302, headers = {}) {
  res.writeHead(status, {
    Location: location,
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end();
}

export function readJson(req, limit = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

export function readForm(req, limit = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      resolve(Object.fromEntries(params.entries()));
    });
    req.on('error', reject);
  });
}

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code ?? '';
  }
}
