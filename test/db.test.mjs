import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, createStore } from '../lib/db.mjs';
import { HttpError } from '../lib/util.mjs';

let db;
let store;

before(() => {
  db = openDatabase(':memory:');
  store = createStore(db);
});

after(() => {
  db.close();
});

function click(overrides = {}) {
  return {
    ts: Date.now(),
    visitor: 'visitor-a',
    country: 'IT',
    referrer: 'news.ycombinator.com',
    ua: 'Mozilla/5.0 Chrome/126',
    device: 'desktop',
    browser: 'Chrome',
    os: 'Windows',
    isBot: false,
    ...overrides
  };
}

test('creates links and rejects duplicate slugs', () => {
  const link = store.createLink({
    url: 'https://example.com/a',
    slug: 'launch',
    title: 'Launch',
    tags: 'campaign,print',
    expiresAt: null,
    passwordHash: null
  });
  assert.equal(link.slug, 'launch');
  assert.equal(link.clicks, 0);
  assert.equal(link.active, 1);
  assert.throws(() => store.createLink({ url: 'https://example.com/b', slug: 'launch' }), HttpError);
});

test('generates unique random slugs', () => {
  const first = store.createLink({ url: 'https://example.com/1' });
  const second = store.createLink({ url: 'https://example.com/2' });
  assert.notEqual(first.slug, second.slug);
  assert.ok(first.slug.length >= 7);
});

test('records human clicks, bots and dedupes visitors', () => {
  const link = store.q.bySlug.get('launch');
  store.recordClick(link, click());
  store.recordClick(link, click({ visitor: 'visitor-b', device: 'mobile', browser: 'Safari', os: 'iOS' }));
  store.recordClick(link, click({ visitor: 'bot', isBot: true, device: 'bot', browser: 'Bot', os: 'Bot' }));

  const updated = store.q.bySlug.get('launch');
  assert.equal(updated.clicks, 2);
  const overview = store.overview();
  assert.equal(overview.clicks, 2);
  assert.equal(overview.bots, 1);
  assert.equal(overview.visitors, 2);

  const stats = store.linkStats('launch', 7);
  assert.equal(stats.totals.clicks, 2);
  assert.equal(stats.totals.bots, 1);
  assert.equal(stats.totals.visitors, 2);
  assert.equal(stats.recent.length, 3);
  assert.equal(stats.recent[0].is_bot, 1);
  assert.equal(stats.devices.find((row) => row.key === 'mobile').clicks, 1);
  assert.equal(stats.countries[0].key, 'IT');
});

test('series buckets clicks by UTC day', () => {
  const now = Date.now();
  const link = store.q.bySlug.get('launch');
  store.recordClick(link, click({ visitor: 'yesterday', ts: now - 86400000 }));
  const series = store.series(link.id, 7);
  assert.equal(series.length, 7);
  assert.equal(series[6].clicks, 2);
  assert.equal(series[5].clicks, 1);
  assert.equal(series.reduce((sum, point) => sum + point.clicks, 0), 3);
  assert.equal(series[5].visitors, 1);
});

test('lists, filters and searches links', () => {
  const all = store.listLinks();
  assert.equal(all.total, 3);
  const search = store.listLinks({ search: 'launch' });
  assert.equal(search.total, 1);
  assert.equal(search.rows[0].slug, 'launch');
  const byTag = store.listLinks({ tag: 'print' });
  assert.equal(byTag.total, 1);
  const active = store.listLinks({ status: 'active' });
  assert.equal(active.total, 3);
});

test('updates link fields and expiry', () => {
  store.q.setUrl.run('https://example.com/updated', Date.now(), 'launch');
  store.q.setTitle.run('Updated title', Date.now(), 'launch');
  store.q.setExpiry.run(Date.now() + 86400000, Date.now(), 'launch');
  const link = store.q.bySlug.get('launch');
  assert.equal(link.url, 'https://example.com/updated');
  assert.equal(link.title, 'Updated title');
  assert.ok(link.expires_at > Date.now());
  const expired = store.listLinks({ status: 'expired' });
  assert.equal(expired.total, 0);
});

test('api keys are hashed and verifiable', () => {
  const key = store.createApiKey('ci');
  assert.match(key.token, /^slnk_[a-z0-9]+_[a-z0-9]+$/);
  const found = store.findApiKey(key.token);
  assert.equal(found.prefix, key.prefix);
  assert.equal(store.findApiKey('slnk_wrong_token'), null);
  assert.equal(store.findApiKey(''), null);
  assert.equal(store.q.keys.all().length, 1);
  store.q.deleteKey.run(found.id);
  assert.equal(store.findApiKey(key.token), null);
});

test('deleting a link cascades clicks', () => {
  const link = store.q.bySlug.get('launch');
  const before = db.prepare('SELECT COUNT(*) AS n FROM clicks WHERE link_id = ?').get(link.id).n;
  assert.ok(before > 0);
  store.q.delete.run('launch');
  assert.equal(store.q.bySlug.get('launch'), undefined);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM clicks WHERE link_id = ?').get(link.id).n, 0);
});

test('exports rows for csv', () => {
  const survivor = store.listLinks().rows[0];
  store.recordClick(survivor, click({ visitor: 'export' }));
  const links = store.linkForExport();
  const clicks = store.clicksForExport();
  assert.ok(links.length >= 2);
  assert.ok(clicks.length >= 1);
  assert.ok('slug' in links[0]);
  assert.ok('referrer' in clicks[0]);
});
