'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { applyRecord, notCompleted } = require('../lib/records.js');
const D = require('../lib/dates.js');

test('records: attendance keeps each service apart and leaves out anything extra', () => {
  const job = { date: '2026-11-03', serviceTime: '3', serviceLabel: 'Evening' };
  const data = { months: ['26-11'], members: [{ name: 'Amy Stone', onsite: true, arrived: '18:54', online: false, individual: '', months: [1, 19, 17], tithe: 'x', lsn: 'y' }] };
  let { all } = applyRecord({}, 'rec-attendance', job, data, 'T1');
  ({ all } = applyRecord(all, 'rec-attendance', { ...job, serviceTime: '0' }, data, 'T2'));
  assert.deepEqual(Object.keys(all.attendance), ['2026-11-03|3', '2026-11-03|0']);
  const m = all.attendance['2026-11-03|3'].members[0];
  assert.equal(m.onsite, true);
  assert.equal(m.tithe, undefined);
  assert.equal(m.lsn, undefined);
});

test('records: the first update read only sets the starting point, later new ones are reported once', () => {
  const a = { title: 'Notice A', date: '2026.11.04' };
  const b = { title: 'Notice B', date: '2026.11.05' };
  let r = applyRecord({}, 'rec-updates', {}, { updates: [a] }, 'T1');
  assert.deepEqual(r.newUpdates, []);
  r = applyRecord(r.all, 'rec-updates', {}, { updates: [b, a] }, 'T2');
  assert.deepEqual(r.newUpdates, [b]);
  r = applyRecord(r.all, 'rec-updates', {}, { updates: [b, a] }, 'T3');
  assert.deepEqual(r.newUpdates, []);
  assert.equal(r.all.updates.length, 2);
});

test('fill messages: school and eval are understood, and a bad one says how', () => {
  const { parseMessage } = require('../lib/parse.js');
  const opts = { today: '2026-11-04' };
  let r = parseMessage('memo school all but josh, damian', opts);
  assert.equal(r.command, 'school');
  assert.equal(r.date, '2026-10-31');
  assert.deepEqual(r.school, { mode: 'allBut', names: ['josh', 'damian'] });
  r = parseMessage('memo school 10/24 anthony and rodrigo', opts);
  assert.equal(r.date, '2026-10-24');
  assert.deepEqual(r.school, { mode: 'list', names: ['anthony', 'rodrigo'] });
  assert.match(parseMessage('memo school 11/2 all', opts).errors[0], /isn't a Sabbath/);
  assert.match(parseMessage('memo school', opts).errors[0], /Say who attended/);
  r = parseMessage('memo eval 11/2 rodrigo avalos 3-1 5 4 5 4+ 5 3- good flow', opts);
  assert.equal(r.date, '2026-11-02');
  assert.equal(r.evaluation.presenter, 'rodrigo avalos');
  assert.equal(r.evaluation.code, '3-1');
  assert.deepEqual(r.evaluation.scores[3], { n: '4', pm: '+' });
  assert.deepEqual(r.evaluation.scores[5], { n: '3', pm: '-' });
  assert.equal(r.evaluation.opinion, 'good flow');
  assert.match(parseMessage('memo eval rodrigo 3-1 5 4', opts).errors[0], /six scores/);
  r = parseMessage('memo connected 10/20 UNLV friend, m40s, campus, acquaintance', opts);
  assert.equal(r.command, 'connected');
  assert.equal(r.date, '2026-10-20');
  assert.deepEqual([r.connected.listener, r.connected.age, r.connected.klass, r.connected.type], ['UNLV friend', 3, 113, 105]);
  assert.match(parseMessage('memo connected abc, m40, campus, street', opts).errors[0], /4 to 100/);
  assert.match(parseMessage('memo connected UNLV friend, m40', opts).errors[0], /Say the listener/);
  assert.equal(parseMessage('memo connected 2', opts).command, null); // the old count form still works
  // An ordinary memo is untouched.
  assert.equal(parseMessage('memo street preaching, online', opts).command, null);
});

test('records: goals are kept by day and festival numbers are cleaned', () => {
  let { all } = applyRecord({}, 'edu-record', { date: '2026-11-04' }, { participation: { goal: '80%' }, members: [{ name: 'Amy Stone', course: 'Member', current: 'x' }] }, 'T1');
  ({ all } = applyRecord(all, 'rec-festival', {}, { title: 'Festival', members: [{ name: 'Amy Stone', total: '12.5', valid: { time: 'bad', score: 3 } }] }, 'T2'));
  assert.equal(all.goals['2026-11-04'].members[0].current, 'x');
  assert.equal(all.festival.members[0].total, 12.5);
  assert.deepEqual(all.festival.members[0].valid, { time: 0, score: 3 });
});

test('records: not completed counts missing memos over 7 days, without Anthony', () => {
  const day = (ben, cy) => ({ members: [{ name: 'Me', me: true, completed: false }, { name: 'Ben', completed: ben }, { name: 'Cy', completed: cy }] });
  const out = notCompleted({ '2026-11-03': day(false, true), '2026-11-02': day(false, false), '2026-10-20': day(false, false) }, '2026-11-03', D.addDays);
  assert.deepEqual(out, [{ name: 'Ben', days: 2 }, { name: 'Cy', days: 1 }]);
});
