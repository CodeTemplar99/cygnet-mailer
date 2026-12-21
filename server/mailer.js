// Message building (personalisation, signature, inline CID images, PDF) and transport management.
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { convert } from 'html-to-text';
import { db, UPLOAD_DIR } from './db.js';
import { decrypt } from './secrets.js';
import { buildVars, render } from './personalize.js';
import { htmlToPdf } from './pdf.js';

// ---------- transports & semaphores ----------
const transports = new Map(); // id -> { key, transporter }

class Semaphore {
  constructor(n) { this.slots = n; this.queue = []; }
  acquire() {
    if (this.slots > 0) { this.slots--; return Promise.resolve(); }
    return new Promise((resolve) => this.queue.push(resolve));
  }
  release() { if (this.queue.length) this.queue.shift()(); else this.slots++; }
}

const semaphores = new Map(); // accountId -> Semaphore

function semaphoreFor(account) {
  let sem = semaphores.get(account.id);
  if (!sem) { sem = new Semaphore(Math.max(1, Number(account.maxConnections) || 3)); semaphores.set(account.id, sem); }
  return sem;
}

export function transportFor(account, { pool = true } = {}) {
  const key = `${account.updatedAt}|${pool}`;
  const cached = transports.get(account.id + pool);
  if (cached && cached.key === key) return cached.transporter;
  if (cached) cached.transporter.close();
  const transporter = nodemailer.createTransport({
    host: account.host,
    port: Number(account.port) || 587,
    secure: account.security === 'ssl',
    requireTLS: account.security === 'starttls',
    ignoreTLS: account.security === 'none',
    auth: account.user ? { user: account.user, pass: decrypt(account.pass) } : undefined,
    pool,
    maxConnections: Math.max(1, Number(account.maxConnections) || 3),
    connectionTimeout: 20000,
    greetingTimeout: 15000,
    socketTimeout: 60000,
    tls: { rejectUnauthorized: !account.allowSelfSigned },
  });
  transports.set(account.id + pool, { key, transporter });
  return transporter;
}

export function dropTransport(accountId) {
  for (const p of [true, false]) {
    const t = transports.get(accountId + p);
    if (t) { t.transporter.close(); transports.delete(accountId + p); }
  }
  semaphores.delete(accountId);
}

/** Drop the pool transport so it reconnects fresh on the next send (keeps semaphore). */
export function refreshTransport(accountId) {
  for (const p of [true, false]) {
    const t = transports.get(accountId + p);
    if (t) { t.transporter.close(); transports.delete(accountId + p); }
  }
}

/** Send a message, capping concurrent sends per account to maxConnections. */
export async function sendMail(account, msg) {
  const sem = semaphoreFor(account);
  await sem.acquire();
  try { return await transportFor(account).sendMail(msg); }
  finally { sem.release(); }
}

export async function verifyAccount(account) {
  const t = transportFor({ ...account, updatedAt: 'verify-' + Date.now() }, { pool: false });
  try { await t.verify(); } finally { t.close(); dropTransport(account.id); }
}

// ---------- files ----------
export const fileById = (fid) => db.files.find((f) => f.id === fid);
export const filePath = (f) => path.join(UPLOAD_DIR, f.stored);

const FILE_SRC = /(["'(])\/api\/files\/([a-z0-9]+)(?:\/raw)?(["')])/gi;

/** Replace /api/files/<id> references with cid: (for email) or data: URIs (for PDF). */
function rewriteFileRefs(html, mode) {
  const used = new Set();
  const out = html.replace(FILE_SRC, (m, a, fid, b) => {
    const f = fileById(fid);
    if (!f) return m;
    used.add(fid);
    if (mode === 'cid') return `${a}cid:${fid}@cygnet${b}`;
    if (mode === 'data') return `${a}data:${f.mime};base64,${fs.readFileSync(filePath(f)).toString('base64')}${b}`;
    return `${a}${mode}/api/files/${fid}${b}`; // absolute URL base
  });
  return { html: out, used };
}

export function signatureHtml(signatureId) {
  const s = signatureId && db.signatures.find((x) => x.id === signatureId);
  return s ? s.html : '';
}

function emailDocument(body, preheader) {
  if (/<html[\s>]/i.test(body)) return body;
  const pre = preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${preheader}${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1d1d1f">
${pre}<div style="max-width:640px;margin:0 auto;padding:24px">${body}</div></body></html>`;
}

/** The composed body (signature appended) personalised for one recipient, with /api/files refs intact. */
export function personalisedBody(compose, vars) {
  const sig = compose.signatureHtml ?? signatureHtml(compose.signatureId);
  const body = render(compose.html || '', vars, { html: true });
  return sig ? `${body}<div class="signature" style="margin-top:24px">${render(sig, vars, { html: true })}</div>` : body;
}

/** Full HTML for previews / PDF, with images inlined as data URIs. */
export function previewHtml(compose, contact, { forPdf = false } = {}) {
  const vars = buildVars(contact, { unsubscribe_url: '#unsubscribe' });
  const body = personalisedBody(compose, vars);
  const { html } = rewriteFileRefs(body, forPdf ? 'data' : '');
  return forPdf ? html : emailDocument(html, render(compose.preheader, vars, { html: true }));
}

const pdfCache = new Map(); // non-personalised PDF is rendered once per job

/**
 * Build a nodemailer message for one recipient.
 * @param {object} compose   composer payload
 * @param {object} account   SMTP account
 * @param {object} recipient { email, data, to?, cc?, bcc?, unsubscribeUrl? }
 */
export async function buildMessage(compose, account, recipient, { cacheKey } = {}) {
  const vars = buildVars(recipient, { unsubscribe_url: recipient.unsubscribeUrl || '' });
  const bodyRaw = personalisedBody(compose, vars);
  const { html: bodyCid, used } = rewriteFileRefs(bodyRaw, 'cid');
  const html = emailDocument(bodyCid, render(compose.preheader, vars, { html: true }));

  const fromEmail = render(compose.fromEmail, vars) || account.fromEmail || account.user;
  const fromName = render(compose.fromName, vars) || account.fromName || '';

  const attachments = [];
  for (const fid of used) {
    const f = fileById(fid);
    attachments.push({ filename: f.name, path: filePath(f), contentType: f.mime, cid: `${fid}@cygnet`, contentDisposition: 'inline' });
  }
  for (const a of compose.attachments || []) {
    if (used.has(a.fileId)) continue; // already embedded in body
    const f = fileById(a.fileId);
    if (!f) continue;
    attachments.push({ filename: f.name, path: filePath(f), contentType: f.mime, contentDisposition: a.inline ? 'inline' : 'attachment' });
  }

  if (compose.pdf?.enabled) {
    const filename = (render(compose.pdf.filename || 'document', vars).replace(/[\\/:*?"<>|]+/g, '-') || 'document').replace(/\.pdf$/i, '') + '.pdf';
    let content;
    const source = compose.pdf.html ? { ...compose, html: compose.pdf.html, signatureHtml: '' } : compose;
    if (!compose.pdf.personalize && cacheKey && pdfCache.has(cacheKey)) content = pdfCache.get(cacheKey);
    else {
      content = await htmlToPdf(previewHtml(source, recipient, { forPdf: true }), compose.pdf);
      if (!compose.pdf.personalize && cacheKey) pdfCache.set(cacheKey, content);
    }
    attachments.push({ filename, content, contentType: 'application/pdf' });
  }

  const msg = {
    from: fromName ? { name: fromName, address: fromEmail } : fromEmail,
    to: recipient.to || recipient.email,
    cc: recipient.cc?.length ? recipient.cc : undefined,
    bcc: recipient.bcc?.length ? recipient.bcc : undefined,
    replyTo: render(compose.replyTo, vars) || account.replyTo || undefined,
    subject: render(compose.subject, vars),
    html,
    text: convert(html, { wordwrap: 100, selectors: [{ selector: 'img', format: 'skip' }] }),
    attachments,
    headers: {},
  };
  if (recipient.unsubscribeUrl) {
    msg.headers['List-Unsubscribe'] = `<${recipient.unsubscribeUrl}>`;
    msg.headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }
  return msg;
}

export const clearPdfCache = (key) => pdfCache.delete(key);
