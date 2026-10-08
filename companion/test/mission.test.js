'use strict';

// The honest Online Mission heartbeat (plan P2-D section 6): "saved" only after attendance is
// saved, red at the 7 AM watch when it is not, and the memo's Like box follows real Likes.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Helper } = require('../lib/core.js');
const { Store } = require('../lib/store.js');

const lv = (ymd, hhmm) => new Date(`${ymd}T${hhmm}:00-07:00`);

function setup(at) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-mission-'));
  const sent = [];
  const beats = [];
  const launches = [];
  const clock = { now: at };
  const h = new Helper({
    store: new Store(path.join(dir, 'state.json')),
    send: async (t) => { sent.push(t); return true; },
    config: { timezone: 'America/Los_Angeles', quietHours: '23:31-06:30', defaultTools: ['Bible'] },
    now: () => clock.now,
    launchMission: () => launches.push(clock.now),
    beat: (job, ok, detail) => beats.push({ job, ok, detail }),
  });
  const at_ = (ymd, hhmm) => { clock.now = lv(ymd, hhmm); };
  return { h, sent, beats, launches, at: at_ };
}

test('"saved" writes the real heartbeat once, and stays final for the day', async () => {
  const { h, beats } = setup(lv('2026-10-07', '01:12'));
  await h.event({ type: 'mission', date: '2026-10-07', state: 'started' });
  await h.event({ type: 'mission', date: '2026-10-07', state: 'done', counts: { readings: 6, videos: 4, liked: 3 } });
  assert.equal(beats.length, 0, 'items done is not a finished day');
  assert.match(h.statusText(), /items done \(6 readings, 4 videos, 3 liked\), attendance not saved yet/);

  await h.event({ type: 'mission', date: '2026-10-07', state: 'saved', detail: 'Saved.' });
  assert.deepEqual(beats, [{ job: 'mymemo-online-mission', ok: true, detail: '10 of 10 saved (6 readings, 4 videos, 3 liked)' }]);
  assert.match(h.statusText(), /Online Mission: saved ✓ \(6 readings, 4 videos, 3 liked\)/);

  // A later audit run (or a relaunch) cannot undo it, and does not write a second heartbeat.
  await h.event({ type: 'mission', date: '2026-10-07', state: 'started' });
  await h.event({ type: 'mission', date: '2026-10-07', state: 'stopped', detail: 'whatever' });
  await h.event({ type: 'mission', date: '2026-10-07', state: 'saved', counts: { readings: 1, videos: 0 } });
  assert.equal(h.d.missions['2026-10-07'].state, 'saved');
  assert.equal(beats.length, 1);
});

test('7 AM watch: not saved means a red heartbeat with the reason, and a relaunch', async () => {
  const { h, beats, launches, at } = setup(lv('2026-10-07', '01:00'));
  await h.event({ type: 'signedOut', context: 'autorun' });
  at('2026-10-07', '07:00'); await h.tick();
  assert.equal(launches.length, 1);
  assert.deepEqual(beats.at(-1), { job: 'mymemo-online-mission', ok: false, detail: 'not saved at 7 AM watch: signed out of My Memo since the 1:00 AM launch' });

  // Items done but the save was never seen: still red, and reopened so the save happens.
  await h.event({ type: 'mission', date: '2026-10-07', state: 'done', counts: { readings: 5, videos: 5, liked: 5 } });
  at('2026-10-07', '13:00'); await h.tick();
  assert.equal(beats.at(-1).ok, false);
  assert.match(beats.at(-1).detail, /items done, attendance not saved/);
  assert.equal(launches.length, 2);

  // Saved: green, and the watch stops.
  await h.event({ type: 'mission', date: '2026-10-07', state: 'saved' });
  assert.deepEqual(beats.at(-1), { job: 'mymemo-online-mission', ok: true, detail: '10 of 10 saved (5 readings, 5 videos, 5 liked)' });
  const n = beats.length;
  at('2026-10-07', '19:00'); await h.tick();
  assert.equal(beats.length, n);
});

test('the memo\'s Like box follows real Likes, not the video count', async () => {
  const { h } = setup(lv('2026-10-05', '10:00'));
  // Oct 5: one video whose YouTube Like got "no answer", so nothing was liked.
  h.d.missions['2026-10-05'] = { state: 'saved', counts: { readings: 9, videos: 1, liked: 0 } };
  await h.handleMessage('memo online', 'signal', 1);
  assert.deepEqual(h.claimNext().online, { youtube: true, like: false, web: true });

  // A cloud run (Likes skipped) and an older record without a Like count both leave it unticked.
  h.d.missions['2026-10-04'] = { state: 'saved', counts: { readings: 7, videos: 3, liked: 0 }, runner: 'cloud' };
  await h.handleMessage('memo 10/4 online', 'signal', 2);
  assert.equal(h.claimNext().online.like, false);
  h.d.missions['2026-10-03'] = { state: 'saved', counts: { readings: 9, videos: 1, liked: 1 } };
  await h.handleMessage('memo 10/3 online', 'signal', 3);
  assert.equal(h.claimNext().online.like, true);
});

test('a stopped run writes a red heartbeat with its reason', async () => {
  const { h, beats } = setup(lv('2026-10-07', '01:20'));
  await h.event({ type: 'mission', date: '2026-10-07', state: 'stopped', detail: 'attendance not saved', counts: { readings: 6, videos: 4, liked: 4 } });
  assert.deepEqual(beats, [{ job: 'mymemo-online-mission', ok: false, detail: 'stopped: attendance not saved' }]);
});
