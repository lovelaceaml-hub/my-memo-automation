'use strict';

const test = require('node:test');
const assert = require('node:assert');
const G = require('../lib/groupstatus.js');
const Goals = require('../lib/groupgoals.js');

const roster = [
  { full: 'Amy Marie Stone', name: 'Amy Stone' },
  { full: 'Ben Carter', name: 'Ben Carter' },
  { full: 'Chris Lee', name: 'Chris Lee' },
  { full: 'Chris Young', name: 'Chris Young' },
  { full: 'Dana Toutoulos', name: 'Dana Toutoulos' },
];

test('Zoom names find their member', () => {
  const who = (n) => (G.matchMember(n, roster) || {}).name || null;
  assert.equal(who('B. Ben Carter | Las Vegas'), 'Ben Carter');
  assert.equal(who('Amy Stone, Reno'), 'Amy Stone');
  assert.equal(who('Dana Toutoulis'), 'Dana Toutoulos'); // misspelled last name
  assert.equal(who('Ben'), 'Ben Carter'); // one word, one member
  assert.equal(who('Chris'), null); // one word, two members
  assert.equal(who('Zoom user'), null);
  assert.equal(who('Ben Stone'), null);
});

test('masked My Memo names find their member', () => {
  assert.equal(G.matchMasked('A * y Marie Stone', roster).name, 'Amy Stone');
  assert.equal(G.matchMasked('Z * ed Stone', roster), null);
});

test('Zoom CSV with quotes and CRLF', () => {
  const rows = G.parseCsv('Name,Join Time,Duration (minutes)\r\n"Stone, Amy",x,12\r\nBen,y,\r\n');
  assert.deepEqual(rows.map((r) => [r.Name, r['Duration (minutes)']]), [['Stone, Amy', '12'], ['Ben', '']]);
});

// Oct 25, 2026 is a Sunday.
const build = () => G.buildStatus({
  today: '2026-11-01',
  groupDays: {
    '2026-10-26': { members: [{ name: 'Amy Marie Stone', connected: 1, unconnected: 4 }, { name: 'Ben Carter', connected: 0, unconnected: 0 }] },
    '2026-10-27': { members: [{ name: 'Amy Marie Stone', connected: 0, unconnected: 2 }, { name: 'Ben Carter', connected: 0, unconnected: 0 }] },
  },
  unitDays: {
    '2026-10-26': { members: [{ name: 'Amy Marie Stone', completed: true, activities: [{ name: 'Online Mission' }] }, { name: 'Ben Carter', completed: false, activities: [] }] },
    '2026-10-27': { members: [{ name: 'Amy Marie Stone', completed: true, activities: [] }, { name: 'Ben Carter', completed: false, activities: [] }] },
  },
  prayer: [
    { date: '2026-10-26', name: 'Amy Stone', minutes: 3 },
    { date: '2026-10-26', name: 'Amy Stone', minutes: 4 }, // rejoined: 7 in all
    { date: '2026-10-26', name: 'Ben', minutes: 2 }, // under 5 minutes
    { date: '2026-10-26', name: 'Gia Moss', minutes: 30 }, // a person outside the group
  ],
  evals: [{ date: '2026-10-27', role: 'evaluator', presenter: 'A * y Marie Stone', evaluator: 'B * n Carter', subject: '2-7 A subject' }],
  education: { members: [{ name: 'Ben Carter', course: 'Step 5', stage: '-', current: 'half', previous: 'x' }, { name: 'Gia Moss', course: 'Step 1' }] },
  extras: ['Gia Rowe', 'Ben Carter'],
});

test('subjects and the nightly records reach the status under the short names', () => {
  const row = { code: '1-1', name: 'A subject', listenedBefore: null, listenedAfter: '2026-01-02', evaluated: null, canEvaluate: true };
  const s = G.buildStatus({
    groupDays: { '2026-10-26': { members: [{ name: 'Amy Marie Stone', connected: 0, unconnected: 0 }] } }, today: '2026-10-27',
    subjects: { at: 'T', members: [{ name: 'Amy Marie Stone', course: 'Member', stage: '5', enrolled: true, ea: [row], pa: [] }, { name: 'Ben Carter', course: 'Disenrolled', enrolled: false, ea: [], pa: [] }] },
    records: {
      attendance: { '2026-10-20|3': { date: '2026-10-20', service: 'Evening', months: ['26-10'], members: [{ name: 'Amy Marie Stone', onsite: true }] } },
      school: { '2026-10-24': { members: [{ name: 'Amy Marie Stone', attended: true }] } },
      goals: { '2026-10-26': { participation: { goal: '100%' }, members: [{ name: 'Amy Marie Stone', course: 'Member', stage: '5', current: 'half', previous: 'x' }] } },
      updates: [{ title: 'Notice', date: '2026.10.20' }],
    },
  });
  const short = s.roster[0].name;
  assert.equal(s.subjects[0].name, short);
  assert.equal(s.subjects[0].ea[0].code, '1-1');
  assert.equal(s.subjects[1].enrolled, false);
  assert.equal(s.records.attendance[0].members[0].name, short);
  assert.equal(s.records.school[0].date, '2026-10-24');
  assert.equal(s.records.updates[0].title, 'Notice');
  // With no Friday report yet, the Education card uses the nightly goals read.
  assert.equal(s.education[0].course, 'Member');
});

const W = '2026-10-25';
const cellsOf = (result) => Object.fromEntries(result.members.map((m) => [m.name, m]));

test('the default goals give each member their numbers and who needs follow-up', () => {
  const s = build();
  assert.deepEqual(s.roster.map((m) => [m.name, m.inMyMemo]), [['Amy Stone', true], ['Ben Carter', true], ['Gia Rowe', false]]);
  const m = cellsOf(Goals.evaluate(s, null, W, '2026-11-01'));
  assert.equal(m['Amy Stone'].cells.preaching.value, 7);
  assert.equal(m['Amy Stone'].cells.memos.value, 2);
  assert.equal(m['Amy Stone'].cells.prayer.value, 1);
  assert.equal(m['Amy Stone'].cells.evaluations.value, 1);
  assert.deepEqual(m['Amy Stone'].followUp, []);
  assert.deepEqual(m['Ben Carter'].followUp, ['Preaching 0 of 1', 'Daily memos 0 of 2 days']);
  assert.equal(m['Gia Rowe'].cells.preaching.value, null); // not in My Memo: unknown, not zero
  assert.equal(m['Gia Rowe'].cells.prayer.value, null); // never joined a gathering: blank, not zero
  assert.deepEqual(m['Gia Rowe'].followUp, []);
  assert.deepEqual(s.zoom, [{ date: '2026-10-26', name: 'Gia Moss', minutes: 30 }]);
  assert.deepEqual(s.education.map((r) => r.name), ['Ben Carter']);
  assert.equal(s.evaluations[0].presenter, 'Amy Stone');
});

test('a new activity, a hand-entered category and a personal goal all work like the built-in ones', () => {
  const s = build();
  assert.ok(Goals.sources(s).some((x) => x.id === 'activity:Online Mission'));
  const config = {
    categories: [
      { id: 'om', name: 'Online Mission', source: 'activity:Online Mission', goalType: 'count', goal: 2, followUp: true },
      { id: 'visits', name: 'Visits', source: 'manual', goalType: 'count', goal: 3, groupGoal: 5, followUp: true, overrides: { 'Ben Carter': 1 } },
    ],
    entries: { [W]: { visits: { 'Amy Stone': 4, 'Ben Carter': 1 } } },
  };
  const r = Goals.evaluate(s, config, W, '2026-11-01');
  const m = cellsOf(r);
  assert.equal(m['Amy Stone'].cells.om.value, 1);
  assert.deepEqual(m['Amy Stone'].followUp, ['Online Mission 1 of 2']);
  assert.equal(m['Ben Carter'].cells.visits.state, 'met'); // his own goal is 1
  assert.equal(m['Gia Rowe'].cells.visits.state, 'blank'); // nothing entered: no flag
  assert.equal(r.groups[1].total, 5);
  assert.equal(r.groups[1].groupState, 'met');
});

test('a week in progress is behind, never missed, and hidden categories and people drop out', () => {
  const s = build();
  const live = cellsOf(Goals.evaluate(s, null, W, '2026-10-27'));
  assert.equal(live['Ben Carter'].cells.preaching.state, 'behind');
  assert.deepEqual(live['Ben Carter'].followUp, []);
  const config = Goals.normalize(null);
  config.categories.find((c) => c.id === 'prayer').hidden = true;
  config.hiddenMembers = ['Gia Rowe'];
  const r = Goals.evaluate(s, config, W, '2026-11-01');
  assert.equal(r.cats.some((c) => c.id === 'prayer'), false);
  assert.equal(r.members.some((m) => m.name === 'Gia Rowe'), false);
});

test('linking a Zoom name counts its minutes, on the page and in the nightly build', () => {
  const config = { aliases: { 'Gia Moss': 'Gia Rowe' } };
  const onPage = cellsOf(Goals.evaluate(build(), config, W, '2026-11-01'));
  assert.equal(onPage['Gia Rowe'].cells.prayer.value, 1);
  const built = G.buildStatus({
    today: '2026-11-01', extras: ['Gia Rowe'], aliases: config.aliases,
    prayer: [{ date: '2026-10-26', name: 'Gia Moss', minutes: 30 }],
  });
  assert.deepEqual(built.zoom, []);
  assert.equal(built.daily.find((d) => d.name === 'Gia Rowe').prayer, 'Attended');
});

// Gia joined a gathering the week before, so missing this week's counts.
const joinedEarlier = () => {
  const s = build();
  s.daily.push({ date: '2026-10-20', name: 'Gia Rowe', prayer: 'Attended', prayerMinutes: 9 });
  return s;
};

test('prayer counts only people who have joined a gathering', () => {
  const r = Goals.evaluate(joinedEarlier(), null, W, '2026-11-01');
  const m = cellsOf(r);
  assert.deepEqual(m['Gia Rowe'].followUp, ['Prayer gatherings 0 of 1 days']);
  assert.equal(m['Ben Carter'].cells.prayer.value, null);
  const prayer = r.groups.find((g) => g.cat.id === 'prayer');
  assert.deepEqual([prayer.total, prayer.possible], [1, 2]); // Amy and Gia, not Ben
});

test('units total on their own, and someone inactive is not held to a goal', () => {
  const config = {
    units: [{ id: 'u1', name: 'Unit 1', leader: 'Amy Stone' }, { id: 'u2', name: 'Unit 2', leader: 'Gia Rowe' }],
    people: { 'Amy Stone': { status: 'established', unit: 'u1' }, 'Ben Carter': { status: 'inactive', unit: 'u1' }, 'Gia Rowe': { status: 'new', unit: 'u2' } },
  };
  const r = Goals.evaluate(joinedEarlier(), config, W, '2026-11-01');
  const m = cellsOf(r);
  assert.deepEqual(m['Ben Carter'].followUp, []);
  assert.equal(m['Ben Carter'].cells.preaching.state, 'none');
  assert.equal(m['Ben Carter'].cells.preaching.value, 0); // the number stays visible
  assert.equal(m['Gia Rowe'].status, 'new');
  assert.deepEqual(m['Gia Rowe'].followUp, ['Prayer gatherings 0 of 1 days']); // new members are still followed up
  const memos = (g) => g.find((x) => x.cat.id === 'memos');
  assert.equal(memos(r.groups).possible, 2); // Ben's days are out of the group total
  assert.equal(memos(r.units[0].groups).total, 2);
  assert.equal(r.units[0].members.length, 2);
  assert.equal(r.units[1].members.length, 1);
  const text = G.weeklySummary(joinedEarlier(), W, config);
  assert.match(text, /Unit 2\nGia Rowe \(new\): Prayer gatherings 0 of 1 days/);
  assert.doesNotMatch(text, /inactive/i);
  assert.doesNotMatch(text, /Ben Carter/);
  assert.deepEqual(r.members.map((x) => x.status), ['established', 'new', 'inactive']); // new members and then inactive ones come last
});

test('the Sunday text', () => {
  const text = G.weeklySummary(build(), W);
  assert.match(text, /Preaching: 7 \(1 of 2 members at goal\)/);
  assert.match(text, /Daily memos: 2 of 4 \(1 of 2 members at goal\)/);
  assert.match(text, /Prayer gatherings: 1 of 1 \(1 of 1 members at goal\)/);
  assert.match(text, /Ben Carter: Preaching 0 of 1/);
  assert.equal(G.weeklySummary(build(), '2020-01-05'), null);
});

test('publish makes the branch once and skips files that did not change', async () => {
  const calls = [];
  const same = Buffer.from('[1]').toString('base64');
  const fetch = async (url, o) => {
    const route = url.replace('https://api.github.com/repos/o/r', '');
    calls.push(`${o.method} ${route.split('?')[0]}`);
    const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (route === '/git/ref/heads/gs') return json({}, 404);
    if (route === '') return json({ default_branch: 'main' });
    if (route === '/git/ref/heads/main') return json({ object: { sha: 'abc' } });
    if (o.method === 'POST') return json({});
    if (o.method === 'PUT') return json({});
    if (route.startsWith('/contents/status/a.json')) return json({ sha: 's', content: same });
    return json({}, 404);
  };
  const changed = await G.publish({ repo: 'o/r', branch: 'gs', files: { 'a.json': '[1]', 'b.json': '[2]' }, token: 't', fetch });
  assert.equal(changed, 1);
  assert.ok(calls.includes('POST /git/refs'));
  assert.ok(calls.includes('PUT /contents/status/b.json'));
  assert.ok(!calls.includes('PUT /contents/status/a.json'));
});

function stepper(at, goalsDown = false) {
  const clock = { now: new Date(at) };
  const sent = [];
  let pushes = 0;
  const state = {};
  const gs = new G.GroupStatus({
    config: { repo: 'o/r', branch: 'gs', exportAt: '21:45', summaryDay: 0, summaryAt: '18:00' },
    helper: {
      config: { timezone: 'America/Los_Angeles' }, now: () => clock.now,
      today: () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(clock.now),
      quiet: () => false, say: async (t) => { sent.push(t); },
    },
    readStores: () => ({ groupDays: { '2026-11-02': { members: [{ name: 'Amy Stone', connected: 0, unconnected: 3 }] } } }),
    readPrayer: () => { throw new Error('Drive asleep'); },
    getToken: () => 't',
    getGoals: async () => { if (goalsDown) throw new Error('offline'); return { categories: [{ id: 'p', name: 'Preaching', source: 'preaching', goalType: 'count', goal: 9, followUp: true }] }; },
    stateStore: { read: () => state, write: () => {} },
    publish: async () => { pushes++; return 1; },
  });
  return { gs, clock, sent, pushes: () => pushes };
}

test('publishes once a night after its time; a sleeping Drive does not stop it', async () => {
  const { gs, clock, pushes } = stepper('2026-11-02T20:00:00-08:00');
  await gs.step();
  assert.equal(pushes(), 0);
  clock.now = new Date('2026-11-02T21:45:00-08:00');
  await gs.step();
  await gs.step();
  assert.equal(pushes(), 1);
});

test('the summary goes out once, on Sunday evening, and never for weeks before it was switched on', async () => {
  const { gs, clock, sent } = stepper('2026-11-02T12:00:00-08:00'); // Monday: first run
  await gs.step();
  assert.equal(sent.length, 0);
  clock.now = new Date('2026-11-08T17:00:00-08:00'); // Sunday, before its time
  await gs.step();
  assert.equal(sent.length, 0);
  clock.now = new Date('2026-11-08T18:00:00-08:00');
  await gs.step();
  await gs.step();
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Nov 1 to Sat, Nov 7/);
});

test('the Sunday text follows the goals from the page, and the last copy if GitHub is down', async () => {
  const { gs } = stepper('2026-11-08T18:00:00-08:00');
  assert.equal((await gs.refreshGoals()).categories[0].goal, 9);
  const down = stepper('2026-11-08T18:00:00-08:00', true);
  assert.equal(await down.gs.refreshGoals(), null); // no copy yet: the defaults apply
});

test('Bible studies and members educated reach the daily rows, educated names shortened', () => {
  const s = G.buildStatus({
    today: '2026-10-27',
    groupDays: { '2026-10-26': { members: [{ name: 'Amy Marie Stone', connected: 0, unconnected: 0 }, { name: 'Ben Carter', connected: 0, unconnected: 0 }] } },
    unitDays: { '2026-10-26': { members: [
      { name: 'Amy Marie Stone', completed: true, activities: [], studies: [{ contact: 'Nick', kind: 'Basic Truth', subjects: ['(E·A) 1-1 A subject'] }], educated: [{ name: 'Ben Carter', subjects: ['(P·A) 2-3 Another'] }] },
      { name: 'Ben Carter', completed: true, activities: [], studies: [], educated: [] },
    ] } },
  });
  const amy = s.daily.find((d) => d.date === '2026-10-26' && d.name === 'Amy Stone');
  assert.equal(amy.studies[0].contact, 'Nick');
  assert.equal(amy.educated[0].name, 'Ben Carter');
  const ben = s.daily.find((d) => d.date === '2026-10-26' && d.name === 'Ben Carter');
  assert.equal(ben.studies, undefined);
});
