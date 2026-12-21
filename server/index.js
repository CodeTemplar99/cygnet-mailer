import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, save, id, UPLOAD_DIR } from './db.js';
import { encrypt } from './secrets.js';
import { verifyAccount, dropTransport, previewHtml, fileById, filePath } from './mailer.js';
import { htmlToPdf, closePdf } from './pdf.js';
import { parseContacts, splitAddresses } from './contacts.js';
import { normalizeKey } from './personalize.js';
import { usageToday } from './rotation.js';
import {
  bus, createJob, startJob, pauseJob, cancelJob, retryFailed, deleteJob,
  loadDetail, jobSummary, sendNow, recoverJobs,
} from './jobs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));

// ---------- public: unsubscribe ----------
function unsubscribe(req, res) {
  const list = db.lists.find((l) => l.id === req.params.listId);
  const c = list?.contacts.find((x) => x.token === req.params.token);
  if (c && c.status !== 'unsubscribed') { c.status = 'unsubscribed'; c.unsubscribedAt = new Date().toISOString(); save(); }
  res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
  <body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;display:grid;place-items:center;height:100vh;margin:0;background:#f5f5f7;color:#1d1d1f">
  <div style="text-align:center;background:#fff;padding:48px 56px;border-radius:20px;box-shadow:0 8px 30px rgba(0,0,0,.06)">
  <h2 style="margin:0 0 8px;font-weight:600">${c ? 'You’re unsubscribed' : 'Link not recognised'}</h2>
  <p style="color:#6e6e73;margin:0">${c ? 'You won’t receive further emails from this list.' : 'This unsubscribe link is invalid or has expired.'}</p></div></body>`);
}
app.get('/u/:listId/:token', unsubscribe);
app.post('/u/:listId/:token', unsubscribe);

// ---------- optional basic auth for everything else ----------
if (process.env.APP_PASSWORD) {
  const expected = Buffer.from(`${process.env.APP_USER || 'admin'}:${process.env.APP_PASSWORD}`);
  app.use((req, res, next) => {
    const got = Buffer.from(Buffer.from((req.headers.authorization || '').replace(/^Basic /, ''), 'base64').toString());
    if (got.length === expected.length && crypto.timingSafeEqual(got, expected)) return next();
    res.set('WWW-Authenticate', 'Basic realm="Cygnet Mailer"').status(401).send('Authentication required');
  });
}

app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));

const bad = (res, message, code = 400) => res.status(code).json({ error: message });
const publicBase = () => (db.settings.publicUrl || `http://localhost:${PORT}`).replace(/\/+$/, '');

// ---------- settings & overview ----------
app.get('/api/settings', (_req, res) => res.json(db.settings));
app.put('/api/settings', (req, res) => {
  const allowed = ['publicUrl', 'defaultConcurrency', 'defaultDelayMs', 'maxRetries', 'addListUnsubscribe'];
  for (const k of allowed) if (k in req.body) db.settings[k] = req.body[k];
  save();
  res.json(db.settings);
});

app.get('/api/overview', (_req, res) => {
  const contacts = db.lists.reduce((n, l) => n + l.contacts.length, 0);
  const subscribed = db.lists.reduce((n, l) => n + l.contacts.filter((c) => c.status === 'subscribed').length, 0);
  const totals = db.jobs.reduce((a, j) => ({ sent: a.sent + j.stats.success, failed: a.failed + j.stats.failed }), { sent: 0, failed: 0 });
  res.json({
    smtp: db.smtp.length, smtpEnabled: db.smtp.filter((s) => s.enabled).length,
    lists: db.lists.length, contacts, subscribed,
    campaigns: db.jobs.length, running: db.jobs.filter((j) => j.status === 'running').length,
    ...totals,
    sentToday: db.smtp.reduce((n, s) => n + usageToday(s.id), 0),
  });
});

// ---------- SMTP accounts ----------
const publicSmtp = (a) => {
  const { pass, ...rest } = a;
  return { ...rest, hasPass: !!pass, sentToday: usageToday(a.id) };
};
function smtpFromBody(b, existing = {}) {
  const a = {
    ...existing,
    name: String(b.name ?? existing.name ?? '').trim() || b.host,
    host: String(b.host ?? existing.host ?? '').trim(),
    port: Number(b.port ?? existing.port ?? 587),
    security: ['ssl', 'starttls', 'none', 'auto'].includes(b.security) ? b.security : (existing.security || 'auto'),
    user: String(b.user ?? existing.user ?? '').trim(),
    fromName: String(b.fromName ?? existing.fromName ?? ''),
    fromEmail: String(b.fromEmail ?? existing.fromEmail ?? '').trim(),
    replyTo: String(b.replyTo ?? existing.replyTo ?? '').trim(),
    perMinute: Number(b.perMinute ?? existing.perMinute ?? 0) || 0,
    dailyLimit: Number(b.dailyLimit ?? existing.dailyLimit ?? 0) || 0,
    weight: Math.max(1, Number(b.weight ?? existing.weight ?? 1) || 1),
    maxConnections: Math.max(1, Number(b.maxConnections ?? existing.maxConnections ?? 3) || 3),
    allowSelfSigned: !!(b.allowSelfSigned ?? existing.allowSelfSigned),
    enabled: b.enabled ?? existing.enabled ?? true,
    updatedAt: new Date().toISOString(),
  };
  if (b.pass) a.pass = encrypt(b.pass);
  return a;
}

app.get('/api/smtp', (_req, res) => res.json(db.smtp.map(publicSmtp)));
app.post('/api/smtp', (req, res) => {
  const a = { id: id('smtp_'), createdAt: new Date().toISOString(), ...smtpFromBody(req.body) };
  if (!a.host) return bad(res, 'Host is required');
  db.smtp.push(a); save();
  res.json(publicSmtp(a));
});
app.put('/api/smtp/:id', (req, res) => {
  const i = db.smtp.findIndex((a) => a.id === req.params.id);
  if (i < 0) return bad(res, 'Not found', 404);
  db.smtp[i] = smtpFromBody(req.body, db.smtp[i]);
  dropTransport(db.smtp[i].id); save();
  res.json(publicSmtp(db.smtp[i]));
});
app.delete('/api/smtp/:id', (req, res) => {
  db.smtp = db.smtp.filter((a) => a.id !== req.params.id);
  dropTransport(req.params.id); save();
  res.json({ ok: true });
});
function smtpErrMsg(err, host) {
  const c = err.code;
  if (c === 'ENOTFOUND') return `Cannot reach SMTP host "${host}": hostname not found. Check the host and your network.`;
  if (c === 'ECONNREFUSED') return `Connection refused on ${host}. The server may be down or the port is wrong.`;
  if (c === 'ETIMEDOUT' || c === 'ESOCKETTIMEDOUT') return `Connection to ${host} timed out. Check the host, port, and firewall.`;
  if (c === 'ECONNRESET') return `Connection to ${host} was reset. Try a different security setting.`;
  if (/Invalid login|authentication|credentials|535|534|Username and Password/i.test(err.message)) return 'Authentication failed: check your username and password.';
  if (/certificate|TLS|SSL/i.test(err.message)) return `TLS error connecting to ${host}: ${err.message}`;
  return err.message;
}
// ---------- SMTP bulk import ----------
app.post('/api/smtp/import', (req, res) => {
  let text = req.body?.text || '';
  const uniformName = String(req.body?.name || '').trim();
  if (!text.trim()) return bad(res, 'No CSV content provided');

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return bad(res, 'No rows found');

  const delim = lines[0].includes('\t') ? '\t' : ',';

  const parseRow = (line) => {
    const cols = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { inQ = !inQ; continue; }
      if (ch === delim && !inQ) { cols.push(cur); cur = ''; continue; }
      cur += ch;
    }
    cols.push(cur);
    return cols.map((c) => c.trim());
  };

  const headerRow = parseRow(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const hasHeader = headerRow.some((h) => ['host', 'port', 'user', 'password', 'provider', 'mode', 'security'].includes(h));

  const colIdx = {
    host: headerRow.indexOf('host'),
    port: headerRow.indexOf('port'),
    user: headerRow.indexOf('user') >= 0 ? headerRow.indexOf('user') : headerRow.indexOf('username'),
    password: headerRow.indexOf('password') >= 0 ? headerRow.indexOf('password') : headerRow.indexOf('pass'),
    provider: headerRow.indexOf('provider'),
    mode: headerRow.indexOf('mode') >= 0 ? headerRow.indexOf('mode') : headerRow.indexOf('security'),
  };

  const dataLines = hasHeader ? lines.slice(1) : lines;

  const get = (cols, key, fallbackIdx) => {
    const i = colIdx[key];
    const val = (i >= 0 ? cols[i] : cols[fallbackIdx]) || '';
    return val.replace(/^["']|["']$/g, '').trim();
  };

  const modeMap = { ssl: 'ssl', 'ssl/tls': 'ssl', tls: 'ssl', starttls: 'starttls', none: 'none', plain: 'none', auto: 'auto' };

  let added = 0;
  const errors = [];
  for (let i = 0; i < dataLines.length; i++) {
    const cols = parseRow(dataLines[i]);
    if (cols.every((c) => !c)) continue;

    const host = get(cols, 'host', 0);
    if (!host) { errors.push(`Row ${i + 1 + (hasHeader ? 1 : 0)}: host is required`); continue; }

    const port = Number(get(cols, 'port', 1)) || 587;
    const user = get(cols, 'user', 2);
    const pass = get(cols, 'password', 3);
    const provider = get(cols, 'provider', 4);
    const modeRaw = get(cols, 'mode', 5).toLowerCase().replace(/[^a-z/]/g, '');
    const security = modeMap[modeRaw] || 'auto';

    const dup = db.smtp.find((s) => s.host === host && s.user === user && s.port === port);
    if (dup) { errors.push(`Row ${i + 1 + (hasHeader ? 1 : 0)}: ${host}:${port} (${user || 'no auth'}) already exists, skipped`); continue; }

    const displayName = uniformName || provider || host;
    const a = { id: id('smtp_'), createdAt: new Date().toISOString(), ...smtpFromBody({ host, port, user, security, name: displayName, pass, fromEmail: user, replyTo: user }) };
    db.smtp.push(a);
    added++;
  }

  if (added) save();
  res.json({ added, skipped: errors.length, errors: errors.slice(0, 20) });
});

app.post('/api/smtp/test-all', async (req, res) => {
  const ids = (req.body?.ids?.length ? req.body.ids : db.smtp.map((a) => a.id)).filter((id) => db.smtp.some((a) => a.id === id));
  const results = await Promise.all(ids.map(async (sid) => {
    const a = db.smtp.find((x) => x.id === sid);
    if (!a) return { id: sid, ok: false, error: 'Not found' };
    try { await verifyAccount(a); return { id: sid, name: a.name, ok: true }; }
    catch (err) { return { id: sid, name: a.name, ok: false, error: smtpErrMsg(err, a.host) }; }
  }));
  res.json(results);
});
app.post('/api/smtp/test', async (req, res) => {
  // test unsaved values; fall back to the stored password when editing
  const existing = req.body.id ? db.smtp.find((a) => a.id === req.body.id) : {};
  const a = { id: 'test', ...smtpFromBody(req.body, existing || {}) };
  try { await verifyAccount(a); res.json({ ok: true }); } catch (err) { res.json({ ok: false, error: smtpErrMsg(err, a.host) }); }
});
app.post('/api/smtp/:id/test', async (req, res) => {
  const a = db.smtp.find((x) => x.id === req.params.id);
  if (!a) return bad(res, 'Not found', 404);
  try { await verifyAccount(a); res.json({ ok: true }); } catch (err) { res.json({ ok: false, error: smtpErrMsg(err, a.host) }); }
});

// ---------- files (attachments & inline images) ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 20 },
});

app.post('/api/files', upload.array('files'), (req, res) => {
  const out = (req.files || []).map((f) => {
    const rec = {
      id: id('f'), name: Buffer.from(f.originalname, 'latin1').toString('utf8'),
      stored: f.filename, mime: f.mimetype, size: f.size, createdAt: new Date().toISOString(),
    };
    db.files.push(rec);
    return rec;
  });
  save();
  res.json(out);
});
app.get('/api/files/:id', (req, res) => {
  const f = fileById(req.params.id);
  if (!f) return bad(res, 'Not found', 404);
  res.type(f.mime).sendFile(filePath(f));
});
app.delete('/api/files/:id', (req, res) => {
  const f = fileById(req.params.id);
  if (f) { fs.rmSync(filePath(f), { force: true }); db.files = db.files.filter((x) => x.id !== f.id); save(); }
  res.json({ ok: true });
});

// ---------- signatures ----------
app.get('/api/signatures', (_req, res) => res.json(db.signatures));
app.post('/api/signatures', (req, res) => {
  const s = { id: id('sig_'), name: req.body.name || 'Signature', html: req.body.html || '', isDefault: !!req.body.isDefault, updatedAt: new Date().toISOString() };
  if (s.isDefault) db.signatures.forEach((x) => { x.isDefault = false; });
  db.signatures.push(s); save();
  res.json(s);
});
app.put('/api/signatures/:id', (req, res) => {
  const s = db.signatures.find((x) => x.id === req.params.id);
  if (!s) return bad(res, 'Not found', 404);
  if (req.body.isDefault) db.signatures.forEach((x) => { x.isDefault = false; });
  Object.assign(s, { name: req.body.name ?? s.name, html: req.body.html ?? s.html, isDefault: !!(req.body.isDefault ?? s.isDefault), updatedAt: new Date().toISOString() });
  save();
  res.json(s);
});
app.delete('/api/signatures/:id', (req, res) => {
  db.signatures = db.signatures.filter((x) => x.id !== req.params.id); save();
  res.json({ ok: true });
});

// ---------- lists & contacts ----------
const listSummary = (l) => ({
  id: l.id, name: l.name, description: l.description || '', fields: l.fields, createdAt: l.createdAt,
  total: l.contacts.length,
  subscribed: l.contacts.filter((c) => c.status === 'subscribed').length,
  unsubscribed: l.contacts.filter((c) => c.status === 'unsubscribed').length,
});
const getList = (req, res) => {
  const l = db.lists.find((x) => x.id === req.params.id);
  if (!l) bad(res, 'List not found', 404);
  return l;
};
function addContacts(list, contacts, fields = []) {
  const byEmail = new Map(list.contacts.map((c) => [c.email, c]));
  let added = 0, updated = 0;
  for (const c of contacts) {
    const ex = byEmail.get(c.email);
    if (ex) { ex.data = { ...ex.data, ...c.data }; updated++; continue; }
    const nc = { id: id('c'), email: c.email, data: c.data || {}, status: 'subscribed', token: crypto.randomBytes(12).toString('hex'), createdAt: new Date().toISOString() };
    list.contacts.push(nc); byEmail.set(nc.email, nc); added++;
  }
  const f = new Set(list.fields);
  for (const k of fields) f.add(normalizeKey(k));
  for (const c of contacts) for (const k of Object.keys(c.data || {})) f.add(k);
  list.fields = [...f];
  save();
  return { added, updated };
}

app.get('/api/lists', (_req, res) => res.json(db.lists.map(listSummary)));
app.post('/api/lists', (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return bad(res, 'Name is required');
  const l = { id: id('list_'), name, description: req.body.description || '', fields: ['first_name', 'last_name'], contacts: [], createdAt: new Date().toISOString() };
  db.lists.push(l); save();
  res.json(listSummary(l));
});
app.put('/api/lists/:id', (req, res) => {
  const l = getList(req, res); if (!l) return;
  if (req.body.name) l.name = req.body.name;
  if (req.body.description !== undefined) l.description = req.body.description;
  save(); res.json(listSummary(l));
});
app.delete('/api/lists/:id', (req, res) => {
  db.lists = db.lists.filter((x) => x.id !== req.params.id); save();
  res.json({ ok: true });
});
app.get('/api/lists/:id/contacts', (req, res) => {
  const l = getList(req, res); if (!l) return;
  const q = String(req.query.q || '').toLowerCase();
  const status = req.query.status;
  let rows = l.contacts;
  if (status) rows = rows.filter((c) => c.status === status);
  if (q) rows = rows.filter((c) => c.email.includes(q) || Object.values(c.data).some((v) => String(v).toLowerCase().includes(q)));
  const page = Math.max(1, Number(req.query.page) || 1), size = Math.min(500, Number(req.query.size) || 50);
  res.json({ list: listSummary(l), total: rows.length, page, size, rows: rows.slice((page - 1) * size, page * size) });
});
app.post('/api/lists/:id/import', upload.single('file'), (req, res) => {
  const l = getList(req, res); if (!l) return;
  let text = req.body?.text || '';
  if (req.file) { text = fs.readFileSync(req.file.path, 'utf8'); fs.rmSync(req.file.path, { force: true }); }
  const { contacts, fields } = parseContacts(text);
  if (!contacts.length) return bad(res, 'No email addresses found. Include an "email" column or one address per line.');
  res.json({ ...addContacts(l, contacts, fields), list: listSummary(l) });
});
app.post('/api/lists/:id/contacts', (req, res) => {
  const l = getList(req, res); if (!l) return;
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(res, 'Enter a valid email address');
  const data = {};
  for (const [k, v] of Object.entries(req.body.data || {})) if (v !== '') data[normalizeKey(k)] = v;
  res.json({ ...addContacts(l, [{ email, data }]), list: listSummary(l) });
});
app.put('/api/lists/:id/contacts/:cid', (req, res) => {
  const l = getList(req, res); if (!l) return;
  const c = l.contacts.find((x) => x.id === req.params.cid);
  if (!c) return bad(res, 'Contact not found', 404);
  if (req.body.email) c.email = String(req.body.email).trim().toLowerCase();
  if (req.body.data) {
    c.data = {};
    for (const [k, v] of Object.entries(req.body.data)) if (v !== '') c.data[normalizeKey(k)] = v;
    for (const k of Object.keys(c.data)) if (!l.fields.includes(k)) l.fields.push(k);
  }
  if (['subscribed', 'unsubscribed', 'bounced'].includes(req.body.status)) c.status = req.body.status;
  save(); res.json(c);
});
app.post('/api/lists/:id/contacts/delete', (req, res) => {
  const l = getList(req, res); if (!l) return;
  const ids = new Set(req.body.ids || []);
  l.contacts = l.contacts.filter((c) => !ids.has(c.id)); save();
  res.json({ list: listSummary(l) });
});
app.get('/api/lists/:id/export', (req, res) => {
  const l = getList(req, res); if (!l) return;
  const cols = ['email', ...l.fields, 'status'];
  const esc = (v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
  const csv = [cols.join(','), ...l.contacts.map((c) => cols.map((k) => esc(k === 'email' ? c.email : k === 'status' ? c.status : c.data[k])).join(','))].join('\n');
  res.attachment(`${l.name.replace(/[^\w-]+/g, '_')}.csv`).type('text/csv').send(csv);
});

// ---------- preview & PDF ----------
function sampleContact(body) {
  if (body.contact) return body.contact;
  const listId = body.listIds?.[0] || body.listId;
  const l = listId && db.lists.find((x) => x.id === listId);
  const c = l?.contacts.find((x) => x.status === 'subscribed') || l?.contacts[0];
  return c ? { email: c.email, data: c.data } : { email: 'jane.appleseed@example.com', data: { first_name: 'Jane', last_name: 'Appleseed', company: 'Example Inc.' } };
}
app.post('/api/preview', (req, res) => {
  const contact = sampleContact(req.body);
  res.json({ html: previewHtml(req.body.compose || {}, contact), contact });
});
app.post('/api/pdf', async (req, res) => {
  try {
    const { html, compose, options = {}, filename = 'document' } = req.body;
    const source = compose ? previewHtml(compose, sampleContact(req.body), { forPdf: true })
      : previewHtml({ html }, sampleContact(req.body), { forPdf: true });
    const pdf = await htmlToPdf(source, options);
    res.attachment(filename.replace(/\.pdf$/i, '') + '.pdf').type('application/pdf').send(pdf);
  } catch (err) {
    bad(res, err.message, 500);
  }
});

// ---------- sending ----------
const resolveSmtp = (ids) => {
  const list = (ids?.length ? ids : db.smtp.filter((a) => a.enabled).map((a) => a.id)).filter((sid) => db.smtp.some((a) => a.id === sid && a.enabled));
  return list;
};

app.post('/api/send', async (req, res) => {
  const { compose = {}, smtpIds } = req.body;
  const to = splitAddresses(req.body.to), cc = splitAddresses(req.body.cc), bcc = splitAddresses(req.body.bcc);
  if (!to.length && !bcc.length) return bad(res, 'Add at least one recipient');
  if (!compose.subject) return bad(res, 'Subject is required');
  const ids = resolveSmtp(smtpIds);
  if (!ids.length) return bad(res, 'No enabled SMTP account selected');
  // personalise individual mails from the first "to" address
  const firstEmail = (to[0] || bcc[0]).match(/[^\s<>]+@[^\s<>]+/)?.[0] || '';
  try {
    const result = await sendNow(compose, ids, { email: firstEmail, data: req.body.data || {}, to, cc, bcc });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(502).json({ error: err.message, code: err.code, response: err.response });
  }
});

app.post('/api/send/test', async (req, res) => {
  const { compose = {}, smtpIds, to } = req.body;
  const addr = splitAddresses(to);
  if (!addr.length) return bad(res, 'Enter a test address');
  const ids = resolveSmtp(smtpIds);
  if (!ids.length) return bad(res, 'No enabled SMTP account selected');
  const sample = sampleContact(req.body);
  try {
    const result = await sendNow({ ...compose, subject: `[Test] ${compose.subject || ''}` }, ids, { ...sample, to: addr });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// ---------- campaigns (bulk jobs) ----------
app.post('/api/jobs', (req, res) => {
  const { compose = {}, source = {}, smtpIds, strategy, concurrency, delayMs, maxRetries, name, bcc, start = true } = req.body;
  if (!compose.subject) return bad(res, 'Subject is required');
  const ids = resolveSmtp(smtpIds);
  if (!ids.length) return bad(res, 'Select at least one enabled SMTP account');

  let recipients = [];
  if (source.type === 'paste') {
    recipients = parseContacts(source.text).contacts;
  } else {
    for (const lid of source.listIds || []) {
      const l = db.lists.find((x) => x.id === lid);
      if (!l) continue;
      for (const c of l.contacts) {
        if (c.status !== 'subscribed') continue;
        recipients.push({
          email: c.email, data: c.data,
          unsubscribeUrl: db.settings.addListUnsubscribe !== false ? `${publicBase()}/u/${l.id}/${c.token}` : '',
        });
      }
    }
  }
  if (!recipients.length) return bad(res, 'No recipients — the selected audience is empty or fully unsubscribed');
  const job = createJob({ name, compose, recipients, smtpIds: ids, strategy, concurrency, delayMs, maxRetries, bcc });
  if (start) startJob(job.id);
  res.json(job);
});

app.get('/api/jobs', (_req, res) => res.json(db.jobs));

app.get('/api/jobs/:id', (req, res) => {
  const job = jobSummary(req.params.id);
  if (!job) return bad(res, 'Not found', 404);
  const detail = loadDetail(job.id) || { recipients: [], log: [], compose: {} };
  const status = req.query.status;
  const q = String(req.query.q || '').toLowerCase();
  let rows = detail.recipients;
  if (status) rows = rows.filter((r) => r.status === status);
  if (q) rows = rows.filter((r) => r.email.includes(q));
  const page = Math.max(1, Number(req.query.page) || 1), size = Math.min(500, Number(req.query.size) || 50);
  res.json({
    job,
    log: detail.log.slice(-200),
    compose: { subject: detail.compose.subject, fromName: detail.compose.fromName, fromEmail: detail.compose.fromEmail },
    total: rows.length, page, size,
    rows: rows.slice((page - 1) * size, page * size).map(({ email, status: s, error, attempts, accountId, at }) => ({ email, status: s, error, attempts, accountId, at })),
  });
});

app.get('/api/jobs/:id/events', (req, res) => {
  const job = jobSummary(req.params.id);
  if (!job) return bad(res, 'Not found', 404);
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const send = (evt) => res.write(`data: ${JSON.stringify(evt)}\n\n`);
  send({ type: 'progress', job });
  const handler = (evt) => send(evt);
  bus.on(`job:${job.id}`, handler);
  const ping = setInterval(() => res.write(': ping\n\n'), 15000);
  req.on('close', () => { clearInterval(ping); bus.off(`job:${job.id}`, handler); });
});

app.post('/api/jobs/:id/:action', (req, res) => {
  const { id: jid, action } = req.params;
  try {
    if (action === 'pause') pauseJob(jid);
    else if (action === 'resume' || action === 'start') startJob(jid);
    else if (action === 'cancel') cancelJob(jid);
    else if (action === 'retry') retryFailed(jid);
    else return bad(res, 'Unknown action');
    res.json(jobSummary(jid));
  } catch (err) { bad(res, err.message); }
});

app.delete('/api/jobs/:id', (req, res) => {
  try { deleteJob(req.params.id); res.json({ ok: true }); } catch (err) { bad(res, err.message); }
});

app.get('/api/jobs/:id/export', (req, res) => {
  const job = jobSummary(req.params.id);
  const detail = job && loadDetail(job.id);
  if (!detail) return bad(res, 'Not found', 404);
  const name = (sid) => db.smtp.find((a) => a.id === sid)?.name || '';
  const esc = (v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
  const csv = ['email,status,attempts,smtp,time,error', ...detail.recipients.map((r) => [r.email, r.status, r.attempts, name(r.accountId), r.at || '', r.error].map(esc).join(','))].join('\n');
  res.attachment(`${job.name.replace(/[^\w-]+/g, '_')}-results.csv`).type('text/csv').send(csv);
});

// ---------- errors & SPA fallback ----------
app.use('/api', (_req, res) => bad(res, 'Not found', 404));
app.get('/{*splat}', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 25 MB' : err.message });
});

recoverJobs();
const server = app.listen(PORT, HOST, () => console.log(`Cygnet Mailer running → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`));

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    for (const j of db.jobs) if (j.status === 'running') { j.status = 'paused'; j.note = 'Server stopped. Resume to continue.'; }
    save(true);
    await closePdf();
    server.close();
    process.exit(0);
  });
}
