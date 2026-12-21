import { $, $$, api, esc, icon, fmt, bytes, toast, modal, busy, uploadFiles, download, navigate, confirm } from '../app.js';
import { createEditor } from '../editor.js';

const DRAFT_KEY = 'compose-draft-v1';
const blankDraft = () => ({
  mode: 'single', fromName: '', fromEmail: '', replyTo: '', to: '', cc: '', bcc: '', subject: '', preheader: '',
  html: '', signatureId: '', attachments: [], smtpIds: [], strategy: 'round_robin',
  source: { type: 'list', listIds: [], text: '' }, bccAll: '', campaignName: '',
  concurrency: null, delayMs: null, maxRetries: null,
  pdf: { enabled: false, filename: 'document', personalize: false, format: 'A4', landscape: false },
});

export default async function compose(root) {
  const [smtp, lists, signatures, settings] = await Promise.all([
    api('/api/smtp'), api('/api/lists'), api('/api/signatures'), api('/api/settings'),
  ]);
  const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
  const d = { ...blankDraft(), ...(saved || {}) };
  d.pdf = { ...blankDraft().pdf, ...(d.pdf || {}) };
  d.source = { ...blankDraft().source, ...(d.source || {}) };
  d.smtpIds = d.smtpIds.filter((id) => smtp.some((s) => s.id === id && s.enabled));
  if (!d.smtpIds.length) d.smtpIds = smtp.filter((s) => s.enabled).slice(0, 1).map((s) => s.id);
  d.source.listIds = d.source.listIds.filter((id) => lists.some((l) => l.id === id));
  if (!saved && !d.signatureId) d.signatureId = signatures.find((s) => s.isDefault)?.id || '';
  let fileMeta = new Map((d.attachments || []).map((a) => [a.fileId, a]));

  const persist = () => localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, html: editor.getHTML() }));
  const defaultSmtp = () => smtp.find((s) => s.id === d.smtpIds[0]);

  root.innerHTML = `<div class="page wide">
    <div class="page-head">
      <div><h1>Compose</h1><p>Write once, send to one person or an entire audience.</p></div>
      <div class="actions">
        <div class="segmented" id="mode">
          <button data-mode="single">${icon('mail')} Single email</button>
          <button data-mode="bulk">${icon('campaigns')} Bulk campaign</button>
        </div>
      </div>
    </div>
    ${smtp.length ? '' : `<div class="note blue" style="margin-bottom:16px">${icon('info')}<div>Add an SMTP server before sending. <a href="#/smtp">Set up SMTP →</a></div></div>`}
    <div class="compose">
      <div class="card" id="compose-card" style="position:relative;overflow:hidden">
        <div class="mail-fields">
          <div class="mail-row bulk-only"><label>Campaign</label><input id="f-campaignName" placeholder="Internal name (optional)"></div>
          <div class="mail-row"><label>From</label>
            <input id="f-fromName" placeholder="Sender name" style="flex:.6">
            <input id="f-fromEmail" placeholder="sender@yourdomain.com">
          </div>
          <div class="mail-row single-only"><label>To</label><input id="f-to" placeholder="name@company.com, another@company.com">
            <button class="link-btn" id="toggle-cc">Cc / Bcc</button></div>
          <div class="mail-row single-only cc-row hidden"><label>Cc</label><input id="f-cc" placeholder="Copy"></div>
          <div class="mail-row single-only cc-row hidden"><label>Bcc</label><input id="f-bcc" placeholder="Blind copy — hidden from other recipients"></div>
          <div class="mail-row bulk-only"><label>Audience</label>
            <div id="audience-summary" style="flex:1;font-size:14px;cursor:pointer;padding:10px 0"></div>
            <button class="link-btn" id="pick-audience">Choose…</button></div>
          <div class="mail-row bulk-only"><label>Bcc copy</label><input id="f-bccAll" placeholder="Optional archive address added as Bcc to every message"></div>
          <div class="mail-row cc-row hidden single-reply"><label>Reply-To</label><input id="f-replyTo" placeholder="replies@yourdomain.com"></div>
          <div class="mail-row"><label>Subject</label><input id="f-subject" class="subject" placeholder="Subject — supports {{first_name}}"></div>
          <div class="mail-row"><label>Preheader</label><input id="f-preheader" placeholder="Preview text shown after the subject in the inbox (optional)"></div>
        </div>
        <div id="editor"></div>
        <div class="attachments" id="attachments"></div>
        <div class="compose-foot">
          <input type="file" id="file-input" multiple hidden>
          <button class="btn" id="attach">${icon('paperclip')} Attach</button>
          <button class="btn" id="inline-img">${icon('image')} Inline image</button>
          <div class="spacer"></div>
          <button class="btn" id="preview">${icon('eye')} Preview</button>
          <button class="btn" id="test-send">${icon('bolt')} Send test</button>
          <button class="btn primary lg" id="send">${icon('send')} <span>Send</span></button>
        </div>
      </div>

      <div class="side">
        <div class="card"><div class="card-pad">
          <div class="row"><h4>Delivery</h4><span class="spacer"></span><a href="#" class="small" id="smtp-select-all">Select all</a><a href="#/smtp" class="small">Manage</a></div>
          <div class="smtp-pick" id="smtp-pick"></div>
          <label class="field" id="strategy-wrap"><span>${icon('rotate')} SMTP rotation</span>
            <select class="input" id="f-strategy">
              <option value="round_robin">Round robin — evenly in turn</option>
              <option value="weighted">Weighted — by server weight</option>
              <option value="failover">Failover — primary first</option>
              <option value="random">Random</option>
            </select>
            <span class="hint" id="strategy-hint"></span></label>
          <div class="bulk-only form-grid" style="grid-template-columns:1fr 1fr 1fr;gap:10px">
            <label class="field"><span>Parallel</span><input class="input" type="number" min="1" max="20" id="f-concurrency"></label>
            <label class="field"><span>Delay ms</span><input class="input" type="number" min="0" step="50" id="f-delayMs"></label>
            <label class="field"><span>Retries</span><input class="input" type="number" min="0" max="5" id="f-maxRetries"></label>
          </div>
        </div></div>

        <div class="card"><div class="card-pad">
          <div class="row"><h4>Signature</h4><span class="spacer"></span><a href="#/signatures" class="small">Manage</a></div>
          <select class="input" id="f-signatureId"><option value="">No signature</option>
            ${signatures.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
        </div></div>

        <div class="card"><div class="card-pad">
          <div class="row"><h4>PDF attachment</h4><span class="spacer"></span>
            <label class="switch"><input type="checkbox" id="pdf-enabled"><span class="track"></span></label></div>
          <div class="muted small">Render this email's HTML to a PDF and attach it.</div>
          <div id="pdf-opts" class="stack" style="gap:12px">
            <label class="field"><span>File name</span><input class="input" id="pdf-filename" placeholder="Invoice-{{first_name}}"></label>
            <div class="form-grid" style="gap:10px">
              <label class="field"><span>Page</span><select class="input" id="pdf-format"><option>A4</option><option>Letter</option><option>Legal</option><option>A5</option></select></label>
              <label class="field"><span>Orientation</span><select class="input" id="pdf-landscape"><option value="">Portrait</option><option value="1">Landscape</option></select></label>
            </div>
            <label class="switch small"><input type="checkbox" id="pdf-personalize"><span class="track"></span>Personalise per recipient</label>
          </div>
          <button class="btn" id="pdf-download">${icon('download')} Download PDF</button>
        </div></div>

        <div class="card"><div class="card-pad">
          <h4>Personalisation</h4>
          <div class="muted small">Click a tag to insert it at the cursor. Use <span class="code">{{tag | "fallback"}}</span> for defaults.</div>
          <div class="row wrap" id="tags"></div>
        </div></div>
      </div>
    </div></div>`;

  // ---------- editor ----------
  const editor = createEditor($('#editor', root), {
    value: d.html,
    placeholder: 'Write your message… Paste or drop images to embed them.',
    onChange: () => schedulePersist(),
    mergeTags: () => mergeFields(),
  });
  let persistTimer;
  const schedulePersist = () => { clearTimeout(persistTimer); persistTimer = setTimeout(persist, 400); };

  // ---------- simple fields ----------
  for (const k of ['campaignName', 'fromName', 'fromEmail', 'to', 'cc', 'bcc', 'bccAll', 'replyTo', 'subject', 'preheader']) {
    const el = $(`#f-${k}`, root);
    el.value = d[k] || '';
    el.addEventListener('input', () => { d[k] = el.value; schedulePersist(); });
  }
  for (const k of ['concurrency', 'delayMs', 'maxRetries']) {
    const el = $(`#f-${k}`, root);
    el.value = d[k] ?? ({ concurrency: settings.defaultConcurrency, delayMs: settings.defaultDelayMs, maxRetries: settings.maxRetries })[k];
    el.addEventListener('input', () => { d[k] = el.value === '' ? null : Number(el.value); schedulePersist(); });
  }
  let showCc = !!(d.cc || d.bcc || d.replyTo);
  function syncCcRows() {
    const single = d.mode === 'single';
    $$('.single-only:not(.cc-row)', root).forEach((e) => e.classList.toggle('hidden', !single));
    $$('.single-only.cc-row', root).forEach((e) => e.classList.toggle('hidden', !single || !showCc));
    $('.single-reply', root).classList.toggle('hidden', single && !showCc); // Reply-To always visible in bulk
  }
  $('#toggle-cc', root).onclick = () => { showCc = !showCc; syncCcRows(); };

  const updateFromPlaceholder = () => {
    const s = defaultSmtp();
    $('#f-fromName', root).placeholder = s?.fromName || 'Sender name';
    $('#f-fromEmail', root).placeholder = s?.fromEmail || s?.user || 'sender@yourdomain.com';
  };

  // ---------- mode ----------
  function setMode(m) {
    d.mode = m;
    $$('#mode button', root).forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    $$('.bulk-only', root).forEach((e) => e.classList.toggle('hidden', m !== 'bulk'));
    syncCcRows();
    $('#send span', root).textContent = m === 'bulk' ? 'Start campaign' : 'Send';
    renderTags();
    persist();
  }
  $$('#mode button', root).forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));

  // ---------- SMTP picker ----------
  function renderSmtp() {
    const box = $('#smtp-pick', root);
    const btn = $('#smtp-select-all', root);
    if (!smtp.length) { box.innerHTML = '<div class="muted small" style="padding:6px 8px">No SMTP servers yet.</div>'; if (btn) btn.style.display = 'none'; return; }
    box.innerHTML = smtp.map((s) => `<label class="${s.enabled ? '' : 'muted'}">
        <input type="checkbox" class="check" value="${s.id}" ${d.smtpIds.includes(s.id) ? 'checked' : ''} ${s.enabled ? '' : 'disabled'}>
        <span>${esc(s.name)}</span>
        <span class="meta">${s.enabled ? `${fmt(s.sentToday)}${s.dailyLimit ? ' / ' + fmt(s.dailyLimit) : ''} today` : 'Disabled'}</span></label>`).join('');
    const enabledIds = smtp.filter((s) => s.enabled).map((s) => s.id);
    function syncSelectAll() {
      if (!btn) return;
      const allSelected = enabledIds.every((id) => d.smtpIds.includes(id));
      btn.textContent = allSelected ? 'Deselect all' : 'Select all';
    }
    $$('input', box).forEach((c) => (c.onchange = () => {
      d.smtpIds = $$('input:checked', box).map((x) => x.value);
      syncSelectAll(); updateStrategy(); updateFromPlaceholder(); persist();
    }));
    if (btn) {
      btn.onclick = (e) => {
        e.preventDefault();
        const allSelected = enabledIds.every((id) => d.smtpIds.includes(id));
        d.smtpIds = allSelected ? [] : [...enabledIds];
        $$('input', box).forEach((c) => { if (!c.disabled) c.checked = !allSelected; });
        syncSelectAll(); updateStrategy(); updateFromPlaceholder(); persist();
      };
    }
    syncSelectAll(); updateStrategy(); updateFromPlaceholder();
  }
  const hints = {
    round_robin: 'Each message goes to the next server in turn.',
    weighted: 'Servers with a higher weight carry more volume.',
    failover: 'Uses the first server; falls back when it errors or hits its limit.',
    random: 'Picks a random healthy server for each message.',
  };
  function updateStrategy() {
    $('#strategy-wrap', root).classList.toggle('hidden', d.smtpIds.length < 2);
    $('#f-strategy', root).value = d.strategy;
    $('#strategy-hint', root).textContent = hints[d.strategy] + ' Failing servers are cooled down automatically.';
  }
  $('#f-strategy', root).onchange = (e) => { d.strategy = e.target.value; updateStrategy(); persist(); };

  // ---------- signature ----------
  const sigSel = $('#f-signatureId', root);
  sigSel.value = d.signatureId || '';
  const applySig = () => editor.setSignature(signatures.find((s) => s.id === d.signatureId)?.html || '');
  sigSel.onchange = () => { d.signatureId = sigSel.value; applySig(); persist(); };
  applySig();

  // ---------- PDF ----------
  const pdfEl = { enabled: $('#pdf-enabled', root), filename: $('#pdf-filename', root), format: $('#pdf-format', root), landscape: $('#pdf-landscape', root), personalize: $('#pdf-personalize', root) };
  pdfEl.enabled.checked = d.pdf.enabled; pdfEl.filename.value = d.pdf.filename; pdfEl.format.value = d.pdf.format;
  pdfEl.landscape.value = d.pdf.landscape ? '1' : ''; pdfEl.personalize.checked = d.pdf.personalize;
  const syncPdf = () => {
    d.pdf = { enabled: pdfEl.enabled.checked, filename: pdfEl.filename.value || 'document', format: pdfEl.format.value, landscape: !!pdfEl.landscape.value, personalize: pdfEl.personalize.checked };
    $('#pdf-opts', root).classList.toggle('hidden', !d.pdf.enabled);
    persist();
  };
  Object.values(pdfEl).forEach((el) => el.addEventListener('change', syncPdf));
  pdfEl.filename.addEventListener('input', syncPdf);
  $('#pdf-opts', root).classList.toggle('hidden', !d.pdf.enabled);
  $('#pdf-download', root).onclick = async (e) => {
    const btn = e.currentTarget; busy(btn, true, 'Rendering…');
    try {
      await download('/api/pdf', { compose: payload(), listIds: d.source.listIds, options: d.pdf, filename: (d.pdf.filename || 'document').replace(/\{\{[^}]*\}\}/g, '').trim() || 'document' });
    } catch (err) { toast(err.message, 'error'); }
    busy(btn, false);
  };

  // ---------- audience ----------
  function audienceCount() {
    if (d.source.type === 'paste') return (d.source.text.match(/[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+/g) || []).length;
    return lists.filter((l) => d.source.listIds.includes(l.id)).reduce((n, l) => n + l.subscribed, 0);
  }
  function renderAudience() {
    const el = $('#audience-summary', root);
    if (d.source.type === 'paste') {
      const n = audienceCount();
      el.innerHTML = n ? `<b>${fmt(n)}</b> pasted recipient${n === 1 ? '' : 's'}` : '<span class="muted">Paste recipients…</span>';
    } else {
      const sel = lists.filter((l) => d.source.listIds.includes(l.id));
      el.innerHTML = sel.length
        ? `${sel.map((l) => `<span class="badge blue" style="margin-right:4px">${esc(l.name)}</span>`).join('')} <span class="muted small">${fmt(audienceCount())} subscribed</span>`
        : '<span class="muted">Choose one or more lists…</span>';
    }
    renderTags();
  }
  async function pickAudience() {
    const res = await modal({
      title: 'Choose audience', size: 'lg',
      subtitle: 'Each recipient gets an individual, personalised email. Unsubscribed contacts are skipped and duplicates removed.',
      body: `<div class="segmented" id="src-type" style="margin-bottom:16px"><button data-t="list">Mailing lists</button><button data-t="paste">Paste recipients</button></div>
        <div id="src-list"><div class="card" style="box-shadow:none;border:1px solid var(--hairline)"><div class="list">
          ${lists.length ? lists.map((l) => `<label class="list-item" style="cursor:pointer"><input type="checkbox" class="check" value="${l.id}" ${d.source.listIds.includes(l.id) ? 'checked' : ''}>
            <div class="ico">${icon('users')}</div><div><div class="title">${esc(l.name)}</div><div class="sub">${fmt(l.subscribed)} subscribed · ${l.fields.length} fields</div></div></label>`).join('')
            : `<div class="empty" style="padding:32px">No lists yet. <a href="#/audiences">Create one →</a></div>`}
        </div></div></div>
        <div id="src-paste" class="hidden"><label class="field"><span>One per line, or CSV with a header row (email, first_name, company…)</span>
          <textarea class="input mono" id="paste-text" rows="10" placeholder="email,first_name,company&#10;jane@acme.com,Jane,Acme&#10;Tim Cook <tim@example.com>">${esc(d.source.text)}</textarea></label></div>`,
      actions: [{ label: 'Cancel' }, {
        label: 'Done', kind: 'primary',
        onClick: (m) => ({ type: $('#src-type button.on', m).dataset.t, listIds: $$('#src-list input:checked', m).map((x) => x.value), text: $('#paste-text', m).value }),
      }],
      onOpen: (m) => {
        const set = (t) => { $$('#src-type button', m).forEach((b) => b.classList.toggle('on', b.dataset.t === t)); $('#src-list', m).classList.toggle('hidden', t !== 'list'); $('#src-paste', m).classList.toggle('hidden', t !== 'paste'); };
        $$('#src-type button', m).forEach((b) => (b.onclick = () => set(b.dataset.t)));
        set(d.source.type);
      },
    });
    if (!res) return;
    d.source = res; renderAudience(); persist();
  }
  $('#pick-audience', root).onclick = pickAudience;
  $('#audience-summary', root).onclick = pickAudience;

  // ---------- merge tags ----------
  function mergeFields() {
    const f = new Set();
    if (d.mode === 'bulk' && d.source.type === 'list') lists.filter((l) => d.source.listIds.includes(l.id)).forEach((l) => l.fields.forEach((x) => f.add(x)));
    if (d.mode === 'bulk' && d.source.type === 'paste') {
      const header = (d.source.text.split(/\r?\n/)[0] || '');
      if (!header.includes('@')) header.split(/[,;\t|]/).map((h) => h.trim().toLowerCase().replace(/[\s\-.]+/g, '_')).filter((h) => h && !/^e_?mail/.test(h)).forEach((x) => f.add(x));
    }
    return [...f];
  }
  let lastFocus = null;
  ['#f-subject', '#f-preheader', '#f-fromName'].forEach((s) => $(s, root).addEventListener('focus', (e) => (lastFocus = e.target)));
  $('#editor', root).addEventListener('focusin', () => (lastFocus = null));
  function renderTags() {
    const tags = [...new Set(['first_name', 'last_name', 'email', ...mergeFields(), 'date', ...(d.mode === 'bulk' ? ['unsubscribe_url'] : [])])];
    $('#tags', root).innerHTML = tags.map((t) => `<button class="tag" data-t="${esc(t)}">{{${esc(t)}}}</button>`).join('');
    $$('#tags .tag', root).forEach((b) => {
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => {
        const tag = `{{${b.dataset.t}}}`;
        if (lastFocus && document.activeElement === lastFocus) {
          lastFocus.setRangeText(tag, lastFocus.selectionStart, lastFocus.selectionEnd, 'end');
          lastFocus.dispatchEvent(new Event('input'));
        } else if (b.dataset.t === 'unsubscribe_url') editor.insertHTML('<a href="{{unsubscribe_url}}">Unsubscribe</a>');
        else editor.insertHTML(tag);
      };
    });
  }

  // ---------- attachments ----------
  function renderAttachments() {
    $('#attachments', root).innerHTML = d.attachments.map((a) => {
      const isImg = a.mime?.startsWith('image/');
      return `<div class="chip" data-id="${a.fileId}">${icon(isImg ? 'image' : 'paperclip')}
        <span class="name" title="${esc(a.name)}">${esc(a.name)}</span><span class="size">${bytes(a.size || 0)}</span>
        <button class="inl ${a.inline ? 'on' : ''}" title="${isImg ? 'Show the image inside the message body' : 'Mark as inline (displayed by the mail client where supported)'}">${isImg ? 'In body' : 'Inline'}</button>
        <button class="x" title="Remove">${icon('x')}</button></div>`;
    }).join('');
    $$('#attachments .chip', root).forEach((chip) => {
      const a = d.attachments.find((x) => x.fileId === chip.dataset.id);
      $('.x', chip).onclick = () => {
        d.attachments = d.attachments.filter((x) => x !== a);
        if (a.inline && a.mime?.startsWith('image/')) editor.removeFileRefs(a.fileId);
        renderAttachments(); persist();
      };
      $('.inl', chip).onclick = () => {
        a.inline = !a.inline;
        if (a.mime?.startsWith('image/')) {
          if (a.inline) editor.insertImage({ id: a.fileId, name: a.name });
          else editor.removeFileRefs(a.fileId);
        }
        renderAttachments(); persist();
      };
    });
  }
  async function addFiles(files, { inline = false } = {}) {
    if (!files.length) return;
    try {
      const up = await uploadFiles(files);
      for (const f of up) {
        const a = { fileId: f.id, name: f.name, size: f.size, mime: f.mime, inline };
        d.attachments.push(a);
        if (inline && f.mime.startsWith('image/')) editor.insertImage(f);
      }
      renderAttachments(); persist();
      toast(`${up.length} file${up.length > 1 ? 's' : ''} attached`, 'success', 2000);
    } catch (err) { toast(err.message, 'error'); }
  }
  const fileInput = $('#file-input', root);
  let nextInline = false;
  $('#attach', root).onclick = () => { nextInline = false; fileInput.accept = ''; fileInput.click(); };
  $('#inline-img', root).onclick = () => { nextInline = true; fileInput.accept = 'image/*'; fileInput.click(); };
  fileInput.onchange = () => { addFiles([...fileInput.files], { inline: nextInline }); fileInput.value = ''; };

  const card = $('#compose-card', root);
  let dragDepth = 0;
  card.addEventListener('dragenter', (e) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    if (++dragDepth === 1) card.insertAdjacentHTML('beforeend', '<div class="drop-hint">Drop files to attach</div>');
  });
  card.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('.drop-hint', card)?.remove(); } });
  card.addEventListener('dragover', (e) => e.preventDefault());
  card.addEventListener('drop', (e) => {
    e.preventDefault(); dragDepth = 0; $('.drop-hint', card)?.remove();
    const inEditor = e.target.closest('.editor-area');
    const files = [...e.dataTransfer.files];
    if (inEditor) addFiles(files.filter((f) => f.type.startsWith('image/')), { inline: true }).then(() => addFiles(files.filter((f) => !f.type.startsWith('image/'))));
    else addFiles(files);
  });

  // ---------- payload ----------
  function payload() {
    return {
      fromName: d.fromName, fromEmail: d.fromEmail, replyTo: d.replyTo,
      subject: d.subject, preheader: d.preheader, html: editor.getHTML(),
      signatureId: d.signatureId,
      attachments: d.attachments.map((a) => ({ fileId: a.fileId, inline: a.inline })),
      pdf: d.pdf,
    };
  }
  function validate() {
    if (!d.smtpIds.length) throw new Error('Select at least one SMTP server');
    if (!d.subject.trim()) throw new Error('Add a subject');
    if (!editor.getHTML().replace(/<[^>]*>|&nbsp;/g, '').trim() && !editor.getHTML().includes('<img')) throw new Error('The message body is empty');
  }

  // ---------- preview ----------
  $('#preview', root).onclick = async () => {
    try {
      const sampleList = d.mode === 'bulk' && d.source.type === 'list' ? d.source.listIds : [];
      const { html, contact: c } = await api('/api/preview', { method: 'POST', body: { compose: payload(), listIds: sampleList } });
      const s = defaultSmtp();
      const fill = (t) => t.replace(/\{\{\s*([\w.\- ]+?)\s*(?:\|\s*"?([^}"]*)"?)?\s*\}\}/g, (_, k, fb) => {
        const key = k.trim().toLowerCase().replace(/[\s\-.]+/g, '_');
        const v = key === 'email' ? c.email : c.data?.[key] ?? (key === 'first_name' && c.data?.name ? String(c.data.name).split(' ')[0] : undefined);
        return v ?? fb ?? '';
      });
      const from = `${fill(d.fromName) || s?.fromName || ''} <${fill(d.fromEmail) || s?.fromEmail || s?.user || 'not set'}>`;
      const to = d.mode === 'bulk' ? `${c.email} <span class="muted">(sample recipient)</span>` : esc(d.to || '—');
      const atts = [...d.attachments.filter((a) => !(a.inline && a.mime?.startsWith('image/'))).map((a) => a.name), ...(d.pdf.enabled ? [fill(d.pdf.filename || 'document') + '.pdf'] : [])];
      await modal({
        title: 'Preview', size: 'lg',
        body: `<div class="card" style="box-shadow:none;border:1px solid var(--hairline);overflow:hidden">
          <div class="row" style="padding:10px 14px;border-bottom:1px solid var(--hairline)">
            <div class="segmented" id="pv-size"><button data-s="desktop" class="on">${icon('monitor')} Desktop</button><button data-s="mobile">${icon('phone')} Mobile</button></div>
            <span class="spacer"></span><span class="muted small">Rendered with personalisation applied</span></div>
          <div class="preview-meta">
            <span class="k">From</span><span>${esc(from)}</span>
            <span class="k">To</span><span>${to}</span>
            ${d.mode === 'single' && d.cc ? `<span class="k">Cc</span><span>${esc(d.cc)}</span>` : ''}
            ${d.mode === 'single' && d.bcc ? `<span class="k">Bcc</span><span>${esc(d.bcc)}</span>` : ''}
            <span class="k">Subject</span><span><b>${esc(fill(d.subject)) || '<span class="muted">(no subject)</span>'}</b></span>
            ${atts.length ? `<span class="k">Attached</span><span>${atts.map((n) => `<span class="badge">${icon('paperclip')} ${esc(n)}</span>`).join(' ')}</span>` : ''}
          </div>
          <div class="preview-frame-wrap" style="border-radius:0"><iframe class="preview-frame" id="pv-frame" sandbox="allow-same-origin allow-popups" title="Email preview"></iframe></div></div>`,
        actions: [{ label: 'Close', kind: 'primary' }],
        onOpen: (m) => {
          const fr = $('#pv-frame', m);
          fr.srcdoc = html.replace('<head>', '<head><base target="_blank">');
          $$('#pv-size button', m).forEach((b) => (b.onclick = () => {
            $$('#pv-size button', m).forEach((x) => x.classList.toggle('on', x === b));
            fr.classList.toggle('mobile', b.dataset.s === 'mobile');
          }));
        },
      });
    } catch (err) { toast(err.message, 'error'); }
  };

  // ---------- test send ----------
  $('#test-send', root).onclick = async () => {
    try { validate(); } catch (err) { return toast(err.message, 'error'); }
    const last = localStorage.getItem('test-address') || '';
    await modal({
      title: 'Send a test',
      subtitle: d.mode === 'bulk' ? 'Personalised with the first contact of the selected audience. Subject is prefixed with [Test].' : 'Subject is prefixed with [Test].',
      body: `<label class="field"><span>Send to</span><input class="input" id="test-to" value="${esc(last)}" placeholder="you@company.com" autofocus></label>`,
      actions: [{ label: 'Cancel' }, {
        label: 'Send test', kind: 'primary',
        onClick: async (m) => {
          const to = $('#test-to', m).value.trim();
          if (!to) return false;
          localStorage.setItem('test-address', to);
          const r = await api('/api/send/test', { method: 'POST', body: { compose: payload(), smtpIds: d.smtpIds, to, listIds: d.mode === 'bulk' && d.source.type === 'list' ? d.source.listIds : [] } });
          toast(`Test sent via ${r.account}`, 'success');
          return true;
        },
      }],
    });
  };

  // ---------- send ----------
  $('#send', root).onclick = async (e) => {
    const btn = e.currentTarget;
    try { validate(); } catch (err) { return toast(err.message, 'error'); }
    if (d.mode === 'single') {
      if (!d.to.trim() && !d.bcc.trim()) return toast('Add at least one recipient', 'error');
      busy(btn, true, 'Sending…');
      try {
        const r = await api('/api/send', { method: 'POST', body: { compose: payload(), smtpIds: d.smtpIds, to: d.to, cc: d.cc, bcc: d.bcc } });
        toast(`Sent to ${r.accepted.length} recipient${r.accepted.length === 1 ? '' : 's'} via ${r.account}${r.rejected.length ? ` · ${r.rejected.length} rejected` : ''}`, 'success', 5000);
        d.to = ''; d.cc = ''; d.bcc = '';
        ['to', 'cc', 'bcc'].forEach((k) => ($(`#f-${k}`, root).value = ''));
        persist();
      } catch (err) { toast(err.message, 'error', 6000); }
      busy(btn, false);
      return;
    }
    // bulk
    const n = audienceCount();
    if (!n) return toast('Choose an audience with at least one subscribed contact', 'error');
    const servers = smtp.filter((s) => d.smtpIds.includes(s.id));
    const ok = await confirm('Start campaign?',
      `${fmt(n)} personalised emails will be sent through ${servers.length} SMTP server${servers.length > 1 ? 's' : ''}${servers.length > 1 ? ` using ${d.strategy.replace('_', ' ')} rotation` : ''}. You can pause or cancel at any time.`,
      { ok: 'Start sending' });
    if (!ok) return;
    busy(btn, true, 'Starting…');
    try {
      const job = await api('/api/jobs', {
        method: 'POST',
        body: {
          name: d.campaignName, compose: payload(), source: d.source, smtpIds: d.smtpIds, strategy: d.strategy,
          concurrency: d.concurrency ?? settings.defaultConcurrency, delayMs: d.delayMs ?? settings.defaultDelayMs, maxRetries: d.maxRetries ?? settings.maxRetries, bcc: d.bccAll,
        },
      });
      navigate(`#/campaigns/${job.id}`);
    } catch (err) { toast(err.message, 'error'); busy(btn, false); }
  };

  renderSmtp();
  renderAudience();
  renderAttachments();
  setMode(d.mode);

  // clear draft action via keyboard shortcut ⌘⇧N is overkill; offer a small link in header
  const clear = document.createElement('button');
  clear.className = 'btn ghost'; clear.textContent = 'New draft';
  clear.onclick = async () => {
    if (!(await confirm('Start a new draft?', 'The current subject, body and attachments will be cleared.', { ok: 'Clear' }))) return;
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...blankDraft(), mode: d.mode, smtpIds: d.smtpIds, strategy: d.strategy, signatureId: d.signatureId, fromName: d.fromName, fromEmail: d.fromEmail }));
    compose(root);
  };
  $('.page-head .actions', root).prepend(clear);

  return () => { clearTimeout(persistTimer); persist(); };
}
