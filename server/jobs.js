// Bulk send engine: queue, workers, retries, rotation, live progress events.
import { EventEmitter } from 'node:events';
import path from 'node:path';
import fs from 'node:fs';
import { db, save, id, JOBS_DIR, writeJson, readJson } from './db.js';
import { Rotator, isRetryable, isServerError } from './rotation.js';
import { buildMessage, sendMail, refreshTransport, clearPdfCache } from './mailer.js';

export const bus = new EventEmitter();
bus.setMaxListeners(0);

const runners = new Map(); // jobId -> JobRunner
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const detailFile = (jobId) => path.join(JOBS_DIR, `${jobId}.json`);

export const loadDetail = (jobId) => runners.get(jobId)?.detail || readJson(detailFile(jobId));
export const jobSummary = (jobId) => db.jobs.find((j) => j.id === jobId);

function statsOf(recipients) {
  const s = { total: recipients.length, success: 0, failed: 0, pending: 0, skipped: 0 };
  for (const r of recipients) {
    if (r.status === 'sent') s.success++;
    else if (r.status === 'failed') s.failed++;
    else if (r.status === 'skipped') s.skipped++;
    else s.pending++;
  }
  s.sent = s.success + s.failed;
  return s;
}

/** Create a campaign job. recipients: [{email, data, unsubscribeUrl}] */
export function createJob({ name, compose, recipients, smtpIds, strategy, concurrency, delayMs, maxRetries, bcc }) {
  const jobId = id('job_');
  const seen = new Set();
  const list = [];
  for (const r of recipients) {
    const email = String(r.email || '').trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    list.push({
      email, data: r.data || {}, unsubscribeUrl: r.unsubscribeUrl || '',
      status: valid ? 'pending' : 'skipped', error: valid ? '' : 'Invalid email address',
      attempts: 0, accountId: null, messageId: null, at: null,
    });
  }
  const job = {
    id: jobId,
    name: name || compose.subject || 'Untitled campaign',
    subject: compose.subject,
    status: 'queued',
    createdAt: new Date().toISOString(), startedAt: null, finishedAt: null,
    smtpIds, strategy: strategy || 'round_robin',
    concurrency: Math.min(20, Math.max(1, Number(concurrency) || db.settings.defaultConcurrency)),
    delayMs: Math.max(0, Number(delayMs ?? db.settings.defaultDelayMs)),
    maxRetries: Math.max(0, Number(maxRetries ?? db.settings.maxRetries)),
    stats: statsOf(list),
    perAccount: Object.fromEntries(smtpIds.map((s) => [s, { success: 0, failed: 0 }])),
    note: '',
  };
  const detail = { compose: { ...compose, bccAll: bcc || '' }, recipients: list, log: [] };
  db.jobs.unshift(job);
  save();
  writeJson(detailFile(jobId), detail);
  return job;
}

export function startJob(jobId) {
  const job = jobSummary(jobId);
  if (!job) throw new Error('Job not found');
  if (runners.has(jobId)) { runners.get(jobId).resume(); return job; }
  if (['completed', 'cancelled'].includes(job.status)) throw new Error(`Job is ${job.status}`);
  const runner = new JobRunner(job, readJson(detailFile(jobId)));
  runners.set(jobId, runner);
  runner.run().finally(() => runners.delete(jobId));
  return job;
}

export function pauseJob(jobId) { runners.get(jobId)?.pause(); }
export function cancelJob(jobId) {
  const r = runners.get(jobId);
  if (r) return r.cancel();
  const job = jobSummary(jobId);
  if (job && !['completed', 'cancelled'].includes(job.status)) {
    job.status = 'cancelled'; job.finishedAt = new Date().toISOString(); save(); emit(job);
  }
}

/** Put failed recipients back in the queue and run again. */
export function retryFailed(jobId) {
  const job = jobSummary(jobId);
  if (!job) throw new Error('Job not found');
  if (runners.has(jobId)) throw new Error('Job is still running');
  const detail = readJson(detailFile(jobId));
  let n = 0;
  for (const r of detail.recipients) if (r.status === 'failed') { r.status = 'pending'; r.attempts = 0; r.error = ''; n++; }
  if (!n) throw new Error('Nothing to retry');
  for (const s of Object.values(job.perAccount)) s.failed = 0;
  job.stats = statsOf(detail.recipients);
  job.status = 'queued'; job.finishedAt = null; job.note = '';
  writeJson(detailFile(jobId), detail);
  save();
  return startJob(jobId);
}

export function deleteJob(jobId) {
  if (runners.has(jobId)) throw new Error('Stop the job before deleting it');
  db.jobs = db.jobs.filter((j) => j.id !== jobId);
  fs.rmSync(detailFile(jobId), { force: true });
  save();
}

function emit(job, extra = {}) {
  bus.emit(`job:${job.id}`, { type: 'progress', job, ...extra });
  bus.emit('jobs', { type: 'progress', job });
}

class JobRunner {
  constructor(job, detail) {
    this.job = job;
    this.detail = detail;
    this.rotator = new Rotator(job.smtpIds, job.strategy);
    this.queue = detail.recipients.map((r, i) => (r.status === 'pending' ? i : -1)).filter((i) => i >= 0);
    this.paused = false;
    this.cancelled = false;
    this.inFlight = 0;
    this.lastEmit = 0;
    this.rateWindow = [];
  }

  log(level, message, email) {
    const entry = { t: new Date().toISOString(), level, message, email };
    this.detail.log.push(entry);
    if (this.detail.log.length > 500) this.detail.log.splice(0, this.detail.log.length - 500);
    bus.emit(`job:${this.job.id}`, { type: 'log', entry });
  }

  tick(force = false) {
    const now = Date.now();
    this.job.stats = statsOf(this.detail.recipients);
    this.rateWindow = this.rateWindow.filter((t) => now - t < 60000);
    this.job.ratePerMin = this.rateWindow.length;
    this.job.inFlight = this.inFlight;
    if (force || now - this.lastEmit > 200) { this.lastEmit = now; emit(this.job); }
    if (force || !this.lastPersist || now - this.lastPersist > 2000) {
      this.lastPersist = now;
      writeJson(detailFile(this.job.id), this.detail);
      save();
    }
  }

  pause() {
    if (this.job.status !== 'running') return;
    this.paused = true; this.job.status = 'paused'; this.log('info', 'Paused'); this.tick(true);
  }

  resume() {
    if (!this.paused) return;
    this.paused = false; this.job.status = 'running'; this.job.note = ''; this.log('info', 'Resumed'); this.tick(true);
    this.wake?.();
  }

  cancel() {
    this.cancelled = true; this.paused = false; this.wake?.();
  }

  async run() {
    const { job } = this;
    job.status = 'running';
    job.startedAt ??= new Date().toISOString();
    this.log('info', `Started · ${this.queue.length} queued · ${job.smtpIds.length} SMTP server(s) · ${job.strategy.replace('_', ' ')}`);
    this.tick(true);
    const workers = Array.from({ length: job.concurrency }, (_, w) => this.worker(w));
    await Promise.all(workers);
    clearPdfCache(job.id);
    if (this.cancelled) {
      job.status = 'cancelled';
      this.log('warn', 'Cancelled');
    } else if (job.status === 'running') {
      job.status = 'completed';
      this.log('info', `Completed · ${job.stats.success} sent, ${job.stats.failed} failed`);
    }
    job.finishedAt = ['completed', 'cancelled'].includes(job.status) ? new Date().toISOString() : null;
    this.tick(true);
  }

  async waitWhilePaused() {
    while (this.paused && !this.cancelled) await new Promise((r) => { this.wake = r; setTimeout(r, 1000); });
  }

  async worker() {
    const { job } = this;
    while (!this.cancelled) {
      await this.waitWhilePaused();
      if (this.cancelled) break;
      const now = Date.now();
      const pos = this.queue.findIndex((i) => !(this.detail.recipients[i].notBefore > now));
      if (pos === -1) {
        if (!this.queue.length) break;
        await sleep(250); // only delayed retries left
        continue;
      }
      const idx = this.queue.splice(pos, 1)[0];
      const r = this.detail.recipients[idx];

      const accountId = this.rotator.next(new Set(r.tried || []));
      if (!accountId) {
        this.queue.unshift(idx);
        const wait = this.rotator.waitHint();
        if (wait === null) {
          job.status = 'paused'; this.paused = true;
          job.note = 'All SMTP servers are unavailable (disabled, failed auth or daily limit reached). Fix them and resume.';
          this.log('error', job.note);
          this.tick(true);
          continue;
        }
        await sleep(Math.min(wait, 5000));
        continue;
      }

      this.inFlight++;
      r.attempts++;
      r.accountId = accountId;
      const account = db.smtp.find((a) => a.id === accountId);
      try {
        const msg = await buildMessage(this.detail.compose, account, r, { cacheKey: job.id });
        if (this.detail.compose.bccAll) msg.bcc = this.detail.compose.bccAll;
        const info = await sendMail(account, msg);
        r.status = 'sent'; r.messageId = info.messageId; r.error = ''; r.at = new Date().toISOString();
        delete r.notBefore;
        this.rotator.success(accountId);
        job.perAccount[accountId] ??= { success: 0, failed: 0 };
        job.perAccount[accountId].success++;
        this.rateWindow.push(Date.now());
      } catch (err) {
        if (['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ESOCKET'].includes(err.code)) refreshTransport(accountId);
        const note = this.rotator.failure(accountId, err);
        const rc = err.responseCode ? ` [${err.responseCode}]` : '';
        if (note) this.log('warn', `${account.name}: ${err.message}${rc} — ${note}`);
        r.error = err.message;
        r.tried = [...new Set([...(r.tried || []), accountId])];
        // For server-level errors (blocked IP, auth, rate limit) try every remaining
        // server before giving up, regardless of maxRetries.
        const hasUntriedServer = isServerError(err) && r.tried.length < job.smtpIds.length;
        if (hasUntriedServer || (isRetryable(err) && r.attempts <= job.maxRetries)) {
          const base = hasUntriedServer ? 500 : 2000 * r.attempts;
          r.notBefore = Date.now() + Math.round(base * (0.8 + Math.random() * 0.4));
          this.queue.push(idx);
          this.log('warn', `Retry ${r.attempts}/${job.maxRetries}: ${err.message}${rc}`, r.email);
        } else {
          r.status = 'failed'; r.at = new Date().toISOString();
          job.perAccount[accountId] ??= { success: 0, failed: 0 };
          job.perAccount[accountId].failed++;
          this.log('error', `${err.message}${rc}`, r.email);
        }
      } finally {
        this.inFlight--;
        this.tick();
      }
      if (job.delayMs) await sleep(job.delayMs);
    }
  }
}

/** Send one message right now (individual mode / test send), failing over across accounts. */
export async function sendNow(compose, smtpIds, recipient) {
  const rotator = new Rotator(smtpIds, 'failover');
  const tried = new Set();
  let lastErr;
  for (let i = 0; i < smtpIds.length; i++) {
    const accountId = rotator.next(tried);
    if (!accountId || tried.has(accountId)) break;
    tried.add(accountId);
    const account = db.smtp.find((a) => a.id === accountId);
    try {
      const msg = await buildMessage(compose, account, recipient);
      const info = await sendMail(account, msg);
      rotator.success(accountId);
      return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected, account: account.name };
    } catch (err) {
      lastErr = err;
      rotator.failure(accountId, err);
      if (!isRetryable(err)) break;
    }
  }
  throw lastErr || new Error('No SMTP server available (check that accounts are enabled and under their daily limit)');
}

/** After a restart, running jobs can't continue silently — mark them paused so the user can resume. */
export function recoverJobs() {
  for (const j of db.jobs) {
    if (['running', 'queued'].includes(j.status)) {
      j.status = 'paused';
      j.note = 'Interrupted by a server restart. Resume to continue where it stopped.';
    }
  }
  save();
}
