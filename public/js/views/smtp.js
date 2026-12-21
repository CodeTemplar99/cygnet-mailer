import { $, $$, api, esc, icon, fmt, toast, modal, confirm, busy } from '../app.js';

const PRESETS = {
  custom: { label: 'Custom', host: '', port: 587, security: 'starttls' },
  gmail: { label: 'Google Workspace / Gmail', host: 'smtp.gmail.com', port: 465, security: 'ssl' },
  m365: { label: 'Microsoft 365', host: 'smtp.office365.com', port: 587, security: 'starttls' },
  ses: { label: 'Amazon SES (eu-west-1)', host: 'email-smtp.eu-west-1.amazonaws.com', port: 587, security: 'starttls' },
  sendgrid: { label: 'SendGrid', host: 'smtp.sendgrid.net', port: 587, security: 'starttls', user: 'apikey' },
  mailgun: { label: 'Mailgun (EU)', host: 'smtp.eu.mailgun.org', port: 587, security: 'starttls' },
  postmark: { label: 'Postmark', host: 'smtp.postmarkapp.com', port: 587, security: 'starttls' },
  brevo: { label: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, security: 'starttls' },
  zoho: { label: 'Zoho Mail (EU)', host: 'smtp.zoho.eu', port: 465, security: 'ssl' },
};

export default async function smtpView(root) {
  const accounts = await api('/api/smtp');
  root.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>SMTP Servers</h1><p>Credentials are encrypted at rest. Add several servers to rotate bulk traffic.</p></div>
      <div class="actions">
        <button class="btn" id="import-csv">${icon('upload')} Import CSV</button>
        ${accounts.length ? `<button class="btn" id="test-all">${icon('bolt')} Test all</button>` : ''}
        <button class="btn primary" id="add">${icon('plus')} Add server</button>
      </div></div>
    ${accounts.length ? `<div class="card"><div class="list">${accounts.map((a) => `
      <div class="list-item" data-id="${a.id}">
        <div class="ico ${a.enabled ? 'green' : 'gray'}">${icon('server')}</div>
        <div style="flex:1;min-width:0">
          <div class="row"><span class="title">${esc(a.name)}</span>${a.enabled ? '' : '<span class="badge">Disabled</span>'}</div>
          <div class="sub">${esc(a.host)}:${a.port} · ${esc(a.user || 'no auth')} · from ${esc(a.fromEmail || a.user || '—')}</div>
        </div>
        <div class="muted small" style="text-align:right;min-width:150px">
          <div><b style="color:var(--text)">${fmt(a.sentToday)}</b>${a.dailyLimit ? ` / ${fmt(a.dailyLimit)}` : ''} sent today</div>
          <div>${a.perMinute ? `${fmt(a.perMinute)}/min` : 'No rate limit'} · weight ${a.weight}</div>
        </div>
        <label class="switch" title="Enabled"><input type="checkbox" class="toggle" ${a.enabled ? 'checked' : ''}><span class="track"></span></label>
        <button class="btn sm test">${icon('bolt')} Test</button>
        <button class="btn sm icon edit" title="Edit">${icon('edit')}</button>
        <button class="btn sm icon danger del" title="Delete">${icon('trash')}</button>
      </div>`).join('')}</div></div>
      <div class="note blue" style="margin-top:16px">${icon('rotate')}<div><b>Rotation tips.</b> Use <i>per-minute</i> and <i>daily</i> limits to stay within each provider's quota. Servers that return auth or connection errors are cooled down and skipped automatically during a campaign, and messages are retried on another server.</div></div>`
      : `<div class="card empty"><div class="glyph">${icon('server')}</div><h3>No SMTP servers</h3><p>Connect your mail provider to start sending.</p><button class="btn primary" id="add2">${icon('plus')} Add server</button></div>`}
  </div>`;

  const reload = () => smtpView(root);
  $('#add', root).onclick = () => editDialog(null, reload);
  $('#add2', root)?.addEventListener('click', () => editDialog(null, reload));
  $('#import-csv', root).onclick = () => importDialog(reload);
  $('#test-all', root)?.addEventListener('click', () => testAllDialog(accounts, reload));
  $$('.list-item', root).forEach((row) => {
    const a = accounts.find((x) => x.id === row.dataset.id);
    $('.edit', row).onclick = () => editDialog(a, reload);
    $('.toggle', row).onchange = async (e) => { await api(`/api/smtp/${a.id}`, { method: 'PUT', body: { enabled: e.target.checked } }); reload(); };
    $('.del', row).onclick = async () => {
      if (await confirm(`Delete “${a.name}”?`, 'The stored credentials will be removed.', { danger: true, ok: 'Delete' })) {
        await api(`/api/smtp/${a.id}`, { method: 'DELETE' }); reload();
      }
    };
    $('.test', row).onclick = async (e) => {
      const btn = e.currentTarget; busy(btn, true);
      const r = await api(`/api/smtp/${a.id}/test`, { method: 'POST' });
      busy(btn, false);
      r.ok ? toast(`${a.name}: connection and login OK`, 'success') : toast(`${a.name}: ${r.error}`, 'error', 7000);
    };
  });
}

async function testAllDialog(accounts, done) {
  const rows = accounts.map((a) => ({ ...a, state: 'pending' }));

  const renderRows = () => rows.map((r) => {
    const dot = r.state === 'pending' ? `<span class="muted small">—</span>`
      : r.state === 'running' ? `<span class="muted small">Testing…</span>`
      : r.state === 'ok' ? `<span style="color:var(--green,#22c55e)" class="small">✓ OK</span>`
      : `<span style="color:var(--red,#ef4444)" class="small" title="${esc(r.error || '')}">✗ ${esc((r.error || 'Failed').slice(0, 60))}</span>`;
    return `<div class="list-item" style="padding:10px 0;border-bottom:1px solid var(--border)">
      <div style="flex:1;min-width:0"><div class="title">${esc(r.name)}</div><div class="sub">${esc(r.host)}:${r.port}</div></div>
      <div style="min-width:220px;text-align:right">${dot}</div></div>`;
  }).join('');

  let close;
  await modal({
    title: 'Test all SMTP servers',
    size: 'lg',
    body: `<div id="test-all-list" style="max-height:460px;overflow-y:auto">${renderRows()}</div>
      <div id="test-all-footer" style="margin-top:16px"></div>`,
    actions: [{ label: 'Close', onClick: (_m, c) => { close = c; } }],
    onOpen: async (m) => {
      const list = $('#test-all-list', m);
      const footer = $('#test-all-footer', m);

      await Promise.all(rows.map(async (r) => {
        r.state = 'running';
        list.innerHTML = renderRows();
        try {
          const res = await api(`/api/smtp/${r.id}/test`, { method: 'POST' });
          r.state = res.ok ? 'ok' : 'fail';
          r.error = res.error || '';
        } catch {
          r.state = 'fail'; r.error = 'Request failed';
        }
        list.innerHTML = renderRows();
      }));

      const failed = rows.filter((r) => r.state === 'fail');
      if (failed.length) {
        footer.innerHTML = `<div class="note orange" style="margin:0;display:flex;align-items:center;gap:12px">
          ${icon('alert')}
          <div style="flex:1"><b>${failed.length} server${failed.length > 1 ? 's' : ''} failed.</b> Remove them from the list?</div>
          <button class="btn sm danger" id="remove-failed">Remove ${failed.length} failed</button>
        </div>`;
        $('#remove-failed', m).onclick = async () => {
          for (const r of failed) await api(`/api/smtp/${r.id}`, { method: 'DELETE' });
          toast(`Removed ${failed.length} server${failed.length > 1 ? 's' : ''}`, 'success');
          close?.(); done();
        };
      } else {
        footer.innerHTML = `<div class="note blue" style="margin:0">${icon('checkCircle')}<div>All ${rows.length} servers connected successfully.</div></div>`;
      }
    },
  });
}

async function importDialog(done) {
  await modal({
    title: 'Import SMTP servers from CSV',
    size: 'lg',
    body: `<div class="stack">
      <p class="muted small" style="margin:0">Paste a CSV / TSV (tab-separated) or upload a file. The first row is treated as a header when it contains any of the expected column names. Without a header, columns are assumed in order: <b>host, port, user, password, provider, mode</b>.</p>
      <div class="note" style="margin:0;padding:10px 14px;border-radius:8px;background:var(--surface2)">
        <code style="font-size:11px;white-space:pre">host,port,user,password,provider,mode
smtp.example.com,587,user@example.com,s3cr3t,My Provider,starttls</code>
      </div>
      <p class="muted small" style="margin:0">Accepted values for <b>mode</b>: <code>starttls</code>, <code>ssl</code>, <code>none</code>, <code>auto</code>. Duplicate entries (same host + port + user) are skipped.</p>
      <label class="field"><span>Display name for all imported servers</span>
        <input class="input" id="imp-name" placeholder="e.g. Acme Mail (leave blank to use the provider column)">
      </label>
      <label class="field"><span>Upload CSV file</span>
        <input type="file" class="input" id="imp-file" accept=".csv,.tsv,.txt">
      </label>
      <label class="field"><span>Or paste CSV / TSV text</span>
        <textarea class="input" id="imp-text" rows="10" placeholder="host,port,user,password,provider,mode&#10;smtp.example.com,587,user@example.com,s3cr3t,MailPro,starttls" style="font-family:var(--font-mono,monospace);font-size:12px"></textarea>
      </label>
      <div id="imp-result" style="display:none"></div>
    </div>`,
    actions: [
      { label: 'Cancel' },
      { label: 'Import servers', kind: 'primary', onClick: async (m, close) => {
        const file = $('#imp-file', m).files[0];
        let text = $('#imp-text', m).value.trim();
        if (file) {
          text = await file.text();
        }
        if (!text) { toast('Paste some CSV text or choose a file', 'error'); return false; }
        const name = $('#imp-name', m).value.trim();
        const res = await api('/api/smtp/import', { method: 'POST', body: { text, name } });
        const resultEl = $('#imp-result', m);
        resultEl.style.display = '';
        if (res.errors?.length) {
          resultEl.innerHTML = `<div class="note orange" style="margin:0">${icon('alert')}<div><b>${res.added} added, ${res.skipped} skipped.</b><ul style="margin:6px 0 0;padding-left:18px">${res.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div></div>`;
        } else {
          resultEl.innerHTML = `<div class="note blue" style="margin:0">${icon('checkCircle')}<div><b>${res.added} server${res.added !== 1 ? 's' : ''} imported successfully.</b></div></div>`;
        }
        if (res.added) { close(true); done(); } else return false;
      } },
    ],
    onOpen: (m) => {
      $('#imp-file', m).addEventListener('change', (e) => {
        const f = e.target.files[0];
        if (f) f.text().then((t) => { $('#imp-text', m).value = t; });
      });
    },
  });
}

async function editDialog(a, done) {
  const v = a || { name: '', host: '', port: 587, security: 'starttls', user: '', fromName: '', fromEmail: '', replyTo: '', perMinute: 0, dailyLimit: 0, weight: 1, maxConnections: 3, enabled: true };
  const collect = (m) => ({
    id: a?.id,
    name: $('#s-name', m).value, host: $('#s-host', m).value, port: Number($('#s-port', m).value), security: $('#s-sec', m).value,
    user: $('#s-user', m).value, pass: $('#s-pass', m).value,
    fromName: $('#s-fromName', m).value, fromEmail: $('#s-fromEmail', m).value, replyTo: $('#s-replyTo', m).value,
    perMinute: Number($('#s-pm', m).value), dailyLimit: Number($('#s-daily', m).value), weight: Number($('#s-weight', m).value),
    maxConnections: Number($('#s-conn', m).value), allowSelfSigned: $('#s-self', m).checked,
  });
  await modal({
    title: a ? `Edit ${a.name}` : 'Add SMTP server', size: 'lg',
    body: `<div class="stack">
      ${a ? '' : `<label class="field"><span>Provider</span><select class="input" id="s-preset">${Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('')}</select></label>`}
      <div class="form-grid" style="grid-template-columns:2fr 1fr 1fr">
        <label class="field"><span>Host</span><input class="input" id="s-host" value="${esc(v.host)}" placeholder="smtp.example.com"></label>
        <label class="field"><span>Port</span><input class="input" id="s-port" type="number" value="${v.port}"></label>
        <label class="field"><span>Security</span><select class="input" id="s-sec">
          ${[['starttls', 'STARTTLS'], ['ssl', 'SSL/TLS'], ['auto', 'Auto'], ['none', 'None']].map(([k, l]) => `<option value="${k}" ${v.security === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="form-grid">
        <label class="field"><span>Username</span><input class="input" id="s-user" value="${esc(v.user)}" autocomplete="off"></label>
        <label class="field"><span>Password / API key</span><input class="input" id="s-pass" type="password" autocomplete="new-password" placeholder="${a?.hasPass ? '•••••••• (unchanged)' : ''}"></label>
        <label class="field"><span>Display name</span><input class="input" id="s-name" value="${esc(v.name)}" placeholder="e.g. SES Primary"></label>
        <label class="field"><span>Default sender name</span><input class="input" id="s-fromName" value="${esc(v.fromName)}" placeholder="Acme Billing"></label>
        <label class="field"><span>Default from address</span><input class="input" id="s-fromEmail" value="${esc(v.fromEmail)}" placeholder="billing@acme.com"></label>
        <label class="field"><span>Reply-To</span><input class="input" id="s-replyTo" value="${esc(v.replyTo)}" placeholder="support@acme.com"></label>
      </div>
      <div class="field-label" style="margin-top:6px">Throughput &amp; rotation</div>
      <div class="form-grid" style="grid-template-columns:repeat(4,1fr)">
        <label class="field"><span>Per minute</span><input class="input" id="s-pm" type="number" min="0" value="${v.perMinute}"><span class="hint">0 = unlimited</span></label>
        <label class="field"><span>Daily cap</span><input class="input" id="s-daily" type="number" min="0" value="${v.dailyLimit}"><span class="hint">0 = unlimited</span></label>
        <label class="field"><span>Weight</span><input class="input" id="s-weight" type="number" min="1" value="${v.weight}"><span class="hint">Weighted rotation</span></label>
        <label class="field"><span>Connections</span><input class="input" id="s-conn" type="number" min="1" max="20" value="${v.maxConnections}"><span class="hint">Pool size</span></label>
      </div>
      <label class="switch small"><input type="checkbox" id="s-self" ${v.allowSelfSigned ? 'checked' : ''}><span class="track"></span>Allow self-signed TLS certificates</label>
    </div>`,
    actions: [
      { label: 'Test connection', onClick: async (m) => {
        const r = await api('/api/smtp/test', { method: 'POST', body: collect(m) });
        r.ok ? toast('Connection and login OK', 'success') : toast(r.error, 'error', 7000);
        return false;
      } },
      'spacer',
      { label: 'Cancel' },
      { label: a ? 'Save' : 'Add server', kind: 'primary', onClick: async (m) => {
        const body = collect(m);
        if (!body.host) { toast('Host is required', 'error'); return false; }
        if (a) await api(`/api/smtp/${a.id}`, { method: 'PUT', body });
        else await api('/api/smtp', { method: 'POST', body });
        toast('Server saved', 'success', 2000);
        return true;
      } },
    ],
    onOpen: (m) => {
      const preset = $('#s-preset', m);
      if (!preset) return;
      preset.onchange = () => {
        const p = PRESETS[preset.value];
        $('#s-host', m).value = p.host; $('#s-port', m).value = p.port; $('#s-sec', m).value = p.security;
        if (p.user) $('#s-user', m).value = p.user;
        if (!$('#s-name', m).value && preset.value !== 'custom') $('#s-name', m).value = p.label;
      };
    },
  }).then((r) => r && done());
}
