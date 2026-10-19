// The nightly record (runs/YYYY-MM-DD.json on branch mm-runs) and the rules around it:
// which date a run belongs to, whether a run should start at all, what counts as success,
// and the heartbeat words. Pure functions, no browser, no network.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { countsText, ITEMS_PER_DAY } = require('../../extension/shared/mission-selectors.js');

export const TZ = 'America/Los_Angeles';
export const STATUSES = ['saved', 'already-done', 'stopped', 'signed-out-failed', 'blocked', 'probe-ok'];
export const MAX_ATTEMPTS_PER_NIGHT = 2; // the 1:07 run and one 2:37 catch-up, never more logins

// Church date (Las Vegas) for a moment in time, as YYYY-MM-DD.
export function churchDate(when = new Date(), tz = TZ) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(when);
}

export function churchHour(when = new Date(), tz = TZ) {
  return +new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(when);
}

// RFC 3339 with the Las Vegas offset, e.g. 2026-10-07T01:07:12-07:00 (the monitoring contract).
export function rfc3339(when = new Date(), tz = TZ) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23', timeZoneName: 'longOffset',
  }).formatToParts(when).map((p) => [p.type, p.value]));
  const off = (parts.timeZoneName || 'GMT').replace('GMT', '') || '+00:00';
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${off}`;
}

export function recordFile(dir, date, mode) {
  return path.join(dir, 'runs', mode === 'probe' ? `${date}.probe.json` : `${date}.json`);
}

export function readRecord(dir, date, mode) {
  try {
    return JSON.parse(fs.readFileSync(recordFile(dir, date, mode), 'utf8'));
  } catch (_) {
    return null;
  }
}

export function writeRecord(dir, rec) {
  const file = recordFile(dir, rec.date, rec.mode);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(rec, null, 1) + '\n');
  fs.renameSync(file + '.tmp', file);
  return file;
}

// A day is finished only when attendance was saved.
export function recordSaved(rec) {
  if (!rec) return false;
  return rec.status === 'saved' || (rec.status === 'already-done' && rec.attendanceSaved === true);
}

// Should this run start? Returns { go: true } or { go: false, why }.
// - run mode: not when today is already saved, and never more than two sign-ins a night.
// - probe mode: once a night when scheduled; any time by hand.
// - a scheduled run outside 0:00-5:59 AM Las Vegas means the schedule's timezone key was not
//   honoured; do nothing (Healthchecks then misses its ping and says so).
export function decide({ mode, existing, scheduled = false, hour = 1 }) {
  if (scheduled && (hour < 0 || hour > 5)) return { go: false, why: `scheduled run at ${hour}:xx Las Vegas time is outside the 0-5 AM window (check the workflow's timezone key)` };
  // A probe started by hand always runs; the scheduled one runs once a night.
  if (mode === 'probe') return existing && scheduled ? { go: false, why: 'tonight\'s probe already ran' } : { go: true };
  if (recordSaved(existing)) return { go: false, why: 'today is already saved' };
  if (existing && (existing.attempts || 0) >= MAX_ATTEMPTS_PER_NIGHT) {
    return { go: false, why: `already tried ${existing.attempts} times today (last: ${existing.status}); not signing in again` };
  }
  return { go: true };
}

export function newRecord({ date, mode, existing = null, now = new Date(), runId = null }) {
  return {
    date,
    runner: 'cloud',
    mode,
    status: null,
    attempts: ((existing && existing.attempts) || 0) + 1,
    startedAt: now.toISOString(),
    finishedAt: null,
    counts: { readings: 0, videos: 0, liked: 0 },
    itemsDone: 0,
    attendanceSaved: false,
    attendanceConfirmed: null, // true/false once the saved marker is mapped; null = not checked
    attendanceText: null,
    detail: null,
    githubRunId: runId,
    items: [],
  };
}

// The night's items so far: a catch-up run starts where the first run stopped, so its record keeps
// the items the first run did (2026-10-14 to 16 lost items 1-7 that way). Counts follow the items.
export function mergeItems(existing, items = [], liked = 0) {
  const prior = existing && existing.mode === 'run' && Array.isArray(existing.items) ? existing.items : [];
  const now = new Set(items.map((i) => i.n));
  const all = [...prior.filter((i) => !now.has(i.n)), ...items].sort((a, b) => a.n - b.n);
  const priorLiked = (existing && existing.mode === 'run' && existing.counts && existing.counts.liked) || 0;
  return {
    items: all,
    counts: {
      readings: all.filter((i) => i.kind === 'reading').length,
      videos: all.filter((i) => i.kind === 'video').length,
      liked: priorLiked + liked,
    },
  };
}

export function succeeded(rec) {
  if (!rec) return false;
  if (rec.mode === 'probe') return rec.status === 'probe-ok';
  return recordSaved(rec);
}

// Monitoring status for the beat (ok | warn | fail) and the heartbeat words.
export function beatOf(rec) {
  if (!rec) return { status: 'fail', detail: 'no record' };
  if (rec.mode === 'probe') {
    return rec.status === 'probe-ok' ? { status: 'ok', detail: `probe ok: ${rec.detail || 'signed in, Stage Map read'}` }
      : { status: 'fail', detail: `probe ${rec.status}: ${rec.detail || ''}`.trim() };
  }
  if (recordSaved(rec)) {
    const n = rec.status === 'already-done' ? 'all' : `${rec.itemsDone} of ${ITEMS_PER_DAY}`;
    const sure = rec.attendanceConfirmed === true ? '' : ' (unconfirmed)';
    return { status: rec.attendanceConfirmed === true ? 'ok' : 'warn', detail: `${n} saved${sure} (${countsText(rec.counts)}, cloud)` };
  }
  return { status: 'fail', detail: `${rec.status}: ${rec.detail || 'no reason given'}` };
}
