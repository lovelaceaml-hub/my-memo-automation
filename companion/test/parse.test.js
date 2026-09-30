'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parseMessage, splitDays, describe, isMemoMessage } = require('../lib/parse.js');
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

const recs = (text) => p(text).preaching.records;

test('unconnected preaching: people groups become one record per preaching type', () => {
  const r = p('memo street, 2 men 30s, 1 woman 50s');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.activities, [102]);
  assert.deepEqual(r.preaching.records, [{ type: 102, tools: null, place: null, groups: [
    { count: 2, gender: 'M', age: '30' }, { count: 1, gender: 'F', age: '50' }] }]);
});

test('short forms, student groups, and missing genders or ages', () => {
  assert.deepEqual(recs('memo door to door, 2m30, 1f50s')[0].groups, [
    { count: 2, gender: 'M', age: '30' }, { count: 1, gender: 'F', age: '50' }]);
  assert.deepEqual(recs('memo street, 1 college woman, 2 high school boys, 1 young adult man')[0].groups, [
    { count: 1, gender: 'F', age: 'UY' }, { count: 2, gender: 'M', age: 'HS' }, { count: 1, gender: 'M', age: 'WY' }]);
  assert.deepEqual(recs('memo street, 3 unconnected')[0].groups, [{ count: 3, gender: null, age: null }]);
  assert.deepEqual(recs('memo street, 2 women')[0].groups, [{ count: 2, gender: 'F', age: null }]);
  assert.deepEqual(recs('memo street, unconnected 4')[0].groups, [{ count: 4, gender: null, age: null }]);
  assert.equal(recs('memo street, 1 man 75')[0].groups[0].age, '70');
  for (const text of ['1 40m', '1 m40', '1 40sm', '1 40 m', '1 40s man', '1m40']) {
    assert.deepEqual(recs('memo acquaintance, ' + text)[0].groups, [{ count: 1, gender: 'M', age: '40' }], text);
  }
  assert.deepEqual(recs('memo street, 2 f50s')[0].groups, [{ count: 2, gender: 'F', age: '50' }]);
});

test('typed without commas', () => {
  const r = p('memo street 2 men 30s 1 woman 50s');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.preaching.records[0].groups, [{ count: 2, gender: 'M', age: '30' }, { count: 1, gender: 'F', age: '50' }]);
});

test('people go with the preaching type named before them', () => {
  const r = recs('memo door to door, 2 men 30s, street, 1 woman 40s');
  assert.deepEqual(r.map((x) => x.type), [101, 102]);
  assert.equal(r[1].groups[0].gender, 'F');
  assert.deepEqual(recs('memo 3 people, street').map((x) => x.type), [102]); // people first, type later
});

test('tools, and the preaching mistakes that get a plain answer', () => {
  assert.deepEqual(recs('memo street, 2 men 30s, tools: bible, brochure')[0].tools, [10, 150]);
  assert.match(p('memo 2 men 30s').errors[0], /Say how you preached/);
  assert.match(p('memo street, 1 connected').errors[0], /Connected contacts need a nickname/);
  assert.match(p('memo street, 2 teens 10s').errors.join(' '), /high school" or "middle school/);
  assert.match(p('memo street, 101 people').errors[0], /at most 100 people/);
  assert.match(p('memo street, 2 men, tools: magic').errors[0], /preaching tool "magic"/);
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

test('the place goes with the preaching record', () => {
  const place = (text) => recs(text).map((r) => [r.type, r.place]);
  assert.deepEqual(place('memo street 33 at UNLV'), [[102, 'UNLV']]);
  assert.deepEqual(place('memo street, 12, at Walmart in Reno'), [[102, 'Walmart in Reno']]);
  assert.deepEqual(place('memo street @ UNLV, 2 men 30s'), [[102, 'UNLV']]);
  assert.deepEqual(place('memo street, 5, place: Legends'), [[102, 'Legends']]);
  assert.deepEqual(place('memo door to door 3 at Summerlin, street 4 at UNLV'), [[101, 'Summerlin'], [102, 'UNLV']]);
  assert.deepEqual(place('memo street 12'), [[102, null]]);
  assert.match(describe({ activities: [], preaching: { records: [{ type: 102, people: { M30: 1 }, spread: false, tools: [10], place: 'UNLV' }] } })[0],
    /Unconnected preaching, Street Preaching at UNLV: 1 man 30s · tools: Bible/);
  const days = splitDays('memo\n9/2 street 33 at UNLV\n9/3 street 18 at CSN', '2026-09-30').map((t) => parseMessage(t, { today }));
  assert.deepEqual(days.map((d) => d.preaching.records[0].place), ['UNLV', 'CSN']);
});

test('preaching team members 2 and 3', () => {
  const r = p('memo street, 30 20m, skye');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.preaching.records[0].partners, ['skye']);
  assert.deepEqual(r.preaching.records[0].groups, [{ count: 30, gender: 'M', age: '20' }]);
  assert.deepEqual(recs('memo street 12, with Skye and Jalyn')[0].partners, ['Skye', 'Jalyn']);
  assert.deepEqual(recs('memo street 12, team: skye, rodrigo')[0].partners, ['skye', 'rodrigo']);
  assert.match(p('memo street 12, skye, jalyn, rodrigo').errors[0], /room for 2 more team members/);
  assert.match(p('memo online, skye').errors[0], /I don't know "skye"/); // no preaching: not a team member
  assert.match(describe({ activities: [], preaching: { records: [{ type: 102, people: { M20: 30 }, spread: false, tools: [10], place: null, partners: ['skye'] }] } })[0],
    /Street Preaching with skye: 30 men 20s/);
});

test('stop and done replies, with or without "memo"', () => {
  assert.equal(isMemoMessage('stop'), true);
  assert.equal(isMemoMessage('Done attendance'), true);
  assert.equal(p('stop').command, 'stop');
  assert.equal(p('memo stop').command, 'stop');
  const d = p('done attendance');
  assert.equal(d.command, 'done');
  assert.equal(d.about, 'attendance');
  assert.equal(p('memo cancel').command, 'cancel');
});
