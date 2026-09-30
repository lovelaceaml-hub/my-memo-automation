'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parseMessage, describe, isMemoMessage } = require('../lib/parse.js');
const A = require('../../extension/shared/activities.js');

const today = '2026-09-30'; // a Wednesday
const p = (text, extra) => parseMessage(text, { today, ...extra });

test('only messages that start with memo are ours', () => {
  assert.equal(isMemoMessage('memo door to door'), true);
  assert.equal(isMemoMessage('  Memo: online'), true);
  assert.equal(isMemoMessage('yes 7'), false);
  assert.equal(isMemoMessage('[My Memo] Saved'), false);
  assert.equal(p('remember the memo').isMemo, false);
});

test('activities, online mission and today by default', () => {
  const r = p('memo door to door, online');
  assert.deepEqual(r.errors, []);
  assert.equal(r.date, today);
  assert.deepEqual(r.activities, [101, 127]);
  assert.deepEqual(r.online, { auto: true });
});

test('dates: yesterday, weekday, M/D, month name, ISO', () => {
  assert.equal(p('memo yesterday street').date, '2026-09-29');
  assert.equal(p('memo monday street').date, '2026-09-28');
  assert.equal(p('memo wednesday street').date, today);
  assert.equal(p('memo for 9/27 street').date, '2026-09-27');
  assert.equal(p('memo sep 26 street').date, '2026-09-26');
  assert.equal(p('memo 2026-09-25 street').date, '2026-09-25');
  assert.equal(parseMessage('memo 12/31 street', { today: '2027-01-02' }).date, '2026-12-31'); // last December
  assert.equal(p('memo friends').date, today); // "friends" is not Friday
  assert.deepEqual(p('memo friends').activities, [105]);
});

test('preaching counts', () => {
  const r = p('memo street, 3 unconnected, 1 connected');
  assert.deepEqual(r.preaching, { unconnected: 3, connected: 1 });
  assert.deepEqual(r.activities, [102]);
  assert.deepEqual(p('memo unconnected 4').preaching, { unconnected: 4 });
});

test('online sub-items tick Online Mission', () => {
  const r = p('memo watched video and liked, web');
  assert.deepEqual(r.activities, [127]);
  assert.deepEqual(r.online, { youtube: true, like: true, web: true });
});

test('free-text fields take the rest of the line', () => {
  const r = p('memo work mission, service: set up chairs, and tables\nnote: rainy day');
  assert.deepEqual(r.activities, [111]);
  assert.equal(r.service, 'set up chairs, and tables');
  assert.equal(r.others, 'rainy day');
  const v = p('memo acquaintance, visited member Kim, Lee');
  assert.equal(v.visit.member, 'Kim, Lee');
  assert.deepEqual(v.activities, [105]);
});

test('education details warn without an education activity', () => {
  const r = p('memo online, sermon evaluation');
  assert.equal(r.edu.sermonEval, true);
  assert.equal(r.warnings.length, 1);
  assert.equal(p('memo evangelist education, sermon evaluation').warnings.length, 0);
});

test('an education activity needs one education detail, with words where My Memo asks for them', () => {
  assert.match(p('memo member care').errors[0], /Member Management is an Education activity/);
  assert.deepEqual(p('memo member care, other edu: visited Bro. Kim').errors, []);
  assert.equal(p('memo member care, other edu: visited Bro. Kim').edu.other, 'visited Bro. Kim');
  assert.match(p('memo evangelist education, meeting').errors[0], /Say what the education meeting was/);
  assert.deepEqual(p('memo evangelist education, meeting: Sabbath education').errors, []);
});

test('commands', () => {
  assert.equal(p('memo').command, 'help');
  assert.equal(p('memo help').command, 'help');
  assert.equal(p('memo status').command, 'status');
  assert.equal(p('memo skip').command, 'skip');
  assert.equal(p('memo yesterday skip').date, '2026-09-29');
  const c = p('memo complete');
  assert.equal(c.command, 'complete');
  assert.equal(c.complete, true);
  const both = p('memo online, done');
  assert.equal(both.command, null);
  assert.equal(both.complete, true);
});

test('mistakes come back as plain errors', () => {
  assert.match(p('memo basketball').errors[0], /don't know "basketball"/);
  assert.match(p('memo support').errors[0], /could be/);
  assert.match(p('memo door to door, street, family, online').errors[0], /3 activities/);
  assert.match(p('memo 10/30 street').errors[0], /hasn't happened/);
});

test('your own Major Activities break ties', () => {
  assert.match(p('memo support').errors[0], /could be/);
  const r = p('memo support', { prefer: [123, 212] });
  assert.deepEqual(r.activities, [123]);
});

test('describe lists what will be filled', () => {
  const r = p('memo door to door, liked, web, service: chairs');
  assert.deepEqual(describe(r), [
    'Door-to-Door Preaching',
    'Online Mission (liked, viewed web content)',
    'Service: chairs',
  ]);
});

test('matcher basics', () => {
  assert.equal(A.match('Door-to-Door Preaching').hit.cd, 101);
  assert.equal(A.match('127').hit.cd, 127);
  assert.equal(A.match('member care').hit.cd, 212);
  assert.equal(A.match('streets').hit.cd, 102);
  assert.deepEqual(A.match('zzz'), {});
});
