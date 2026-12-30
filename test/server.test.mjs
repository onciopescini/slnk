import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = 4100 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'test-admin-password';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const BOT_UA = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

let child;
let dataDir;
let sessionCookie = '';
let apiKeyToken = '';
let stderr = '';

async function req(path, { method = 'GET', headers = {}, body, auth = true, redirect = 'manual' } = {}) {
  const finalHeaders = { ...headers };
  if (auth && sessionCookie) finalHeaders.cookie = sessionCookie;
  let payload = body;
  if (body !== undefined && typeof body !== 'string') {
    payload = JSON.stringify(body);
    finalHeaders['content-type'] = 'application/json';
  }
  const response = await fetch(BASE + path, { method, headers: finalHeaders, body: payload, redirect });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: response.status, headers: response.headers, text, json };
}

function clickHeaders(extra = {}) {
  return {
    'user-agent': UA,
    referer: 'https://news.ycombinator.com/item?id=42',
    'accept-language': 'it-IT,it;q=0.9,en;q=0.8',
    'x-forwarded-for': '203.0.113.7',
    ...extra
  };
}

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'slnk-test-'));
  child = spawn(process.execPath, ['--no-warnings', 'server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), ADMIN_PASSWORD: PASSWORD, DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.resume();
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`server failed to start: ${stderr}`);
});

after(async () => {
  if (child) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGKILL');
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  if (dataDir) {
    try {
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {}
  }
});

test('health, security headers and landing page', async () => {
  const health = await req('/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.json.ok, true);
  const login = await req('/login');
  assert.equal(login.status, 200);
  assert.match(login.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(login.headers.get('x-frame-options'), 'DENY');
  assert.equal(login.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(login.text, /Sign in to your links/);
  const landing = await req('/');
  assert.equal(landing.status, 200);
  assert.match(landing.text, /Short links\./);
  const css = await req('/app.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  assert.equal(css.headers.get('cache-control'), 'no-cache');
  const etag = css.headers.get('etag');
  assert.ok(etag);
  const cached = await req('/app.css', { headers: { 'if-none-match': etag } });
  assert.equal(cached.status, 304);
  assert.equal(cached.text, '');
  assert.equal((await req('/app.js')).status, 200);
  assert.equal((await req('/favicon.svg')).status, 200);
});

test('admin routes require a session and login works', async () => {
  const admin = await req('/admin');
  assert.equal(admin.status, 302);
  assert.match(admin.headers.get('location'), /^\/login/);
  const unauthenticated = await req('/api/links');
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.headers.get('www-authenticate'), 'Bearer');

  const wrong = await req('/login', {
    method: 'POST',
    body: new URLSearchParams({ password: 'nope' }).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded' }
  });
  assert.equal(wrong.status, 401);
  assert.match(wrong.text, /Wrong password/);

  const good = await req('/login', {
    method: 'POST',
    body: new URLSearchParams({ password: PASSWORD, next: '/admin' }).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded' }
  });
  assert.equal(good.status, 303);
  const cookies = good.headers.getSetCookie();
  const session = cookies.find((value) => value.startsWith('slnk_session='));
  assert.ok(session);
  assert.match(session, /HttpOnly/);
  assert.match(session, /SameSite=Lax/);
  sessionCookie = session.split(';')[0];

  const dashboard = await req('/admin');
  assert.equal(dashboard.status, 200);
  assert.match(dashboard.text, /All links/);
  assert.equal((await req('/admin/keys')).status, 200);
});

test('creates links and validates input', async () => {
  const created = await req('/api/links', {
    method: 'POST',
    body: { url: 'example.com/landing', slug: 'glink', title: 'Global <link>', tags: 'campaign, print' }
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.slug, 'glink');
  assert.equal(created.json.url, 'https://example.com/landing');
  assert.equal(created.json.password, false);
  assert.equal(created.json.clicks, 0);
  assert.ok(!('password_hash' in created.json));

  const duplicate = await req('/api/links', { method: 'POST', body: { url: 'https://example.com', slug: 'glink' } });
  assert.equal(duplicate.status, 409);
  const invalid = await req('/api/links', { method: 'POST', body: { url: 'javascript:alert(1)' } });
  assert.equal(invalid.status, 400);
  const reserved = await req('/api/links', { method: 'POST', body: { url: 'https://example.com', slug: 'admin' } });
  assert.equal(reserved.status, 400);
  const protectedLink = await req('/api/links', {
    method: 'POST',
    body: { url: 'https://example.org/secret', slug: 'plink', password: 'hunter22' }
  });
  assert.equal(protectedLink.status, 201);
  assert.equal(protectedLink.json.password, true);
  const expiring = await req('/api/links', {
    method: 'POST',
    body: { url: 'https://example.org/exp', slug: 'exp', expiresAt: new Date(Date.now() + 86400000).toISOString() }
  });
  assert.equal(expiring.status, 201);
  assert.ok(expiring.json.expires_at > Date.now());
});

test('redirects, records human clicks and filters bots and DNT', async () => {
  const hit = await req('/glink', { auth: false, headers: clickHeaders() });
  assert.equal(hit.status, 302);
  assert.equal(hit.headers.get('location'), 'https://example.com/landing');
  assert.equal(hit.headers.get('cache-control'), 'no-store');

  const bot = await req('/glink', {
    auth: false,
    headers: clickHeaders({ 'user-agent': BOT_UA, 'x-forwarded-for': '66.249.66.1' })
  });
  assert.equal(bot.status, 302);

  const dnt = await req('/glink', {
    auth: false,
    headers: clickHeaders({ dnt: '1', 'x-forwarded-for': '192.0.2.44' })
  });
  assert.equal(dnt.status, 302);

  const head = await req('/glink', { method: 'HEAD', auth: false, headers: clickHeaders({ 'x-forwarded-for': '192.0.2.55' }) });
  assert.equal(head.status, 302);

  const missing = await req('/doesnotexist', { auth: false });
  assert.equal(missing.status, 404);
  assert.match(missing.text, /Link not found/);

  const overview = await req('/api/overview?days=30');
  assert.equal(overview.status, 200);
  assert.equal(overview.json.overview.clicks, 1);
  assert.equal(overview.json.overview.bots, 1);
  assert.equal(overview.json.overview.activeLinks, 3);
  const last = overview.json.series.at(-1);
  assert.equal(last.clicks, 1);
  assert.equal(overview.json.countries[0].key, 'IT');
  assert.equal(overview.json.sources[0].key, 'news.ycombinator.com');

  const detail = await req('/api/links/glink?days=7');
  assert.equal(detail.status, 200);
  assert.equal(detail.json.totals.clicks, 1);
  assert.equal(detail.json.totals.bots, 1);
  assert.equal(detail.json.recent.length, 2);
  assert.equal(detail.json.link.title, 'Global <link>');
  assert.ok(detail.json.series.length === 7);

  const list = await req('/api/links');
  assert.equal(list.json.total, 3);
  assert.equal(list.json.links[0].series.length, 14);
});

test('updates, disables and re-enables a link', async () => {
  const patched = await req('/api/links/glink', {
    method: 'PATCH',
    body: { url: 'https://example.org/updated', title: 'Updated title', tags: 'new, tags' }
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.url, 'https://example.org/updated');
  assert.equal(patched.json.title, 'Updated title');
  assert.equal(patched.json.tags, 'new,tags');

  const disabled = await req('/api/links/glink', { method: 'PATCH', body: { active: false } });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.json.active, 0);
  const gone = await req('/glink', { auth: false, headers: clickHeaders() });
  assert.equal(gone.status, 410);
  assert.match(gone.text, /no longer active/);

  await req('/api/links/glink', { method: 'PATCH', body: { active: true } });
  const back = await req('/glink', { auth: false, headers: clickHeaders({ 'x-forwarded-for': '203.0.113.8' }) });
  assert.equal(back.status, 302);
  const overview = await req('/api/overview');
  assert.equal(overview.json.overview.clicks, 2);
});

test('password protected links use a signed unlock cookie', async () => {
  const locked = await req('/plink', { auth: false });
  assert.equal(locked.status, 200);
  assert.match(locked.text, /Protected link/);
  assert.match(locked.text, /example\.org/);

  const wrong = await req('/plink/unlock', {
    method: 'POST',
    auth: false,
    body: new URLSearchParams({ password: 'wrong' }).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded' }
  });
  assert.equal(wrong.status, 401);
  assert.match(wrong.text, /Wrong password/);

  const right = await req('/plink/unlock', {
    method: 'POST',
    auth: false,
    body: new URLSearchParams({ password: 'hunter22' }).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded' }
  });
  assert.equal(right.status, 303);
  assert.equal(right.headers.get('location'), '/plink');
  const unlockCookie = right.headers.getSetCookie()[0].split(';')[0];
  assert.match(unlockCookie, /^slnk_unlock_plink=/);

  const unlocked = await req('/plink', { auth: false, headers: { ...clickHeaders(), cookie: unlockCookie } });
  assert.equal(unlocked.status, 302);
  assert.equal(unlocked.headers.get('location'), 'https://example.org/secret');
});

test('serves QR codes as png and svg', async () => {
  const pngResponse = await fetch(`${BASE}/qr/glink.png?scale=5`);
  assert.equal(pngResponse.status, 200);
  assert.match(pngResponse.headers.get('content-type'), /image\/png/);
  const buffer = Buffer.from(await pngResponse.arrayBuffer());
  assert.deepEqual([...buffer.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(buffer.readUInt32BE(16), buffer.readUInt32BE(20));
  const svg = await req('/qr/glink.svg', { auth: false });
  assert.equal(svg.status, 200);
  assert.match(svg.headers.get('content-type'), /image\/svg\+xml/);
  assert.match(svg.text, /<svg/);
  assert.equal((await req('/qr/nope.png', { auth: false })).status, 404);
});

test('api keys authenticate requests and can be revoked', async () => {
  const created = await req('/api/keys', { method: 'POST', body: { name: 'ci' } });
  assert.equal(created.status, 201);
  assert.match(created.json.token, /^slnk_/);
  apiKeyToken = created.json.token;

  const withKey = await req('/api/overview', { auth: false, headers: { authorization: `Bearer ${apiKeyToken}` } });
  assert.equal(withKey.status, 200);
  const keyCreate = await req('/api/links', {
    method: 'POST',
    auth: false,
    headers: { authorization: `Bearer ${apiKeyToken}` },
    body: { url: 'https://example.net/via-key', slug: 'via-key' }
  });
  assert.equal(keyCreate.status, 201);

  const keys = await req('/api/keys');
  assert.equal(keys.json.keys.length, 1);
  assert.equal(keys.json.keys[0].prefix, created.json.prefix);
  assert.ok(!('hash' in keys.json.keys[0]));

  const crossOrigin = await req('/api/links', {
    method: 'POST',
    headers: { origin: 'http://evil.example' },
    body: { url: 'https://example.com/csrf' }
  });
  assert.equal(crossOrigin.status, 403);

  const revoked = await req(`/api/keys/${keys.json.keys[0].id}`, { method: 'DELETE' });
  assert.equal(revoked.status, 200);
  const afterRevoke = await req('/api/overview', { auth: false, headers: { authorization: `Bearer ${apiKeyToken}` } });
  assert.equal(afterRevoke.status, 401);
});

test('exports csv for links and clicks', async () => {
  const links = await req('/api/export/links.csv');
  assert.equal(links.status, 200);
  assert.match(links.headers.get('content-type'), /text\/csv/);
  assert.match(links.text, /^slug,short_url,destination,title,tags,created_at,expires_at,active,clicks/);
  const rows = links.text.trim().split('\r\n');
  assert.ok(rows.length >= 5);

  const clicks = await req('/api/links/glink/clicks.csv');
  assert.equal(clicks.status, 200);
  assert.match(clicks.text, /^clicked_at,country,referrer,device,browser,os,bot/);
  assert.match(clicks.text, /,IT,news\.ycombinator\.com,desktop,Chrome,Windows,no/);
});

test('deletes links and protects admin pages', async () => {
  assert.equal((await req('/admin/links/glink')).status, 200);
  assert.equal((await req('/admin/links/nope')).status, 404);

  const deleted = await req('/api/links/plink', { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  assert.equal((await req('/plink', { auth: false })).status, 404);
  assert.equal((await req('/api/links/plink')).status, 404);

  const htmlPage = await req('/admin/links/glink');
  assert.match(htmlPage.text, /data-page="detail"/);
});
