(() => {
  const body = document.body;
  const page = body.dataset.page;
  const baseUrl = (body.dataset.baseUrl || window.location.origin).replace(/\/$/, '');
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const ICONS = {
    copy: '<path d="M9 9h10v10H9z"/><path d="M5 15V5h10"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14h1M14 20h1M17 17h4v4h-4"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    check: '<path d="M5 13l4 4L19 7"/>',
    power: '<path d="M12 3v9"/><path d="M6.5 6.5a8 8 0 1 0 11 0"/>'
  };

  const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));

  const number = new Intl.NumberFormat(undefined);
  const nf = (value) => number.format(Number(value) || 0);
  const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  const fullDate = new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit'
  });
  let regionNames = null;
  try {
    regionNames = new Intl.DisplayNames(undefined, { type: 'region' });
  } catch {
    regionNames = null;
  }

  const countryName = (code) => {
    if (!code) return 'Unknown';
    if (regionNames) {
      try {
        return regionNames.of(code) || code;
      } catch {
        return code;
      }
    }
    return code;
  };

  const toastEl = $('#toast');
  let toastTimer = null;
  function toast(message, isError = false) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.toggle('err', isError);
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      area.remove();
      return ok;
    }
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(options.headers || {}) },
      ...options
    });
    if (response.status === 401) {
      window.location.href = '/login';
      throw new Error('Unauthorized');
    }
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      const message = data?.error || data?.message || `Request failed (${response.status})`;
      throw new Error(message);
    }
    return data;
  }

  const shortUrlFor = (slug) => `${baseUrl}/${slug}`;

  function debounce(fn, wait) {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  }

  document.addEventListener('click', async (event) => {
    const copyBtn = event.target.closest('[data-copy], [data-copy-target]');
    if (copyBtn) {
      let value = copyBtn.dataset.copy;
      if (!value && copyBtn.dataset.copyTarget) {
        const target = document.getElementById(copyBtn.dataset.copyTarget);
        value = target ? target.textContent : '';
      }
      if (value) {
        const ok = await copyText(value.trim());
        if (ok) {
          toast('Copied to clipboard');
          copyBtn.classList.add('is-done');
          setTimeout(() => copyBtn.classList.remove('is-done'), 1200);
        } else {
          toast('Could not copy', true);
        }
      }
      return;
    }
    const closeBtn = event.target.closest('[data-close]');
    if (closeBtn) {
      const dialog = closeBtn.closest('dialog');
      if (dialog) dialog.close();
    }
  });

  $$('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  function openDialog(id) {
    const dialog = document.getElementById(id);
    if (!dialog) return null;
    dialog.showModal();
    return dialog;
  }

  function statusOf(link) {
    if (!link.active) return { cls: 'off', label: 'Disabled' };
    if (link.expires_at && link.expires_at <= Date.now()) return { cls: 'exp', label: 'Expired' };
    return { cls: 'ok', label: 'Active' };
  }

  function badgeHtml(link) {
    const status = statusOf(link);
    let out = `<span class="badge ${status.cls}">${status.label}</span>`;
    if (link.password || link.password_hash) out += ' <span class="badge lock">Password</span>';
    return out;
  }

  function barChart(series, options = {}) {
    const data = series && series.length ? series : [];
    const width = Math.max(280, Math.round(options.width || 640));
    const height = options.height || 190;
    const pad = { top: 14, right: 6, bottom: 22, left: 30 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const max = Math.max(1, ...data.map((point) => point.clicks));
    const ticks = max <= 8 ? Math.min(4, max) : 3;
    const slot = innerW / Math.max(1, data.length);
    const barW = Math.max(1.5, slot - Math.max(1.5, slot * 0.22));
    const grid = [];
    for (let i = 0; i <= ticks; i += 1) {
      const value = Math.round((max / ticks) * i);
      const y = pad.top + innerH - (value / max) * innerH;
      grid.push(`<line class="gridline" x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"/>`);
      grid.push(`<text class="axis" x="${pad.left - 7}" y="${(y + 3).toFixed(1)}" text-anchor="end">${value}</text>`);
    }
    const maxLabels = Math.max(2, Math.min(data.length, Math.floor(innerW / 72)));
    const labelIndexes = new Set();
    const labelStep = (data.length - 1) / (maxLabels - 1);
    for (let i = 0; i < maxLabels; i += 1) labelIndexes.add(Math.round(i * labelStep));
    const bars = [];
    const labels = [];
    data.forEach((point, index) => {
      const x = pad.left + index * slot + (slot - barW) / 2;
      const barH = point.clicks > 0 ? Math.max(2, (point.clicks / max) * innerH) : 2;
      const y = pad.top + innerH - barH;
      const cls = point.clicks > 0 ? 'bar' : 'bar bar-empty';
      bars.push(`<rect class="${cls}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="2"><title>${esc(shortDate.format(new Date(point.ts)))} — ${nf(point.clicks)} clicks · ${nf(point.visitors)} visitors</title></rect>`);
      if (labelIndexes.has(index)) {
        let anchor = 'middle';
        let labelX = x + barW / 2;
        if (labelX + 22 > width) {
          anchor = 'end';
          labelX = width - 2;
        } else if (labelX - 22 < 0) {
          anchor = 'start';
          labelX = 2;
        }
        labels.push(`<text class="axis" x="${labelX.toFixed(1)}" y="${height - 5}" text-anchor="${anchor}">${esc(shortDate.format(new Date(point.ts)))}</text>`);
      }
    });
    const total = data.reduce((sum, point) => sum + point.clicks, 0);
    const empty = total === 0 ? `<text class="empty-note" x="${width / 2}" y="${height / 2}" text-anchor="middle">No clicks in this range yet</text>` : '';
    return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Clicks over time">
      <defs><linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#d8ff79"/><stop offset="100%" stop-color="#7ea827"/>
      </linearGradient></defs>
      ${grid.join('')}
      ${bars.join('')}
      ${labels.join('')}
      ${empty}
    </svg>`;
  }

  function drawChart(id, series) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = barChart(series, { width: el.clientWidth });
  }

  function sparkline(series) {
    const data = (series || []).slice(-14);
    const width = 92;
    const height = 26;
    const gap = 2;
    const barW = Math.max(2, (width - gap * (data.length - 1)) / data.length);
    const max = Math.max(1, ...data.map((point) => point.clicks));
    const total = data.reduce((sum, point) => sum + point.clicks, 0);
    const bars = data.map((point, index) => {
      const h = point.clicks > 0 ? Math.max(2.5, (point.clicks / max) * (height - 3)) : 2;
      const x = index * (barW + gap);
      const cls = index === data.length - 1 && point.clicks > 0 ? 'hot' : '';
      return `<rect class="${cls}" x="${x.toFixed(1)}" y="${(height - h).toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1.2"><title>${nf(point.clicks)} clicks</title></rect>`;
    }).join('');
    return `<svg class="spark" viewBox="0 0 ${width} ${height}" aria-label="${nf(total)} clicks in 14 days">${bars}</svg>`;
  }

  function breakdownHtml(items, options = {}) {
    const rows = (items || []).filter((item) => item.clicks > 0);
    if (!rows.length) return '<p class="empty">No data yet</p>';
    const max = Math.max(...rows.map((item) => item.clicks));
    const total = rows.reduce((sum, item) => sum + item.clicks, 0);
    const label = options.countries ? countryName : (value) => value || 'Direct';
    return rows.slice(0, 6).map((item) => {
      const name = label(item.key);
      const share = total ? Math.round((item.clicks / total) * 100) : 0;
      return `<div class="bd-row">
        <div class="bd-top"><span class="bd-name" title="${esc(name)}">${esc(name)}</span><span class="bd-count">${nf(item.clicks)} · ${share}%</span></div>
        <div class="bd-bar"><span style="width:${Math.max(2, (item.clicks / max) * 100).toFixed(1)}%"></span></div>
      </div>`;
    }).join('');
  }

  function renderRecent(rows) {
    if (!rows || !rows.length) return '<tr><td colspan="6" class="empty">No clicks recorded yet.</td></tr>';
    return rows.map((click) => {
      const device = click.device === 'bot' ? 'Bot' : click.device.charAt(0).toUpperCase() + click.device.slice(1);
      return `<tr class="${click.is_bot ? 'bot-row' : ''}">
        <td class="mono">${esc(fullDate.format(new Date(click.ts)))}</td>
        <td>${click.country ? `${esc(countryName(click.country))} <span class="muted mono tiny">${esc(click.country)}</span>` : '<span class="muted">Unknown</span>'}</td>
        <td>${click.referrer ? esc(click.referrer) : '<span class="muted">Direct</span>'}</td>
        <td>${esc(device)}</td>
        <td>${esc(click.browser || '—')}</td>
        <td class="muted">${esc(click.os || '—')}</td>
      </tr>`;
    }).join('');
  }

  function renderStatMap(map) {
    for (const [id, value] of Object.entries(map)) {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    }
  }

  function bindSwitch(containerId, onPick) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      $$('button', container).forEach((item) => item.classList.toggle('is-active', item === button));
      onPick(button);
    });
  }

  function initDashboard() {
    let days = 30;
    let kind = 'sources';
    let search = '';
    let status = 'all';
    let breakdowns = { sources: [], countries: [], devices: [] };
    let currentSeries = null;

    async function loadOverview() {
      const data = await api(`/api/overview?days=${days}`);
      breakdowns = data;
      renderStatMap({
        clicks: nf(data.overview.clicks),
        visitors: nf(data.overview.visitors),
        today: nf(data.overview.today),
        links: nf(data.overview.activeLinks)
      });
      currentSeries = data.series;
      drawChart('activity-chart', currentSeries);
      renderBreakdown();
    }

    function renderBreakdown() {
      const items = breakdowns[kind] || [];
      $('#breakdown').innerHTML = breakdownHtml(items, { countries: kind === 'countries' });
    }

    async function loadLinks() {
      const params = new URLSearchParams({ limit: '200', status });
      if (search) params.set('search', search);
      const data = await api(`/api/links?${params}`);
      const tbody = $('#links-body');
      $('#links-count').textContent = `${nf(data.total)} ${data.total === 1 ? 'link' : 'links'}${search ? ` matching “${search}”` : ''}`;
      if (!data.links.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty"><span class="empty-strong">No links here yet.</span><br>Create your first short link to start collecting clicks.</td></tr>`;
        return;
      }
      tbody.innerHTML = data.links.map((link) => {
        const created = shortDate.format(new Date(link.created_at));
        const title = link.title || link.url.replace(/^https?:\/\/(www\.)?/, '');
        return `<tr data-slug="${esc(link.slug)}">
          <td>
            <div class="link-cell">
              <div>
                <a class="link-slug" href="/admin/links/${esc(link.slug)}">/${esc(link.slug)}</a>
                <div class="link-sub">${esc(title)}</div>
              </div>
            </div>
          </td>
          <td class="dest-cell"><a class="dest-url" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">${esc(link.url)}</a></td>
          <td class="num clicks-cell">${nf(link.clicks)}</td>
          <td>${sparkline(link.series)}</td>
          <td>${badgeHtml(link)}<div class="link-sub">${esc(created)}</div></td>
          <td>
            <div class="row-actions">
              <button class="iconbtn" data-copy="${esc(shortUrlFor(link.slug))}" title="Copy short link" aria-label="Copy short link">${icon('copy')}</button>
              <button class="iconbtn" data-qr="${esc(link.slug)}" title="QR code" aria-label="QR code">${icon('qr')}</button>
              <a class="iconbtn" href="/admin/links/${esc(link.slug)}" title="Analytics" aria-label="Analytics">${icon('chart')}</a>
              <button class="iconbtn" data-delete="${esc(link.slug)}" title="Delete" aria-label="Delete">${icon('trash')}</button>
            </div>
          </td>
        </tr>`;
      }).join('');
    }

    async function refresh() {
      try {
        await Promise.all([loadOverview(), loadLinks()]);
      } catch (error) {
        toast(error.message, true);
      }
    }

    bindSwitch('range-switch', (button) => {
      days = Number(button.dataset.days);
      loadOverview().catch((error) => toast(error.message, true));
    });

    bindSwitch('breakdown-switch', (button) => {
      kind = button.dataset.kind;
      renderBreakdown();
    });

    const searchInput = $('#search');
    if (searchInput) {
      searchInput.addEventListener('input', debounce(() => {
        search = searchInput.value.trim();
        loadLinks().catch((error) => toast(error.message, true));
      }, 260));
    }

    const statusSelect = $('#status-filter');
    if (statusSelect) {
      statusSelect.addEventListener('change', () => {
        status = statusSelect.value;
        loadLinks().catch((error) => toast(error.message, true));
      });
    }

    $('#export-links')?.addEventListener('click', () => {
      window.location.href = '/api/export/links.csv';
    });

    const createDialog = $('#create-dialog');
    $('#new-link')?.addEventListener('click', () => {
      const form = $('#create-form');
      form.reset();
      createDialog.showModal();
      setTimeout(() => $('#create-url')?.focus(), 40);
    });

    $('#create-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = Object.fromEntries(new FormData(form).entries());
      const button = $('button[type="submit"]', form);
      button.disabled = true;
      try {
        const created = await api('/api/links', {
          method: 'POST',
          body: JSON.stringify({
            url: data.url,
            slug: data.slug || undefined,
            title: data.title || undefined,
            tags: data.tags || undefined,
            expiresAt: data.expiresAt ? new Date(`${data.expiresAt}T23:59:59Z`).toISOString() : undefined,
            password: data.password || undefined
          })
        });
        createDialog.close();
        toast(`Created ${shortUrlFor(created.slug).replace(/^https?:\/\//, '')}`);
        await refresh();
      } catch (error) {
        toast(error.message, true);
      } finally {
        button.disabled = false;
      }
    });

    document.addEventListener('click', async (event) => {
      const qrBtn = event.target.closest('[data-qr]');
      if (qrBtn) {
        const slug = qrBtn.dataset.qr;
        const url = shortUrlFor(slug);
        $('#qr-url').textContent = url;
        $('#qr-img').src = `/qr/${encodeURIComponent(slug)}.png?scale=8`;
        $('#qr-download').href = `/qr/${encodeURIComponent(slug)}.png?scale=12`;
        $('#qr-svg').href = `/qr/${encodeURIComponent(slug)}.svg`;
        openDialog('qr-dialog');
        return;
      }
      const deleteBtn = event.target.closest('[data-delete]');
      if (deleteBtn) {
        const slug = deleteBtn.dataset.delete;
        if (!window.confirm(`Delete /${slug} and all of its analytics?`)) return;
        try {
          await api(`/api/links/${encodeURIComponent(slug)}`, { method: 'DELETE' });
          toast('Link deleted');
          await refresh();
        } catch (error) {
          toast(error.message, true);
        }
      }
    });

    window.addEventListener('resize', debounce(() => {
      if (currentSeries) drawChart('activity-chart', currentSeries);
    }, 150));

    refresh();
    setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadOverview().catch(() => {});
      }
    }, 60000);
  }

  function initDetail() {
    const root = $('#detail');
    if (!root) return;
    const slug = root.dataset.slug;
    let days = 30;
    let link = null;
    let currentSeries = null;

    function renderHeader(data) {
      link = data.link;
      const status = statusOf(link);
      $('#detail-status').innerHTML = badgeHtml(link);
      const dest = $('#detail-dest');
      dest.textContent = link.url;
      dest.href = link.url;
      $('#short-url').textContent = shortUrlFor(link.slug);
      $('#detail-open').href = shortUrlFor(link.slug);
      $('#detail-csv').href = `/api/links/${encodeURIComponent(link.slug)}/clicks.csv`;
      const toggle = $('#detail-toggle');
      $('span', toggle).textContent = link.active ? 'Disable' : 'Enable';
      const meta = [];
      meta.push(`<div><dt>Created</dt><dd>${esc(fullDate.format(new Date(link.created_at)))}</dd></div>`);
      if (link.expires_at) meta.push(`<div><dt>Expires</dt><dd>${esc(fullDate.format(new Date(link.expires_at)))}</dd></div>`);
      if (link.tags) meta.push(`<div><dt>Tags</dt><dd>${esc(link.tags.split(',').join(' · '))}</dd></div>`);
      meta.push(`<div><dt>Visibility</dt><dd>${link.password ? 'password protected' : 'public'}</dd></div>`);
      $('#detail-meta').innerHTML = meta.join('');
      if (!link.title) link.title = '';
      return status;
    }

    function render(data) {
      renderHeader(data);
      renderStatMap({
        'd-clicks': nf(data.totals.clicks),
        'd-visitors': nf(data.totals.visitors),
        'd-bots': nf(data.totals.bots),
        'd-created': shortDate.format(new Date(data.link.created_at))
      });
      currentSeries = data.series;
      drawChart('detail-chart', currentSeries);
      $('#detail-sources').innerHTML = `<h3>Sources</h3>${breakdownHtml(data.sources)}`;
      $('#detail-countries').innerHTML = `<h3>Countries</h3>${breakdownHtml(data.countries, { countries: true })}`;
      $('#detail-devices').innerHTML = `<h3>Devices</h3>${breakdownHtml(data.devices)}`;
      $('#detail-browsers').innerHTML = `<h3>Browsers</h3>${breakdownHtml(data.browsers)}`;
      const humans = data.recent.filter((click) => !click.is_bot);
      $('#detail-recent-count').textContent = `${nf(data.recent.length)} events`;
      $('#detail-recent').innerHTML = renderRecent(data.recent);
    }

    async function load() {
      const data = await api(`/api/links/${encodeURIComponent(slug)}?days=${days}`);
      render(data);
    }

    bindSwitch('detail-range', (button) => {
      days = Number(button.dataset.days);
      load().catch((error) => toast(error.message, true));
    });

    $('#detail-qr')?.addEventListener('click', () => {
      const url = shortUrlFor(slug);
      $('#qr-url').textContent = url;
      $('#qr-img').src = `/qr/${encodeURIComponent(slug)}.png?scale=8`;
      $('#qr-download').href = `/qr/${encodeURIComponent(slug)}.png?scale=12`;
      $('#qr-svg').href = `/qr/${encodeURIComponent(slug)}.svg`;
      openDialog('qr-dialog');
    });

    $('#detail-csv')?.addEventListener('click', () => {
      window.location.href = `/api/links/${encodeURIComponent(slug)}/clicks.csv`;
    });

    $('#detail-toggle')?.addEventListener('click', async () => {
      try {
        await api(`/api/links/${encodeURIComponent(slug)}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: !link.active })
        });
        toast(link.active ? 'Link disabled' : 'Link enabled');
        await load();
      } catch (error) {
        toast(error.message, true);
      }
    });

    $('#detail-delete')?.addEventListener('click', async () => {
      if (!window.confirm(`Delete /${slug} and all of its analytics?`)) return;
      try {
        await api(`/api/links/${encodeURIComponent(slug)}`, { method: 'DELETE' });
        window.location.href = '/admin';
      } catch (error) {
        toast(error.message, true);
      }
    });

    const editDialog = $('#edit-dialog');
    $('#detail-edit')?.addEventListener('click', () => {
      if (!link) return;
      $('#edit-url').value = link.url;
      $('#edit-title').value = link.title || '';
      $('#edit-tags').value = link.tags || '';
      $('#edit-expiry').value = link.expires_at ? new Date(link.expires_at).toISOString().slice(0, 10) : '';
      $('#edit-password').value = '';
      editDialog.showModal();
    });

    $('#edit-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const payload = {
        url: data.url,
        title: data.title || '',
        tags: data.tags || '',
        expiresAt: data.expiresAt ? new Date(`${data.expiresAt}T23:59:59Z`).toISOString() : null
      };
      if (data.password) payload.password = data.password;
      try {
        await api(`/api/links/${encodeURIComponent(slug)}`, { method: 'PATCH', body: JSON.stringify(payload) });
        editDialog.close();
        toast('Link updated');
        await load();
      } catch (error) {
        toast(error.message, true);
      }
    });

    window.addEventListener('resize', debounce(() => {
      if (currentSeries) drawChart('detail-chart', currentSeries);
    }, 150));

    load().catch((error) => {
      if (error.message !== 'Unauthorized') toast(error.message, true);
    });
  }

  function initKeys() {
    async function loadKeys() {
      const data = await api('/api/keys');
      const list = $('#keys-list');
      if (!data.keys.length) {
        list.innerHTML = '<p class="empty">No API keys yet.</p>';
        return;
      }
      list.innerHTML = data.keys.map((key) => `<div class="key-row">
        <div class="key-meta">
          <div class="key-name">${esc(key.name)}</div>
          <div class="key-prefix">slnk_${esc(key.prefix)}_•••• · created ${esc(shortDate.format(new Date(key.created_at)))}${key.last_used_at ? ` · last used ${esc(shortDate.format(new Date(key.last_used_at)))}` : ''}</div>
        </div>
        <button class="iconbtn" data-revoke="${key.id}" title="Revoke key" aria-label="Revoke key">${icon('trash')}</button>
      </div>`).join('');
    }

    $('#key-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = $('#key-name').value.trim();
      try {
        const data = await api('/api/keys', { method: 'POST', body: JSON.stringify({ name }) });
        $('#new-key').hidden = false;
        $('#new-key-value').textContent = data.token;
        toast('API key created');
        $('#key-form').reset();
        await loadKeys();
      } catch (error) {
        toast(error.message, true);
      }
    });

    document.addEventListener('click', async (event) => {
      const revoke = event.target.closest('[data-revoke]');
      if (!revoke) return;
      if (!window.confirm('Revoke this API key? Apps using it will stop working.')) return;
      try {
        await api(`/api/keys/${revoke.dataset.revoke}`, { method: 'DELETE' });
        toast('Key revoked');
        await loadKeys();
      } catch (error) {
        toast(error.message, true);
      }
    });

    loadKeys().catch((error) => toast(error.message, true));
  }

  if (page === 'dashboard') initDashboard();
  else if (page === 'detail') initDetail();
  else if (page === 'keys') initKeys();
})();
