// Merge tags: {{first_name}}, {{ company | "there" }}, {{email}}, {{unsubscribe_url}} ...
const TAG = /\{\{\s*([a-zA-Z0-9_.\- ]+?)\s*(?:\|\s*(?:"([^"]*)"|'([^']*)'|([^}]*?)))?\s*\}\}/g;

export const normalizeKey = (k) => String(k).trim().toLowerCase().replace(/[\s\-.]+/g, '_');

const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Build the variable bag for one recipient. */
export function buildVars(contact = {}, extra = {}) {
  const vars = {};
  for (const [k, v] of Object.entries(contact.data || {})) vars[normalizeKey(k)] = v;
  vars.email = contact.email || vars.email || '';
  if (!vars.first_name && vars.name) vars.first_name = String(vars.name).split(/\s+/)[0];

  // Derive first/last names from the email local part when not already supplied.
  if (!vars.first_name && vars.email) {
    const local = vars.email.split('@')[0];
    const GENERIC = new Set([
      'info','noreply','no_reply','no-reply','admin','support','hello',
      'contact','team','sales','help','webmaster','postmaster','mail','office',
      'enquiries','enquiry','billing','legal','privacy','feedback','news','newsletter',
    ]);
    if (!GENERIC.has(local.toLowerCase())) {
      const parts = local.split(/[.\-_+]+/).filter(Boolean);
      if (parts.length) {
        const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
        vars.first_name = cap(parts[0]);
        if (!vars.last_name && parts.length > 1) vars.last_name = parts.slice(1).map(cap).join(' ');
      }
    }
  }

  if (!vars.name && (vars.first_name || vars.last_name)) vars.name = [vars.first_name, vars.last_name].filter(Boolean).join(' ');
  const now = new Date();
  vars.date = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  vars.year = String(now.getFullYear());
  for (const [k, v] of Object.entries(extra)) vars[normalizeKey(k)] = v;
  return vars;
}

/** Replace tags. In html mode values are escaped (URLs too, which is safe inside attributes). */
export function render(template, vars, { html = false } = {}) {
  if (!template) return '';
  return String(template).replace(TAG, (_m, key, q1, q2, bare) => {
    const fallback = q1 ?? q2 ?? bare ?? '';
    const v = vars[normalizeKey(key)];
    const out = v === undefined || v === null || v === '' ? fallback : String(v);
    return html ? escapeHtml(out) : out;
  });
}

export function extractTags(...templates) {
  const set = new Set();
  for (const t of templates) for (const m of String(t || '').matchAll(TAG)) set.add(normalizeKey(m[1]));
  return [...set];
}
