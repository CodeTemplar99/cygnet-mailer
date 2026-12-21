import { $, api, icon, esc, toast } from '../app.js';

export default async function settings(root) {
  const s = await api('/api/settings');
  root.innerHTML = `<div class="page" style="max-width:760px">
    <div class="page-head"><div><h1>Settings</h1><p>Defaults for campaigns and compliance.</p></div></div>
    <div class="stack">
      <div class="card"><div class="card-head"><h3>Sending defaults</h3></div><div class="card-pad">
        <div class="form-grid" style="grid-template-columns:repeat(3,1fr)">
          <label class="field"><span>Parallel workers</span><input class="input" type="number" min="1" max="20" id="conc" value="${s.defaultConcurrency}"><span class="hint">Messages in flight at once</span></label>
          <label class="field"><span>Delay between sends (ms)</span><input class="input" type="number" min="0" step="50" id="delay" value="${s.defaultDelayMs}"><span class="hint">Per worker</span></label>
          <label class="field"><span>Retries</span><input class="input" type="number" min="0" max="5" id="retries" value="${s.maxRetries}"><span class="hint">For temporary (4xx) errors</span></label>
        </div></div></div>

      <div class="card"><div class="card-head"><h3>Unsubscribe &amp; compliance</h3></div><div class="card-pad stack" style="gap:14px">
        <label class="field"><span>Public URL of this app</span><input class="input" id="url" value="${esc(s.publicUrl)}" placeholder="https://mailer.yourdomain.com">
          <span class="hint">Used to build <span class="code">{{unsubscribe_url}}</span> links. Must be reachable by recipients. Leave empty for localhost.</span></label>
        <label class="switch"><input type="checkbox" id="lu" ${s.addListUnsubscribe !== false ? 'checked' : ''}><span class="track"></span>Add one-click <span class="code">List-Unsubscribe</span> headers to list campaigns (required by Gmail &amp; Yahoo for bulk senders)</label>
      </div></div>

      <div class="card"><div class="card-head"><h3>Security</h3></div><div class="card-pad">
        <div class="note blue">${icon('key')}<div>SMTP passwords are encrypted with AES-256-GCM. Set <span class="code">MAILER_SECRET</span> to control the key, and <span class="code">APP_PASSWORD</span> (optionally <span class="code">APP_USER</span>) to require a login. The server listens on <span class="code">127.0.0.1</span> unless <span class="code">HOST</span> is set.</div></div>
      </div></div>

      <div class="row"><span class="spacer"></span><button class="btn primary" id="save">${icon('check')} Save settings</button></div>
    </div></div>`;

  $('#save', root).onclick = async () => {
    await api('/api/settings', {
      method: 'PUT',
      body: {
        defaultConcurrency: Number($('#conc', root).value) || 3,
        defaultDelayMs: Number($('#delay', root).value) || 0,
        maxRetries: Number($('#retries', root).value) || 0,
        publicUrl: $('#url', root).value.trim(),
        addListUnsubscribe: $('#lu', root).checked,
      },
    });
    toast('Settings saved', 'success', 2000);
  };
}
