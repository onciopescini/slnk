import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import { openDatabase, createStore } from './lib/db.mjs';
import { encodeQr, qrSvg } from './lib/qr.mjs';
import { qrPng } from './lib/png.mjs';
import { clickFromRequest } from './lib/analytics.mjs';
import { loadSecret, createSession, sessionValid, hashPassword, verifyPassword, signedValue, verifySigned, RateLimiter } from './lib/auth.mjs';
import {
  HttpError, clientIp, isValidSlug, normalizeUrl, parseCookies, parseExpiry, parseTags,
  readForm, readJson, redirect, safeEqual, send, sendJson, toCsv
} from './lib/util.mjs';
import { loginPage, landingPage, adminPage, keysPage, detailPage, unlockPage, errorPage } from './lib/views.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_DIR = join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
const BASE_URL_ENV = (process.env.BASE_URL || '').replace(/\/+$/, '');
const SESSION_TTL = 7 * 86400000;
const UNLOCK_TTL = 3600000;
const RETENTION_DAYS = Number(process.env.CLICK_RETENTION_DAYS || 365);
const TRUST_PROXY = process.env.TRUST_PROXY !== 'false';
const RESPECT_DNT = process.env.RESPECT_DNT !== 'false';
const APP_NAME = 'slnk';

mkdirSync(DATA_DIR, { recursive: true });
const sessionSecret = loadSecret(DATA_DIR, 'session.key');
const visitorSalt = loadSecret(DATA_DIR, 'salt.key');

let adminPassword = process.env.ADMIN_PASSWORD || '';
let generatedPassword = false;
if (!adminPassword) {
  const passwordFile = join(DATA_DIR, 'admin-password.txt');
  if (existsSync(passwordFile)) {
    adminPassword = readFileSync(passwordFile, 'utf8').trim();
  }
  if (!adminPassword) {
    adminPassword = randomBytes(15).toString('base64url');
    writeFileSync(passwordFile, `${adminPassword}\n`, { mode: 0o600 });
    generatedPassword = true;
  }
}

const db = openDatabase(join(DATA_DIR, 'slnk.db'));
const store = createStore(db);
const createLimiter = new RateLimiter(120, 60000);
const loginLimiter = new RateLimiter(10, 15 * 60000);
const unlockLimiter = new RateLimiter(20, 10 * 60000);
const apiLimiter = new RateLimiter(600, 60000);

const STATIC_FILES = {
  '/app.css': { file: join(PUBLIC_DIR, 'app.css'), type: 'text/css; charset=utf-8' },
  '/app.js': { file: join(PUBLIC_DIR, 'app.js'), type: 'text/javascript; charset=utf-8' },
  '/favicon.svg': { file: join(PUBLIC_DIR, 'favicon.svg'), type: 'image/svg+xml' }
};

function baseUrlFor(req) {
  if (BASE_URL_ENV) return BASE_URL_ENV;
  const proto = TRUST_PROXY && req.headers['x-forwarded-proto']
    ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
    : (req.socket.encrypted ? 'https' : 'http');
  const host = req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function isSecure(req) {
  return baseUrlFor(req).startsWith('https://');
}

function securityHeaders() {
  return {
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()'
  };
}

function html(res, status, body, extra = {}) {
  send(res, status, body, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    ...securityHeaders(),
    ...extra
  });
}

function sessionCookie(req, token, maxAgeSeconds) {
  const parts = [`slnk_session=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${maxAgeSeconds}`];
  if (isSecure(req)) parts.push('Secure');
  return parts.join('; ');
}

function hasSession(req) {
  const token = parseCookies(req.headers.cookie).slnk_session;
  return sessionValid(sessionSecret, token);
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function requireSession(req, res, url) {
  if (hasSession(req)) return true;
  redirect(res, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  return false;
}

function sanitizeLink(link, withSeries = false) {
  const { password_hash: passwordHash, ...rest } = link;
  const out = { ...rest, password: Boolean(passwordHash) };
  if (withSeries) out.series = store.series(link.id, 14);
  return out;
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function authenticateApi(req) {
  const token = bearerToken(req);
  if (token) {
    const key = store.findApiKey(token);
    return key ? { ok: true, type: 'key', key } : { ok: false, type: 'key' };
  }
  if (hasSession(req)) return { ok: true, type: 'session' };
  return { ok: false, type: 'none' };
}

function requireApi(req, res) {
  const auth = authenticateApi(req);
  if (!auth.ok) {
    sendJson(res, 401, { error: 'Authentication required', hint: 'Use an API key (Authorization: Bearer slnk_...) or sign in.' }, {
      'WWW-Authenticate': 'Bearer'
    });
    return null;
  }
  if (auth.type === 'session' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !sameOrigin(req)) {
    sendJson(res, 403, { error: 'Cross-origin request blocked' });
    return null;
  }
  return auth;
}

function derivedTitle(url) {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.hostname.replace(/^www\./, '')}${path}`.slice(0, 120);
  } catch {
    return '';
  }
}

function requirePassword(password) {
  if (typeof password !== 'string' || password.length === 0) return null;
  if (password.length < 4) throw new HttpError(400, 'Link password must be at least 4 characters');
  if (password.length > 200) throw new HttpError(400, 'Link password is too long');
  return hashPassword(password);
}

function linkFromBody(body) {
  const url = normalizeUrl(body.url);
  const slug = body.slug === undefined || body.slug === null || body.slug === '' ? '' : String(body.slug).trim();
  if (slug && !isValidSlug(slug)) {
    throw new HttpError(400, 'Slug must be 2-48 characters: letters, numbers, dashes or underscores, and not a reserved word');
  }
  const title = String(body.title ?? '').trim().slice(0, 120);
  const tags = parseTags(body.tags);
  const expiresAt = parseExpiry(body.expiresAt);
  return { url, slug, title: title || derivedTitle(url), tags, expiresAt };
}

async function handleApi(req, res, url) {
  const auth = requireApi(req, res);
  if (!auth) return;
  const segments = url.pathname.split('/').filter(Boolean);
  const rest = segments.slice(1);
  const method = req.method;

  if (rest[0] === 'overview' && method === 'GET') {
    const days = clampDays(url.searchParams.get('days'));
    const data = {
      overview: store.overview(),
      series: store.series(null, days),
      ...store.globalBreakdowns(days),
      days
    };
    return sendJson(res, 200, data);
  }

  if (rest[0] === 'links' && rest.length === 1) {
    if (method === 'GET') {
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
      const result = store.listLinks({
        search: (url.searchParams.get('search') || '').trim().slice(0, 120),
        tag: (url.searchParams.get('tag') || '').trim(),
        status: url.searchParams.get('status') || 'all',
        limit,
        offset
      });
      return sendJson(res, 200, {
        total: result.total,
        links: result.rows.map((row) => sanitizeLink(row, true))
      });
    }
    if (method === 'POST') {
      const limit = createLimiter.hit(clientIp(req));
      if (!limit.allowed) {
        return sendJson(res, 429, { error: 'Too many links created. Slow down a little.' }, {
          'Retry-After': String(limit.retryAfter)
        });
      }
      const body = await readJson(req);
      const parsed = linkFromBody(body);
      const passwordHash = requirePassword(body.password);
      const link = store.createLink({ ...parsed, passwordHash });
      return sendJson(res, 201, sanitizeLink(link));
    }
  }

  if (rest[0] === 'links' && rest[1] && rest.length === 2) {
    const slug = rest[1];
    const link = store.q.bySlug.get(slug);
    if (!link) return sendJson(res, 404, { error: 'Link not found' });
    if (method === 'GET') {
      const days = clampDays(url.searchParams.get('days'));
      const stats = store.linkStats(slug, days);
      return sendJson(res, 200, { ...stats, link: sanitizeLink(stats.link) });
    }
    if (method === 'PATCH' || method === 'PUT') {
      const body = await readJson(req);
      if (body.url !== undefined) {
        store.q.setUrl.run(normalizeUrl(body.url), Date.now(), slug);
      }
      if (body.title !== undefined) {
        store.q.setTitle.run(String(body.title ?? '').trim().slice(0, 120) || derivedTitle(link.url), Date.now(), slug);
      }
      if (body.tags !== undefined) {
        db.prepare('UPDATE links SET tags = ?, updated_at = ? WHERE slug = ?').run(parseTags(body.tags), Date.now(), slug);
      }
      if (body.expiresAt !== undefined) {
        store.q.setExpiry.run(parseExpiry(body.expiresAt), Date.now(), slug);
      }
      if (body.active !== undefined) {
        store.q.setActive.run(body.active ? 1 : 0, Date.now(), slug);
      }
      if (body.password !== undefined) {
        if (body.password === 'none' || body.password === '' || body.password === null) {
          store.q.setPassword.run(null, Date.now(), slug);
        } else {
          store.q.setPassword.run(requirePassword(body.password), Date.now(), slug);
        }
      }
      return sendJson(res, 200, sanitizeLink(store.q.bySlug.get(slug)));
    }
    if (method === 'DELETE') {
      store.q.delete.run(slug);
      return sendJson(res, 200, { deleted: true, slug });
    }
  }

  if (rest[0] === 'links' && rest[1] && rest[2] === 'clicks.csv' && method === 'GET') {
    const link = store.q.bySlug.get(rest[1]);
    if (!link) return sendJson(res, 404, { error: 'Link not found' });
    const rows = db.prepare(`SELECT ts, country, referrer, device, browser, os, is_bot
      FROM clicks WHERE link_id = ? ORDER BY ts DESC`).all(link.id);
    const csv = toCsv(
      ['clicked_at', 'country', 'referrer', 'device', 'browser', 'os', 'bot'],
      rows.map((row) => [new Date(row.ts).toISOString(), row.country, row.referrer, row.device, row.browser, row.os, row.is_bot ? 'yes' : 'no'])
    );
    return send(res, 200, csv, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${link.slug}-clicks.csv"`,
      'Cache-Control': 'no-store'
    });
  }

  if (rest[0] === 'keys') {
    if (rest.length === 1 && method === 'GET') {
      return sendJson(res, 200, { keys: store.q.keys.all() });
    }
    if (rest.length === 1 && method === 'POST') {
      const body = await readJson(req);
      const name = String(body.name ?? '').trim().slice(0, 60) || 'API key';
      const key = store.createApiKey(name);
      return sendJson(res, 201, key);
    }
    if (rest.length === 2 && method === 'DELETE') {
      const id = Number(rest[1]);
      if (!Number.isInteger(id)) return sendJson(res, 400, { error: 'Invalid key id' });
      const result = store.q.deleteKey.run(id);
      if (!result.changes) return sendJson(res, 404, { error: 'Key not found' });
      return sendJson(res, 200, { deleted: true });
    }
  }

  if (rest[0] === 'export' && rest[1] === 'links.csv' && method === 'GET') {
    const base = baseUrlFor(req);
    const rows = store.linkForExport();
    const csv = toCsv(
      ['slug', 'short_url', 'destination', 'title', 'tags', 'created_at', 'expires_at', 'active', 'clicks'],
      rows.map((row) => [
        row.slug, `${base}/${row.slug}`, row.url, row.title, row.tags,
        new Date(row.created_at).toISOString(),
        row.expires_at ? new Date(row.expires_at).toISOString() : '',
        row.active ? 'yes' : 'no', row.clicks
      ])
    );
    return send(res, 200, csv, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="slnk-links.csv"',
      'Cache-Control': 'no-store'
    });
  }

  if (rest[0] === 'export' && rest[1] === 'clicks.csv' && method === 'GET') {
    const rows = store.clicksForExport();
    const csv = toCsv(
      ['slug', 'clicked_at', 'country', 'referrer', 'device', 'browser', 'os', 'bot'],
      rows.map((row) => [
        row.slug, new Date(row.ts).toISOString(), row.country, row.referrer,
        row.device, row.browser, row.os, row.is_bot ? 'yes' : 'no'
      ])
    );
    return send(res, 200, csv, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="slnk-clicks.csv"',
      'Cache-Control': 'no-store'
    });
  }

  return sendJson(res, 404, { error: 'Unknown API endpoint' });
}

function clampDays(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 30;
  return Math.min(365, Math.max(7, Math.round(value)));
}

function renderUnlock(req, res, link, status = 200, error = '') {
  let host = '';
  try {
    host = new URL(link.url).host;
  } catch {
    host = link.url;
  }
  return html(res, status, unlockPage({
    slug: link.slug,
    title: link.title,
    targetHost: host,
    error
  }));
}

function analyticsAllowed(req) {
  if (!RESPECT_DNT) return true;
  const dnt = String(req.headers.dnt || '');
  const gpc = String(req.headers['sec-gpc'] || '');
  return dnt !== '1' && gpc !== '1';
}

async function handleRedirect(req, res, url, slug) {
  if (!isValidSlug(slug) && !/^[a-zA-Z0-9_-]{1,48}$/.test(slug)) {
    return html(res, 404, errorPage({
      status: 404,
      heading: 'Link not found',
      message: 'That short link does not exist. Check the spelling or create a new one from the dashboard.',
      baseUrl: baseUrlFor(req)
    }));
  }
  const link = store.q.bySlug.get(slug);
  if (!link) {
    return html(res, 404, errorPage({
      status: 404,
      heading: 'Link not found',
      message: 'That short link does not exist. Check the spelling or create a new one from the dashboard.',
      baseUrl: baseUrlFor(req)
    }));
  }
  const now = Date.now();
  if (!link.active || (link.expires_at && link.expires_at <= now)) {
    return html(res, 410, errorPage({
      status: 410,
      heading: 'This link is no longer active',
      message: link.active ? 'The link expired. Ask the owner for a fresh one.' : 'The owner disabled this link.',
      baseUrl: baseUrlFor(req)
    }));
  }
  if (link.password_hash) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[`slnk_unlock_${slug}`];
    const value = token ? verifySigned(sessionSecret, token) : null;
    const expected = `${slug}:${link.password_hash}`;
    if (!value || !safeEqual(value, expected)) {
      return renderUnlock(req, res, link);
    }
  }
  if (req.method !== 'HEAD' && analyticsAllowed(req)) {
    try {
      const click = clickFromRequest(req, visitorSalt);
      store.recordClick(link, click);
    } catch (error) {
      console.error('click tracking failed:', error.message);
    }
  }
  return redirect(res, link.url);
}

async function route(req, res) {
  const started = Date.now();
  res.on('finish', () => {
    if (res.statusCode >= 500) {
      console.error(`${req.method} ${req.url} -> ${res.statusCode} (${Date.now() - started}ms)`);
    }
  });

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return html(res, 400, errorPage({ status: 400, heading: 'Bad request', message: 'Malformed URL.', baseUrl: baseUrlFor(req) }));
  }
  const method = req.method || 'GET';

  if (method === 'GET' || method === 'HEAD') {
    const stat = STATIC_FILES[path];
    if (stat) {
      const body = readFileSync(stat.file);
      const etag = `"${createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`;
      const headers = {
        'Content-Type': stat.type,
        'Cache-Control': 'no-cache',
        ETag: etag,
        'Content-Length': body.length
      };
      if (req.headers['if-none-match'] === etag) return send(res, 304, '', { 'Cache-Control': 'no-cache', ETag: etag });
      return send(res, 200, body, headers);
    }
    if (path === '/health') return sendJson(res, 200, { ok: true, uptime: process.uptime() });
    if (path === '/robots.txt') {
      return send(res, 200, 'User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /login\nAllow: /\n', {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600'
      });
    }
  }

  if (path === '/') {
    return html(res, 200, landingPage({ baseUrl: baseUrlFor(req) }));
  }

  if (path === '/login' && method === 'GET') {
    if (hasSession(req)) return redirect(res, '/admin');
    return html(res, 200, loginPage({ baseUrl: baseUrlFor(req) }));
  }

  if (path === '/login' && method === 'POST') {
    const limit = loginLimiter.hit(clientIp(req));
    if (!limit.allowed) {
      return html(res, 429, loginPage({ baseUrl: baseUrlFor(req), error: 'Too many attempts. Try again in a few minutes.' }));
    }
    const form = await readForm(req);
    const next = String(form.next || '/admin');
    const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/admin';
    if (!safeEqual(form.password || '', adminPassword)) {
      return html(res, 401, loginPage({ baseUrl: baseUrlFor(req), error: 'Wrong password. Try again.', next: safeNext }));
    }
    loginLimiter.reset(clientIp(req));
    const token = createSession(sessionSecret, SESSION_TTL);
    return redirect(res, safeNext, 303, {
      'Set-Cookie': sessionCookie(req, token, SESSION_TTL / 1000)
    });
  }

  if (path === '/logout' && method === 'POST') {
    return redirect(res, '/login', 303, {
      'Set-Cookie': `slnk_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${isSecure(req) ? '; Secure' : ''}`
    });
  }

  if (path === '/admin' || path === '/admin/') {
    if (!requireSession(req, res, url)) return;
    return html(res, 200, adminPage({ baseUrl: baseUrlFor(req) }));
  }

  if (path === '/admin/keys') {
    if (!requireSession(req, res, url)) return;
    return html(res, 200, keysPage({ baseUrl: baseUrlFor(req) }));
  }

  if (path.startsWith('/admin/links/') && (method === 'GET' || method === 'HEAD')) {
    if (!requireSession(req, res, url)) return;
    const slug = path.slice('/admin/links/'.length).replace(/\/+$/, '');
    if (!store.q.bySlug.get(slug)) {
      return html(res, 404, errorPage({
        status: 404,
        heading: 'Link not found',
        message: `There is no link with the slug “${slug}”.`,
        baseUrl: baseUrlFor(req)
      }));
    }
    return html(res, 200, detailPage({ baseUrl: baseUrlFor(req), slug }));
  }

  if (path.startsWith('/api/')) {
    const limit = apiLimiter.hit(clientIp(req));
    if (!limit.allowed) {
      return sendJson(res, 429, { error: 'Rate limit exceeded' }, { 'Retry-After': String(limit.retryAfter) });
    }
    return handleApi(req, res, url);
  }

  const qrMatch = path.match(/^\/qr\/([A-Za-z0-9_-]{1,48})\.(png|svg)$/);
  if (qrMatch && (method === 'GET' || method === 'HEAD')) {
    const link = store.q.bySlug.get(qrMatch[1]);
    if (!link) return html(res, 404, errorPage({ status: 404, heading: 'QR not found', message: 'No link matches that slug.', baseUrl: baseUrlFor(req) }));
    const shortUrl = `${baseUrlFor(req)}/${link.slug}`;
    try {
      const qr = encodeQr(shortUrl, { ecc: 'M' });
      if (qrMatch[2] === 'svg') {
        const body = qrSvg(qr, { margin: 2, size: 1024 });
        return send(res, 200, body, {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': 'public, max-age=600'
        });
      }
      const scale = Math.min(16, Math.max(2, Number(url.searchParams.get('scale')) || 8));
      const body = qrPng(qr, { scale, margin: 4 });
      return send(res, 200, body, {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=600'
      });
    } catch (error) {
      return html(res, 500, errorPage({ status: 500, heading: 'QR failed', message: error.message, baseUrl: baseUrlFor(req) }));
    }
  }

  if (method === 'POST' && /^\/[A-Za-z0-9_-]{1,48}\/unlock$/.test(path)) {
    const slug = path.slice(1, -'/unlock'.length);
    const link = store.q.bySlug.get(slug);
    if (!link || !link.password_hash) {
      return html(res, 404, errorPage({ status: 404, heading: 'Link not found', message: 'That link does not exist.', baseUrl: baseUrlFor(req) }));
    }
    const limit = unlockLimiter.hit(`${clientIp(req)}:${slug}`);
    if (!limit.allowed) {
      return renderUnlock(req, res, link, 429, 'Too many attempts. Try again in a few minutes.');
    }
    const form = await readForm(req);
    if (!verifyPassword(form.password || '', link.password_hash)) {
      return renderUnlock(req, res, link, 401, 'Wrong password.');
    }
    unlockLimiter.reset(`${clientIp(req)}:${slug}`);
    const token = signedValue(sessionSecret, `${slug}:${link.password_hash}`);
    const cookie = [`slnk_unlock_${slug}=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${UNLOCK_TTL / 1000}`];
    if (isSecure(req)) cookie.push('Secure');
    return redirect(res, `/${slug}`, 303, { 'Set-Cookie': cookie.join('; ') });
  }

  if ((method === 'GET' || method === 'HEAD') && /^\/[A-Za-z0-9_-]{1,48}$/.test(path)) {
    return handleRedirect(req, res, url, path.slice(1));
  }

  return html(res, 404, errorPage({
    status: 404,
    heading: 'Page not found',
    message: 'The page you were looking for is not here.',
    baseUrl: baseUrlFor(req)
  }));
}

const server = createServer((req, res) => {
  route(req, res).catch((error) => {
    if (error instanceof HttpError) {
      if (req.url?.startsWith('/api/')) {
        return sendJson(res, error.status, { error: error.message });
      }
      return html(res, error.status, errorPage({
        status: error.status,
        heading: error.status === 400 ? 'Bad request' : 'Something went wrong',
        message: error.message,
        baseUrl: baseUrlFor(req)
      }));
    }
    console.error(error);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Internal server error' });
    } else {
      res.end();
    }
  });
});

server.listen(PORT, HOST, () => {
  const display = BASE_URL_ENV || `http://localhost:${PORT}`;
  console.log(`\n  ${APP_NAME} is running`);
  console.log(`  dashboard  ${display}/admin`);
  console.log(`  data       ${DATA_DIR}`);
  if (generatedPassword) {
    console.log(`  password   ${adminPassword}   (saved to data/admin-password.txt)`);
  } else {
    console.log('  password   set via ADMIN_PASSWORD');
  }
  console.log('');
  const pruned = store.pruneOldClicks(RETENTION_DAYS);
  if (pruned) console.log(`  pruned ${pruned} old clicks`);
});

setInterval(() => {
  try {
    store.pruneOldClicks(RETENTION_DAYS);
  } catch (error) {
    console.error('prune failed:', error.message);
  }
}, 86400000).unref();

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {}
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
