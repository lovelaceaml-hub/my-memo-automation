'use strict';

// The group status: every member's preaching, daily memos, education and prayer attendance in one
// place. Each night the companion builds one file from what it already records, adds the prayer
// attendance from the Zoom reports in Drive, and pushes it to the branch group-status of the private
// repo. A cloud routine copies it into Anthony's private status page, and copies the categories and
// goals he set there back to the branch claude/group-goals. On Sunday evening the companion texts
// him the week that just ended, in the My Memo chat, by those same goals (lib/groupgoals.js).

const fs = require('fs');
const path = require('path');
const D = require('./dates.js');
const Goals = require('./groupgoals.js');

const { PRAYER_MINUTES } = Goals;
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
// the kept evaluation rows; education the last status read; extras the members My Memo doesn't list;
// aliases the Zoom names Anthony linked to a member on the page.
function buildStatus({ groupDays = {}, unitDays = {}, evals = [], education = null, subjects = {}, records = {}, prayer = [], extras = [], aliases = {}, today }) {
  const roster = buildRoster(groupDays, extras);
  const byFull = new Map(roster.map((m) => [m.full, m]));
  const shortName = (full) => (byFull.get(full) || matchMember(full, roster) || { name: full }).name;
  const named = (list) => (list || []).map((m) => ({ ...m, name: shortName(m.name) }));
  const newest = (o, n) => Object.entries(o || {}).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, n);
  // The nightly goals read keeps the Education card current between Friday reports.
  const [latestGoals] = newest(records.goals, 1);
  if (!(education && (education.members || []).length) && latestGoals) education = latestGoals[1];

  const prayerDays = new Set(prayer.map((p) => p.date));
  const minutes = new Map(); // "date|name" -> minutes
  const zoom = new Map(); // "date|name" -> a row for a name that is nobody in the group
  for (const p of prayer) {
    const linked = aliases[p.name] ? roster.find((r) => r.name === aliases[p.name]) : null;
    const m = linked || matchMember(p.name, roster);
    if (!m) {
      const z = zoom.get(`${p.date}|${p.name}`) || { date: p.date, name: p.name, minutes: 0 };
      z.minutes += p.minutes;
      zoom.set(`${p.date}|${p.name}`, z);
      continue;
    }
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
        acts: um ? (um.activities || []).map((a) => a.name) : null,
        // Bible studies (contact and subjects) and members this person educated, when the memo was read.
        ...(um && um.studies && um.studies.length ? { studies: um.studies } : {}),
        ...(um && um.educated && um.educated.length ? { educated: um.educated.map((x) => {
          const who = byFull.get(x.name) || matchMember(x.name, roster);
          return { ...x, name: who ? who.name : x.name };
        }) } : {}),
        prayer: held ? (mins >= PRAYER_MINUTES ? 'Attended' : 'Absent') : null,
        prayerMinutes: held ? mins : null,
      });
    }
  }

  const evalRows = [];
  for (const e of evals) {
    const who = matchMasked(e.presenter, roster);
    if (who) evalRows.push({ date: e.date, presenter: who.name, subject: e.subject });
  }

  const eduRows = [];
  for (const row of (education && education.members) || []) {
    const m = byFull.get(row.name) || matchMember(row.name, roster);
    if (m) eduRows.push({ name: m.name, course: row.course || '', stage: row.stage || '', current: EDU_WORDS[row.current] || '', previous: EDU_WORDS[row.previous] || '' });
  }

  const subjectRows = (Array.isArray(subjects.members) ? subjects.members : []).map((m) => ({
    name: shortName(m.name), course: m.course, stage: m.stage, enrolled: m.enrolled !== false, ea: m.ea || [], pa: m.pa || [],
  }));
  const moreRecords = {
    subjectsAt: subjects.at || null,
    attendance: newest(records.attendance, 26).map(([, s]) => ({ date: s.date, service: s.service, months: s.months, members: named(s.members) })),
    school: newest(records.school, 26).map(([date, s]) => ({ date, members: named(s.members) })),
    festival: records.festival ? { ...records.festival, members: named(records.festival.members) } : null,
    goals: newest(records.goals, 60).map(([date, g]) => ({ date, participation: g.participation, completion: g.completion })),
    offline: newest(records.offline, 24).map(([month, rows]) => ({ month, rows })),
    updates: records.updates || [],
    contacts: (records.contacts && records.contacts.list) || [],
  };

  return { today, roster: roster.map((m) => ({ name: m.name, inMyMemo: m.inMyMemo })), daily, education: eduRows, evaluations: evalRows, subjects: subjectRows, records: moreRecords,zoom: [...zoom.values()] };
}

// ---- the Sunday text ----

function weeklySummary(status, week, config) {
  if (!status.daily.some((d) => weekOf(d.date) === week)) return null;
  const result = Goals.evaluate(status, config, week, status.today);
  const lines = [`[My Memo] Group status, ${D.label(week)} to ${D.label(D.addDays(week, 6))}`];
  // The five numbers for the active members, against the week before.
  const everyDay = Goals.linkedDaily(status, Goals.normalize(config));
  const names = result.members.filter((m) => m.status !== 'inactive').map((m) => m.name);
  const at = (from) => names.map((n) => Goals.statsFor(status, config, n, from, D.addDays(from, 6), everyDay));
  const cur = at(week);
  const prev = at(D.addDays(week, -7));
  for (const m of Goals.METRICS) {
    const a = Goals.addUp(cur, m.id);
    const b = Goals.addUp(prev, m.id);
    if (!a.known) continue;
    const diff = b.known ? a.value - b.value : null;
    const vs = diff === null ? '' : diff > 0 ? ` (up ${diff})` : diff < 0 ? ` (down ${-diff})` : ' (same)';
    lines.push(`${m.name}: ${a.value}${a.possible ? ` of ${a.possible}` : ''}${vs}`);
  }
  lines.push('', ...Goals.summaryLines(result), '');
  const follow = result.members.filter((m) => m.followUp.length);
  const line = (m) => `${m.name}${m.status === 'new' ? ' (new)' : ''}: ${m.followUp.join(', ')}`;
  if (follow.length) {
    lines.push('Follow up:');
    for (const u of result.units) {
      const here = follow.filter((m) => m.unit === u.unit.id);
      if (here.length) lines.push(u.unit.name, ...here.map(line));
    }
    const known = new Set(result.units.map((u) => u.unit.id));
    lines.push(...follow.filter((m) => !known.has(m.unit)).map(line));
  } else lines.push('Nobody needs follow-up this week.');
  return lines.join('\n');
}

// ---- the push to GitHub ----

function github({ repo, token, fetch = globalThis.fetch, apiBase = 'https://api.github.com' }) {
  return async (method, route, body) => {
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
}

// The categories and goals the routine copied from the page; null while it hasn't copied any.
async function fetchGoals({ repo, branch, token, fetch, apiBase }) {
  const call = github({ repo, token, fetch, apiBase });
  const file = await call('GET', `/contents/status/goals.json?ref=${encodeURIComponent(branch)}`);
  if (!file) return null;
  const doc = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  return doc.data || doc;
}

async function publish({ repo, branch, files, token, fetch, apiBase }) {
  const call = github({ repo, token, fetch, apiBase });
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
  return { 'status.json': JSON.stringify(status) };
}

// ---- nightly run, called every minute from the companion ----

class GroupStatus {
  constructor({ config, helper, readStores, readPrayer, getToken, stateStore, publish: push = publish, getGoals = fetchGoals, beat = () => {}, log = () => {} }) {
    Object.assign(this, { config, helper, readStores, readPrayer, getToken, stateStore, push, getGoals, beat, log });
  }

  // The latest goals from the page. If GitHub can't be reached, the last copy still counts.
  async refreshGoals() {
    const state = this.stateStore.read();
    try {
      const goals = await this.getGoals({ repo: this.config.repo, branch: this.config.goalsBranch || 'claude/group-goals', token: this.getToken() });
      if (goals) { state.goals = goals; this.stateStore.write(state); }
    } catch (e) { this.log(`[group-status] goals not read: ${e.message}`); }
    return state.goals || null;
  }

  build(today, goals) {
    let prayer = [];
    try { prayer = this.readPrayer(); } catch (e) { this.log(`[group-status] prayer reports not read: ${e.message}`); }
    const stores = this.readStores();
    const c = goals || {};
    return buildStatus({ ...stores, extras: [...(stores.extras || []), ...(c.addMembers || [])], aliases: c.aliases || {}, prayer, today });
  }

  async publishNow(today) {
    const token = this.getToken();
    if (!token) throw new Error('no GitHub sign-in on this Mac');
    const status = this.build(today, await this.refreshGoals());
    const changed = await this.push({ repo: this.config.repo, branch: this.config.branch, files: statusFiles(status), token });
    return { status, changed };
  }

  async step() {
    const c = this.config;
    const h = this.helper;
    const today = h.today();
    const minute = D.minutesIn(h.config.timezone, h.now());
    const mins = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
    let state = this.stateStore.read();
    const save = () => this.stateStore.write(state);

    // Tried once per half hour after the nightly records are in, until it works.
    const due = minute >= mins(c.exportAt) && state.exported !== today &&
      (!state.tried || h.now().getTime() - state.tried >= 30 * 60 * 1000);
    if (due) {
      state.tried = h.now().getTime();
      try {
        const { changed } = await this.publishNow(today);
        state = this.stateStore.read();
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
      const goals = await this.refreshGoals();
      state = this.stateStore.read();
      const text = weeklySummary(this.build(today, goals), lastWeek, goals);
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
  shortName, cleanZoomName, matchMember, matchMasked, parseCsv, readZoomFolder, weekOf,
  buildRoster, buildStatus, weeklySummary, statusFiles, publish, fetchGoals, GroupStatus,
};
