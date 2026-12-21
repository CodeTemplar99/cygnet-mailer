import { $$, api, esc, icon, fmt, ago, statusBadge, navigate } from '../app.js';

export default async function dashboard(root) {
  const [o, jobs, smtp] = await Promise.all([api('/api/overview'), api('/api/jobs'), api('/api/smtp')]);
  const greeting = ['Good night', 'Good morning', 'Good afternoon', 'Good evening'][Math.floor(new Date().getHours() / 6)];
  const rate = o.sent + o.failed ? ((o.sent / (o.sent + o.failed)) * 100).toFixed(1) + '%' : '—';
  const steps = [
    { done: o.smtp > 0, label: 'Connect an SMTP server', href: '#/smtp' },
    { done: o.lists > 0, label: 'Import an audience', href: '#/audiences' },
    { done: o.campaigns > 0, label: 'Send your first campaign', href: '#/compose' },
  ];

  root.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>${greeting}</h1><p>Here’s how your email delivery is doing.</p></div>
      <div class="actions"><a class="btn primary lg" href="#/compose">${icon('compose')} Compose</a></div></div>

    ${steps.every((s) => s.done) ? '' : `<div class="card card-pad" style="margin-bottom:16px">
      <h3 style="margin:0 0 12px;font-size:15px">Get started</h3>
      <div class="grid grid-3">${steps.map((s, i) => `<a href="${s.href}" class="row" style="gap:12px;color:inherit;text-decoration:none;padding:10px 12px;border-radius:10px;background:var(--surface-2);border:1px solid var(--hairline)">
        <span class="dot" style="width:24px;height:24px;display:grid;place-items:center;background:${s.done ? 'var(--green-fill)' : 'var(--surface-3)'};color:${s.done ? '#fff' : 'var(--text-2)'};font-size:12px;font-weight:600">${s.done ? icon('check') : i + 1}</span>
        <span style="${s.done ? 'color:var(--text-2);text-decoration:line-through' : 'font-weight:500'}">${s.label}</span></a>`).join('')}</div></div>`}

    <div class="grid grid-4" style="margin-bottom:16px">
      <div class="card stat"><div class="label">${icon('send')} Delivered (all time)</div><div class="value">${fmt(o.sent)}</div><div class="meta">${fmt(o.sentToday)} today</div></div>
      <div class="card stat"><div class="label">${icon('checkCircle')} Success rate</div><div class="value">${rate}</div><div class="meta">${fmt(o.failed)} failed</div></div>
      <div class="card stat"><div class="label">${icon('users')} Subscribed contacts</div><div class="value">${fmt(o.subscribed)}</div><div class="meta">across ${fmt(o.lists)} list${o.lists === 1 ? '' : 's'}</div></div>
      <div class="card stat"><div class="label">${icon('server')} SMTP servers</div><div class="value">${fmt(o.smtpEnabled)}<span style="font-size:18px;color:var(--text-3)"> / ${fmt(o.smtp)}</span></div><div class="meta">enabled for rotation</div></div>
    </div>

    <div class="grid" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);align-items:start">
      <div class="card"><div class="card-head"><h3>Recent campaigns</h3><a href="#/campaigns" class="small">View all</a></div>
        ${jobs.length ? `<table class="table"><tbody>${jobs.slice(0, 6).map((j) => `<tr class="clickable" data-id="${j.id}">
          <td><div style="font-weight:550">${esc(j.name)}</div><div class="muted small">${ago(j.createdAt)} · ${fmt(j.stats.total)} recipients</div></td>
          <td style="width:140px"><div class="bar"><div class="ok" style="width:${(j.stats.success / (j.stats.total || 1)) * 100}%"></div><div class="fail" style="width:${(j.stats.failed / (j.stats.total || 1)) * 100}%"></div></div></td>
          <td class="actions-cell">${statusBadge(j.status)}</td></tr>`).join('')}</tbody></table>`
          : `<div class="empty" style="padding:36px"><p>No campaigns yet.</p></div>`}
      </div>
      <div class="card"><div class="card-head"><h3>Server usage today</h3><a href="#/smtp" class="small">Manage</a></div>
        ${smtp.length ? `<div class="list">${smtp.map((s) => {
          const pct = s.dailyLimit ? Math.min(100, (s.sentToday / s.dailyLimit) * 100) : 0;
          return `<div class="list-item" style="flex-direction:column;align-items:stretch;gap:8px">
            <div class="row"><span class="dot ${s.enabled ? 'green' : 'gray'}"></span><span style="font-weight:500">${esc(s.name)}</span><span class="spacer"></span>
              <span class="muted small">${fmt(s.sentToday)}${s.dailyLimit ? ` / ${fmt(s.dailyLimit)}` : ''}</span></div>
            ${s.dailyLimit ? `<div class="bar"><div class="ok" style="width:${pct}%;background:${pct > 90 ? 'var(--orange-fill)' : 'var(--accent)'}"></div></div>` : ''}</div>`;
        }).join('')}</div>` : `<div class="empty" style="padding:36px"><p>No servers configured.</p></div>`}
      </div>
    </div></div>`;
  $$('tr[data-id]', root).forEach((tr) => (tr.onclick = () => navigate(`#/campaigns/${tr.dataset.id}`)));
}
