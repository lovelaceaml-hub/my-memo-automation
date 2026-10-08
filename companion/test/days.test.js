'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Helper } = require('../lib/core.js');
const { Store } = require('../lib/store.js');
const { parseMessage, splitDays } = require('../lib/parse.js');
const A = require('../../extension/shared/activities.js');

const today = '2026-09-30';
// Anthony's message of 2026-09-30, word for word (typos included).
const ANTHONY = `memo 

9/25 acquiantance, 1 30m
9/8 acquaintance, 1 40m
9/1 street 12
9/2 street 33
9/3 street 18
9/7 street 17
9/8 steet 11
9/9 street, 40
9/10 street, 13
9/23 acquaintance, 1 60m`;

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-days-'));
  const sent = [];
  let i = 0;
  const h = new Helper({
    store: new Store(path.join(dir, 'state.json')),
    send: async (t) => { sent.push(t); return true; },
    config: { timezone: 'America/Los_Angeles', reminderTime: '21:00', defaultTools: ['Bible'] },
    now: () => new Date('2026-09-30T22:30:00Z'),
    random: () => [0.2, 0.7, 0.4][i++ % 3],
  });
  h.d.missions['2026-09-30'] = { state: 'saved', counts: null }; // keep the 7 AM mission watch quiet
  return { h, sent };
}

test('small typos still find the activity', () => {
  assert.equal(A.match('steet').hit.cd, 102);
  assert.equal(A.match('acquiantance').hit.cd, 105);
  assert.equal(A.match('door to dor').hit.cd, 101);
  assert.deepEqual(A.match('xyz'), {});
});

test('a plain number after a preaching type is a head count', () => {
  const r = parseMessage('memo street 12', { today });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.preaching.records, [{ type: 102, tools: null, place: null, groups: [{ count: 12, gender: null, age: null }] }]);
  assert.deepEqual(parseMessage('memo street, 40', { today }).preaching.records[0].groups, [{ count: 40, gender: null, age: null }]);
});

test("Anthony's list becomes one entry per day, same-day lines joined", () => {
  const days = splitDays(ANTHONY, today);
  assert.equal(days.length, 9); // 10 lines, 9/8 twice
  const parsed = days.map((t) => parseMessage(t, { today }));
  for (const r of parsed) assert.deepEqual(r.errors, [], r.text);
  const sep8 = parsed.find((r) => r.date === '2026-09-08');
  assert.deepEqual(sep8.activities, [105, 102]);
  assert.deepEqual(sep8.preaching.records.map((x) => [x.type, x.groups]), [
    [105, [{ count: 1, gender: 'M', age: '40' }]],
    [102, [{ count: 11, gender: null, age: null }]],
  ]);
  assert.equal(splitDays('memo street, 2 men 30s', today), null); // one day: not a list
});

test('a list gets one reply now and one summary at the end', async () => {
  const { h, sent } = setup();
  const reply = await h.handleMessage(ANTHONY, 'signal', 77);
  assert.match(reply, /^Got it: 9 days \(Fri, Sep 25; Tue, Sep 8; Tue, Sep 1;/);
  assert.equal(h.d.jobs.length, 9);
  assert.equal(sent.length, 1);

  // Work them all: most save, the older days' memos are closed, one fails.
  let job;
  let n = 0;
  while ((job = h.claimNext())) {
    n++;
    const res = n === 3 ? { ok: false, detail: 'My Memo said: "Save failed"' }
      : job.date < '2026-09-20' ? { ok: true, partial: true, memoProblem: 'that day is closed', lines: [] }
        : { ok: true, lines: ['Acquaintance Preaching'] };
    await h.jobResult(job.id, res);
    if (n < 9) assert.equal(sent.length, 1); // quiet until the last one
  }
  assert.equal(sent.length, 2);
  const summary = sent[1];
  assert.match(summary, /^\[My Memo\] 8 of 9 days entered:/);
  assert.match(summary, /✓ Fri, Sep 25: Acquaintance 1 man 30s\. memo saved/);
  assert.match(summary, /✓ Tue, Sep 8: Acquaintance 1 man 40s; Street 11 people\. preaching entered; memo not changed \(that day is closed\)/);
  assert.match(summary, /✗ Tue, Sep 1: Street 12 people\. My Memo said: "Save failed"/);
});

test('lines that cannot be read are named, the rest still start', async () => {
  const { h, sent } = setup();
  await h.handleMessage('memo\n9/1 street 12\n9/2 basketball 3', 'signal', 78);
  assert.equal(h.d.jobs.length, 1);
  assert.match(sent[0], /Got it: 1 day \(Tue, Sep 1\)/);
  assert.match(sent[0], /Not started for these; please send them again corrected:\n• Wed, Sep 2: I don't know "basketball 3"/);
});

test('a record whose Save was never answered is not tried again', async () => {
  const { h, sent } = setup();
  h.config.quietHours = null;
  await h.handleMessage('memo street, 2 men 30s', 'signal', 79);
  const job = h.claimNext();
  h.jobProgress(job.id, 0, 'saving');
  h.now = () => new Date('2026-09-30T22:40:00Z'); // 10 minutes later, no answer
  await h.tick();
  assert.equal(h.d.jobs[0].status, 'failed');
  assert.equal(h.claimNext(), null);
  assert.match(sent.at(-1), /Save was pressed on a preaching record but My Memo never answered/);
});

test('a retry skips records already saved, and Completed is worded plainly', async () => {
  const { h, sent } = setup();
  await h.handleMessage('memo door to door, 1 man 30s, street, 2 women 40s', 'signal', 80);
  let job = h.claimNext();
  h.jobProgress(job.id, 0, 'saved');
  h.d.jobs[0].status = 'queued'; // as if Chrome closed mid-job
  job = h.claimNext();
  assert.deepEqual(job.progress, { 0: 'saved' });
  await h.handleMessage('memo complete', 'signal', 81);
  await h.jobResult(h.claimNext().id, { ok: true, completed: true, lines: ['Street Preaching'] });
  assert.match(sent.at(-1), /marked Completed \(the final report for that day; it is now locked\)/);
});
