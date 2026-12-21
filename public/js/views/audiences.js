import { $, $$, api, esc, icon, fmt, ago, toast, modal, confirm, prompt, statusBadge, download, navigate } from '../app.js';

export default async function audiences(root, [listId]) {
  return listId ? detail(root, listId) : overview(root);
}

async function overview(root) {
  const lists = await api('/api/lists');
  root.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Audiences</h1><p>Marketing lists with custom fields for personalisation.</p></div>
      <div class="actions"><button class="btn primary" id="new">${icon('plus')} New list</button></div></div>
    ${lists.length ? `<div class="grid grid-3">${lists.map((l) => `
      <a class="card card-pad" href="#/audiences/${l.id}" style="color:inherit;text-decoration:none;display:block">
        <div class="row" style="margin-bottom:14px"><div class="list-item" style="padding:0;border:0"><div class="ico">${icon('users')}</div></div><span class="spacer"></span><span class="muted small">${ago(l.createdAt)}</span></div>
        <div style="font-weight:600;font-size:16px">${esc(l.name)}</div>
        <div class="muted small" style="min-height:18px">${esc(l.description || '')}</div>
        <div class="row" style="margin-top:16px;gap:20px">
          <div><div style="font-size:22px;font-weight:650">${fmt(l.subscribed)}</div><div class="muted small">Subscribed</div></div>
          <div><div style="font-size:22px;font-weight:650;color:var(--text-3)">${fmt(l.unsubscribed)}</div><div class="muted small">Unsubscribed</div></div>
        </div>
        <div class="row wrap" style="margin-top:14px;gap:4px">${l.fields.slice(0, 6).map((f) => `<span class="badge">${esc(f)}</span>`).join('')}${l.fields.length > 6 ? `<span class="badge">+${l.fields.length - 6}</span>` : ''}</div>
      </a>`).join('')}</div>`
      : `<div class="card empty"><div class="glyph">${icon('users')}</div><h3>Create your first audience</h3><p>Import a CSV with an <span class="code">email</span> column. Every other column becomes a personalisation tag.</p><button class="btn primary" id="new2">${icon('plus')} New list</button></div>`}
  </div>`;
  const create = async () => {
    const name = await prompt('New list', { label: 'List name', placeholder: 'e.g. Newsletter subscribers', ok: 'Create' });
    if (!name) return;
    const l = await api('/api/lists', { method: 'POST', body: { name } });
    navigate(`#/audiences/${l.id}`);
    setTimeout(() => importDialog(l.id), 300);
  };
  $('#new', root).onclick = create;
  $('#new2', root)?.addEventListener('click', create);
}

export async function importDialog(listId, onDone = () => window.dispatchEvent(new HashChangeEvent('hashchange'))) {
  let file = null;
  const res = await modal({
    title: 'Import contacts', size: 'lg',
    subtitle: 'CSV, TSV or plain text. Needs an <span class="code">email</span> column; other columns (first_name, company…) become tags. Existing emails are updated, not duplicated.',
    body: `<div class="segmented" id="imp-mode" style="margin-bottom:14px"><button data-m="file" class="on">Upload file</button><button data-m="paste">Paste</button></div>
      <div id="imp-file"><div class="dropzone" id="drop">${icon('upload')}<div style="margin-top:6px"><b>Choose a CSV</b> or drop it here</div><div class="small" id="fname" style="margin-top:4px"></div><input type="file" id="fi" accept=".csv,.tsv,.txt,text/csv" hidden></div></div>
      <div id="imp-paste" class="hidden"><textarea class="input mono" id="txt" rows="10" placeholder="email,first_name,last_name,company&#10;jane@acme.com,Jane,Appleseed,Acme"></textarea></div>`,
    actions: [{ label: 'Cancel' }, {
      label: 'Import', kind: 'primary',
      onClick: async (m) => {
        const mode = $('#imp-mode .on', m).dataset.m;
        let r;
        if (mode === 'file') {
          if (!file) { toast('Choose a file first', 'error'); return false; }
          const form = new FormData(); form.append('file', file);
          r = await api(`/api/lists/${listId}/import`, { method: 'POST', form });
        } else {
          const text = $('#txt', m).value;
          if (!text.trim()) return false;
          r = await api(`/api/lists/${listId}/import`, { method: 'POST', body: { text } });
        }
        toast(`Imported · ${fmt(r.added)} added, ${fmt(r.updated)} updated`, 'success');
        return r;
      },
    }],
    onOpen: (m) => {
      $$('#imp-mode button', m).forEach((b) => (b.onclick = () => {
        $$('#imp-mode button', m).forEach((x) => x.classList.toggle('on', x === b));
        $('#imp-file', m).classList.toggle('hidden', b.dataset.m !== 'file');
        $('#imp-paste', m).classList.toggle('hidden', b.dataset.m !== 'paste');
      }));
      const drop = $('#drop', m), fi = $('#fi', m);
      const pick = (f) => { if (f) { file = f; $('#fname', m).textContent = `${f.name} · ${(f.size / 1024).toFixed(0)} KB`; } };
      drop.onclick = () => fi.click();
      fi.onchange = () => pick(fi.files[0]);
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
      drop.ondragleave = () => drop.classList.remove('over');
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); };
    },
  });
  if (res) onDone(res);
}

async function detail(root, listId) {
  let q = '', status = '', page = 1;
  const selected = new Set();
  let list;

  root.innerHTML = `<div class="page wide">
    <a class="crumb" href="#/audiences">${icon('chevronLeft')} Audiences</a>
    <div class="page-head"><div><h1 id="l-name"></h1><p id="l-sub"></p></div>
      <div class="actions">
        <button class="btn" id="rename">${icon('edit')} Rename</button>
        <button class="btn" id="export">${icon('download')} Export</button>
        <button class="btn" id="add">${icon('plus')} Add contact</button>
        <button class="btn primary" id="import">${icon('upload')} Import</button>
      </div></div>
    <div class="card">
      <div class="card-head">
        <div class="row">
          <div class="segmented" id="flt"><button data-s="" class="on">All</button><button data-s="subscribed">Subscribed</button><button data-s="unsubscribed">Unsubscribed</button><button data-s="bounced">Bounced</button></div>
        </div>
        <div class="row">
          <button class="btn sm danger hidden" id="del-sel">${icon('trash')} Delete <span></span></button>
          <input class="input" id="q" placeholder="Search contacts" style="width:240px;height:30px">
        </div>
      </div>
      <div class="table-wrap"><table class="table"><thead id="thead"></thead><tbody id="rows"></tbody></table></div>
      <div class="pager" id="pager"></div>
    </div>
    <div class="row" style="margin-top:16px;justify-content:space-between">
      <span class="muted small">Unsubscribe links (<span class="code">{{unsubscribe_url}}</span>) mark contacts as unsubscribed automatically.</span>
      <button class="btn ghost danger" id="del-list">${icon('trash')} Delete list</button>
    </div></div>`;

  async function load() {
    const r = await api(`/api/lists/${listId}/contacts?q=${encodeURIComponent(q)}&status=${status}&page=${page}&size=50`);
    list = r.list;
    $('#l-name', root).textContent = list.name;
    $('#l-sub', root).textContent = `${fmt(list.total)} contacts · ${fmt(list.subscribed)} subscribed · ${fmt(list.unsubscribed)} unsubscribed`;
    const fields = list.fields.slice(0, 6);
    $('#thead', root).innerHTML = `<tr><th style="width:36px"><input type="checkbox" class="check" id="all"></th><th>Email</th>${fields.map((f) => `<th>${esc(f)}</th>`).join('')}<th>Status</th><th></th></tr>`;
    $('#rows', root).innerHTML = r.rows.length ? r.rows.map((c) => `<tr data-id="${c.id}">
        <td><input type="checkbox" class="check row-check" ${selected.has(c.id) ? 'checked' : ''}></td>
        <td style="font-weight:500">${esc(c.email)}</td>
        ${fields.map((f) => `<td class="muted">${esc(c.data[f] ?? '')}</td>`).join('')}
        <td>${statusBadge(c.status)}</td>
        <td class="actions-cell"><button class="btn sm icon ghost edit" title="Edit">${icon('edit')}</button></td></tr>`).join('')
      : `<tr><td colspan="${fields.length + 4}"><div class="empty" style="padding:36px"><h3>${list.total ? 'No matches' : 'No contacts yet'}</h3><p>${list.total ? 'Try a different search.' : 'Import a CSV or add contacts one at a time.'}</p></div></td></tr>`;
    const pages = Math.max(1, Math.ceil(r.total / r.size));
    $('#pager', root).innerHTML = `<span>${fmt(r.total)} shown</span><div class="row"><button class="btn sm icon" id="pp" ${page <= 1 ? 'disabled' : ''}>${icon('chevronLeft')}</button><span>Page ${page} of ${pages}</span><button class="btn sm icon" id="pn" ${page >= pages ? 'disabled' : ''}>${icon('chevronRight')}</button></div>`;
    $('#pp', root).onclick = () => { page--; load(); };
    $('#pn', root).onclick = () => { page++; load(); };
    $('#all', root).onchange = (e) => { $$('.row-check', root).forEach((c) => { c.checked = e.target.checked; c.dispatchEvent(new Event('change')); }); };
    $$('#rows tr[data-id]', root).forEach((tr) => {
      const c = r.rows.find((x) => x.id === tr.dataset.id);
      $('.row-check', tr).onchange = (e) => { e.target.checked ? selected.add(c.id) : selected.delete(c.id); syncSel(); };
      $('.edit', tr).onclick = () => editContact(c);
    });
    syncSel();
  }
  function syncSel() {
    const b = $('#del-sel', root);
    b.classList.toggle('hidden', !selected.size);
    $('span', b).textContent = selected.size;
  }

  async function editContact(c) {
    const isNew = !c;
    c = c || { email: '', data: {}, status: 'subscribed' };
    const fields = [...new Set([...list.fields, ...Object.keys(c.data)])];
    const res = await modal({
      title: isNew ? 'Add contact' : 'Edit contact',
      body: `<div class="form-grid">
        <label class="field full"><span>Email</span><input class="input" id="c-email" value="${esc(c.email)}" type="email" autofocus></label>
        ${fields.map((f) => `<label class="field"><span>${esc(f)}</span><input class="input" data-f="${esc(f)}" value="${esc(c.data[f] ?? '')}"></label>`).join('')}
        <label class="field"><span>New field <span class="muted">(optional)</span></span><input class="input" id="c-nf" placeholder="field_name"></label>
        <label class="field"><span>Value</span><input class="input" id="c-nv"></label>
        ${isNew ? '' : `<label class="field full"><span>Status</span><select class="input" id="c-status">${['subscribed', 'unsubscribed', 'bounced'].map((s) => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`}
      </div>`,
      actions: [{ label: 'Cancel' }, {
        label: isNew ? 'Add' : 'Save', kind: 'primary',
        onClick: async (m) => {
          const data = {};
          $$('[data-f]', m).forEach((i) => (data[i.dataset.f] = i.value));
          if ($('#c-nf', m).value.trim()) data[$('#c-nf', m).value.trim()] = $('#c-nv', m).value;
          const body = { email: $('#c-email', m).value, data, status: $('#c-status', m)?.value };
          if (isNew) await api(`/api/lists/${listId}/contacts`, { method: 'POST', body });
          else await api(`/api/lists/${listId}/contacts/${c.id}`, { method: 'PUT', body });
          return true;
        },
      }],
    });
    if (res) { toast(isNew ? 'Contact added' : 'Contact saved', 'success', 2000); load(); }
  }

  $$('#flt button', root).forEach((b) => (b.onclick = () => { $$('#flt button', root).forEach((x) => x.classList.toggle('on', x === b)); status = b.dataset.s; page = 1; load(); }));
  let t; $('#q', root).oninput = (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value; page = 1; load(); }, 250); };
  $('#add', root).onclick = () => editContact(null);
  $('#import', root).onclick = () => importDialog(listId, () => load());
  $('#export', root).onclick = () => download(`/api/lists/${listId}/export`);
  $('#rename', root).onclick = async () => {
    const name = await prompt('Rename list', { label: 'List name', value: list.name });
    if (name) { await api(`/api/lists/${listId}`, { method: 'PUT', body: { name } }); load(); }
  };
  $('#del-sel', root).onclick = async () => {
    if (!(await confirm(`Delete ${selected.size} contact${selected.size > 1 ? 's' : ''}?`, 'This cannot be undone.', { danger: true, ok: 'Delete' }))) return;
    await api(`/api/lists/${listId}/contacts/delete`, { method: 'POST', body: { ids: [...selected] } });
    selected.clear(); load();
  };
  $('#del-list', root).onclick = async () => {
    if (!(await confirm(`Delete “${list.name}”?`, `All ${fmt(list.total)} contacts in this list will be permanently removed.`, { danger: true, ok: 'Delete list' }))) return;
    await api(`/api/lists/${listId}`, { method: 'DELETE' });
    navigate('#/audiences');
  };
  await load();
}
