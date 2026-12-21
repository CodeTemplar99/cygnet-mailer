import { $, $$, api, esc, icon, fmt, ago, duration, toast, statusBadge, confirm, download, navigate } from '../app.js';

export default async function campaigns(root, [jobId]) {
  return jobId ? detail(root, jobId) : list(root);
}

// ---------- list ----------
async function list(root) {
  const render = (jobs) => {
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>Campaigns</h1><p>Every bulk send, with live and historical delivery results.</p></div>
        <div class="actions"><a class="btn primary" href="#/compose">${icon('plus')} New campaign</a></div></div>
      <div class="card">${jobs.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Campaign</th><th>Status</th><th style="width:220px">Progress</th><th class="num">Recipients</th><th class="num">Delivered</th><th class="num">Failed</th><th>Created</th></tr></thead>
        <tbody>${jobs.map((j) => {
          const done = j.stats.total ? (j.stats.sent + j.stats.skipped) / j.stats.total : 0;
          return `<tr class="clickable" data-id="${j.id}">
            <td><div style="font-weight:550">${esc(j.name)}</div><div class="muted small">${esc(j.subject || '')}</div></td>
            <td>${statusBadge(j.status)}</td>
            <td><div class="bar"><div class="ok" style="width:${(j.stats.success / (j.stats.total || 1)) * 100}%"></div><div class="fail" style="width:${(j.stats.failed / (j.stats.total || 1)) * 100}%"></div></div>
              <div class="muted small" style="margin-top:4px">${Math.round(done * 100)}%</div></td>
            <td class="num">${fmt(j.stats.total)}</td>
            <td class="num" style="color:var(--green)">${fmt(j.stats.success)}</td>
            <td class="num" style="color:${j.stats.failed ? 'var(--red)' : 'inherit'}">${fmt(j.stats.failed)}</td>
            <td class="muted">${ago(j.createdAt)}</td></tr>`;
        }).join('')}</tbody></table></div>`
        : `<div class="empty"><div class="glyph">${icon('campaigns')}</div><h3>No campaigns yet</h3><p>Start a bulk campaign from Compose to see live progress here.</p><a class="btn primary" href="#/compose">${icon('compose')} Compose</a></div>`}
      </div></div>`;
    $$('tr[data-id]', root).forEach((tr) => (tr.onclick = () => navigate(`#/campaigns/${tr.dataset.id}`)));
  };
  render(await api('/api/jobs'));
  const t = setInterval(async () => {
    const jobs = await api('/api/jobs').catch(() => null);
    if (jobs && jobs.some((j) => j.status === 'running')) render(jobs);
  }, 2000);
  return () => clearInterval(t);
}

// ---------- detail / live progress ----------
async function detail(root, jobId) {
  const [initial, smtp] = await Promise.all([api(`/api/jobs/${jobId}`), api('/api/smtp')]);
  const smtpName = (id) => smtp.find((s) => s.id === id)?.name || 'Removed server';
  let job = initial.job;
  let filter = '', query = '', page = 1;
  const R = 86, C = 2 * Math.PI * R;

  root.innerHTML = `<div class="page">
    <a class="crumb" href="#/campaigns">${icon('chevronLeft')} Campaigns</a>
    <div class="page-head">
      <div><h1 id="j-name"></h1><p id="j-sub"></p></div>
      <div class="actions" id="j-actions"></div>
    </div>
    <div id="j-note"></div>
    <div class="card" style="margin-bottom:16px">
      <div class="progress-hero">
        <div class="ring">
          <svg viewBox="0 0 200 200"><circle class="track" cx="100" cy="100" r="${R}" fill="none" stroke-width="14"/>
            <circle class="bar-ok" id="ring-ok" cx="100" cy="100" r="${R}" fill="none" stroke-width="14" stroke-linecap="round" stroke-dasharray="0 ${C}"/>
            <circle class="bar-fail" id="ring-fail" cx="100" cy="100" r="${R}" fill="none" stroke-width="14" stroke-linecap="round" stroke-dasharray="0 ${C}"/></svg>
          <div class="center"><div class="pct" id="pct">0%</div><div class="pct-sub" id="pct-sub">processed</div></div>
        </div>
        <div class="stack" style="gap:20px">
          <div class="progress-tiles">
            <div class="tile"><div class="label"><span class="dot blue"></span>Total emails</div><div class="value" id="s-total">0</div></div>
            <div class="tile"><div class="label"><span class="dot gray"></span>Sent</div><div class="value" id="s-sent">0</div></div>
            <div class="tile"><div class="label"><span class="dot green"></span>Successful</div><div class="value" id="s-success" style="color:var(--green)">0</div></div>
            <div class="tile"><div class="label"><span class="dot orange"></span>Pending</div><div class="value" id="s-pending">0</div></div>
            <div class="tile"><div class="label"><span class="dot red"></span>Failed</div><div class="value" id="s-failed" style="color:var(--red)">0</div></div>
          </div>
          <div class="bar" style="height:10px"><div class="ok" id="bar-ok"></div><div class="fail" id="bar-fail"></div></div>
          <div class="kv" id="kv"></div>
        </div>
      </div>
    </div>

    <div class="grid grid-2" style="margin-bottom:16px;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr)">
      <div class="card"><div class="card-head"><h3>SMTP servers</h3><span class="sub" id="strategy"></span></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Server</th><th class="num">Delivered</th><th class="num">Failed</th><th style="width:30%">Share</th></tr></thead><tbody id="per-smtp"></tbody></table></div></div>
      <div class="card"><div class="card-head"><h3>Activity</h3><span class="sub">Live</span></div><div class="log" id="log"></div></div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Recipients</h3>
        <div class="row">
          <div class="segmented" id="flt">
            <button data-f="" class="on">All</button><button data-f="sent">Delivered</button><button data-f="pending">Pending</button><button data-f="failed">Failed</button><button data-f="skipped">Skipped</button>
          </div>
          <input class="input" id="q" placeholder="Search email" style="width:200px;height:30px">
        </div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Email</th><th>Status</th><th>Server</th><th class="num">Attempts</th><th>Time</th><th>Details</th></tr></thead><tbody id="rows"></tbody></table></div>
      <div class="pager" id="pager"></div>
    </div></div>`;

  function renderHeader() {
    $('#j-name', root).textContent = job.name;
    $('#j-sub', root).innerHTML = `${statusBadge(job.status)} <span style="margin-left:8px">${esc(initial.compose.subject || '')}</span>`;
    const a = $('#j-actions', root);
    const btns = [];
    if (job.status === 'running') btns.push(`<button class="btn" data-a="pause">${icon('pause')} Pause</button>`);
    if (['paused', 'queued'].includes(job.status)) btns.push(`<button class="btn primary" data-a="resume">${icon('play')} Resume</button>`);
    if (['running', 'paused', 'queued'].includes(job.status)) btns.push(`<button class="btn danger" data-a="cancel">${icon('stop')} Cancel</button>`);
    if (['completed', 'cancelled'].includes(job.status) && job.stats.failed) btns.push(`<button class="btn primary" data-a="retry">${icon('refresh')} Retry ${fmt(job.stats.failed)} failed</button>`);
    btns.push(`<button class="btn" data-a="export">${icon('download')} Export CSV</button>`);
    if (['completed', 'cancelled'].includes(job.status)) btns.push(`<button class="btn icon danger" data-a="delete" title="Delete campaign">${icon('trash')}</button>`);
    const sig = btns.join('');
    if (a.dataset.sig !== sig) {
      a.dataset.sig = sig; a.innerHTML = sig;
      $$('button', a).forEach((b) => (b.onclick = () => act(b.dataset.a, b)));
    }
    $('#j-note', root).innerHTML = job.note ? `<div class="note" style="margin-bottom:16px">${icon('alert')}<div>${esc(job.note)}</div></div>` : '';
  }

  async function act(action, btn) {
    if (action === 'export') return download(`/api/jobs/${jobId}/export`);
    if (action === 'cancel' && !(await confirm('Cancel campaign?', 'Pending emails will not be sent. Messages already delivered cannot be recalled.', { danger: true, ok: 'Cancel campaign' }))) return;
    if (action === 'delete') {
      if (!(await confirm('Delete campaign?', 'Results and logs for this campaign will be removed.', { danger: true, ok: 'Delete' }))) return;
      await api(`/api/jobs/${jobId}`, { method: 'DELETE' });
      return navigate('#/campaigns');
    }
    btn.disabled = true;
    try { job = await api(`/api/jobs/${jobId}/${action}`, { method: 'POST' }); update(); if (action === 'retry') connect(); }
    catch (err) { toast(err.message, 'error'); }
    btn.disabled = false;
  }

  function update() {
    const s = job.stats;
    const total = s.total || 1;
    const processed = s.sent + s.skipped;
    $('#pct', root).textContent = `${Math.floor((processed / total) * 100)}%`;
    $('#pct-sub', root).textContent = `${fmt(processed)} of ${fmt(s.total)}`;
    const okLen = (s.success / total) * C, failLen = (s.failed / total) * C;
    $('#ring-ok', root).setAttribute('stroke-dasharray', `${okLen} ${C}`);
    $('#ring-fail', root).setAttribute('stroke-dasharray', `${failLen} ${C}`);
    $('#ring-fail', root).setAttribute('stroke-dashoffset', `${-okLen}`);
    // a zero-length dash with round caps still draws a dot, so hide empty segments
    $('#ring-ok', root).style.opacity = s.success ? 1 : 0;
    $('#ring-fail', root).style.opacity = s.failed ? 1 : 0;
    $('#s-total', root).textContent = fmt(s.total);
    $('#s-sent', root).textContent = fmt(s.sent);
    $('#s-success', root).textContent = fmt(s.success);
    $('#s-pending', root).textContent = fmt(s.pending);
    $('#s-failed', root).textContent = fmt(s.failed);
    $('#bar-ok', root).style.width = `${(s.success / total) * 100}%`;
    $('#bar-fail', root).style.width = `${(s.failed / total) * 100}%`;

    const started = job.startedAt ? new Date(job.startedAt) : null;
    const end = job.finishedAt ? new Date(job.finishedAt) : new Date();
    const elapsed = started ? end - started : null;
    // during the first minute extrapolate from elapsed time; afterwards use the server's 60s sliding window
    const avg = elapsed && s.sent ? Math.round(s.sent / (elapsed / 60000)) : 0;
    const rate = job.status === 'running' ? (elapsed < 60000 ? avg : job.ratePerMin || 0) : avg;
    const eta = job.status === 'running' && rate ? (s.pending / rate) * 60000 : null;
    const pct = s.sent ? ((s.success / s.sent) * 100).toFixed(1) : '—';
    $('#kv', root).innerHTML = `
      <span>Success rate <b>${pct}${s.sent ? '%' : ''}</b></span>
      <span>Throughput <b>${fmt(rate)}/min</b></span>
      <span>Elapsed <b>${duration(elapsed)}</b></span>
      <span>Remaining <b>${job.status === 'running' ? duration(eta) : '—'}</b></span>
      ${s.skipped ? `<span>Skipped <b>${fmt(s.skipped)}</b></span>` : ''}
      <span>Workers <b>${job.concurrency}</b></span>`;

    $('#strategy', root).textContent = job.smtpIds.length > 1 ? `${job.strategy.replace('_', ' ')} rotation` : 'single server';
    const totalSent = Object.values(job.perAccount).reduce((n, p) => n + p.success + p.failed, 0) || 1;
    $('#per-smtp', root).innerHTML = job.smtpIds.map((id) => {
      const p = job.perAccount[id] || { success: 0, failed: 0 };
      const share = ((p.success + p.failed) / totalSent) * 100;
      return `<tr><td>${esc(smtpName(id))}</td><td class="num">${fmt(p.success)}</td><td class="num" style="color:${p.failed ? 'var(--red)' : 'inherit'}">${fmt(p.failed)}</td>
        <td><div class="row"><div class="bar" style="flex:1"><div class="ok" style="width:${share}%;background:var(--accent)"></div></div><span class="muted small" style="width:36px;text-align:right">${Math.round(share)}%</span></div></td></tr>`;
    }).join('');
    renderHeader();
  }

  const logEl = $('#log', root);
  const logLine = (e) => `<div class="line ${e.level}"><span class="t">${new Date(e.t).toLocaleTimeString([], { hour12: false })}</span><span class="m">${e.email ? `<span class="muted">#${e.num ?? '?'}</span> <b>${esc(e.email)}</b> · ` : ''}${esc(e.message)}</span></div>`;
  logEl.innerHTML = initial.log.map(logLine).join('') || '<div class="muted small" style="padding:10px 18px">No activity yet.</div>';
  logEl.scrollTop = logEl.scrollHeight;
  function appendLog(e) {
    const stick = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 40;
    if (!logEl.querySelector('.line')) logEl.innerHTML = '';
    logEl.insertAdjacentHTML('beforeend', logLine(e));
    while (logEl.children.length > 300) logEl.firstChild.remove();
    if (stick) logEl.scrollTop = logEl.scrollHeight;
  }

  async function loadRows() {
    const r = await api(`/api/jobs/${jobId}?status=${filter}&q=${encodeURIComponent(query)}&page=${page}&size=50`);
    $('#rows', root).innerHTML = r.rows.length ? r.rows.map((x) => `<tr>
        <td>${esc(x.email)}</td><td>${statusBadge(x.status)}</td><td class="muted">${x.accountId ? esc(smtpName(x.accountId)) : '—'}</td>
        <td class="num">${x.attempts}</td><td class="muted small">${x.at ? new Date(x.at).toLocaleTimeString() : '—'}</td>
        <td class="err" title="${esc(x.error)}">${esc(x.error)}</td></tr>`).join('')
      : `<tr><td colspan="6" class="muted" style="text-align:center;padding:28px">No recipients match.</td></tr>`;
    const pages = Math.max(1, Math.ceil(r.total / r.size));
    $('#pager', root).innerHTML = `<span>${fmt(r.total)} recipient${r.total === 1 ? '' : 's'}</span>
      <div class="row"><button class="btn sm icon" id="pp" ${page <= 1 ? 'disabled' : ''}>${icon('chevronLeft')}</button>
      <span>Page ${page} of ${pages}</span><button class="btn sm icon" id="pn" ${page >= pages ? 'disabled' : ''}>${icon('chevronRight')}</button></div>`;
    $('#pp', root).onclick = () => { page--; loadRows(); };
    $('#pn', root).onclick = () => { page++; loadRows(); };
  }
  $$('#flt button', root).forEach((b) => (b.onclick = () => {
    $$('#flt button', root).forEach((x) => x.classList.toggle('on', x === b));
    filter = b.dataset.f; page = 1; loadRows();
  }));
  let qt; $('#q', root).oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { query = e.target.value; page = 1; loadRows(); }, 250); };

  // live updates via Server-Sent Events
  let es = null, rowTimer = null;
  function connect() {
    es?.close();
    es = new EventSource(`/api/jobs/${jobId}/events`);
    es.onmessage = (m) => {
      const evt = JSON.parse(m.data);
      if (evt.type === 'progress') {
        const wasRunning = job.status === 'running';
        job = evt.job; update();
        if (!rowTimer) rowTimer = setTimeout(() => { rowTimer = null; loadRows(); }, 1500);
        if (wasRunning && job.status === 'completed') toast(`Campaign complete · ${fmt(job.stats.success)} delivered, ${fmt(job.stats.failed)} failed`, job.stats.failed ? 'info' : 'success', 6000);
      } else if (evt.type === 'log') appendLog(evt.entry);
    };
  }
  update();
  loadRows();
  connect();
  const tick = setInterval(() => { if (job.status === 'running') update(); }, 1000);

  return () => { es?.close(); clearInterval(tick); clearTimeout(rowTimer); };
}
