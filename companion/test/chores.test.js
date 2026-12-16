'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Helper } = require('../lib/core.js');
const { Store } = require('../lib/store.js');
const { History } = require('../lib/history.js');

// Las Vegas is UTC-7 in October 2026 (daylight time until Nov 1).
const lv = (ymd, hhmm) => new Date(`${ymd}T${hhmm}:00-07:00`);

function setup(at) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-chores-'));
  const sent = [];
  const missions = [];
  const group = {};
  const evals = {};
  const unit = {};
  const clock = { now: at };
  const h = new Helper({
    store: new Store(path.join(dir, 'state.json')),
    send: async (t) => { sent.push(t); return true; },
    config: { timezone: 'America/Los_Angeles', quietHours: '23:31-06:30', defaultTools: ['Bible'] },
    now: () => clock.now,
    launchMission: () => missions.push(clock.now),
    groupStore: { read: () => ({ ...group }), write: (all) => Object.assign(group, all) },
    evalStore: { read: () => JSON.parse(JSON.stringify(evals)), write: (all) => Object.assign(evals, all) },
    unitStore: { read: () => JSON.parse(JSON.stringify(unit)), write: (all) => Object.assign(unit, all) },
    history: new History(path.join(dir, 'online-mission.jsonl')),
  });
  const at_ = (ymd, hhmm) => { clock.now = lv(ymd, hhmm); };
  // Mark the Online Mission done for a day, so its 7 AM watch stays quiet unless a test wants it.
  const missionDone = (ymd) => { h.d.missions[ymd] = { state: 'saved', counts: null }; };
  return { h, sent, missions, group, evals, unit, at: at_, missionDone };
}

// The memo reminder waits while tonight's submit fills today; these tests are about the reminder alone.
const noAutoSubmit = (h) => { h.settings().chores.autocomplete = { enabled: false }; };

// Oct 3, 2026 is a Saturday; Oct 6 a Tuesday; Oct 2 a Friday; Oct 5 a Monday.

test('Saturday 9 PM: memo, worship, Sabbath School and Church Activity Record in one message', async () => {
  const { h, sent, at, missionDone } = setup(lv('2026-10-03', '21:00'));
  missionDone('2026-10-03');
  await h.tick();
  const msg = sent.find((t) => t.startsWith('[My Memo] Reminders:'));
  assert.ok(msg, sent.join('\n---\n'));
  assert.doesNotMatch(msg, /No Daily Activity Memo/); // tonight's submit fills and completes today
  assert.match(msg, /worship attendance .* today's Sabbath services/);
  assert.match(msg, /Sabbath School attendance/);
  assert.match(msg, /Church Activity Record for the last 7 days/);
  const count = sent.length;

  at('2026-10-03', '21:15');
  await h.tick();
  assert.equal(sent.length, count); // not yet 30 minutes

  at('2026-10-03', '21:31');
  await h.tick();
  assert.equal(sent.length, count + 1);
  assert.match(sent.at(-1), /\(reminder\)/);

  assert.match(await h.handleMessage('done attendance', 'panel'), /Marked done: Worship attendance/);
  assert.match(await h.handleMessage('memo done sabbath', 'panel'), /Marked done: Sabbath School attendance/);
  at('2026-10-03', '22:02');
  await h.tick();
  assert.doesNotMatch(sent.at(-1), /worship attendance|Sabbath School/);
  assert.match(sent.at(-1), /Church Activity Record/);

  assert.match(await h.handleMessage('stop', 'panel'), /^Stopped: /);
  at('2026-10-03', '22:40');
  await h.tick();
  assert.equal(sent.filter((t) => t.includes('Church Activity Record')).length, 3); // nothing after stop
});

test('the last repeat is at 11:30 PM; repeats pick up again at 6:30 AM', async () => {
  const { h, sent, at, missionDone } = setup(lv('2026-10-06', '21:00'));
  noAutoSubmit(h); // the memo reminder's own repeats
  missionDone('2026-10-06');
  missionDone('2026-10-07');
  await h.tick(); // Tuesday: memo + Third Day worship
  assert.match(sent[0], /tonight's Third Day service/);
  for (const t of ['21:30', '22:00', '22:30', '23:00', '23:30']) { at('2026-10-06', t); await h.tick(); }
  const beforeNight = sent.length;
  assert.equal(beforeNight, 6);
  at('2026-10-06', '23:59'); await h.tick();
  at('2026-10-07', '03:00'); await h.tick();
  assert.equal(sent.length, beforeNight); // quiet
  at('2026-10-07', '06:31'); await h.tick();
  assert.equal(sent.length, beforeNight + 1);
  assert.match(sent.at(-1), /Tue, Oct 6/);
});

test('sending the memo ends the memo reminder', async () => {
  const { h, sent, at, missionDone } = setup(lv('2026-10-05', '21:00'));
  noAutoSubmit(h);
  missionDone('2026-10-05');
  await h.tick();
  assert.equal(sent.length, 1);
  await h.handleMessage('memo street 12', 'signal', 1);
  at('2026-10-05', '21:31');
  await h.tick();
  assert.equal(sent.filter((t) => /No Daily Activity Memo/.test(t)).length, 1);
});

test('monthly report on the 5th at 9 AM', async () => {
  const { h, sent, at, missionDone } = setup(lv('2026-10-05', '08:59'));
  missionDone('2026-10-05');
  await h.tick();
  assert.equal(sent.length, 0);
  at('2026-10-05', '09:00');
  await h.tick();
  assert.match(sent[0], /Complete the Monthly Report/);
  assert.match(await h.handleMessage('done report', 'panel'), /Marked done: Monthly Report/);
});

test('Online Mission not done by 7 AM: reopen it and remind every 6 hours until it completes', async () => {
  const { h, sent, missions, at } = setup(lv('2026-10-07', '07:00'));
  await h.tick();
  assert.match(sent[0], /Today's Online Mission hasn't run\. I've opened it again/);
  assert.equal(missions.length, 1);
  at('2026-10-07', '12:59'); await h.tick();
  assert.equal(sent.length, 1);
  await h.event({ type: 'mission', date: '2026-10-07', state: 'waiting' });
  at('2026-10-07', '13:00'); await h.tick();
  assert.match(sent[1], /is waiting for the screen to be unlocked/);
  assert.equal(missions.length, 1); // a run is already waiting: don't open a second one
  await h.event({ type: 'mission', date: '2026-10-07', state: 'saved', counts: { readings: 6, videos: 4, liked: 4 } });
  at('2026-10-07', '19:00'); await h.tick();
  assert.equal(sent.filter((t) => /Online Mission/.test(t) && !/No Daily Activity Memo/.test(t)).length, 2);
});

test('auto-complete: today gets Completed the same night', async () => {
  const { h, sent, missionDone } = setup(lv('2026-09-30', '21:00'));
  missionDone('2026-09-30');
  await h.handleMessage('memo street 12', 'signal', 2); // today's memo, so no memo reminder
  await h.tick();
  const jobs = [];
  let j;
  while ((j = h.claimNext())) jobs.push(j);
  const check = jobs.find((x) => x.kind === 'complete-check');
  assert.equal(check.date, '2026-09-30');
  assert.equal(check.completeOnly, true);
  await h.jobResult(check.id, { ok: true, completed: true, state: 'completed', lines: ['Street Preaching'] });
  assert.match(sent.at(-1), /Auto-completed Wed, Sep 30 \(final report for that day\):\n• Street Preaching/);
});

test('auto-complete finds an empty day: ask, and complete it once Anthony fills it in', async () => {
  const { h, sent, at, missionDone } = setup(lv('2026-09-30', '21:00'));
  missionDone('2026-09-30');
  h.settings().chores['unit-activity'] = { enabled: false }; // its 9:15 jobs would queue ahead of the memo
  h.settings().chores['edu-subjects'] = { enabled: false }; // and so would the 9:20 one
  h.settings().chores.records = { enabled: false }; // and the 9:30 one
  await h.tick();
  let j;
  const jobs = [];
  while ((j = h.claimNext())) jobs.push(j);
  const check = jobs.find((x) => x.kind === 'complete-check');
  for (const x of jobs) if (x !== check) await h.jobResult(x.id, { ok: true, state: 'empty', data: { members: [] } });
  await h.jobResult(check.id, { ok: true, state: 'empty' });
  assert.match(sent.at(-1), /nothing on the Daily Activity Memo for Wed, Sep 30 to complete\. Send what you did that day, like: memo 9\/30 street 12/);

  at('2026-09-30', '21:31');
  await h.tick();
  assert.match(sent.at(-1), /Wed, Sep 30 to complete \(reminder\)/);

  await h.handleMessage('memo 9/30 street 5', 'signal', 4);
  const fill = h.claimNext();
  assert.equal(fill.date, '2026-09-30');
  await h.jobResult(fill.id, { ok: true, lines: ['Street Preaching'] });
  const again = h.claimNext();
  assert.equal(again.kind, 'complete-check');
  assert.equal(again.date, '2026-09-30');
});

test("group preaching: the last 3 days are recorded each night", async () => {
  const { h, group, missionDone } = setup(lv('2026-09-30', '21:00'));
  missionDone('2026-09-30');
  await h.handleMessage('memo skip', 'signal', 5);
  await h.tick();
  const jobs = [];
  let j;
  while ((j = h.claimNext())) jobs.push(j);
  const rec = jobs.filter((x) => x.kind === 'group-record');
  assert.deepEqual(rec.map((x) => x.date), ['2026-09-28', '2026-09-29', '2026-09-30']);
  for (const r of rec) {
    await h.jobResult(r.id, { ok: true, data: { members: [{ name: 'Jalyn Preston Dixon', connected: '1', unconnected: '73' }] } });
  }
  assert.deepEqual(group['2026-09-28'].members, [{ name: 'Jalyn Preston Dixon', connected: 1, unconnected: 73 }]);
  assert.equal(Object.values(h.d.chores).find((c) => c.key === 'group').status, 'done');
});

test("unit activity: the Church Activity Record's 7 days are recorded each night at 9:15", async () => {
  const { h, sent, unit, at, missionDone } = setup(lv('2026-10-28', '21:15'));
  missionDone('2026-10-28');
  h.settings().chores.autocomplete = { enabled: false };
  h.settings().chores.group = { enabled: false };
  await h.tick();
  const jobs = [];
  let j;
  while ((j = h.claimNext())) jobs.push(j);
  const rec = jobs.filter((x) => x.kind === 'unit-activity');
  assert.deepEqual(rec.map((x) => x.date), ['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28']);
  const day = { unit: 'Unit 1', members: [
    { name: 'Anthony', me: true, completed: true, activities: [{ cd: 127, name: 'Online Mission' }, { cd: 102, name: 'Street Preaching' }] },
    { name: 'Member B', me: false, completed: false, activities: [] },
  ] };
  // One day fails: told once, and the chore stays open for the retry once every day has answered.
  await h.jobResult(rec[0].id, { ok: false, detail: 'The Church Activity Record showed no members for 2026-10-22.' });
  for (const r of rec.slice(1)) await h.jobResult(r.id, { ok: true, data: day });
  for (const r of rec.slice(1, 3)) await h.jobResult(r.id, { ok: false, detail: 'again' });
  assert.equal(sent.filter((t) => /Record the unit's activities/.test(t)).length, 1);
  const inst = Object.values(h.d.chores).find((c) => c.key === 'unit-activity');
  assert.equal(inst.status, 'open');
  assert.equal(unit['2026-10-22'], undefined);
  assert.deepEqual(unit['2026-10-28'].members[0], { name: 'Anthony', me: true, completed: true,
    activities: [{ cd: 127, name: 'Online Mission' }, { cd: 102, name: 'Street Preaching' }] });
  assert.equal(unit['2026-10-28'].unit, 'Unit 1');

  // The retry 30 minutes later reads the whole week again; all saved closes it.
  at('2026-10-28', '21:46');
  await h.tick();
  const again = [];
  while ((j = h.claimNext())) again.push(j);
  assert.equal(again.filter((x) => x.kind === 'unit-activity').length, 7);
  for (const r of again) await h.jobResult(r.id, { ok: true, data: day });
  assert.equal(inst.status, 'done');
  assert.ok(unit['2026-10-22']);
});

test('Friday 6 PM education status report, in Anthony\'s layout', async () => {
  const { h, sent, missionDone } = setup(lv('2026-10-02', '18:00'));
  missionDone('2026-10-02');
  await h.tick();
  const job = h.claimNext();
  assert.equal(job.kind, 'edu-status');
  await h.jobResult(job.id, { ok: true, data: {
    participation: { goal: '100%', thisMonth: '0.0% (0/8)', lastMonth: '87.5% (7/8)' },
    completion: { goal: '80%', thisMonth: '0.0% (0/8)', lastMonth: '75.0% (6/8)' },
    months: ['26.10', '26.09'],
    members: [
      { name: 'James Edward Dixon', course: 'Evangelist II', stage: '12', current: 'x', previous: 'full' },
      { name: 'Enrique Barragan', course: 'Waiting for Enrollment', stage: '-', current: null, previous: null },
    ],
  } });
  assert.equal(sent.at(-1), [
    '[My Memo] Education status for all members (Fri, Oct 2)',
    'Education participation rate: goal 100% · this month 0.0% (0/8) · last month 87.5% (7/8)',
    'Course completion rate: goal 80% · this month 0.0% (0/8) · last month 75.0% (6/8)',
    '',
    'Name — Course, Stage — 26.10 / 26.09',
    'James Edward Dixon — Evangelist II, 12 — ✗ / ●',
    'Enrique Barragan — Waiting for Enrollment — – / –',
    '',
    '● completed · ◐ took part · ✗ did not take part',
  ].join('\n'));
});

test('a scheduled job that fails is reported, then retried every 30 minutes', async () => {
  const { h, sent, at, missionDone } = setup(lv('2026-10-02', '18:00'));
  missionDone('2026-10-02');
  await h.tick();
  const job = h.claimNext();
  await h.jobResult(job.id, { ok: false, detail: 'the page did not load' });
  assert.match(sent.at(-1), /Education status report for Fri, Oct 2 didn't work: the page did not load\. I'll try again in 30 minutes/);
  at('2026-10-02', '18:31');
  await h.tick();
  assert.match(sent.at(-1), /Still trying: Education status/);
  const retry = h.claimNext();
  assert.equal(retry.kind, 'edu-status');
  assert.notEqual(retry.id, job.id);
});

test('Settings: switch off, move, archive, and add your own reminder', async () => {
  const { h, sent, at, missionDone } = setup(lv('2026-10-03', '20:00'));
  missionDone('2026-10-03');
  const st = h.publicSettings();
  assert.equal(st.quiet.last, '23:30');
  assert.equal(st.quiet.first, '06:30');
  assert.deepEqual(st.defaultTools, ['Bible']);
  const chores = st.chores.map((c) => ({ ...c }));
  const find = (k) => chores.find((c) => c.key === k);
  find('activity-record').enabled = false;             // off
  find('sabbath-school').at = '20:30';                  // earlier
  find('worship').text = 'Worship attendance tonight, please.';
  find('monthly').archived = true;                      // put away
  chores.push({ key: '', label: 'Call Bro. Kim', text: 'Call Bro. Kim about Tuesday.', every: [6], at: '20:15', repeatMin: 0, enabled: true, archived: false });
  const saved = h.saveSettings({ chores, quiet: { last: '22:00', first: '07:00' }, defaultTools: ['Bible', 'Preaching Brochure'] });
  assert.equal(saved.ok, true, JSON.stringify(saved.errors));
  assert.equal(h.quietHours(), '22:01-07:00');
  assert.deepEqual(h.defaultTools(), ['Bible', 'Preaching Brochure']);

  at('2026-10-03', '20:15'); await h.tick();
  assert.equal(sent.at(-1), '[My Memo] Call Bro. Kim about Tuesday. (Reply "done" when it is entered, or "stop".)');
  at('2026-10-03', '20:30'); await h.tick();
  assert.match(sent.at(-1), /Sabbath School attendance/);
  at('2026-10-03', '21:00'); await h.tick();
  assert.match(sent.at(-1), /Worship attendance tonight, please\./);
  assert.equal(sent.filter((t) => /Church Activity Record/.test(t)).length, 0);
  at('2026-10-03', '21:30'); await h.tick();
  assert.equal(sent.filter((t) => /Call Bro\. Kim/.test(t)).length, 1); // remind once: no repeats
  assert.match(await h.handleMessage('done kim', 'panel'), /Marked done: Call Bro\. Kim/);
});

test('Settings refuses mistakes and changes nothing', () => {
  const { h } = setup(lv('2026-10-03', '12:00'));
  const chores = h.publicSettings().chores.map((c) => ({ ...c }));
  chores.find((c) => c.key === 'memo').at = '9pm';
  chores.push({ label: '', text: 'x', every: [], at: '21:00', repeatMin: 5, enabled: true });
  const r = h.saveSettings({ chores, defaultTools: ['Bible', 'Magic'] });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' | '), /the time must look like 21:00/);
  assert.match(r.errors.join(' | '), /pick at least one day/);
  assert.match(r.errors.join(' | '), /not a My Memo tool/);
  assert.equal(h.choreDef('memo').at, '21:00');
});

test('switching a reminder off in Settings stops its repeats', async () => {
  const { h, sent, at, missionDone } = setup(lv('2026-10-03', '21:00'));
  missionDone('2026-10-03');
  await h.tick();
  const chores = h.publicSettings().chores.map((c) => (c.key === 'sabbath-school' ? { ...c, enabled: false } : c));
  assert.equal(h.saveSettings({ chores }).ok, true);
  at('2026-10-03', '21:31'); await h.tick();
  assert.doesNotMatch(sent.at(-1), /Sabbath School/);
});

test('saving Settings unchanged stores nothing', () => {
  const { h } = setup(lv('2026-10-03', '12:00'));
  assert.equal(h.saveSettings({ chores: h.publicSettings().chores }).ok, true);
  assert.deepEqual(h.d.settings.chores, {});
  assert.deepEqual(h.d.settings.custom, []);
});

test('auto-submit: the job carries the day\'s Online Mission and the Street Preaching check', async () => {
  const { h, missionDone } = setup(lv('2026-10-07', '21:00'));
  missionDone('2026-10-05');
  missionDone('2026-10-07');
  h.d.filled['2026-10-07'] = true;
  await h.tick();
  let j;
  const jobs = [];
  while ((j = h.claimNext())) jobs.push(j);
  const check = jobs.find((x) => x.kind === 'complete-check' && x.date === '2026-10-05');
  assert.equal(check.catchUp, true);
  assert.equal(check.autoStreet, true);
  assert.deepEqual(check.online, { youtube: true, like: true, web: true });
  await h.jobResult(check.id, { ok: true, completed: true, state: 'completed', lines: ['Street Preaching', 'Online Mission (watched a video)'] });
  assert.equal(h.d.filled['2026-10-05'], true);
  assert.equal(jobs.find((x) => x.kind === 'complete-check').date, '2026-10-07'); // today comes first
});

test('auto-submit: a closed empty day is reported once and its reminders stop', async () => {
  const { h, sent, missionDone } = setup(lv('2026-10-07', '21:00'));
  missionDone('2026-10-07');
  h.d.filled['2026-10-07'] = true;
  await h.tick();
  let j;
  const jobs = [];
  while ((j = h.claimNext())) jobs.push(j);
  const check = jobs.find((x) => x.kind === 'complete-check');
  const old = jobs.find((x) => x.kind === 'complete-check' && x.date === '2026-10-05');
  assert.equal(old.online, null); // no Online Mission recorded for Oct 5
  const before = sent.length;
  await h.jobResult(old.id, { ok: true, state: 'closed' }); // a catch-up day: logged, never a message
  assert.equal(sent.length, before);
  await h.jobResult(check.id, { ok: true, state: 'closed' });
  assert.match(sent.at(-1), /Wed, Oct 7 could not be submitted: My Memo has closed that day/);
  assert.equal(h.d.skipped['2026-10-07'], true);
  assert.equal(h.chores()['2026-10-07:autocomplete'].status, 'done');
});

test('after the update, days that were waiting for a message are tried again by themselves', async () => {
  const { h } = setup(lv('2026-10-08', '12:00'));
  h.d.chores['2026-10-06:autocomplete'] = { key: 'autocomplete', date: '2026-10-06', status: 'open', subject: '2026-10-04', waiting: 'memo', lastAt: lv('2026-10-08', '11:50').toISOString(), count: 3 };
  await h.tick();
  const job = h.claimNext();
  assert.equal(job.kind, 'complete-check');
  assert.equal(job.date, '2026-10-04');
  assert.equal(h.d.chores['2026-10-06:autocomplete'].waiting, undefined);
});

// Anthony's standing week (2026-10-18). Oct 13, 2026 is a Tuesday; Oct 16 a Friday; Oct 18 a Sunday.

test('standing week: today is completed the same night, open older days are caught up', async () => {
  const { h, sent, missionDone } = setup(lv('2026-10-15', '21:00'));
  missionDone('2026-10-15');
  h.d.filled['2026-10-15'] = true;
  await h.tick();
  let j;
  const jobs = [];
  while ((j = h.claimNext())) jobs.push(j);
  const all = jobs.filter((x) => x.kind === 'complete-check');
  // Today first, then the rest of the Church Activity Record's week, oldest first.
  assert.deepEqual(all.map((x) => [x.date, x.complete, !!x.catchUp]),
    [['2026-10-15', true, false], ...['09', '10', '11', '12', '13', '14'].map((d) => [`2026-10-${d}`, true, true])]);
  const days = [all[0], ...all.slice(-2)];
  // Tuesday: Group Education and WM Gathering under the education box, and Weekly Worship.
  assert.deepEqual(days[1].routine, { eduCode: 204, edu: { meeting: 'Group Education', other: 'WM Gathering' }, worship: 301 });
  // Wednesday: both education answers, no worship. Thursday the same.
  assert.deepEqual(days[2].routine, { eduCode: 204, edu: { meeting: 'Group Education', other: 'WM Gathering' }, worship: null });
  assert.equal(days.every((x) => x.autoStreet), true);

  // A catch-up day comes back empty or already done: no question to Anthony.
  const before = sent.length;
  await h.jobResult(days[1].id, { ok: true, state: 'empty' });
  await h.jobResult(days[2].id, { ok: true, completed: true, state: 'already', lines: [] });
  assert.equal(sent.length, before);
  assert.equal(h.d.filled['2026-10-14'], true);
  await h.jobResult(days[0].id, { ok: true, completed: true, state: 'completed', lines: ['Online Mission'] });
  assert.match(sent.at(-1), /Auto-completed Thu, Oct 15/);
  assert.equal(h.chores()['2026-10-15:autocomplete'].status, 'done');
});

test('standing week: Friday WM Gathering and worship, Saturday Group Education and worship, Sunday nothing', () => {
  const { h } = setup(lv('2026-10-18', '12:00'));
  assert.deepEqual(h.routineFor('2026-10-16'), { eduCode: 204, edu: { other: 'WM Gathering' }, worship: 301 });
  assert.deepEqual(h.routineFor('2026-10-17'), { eduCode: 204, edu: { meeting: 'Group Education' }, worship: 301 });
  assert.deepEqual(h.routineFor('2026-10-18'), { eduCode: 204, edu: null, worship: null });
  assert.deepEqual(h.routineFor('2026-10-12'), { eduCode: 204, edu: { other: 'WM Gathering' }, worship: null });
});

test('Online Mission counts when its items were done even though the attendance save failed', async () => {
  const { h } = setup(lv('2026-10-18', '21:00'));
  h.d.missions['2026-10-16'] = { state: 'stopped', counts: { readings: 0, videos: 0, liked: 0 }, detail: 'Refresh did not move past item 1' };
  h.history.add({ date: '2026-10-16', n: 1, kind: 'video', title: 'v', url: 'https://www.youtube.com/watch?v=abcdefg', source: 'cloud', result: 'Like skipped (cloud)' });
  h.history.add({ date: '2026-10-16', n: 2, kind: 'reading', title: 'r', url: 'https://example.org/a', source: 'cloud' });
  assert.equal(h.onlineDone('2026-10-16'), true);
  assert.equal(h.onlineDone('2026-10-15'), false);
  h.d.filled['2026-10-18'] = true;
  h.d.missions['2026-10-18'] = { state: 'saved', counts: null };
  await h.tick();
  let j;
  const jobs = [];
  while ((j = h.claimNext())) jobs.push(j);
  const check = jobs.find((x) => x.kind === 'complete-check' && x.date === '2026-10-16');
  assert.deepEqual(check.online, { youtube: true, like: false, web: true });
});

// Preaching entered after a day was completed (2026-10-27: Oct 18, 19 and 21 had preaching, the
// memos did not): every memo opens through the Church Activity Record, so the catch-up adds it.
test('catch-up: Street Preaching added to a completed day is reported; a reported day is told once', async () => {
  const { h, sent, missionDone } = setup(lv('2026-10-22', '21:00'));
  missionDone('2026-10-22');
  h.d.filled['2026-10-22'] = true;
  await h.tick();
  let j;
  const jobs = [];
  while ((j = h.claimNext())) jobs.push(j);
  const day = (d) => jobs.find((x) => x.kind === 'complete-check' && x.date === d);
  assert.equal(day('2026-10-16').catchUp, true); // 6 days back is still checked

  let before = sent.length;
  await h.jobResult(day('2026-10-21').id, { ok: true, completed: true, state: 'completed', added: [102], preached: 30, viaRecord: true,
    lines: ['Online Mission (viewed web content)', 'Street Preaching', 'Education for Title/Position Holders'] });
  assert.equal(sent.length, before + 1);
  assert.match(sent.at(-1), /Added Street Preaching \(My Memo now shows 30 preaching that day\) to Wed, Oct 21 and completed it/);
  assert.match(sent.at(-1), /• Street Preaching/);
  assert.equal(h.d.filled['2026-10-21'], true);

  before = sent.length;
  await h.jobResult(day('2026-10-19').id, { ok: true, completed: true, state: 'reported', preached: 12, viaRecord: true, lines: [] });
  assert.equal(sent.length, before + 1);
  assert.match(sent.at(-1), /12 preaching on Mon, Oct 19.*report for it is already in/);
  await h.jobResult(day('2026-10-19').id, { ok: true, completed: true, state: 'reported', preached: 12, viaRecord: true, lines: [] });
  assert.equal(sent.length, before + 1); // only once

  before = sent.length;
  await h.jobResult(day('2026-10-20').id, { ok: false, viaRecord: true, detail: "I couldn't find your own row on the Church Activity Record for Tue, Oct 20." });
  assert.match(sent.at(-1), /Checking Tue, Oct 20 through the Church Activity Record didn't work: I couldn't find your own row/);
  await h.jobResult(day('2026-10-17').id, { ok: false, viaRecord: true, detail: 'no answer' });
  await h.jobResult(day('2026-10-18').id, { ok: true, completed: true, state: 'already', lines: [] });
  await h.jobResult(day('2026-10-16').id, { ok: true, completed: true, state: 'completed', added: ['online'], lines: ['Online Mission'] });
  assert.equal(sent.length, before + 1); // one failure message a night; ordinary days stay quiet
});

// Sermon evaluations (2026-10-27): read at 8:50 PM from Search for preaching evaluation, kept on
// the Mac beyond My Memo's one month, and ticked on the memo of each day Anthony presented or evaluated.
test('evaluations: recorded at 8:50 PM, kept, and the memo jobs carry the sermon evaluation', async () => {
  const { h, sent, evals, missionDone } = setup(lv('2026-10-22', '20:50'));
  noAutoSubmit(h);
  await h.tick();
  const job = h.claimNext();
  assert.equal(job.kind, 'eval-record');
  const rows = [
    { date: '2026-10-20', role: 'presenter', presenter: 'A * thony Lovelace', evaluator: 'R * drigo Avalos', subject: '12 The Passover' },
    { date: '2026-10-18', role: 'evaluator', presenter: 'J * lyn Dixon', evaluator: 'A * thony Lovelace', subject: '3 Sabbath Day' },
    { date: 'bad', role: 'presenter' },
  ];
  await h.jobResult(job.id, { ok: true, data: { rows } });
  await h.jobResult(job.id, { ok: true, data: { rows: rows.slice(0, 1) } }); // seen again: kept once
  assert.deepEqual(evals.rows.map((x) => [x.date, x.role]), [['2026-10-20', 'presenter'], ['2026-10-18', 'evaluator']]);
  assert.equal(h.chores()['2026-10-22:evals'].status, 'done');

  // The 9 PM submit: today and the 6 days before, each with sermonEval when that day had one.
  h.settings().chores.autocomplete = { enabled: true };
  missionDone('2026-10-22');
  h.d.filled['2026-10-22'] = true;
  h.now = () => lv('2026-10-22', '21:00');
  await h.tick();
  let j;
  const jobs = [];
  while ((j = h.claimNext())) jobs.push(j);
  const day = (d) => jobs.find((x) => x.kind === 'complete-check' && x.date === d);
  assert.equal(day('2026-10-20').sermonEval, true);
  assert.equal(day('2026-10-18').sermonEval, true);
  assert.equal(day('2026-10-19').sermonEval, false);

  // Added to a completed day: Anthony hears about it.
  const before = sent.length;
  await h.jobResult(day('2026-10-20').id, { ok: true, completed: true, state: 'completed', added: ['sermonEval'], viaRecord: true,
    lines: ['Online Mission', 'Education for Title/Position Holders', 'Sermon preaching evaluation'] });
  assert.equal(sent.length, before + 1);
  assert.match(sent.at(-1), /Added sermon preaching evaluation to Tue, Oct 20 and completed it/);
});

test('an Online Mission left unfinished stops reminding once its day is over', async () => {
  const { h, sent, missions, at, missionDone } = setup(lv('2026-10-07', '07:00'));
  await h.tick();
  await h.event({ type: 'mission', date: '2026-10-07', state: 'started' });
  const id = '2026-10-07:mission';
  assert.equal(h.chores()[id].status, 'open');
  at('2026-10-07', '13:00');
  await h.tick();
  assert.ok(sent.some((t) => /Online Mission started but hasn't finished/.test(t))); // same day: still reminds

  missionDone('2026-10-08');
  at('2026-10-08', '07:00');
  const before = sent.length;
  const launches = missions.length;
  await h.tick();
  at('2026-10-08', '13:30');
  await h.tick();
  assert.equal(h.chores()[id].status, 'stopped');
  assert.equal(sent.slice(before).filter((t) => /Online Mission/.test(t)).length, 0);
  assert.equal(missions.length, launches);
});
