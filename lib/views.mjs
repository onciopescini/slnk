import { escapeHtml } from './util.mjs';

const ICONS = {
  copy: '<path d="M9 9h10v10H9z"/><path d="M5 15V5h10"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14h1M14 20h1M17 17h4v4h-4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  logout: '<path d="M15 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  key: '<circle cx="8" cy="12" r="4"/><path d="M12 12h9M17 12v4M20 12v3"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M4 19h16"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  power: '<path d="M12 3v9"/><path d="M6.5 6.5a8 8 0 1 0 11 0"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
  check: '<path d="M5 13l4 4L19 7"/>'
};

function icon(name, cls = '') {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
}

export function layout({ title, bodyClass = '', baseUrl = '', content, page = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/app.css">
</head>
<body class="${escapeHtml(bodyClass)}" data-page="${escapeHtml(page)}" data-base-url="${escapeHtml(baseUrl)}">
${content}
<script src="/app.js" defer></script>
</body>
</html>`;
}

function brand() {
  return `<a class="brand" href="/">
    <span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></span>
    <span class="brand-name">slnk<span class="brand-dot">.</span></span>
  </a>`;
}

function topBar({ active = 'links', baseUrl, apiEnabled = true }) {
  return `<header class="topbar">
    ${brand()}
    <nav class="topnav" aria-label="Primary">
      <a class="navlink ${active === 'links' ? 'is-active' : ''}" href="/admin">Links</a>
      ${apiEnabled ? `<a class="navlink ${active === 'keys' ? 'is-active' : ''}" href="/admin/keys">API keys</a>` : ''}
    </nav>
    <div class="topbar-right">
      <span class="basepill" title="Links are served from this origin"><span class="dot"></span>${escapeHtml(baseUrl.replace(/^https?:\/\//, ''))}</span>
      <form method="post" action="/logout" class="inline-form">
        <button class="iconbtn" type="submit" title="Sign out" aria-label="Sign out">${icon('logout')}</button>
      </form>
    </div>
  </header>`;
}

export function loginPage({ baseUrl, error = '', next = '/admin' }) {
  const content = `<main class="auth">
    <div class="auth-card">
      ${brand()}
      <h1>Sign in to your links</h1>
      <p class="muted">Self-hosted short links with first-party analytics.</p>
      ${error ? `<div class="alert" role="alert">${escapeHtml(error)}</div>` : ''}
      <form method="post" action="/login" class="stack">
        <input type="hidden" name="next" value="${escapeHtml(next)}">
        <label class="label" for="password">Admin password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
        <button class="btn btn-primary" type="submit">Sign in</button>
      </form>
      <p class="tiny muted">Password lives in <code>ADMIN_PASSWORD</code> or <code>data/admin-password.txt</code>.</p>
    </div>
  </main>`;
  return layout({ title: 'Sign in · slnk', bodyClass: 'auth-body', baseUrl, content, page: 'login' });
}

export function landingPage({ baseUrl }) {
  const content = `<main class="landing">
    <div class="landing-glow" aria-hidden="true"></div>
    <div class="landing-inner">
      ${brand()}
      <h1>Short links.<br><span class="accent">Your data.</span></h1>
      <p class="lede">A fast, self-hosted link shortener with click analytics, QR codes and a REST API. No trackers, no third parties, no per-click pricing.</p>
      <div class="landing-actions">
        <a class="btn btn-primary" href="/admin">Open dashboard</a>
        <a class="btn btn-ghost" href="/admin/keys">API reference</a>
      </div>
      <ul class="feature-row">
        <li>${icon('link')}Custom slugs</li>
        <li>${icon('chart')}First-party analytics</li>
        <li>${icon('qr')}QR codes</li>
        <li>${icon('key')}API keys</li>
      </ul>
      <div class="landing-code">
        <div class="landing-code-head"><span class="dot"></span>POST /api/links <span class="status">201 Created</span></div>
        <pre><code>curl -X POST ${escapeHtml(baseUrl)}/api/links \\
  -H "Authorization: Bearer slnk_..." \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://example.com","slug":"launch"}'</code></pre>
      </div>
    </div>
    <footer class="landing-foot">
      <span>${escapeHtml(baseUrl.replace(/^https?:\/\//, ''))}</span>
      <span>zero dependencies · your server</span>
    </footer>
  </main>`;
  return layout({ title: 'slnk · short links, your data', bodyClass: 'landing-body', baseUrl, content, page: 'landing' });
}

export function adminPage({ baseUrl }) {
  const content = `${topBar({ active: 'links', baseUrl })}
  <main class="wrap">
    <section class="hero">
      <div>
        <h1>Links</h1>
        <p class="muted">Everything you shorten, measured on your own server.</p>
      </div>
      <button class="btn btn-primary" id="new-link">${icon('plus')} New link</button>
    </section>

    <section class="statgrid" id="statgrid" aria-busy="true">
      ${statCard('clicks', 'Clicks', '—', 'All human clicks')}
      ${statCard('visitors', 'Unique visitors', '—', 'Deduplicated per link')}
      ${statCard('today', 'Clicks today', '—', 'Since 00:00 UTC')}
      ${statCard('links', 'Active links', '—', 'Ready to redirect')}
    </section>

    <section class="grid-2">
      <article class="panel">
        <div class="panel-head">
          <h2>Activity</h2>
          <div class="segmented" id="range-switch" role="group" aria-label="Range">
            <button data-days="14">14d</button>
            <button data-days="30" class="is-active">30d</button>
            <button data-days="90">90d</button>
          </div>
        </div>
        <div id="activity-chart" class="chart"></div>
      </article>
      <article class="panel">
        <div class="panel-head">
          <h2>Breakdown</h2>
          <div class="segmented" id="breakdown-switch" role="group" aria-label="Breakdown">
            <button data-kind="sources" class="is-active">Sources</button>
            <button data-kind="countries">Countries</button>
            <button data-kind="devices">Devices</button>
          </div>
        </div>
        <div id="breakdown" class="breakdown"></div>
      </article>
    </section>

    <section class="panel links-panel">
      <div class="panel-head links-head">
        <div>
          <h2>All links</h2>
          <p class="muted small" id="links-count">Loading…</p>
        </div>
        <div class="toolbar">
          <label class="searchbox">
            ${icon('search')}
            <input id="search" type="search" placeholder="Search slug, destination, title" autocomplete="off">
          </label>
          <select id="status-filter" aria-label="Filter by status">
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="expired">Inactive / expired</option>
          </select>
          <button class="btn btn-ghost btn-sm" id="export-links" title="Export links as CSV">${icon('download')} CSV</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="links-table">
          <thead>
            <tr><th>Short link</th><th>Destination</th><th class="num">Clicks</th><th>Last 14 days</th><th>Status</th><th class="actions-col"><span class="sr-only">Actions</span></th></tr>
          </thead>
          <tbody id="links-body">
            <tr><td colspan="6" class="empty">Loading…</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>

  <dialog id="create-dialog" class="dialog">
    <form method="dialog" class="dialog-close-form"><button class="iconbtn" aria-label="Close">✕</button></form>
    <h2>New short link</h2>
    <p class="muted small">Destinations are never fetched, so private URLs stay private.</p>
    <form id="create-form" class="stack">
      <label class="label" for="create-url">Destination URL</label>
      <input id="create-url" name="url" type="text" inputmode="url" placeholder="example.com/some/long/path" required autocomplete="off">
      <div>
        <label class="label" for="create-slug">Custom slug <span class="muted">(optional)</span></label>
        <div class="prefix-input">
          <span>${escapeHtml(baseUrl.replace(/^https?:\/\//, ''))}/</span>
          <input id="create-slug" name="slug" type="text" pattern="[A-Za-z0-9][A-Za-z0-9_-]{1,47}" placeholder="launch" autocomplete="off">
        </div>
      </div>
      <div class="row-2">
        <div>
          <label class="label" for="create-title">Title <span class="muted">(optional)</span></label>
          <input id="create-title" name="title" type="text" maxlength="120" placeholder="Spring campaign" autocomplete="off">
        </div>
        <div>
          <label class="label" for="create-expiry">Expires <span class="muted">(optional)</span></label>
          <input id="create-expiry" name="expiresAt" type="date">
        </div>
      </div>
      <label class="label" for="create-tags">Tags <span class="muted">(comma separated)</span></label>
      <input id="create-tags" name="tags" type="text" placeholder="campaign, print" autocomplete="off">
      <label class="label" for="create-password">Password <span class="muted">(optional)</span></label>
      <input id="create-password" name="password" type="password" autocomplete="new-password" placeholder="Protect this link">
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-close>Cancel</button>
        <button type="submit" class="btn btn-primary">Create link</button>
      </div>
    </form>
  </dialog>

  <dialog id="qr-dialog" class="dialog dialog-qr">
    <form method="dialog" class="dialog-close-form"><button class="iconbtn" aria-label="Close">✕</button></form>
    <h2>QR code</h2>
    <p class="muted small mono" id="qr-url"></p>
    <div class="qr-frame"><img id="qr-img" alt="QR code for short link" width="260" height="260"></div>
    <div class="dialog-actions">
      <a class="btn btn-ghost" id="qr-download" download="slnk-qr.png">${icon('download')} PNG</a>
      <a class="btn btn-ghost" id="qr-svg" download="slnk-qr.svg">SVG</a>
      <button class="btn btn-primary" data-close>Done</button>
    </div>
  </dialog>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>`;
  return layout({ title: 'Dashboard · slnk', bodyClass: 'app-body', baseUrl, content, page: 'dashboard' });
}

export function keysPage({ baseUrl }) {
  const content = `${topBar({ active: 'keys', baseUrl })}
  <main class="wrap">
    <section class="hero">
      <div>
        <h1>API keys</h1>
        <p class="muted">Programmatic access to create, update and read links. Keys are shown once.</p>
      </div>
    </section>
    <section class="grid-key">
      <article class="panel">
        <div class="panel-head"><h2>Create a key</h2></div>
        <form id="key-form" class="stack">
          <label class="label" for="key-name">Label</label>
          <input id="key-name" name="name" placeholder="CI deploy" maxlength="60" required>
          <button class="btn btn-primary" type="submit">${icon('plus')} Generate key</button>
        </form>
        <div id="new-key" class="new-key" hidden>
          <p class="label">Your new key</p>
          <div class="copyline"><code id="new-key-value"></code><button class="iconbtn" data-copy-target="new-key-value" title="Copy">${icon('copy')}</button></div>
          <p class="tiny muted">Store it now — only a hash is kept on the server.</p>
        </div>
      </article>
      <article class="panel">
        <div class="panel-head"><h2>Active keys</h2></div>
        <div id="keys-list" class="keys-list"><p class="empty">Loading…</p></div>
      </article>
    </section>
    <section class="panel api-docs">
      <div class="panel-head"><h2>Quick reference</h2></div>
      <pre class="code"><code>curl -X POST ${escapeHtml(baseUrl)}/api/links \\
  -H "Authorization: Bearer slnk_..." \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://example.com","slug":"hello"}'</code></pre>
      <div class="endpoints">
        <span><b>GET</b> /api/links</span>
        <span><b>POST</b> /api/links</span>
        <span><b>GET</b> /api/links/:slug</span>
        <span><b>PATCH</b> /api/links/:slug</span>
        <span><b>DELETE</b> /api/links/:slug</span>
        <span><b>GET</b> /api/overview</span>
        <span><b>GET</b> /api/export/clicks.csv</span>
      </div>
    </section>
  </main>
  <div id="toast" class="toast" role="status" aria-live="polite"></div>`;
  return layout({ title: 'API keys · slnk', bodyClass: 'app-body', baseUrl, content, page: 'keys' });
}

export function detailPage({ baseUrl, slug }) {
  const content = `${topBar({ active: 'links', baseUrl })}
  <main class="wrap" id="detail" data-slug="${escapeHtml(slug)}">
    <a class="backlink" href="/admin">${icon('arrowLeft')} All links</a>
    <section class="detail-head panel">
      <div class="detail-title">
        <div class="detail-kicker" id="detail-status">Loading…</div>
        <h1 class="mono" id="detail-title">/${escapeHtml(slug)}</h1>
        <a class="dest" id="detail-dest" href="#" target="_blank" rel="noopener noreferrer"></a>
      </div>
      <div class="detail-actions">
        <button class="btn btn-ghost btn-sm" data-copy-target="short-url">${icon('copy')} Copy</button>
        <button class="btn btn-ghost btn-sm" id="detail-qr">${icon('qr')} QR</button>
        <a class="btn btn-ghost btn-sm" id="detail-open" target="_blank" rel="noopener noreferrer">${icon('external')} Open</a>
        <a class="btn btn-ghost btn-sm" id="detail-csv">${icon('download')} CSV</a>
        <button class="btn btn-ghost btn-sm" id="detail-edit">${icon('edit')} Edit</button>
        <button class="btn btn-ghost btn-sm" id="detail-toggle">${icon('power')} <span>Disable</span></button>
        <button class="btn btn-danger btn-sm" id="detail-delete">${icon('trash')} Delete</button>
      </div>
      <p class="mono shorturl" id="short-url"></p>
      <dl class="meta-row" id="detail-meta"></dl>
    </section>

    <section class="statgrid" id="detail-stats">
      ${statCard('d-clicks', 'Clicks', '—', 'Human clicks')}
      ${statCard('d-visitors', 'Unique visitors', '—', 'Deduplicated')}
      ${statCard('d-bots', 'Bot hits', '—', 'Filtered out')}
      ${statCard('d-created', 'Created', '—', 'Local time')}
    </section>

    <section class="grid-2">
      <article class="panel">
        <div class="panel-head">
          <h2>Activity</h2>
          <div class="segmented" id="detail-range" role="group" aria-label="Range">
            <button data-days="14">14d</button>
            <button data-days="30" class="is-active">30d</button>
            <button data-days="90">90d</button>
          </div>
        </div>
        <div id="detail-chart" class="chart"></div>
      </article>
      <article class="panel">
        <div class="panel-head"><h2>Sources &amp; devices</h2></div>
        <div class="breakdown-grid">
          <div id="detail-sources"></div>
          <div id="detail-countries"></div>
          <div id="detail-devices"></div>
          <div id="detail-browsers"></div>
        </div>
      </article>
    </section>

    <section class="panel">
      <div class="panel-head"><h2>Recent clicks</h2><span class="muted small" id="detail-recent-count"></span></div>
      <div class="table-wrap">
        <table class="clicks-table">
          <thead><tr><th>When</th><th>Country</th><th>Source</th><th>Device</th><th>Browser</th><th>OS</th></tr></thead>
          <tbody id="detail-recent"><tr><td colspan="6" class="empty">Loading…</td></tr></tbody>
        </table>
      </div>
    </section>
  </main>

  <dialog id="qr-dialog" class="dialog dialog-qr">
    <form method="dialog" class="dialog-close-form"><button class="iconbtn" aria-label="Close">✕</button></form>
    <h2>QR code</h2>
    <p class="muted small mono" id="qr-url"></p>
    <div class="qr-frame"><img id="qr-img" alt="QR code for short link" width="260" height="260"></div>
    <div class="dialog-actions">
      <a class="btn btn-ghost" id="qr-download" download="slnk-qr.png">${icon('download')} PNG</a>
      <a class="btn btn-ghost" id="qr-svg" download="slnk-qr.svg">SVG</a>
      <button class="btn btn-primary" data-close>Done</button>
    </div>
  </dialog>

  <dialog id="edit-dialog" class="dialog">
    <form method="dialog" class="dialog-close-form"><button class="iconbtn" aria-label="Close">✕</button></form>
    <h2>Edit link</h2>
    <form id="edit-form" class="stack">
      <label class="label" for="edit-url">Destination URL</label>
      <input id="edit-url" name="url" type="text" required>
      <label class="label" for="edit-title">Title</label>
      <input id="edit-title" name="title" type="text" maxlength="120">
      <label class="label" for="edit-tags">Tags</label>
      <input id="edit-tags" name="tags" type="text">
      <label class="label" for="edit-expiry">Expires</label>
      <input id="edit-expiry" name="expiresAt" type="date">
      <label class="label" for="edit-password">Password <span class="muted">(leave empty to keep, type "none" to remove)</span></label>
      <input id="edit-password" name="password" type="text" autocomplete="off" placeholder="••••••••">
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-close>Cancel</button>
        <button type="submit" class="btn btn-primary">Save changes</button>
      </div>
    </form>
  </dialog>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>`;
  return layout({ title: `/${slug} · slnk`, bodyClass: 'app-body', baseUrl, content, page: 'detail' });
}

function statCard(id, label, value, hint) {
  return `<article class="stat">
    <p class="stat-label">${escapeHtml(label)}</p>
    <p class="stat-value" id="${escapeHtml(id)}">${escapeHtml(value)}</p>
    <p class="stat-hint">${escapeHtml(hint)}</p>
  </article>`;
}

export function unlockPage({ slug, title, targetHost, error = '' }) {
  const content = `<main class="auth">
    <div class="auth-card">
      ${brand()}
      <h1>Protected link</h1>
      <p class="muted">${title ? `<strong>${escapeHtml(title)}</strong><br>` : ''}Enter the password to continue to <span class="mono">${escapeHtml(targetHost)}</span>.</p>
      ${error ? `<div class="alert" role="alert">${escapeHtml(error)}</div>` : ''}
      <form method="post" action="/${encodeURIComponent(slug)}/unlock" class="stack">
        <label class="label" for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="off" required autofocus>
        <button class="btn btn-primary" type="submit">Continue</button>
      </form>
    </div>
  </main>`;
  return layout({ title: 'Protected link · slnk', bodyClass: 'auth-body', content, page: 'unlock' });
}

export function errorPage({ status, heading, message, baseUrl = '' }) {
  const content = `<main class="auth">
    <div class="auth-card">
      ${brand()}
      <p class="error-code mono">${status}</p>
      <h1>${escapeHtml(heading)}</h1>
      <p class="muted">${escapeHtml(message)}</p>
      <a class="btn btn-ghost" href="/">Go home</a>
    </div>
  </main>`;
  return layout({ title: `${status} · slnk`, bodyClass: 'auth-body', baseUrl, content, page: 'error' });
}
