import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { HttpError, randomSlug } from './util.mjs';

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function openDatabase(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      url TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      expires_at INTEGER,
      active INTEGER NOT NULL DEFAULT 1,
      password_hash TEXT,
      clicks INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS clicks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
      ts INTEGER NOT NULL,
      visitor TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT '',
      referrer TEXT NOT NULL DEFAULT '',
      ua TEXT NOT NULL DEFAULT '',
      device TEXT NOT NULL DEFAULT 'desktop',
      browser TEXT NOT NULL DEFAULT '',
      os TEXT NOT NULL DEFAULT '',
      is_bot INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_clicks_link_ts ON clicks(link_id, ts);
    CREATE INDEX IF NOT EXISTS idx_clicks_ts ON clicks(ts);
    CREATE INDEX IF NOT EXISTS idx_links_created ON links(created_at);
  `);
  const version = Number(db.prepare('PRAGMA user_version').get().user_version);
  if (version < 1) {
    db.exec(`
      UPDATE links SET clicks = (SELECT COUNT(*) FROM clicks WHERE clicks.link_id = links.id AND clicks.is_bot = 0);
      PRAGMA user_version = 1;
    `);
  }
  return db;
}

export function createStore(db) {
  const q = {
    insertLink: db.prepare(`INSERT INTO links (slug, url, title, tags, created_at, updated_at, expires_at, active, password_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    bySlug: db.prepare('SELECT * FROM links WHERE slug = ?'),
    byId: db.prepare('SELECT * FROM links WHERE id = ?'),
    delete: db.prepare('DELETE FROM links WHERE slug = ?'),
    setActive: db.prepare('UPDATE links SET active = ?, updated_at = ? WHERE slug = ?'),
    setUrl: db.prepare('UPDATE links SET url = ?, updated_at = ? WHERE slug = ?'),
    setExpiry: db.prepare('UPDATE links SET expires_at = ?, updated_at = ? WHERE slug = ?'),
    setTitle: db.prepare('UPDATE links SET title = ?, updated_at = ? WHERE slug = ?'),
    setPassword: db.prepare('UPDATE links SET password_hash = ?, updated_at = ? WHERE slug = ?'),
    bumpClicks: db.prepare('UPDATE links SET clicks = clicks + 1 WHERE id = ?'),
    insertClick: db.prepare(`INSERT INTO clicks (link_id, ts, visitor, country, referrer, ua, device, browser, os, is_bot)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    countSlug: db.prepare('SELECT 1 AS hit FROM links WHERE slug = ?'),
    totalClicks: db.prepare('SELECT COUNT(*) AS n FROM clicks WHERE is_bot = 0'),
    totalVisitors: db.prepare('SELECT COUNT(DISTINCT visitor) AS n FROM clicks WHERE is_bot = 0'),
    totalBots: db.prepare('SELECT COUNT(*) AS n FROM clicks WHERE is_bot = 1'),
    clicksSince: db.prepare('SELECT COUNT(*) AS n FROM clicks WHERE is_bot = 0 AND ts >= ?'),
    activeLinks: db.prepare('SELECT COUNT(*) AS n FROM links WHERE active = 1'),
    totalLinks: db.prepare('SELECT COUNT(*) AS n FROM links'),
    seriesAll: db.prepare(`SELECT CAST((ts - ?) / 86400000 AS INTEGER) AS day, COUNT(*) AS n, COUNT(DISTINCT visitor) AS u
      FROM clicks WHERE is_bot = 0 AND ts >= ? GROUP BY day`),
    seriesLink: db.prepare(`SELECT CAST((ts - ?) / 86400000 AS INTEGER) AS day, COUNT(*) AS n, COUNT(DISTINCT visitor) AS u
      FROM clicks WHERE link_id = ? AND is_bot = 0 AND ts >= ? GROUP BY day`),
    topLinks: db.prepare(`SELECT id, slug, url, title, clicks FROM links ORDER BY clicks DESC, created_at DESC LIMIT ?`),
    sourcesAll: db.prepare(`SELECT referrer AS k, COUNT(*) AS n FROM clicks
      WHERE is_bot = 0 AND ts >= ? GROUP BY referrer ORDER BY n DESC LIMIT ?`),
    countriesAll: db.prepare(`SELECT country AS k, COUNT(*) AS n FROM clicks
      WHERE is_bot = 0 AND ts >= ? GROUP BY country ORDER BY n DESC LIMIT ?`),
    devicesAll: db.prepare(`SELECT device AS k, COUNT(*) AS n FROM clicks
      WHERE is_bot = 0 AND ts >= ? GROUP BY device ORDER BY n DESC LIMIT ?`),
    clicksFor: db.prepare(`SELECT COUNT(*) AS n, COUNT(DISTINCT visitor) AS u FROM clicks
      WHERE link_id = ? AND is_bot = 0 AND ts >= ?`),
    linkSeries: db.prepare(`SELECT CAST((ts - ?) / 86400000 AS INTEGER) AS day, COUNT(*) AS n
      FROM clicks WHERE link_id = ? AND is_bot = 0 AND ts >= ? GROUP BY day`),
    linkSources: db.prepare(`SELECT referrer AS k, COUNT(*) AS n FROM clicks
      WHERE link_id = ? AND is_bot = 0 AND ts >= ? GROUP BY referrer ORDER BY n DESC LIMIT ?`),
    linkCountries: db.prepare(`SELECT country AS k, COUNT(*) AS n FROM clicks
      WHERE link_id = ? AND is_bot = 0 AND ts >= ? GROUP BY country ORDER BY n DESC LIMIT ?`),
    linkDevices: db.prepare(`SELECT device AS k, COUNT(*) AS n FROM clicks
      WHERE link_id = ? AND is_bot = 0 AND ts >= ? GROUP BY device ORDER BY n DESC LIMIT ?`),
    linkBrowsers: db.prepare(`SELECT browser AS k, COUNT(*) AS n FROM clicks
      WHERE link_id = ? AND is_bot = 0 AND ts >= ? GROUP BY browser ORDER BY n DESC LIMIT ?`),
    linkRecent: db.prepare(`SELECT ts, country, referrer, device, browser, os, is_bot FROM clicks
      WHERE link_id = ? ORDER BY ts DESC LIMIT ?`),
    linkBots: db.prepare('SELECT COUNT(*) AS n FROM clicks WHERE link_id = ? AND is_bot = 1'),
    insertKey: db.prepare('INSERT INTO api_keys (name, prefix, hash, created_at) VALUES (?, ?, ?, ?)'),
    keys: db.prepare('SELECT id, name, prefix, created_at, last_used_at FROM api_keys ORDER BY created_at DESC'),
    keyByHash: db.prepare('SELECT * FROM api_keys WHERE hash = ?'),
    touchKey: db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?'),
    deleteKey: db.prepare('DELETE FROM api_keys WHERE id = ?'),
    prune: db.prepare('DELETE FROM clicks WHERE ts < ?'),
    allLinksForExport: db.prepare(`SELECT slug, url, title, tags, created_at, expires_at, active, clicks FROM links ORDER BY created_at DESC`),
    allClicksForExport: db.prepare(`SELECT l.slug, c.ts, c.country, c.referrer, c.device, c.browser, c.os, c.is_bot
      FROM clicks c JOIN links l ON l.id = c.link_id ORDER BY c.ts DESC`)
  };

  function slugExists(slug) {
    return Boolean(q.countSlug.get(slug));
  }

  function uniqueSlug(candidate) {
    if (candidate) {
      if (slugExists(candidate)) throw new HttpError(409, `The slug "${candidate}" is already taken`);
      return candidate;
    }
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const slug = randomSlug(attempt < 8 ? 7 : 9);
      if (!slugExists(slug)) return slug;
    }
    throw new HttpError(500, 'Could not allocate a free slug');
  }

  function createLink(input) {
    const now = Date.now();
    const slug = uniqueSlug(input.slug);
    q.insertLink.run(
      slug,
      input.url,
      input.title ?? '',
      input.tags ?? '',
      now,
      now,
      input.expiresAt ?? null,
      input.active === false ? 0 : 1,
      input.passwordHash ?? null
    );
    return q.bySlug.get(slug);
  }

  function listLinks({ search = '', tag = '', status = 'all', limit = 100, offset = 0 } = {}) {
    const where = [];
    const params = [];
    if (search) {
      where.push('(slug LIKE ? OR url LIKE ? OR title LIKE ?)');
      const needle = `%${search.replaceAll('%', '\\%')}%`;
      params.push(needle, needle, needle);
    }
    if (tag) {
      where.push("(',' || tags || ',') LIKE ?");
      params.push(`%,${tag},%`);
    }
    if (status === 'active') {
      where.push('active = 1 AND (expires_at IS NULL OR expires_at > ?)');
      params.push(Date.now());
    }
    if (status === 'expired') {
      where.push('(active = 0 OR (expires_at IS NOT NULL AND expires_at <= ?))');
      params.push(Date.now());
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT * FROM links ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const total = db.prepare(`SELECT COUNT(*) AS n FROM links ${clause}`).get(...params).n;
    return { rows, total };
  }

  function recordClick(link, click) {
    const ts = click.ts ?? Date.now();
    q.insertClick.run(
      link.id, ts, click.visitor, click.country ?? '', click.referrer ?? '',
      click.ua ?? '', click.device ?? 'desktop', click.browser ?? '', click.os ?? '',
      click.isBot ? 1 : 0
    );
    if (!click.isBot) q.bumpClicks.run(link.id);
  }

  function series(linkId, days = 30) {
    const now = Date.now();
    const startDay = Math.floor((now - (days - 1) * 86400000) / 86400000) * 86400000;
    const rows = linkId
      ? q.seriesLink.all(startDay, linkId, startDay)
      : q.seriesAll.all(startDay, startDay);
    const map = new Map(rows.map((row) => [Number(row.day), { n: Number(row.n), u: Number(row.u ?? 0) }]));
    return Array.from({ length: days }, (_, index) => {
      const dayTs = startDay + index * 86400000;
      const hit = map.get(index);
      return { ts: dayTs, clicks: hit?.n ?? 0, visitors: hit?.u ?? 0 };
    });
  }

  function overview() {
    const today = Math.floor(Date.now() / 86400000) * 86400000;
    return {
      clicks: Number(q.totalClicks.get().n),
      visitors: Number(q.totalVisitors.get().n),
      bots: Number(q.totalBots.get().n),
      today: Number(q.clicksSince.get(today).n),
      activeLinks: Number(q.activeLinks.get().n),
      totalLinks: Number(q.totalLinks.get().n)
    };
  }

  function globalBreakdowns(days = 30) {
    const since = Date.now() - days * 86400000;
    return {
      sources: q.sourcesAll.all(since, 8).map(mapKey),
      countries: q.countriesAll.all(since, 8).map(mapKey),
      devices: q.devicesAll.all(since, 8).map(mapKey),
      topLinks: q.topLinks.all(6).map((row) => ({ ...row }))
    };
  }

  function linkStats(slug, days = 30) {
    const link = q.bySlug.get(slug);
    if (!link) return null;
    const since = Date.now() - (days - 1) * 86400000;
    const totals = q.clicksFor.get(link.id, since);
    return {
      link,
      totals: { clicks: Number(totals.n), visitors: Number(totals.u), bots: Number(q.linkBots.get(link.id).n) },
      series: series(link.id, days),
      sources: q.linkSources.all(link.id, since, 8).map(mapKey),
      countries: q.linkCountries.all(link.id, since, 8).map(mapKey),
      devices: q.linkDevices.all(link.id, since, 8).map(mapKey),
      browsers: q.linkBrowsers.all(link.id, since, 8).map(mapKey),
      recent: q.linkRecent.all(link.id, 25).map((row) => ({ ...row }))
    };
  }

  function mapKey(row) {
    return { key: row.k || '', clicks: Number(row.n) };
  }

  function createApiKey(name) {
    const prefix = randomSlug(4);
    const secret = randomSlug(28);
    const token = `slnk_${prefix}_${secret}`;
    q.insertKey.run(name || 'api', prefix, hashToken(token), Date.now());
    return { token, prefix, name: name || 'api' };
  }

  function findApiKey(token) {
    if (typeof token !== 'string' || !token.startsWith('slnk_')) return null;
    const key = q.keyByHash.get(hashToken(token));
    if (!key) return null;
    q.touchKey.run(Date.now(), key.id);
    return key;
  }

  function pruneOldClicks(days) {
    if (!days || days <= 0) return 0;
    return q.prune.run(Date.now() - days * 86400000).changes;
  }

  return {
    db,
    q,
    slugExists,
    createLink,
    listLinks,
    recordClick,
    series,
    overview,
    globalBreakdowns,
    linkStats,
    createApiKey,
    findApiKey,
    pruneOldClicks,
    linkForExport: () => q.allLinksForExport.all(),
    clicksForExport: () => q.allClicksForExport.all()
  };
}
