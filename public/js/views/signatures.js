import { $, $$, api, esc, icon, toast, confirm } from '../app.js';
import { createEditor } from '../editor.js';

export default async function signatures(root) {
  let sigs = await api('/api/signatures');
  let current = sigs[0] || null;

  root.innerHTML = `<div class="page wide">
    <div class="page-head"><div><h1>Signatures</h1><p>Reusable sign-offs appended below the message. Tags like <span class="code">{{first_name}}</span> work here too.</p></div>
      <div class="actions"><button class="btn primary" id="new">${icon('plus')} New signature</button></div></div>
    <div class="grid" style="grid-template-columns:280px minmax(0,1fr);align-items:start">
      <div class="card"><div class="list" id="sig-list"></div></div>
      <div class="card" id="sig-edit"></div>
    </div></div>`;

  function renderList() {
    $('#sig-list', root).innerHTML = sigs.length ? sigs.map((s) => `
      <div class="list-item" data-id="${s.id}" style="cursor:pointer;${current?.id === s.id ? 'background:var(--accent-soft)' : ''}">
        <div class="ico">${icon('signature')}</div>
        <div style="min-width:0"><div class="title">${esc(s.name)}</div><div class="sub">${s.isDefault ? 'Default' : '&nbsp;'}</div></div>
      </div>`).join('') : '<div class="empty" style="padding:28px"><p>No signatures yet.</p></div>';
    $$('#sig-list .list-item', root).forEach((el) => (el.onclick = () => { current = sigs.find((s) => s.id === el.dataset.id); renderList(); renderEditor(); }));
  }

  function renderEditor() {
    const box = $('#sig-edit', root);
    if (!current) {
      box.innerHTML = `<div class="empty"><div class="glyph">${icon('signature')}</div><h3>Create a signature</h3><p>Add your name, title, logo and links.</p></div>`;
      return;
    }
    box.innerHTML = `<div class="mail-fields">
        <div class="mail-row"><label>Name</label><input id="sg-name" value="${esc(current.name)}">
          <label class="switch small" style="width:auto"><input type="checkbox" id="sg-default" ${current.isDefault ? 'checked' : ''}><span class="track"></span>Default</label></div>
      </div>
      <div id="sg-editor"></div>
      <div class="compose-foot">
        <button class="btn danger" id="sg-del">${icon('trash')} Delete</button><span class="spacer"></span>
        <button class="btn primary" id="sg-save">${icon('check')} Save</button></div>`;
    const ed = createEditor($('#sg-editor', box), { value: current.html, placeholder: 'Jane Appleseed\nHead of Partnerships · Acme' });
    $('.editor-area', box).style.minHeight = '220px';
    $('#sg-save', box).onclick = async () => {
      const body = { name: $('#sg-name', box).value || 'Signature', html: ed.getHTML(), isDefault: $('#sg-default', box).checked };
      const saved = current.id ? await api(`/api/signatures/${current.id}`, { method: 'PUT', body }) : await api('/api/signatures', { method: 'POST', body });
      sigs = await api('/api/signatures');
      current = sigs.find((s) => s.id === saved.id);
      renderList();
      toast('Signature saved', 'success', 2000);
    };
    $('#sg-del', box).onclick = async () => {
      if (current.id && !(await confirm('Delete signature?', `“${current.name}” will be removed.`, { danger: true, ok: 'Delete' }))) return;
      if (current.id) await api(`/api/signatures/${current.id}`, { method: 'DELETE' });
      sigs = await api('/api/signatures');
      current = sigs[0] || null;
      renderList(); renderEditor();
    };
  }

  $('#new', root).onclick = () => {
    current = {
      name: 'New signature', isDefault: !sigs.length,
      html: '<p><b>Your Name</b><br><span style="color:#6e6e73">Title · Company</span><br><a href="https://example.com">example.com</a> · +44 20 0000 0000</p>',
    };
    renderList(); renderEditor();
  };
  renderList(); renderEditor();
}
