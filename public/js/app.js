// App shell: router, API client, UI helpers, icons.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (n) => Number(n || 0).toLocaleString();
export const bytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const ago = (iso) => {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};
export const duration = (ms) => {
  if (ms == null || !isFinite(ms)) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};

// ---------- icons (SF Symbols–style strokes) ----------
const ICONS = {
  compose: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z"/>',
  campaigns: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18.5 14.5A6.5 6.5 0 0 1 21.5 20"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  signature: '<path d="M3 17c3-1 4-9 6-9s-1 9 1 9 3-5 4.5-5S15 16 16.5 16 19 14 21 14"/><path d="M3 21h18"/>',
  pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/>',
  paperclip: '<path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7Z"/><path d="M7 12h7a3.5 3.5 0 0 1 0 7H7Z"/>',
  italic: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M4 21h16"/>',
  strike: '<path d="M16 4H9a3 3 0 0 0-2.8 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><path d="M4 12h16"/>',
  ul: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r=".8"/><circle cx="4.5" cy="12" r=".8"/><circle cx="4.5" cy="18" r=".8"/>',
  ol: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  alignLeft: '<path d="M3 6h18M3 12h12M3 18h16"/>',
  alignCenter: '<path d="M3 6h18M6 12h12M4 18h16"/>',
  alignRight: '<path d="M3 6h18M9 12h12M5 18h16"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  clear: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/><path d="m3 3 18 18"/>',
  hr: '<path d="M3 12h18"/>',
  button: '<rect x="3" y="8" width="18" height="8" rx="4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9.5"/><path d="m8 12.5 2.5 2.5L16 9.5"/>',
  alert: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v5M12 16.5h.01"/>',
  info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5M12 7.5h.01"/>',
  trash: '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  edit: '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.8l-12-7.5A1 1 0 0 0 7 4.5Z"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 21h14"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  monitor: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  rotate: '<path d="M17 2.5 20.5 6 17 9.5"/><path d="M3.5 12V10a4 4 0 0 1 4-4h13"/><path d="M7 21.5 3.5 18 7 14.5"/><path d="M20.5 12v2a4 4 0 0 1-4 4h-13"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.8-9.8M17 6l3 3M15 8l2 2"/>',
};
export const icon = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// ---------- API ----------
export async function api(path, { method = 'GET', body, form, raw } = {}) {
  const opts = { method, headers: {} };
  if (form) opts.body = form;
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  const res = await fetch(path, opts);
  if (raw) {
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
    return res;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { data });
  return data;
}

export async function uploadFiles(files) {
  const form = new FormData();
  for (const f of files) form.append('files', f);
  return api('/api/files', { method: 'POST', form });
}

export async function download(path, body, filename) {
  const res = await api(path, { method: body ? 'POST' : 'GET', body, raw: true });
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename || (res.headers.get('content-disposition') || '').match(/filename="?([^";]+)/)?.[1] || 'download';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- toasts ----------
export function toast(message, type = 'info', ms = 3800) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === 'success' ? 'checkCircle' : type === 'error' ? 'alert' : 'info')}<div>${esc(message)}</div>`;
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}

// ---------- modal ----------
/** opens a modal; `render(body, close)` fills it. Returns a promise resolving with close(value). */
export function modal({ title, subtitle = '', body = '', actions = [], size = '', onOpen } = {}) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h2>${esc(title)}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot"></div></div>`;
    const foot = $('.modal-foot', back);
    const prevFocus = document.activeElement;
    const close = (v) => {
      back.remove();
      document.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
      resolve(v);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    for (const a of actions) {
      if (a === 'spacer') { foot.insertAdjacentHTML('beforeend', '<div class="spacer"></div>'); continue; }
      const b = document.createElement('button');
      b.className = `btn ${a.kind || ''}`;
      b.textContent = a.label;
      b.onclick = async () => {
        if (!a.onClick) return close(a.value ?? null);
        b.disabled = true;
        try { const r = await a.onClick(back, close); if (r !== false && r !== undefined) close(r); }
        catch (err) { toast(err.message, 'error'); }
        finally { b.disabled = false; }
      };
      foot.append(b);
    }
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
    document.addEventListener('keydown', onKey);
    document.body.append(back);
    onOpen?.(back, close);
    ($('[autofocus]', back) || $('input,select,textarea', back) || $('.modal-foot .btn:last-child', back))?.focus();
  });
}

export const confirm = (title, message, { danger = false, ok = 'OK' } = {}) =>
  modal({ title, subtitle: esc(message), actions: [{ label: 'Cancel', value: false }, { label: ok, kind: danger ? 'danger solid' : 'primary', value: true }] });

export function prompt(title, { label = '', value = '', placeholder = '', ok = 'Save' } = {}) {
  return modal({
    title,
    body: `<label class="field"><span>${esc(label)}</span><input class="input" id="prompt-val" value="${esc(value)}" placeholder="${esc(placeholder)}" autofocus></label>`,
    actions: [{ label: 'Cancel' }, { label: ok, kind: 'primary', onClick: (m) => $('#prompt-val', m).value.trim() || false }],
    onOpen: (m, close) => $('#prompt-val', m).addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.value.trim()) close(e.target.value.trim()); }),
  });
}

export function busy(btn, on, label) {
  if (on) {
    btn.dataset.html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span>${label ? esc(label) : ''}`;
  } else if (btn.dataset.html) {
    btn.innerHTML = btn.dataset.html;
    btn.disabled = false;
  }
}

export const statusBadge = (status) => {
  const map = {
    running: ['blue pulse', 'Sending'], queued: ['', 'Queued'], paused: ['orange', 'Paused'],
    completed: ['green', 'Completed'], cancelled: ['', 'Cancelled'],
    sent: ['green', 'Delivered'], failed: ['red', 'Failed'], pending: ['', 'Pending'], skipped: ['orange', 'Skipped'],
    subscribed: ['green', 'Subscribed'], unsubscribed: ['', 'Unsubscribed'], bounced: ['red', 'Bounced'],
  };
  const [cls, label] = map[status] || ['', status];
  return `<span class="badge ${cls}"><span class="dot ${cls.includes('green') ? 'green' : cls.includes('red') ? 'red' : cls.includes('orange') ? 'orange' : cls.includes('blue') ? 'blue' : 'gray'}"></span>${label}</span>`;
};

// ---------- theme ----------
function applyTheme(t) {
  localStorage.setItem('theme', t);
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $$('#theme-switch button').forEach((b) => b.classList.toggle('on', b.dataset.theme === t));
  window.dispatchEvent(new Event('themechange'));
}
function initTheme() {
  const sw = $('#theme-switch');
  const ic = { light: 'sun', system: 'monitor', dark: 'moon' };
  $$('button', sw).forEach((b) => { b.innerHTML = icon(ic[b.dataset.theme]); b.onclick = () => applyTheme(b.dataset.theme); });
  applyTheme(localStorage.getItem('theme') || 'system');
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if ((localStorage.getItem('theme') || 'system') === 'system') applyTheme('system');
  });
}

// ---------- router ----------
const ROUTES = [
  { path: 'dashboard', label: 'Overview', icon: 'home', load: () => import('./views/dashboard.js') },
  { path: 'compose', label: 'Compose', icon: 'compose', load: () => import('./views/compose.js') },
  { path: 'campaigns', label: 'Campaigns', icon: 'campaigns', load: () => import('./views/campaigns.js'), badge: true },
  { section: 'Audience & Delivery' },
  { path: 'audiences', label: 'Audiences', icon: 'users', load: () => import('./views/audiences.js') },
  { path: 'smtp', label: 'SMTP Servers', icon: 'server', load: () => import('./views/smtp.js') },
  { section: 'Content' },
  { path: 'signatures', label: 'Signatures', icon: 'signature', load: () => import('./views/signatures.js') },
  { path: 'pdf', label: 'HTML to PDF', icon: 'pdf', load: () => import('./views/pdf.js') },
  { section: '' },
  { path: 'settings', label: 'Settings', icon: 'settings', load: () => import('./views/settings.js') },
];

let cleanup = null;
export const navigate = (hash) => { location.hash = hash; };

async function route() {
  const [name, ...params] = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/');
  const r = ROUTES.find((x) => x.path === name) || ROUTES[0];
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.path === r.path));
  if (typeof cleanup === 'function') { try { cleanup(); } catch {} }
  cleanup = null;
  const view = $('#view');
  view.innerHTML = '';
  view.scrollTop = 0;
  try {
    const mod = await r.load();
    cleanup = await mod.default(view, params.map(decodeURIComponent));
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="page"><div class="card empty"><div class="glyph">${icon('alert')}</div><h3>Something went wrong</h3><p>${esc(err.message)}</p></div></div>`;
  }
  view.focus({ preventScroll: true });
}

function renderNav() {
  $('#nav').innerHTML = ROUTES.map((r) => (r.section !== undefined
    ? `<div class="nav-section">${esc(r.section)}</div>`
    : `<a href="#/${r.path}" data-path="${r.path}">${icon(r.icon)}<span>${r.label}</span>${r.badge ? '<span class="badge hidden" id="running-badge"></span>' : ''}</a>`)).join('');
}

async function refreshRunning() {
  try {
    const o = await api('/api/overview');
    const b = $('#running-badge');
    if (b) { b.textContent = o.running; b.classList.toggle('hidden', !o.running); }
  } catch {}
}

renderNav();
initTheme();
window.addEventListener('hashchange', route);
route();
refreshRunning();
setInterval(refreshRunning, 5000);
