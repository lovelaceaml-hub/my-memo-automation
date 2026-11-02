'use strict';

const test = require('node:test');
const assert = require('node:assert');
const G = require('../lib/groupstatus.js');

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

test('week rows add up and say who needs follow-up', () => {
  const s = build();
  assert.deepEqual(s.roster.map((m) => [m.name, m.inMyMemo]), [['Amy Stone', true], ['Ben Carter', true], ['Gia Rowe', false]]);
  const week = Object.fromEntries(s.weekly.filter((r) => r.week === '2026-10-25').map((r) => [r.name, r]));
  assert.equal(week['Amy Stone'].preaching, 7);
  assert.equal(week['Amy Stone'].memosDone, 2);
  assert.equal(week['Amy Stone'].prayerAttended, 1);
  assert.equal(week['Amy Stone'].evaluations, 1);
  assert.equal(week['Amy Stone'].followUp, '');
  assert.equal(week['Ben Carter'].followUp, 'no preaching, memos 0 of 2, prayer 0 of 1');
  assert.equal(week['Gia Rowe'].preaching, null); // not in My Memo: unknown, not zero
  assert.equal(week['Gia Rowe'].followUp, 'prayer 0 of 1');
  assert.equal(week['Amy Stone'].complete, true);
  assert.deepEqual(s.unmatched, ['Gia Moss']);
  assert.deepEqual(s.education.map((r) => r.name), ['Ben Carter']);
  assert.equal(s.evaluations[0].presenter, 'Amy Stone');
});

test('the Sunday text', () => {
  const text = G.weeklySummary(build(), '2026-10-25');
  assert.match(text, /Preaching: 7 \(1 of 2 members\)/);
  assert.match(text, /Memos completed: 2 of 4/);
  assert.match(text, /Prayer attendance: 1 of 3/);
  assert.match(text, /Ben Carter: no preaching/);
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

function stepper(at) {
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
    stateStore: { read: () => state, write: () => {} },
    publish: async () => { pushes++; return 4; },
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
