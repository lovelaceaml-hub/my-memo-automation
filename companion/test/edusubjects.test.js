'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { addEduMember } = require('../lib/edusubjects.js');

test('education subjects: the 9:20 PM record is a chore, and can be started by hand', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { Helper } = require('../lib/core.js');
  const { Store } = require('../lib/store.js');
  const { History } = require('../lib/history.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-subjects-'));
  const h = new Helper({ store: new Store(path.join(dir, 'state.json')), send: async () => {}, config: { timezone: 'America/Los_Angeles' },
    history: new History(path.join(dir, 'history.jsonl')), launchChrome: () => {}, launchMission: () => {}, beat: () => {}, log: () => {} });
  h.now = () => new Date('2026-11-04T12:00:00-08:00');
  assert.equal(h.runChoreNow('edu-subjects'), true);
  assert.equal(h.runChoreNow('nothing-like-this'), false);
  const job = h.d.jobs.at(-1);
  assert.equal(job.kind, 'edu-subjects');
  await h.jobResult(job.id, { ok: true, data: { read: 6, total: 6, failed: 0 } });
  assert.equal(h.chores()[job.chore].status, 'done');
  fs.rmSync(dir, { recursive: true, force: true });
});

const row = { code: '1-1', name: 'Subject', listenedBefore: null, listenedAfter: '2024-01-17', evaluated: '2017-04-10', canEvaluate: true };

test('education subjects: members add up within a run, and a new run starts clean', () => {
  let all = addEduMember({}, { run: 1, name: 'Amy Stone', group: '1', unit: '2', ea: [row], pa: [] }, 'T1');
  all = addEduMember(all, { run: 1, name: 'Ben Hall', group: '1', unit: '2', ea: [], pa: [row] }, 'T2');
  assert.deepEqual(all.members.map((m) => m.name), ['Amy Stone', 'Ben Hall']);
  assert.equal(all.startedAt, 'T1');
  assert.equal(all.at, 'T2');
  all = addEduMember(all, { run: 2, name: 'Ben Hall', group: '1', unit: '2', ea: [], pa: [] }, 'T3');
  assert.deepEqual(all.members.map((m) => m.name), ['Ben Hall']);
  assert.equal(all.startedAt, 'T3');
});

test('education subjects: two people with one name stay apart, a repeat replaces', () => {
  let all = addEduMember({}, { run: 1, name: 'Amy Stone', group: '1', unit: '2' }, 'T1');
  all = addEduMember(all, { run: 1, name: 'Amy Stone', group: '3', unit: '1' }, 'T2');
  all = addEduMember(all, { run: 1, name: 'Amy Stone', group: '3', unit: '1', course: 'Member' }, 'T3');
  assert.equal(all.members.length, 2);
  assert.equal(all.members[1].course, 'Member');
});

test('education subjects: only the expected fields and real dates are kept', () => {
  const all = addEduMember({}, { run: 1, name: 'Amy Stone', lsn: 'secret', ea: [{ ...row, listenedAfter: 'soon', evaluated: 'yes', extra: 'x' }] }, 'T1');
  const m = all.members[0];
  assert.equal(m.lsn, undefined);
  assert.equal(m.ea[0].extra, undefined);
  assert.equal(m.ea[0].listenedAfter, null);
  assert.equal(m.ea[0].evaluated, 'yes');
});
