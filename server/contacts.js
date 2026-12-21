// CSV / pasted-text parsing into contacts.
import { parse } from 'csv-parse/sync';
import { normalizeKey } from './personalize.js';

const EMAIL_RE = /[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+/;
const EMAIL_HEADERS = ['email', 'e_mail', 'email_address', 'mail', 'emailaddress', 'e_mail_address'];

/** Returns { contacts: [{email, data}], fields: [] } */
export function parseContacts(text) {
  text = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!text) return { contacts: [], fields: [] };
  const firstLine = text.split(/\r?\n/)[0];
  const delimiter = [',', ';', '\t', '|'].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];

  let rows;
  try {
    rows = parse(text, { delimiter, relax_column_count: true, skip_empty_lines: true, trim: true, relax_quotes: true });
  } catch {
    rows = text.split(/\r?\n/).map((l) => [l.trim()]);
  }
  if (!rows.length) return { contacts: [], fields: [] };

  const header = rows[0].map(normalizeKey);
  const emailCol = header.findIndex((h) => EMAIL_HEADERS.includes(h));
  const contacts = [];

  if (emailCol >= 0) {
    const fields = header.filter((_, i) => i !== emailCol && header[i]);
    for (const row of rows.slice(1)) {
      const email = (row[emailCol] || '').match(EMAIL_RE)?.[0];
      if (!email) continue;
      const data = {};
      header.forEach((h, i) => { if (i !== emailCol && h && row[i] !== undefined && row[i] !== '') data[h] = row[i]; });
      contacts.push({ email: email.toLowerCase(), data });
    }
    return { contacts, fields };
  }

  // No header: "Jane Doe <jane@x.com>" or "jane@x.com, Jane, Doe" per line
  for (const row of rows) {
    const line = row.join(' ');
    const email = line.match(EMAIL_RE)?.[0];
    if (!email) continue;
    const rest = line.replace(email, '').replace(/[<>"',;]/g, ' ').trim().replace(/\s+/g, ' ');
    const data = {};
    if (rest) {
      const [first, ...last] = rest.split(' ');
      data.first_name = first;
      if (last.length) data.last_name = last.join(' ');
    }
    contacts.push({ email: email.toLowerCase(), data });
  }
  return { contacts, fields: contacts.some((c) => c.data.first_name) ? ['first_name', 'last_name'] : [] };
}

/** "a@x.com, B <b@y.com>" → ['a@x.com', 'B <b@y.com>'] */
export function splitAddresses(v) {
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  return String(v || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
}
