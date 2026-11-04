// End to end against the synthetic My Memo site (test/fixture/site.mjs), headed Chromium when a
// display is there (xvfb-run), headless otherwise. Skipped when Playwright's Chromium is missing.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startSite, CREDS } from './fixture/site.mjs';
import { main } from '../online-mission.mjs';

let chromium = null;
try {
  ({ chromium } = await import('playwright'));
  if (!fs.existsSync(chromium.executablePath())) chromium = null;
} catch (_) {
  chromium = null;
}
const skip = !chromium && 'Playwright Chromium is not installed (npx playwright install chromium)';
const headless = !process.env.DISPLAY;

async function go(site, extra = {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-cloud-'));
  const logs = [];
  const env = {
    MODE: 'run', MM_ID: CREDS.id, MM_PASSWORD: CREDS.password, MM_COMMON_KEY: CREDS.key,
    MM_BASE_URL: site.url, OUT_DIR: out, MM_RUNS_DIR: path.join(out, 'runs-branch'), READING_LIMIT_MS: '20000',
    GITHUB_OUTPUT: path.join(out, 'gh-output'), ...extra,
  };
  const code = await main({ env, launch: () => chromium.launch({ headless }), log: (l) => logs.push(l) });
  const ghOut = fs.existsSync(env.GITHUB_OUTPUT) ? fs.readFileSync(env.GITHUB_OUTPUT, 'utf8') : '';
  // The record the run says it wrote (so a run that crosses midnight is still found).
  const rel = (/^record=(.+)$/m.exec(ghOut) || [])[1];
  const file = rel ? path.join(env.MM_RUNS_DIR, rel) : null;
  const rec = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  return { code, rec, logs, out, env, ghOut };
}

test('run: 10 items in order, the real timer, reply not heart, attendance saved and recorded', { skip, timeout: 180000 }, async () => {
  const site = await startSite({ timerMs: 400 });
  try {
    const { code, rec, ghOut, logs } = await go(site);
    assert.equal(code, 0, logs.join('\n'));
    assert.equal(rec.status, 'saved');
    assert.equal(rec.runner, 'cloud');
    assert.equal(rec.itemsDone, 10);
    assert.deepEqual(rec.counts, { readings: 6, videos: 4, liked: 0 });
    assert.deepEqual(rec.items.map((i) => i.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const v = rec.items.find((i) => i.n === 3);
    assert.equal(v.kind, 'video');
    assert.equal(v.result, 'Like skipped (cloud)');
    assert.match(v.url, /\/yt\?v=vid00000003$/); // the window My Memo opened
    assert.equal(rec.items.find((i) => i.n === 1).url, 'https://watv.org/synthetic/reading-1');
    assert.equal(rec.attendanceSaved, true);
    assert.equal(rec.attendanceText, 'Saved');
    // The real pages' traps (2026-10-12 to 17): the Mission 7 and 10 pop-ups over the reading window,
    // and the "Purpose of Online Mission" sheet over Save in a fresh browser.
    assert.match(logs.join('\n'), /"Purpose of Online Mission" closed with its own Close/);
    assert.equal(rec.attendanceConfirmed, null); // the saved marker is not mapped yet
    assert.equal(rec.visibility, 'visible'); // the browser's own state; nothing overridden
    assert.equal(rec.pcNotice, true);
    // The site saw: one sign-in, attendance, 4 reply icons, no heart, no swapped item.
    assert.deepEqual([site.state.logins, site.state.attended, site.state.replies, site.state.hearts, site.state.swaps, site.state.done], [1, true, 4, 0, 0, 10]);
    assert.match(ghOut, /^status=saved$/m);
    assert.match(ghOut, /^beat_status=warn$/m);
    assert.match(ghOut, /^beat_detail=10 of 10 saved \(unconfirmed\) \(6 readings, 4 videos, 0 liked, cloud\)$/m);
    // The secrets never reach the log or the record.
    const all = logs.join('\n') + JSON.stringify(rec) + ghOut;
    for (const s of Object.values(CREDS)) assert.equal(all.includes(s), false);
  } finally {
    await site.close();
  }
});

test('catch-up: an already saved day is a no-op with no sign-in', { skip, timeout: 120000 }, async () => {
  const site = await startSite({ timerMs: 200 });
  try {
    const first = await go(site);
    assert.equal(first.code, 0);
    const logins = site.state.logins;
    const second = await go(site, { OUT_DIR: path.join(first.out, 'second'), MM_RUNS_DIR: first.env.MM_RUNS_DIR });
    assert.equal(second.code, 0);
    assert.equal(site.state.logins, logins);
    assert.match(second.ghOut, /^skipped=true$/m);
    assert.match(second.logs.join('\n'), /today is already saved/);
  } finally {
    await site.close();
  }
});

test('items already done (by hand): opens on finished item 1, no Refresh, attendance saved, status already-done', { skip, timeout: 120000 }, async () => {
  const site = await startSite({ done: 10 });
  try {
    const { code, rec, logs } = await go(site);
    assert.equal(code, 0, logs.join('\n'));
    assert.equal(rec.status, 'already-done');
    assert.equal(rec.attendanceSaved, true);
    assert.equal(site.state.attended, true);
    assert.equal(site.state.finishedRefreshes, 0); // the 2026-10-12 catch-up pressed Refresh here and stopped
  } finally {
    await site.close();
  }
});

test('catch-up after a cut-short first run on a bonus-box day: carries on, keeps the first run\'s items, saves', { skip, timeout: 180000 }, async () => {
  const site = await startSite({ timerMs: 200, stuck: 8, giftbox: true });
  try {
    const first = await go(site);
    assert.equal(first.code, 1);
    assert.equal(first.rec.status, 'stopped');
    assert.match(first.rec.detail, /item 8 was not marked done/);
    assert.equal(first.rec.itemsDone, 7);
    const second = await go(site, { OUT_DIR: path.join(first.out, 'second'), MM_RUNS_DIR: first.env.MM_RUNS_DIR });
    assert.equal(second.code, 0, second.logs.join('\n'));
    assert.equal(second.rec.status, 'saved');
    assert.equal(second.rec.attempts, 2);
    assert.match(second.logs.join('\n'), /Congratulations/); // the bonus box opened by the stage click, its Ok pressed
    assert.equal(site.state.boxOpened, true);
    assert.deepEqual(second.rec.items.map((i) => i.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(second.rec.counts, { readings: 6, videos: 4, liked: 0 });
    assert.equal(second.rec.itemsDone, 10);
    assert.deepEqual([site.state.done, site.state.attended, site.state.swaps], [10, true, 0]);
  } finally {
    await site.close();
  }
});

test('My Memo answers "Save failed": not saved, red, says what My Memo said', { skip, timeout: 120000 }, async () => {
  const site = await startSite({ done: 10, saveFails: true });
  try {
    const { code, rec } = await go(site);
    assert.equal(code, 1);
    assert.equal(rec.status, 'stopped');
    assert.equal(rec.attendanceSaved, false);
    assert.match(rec.detail, /attendance not saved: My Memo said "Save failed"/);
    assert.equal(site.state.attendTries, 1);
  } finally {
    await site.close();
  }
});

test('Save gets no answer: stopped, and the record says what was on screen', { skip, timeout: 120000 }, async () => {
  const site = await startSite({ done: 10, silentSave: true });
  try {
    const { code, rec } = await go(site);
    assert.equal(code, 1);
    assert.equal(rec.status, 'stopped');
    assert.match(rec.detail, /no dialog after Save/);
    assert.equal(site.state.attendTries, 1, 'Save pressed once, never twice');
    const a = rec.afterSave;
    assert.ok(a, 'afterSave is in the record');
    assert.equal(a.path, '/onlineMission_v2.wmc');
    assert.equal(a.saveButton.visible, true);
    assert.equal(a.saveButton.coveredBy, null);
    assert.equal(a.purposeOpen, false);
    assert.match(a.nearSave, /Already registered today/);
    assert.ok(a.buttons.some((b) => /Save to Online Mission Attendance/.test(b)));
    assert.ok(JSON.stringify(a).length < 2000, 'kept short');
  } finally {
    await site.close();
  }
});

test('wrong Common Key: red, signed-out-failed, sign-in boxes masked, no items touched', { skip, timeout: 120000 }, async () => {
  const site = await startSite();
  try {
    const { code, rec, out, logs } = await go(site, { MM_COMMON_KEY: '135790' });
    assert.equal(code, 1);
    assert.equal(rec.status, 'signed-out-failed');
    assert.match(rec.detail, /The Common Key is not correct/);
    assert.equal(rec.attempts, 1);
    assert.equal(site.state.done, 0);
    assert.ok(fs.existsSync(path.join(out, 'shots', 'login-failed.png')));
    assert.equal(fs.existsSync(path.join(out, 'shots', 'login-failed.html')), false); // no page HTML of the sign-in page
    assert.equal((logs.join('\n') + JSON.stringify(rec)).includes('wrong-key'), false);
  } finally {
    await site.close();
  }
});

test('probe: signs in, reads the current item and the attendance page, clicks nothing, signs out', { skip, timeout: 120000 }, async () => {
  const site = await startSite();
  try {
    const { code, rec, logs } = await go(site, { MODE: 'probe' });
    assert.equal(code, 0, logs.join('\n'));
    assert.equal(rec.status, 'probe-ok');
    assert.deepEqual(rec.current, { n: 1, kind: 'reading', title: 'Synthetic reading 1', isDone: false });
    assert.deepEqual(rec.loginForm.fields.map((f) => f.id), ['id', 'pass', 'common']);
    assert.equal(rec.selectors.stageCurrent.found, 1);
    assert.equal(rec.selectors.saveAttendance.found, 0); // Stage Map page: the button lives on the attendance page
    assert.equal(rec.attendancePage.saveButton.text, 'Save to Online Mission Attendance');
    assert.equal(rec.signedOut, true);
    assert.deepEqual([site.state.done, site.state.attended, site.state.replies, site.state.hearts], [0, false, 0, 0]);
  } finally {
    await site.close();
  }
});
