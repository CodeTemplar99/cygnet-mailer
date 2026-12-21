# Cygnet Mailer

Email delivery console built on Node.js, Express and Nodemailer, with a clean Apple-style UI (light and dark).

## Quick start

```bash
npm install
npm start            # http://127.0.0.1:3000
```

To try it without sending real mail, start the local SMTP catchers in a second terminal:

```bash
npm run smtp:dev     # 127.0.0.1:2525 accepts all · 127.0.0.1:2526 rejects ~10% (to test failures)
```

Add an SMTP server with host `127.0.0.1`, port `2525`, security **None**. Captured messages are saved to `data/dev-inbox/*.eml`.

## Features

| Feature | Where |
|---|---|
| Send single emails with To / Cc / **Bcc**, Reply-To | Compose → Single email |
| Bulk personalised campaigns to lists or pasted CSV | Compose → Bulk campaign |
| **Live progress**: total, sent, successful, pending, failed, throughput, ETA, per-server split, activity log, pause / resume / cancel / retry failed, CSV export | Campaigns → *campaign* |
| Attachments (drag & drop, 25 MB each) | Compose → Attach |
| **Inline attachments**: images embedded in the body via CID ("In body" toggle, paste, drop or Inline image) | Compose |
| Links, buttons, and **links on images** (image dialog → "Link when clicked"; double-click an image to edit it) | Editor toolbar |
| HTML source editing and **HTML preview** (desktop / mobile, personalised with a real contact) | Editor `</>` · Preview |
| **HTML → PDF**: attach the email as a PDF (file name can use tags, optionally personalised per recipient), or use the PDF studio | Compose sidebar · HTML to PDF |
| **Custom From** name and address per message (with tags), falling back to each server's defaults | Compose → From |
| **Signatures** with a default, rich editor, tags | Signatures |
| **SMTP credentials**, encrypted at rest (AES-256-GCM), provider presets, connection test | SMTP Servers |
| **SMTP rotation**: round robin, weighted, failover, random. Per-minute and daily limits; failing servers cool down automatically; temporary errors retry on another server | SMTP Servers · Compose sidebar |
| **Personalisation**: `{{first_name}}`, `{{company \| "there"}}`, any CSV column, `{{email}}`, `{{date}}`, `{{unsubscribe_url}}`. Works in subject, preheader, from, body, signature and PDF file name | Everywhere |
| **Marketing lists**: CSV import (auto-detects delimiter and email column), custom fields, search, status, export, one-click unsubscribe with `List-Unsubscribe` headers | Audiences |
| Dark mode: Light / System / Dark | Sidebar footer |

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address. Set `0.0.0.0` to expose it, **and also set `APP_PASSWORD`** |
| `APP_PASSWORD` / `APP_USER` | — / `admin` | Turns on HTTP Basic auth for the UI and API. Unsubscribe links stay public |
| `MAILER_SECRET` | auto (`data/secret.key`) | Key used to encrypt SMTP passwords. Back it up: without it the stored passwords can't be decrypted |
| `DATA_DIR` | `./data` | Where the database, uploads and campaign logs are kept |
| `CHROME_PATH` | auto | Chrome to use for PDFs if Puppeteer's own browser isn't installed |

Set **Settings → Public URL** to the address recipients can reach, so unsubscribe links work.

## PDF rendering

PDFs are rendered with Puppeteer. If `npm install` skipped Puppeteer's browser download, the app falls back to an installed Google Chrome. To install Puppeteer's browser instead:

```bash
npx puppeteer browsers install chrome
```

## Architecture

```
server/
  index.js        REST API, SSE progress stream, unsubscribe endpoint
  jobs.js         bulk queue: workers, retries, pause/resume, progress events
  rotation.js     SMTP selection strategies, rate limits, cool-downs, daily caps
  mailer.js       message building: personalisation, signature, CID images, PDF
  personalize.js  merge-tag engine
  contacts.js     CSV / pasted-text parsing
  pdf.js          shared headless-Chrome HTML→PDF
  secrets.js      AES-256-GCM for stored credentials
  db.js           JSON store with atomic writes
public/           no-build ES-module SPA (vanilla JS + CSS)
```

Data is kept in `data/db.json` (settings, servers, lists, signatures, campaign summaries) and `data/jobs/<id>.json` (per-recipient results). That's fine for one instance and lists up to the low hundreds of thousands. Beyond that, move it to Postgres and a Redis-backed queue.

If the server stops mid-campaign, the campaign is marked **Paused** and continues from where it stopped when you press Resume.
