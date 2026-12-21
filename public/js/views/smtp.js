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
      <div class="actions"><button class="btn primary" id="add">${icon('plus')} Add server</button></div></div>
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
