// Tiny JSON document store with atomic, debounced writes.
// Good for a single-instance app; swap for SQL/Postgres when you scale out.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const JOBS_DIR = path.join(DATA_DIR, 'jobs');
const DB_FILE = path.join(DATA_DIR, 'db.json');

for (const dir of [DATA_DIR, UPLOAD_DIR, JOBS_DIR]) fs.mkdirSync(dir, { recursive: true });

const DEFAULTS = {
  settings: {
    publicUrl: '',
    defaultConcurrency: 3,
    defaultDelayMs: 250,
    maxRetries: 2,
    addListUnsubscribe: true,
  },
  smtp: [],
  lists: [],
  signatures: [],
  files: [],
  jobs: [],
  usage: {}, // { [smtpId]: { [yyyy-mm-dd]: count } }
};

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return { ...structuredClone(DEFAULTS), ...parsed, settings: { ...DEFAULTS.settings, ...(parsed.settings || {}) } };
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[db] could not read db.json, starting fresh:', err.message);
    return structuredClone(DEFAULTS);
  }
}

export const db = load();

let timer = null;
export function save(immediate = false) {
  if (timer) clearTimeout(timer);
  const write = () => {
    timer = null;
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_FILE);
  };
  if (immediate) write();
  else timer = setTimeout(write, 150);
}

export function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export const id = (prefix = '') => prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 16);

process.on('exit', () => { if (timer) { clearTimeout(timer); save(true); } });
