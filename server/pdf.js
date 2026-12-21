// HTML → PDF via headless Chrome (Puppeteer). One shared browser, one page per render.
import fs from 'node:fs';
import puppeteer from 'puppeteer';

const SYSTEM_CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

let browserPromise = null;

async function launch() {
  const args = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'];
  try {
    return await puppeteer.launch({ headless: true, args });
  } catch (err) {
    const exe = SYSTEM_CHROME.find((p) => fs.existsSync(p));
    if (!exe) throw new Error('No Chrome found for PDF rendering. Run `npx puppeteer browsers install chrome` or set CHROME_PATH.');
    return puppeteer.launch({ headless: true, executablePath: exe, args });
  }
}

async function browser() {
  if (!browserPromise) {
    browserPromise = launch().then((b) => { b.on('disconnected', () => { browserPromise = null; }); return b; })
      .catch((e) => { browserPromise = null; throw e; });
  }
  return browserPromise;
}

/**
 * @param {string} html full HTML (images should be data: URIs or absolute URLs)
 * @param {{format?:string, landscape?:boolean, margin?:string}} opts
 */
export async function htmlToPdf(html, opts = {}) {
  const b = await browser();
  const page = await b.newPage();
  try {
    await page.setContent(wrapDocument(html), { waitUntil: 'networkidle0', timeout: 30000 });
    const margin = opts.margin ?? '12mm';
    return Buffer.from(await page.pdf({
      format: opts.format || 'A4',
      landscape: !!opts.landscape,
      printBackground: true,
      margin: { top: margin, bottom: margin, left: margin, right: margin },
    }));
  } finally {
    await page.close().catch(() => {});
  }
}

function wrapDocument(html) {
  if (/<html[\s>]/i.test(html)) return html;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body{font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;font-size:14px;line-height:1.5;color:#1d1d1f}
    img{max-width:100%}</style></head><body>${html}</body></html>`;
}

export async function closePdf() {
  if (browserPromise) (await browserPromise).close().catch(() => {});
}
