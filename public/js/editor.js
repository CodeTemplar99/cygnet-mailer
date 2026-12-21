// Rich HTML email editor: WYSIWYG + source mode, links, images (with links), buttons, merge tags.
import { $, $$, esc, icon, modal, uploadFiles, toast } from './app.js';

export function createEditor(host, { value = '', placeholder = 'Write your message…', onChange = () => {}, mergeTags = () => [] } = {}) {
  host.innerHTML = `
    <div class="editor-toolbar">
      <select class="tb-select" data-cmd="formatBlock" title="Text style">
        <option value="p">Body</option><option value="h1">Title</option><option value="h2">Heading</option>
        <option value="h3">Subheading</option><option value="blockquote">Quote</option>
      </select>
      <span class="sep"></span>
      <button class="tb" data-cmd="bold" title="Bold (⌘B)">${icon('bold')}</button>
      <button class="tb" data-cmd="italic" title="Italic (⌘I)">${icon('italic')}</button>
      <button class="tb" data-cmd="underline" title="Underline (⌘U)">${icon('underline')}</button>
      <button class="tb" data-cmd="strikeThrough" title="Strikethrough">${icon('strike')}</button>
      <label class="tb" title="Text colour" style="position:relative">
        <span style="font-weight:700;font-size:14px;border-bottom:3px solid currentColor;line-height:1">A</span>
        <input type="color" data-cmd="foreColor" style="position:absolute;inset:0;opacity:0;cursor:pointer">
      </label>
      <span class="sep"></span>
      <button class="tb" data-cmd="insertUnorderedList" title="Bulleted list">${icon('ul')}</button>
      <button class="tb" data-cmd="insertOrderedList" title="Numbered list">${icon('ol')}</button>
      <button class="tb" data-cmd="justifyLeft" title="Align left">${icon('alignLeft')}</button>
      <button class="tb" data-cmd="justifyCenter" title="Align centre">${icon('alignCenter')}</button>
      <button class="tb" data-cmd="justifyRight" title="Align right">${icon('alignRight')}</button>
      <span class="sep"></span>
      <button class="tb" data-act="link" title="Insert link (⌘K)">${icon('link')}</button>
      <button class="tb" data-act="image" title="Insert image (with optional link)">${icon('image')}</button>
      <button class="tb" data-act="button" title="Insert button">${icon('button')}</button>
      <button class="tb" data-cmd="insertHorizontalRule" title="Divider">${icon('hr')}</button>
      <button class="tb" data-act="tag" title="Insert personalisation tag">${icon('tag')}</button>
      <button class="tb" data-cmd="removeFormat" title="Clear formatting">${icon('clear')}</button>
      <span class="spacer"></span>
      <button class="tb" data-act="source" title="Edit HTML source">${icon('code')}</button>
    </div>
    <div class="editor-area" contenteditable="true" data-placeholder="${esc(placeholder)}"></div>
    <textarea class="editor-source hidden" spellcheck="false" aria-label="HTML source"></textarea>
    <div class="editor-sig hidden"><div class="sig-label">Signature</div><div class="sig-body"></div></div>`;

  const area = $('.editor-area', host);
  const source = $('.editor-source', host);
  const toolbar = $('.editor-toolbar', host);
  let sourceMode = false;
  let savedRange = null;
  let selectedImg = null;

  area.innerHTML = value;
  document.execCommand('defaultParagraphSeparator', false, 'p');
  try { document.execCommand('styleWithCSS', false, true); } catch {}

  const changed = () => onChange(api.getHTML());
  const saveSel = () => {
    const s = getSelection();
    if (s.rangeCount && area.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
  };
  const restoreSel = () => {
    area.focus();
    if (savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); }
  };
  const insertHTML = (html) => { restoreSel(); document.execCommand('insertHTML', false, html); changed(); saveSel(); };

  area.addEventListener('input', changed);
  area.addEventListener('keyup', () => { saveSel(); syncState(); });
  area.addEventListener('mouseup', () => { saveSel(); syncState(); });
  area.addEventListener('blur', saveSel);
  source.addEventListener('input', changed);

  area.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); saveSel(); linkDialog(); }
  });

  // pasted / dropped images become uploaded inline images
  area.addEventListener('paste', async (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault(); saveSel();
    for (const f of await uploadFiles(files)) insertHTML(`<img src="/api/files/${f.id}" alt="${esc(f.name)}" style="max-width:100%">`);
  });

  area.addEventListener('click', (e) => {
    $$('img.selected', area).forEach((i) => i.classList.remove('selected'));
    selectedImg = null;
    if (e.target.tagName === 'IMG') {
      selectedImg = e.target;
      selectedImg.classList.add('selected');
    }
  });
  area.addEventListener('dblclick', (e) => { if (e.target.tagName === 'IMG') imageDialog(e.target); });

  function syncState() {
    for (const b of $$('.tb[data-cmd]', toolbar)) {
      try { b.classList.toggle('on', document.queryCommandState(b.dataset.cmd)); } catch {}
    }
    const block = (document.queryCommandValue('formatBlock') || 'p').toLowerCase();
    const sel = $('select[data-cmd="formatBlock"]', toolbar);
    sel.value = ['h1', 'h2', 'h3', 'blockquote'].includes(block) ? block : 'p';
  }

  toolbar.addEventListener('mousedown', (e) => { if (e.target.closest('.tb') && !e.target.closest('label')) e.preventDefault(); });
  toolbar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd],[data-act]');
    if (!b || b.tagName === 'SELECT' || b.type === 'color') return;
    if (b.dataset.cmd) {
      if (sourceMode) return;
      restoreSel();
      document.execCommand(b.dataset.cmd, false, null);
      changed(); syncState(); saveSel();
      return;
    }
    ({ link: linkDialog, image: () => imageDialog(), button: buttonDialog, source: toggleSource, tag: tagMenu })[b.dataset.act]?.(b);
  });
  $('select[data-cmd]', toolbar).addEventListener('change', (e) => {
    restoreSel(); document.execCommand('formatBlock', false, e.target.value); changed();
  });
  $('input[type=color]', toolbar).addEventListener('input', (e) => {
    restoreSel(); document.execCommand('foreColor', false, e.target.value); changed();
  });

  function toggleSource() {
    sourceMode = !sourceMode;
    if (sourceMode) { source.value = formatHtml(area.innerHTML); source.style.height = Math.max(380, area.offsetHeight) + 'px'; }
    else area.innerHTML = source.value;
    area.classList.toggle('hidden', sourceMode);
    source.classList.toggle('hidden', !sourceMode);
    $$('.tb:not([data-act="source"]), .tb-select', toolbar).forEach((x) => { x.style.opacity = sourceMode ? .35 : ''; x.style.pointerEvents = sourceMode ? 'none' : ''; });
    $('[data-act="source"]', toolbar).classList.toggle('on', sourceMode);
  }

  async function linkDialog() {
    const sel = getSelection();
    const anchor = sel.anchorNode?.parentElement?.closest('a');
    const text = anchor ? anchor.textContent : sel.toString();
    const res = await modal({
      title: anchor ? 'Edit link' : 'Insert link',
      body: `<div class="stack">
        <label class="field"><span>URL</span><input class="input" id="l-url" placeholder="https://example.com or {{url}}" value="${esc(anchor?.getAttribute('href') || '')}" autofocus></label>
        <label class="field"><span>Text</span><input class="input" id="l-text" value="${esc(text)}" placeholder="Link text"></label>
        <label class="switch"><input type="checkbox" id="l-new" ${anchor?.target === '_blank' || !anchor ? 'checked' : ''}><span class="track"></span>Open in new tab</label></div>`,
      actions: [
        ...(anchor ? [{ label: 'Remove link', kind: 'danger', value: { remove: true } }, 'spacer'] : []),
        { label: 'Cancel' },
        { label: 'Insert', kind: 'primary', onClick: (m) => ({ url: $('#l-url', m).value.trim(), text: $('#l-text', m).value, blank: $('#l-new', m).checked }) },
      ],
    });
    if (!res) return;
    if (res.remove) { anchor.replaceWith(...anchor.childNodes); changed(); return; }
    if (!res.url) return;
    const url = normalizeUrl(res.url);
    if (anchor) { anchor.href = url; anchor.textContent = res.text || url; anchor.target = res.blank ? '_blank' : ''; changed(); return; }
    insertHTML(`<a href="${esc(url)}"${res.blank ? ' target="_blank" rel="noopener"' : ''}>${esc(res.text || url)}</a>`);
  }

  async function imageDialog(existing = selectedImg) {
    saveSel();
    const parentLink = existing?.parentElement?.tagName === 'A' ? existing.parentElement : null;
    let uploaded = null;
    const res = await modal({
      title: existing ? 'Image settings' : 'Insert image',
      subtitle: 'Uploaded images are embedded inline (CID) so they display without loading remote content.',
      body: `<div class="stack">
        ${existing ? '' : `<div class="dropzone" id="i-drop">${icon('upload')}<div style="margin-top:6px">Drop an image or <b>click to upload</b></div><input type="file" accept="image/*" hidden id="i-file"></div>
        <div class="row small muted"><span class="spacer" style="height:1px;background:var(--hairline)"></span>or<span class="spacer" style="height:1px;background:var(--hairline)"></span></div>
        <label class="field"><span>Image URL</span><input class="input" id="i-src" placeholder="https://…/banner.png"></label>`}
        <label class="field"><span>Link when clicked <span class="muted">(optional)</span></span><input class="input" id="i-link" placeholder="https://example.com/offer" value="${esc(parentLink?.getAttribute('href') || '')}"></label>
        <div class="form-grid">
          <label class="field"><span>Alt text</span><input class="input" id="i-alt" value="${esc(existing?.alt || '')}" placeholder="Describe the image"></label>
          <label class="field"><span>Width</span><select class="input" id="i-w">
            ${['100%', '75%', '50%', '33%', 'auto'].map((w) => `<option ${existing?.style.width === w ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
        </div></div>`,
      actions: [
        ...(existing ? [{ label: 'Remove image', kind: 'danger', value: { remove: true } }, 'spacer'] : []),
        { label: 'Cancel' },
        {
          label: existing ? 'Apply' : 'Insert', kind: 'primary',
          onClick: (m) => {
            const src = uploaded ? `/api/files/${uploaded.id}` : existing ? existing.getAttribute('src') : $('#i-src', m).value.trim();
            if (!src) { toast('Upload an image or enter a URL', 'error'); return false; }
            return { src, link: $('#i-link', m).value.trim(), alt: $('#i-alt', m).value, width: $('#i-w', m).value };
          },
        },
      ],
      onOpen: (m) => {
        const drop = $('#i-drop', m); if (!drop) return;
        const file = $('#i-file', m);
        const handle = async (files) => {
          if (!files[0]) return;
          drop.innerHTML = '<span class="spinner"></span>';
          [uploaded] = await uploadFiles([files[0]]);
          drop.innerHTML = `<img src="/api/files/${uploaded.id}" style="max-height:140px;max-width:100%;border-radius:8px"><div class="small" style="margin-top:6px">${esc(uploaded.name)}</div>`;
          if (!$('#i-alt', m).value) $('#i-alt', m).value = uploaded.name.replace(/\.\w+$/, '');
        };
        drop.onclick = () => file.click();
        file.onchange = () => handle(file.files);
        drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
        drop.ondragleave = () => drop.classList.remove('over');
        drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); handle(e.dataTransfer.files); };
      },
    });
    if (!res) return;
    if (res.remove) { (parentLink || existing).remove(); changed(); return; }
    const style = `max-width:100%;height:auto;${res.width !== 'auto' ? `width:${res.width};` : ''}border:0;display:inline-block`;
    if (existing) {
      existing.setAttribute('src', res.src); existing.alt = res.alt; existing.setAttribute('style', style);
      if (res.link) {
        if (parentLink) parentLink.href = normalizeUrl(res.link);
        else { const a = document.createElement('a'); a.href = normalizeUrl(res.link); a.target = '_blank'; existing.replaceWith(a); a.append(existing); }
      } else if (parentLink) parentLink.replaceWith(existing);
      changed(); return;
    }
    const img = `<img src="${esc(res.src)}" alt="${esc(res.alt)}" style="${style}">`;
    insertHTML(res.link ? `<a href="${esc(normalizeUrl(res.link))}" target="_blank" rel="noopener">${img}</a>` : img);
  }

  async function buttonDialog() {
    saveSel();
    const res = await modal({
      title: 'Insert button',
      body: `<div class="stack">
        <label class="field"><span>Label</span><input class="input" id="b-text" value="Learn more" autofocus></label>
        <label class="field"><span>URL</span><input class="input" id="b-url" placeholder="https://example.com"></label>
        <div class="form-grid">
          <label class="field"><span>Colour</span><input class="input" type="color" id="b-color" value="#0071e3" style="padding:3px"></label>
          <label class="field"><span>Alignment</span><select class="input" id="b-align"><option>left</option><option>center</option><option>right</option></select></label>
        </div></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Insert', kind: 'primary', onClick: (m) => ({ text: $('#b-text', m).value, url: $('#b-url', m).value.trim(), color: $('#b-color', m).value, align: $('#b-align', m).value }) }],
    });
    if (!res || !res.url) return;
    insertHTML(`<p style="text-align:${res.align}"><a href="${esc(normalizeUrl(res.url))}" target="_blank" rel="noopener" style="display:inline-block;background:${res.color};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">${esc(res.text)}</a></p><p><br></p>`);
  }

  async function tagMenu() {
    saveSel();
    const tags = [...new Set(['first_name', 'last_name', 'name', 'email', 'company', ...mergeTags(), 'date', 'unsubscribe_url'])];
    const res = await modal({
      title: 'Personalisation tags',
      subtitle: 'Tags are replaced per recipient. Add a fallback with <span class="code">{{first_name | "there"}}</span>.',
      body: `<div class="row wrap">${tags.map((t) => `<button class="tag" data-t="${esc(t)}">{{${esc(t)}}}</button>`).join('')}</div>
        <label class="field" style="margin-top:16px"><span>Fallback when empty (optional)</span><input class="input" id="t-fb" placeholder="e.g. there"></label>`,
      actions: [{ label: 'Close' }],
      onOpen: (m, close) => $$('.tag', m).forEach((b) => (b.onclick = () => close({ tag: b.dataset.t, fb: $('#t-fb', m).value }))),
    });
    if (!res) return;
    const tag = res.fb ? `{{${res.tag} | "${res.fb}"}}` : `{{${res.tag}}}`;
    if (res.tag === 'unsubscribe_url') insertHTML(`<a href="{{unsubscribe_url}}">Unsubscribe</a>`);
    else if (sourceMode) { source.setRangeText(tag, source.selectionStart, source.selectionEnd, 'end'); changed(); }
    else insertHTML(esc(tag));
  }

  const api = {
    getHTML() {
      const html = sourceMode ? source.value : area.innerHTML;
      return html.replace(/\sclass="selected"/g, '').replace(/^(<p><br><\/p>)+$/, '');
    },
    setHTML(html) { area.innerHTML = html || ''; if (sourceMode) source.value = formatHtml(html || ''); },
    insertHTML(html) { if (sourceMode) { source.setRangeText(html, source.selectionStart, source.selectionEnd, 'end'); changed(); } else insertHTML(html); },
    insertImage(file, link) {
      const img = `<img src="/api/files/${file.id}" alt="${esc(file.name)}" style="max-width:100%;height:auto;border:0">`;
      api.insertHTML(link ? `<a href="${esc(link)}" target="_blank">${img}</a>` : `<p>${img}</p>`);
    },
    removeFileRefs(fileId) {
      $$(`img[src="/api/files/${fileId}"]`, area).forEach((i) => (i.parentElement.tagName === 'A' ? i.parentElement : i).remove());
      if (sourceMode) source.value = source.value.replace(new RegExp(`<img[^>]+/api/files/${fileId}[^>]*>`, 'g'), '');
      changed();
    },
    setSignature(html) {
      const box = $('.editor-sig', host);
      box.classList.toggle('hidden', !html);
      $('.sig-body', box).innerHTML = html || '';
    },
    focus() { area.focus(); },
  };
  return api;
}

function normalizeUrl(u) {
  if (/^(https?:|mailto:|tel:|#|\{\{)/i.test(u)) return u;
  if (/^[^\s@]+@[^\s@]+$/.test(u)) return `mailto:${u}`;
  return `https://${u}`;
}

function formatHtml(html) {
  // only break around block-level tags so inline spacing is preserved
  return html
    .replace(/(<(?:p|div|h[1-6]|ul|ol|li|table|tbody|tr|td|blockquote|hr)\b[^>]*>)/gi, '\n$1')
    .replace(/(<\/(?:p|div|h[1-6]|ul|ol|table|tbody|tr|blockquote)>)/gi, '$1\n')
    .replace(/\n{2,}/g, '\n').trim();
}
