import { $, $$, icon, esc, toast, busy, download, uploadFiles } from '../app.js';

const SAMPLE = `<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;color:#1d1d1f">
  <h1 style="font-weight:700;letter-spacing:-0.02em;margin:0">Invoice #2041</h1>
  <p style="color:#6e6e73;margin:4px 0 28px">Issued {{date}}</p>
  <p>Bill to: <b>{{first_name}} {{last_name}}</b><br>{{company}}</p>
  <table style="width:100%;border-collapse:collapse;margin-top:20px">
    <tr style="border-bottom:1px solid #e5e5ea"><th align="left" style="padding:10px 0">Item</th><th align="right">Amount</th></tr>
    <tr style="border-bottom:1px solid #e5e5ea"><td style="padding:10px 0">Enterprise plan — annual</td><td align="right">€4,800.00</td></tr>
    <tr><td style="padding:14px 0"><b>Total</b></td><td align="right"><b>€4,800.00</b></td></tr>
  </table>
</div>`;

export default async function pdfView(root) {
  const saved = localStorage.getItem('pdf-studio-html');
  root.innerHTML = `<div class="page wide">
    <div class="page-head"><div><h1>HTML to PDF</h1><p>Render any HTML to a pixel-perfect PDF with headless Chrome. Personalisation tags are filled with sample data.</p></div>
      <div class="actions">
        <input type="file" id="html-file" accept=".html,.htm,text/html" hidden>
        <input type="file" id="img-file" accept="image/*" hidden>
        <button class="btn" id="open">${icon('upload')} Open HTML file</button>
        <button class="btn" id="img">${icon('image')} Insert image</button>
        <button class="btn primary" id="dl">${icon('download')} Download PDF</button>
      </div></div>
    <div class="grid grid-2" style="align-items:stretch">
      <div class="card" style="display:flex;flex-direction:column;overflow:hidden">
        <div class="card-head"><h3>HTML</h3><span class="sub">Edits preview live</span></div>
        <textarea class="editor-source" id="src" spellcheck="false" style="flex:1;min-height:560px">${esc(saved ?? SAMPLE)}</textarea>
      </div>
      <div class="card" style="display:flex;flex-direction:column;overflow:hidden">
        <div class="card-head"><h3>Preview</h3>
          <div class="row">
            <input class="input" id="fname" value="document" style="width:150px;height:30px" title="File name">
            <select class="input" id="format" style="width:96px;height:30px"><option>A4</option><option>Letter</option><option>Legal</option><option>A5</option></select>
            <select class="input" id="orient" style="width:120px;height:30px"><option value="">Portrait</option><option value="1">Landscape</option></select>
          </div></div>
        <div class="preview-frame-wrap" style="flex:1;padding:20px">
          <iframe id="pv" class="preview-frame" sandbox="allow-same-origin" title="PDF preview" style="height:100%;min-height:520px;aspect-ratio:1/1.414;max-width:560px"></iframe>
        </div>
      </div>
    </div></div>`;

  const src = $('#src', root), pv = $('#pv', root);
  const sample = { first_name: 'Jane', last_name: 'Appleseed', company: 'Example Inc.', email: 'jane@example.com', date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) };
  const fill = (h) => h.replace(/\{\{\s*([\w]+)\s*(?:\|\s*"?([^}"]*)"?)?\s*\}\}/g, (_, k, fb) => sample[k.toLowerCase()] ?? fb ?? '');
  const render = () => {
    localStorage.setItem('pdf-studio-html', src.value);
    pv.srcdoc = /<html/i.test(src.value) ? fill(src.value) : `<!doctype html><html><head><style>body{font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;margin:12mm;color:#1d1d1f}img{max-width:100%}</style></head><body>${fill(src.value)}</body></html>`;
  };
  const syncOrient = () => { pv.style.aspectRatio = $('#orient', root).value ? '1.414/1' : '1/1.414'; pv.style.maxWidth = $('#orient', root).value ? '760px' : '560px'; };
  let t; src.addEventListener('input', () => { clearTimeout(t); t = setTimeout(render, 250); });
  $('#orient', root).onchange = syncOrient;

  $('#open', root).onclick = () => $('#html-file', root).click();
  $('#html-file', root).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    src.value = await f.text();
    $('#fname', root).value = f.name.replace(/\.html?$/i, '');
    render();
  };
  $('#img', root).onclick = () => $('#img-file', root).click();
  $('#img-file', root).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const [up] = await uploadFiles([f]);
    src.setRangeText(`<img src="/api/files/${up.id}" alt="${esc(up.name)}" style="max-width:100%">`, src.selectionStart, src.selectionEnd, 'end');
    render();
  };
  $('#dl', root).onclick = async (e) => {
    const btn = e.currentTarget; busy(btn, true, 'Rendering…');
    try {
      await download('/api/pdf', { html: src.value, filename: $('#fname', root).value || 'document', options: { format: $('#format', root).value, landscape: !!$('#orient', root).value } });
      toast('PDF ready', 'success', 2000);
    } catch (err) { toast(err.message, 'error'); }
    busy(btn, false);
  };
  render(); syncOrient();
}
