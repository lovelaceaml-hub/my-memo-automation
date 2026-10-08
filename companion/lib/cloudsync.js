'use strict';

// Pulls the cloud Online Mission run's record (GitHub Actions, cloud/online-mission.mjs) into the
// companion, so the history page, "memo videos", "memo status", the 9 PM memo and the 7 AM watch
// keep working when the run happened in the cloud instead of in Chrome on this Mac.
//
// The record is runs/<date>.json on the orphan branch mm-runs of the private repo. It is read
// with the GitHub contents API and a fine-grained, read-only, single-repo token kept in the
// macOS Keychain (service "mymemo-github-read"). No token means this does nothing at all.
// Called from Helper.tick() (every minute); it only goes to GitHub every 10 minutes.

const { execFileSync } = require('child_process');
const D = require('./dates.js');

const MIN = 60 * 1000;

// Reads a generic password from the login Keychain. Returns null when it is not there.
function keychainSecret(service, run = execFileSync) {
  if (!service) return null;
  if (run === execFileSync && process.platform !== 'darwin') return null; // no Keychain off the Mac
  try {
    const out = run('/usr/bin/security', ['find-generic-password', '-s', service, '-w'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 });
    const v = String(out || '').trim();
    return v || null;
  } catch (_) {
    return null;
  }
}

// Fallback when there is no read-only token: the GitHub CLI's own sign-in on this Mac (gh auth
// token). Never logged or stored. Returns null when gh is missing or signed out.
function ghToken(run = execFileSync) {
  if (run === execFileSync && process.platform !== 'darwin') return null;
  const home = process.env.HOME || '';
  for (const gh of [`${home}/.local/bin/gh`, '/opt/homebrew/bin/gh', '/usr/local/bin/gh']) {
    try {
      const out = run(gh, ['auth', 'token', '--hostname', 'github.com'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 });
      const v = String(out || '').trim();
      if (v) return v;
    } catch (_) { /* try the next place */ }
  }
  return null;
}

// A cloud record counts as a finished day only when attendance was saved.
function recordSaved(rec) {
  if (!rec) return false;
  if (rec.status === 'saved') return true;
  return rec.status === 'already-done' && rec.attendanceSaved === true;
}

class CloudSync {
  constructor({ repo, branch = 'mm-runs', getToken, fetch = globalThis.fetch, everyMs = 10 * MIN, log = () => {},
    apiBase = 'https://api.github.com' }) {
    Object.assign(this, { repo, branch, getToken, fetch, everyMs, log, apiBase });
    this.name = 'cloudsync';
    this.lastRun = 0;
    this.saidNoToken = false;
  }

  async fetchRecord(date, token) {
    const url = `${this.apiBase}/repos/${this.repo}/contents/runs/${date}.json?ref=${encodeURIComponent(this.branch)}`;
    const res = await this.fetch(url, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github.raw+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'my-memo-helper-companion',
      },
      signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined,
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for runs/${date}.json`);
    const text = await res.text();
    return JSON.parse(text);
  }

  // Called from Helper.tick(). helper is the Helper (store, history, event()).
  async maybeRun(helper) {
    const now = helper.now().getTime();
    if (now - this.lastRun < this.everyMs) return 0;
    this.lastRun = now;
    const token = this.getToken();
    if (!token) {
      if (!this.saidNoToken) this.log('[cloudsync] no GitHub token in the Keychain (mymemo-github-read); cloud results are not pulled');
      this.saidNoToken = true;
      return 0;
    }
    this.saidNoToken = false;
    const today = helper.today();
    let applied = 0;
    for (const date of [D.addDays(today, -1), today]) {
      const rec = await this.fetchRecord(date, token);
      if (rec && await this.apply(helper, rec, date)) applied++;
    }
    return applied;
  }

  // Puts one cloud record into history and the day's mission state. Returns true when it was new.
  async apply(helper, rec, date) {
    if (!rec || rec.date !== date) return false;
    const d = helper.d;
    d.cloudRuns = d.cloudRuns || {};
    const seen = d.cloudRuns[date];
    const stamp = `${rec.status}|${rec.finishedAt || ''}`;
    if (seen && seen.stamp === stamp) return false;
    d.cloudRuns[date] = { stamp, status: rec.status, detail: rec.detail || null, at: helper.iso() };

    let added = 0;
    if (helper.history) {
      for (const it of Array.isArray(rec.items) ? rec.items : []) {
        if (helper.history.add({ date, n: it.n, kind: it.kind, title: it.title, url: it.url, result: it.result,
          at: it.at || rec.finishedAt, source: 'cloud' })) added++;
      }
    }
    if (recordSaved(rec)) {
      await helper.event({ type: 'mission', date, state: 'saved', counts: rec.counts || null,
        detail: rec.detail || rec.attendanceText || null, runner: 'cloud' });
    } else {
      helper.store.save();
    }
    this.log(`[cloudsync] ${date}: cloud run ${rec.status}${rec.detail ? ' (' + rec.detail + ')' : ''}, ${added} new item(s) in history`);
    return true;
  }
}

module.exports = { ghToken, CloudSync, keychainSecret, recordSaved };
