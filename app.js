// Subscription Cleaner — runs inside youtube.com (MAIN world).
// YouTube enforces Trusted Types, so this file never uses innerHTML or DOMParser:
// every element is built with createElement / textContent.
(() => {
  if (window.__subCleaner) { window.__subCleaner.show(); return; }

  // ---------- YouTube internals ----------
  const cfg = (k) => (window.ytcfg && window.ytcfg.get ? window.ytcfg.get(k) : undefined);
  if (!cfg('INNERTUBE_CONTEXT')) {
    alert('Subscription Cleaner: could not read YouTube settings. Reload the page and try again.');
    return;
  }
  if (!cfg('LOGGED_IN')) {
    alert('Subscription Cleaner: sign in to YouTube first.');
    return;
  }
  const CTX = JSON.parse(JSON.stringify(cfg('INNERTUBE_CONTEXT')));
  CTX.client.hl = 'en'; // so relative dates like "3 weeks ago" are parseable

  const getCookie = (name) => {
    const m = document.cookie.match('(?:^|;\\s*)' + name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&') + '=([^;]*)');
    return m ? decodeURIComponent(m[1]) : null;
  };
  async function sha1(str) {
    const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(str));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function authHeader() {
    const ts = Math.floor(Date.now() / 1000);
    const pairs = [
      ['SAPISIDHASH', getCookie('SAPISID') || getCookie('__Secure-3PAPISID')],
      ['SAPISID1PHASH', getCookie('__Secure-1PAPISID')],
      ['SAPISID3PHASH', getCookie('__Secure-3PAPISID')],
    ];
    const parts = [];
    for (const [label, val] of pairs) {
      if (val) parts.push(`${label} ${ts}_${await sha1(`${ts} ${val} ${location.origin}`)}`);
    }
    return parts.join(' ');
  }
  async function innertube(endpoint, body) {
    const headers = {
      'Content-Type': 'application/json',
      'X-Origin': location.origin,
      'X-Goog-AuthUser': String(cfg('SESSION_INDEX') ?? 0),
      'X-Youtube-Client-Name': String(cfg('INNERTUBE_CONTEXT_CLIENT_NAME') ?? 1),
      'X-Youtube-Client-Version': String(cfg('INNERTUBE_CLIENT_VERSION') ?? CTX.client.clientVersion),
    };
    const auth = await authHeader();
    if (auth) headers.Authorization = auth;
    const pageId = cfg('DELEGATED_SESSION_ID');
    if (pageId) headers['X-Goog-PageId'] = pageId;
    const key = cfg('INNERTUBE_API_KEY');
    const url = `/youtubei/v1/${endpoint}?prettyPrint=false${key ? '&key=' + key : ''}`;
    const res = await fetch(url, {
      method: 'POST', credentials: 'include', headers,
      body: JSON.stringify({ context: CTX, ...body }),
    });
    if (!res.ok) throw new Error(`${endpoint}: HTTP ${res.status}`);
    return res.json();
  }

  const text = (x) => (x == null ? '' : typeof x === 'string' ? x
    : x.simpleText ?? x.content ?? (x.runs ? x.runs.map((r) => r.text).join('') : ''));

  // Depth-first walk in document order.
  function walk(node, fn) {
    if (!node || typeof node !== 'object') return false;
    if (fn(node) === true) return true;
    for (const k in node) if (walk(node[k], fn)) return true;
    return false;
  }

  // ---------- Subscriptions ----------
  async function fetchSubscriptions(onProgress) {
    const found = new Map();
    let data = await innertube('browse', { browseId: 'FEchannels' });
    for (let guard = 0; guard < 500; guard++) {
      let token = null;
      walk(data, (n) => {
        const r = n.channelRenderer;
        if (r && r.channelId && !found.has(r.channelId)) {
          const texts = [text(r.subscriberCountText), text(r.videoCountText)];
          const thumbs = (r.thumbnail && r.thumbnail.thumbnails) || [];
          let thumb = thumbs.length ? thumbs[thumbs.length - 1].url : '';
          if (thumb.startsWith('//')) thumb = 'https:' + thumb;
          const base = r.navigationEndpoint && r.navigationEndpoint.browseEndpoint
            && r.navigationEndpoint.browseEndpoint.canonicalBaseUrl;
          found.set(r.channelId, {
            id: r.channelId,
            title: text(r.title) || r.channelId,
            url: 'https://www.youtube.com' + (base || '/channel/' + r.channelId),
            thumb,
            subs: texts.find((t) => /subscriber/i.test(t)) || '',
          });
        }
        const c = n.continuationCommand;
        if (c && c.token) token = c.token;
      });
      onProgress(found.size);
      if (!token) break;
      data = await innertube('browse', { continuation: token });
    }
    return [...found.values()];
  }

  // ---------- Last upload ----------
  const DAY = 86400000;
  const UNIT_MS = { second: 1000, minute: 60000, hour: 3600000, day: DAY, week: 7 * DAY, month: 30.44 * DAY, year: 365.25 * DAY };
  const decodeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');

  async function lastUploadFromRss(id) {
    const res = await fetch(`/feeds/videos.xml?channel_id=${id}`, { credentials: 'omit' });
    if (!res.ok) throw new Error('rss ' + res.status);
    const xml = await res.text();
    const entries = xml.split('<entry>').slice(1);
    if (!entries.length) return { last: null };
    let best = null;
    for (const e of entries) {
      const pub = Date.parse((e.match(/<published>([^<]+)<\/published>/) || [])[1]);
      if (!isNaN(pub) && (!best || pub > best.last)) {
        best = {
          last: pub,
          videoTitle: decodeXml((e.match(/<title>([^<]*)<\/title>/) || [])[1] || ''),
          videoId: (e.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1] || '',
          approx: false,
        };
      }
    }
    return best || { last: null };
  }

  function parseAgo(s) {
    const m = /(\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago/i.exec(s || '');
    return m ? Date.now() - (+m[1]) * UNIT_MS[m[2].toLowerCase()] : null;
  }

  // Fallback when the RSS feed is unavailable: read the channel's Videos tab.
  async function lastUploadFromVideosTab(id) {
    const data = await innertube('browse', { browseId: id, params: 'EgZ2aWRlb3PyBgQKAjoA' });
    let hit = null;
    walk(data, (n) => {
      if (n.videoRenderer) {
        const v = n.videoRenderer;
        const t = parseAgo(text(v.publishedTimeText));
        if (t) { hit = { last: t, videoTitle: text(v.title), videoId: v.videoId, approx: true }; return true; }
      }
      if (n.lockupViewModel) {
        const l = n.lockupViewModel;
        let t = null;
        walk(l, (m) => { if (typeof m.content === 'string') { t = parseAgo(m.content); if (t) return true; } });
        if (t) {
          const title = l.metadata && l.metadata.lockupMetadataViewModel && text(l.metadata.lockupMetadataViewModel.title);
          hit = { last: t, videoTitle: title || '', videoId: l.contentId || '', approx: true };
          return true;
        }
      }
    });
    return hit || { last: null };
  }

  async function lastUpload(id) {
    try {
      const r = await lastUploadFromRss(id);
      if (r.last) return r;
    } catch (_) { /* fall through */ }
    return lastUploadFromVideosTab(id);
  }

  // Cache dates for 24h so reopening the panel is instant.
  const CACHE_KEY = 'subCleanerCache:v1';
  const CACHE_TTL = DAY;
  const loadCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (_) { return {}; } };
  let cache = loadCache();
  const saveCache = () => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (_) { /* quota */ } };

  async function pool(items, size, fn) {
    let i = 0;
    const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length && !state.cancelled) { const item = items[i++]; await fn(item); }
    });
    await Promise.all(workers);
  }

  // ---------- Small DOM helper (Trusted Types safe) ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }

  // ---------- State ----------
  const state = {
    channels: [],
    selected: new Set(),
    search: '',
    sort: 'oldest',
    amount: 6,
    unit: 'month',
    includeUnknown: true,
    onlyInactive: false,
    busy: false,
    cancelled: false,
    status: '',
    lastClicked: null,
  };

  const cutoff = () => Date.now() - state.amount * UNIT_MS[state.unit];
  const isInactive = (c) => c.status !== 'unsubscribed' && (c.last != null
    ? c.last < cutoff()
    : state.includeUnknown && c.status === 'none');

  function relative(ms) {
    const diff = Date.now() - ms;
    if (diff < DAY) return 'today';
    const units = [['year', UNIT_MS.year], ['month', UNIT_MS.month], ['week', UNIT_MS.week], ['day', DAY]];
    for (const [u, len] of units) {
      const n = Math.floor(diff / len);
      if (n >= 1) return `${n} ${u}${n > 1 ? 's' : ''} ago`;
    }
    return 'today';
  }

  function visible() {
    const q = state.search.trim().toLowerCase();
    let list = state.channels.filter((c) => (!q || c.title.toLowerCase().includes(q))
      && (!state.onlyInactive || isInactive(c)));
    const key = (c) => (c.last != null ? c.last : c.status === 'none' ? -Infinity : Infinity);
    if (state.sort === 'oldest') list.sort((a, b) => key(a) - key(b));
    else if (state.sort === 'newest') list.sort((a, b) => key(b) - key(a));
    else list.sort((a, b) => a.title.localeCompare(b.title));
    return list;
  }

  // ---------- UI ----------
  const ui = {};
  function build() {
    ui.status = h('div', { class: 'sc-status' });
    ui.count = h('span', { class: 'sc-count' });
    ui.unsubBtn = h('button', { class: 'sc-btn sc-danger', onclick: unsubscribeSelected });
    ui.stopBtn = h('button', { class: 'sc-btn', text: 'Stop', onclick: () => { state.cancelled = true; } });
    ui.list = h('div', { class: 'sc-list' });

    const amount = h('input', { type: 'number', min: '1', value: String(state.amount), class: 'sc-num',
      oninput: (e) => { state.amount = Math.max(1, +e.target.value || 1); render(); } });
    const unit = h('select', { class: 'sc-select', onchange: (e) => { state.unit = e.target.value; render(); } },
      ['day', 'week', 'month', 'year'].map((u) => h('option', { value: u, text: u + 's', selected: u === state.unit })));
    const sort = h('select', { class: 'sc-select', onchange: (e) => { state.sort = e.target.value; render(); } },
      h('option', { value: 'oldest', text: 'Last upload: oldest first' }),
      h('option', { value: 'newest', text: 'Last upload: newest first' }),
      h('option', { value: 'name', text: 'Name A–Z' }));
    const check = (label, key) => h('label', { class: 'sc-check' },
      h('input', { type: 'checkbox', checked: state[key], onchange: (e) => { state[key] = e.target.checked; render(); } }), label);

    ui.panel = h('div', { class: 'sc-panel', role: 'dialog' },
      h('header', { class: 'sc-head' },
        h('h2', { text: 'Subscription Cleaner' }),
        ui.count,
        h('button', { class: 'sc-x', title: 'Close (Esc)', text: '✕', onclick: hide })),
      h('div', { class: 'sc-toolbar' },
        h('div', { class: 'sc-row' },
          h('span', { text: 'Inactive = no upload in the last' }), amount, unit,
          h('button', { class: 'sc-btn sc-primary', text: 'Select all inactive', onclick: selectInactive }),
          check('Count channels with no videos as inactive', 'includeUnknown')),
        h('div', { class: 'sc-row' },
          h('input', { type: 'search', placeholder: 'Search channels…', class: 'sc-search',
            oninput: (e) => { state.search = e.target.value; render(); } }),
          sort,
          check('Show only inactive', 'onlyInactive'),
          h('button', { class: 'sc-btn', text: 'Select visible', onclick: () => { visible().forEach((c) => c.status !== 'unsubscribed' && state.selected.add(c.id)); render(); } }),
          h('button', { class: 'sc-btn', text: 'Clear selection', onclick: () => { state.selected.clear(); render(); } }),
          h('button', { class: 'sc-btn', text: 'Export CSV', onclick: exportCsv }),
          h('button', { class: 'sc-btn', text: 'Refresh dates', onclick: refreshDates }))),
      ui.list,
      h('footer', { class: 'sc-foot' }, ui.status, ui.stopBtn, ui.unsubBtn));

    ui.root = h('div', { class: 'sc-overlay', onclick: (e) => { if (e.target === ui.root) hide(); } }, ui.panel);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.root.isConnected) hide(); });
  }

  function row(c, index, list) {
    const unsub = c.status === 'unsubscribed';
    const box = h('input', { type: 'checkbox', checked: state.selected.has(c.id), disabled: unsub,
      onclick: (e) => {
        const on = e.target.checked;
        if (e.shiftKey && state.lastClicked != null) {
          const [a, b] = [state.lastClicked, index].sort((x, y) => x - y);
          for (let i = a; i <= b; i++) if (list[i].status !== 'unsubscribed') (on ? state.selected.add(list[i].id) : state.selected.delete(list[i].id));
        } else (on ? state.selected.add(c.id) : state.selected.delete(c.id));
        state.lastClicked = index;
        render();
      } });

    let when;
    if (c.status === 'pending') when = h('span', { class: 'sc-muted', text: 'Checking…' });
    else if (c.status === 'error') when = h('span', { class: 'sc-muted', text: 'Could not check' });
    else if (c.last == null) when = h('span', { class: 'sc-muted', text: 'No videos found' });
    else when = h('span', { title: new Date(c.last).toLocaleString() },
      h('strong', { text: (c.approx ? '~' : '') + relative(c.last) }),
      h('span', { class: 'sc-muted', text: ' · ' + new Date(c.last).toLocaleDateString() }));

    const video = c.videoId
      ? h('a', { class: 'sc-video', href: 'https://www.youtube.com/watch?v=' + c.videoId, target: '_blank', text: c.videoTitle || 'Latest video' })
      : null;

    return h('div', { class: 'sc-item' + (isInactive(c) ? ' sc-inactive' : '') + (unsub ? ' sc-gone' : '') },
      box,
      h('img', { class: 'sc-avatar', src: c.thumb, loading: 'lazy', alt: '' }),
      h('div', { class: 'sc-name' },
        h('a', { href: c.url, target: '_blank', text: c.title }),
        h('span', { class: 'sc-muted', text: c.subs })),
      h('div', { class: 'sc-when' }, when, video),
      unsub
        ? h('button', { class: 'sc-btn sc-small', text: 'Undo', onclick: () => resubscribe(c) })
        : h('button', { class: 'sc-btn sc-small', text: 'Unsubscribe', onclick: () => unsubscribe([c]) }));
  }

  let renderQueued = false;
  function render() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      const list = visible();
      ui.list.replaceChildren(...(list.length ? list.map((c, i) => row(c, i, list))
        : [h('div', { class: 'sc-empty', text: state.channels.length ? 'No channels match.' : (state.status || 'Loading…') })]));
      const active = state.channels.filter((c) => c.status !== 'unsubscribed');
      const inactive = active.filter(isInactive).length;
      const pending = active.filter((c) => c.status === 'pending').length;
      ui.count.textContent = `${active.length} subscriptions · ${inactive} inactive` + (pending ? ` · checking ${pending}…` : '');
      ui.unsubBtn.textContent = `Unsubscribe selected (${state.selected.size})`;
      ui.unsubBtn.disabled = state.busy || !state.selected.size;
      ui.stopBtn.style.display = state.busy ? '' : 'none';
      ui.status.textContent = state.status;
    });
  }

  function setStatus(s) { state.status = s; render(); }

  // ---------- Actions ----------
  function selectInactive() {
    state.channels.forEach((c) => { if (isInactive(c)) state.selected.add(c.id); });
    render();
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function unsubscribe(targets) {
    if (state.busy || !targets.length) return;
    const names = targets.slice(0, 15).map((c) => '• ' + c.title).join('\n') + (targets.length > 15 ? `\n…and ${targets.length - 15} more` : '');
    if (!confirm(`Unsubscribe from ${targets.length} channel${targets.length > 1 ? 's' : ''}?\n\n${names}`)) return;
    state.busy = true; state.cancelled = false;
    let done = 0, failed = 0;
    for (const c of targets) {
      if (state.cancelled) break;
      setStatus(`Unsubscribing ${done + failed + 1}/${targets.length}: ${c.title}`);
      try {
        await innertube('subscription/unsubscribe', { channelIds: [c.id] });
        c.status = 'unsubscribed';
        state.selected.delete(c.id);
        done++;
      } catch (e) {
        console.warn('[Subscription Cleaner]', c.title, e);
        failed++;
      }
      render();
      await sleep(700); // be gentle with YouTube
    }
    state.busy = false;
    setStatus(`Unsubscribed from ${done} channel${done === 1 ? '' : 's'}` + (failed ? `, ${failed} failed` : '')
      + (state.cancelled ? ' (stopped)' : '') + '. Use Undo on a row to resubscribe.');
  }

  function unsubscribeSelected() {
    unsubscribe(state.channels.filter((c) => state.selected.has(c.id) && c.status !== 'unsubscribed'));
  }

  async function resubscribe(c) {
    try {
      await innertube('subscription/subscribe', { channelIds: [c.id] });
      c.status = c.last != null ? 'ok' : 'none';
      setStatus(`Resubscribed to ${c.title}.`);
    } catch (e) {
      setStatus(`Could not resubscribe to ${c.title}: ${e.message}`);
    }
  }

  function exportCsv() {
    const esc = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
    const lines = [['Channel', 'URL', 'Channel ID', 'Last upload', 'Latest video', 'Status'].join(',')];
    for (const c of visible()) {
      lines.push([c.title, c.url, c.id, c.last ? new Date(c.last).toISOString().slice(0, 10) : '',
        c.videoTitle || '', c.status].map(esc).join(','));
    }
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    const a = h('a', { href: url, download: `youtube-subscriptions-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function loadDates(force) {
    const now = Date.now();
    const todo = [];
    for (const c of state.channels) {
      if (c.status === 'unsubscribed') continue;
      const hit = !force && cache[c.id];
      if (hit && now - hit.at < CACHE_TTL) Object.assign(c, hit.data, { status: hit.data.last ? 'ok' : 'none' });
      else { c.status = 'pending'; todo.push(c); }
    }
    render();
    if (!todo.length) { setStatus('Dates loaded from cache (less than a day old). Use "Refresh dates" to re-check.'); return; }
    state.busy = true; state.cancelled = false;
    let n = 0;
    await pool(todo, 6, async (c) => {
      try {
        const r = await lastUpload(c.id);
        Object.assign(c, r, { status: r.last ? 'ok' : 'none' });
        cache[c.id] = { at: Date.now(), data: r };
      } catch (e) {
        c.status = 'error';
      }
      n++;
      if (n % 20 === 0) saveCache();
      setStatus(`Checking last uploads… ${n}/${todo.length}`);
    });
    todo.forEach((c) => { if (c.status === 'pending') c.status = 'error'; });
    saveCache();
    state.busy = false;
    setStatus(state.cancelled ? 'Stopped checking.' : 'Done. ~ means the date was estimated from "x weeks ago".');
  }

  function refreshDates() {
    if (state.busy) return;
    cache = {};
    saveCache();
    loadDates(true);
  }

  async function start() {
    state.busy = true;
    setStatus('Loading your subscriptions…');
    try {
      const subs = await fetchSubscriptions((n) => setStatus(`Loading your subscriptions… ${n}`));
      state.channels = subs.map((s) => ({ ...s, last: null, status: 'pending', videoTitle: '', videoId: '', approx: false }));
      if (!subs.length) { state.busy = false; setStatus('No subscriptions found. Are you signed in to the right account?'); return; }
    } catch (e) {
      state.busy = false;
      setStatus('Could not load subscriptions: ' + e.message);
      return;
    }
    state.busy = false;
    await loadDates(false);
  }

  function show() { if (!ui.root.isConnected) document.body.append(ui.root); document.documentElement.classList.add('sc-lock'); render(); }
  function hide() { ui.root.remove(); document.documentElement.classList.remove('sc-lock'); }

  build();
  window.__subCleaner = { show };
  show();
  start();
})();
