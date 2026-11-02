'use strict';

// The group status: every member's preaching, daily memos, education and prayer attendance in one
// place. Each night the companion builds four row files from what it already records, adds the
// prayer attendance from the Zoom reports in Drive, and pushes them to the branch group-status of
// the private repo. A cloud routine copies them into Anthony's private dashboard. On Sunday evening
// it also texts him the week that just ended, in the My Memo chat.

const fs = require('fs');
const path = require('path');
const D = require('./dates.js');

// When a member shows up as needing follow-up (Sunday to Saturday).
const FOLLOW_UP = { minMemoShare: 0.5, minPrayerShare: 0.5 };
const PRAYER_MINUTES = 5; // the same line the attendance sheet uses: 5 minutes or more counts
const EDU_WORDS = { full: 'Completed', half: 'Took part', x: 'Did not take part' };

// ---- names ----

const tokens = (s) => String(s || '').toLowerCase().replace(/['’.]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// "Anthony Michael Lovelace" -> "Anthony Lovelace", the way people appear everywhere else.
function shortName(full) {
  const parts = String(full || '').trim().split(/\s+/);
  return parts.length > 2 ? `${parts[0]} ${parts[parts.length - 1]}` : parts.join(' ');
}

// A Zoom display name without "| Las Vegas", ", Reno", "(Las Vegas)" or a B./S./D. in front.
function cleanZoomName(raw) {
  return String(raw || '').split(/[|,(]/)[0].replace(/^\s*[BSD]\.\s+/i, '').trim();
}

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

// The roster member a Zoom name belongs to, or null. One word counts only when it names exactly one
// member; a last name may be two letters off (Toutoulis / Toutoulos) when the first name matches.
function matchMember(raw, roster) {
  const t = tokens(cleanZoomName(raw));
  if (!t.length) return null;
  const parts = roster.map((m) => ({ m, t: tokens(m.full) }));
  const first = (p) => p.t[0];
  const last = (p) => p.t[p.t.length - 1];
  if (t.length === 1) {
    const hits = parts.filter((p) => first(p) === t[0] || last(p) === t[0]);
    return hits.length === 1 ? hits[0].m : null;
  }
  const a = t[0];
  const z = t[t.length - 1];
  const exact = parts.find((p) => first(p) === a && last(p) === z);
  if (exact) return exact.m;
  const near = parts.filter((p) => first(p) === a && editDistance(last(p), z) <= 2);
  return near.length === 1 ? near[0].m : null;
}

// "R * drigo Avalos" is My Memo's masked "Rodrigo Avalos". Returns the member or null.
function matchMasked(masked, roster) {
  const source = String(masked || '').trim().split(/\s*\*\s*/)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.');
  if (!source) return null;
  const re = new RegExp(`^${source}$`, 'i');
  const hits = roster.filter((m) => re.test(m.full));
  return hits.length === 1 ? hits[0] : null;
}

// ---- Zoom reports ----

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ''])));
}

// One {date, name, minutes} per file row, from the "... - YYYY-MM-DD.csv" reports in a folder.
function readZoomFolder(folder, fsApi = fs) {
  const out = [];
  for (const file of fsApi.readdirSync(folder)) {
    const m = /(\d{4}-\d\d-\d\d)\.csv$/.exec(file);
    if (!m) continue;
    for (const r of parseCsv(fsApi.readFileSync(path.join(folder, file), 'utf8'))) {
      out.push({ date: m[1], name: r.Name, minutes: +r['Duration (minutes)'] || 0 });
    }
  }
  return out;
}

// ---- the rows ----

const weekOf = (date) => D.addDays(date, -D.weekday(date)); // the Sunday it starts on

function buildRoster(groupDays, extras) {
  const dates = Object.keys(groupDays).sort();
  const latest = dates.length ? groupDays[dates[dates.length - 1]].members || [] : [];
  const roster = latest.map((m) => ({ full: m.name, name: shortName(m.name), inMyMemo: true }));
  for (const extra of extras || []) {
    if (!matchMember(extra, roster)) roster.push({ full: extra, name: shortName(extra), inMyMemo: false });
  }
  return roster;
}

// groupDays and unitDays are the companion's own records; prayer is readZoomFolder's rows; evals
// the kept evaluation rows; education the last status read; extras the members My Memo doesn't list.
function buildStatus({ groupDays = {}, unitDays = {}, evals = [], education = null, prayer = [], extras = [], today }) {
  const roster = buildRoster(groupDays, extras);
  const byFull = new Map(roster.map((m) => [m.full, m]));

  const prayerDays = new Set(prayer.map((p) => p.date));
  const minutes = new Map(); // "date|name" -> minutes
  const unmatched = new Set();
  for (const p of prayer) {
    const m = matchMember(p.name, roster);
    if (!m) { unmatched.add(p.name); continue; }
    const key = `${p.date}|${m.name}`;
    minutes.set(key, (minutes.get(key) || 0) + p.minutes);
  }

  const dates = [...new Set([...Object.keys(groupDays), ...Object.keys(unitDays), ...prayerDays])].filter((d) => d <= today).sort();
  const daily = [];
  for (const date of dates) {
    const g = new Map(((groupDays[date] || {}).members || []).map((m) => [m.name, m]));
    const u = new Map(((unitDays[date] || {}).members || []).map((m) => [m.name, m]));
    for (const m of roster) {
      const gm = g.get(m.full);
      const um = u.get(m.full);
      const held = prayerDays.has(date);
      const mins = minutes.get(`${date}|${m.name}`) || 0;
      daily.push({
        date,
        name: m.name,
        connected: gm ? gm.connected : null,
        unconnected: gm ? gm.unconnected : null,
        memo: um ? (um.completed ? 'Completed' : 'Not completed') : null,
        activities: um ? (um.activities || []).map((a) => a.name).join(', ') : null,
        prayer: held ? (mins >= PRAYER_MINUTES ? 'Attended' : 'Absent') : null,
        prayerMinutes: held ? mins : null,
      });
    }
  }

  const evalRows = [];
  const presented = new Map(); // "week|name" -> count
  for (const e of evals) {
    const who = matchMasked(e.presenter, roster);
    if (!who) continue;
    evalRows.push({ date: e.date, presenter: who.name, subject: e.subject });
    const key = `${weekOf(e.date)}|${who.name}`;
    presented.set(key, (presented.get(key) || 0) + 1);
  }

  const weekly = [];
  for (const week of [...new Set(dates.map(weekOf))].sort()) {
    const end = D.addDays(week, 6);
    for (const m of roster) {
      const days = daily.filter((r) => r.name === m.name && weekOf(r.date) === week);
      const known = (f) => days.filter((r) => r[f] !== null);
      const sum = (f) => known(f).reduce((n, r) => n + r[f], 0);
      const connected = known('connected').length ? sum('connected') : null;
      const unconnected = known('unconnected').length ? sum('unconnected') : null;
      const memoDays = known('memo').length;
      const memosDone = days.filter((r) => r.memo === 'Completed').length;
      const prayerHeld = known('prayer').length;
      const prayerAttended = days.filter((r) => r.prayer === 'Attended').length;
      const preaching = connected === null ? null : connected + unconnected;
      const needs = [];
      if (preaching === 0) needs.push('no preaching');
      if (memoDays && memosDone / memoDays < FOLLOW_UP.minMemoShare) needs.push(`memos ${memosDone} of ${memoDays}`);
      if (prayerHeld && prayerAttended / prayerHeld < FOLLOW_UP.minPrayerShare) needs.push(`prayer ${prayerAttended} of ${prayerHeld}`);
      weekly.push({
        week, weekEnd: end, complete: end < today, name: m.name, inMyMemo: m.inMyMemo,
        connected, unconnected, preaching,
        memosDone: memoDays ? memosDone : null, memoDays: memoDays || null,
        prayerAttended: prayerHeld ? prayerAttended : null, prayerDays: prayerHeld || null,
        evaluations: presented.get(`${week}|${m.name}`) || 0,
        followUp: needs.join(', '),
      });
    }
  }

  const eduRows = [];
  for (const row of (education && education.members) || []) {
    const m = byFull.get(row.name) || matchMember(row.name, roster);
    if (m) eduRows.push({ name: m.name, course: row.course || '', stage: row.stage || '', current: EDU_WORDS[row.current] || '', previous: EDU_WORDS[row.previous] || '' });
  }

  return { roster, daily, weekly, education: eduRows, evaluations: evalRows, unmatched: [...unmatched].sort() };
}

// ---- the Sunday text ----

function weeklySummary(status, week) {
  const rows = status.weekly.filter((r) => r.week === week);
  if (!rows.length) return null;
  const total = (f) => rows.reduce((n, r) => n + (r[f] || 0), 0);
  const known = (f) => rows.filter((r) => r[f] !== null);
  const lines = [`[My Memo] Group status, ${D.label(week)} to ${D.label(D.addDays(week, 6))}`];
  lines.push(`Preaching: ${total('preaching')} (${known('preaching').filter((r) => r.preaching > 0).length} of ${known('preaching').length} members)`);
  if (known('memosDone').length) lines.push(`Memos completed: ${total('memosDone')} of ${total('memoDays')}`);
  if (known('prayerAttended').length) lines.push(`Prayer attendance: ${total('prayerAttended')} of ${total('prayerDays')}`);
  const follow = rows.filter((r) => r.followUp);
  lines.push('');
  if (follow.length) {
    lines.push('Follow up:');
    for (const r of follow) lines.push(`${r.name}: ${r.followUp}`);
  } else lines.push('Nobody needs follow-up this week.');
  return lines.join('\n');
}

// ---- the push to GitHub ----

async function publish({ repo, branch, files, token, fetch = globalThis.fetch, apiBase = 'https://api.github.com' }) {
  const call = async (method, route, body) => {
    const res = await fetch(`${apiBase}/repos/${repo}${route}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`, accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28', 'user-agent': 'my-memo-helper-companion',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404 && method === 'GET') return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${method} ${route.split('?')[0]}`);
    return res.json();
  };
  if (!await call('GET', `/git/ref/heads/${branch}`)) {
    const info = await call('GET', '');
    const base = await call('GET', `/git/ref/heads/${info.default_branch}`);
    await call('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: base.object.sha });
  }
  let changed = 0;
  for (const [name, text] of Object.entries(files)) {
    const route = `/contents/status/${name}`;
    const now = await call('GET', `${route}?ref=${encodeURIComponent(branch)}`);
    const content = Buffer.from(text).toString('base64');
    if (now && String(now.content || '').replace(/\s/g, '') === content) continue;
    await call('PUT', route, { message: `Group status: ${name}`, branch, content, ...(now ? { sha: now.sha } : {}) });
    changed++;
  }
  return changed;
}

function statusFiles(status) {
  const file = (rows) => JSON.stringify(rows);
  return {
    'weekly.json': file(status.weekly),
    'daily.json': file(status.daily),
    'education.json': file(status.education),
    'evaluations.json': file(status.evaluations),
  };
}

// ---- nightly run, called every minute from the companion ----

class GroupStatus {
  constructor({ config, helper, readStores, readPrayer, getToken, stateStore, publish: push = publish, beat = () => {}, log = () => {} }) {
    Object.assign(this, { config, helper, readStores, readPrayer, getToken, stateStore, push, beat, log });
  }

  build(today) {
    let prayer = [];
    try { prayer = this.readPrayer(); } catch (e) { this.log(`[group-status] prayer reports not read: ${e.message}`); }
    return buildStatus({ ...this.readStores(), prayer, today });
  }

  async publishNow(today) {
    const token = this.getToken();
    if (!token) throw new Error('no GitHub sign-in on this Mac');
    const status = this.build(today);
    const changed = await this.push({ repo: this.config.repo, branch: this.config.branch, files: statusFiles(status), token });
    return { status, changed };
  }

  async step() {
    const c = this.config;
    const h = this.helper;
    const today = h.today();
    const minute = D.minutesIn(h.config.timezone, h.now());
    const mins = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
    const state = this.stateStore.read();
    const save = () => this.stateStore.write(state);

    // Tried once per half hour after the nightly records are in, until it works.
    const due = minute >= mins(c.exportAt) && state.exported !== today &&
      (!state.tried || h.now().getTime() - state.tried >= 30 * 60 * 1000);
    if (due) {
      state.tried = h.now().getTime();
      try {
        const { changed } = await this.publishNow(today);
        state.exported = today;
        this.beat('group-status', true, `${changed} file(s) updated`);
        this.log(`[group-status] published, ${changed} file(s) changed`);
      } catch (e) {
        this.beat('group-status', false, e.message);
        this.log(`[group-status] ${e.message}`);
      }
      save();
    }

    // Sunday evening (or the next waking hour after it): the week that just ended.
    const lastWeek = D.addDays(weekOf(today), -7);
    const ready = D.weekday(today) !== c.summaryDay || minute >= mins(c.summaryAt);
    if (ready && state.summaryWeek !== lastWeek && state.summaryWeek !== undefined && !h.quiet()) {
      const text = weeklySummary(this.build(today), lastWeek);
      if (text) await h.say(text, false);
      state.summaryWeek = lastWeek;
      save();
    } else if (state.summaryWeek === undefined) {
      // First run: only weeks that end from now on are texted.
      state.summaryWeek = D.weekday(today) === c.summaryDay && minute >= mins(c.summaryAt) ? lastWeek : D.addDays(lastWeek, -7);
      if (D.weekday(today) !== c.summaryDay) state.summaryWeek = lastWeek;
      save();
    }
  }
}

module.exports = {
  FOLLOW_UP, shortName, cleanZoomName, matchMember, matchMasked, parseCsv, readZoomFolder, weekOf,
  buildRoster, buildStatus, weeklySummary, statusFiles, publish, GroupStatus,
};
