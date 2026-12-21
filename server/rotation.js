// SMTP rotation: round-robin / weighted / failover / random, with per-minute
// rate limits, daily caps and automatic cool-down of failing servers.
import { db, save } from './db.js';

// Module-level rate windows so concurrent jobs share one limit per account.
const rateWindows = new Map(); // accountId -> number[]

function getWindow(accountId, now) {
  if (!rateWindows.has(accountId)) rateWindows.set(accountId, []);
  const win = rateWindows.get(accountId);
  let i = 0;
  while (i < win.length && now - win[i] >= 60000) i++;
  if (i > 0) win.splice(0, i);
  return win;
}

const today = () => new Date().toISOString().slice(0, 10);

export function usageToday(accountId) {
  return db.usage[accountId]?.[today()] || 0;
}

export function recordUsage(accountId) {
  const d = today();
  db.usage[accountId] ??= {};
  db.usage[accountId][d] = (db.usage[accountId][d] || 0) + 1;
  // keep 14 days of history
  for (const k of Object.keys(db.usage[accountId])) if (k < new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)) delete db.usage[accountId][k];
  save();
}

/** Errors that say "this server is unhappy", not "this recipient is bad". */
export function isServerError(err) {
  if (!err) return false;
  if (['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ECONNRESET', 'EENVELOPE_SENDER', 'ETLS'].includes(err.code)) return true;
  const rc = Number(err.responseCode);
  // 543 = suspected spam / Account(IP) blocked (Chinese servers like QQ, 163)
  return [421, 450, 451, 452, 454, 530, 535, 543].includes(rc);
}

/** Temporary error worth retrying (possibly on another server). */
export function isRetryable(err) {
  if (isServerError(err)) return true;
  const rc = Number(err?.responseCode);
  return rc >= 400 && rc < 500;
}

export class Rotator {
  /**
   * @param {string[]} accountIds ordered list
   * @param {'round_robin'|'weighted'|'failover'|'random'} strategy
   */
  constructor(accountIds, strategy = 'round_robin') {
    this.ids = accountIds;
    this.strategy = strategy;
    this.cursor = 0;
    this.state = new Map(accountIds.map((id) => [id, { cooldownUntil: 0, consecutive: 0, disabled: false }]));
    this.weightedCredit = new Map(accountIds.map((id) => [id, 0]));
  }

  account(id) { return db.smtp.find((a) => a.id === id); }

  available(id, now = Date.now()) {
    const a = this.account(id);
    const s = this.state.get(id);
    if (!a || !a.enabled || s.disabled || s.cooldownUntil > now) return false;
    if (a.dailyLimit && usageToday(id) >= a.dailyLimit) return false;
    if (a.perMinute && getWindow(id, now).length >= a.perMinute) return false;
    return true;
  }

  /** Milliseconds until something might free up (rate window / cool-down), or null if nothing ever will. */
  waitHint(now = Date.now()) {
    let best = Infinity;
    for (const id of this.ids) {
      const a = this.account(id); const s = this.state.get(id);
      if (!a || !a.enabled || s.disabled) continue;
      if (a.dailyLimit && usageToday(id) >= a.dailyLimit) continue;
      if (s.cooldownUntil > now) best = Math.min(best, s.cooldownUntil - now);
      else if (a.perMinute) {
        const win = getWindow(id, now);
        if (win.length >= a.perMinute) best = Math.min(best, 60000 - (now - win[0]));
      }
      else best = 0;
    }
    return best === Infinity ? null : Math.max(50, best);
  }

  /** Pick an account id, or null when none is available right now. `exclude` skips ids for a retry. */
  next(exclude = new Set()) {
    const now = Date.now();
    const pool = this.ids.filter((id) => !exclude.has(id) && this.available(id, now));
    if (!pool.length) {
      // retries may reuse an excluded server if it's the only one left
      if (exclude.size) return this.next(new Set());
      return null;
    }
    let pick;
    switch (this.strategy) {
      case 'failover': pick = pool[0]; break;
      case 'random': pick = pool[Math.floor(Math.random() * pool.length)]; break;
      case 'weighted': {
        // smooth weighted round-robin (nginx style)
        let total = 0;
        for (const id of pool) {
          const w = Math.max(1, Number(this.account(id).weight) || 1);
          total += w;
          this.weightedCredit.set(id, this.weightedCredit.get(id) + w);
        }
        pick = pool.reduce((a, b) => (this.weightedCredit.get(b) > this.weightedCredit.get(a) ? b : a));
        this.weightedCredit.set(pick, this.weightedCredit.get(pick) - total);
        break;
      }
      default: {
        for (let i = 0; i < this.ids.length; i++) {
          const id = this.ids[(this.cursor + i) % this.ids.length];
          if (pool.includes(id)) { pick = id; this.cursor = (this.ids.indexOf(id) + 1) % this.ids.length; break; }
        }
      }
    }
    getWindow(pick, now).push(now);
    return pick;
  }

  success(id) { const s = this.state.get(id); if (s) s.consecutive = 0; recordUsage(id); }

  /** Returns a human note if the server was benched. */
  failure(id, err) {
    const s = this.state.get(id);
    if (!s || !isServerError(err)) return null;
    s.consecutive++;
    if (err.code === 'EAUTH' || Number(err.responseCode) === 535 || s.consecutive >= 8) {
      s.disabled = true;
      return 'disabled for this campaign';
    }
    const base = Math.min(5 * 60000, 15000 * 2 ** (s.consecutive - 1));
    const backoff = Math.round(base * (0.75 + Math.random() * 0.5));
    s.cooldownUntil = Date.now() + backoff;
    return `cooling down ${Math.round(backoff / 1000)}s`;
  }

  allDead() {
    return this.ids.every((id) => {
      const a = this.account(id); const s = this.state.get(id);
      return !a || !a.enabled || s.disabled || (a.dailyLimit && usageToday(id) >= a.dailyLimit);
    });
  }
}
