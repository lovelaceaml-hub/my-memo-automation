'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Helper } = require('../lib/core.js');
const { Store } = require('../lib/store.js');
const { noteToSelf, memoChat, memoText, drain } = require('../lib/inbox.js');
const { sendArgs } = require('../lib/signal.js');
const { describe } = require('../lib/parse.js');

const config = { timezone: 'America/Los_Angeles', reminderTime: '21:00', defaultTools: ['Bible'] };

// 2026-09-30 10:00 in Las Vegas is 17:00 UTC.
function setup(at = '2026-09-30T17:00:00Z') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-'));
  const sent = [];
  const launched = [];
  const clock = { now: new Date(at) };
  let seed = 0;
  const h = new Helper({
    store: new Store(path.join(dir, 'state.json')),
    send: async (t) => { sent.push(t); return true; },
    config,
    now: () => clock.now,
    random: () => [0.1, 0.9, 0.5, 0.3][seed++ % 4], // fixed "random" picks, so tests repeat

    launchChrome: () => launched.push(clock.now),
  });
  // Today's Online Mission already ran, so the 7 AM mission watch stays quiet in these tests.
  h.d.missions['2026-09-30'] = { state: 'saved', counts: null };
  const advance = (minutes) => { clock.now = new Date(clock.now.getTime() + minutes * 60000); };
  return { h, sent, launched, clock, advance, dir };
}

test('a PIN that did not work is explained in the one signed-out warning of the day', async () => {
  const { h, sent } = setup();
  await h.event({ type: 'signedOut', context: 'autorun', loginReason: 'pin-rejected' });
  await h.event({ type: 'signedOut', context: 'autorun' });
  await h.event({ type: 'signedOut', loginReason: 'secret 123456' });
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0], /did not accept it, so I stopped trying/);
  assert.doesNotMatch(sent[0], /123456/);
});

test('a Signal memo is queued silently, then confirmed after the save', async () => {
  const { h, sent } = setup();
  const reply = await h.handleMessage('memo door to door, online', 'signal', 111);
  assert.match(reply, /Filling in Wed, Sep 30/);
  assert.equal(sent.length, 0);

  const job = h.claimNext();
  assert.equal(job.date, '2026-09-30');
  assert.deepEqual(job.activities, [101, 127]);
  assert.deepEqual(job.online, { youtube: true, like: true, web: true });
  assert.equal(h.claimNext(), null); // nothing else waiting

  await h.jobResult(job.id, { ok: true, lines: ['Door-to-Door Preaching', 'Online Mission (watched a video, liked, viewed web content)'] });
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^\[My Memo\] Wed, Sep 30 saved \(temporary save\):\n• Door-to-Door Preaching/);
  assert.match(sent[0], /memo complete/);
});

test('the same Signal message is never handled twice', async () => {
  const { h } = setup();
  await h.handleMessage('memo street', 'signal', 5);
  assert.equal(await h.handleMessage('memo street', 'signal', 5), null);
  assert.equal(h.d.jobs.length, 1);
});

test('"online" uses what the autopilot actually did', async () => {
  const { h } = setup();
  delete h.d.missions['2026-09-30']; // a day the autopilot has not finished yet
  await h.event({ type: 'mission', date: '2026-09-30', state: 'done', counts: { readings: 10, videos: 0 } });
  await h.handleMessage('memo online', 'signal', 1);
  assert.deepEqual(h.claimNext().online, { youtube: false, like: false, web: true });
});

test('mistakes are answered right away in Signal', async () => {
  const { h, sent } = setup();
  await h.handleMessage('memo basketball', 'signal', 2);
  assert.equal(h.d.jobs.length, 0);
  assert.match(sent[0], /^\[My Memo\] Nothing saved\. I don't know "basketball"/);
});

test('panel messages get their answer in the page, not in Signal', async () => {
  const { h, sent } = setup();
  const reply = await h.handleMessage('memo street', 'panel');
  assert.match(reply, /Street Preaching/);
  const job = h.claimNext();
  await h.jobResult(job.id, { ok: true });
  assert.equal(sent.length, 0);
  assert.equal(h.d.jobs[0].status, 'saved');
});

test('evening reminder goes out once, and not after a memo or a skip', async () => {
  const { h, sent, clock } = setup('2026-10-01T03:59:00Z'); // 20:59 Sep 30 in Las Vegas
  h.settings().chores.autocomplete = { enabled: false }; // the reminder alone, without tonight's submit
  await h.tick();
  assert.equal(sent.length, 0);
  clock.now = new Date('2026-10-01T04:01:00Z'); // 21:01
  await h.tick();
  await h.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0], /No Daily Activity Memo for Wed, Sep 30 yet/);

  const s2 = setup('2026-10-01T04:01:00Z');
  await s2.h.handleMessage('memo skip', 'signal', 9);
  await s2.h.tick();
  assert.equal(s2.sent.length, 1); // only the "won't remind you" reply

  const s3 = setup('2026-10-01T04:01:00Z');
  await s3.h.event({ type: 'memoFilled', date: '2026-09-30' });
  await s3.h.tick();
  assert.equal(s3.sent.length, 0);
});

test('signed out: one warning a day, job waits and resumes after sign-in', async () => {
  const { h, sent } = setup();
  await h.handleMessage('memo street', 'signal', 3);
  let job = h.claimNext();
  await h.jobResult(job.id, { ok: false, retry: true, reason: 'signed-out' });
  await h.event({ type: 'signedOut', context: 'autorun' });
  assert.equal(sent.length, 1);
  assert.match(sent[0], /signed out of My Memo/);
  assert.equal(h.claimNext(), null); // still signed out
  await h.event({ type: 'heartbeat', signedIn: true });
  job = h.claimNext();
  assert.equal(job.id, 1);
});

test('Chrome is opened when a memo waits and the extension is silent', async () => {
  const { h, launched, advance, sent } = setup();
  await h.handleMessage('memo street', 'signal', 4);
  await h.tick();
  assert.equal(launched.length, 0); // give a running Chrome a minute first
  advance(2);
  await h.tick();
  await h.tick();
  assert.equal(launched.length, 1);
  advance(20);
  await h.tick();
  assert.match(sent[0], /still waiting: Chrome with the My Memo Helper isn't running/);
});

test('a job the extension never answers is retried, then reported', async () => {
  const { h, advance, sent } = setup();
  await h.event({ type: 'heartbeat', signedIn: true });
  await h.handleMessage('memo street', 'signal', 6);
  for (let i = 0; i < 3; i++) {
    assert.ok(h.claimNext());
    advance(7);
    await h.event({ type: 'heartbeat', signedIn: true });
    await h.tick();
  }
  assert.equal(h.d.jobs[0].status, 'failed');
  assert.match(sent.at(-1), /tried 3 times/);
});

test('a stopped Online Mission is reported once', async () => {
  const { h, sent } = setup();
  delete h.d.missions['2026-09-30'];
  await h.event({ type: 'mission', date: '2026-09-30', state: 'stopped', detail: 'item 6 was not marked done' });
  await h.event({ type: 'mission', date: '2026-09-30', state: 'stopped', detail: 'again' });
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Online Mission stopped: item 6/);
});

test('status and cancel', async () => {
  const { h } = setup();
  await h.handleMessage('memo street', 'signal', 7);
  assert.match(h.statusText(), /Daily Activity Memo: queued/);
  assert.match(h.cancel(), /Cancelled 1 memo/);
  assert.equal(h.claimNext(), null);
});

test('inbox reads Note-to-Self envelopes and ignores everything else', () => {
  const account = '+17025550100';
  const nts = { envelope: { source: account, timestamp: 42, syncMessage: { sentMessage: { destination: account, message: 'memo street' } } } };
  const group = { envelope: { source: account, syncMessage: { sentMessage: { message: 'hi', groupInfo: { groupId: 'x' } } } } };
  const other = { envelope: { source: '+1999', dataMessage: { message: 'memo street' } } };
  assert.deepEqual(noteToSelf(nts, account), { body: 'memo street', ts: 42 });
  assert.equal(noteToSelf(group, account), null);
  assert.equal(noteToSelf(other, account), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-inbox-'));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(nts));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(other));
  fs.writeFileSync(path.join(dir, 'c.json'), '{"half');
  const got = drain(dir, account);
  assert.deepEqual(got.map((m) => m.body), ['memo street']);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['c.json']); // half-written file waits for the next pass
});

test('inbox reads the My Memo chat; "memo" is optional there and our own replies are skipped', () => {
  const account = '+17025550100';
  const MEMO = 'fake-my-memo-group=';
  const inGroup = (message, gid = MEMO) => ({ envelope: { source: account, timestamp: 7,
    syncMessage: { sentMessage: { message, groupInfo: { groupId: gid } } } } });
  const fromOther = { envelope: { source: '+1999', timestamp: 8, dataMessage: { message: 'status', groupInfo: { groupId: MEMO } } } };
  assert.deepEqual(memoChat(inGroup('status'), account, MEMO), { body: 'status', ts: 7, inGroup: true });
  assert.equal(memoChat(inGroup('status', 'fake-church-organizer-group='), account, MEMO), null);
  assert.equal(memoChat(inGroup('status'), account, null), null); // no id: Note to Self only (rollback)
  assert.equal(memoChat(fromOther, account, MEMO), null);

  assert.equal(memoText({ body: 'status', inGroup: true }), 'memo status');
  assert.equal(memoText({ body: 'memo status', inGroup: true }), 'memo status');
  assert.equal(memoText({ body: 'done attendance', inGroup: true }), 'done attendance');
  assert.equal(memoText({ body: '[My Memo] Wed, Sep 30 saved', inGroup: true }), null);
  assert.equal(memoText({ body: 'status' }), null); // Note to Self still needs "memo"
  assert.equal(memoText({ body: 'memo status' }), 'memo status');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-inbox-'));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(inGroup('status')));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(inGroup('list', 'fake-church-organizer-group=')));
  const got = drain(dir, account, Date.now(), MEMO);
  assert.deepEqual(got.map((m) => memoText(m)), ['memo status']);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('signal sender writes to the My Memo group when set, else Note to Self', () => {
  const settings = { account: '+17025550100' };
  assert.deepEqual(sendArgs(settings, 'fake-my-memo-group=', 'hi'),
    ['-v', '-a', '+17025550100', 'send', '-g', 'fake-my-memo-group=', '-m', 'hi']);
  assert.deepEqual(sendArgs(settings, null, 'hi'), ['-v', '-a', '+17025550100', 'send', '--note-to-self', '-m', 'hi']);
});

test('quiet hours: overnight warnings wait for morning, answers to Anthony do not', async () => {
  const { h, sent, clock } = setup('2026-09-30T08:00:00Z'); // 1:00 AM in Las Vegas
  h.config = { ...config, quietHours: '22:30-06:30' };
  delete h.d.missions['2026-09-30'];
  await h.event({ type: 'signedOut', context: 'autorun' });
  assert.equal(sent.length, 0);
  await h.handleMessage('memo status', 'signal', 8); // he is awake and asking
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Online Mission: not run yet/);
  clock.now = new Date('2026-09-30T13:35:00Z'); // 6:35 AM
  await h.tick();
  assert.equal(sent.length, 2);
  assert.match(sent[1], /signed out of My Memo, so I can't start today's Online Mission/);
  await h.tick();
  assert.equal(sent.length, 2);
});

test('preaching records get exact boxes; missing genders/ages are spread, and Bible is the default tool', async () => {
  const { h } = setup();
  await h.handleMessage('memo street, 2 men 30s, 2 people', 'signal', 20);
  const job = h.claimNext();
  const rec = job.preaching.records[0];
  assert.equal(rec.type, 102);
  assert.deepEqual(rec.tools, [10]);
  assert.equal(rec.spread, true);
  assert.equal(Object.values(rec.people).reduce((a, b) => a + b, 0), 4);
  assert.equal(rec.people.M30 >= 2, true);
  for (const key of Object.keys(rec.people)) assert.match(key, /^[MF](20|30|40)$/);

  await h.handleMessage('memo door to door, 1 woman 50s, tools: brochure', 'signal', 21);
  const two = h.claimNext().preaching.records[0];
  assert.deepEqual(two, { type: 101, people: { F50: 1 }, spread: false, tools: [150], place: null });
  assert.match(describe(two ? { activities: [], preaching: { records: [two] } } : {}).join(), /Unconnected preaching, Door-to-Door Preaching: 1 woman 50s · tools: Preaching Brochure/);
});
