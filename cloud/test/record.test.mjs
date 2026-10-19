import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  churchDate, churchHour, rfc3339, decide, newRecord, succeeded, beatOf, writeRecord, readRecord, recordFile, mergeItems,
} from '../lib/record.mjs';
import { payload, beat } from '../beat.mjs';
import { setup, push } from '../runs-branch.mjs';
import { baseUrl } from '../online-mission.mjs';

test('dates are Las Vegas dates, also at 1:07 AM when UTC is already the next day', () => {
  const at = new Date('2026-10-07T08:07:00Z'); // 1:07 AM PDT
  assert.equal(churchDate(at), '2026-10-07');
  assert.equal(churchHour(at), 1);
  assert.equal(churchDate(new Date('2026-12-01T06:59:00Z')), '2026-11-30'); // 10:59 PM PST
  assert.equal(rfc3339(at), '2026-10-07T01:07:00-07:00');
  assert.equal(rfc3339(new Date('2026-12-01T09:37:00Z')), '2026-12-01T01:37:00-08:00');
});

test('guard: one save a day, at most two sign-ins a night, one probe a night, night window only', () => {
  assert.deepEqual(decide({ mode: 'run', existing: null }), { go: true });
  assert.equal(decide({ mode: 'run', existing: { status: 'saved', attempts: 1 } }).go, false);
  assert.equal(decide({ mode: 'run', existing: { status: 'already-done', attendanceSaved: true, attempts: 1 } }).go, false);
  assert.equal(decide({ mode: 'run', existing: { status: 'signed-out-failed', attempts: 1 } }).go, true); // the 2:37 catch-up
  assert.match(decide({ mode: 'run', existing: { status: 'signed-out-failed', attempts: 2 } }).why, /not signing in again/);
  assert.equal(decide({ mode: 'probe', existing: { status: 'probe-ok' }, scheduled: true }).go, false);
  assert.equal(decide({ mode: 'probe', existing: { status: 'probe-ok' } }).go, true); // by hand
  assert.match(decide({ mode: 'run', existing: null, scheduled: true, hour: 18 }).why, /outside the 0-5 AM window/);
  assert.equal(decide({ mode: 'run', existing: null, scheduled: false, hour: 18 }).go, true); // a manual run any time
  assert.equal(newRecord({ date: 'd', mode: 'run', existing: { attempts: 1 } }).attempts, 2);
});

test('honest status: only a saved attendance is success; unconfirmed saves say so', () => {
  const base = { mode: 'run', counts: { readings: 6, videos: 4, liked: 0 }, itemsDone: 10 };
  assert.deepEqual(beatOf({ ...base, status: 'saved', attendanceConfirmed: true }), { status: 'ok', detail: '10 of 10 saved (6 readings, 4 videos, 0 liked, cloud)' });
  assert.deepEqual(beatOf({ ...base, status: 'saved', attendanceConfirmed: null }), { status: 'warn', detail: '10 of 10 saved (unconfirmed) (6 readings, 4 videos, 0 liked, cloud)' });
  assert.equal(succeeded({ ...base, status: 'saved' }), true);
  assert.equal(succeeded({ ...base, status: 'stopped' }), false);
  assert.equal(succeeded({ ...base, status: 'already-done', attendanceSaved: false }), false);
  assert.deepEqual(beatOf({ ...base, status: 'blocked', detail: 'sign-in failed: Not available on PC' }), { status: 'fail', detail: 'blocked: sign-in failed: Not available on PC' });
  assert.equal(succeeded({ mode: 'probe', status: 'probe-ok' }), true);
});

test('records: run and probe files side by side', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-rec-'));
  writeRecord(dir, { date: '2026-10-07', mode: 'run', status: 'saved' });
  writeRecord(dir, { date: '2026-10-07', mode: 'probe', status: 'probe-ok' });
  assert.equal(readRecord(dir, '2026-10-07', 'run').status, 'saved');
  assert.equal(readRecord(dir, '2026-10-07', 'probe').status, 'probe-ok');
  assert.equal(path.basename(recordFile(dir, '2026-10-07', 'probe')), '2026-10-07.probe.json');
  assert.equal(readRecord(dir, '2026-10-08', 'run'), null);
});

test('beat: contract payload, and a no-op without the secrets', async () => {
  const p = payload({ status: 'ok', detail: 'x', durationS: '612.4', runId: 99, now: new Date('2026-10-07T08:19:00Z') });
  assert.deepEqual(p, { v: 1, job: 'mymemo-online-mission', host: 'gha', status: 'ok', ts: '2026-10-07T01:19:00-07:00', run_id: '99', duration_s: 612, detail: 'x' });
  assert.throws(() => payload({ status: 'done' }), /start, ok, warn or fail/);
  const logs = [];
  assert.equal(await beat({ env: {}, status: 'start', fetch: () => { throw new Error('no'); }, log: (l) => logs.push(l) }), false);
  assert.match(logs[0], /beat skipped/);
  const sent = [];
  const fetch = async (url, o) => { sent.push({ url, o }); return { ok: true, status: 200 }; };
  assert.equal(await beat({ env: { OPS_BEAT_URL: 'https://x/beat', OPS_TOKEN_CLOUD: 'tok' }, status: 'fail', detail: 'd', fetch, log: () => {} }), true);
  assert.equal(sent[0].o.headers['x-ops-token'], 'tok');
  assert.equal(JSON.parse(sent[0].o.body).status, 'fail');
});

test('the real site cannot be swapped for anything but a local test server', () => {
  assert.equal(baseUrl({}), 'https://mm.watv.org');
  assert.equal(baseUrl({ MM_BASE_URL: 'https://evil.example' }), 'https://mm.watv.org');
  assert.equal(baseUrl({ MM_BASE_URL: 'http://127.0.0.1:4555' }), 'http://127.0.0.1:4555');
});

test('mm-runs branch: created as an orphan the first night, appended after, survives a race', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-git-'));
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const id = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
  const remote = path.join(tmp, 'remote.git');
  g(tmp, 'init', '--quiet', '--bare', '-b', 'main', remote);
  const work = path.join(tmp, 'work');
  g(tmp, 'clone', '--quiet', remote, work);
  fs.writeFileSync(path.join(work, 'code.txt'), 'main code');
  g(work, 'add', '.');
  g(work, ...id, 'commit', '--quiet', '-m', 'main');
  g(work, 'push', '--quiet', 'origin', 'HEAD:main');
  const quiet = () => {};

  const dir = setup('mm-runs', { cwd: work, log: quiet });
  writeRecord(dir, { date: '2026-10-07', mode: 'run', status: 'saved' });
  assert.equal(push('mm-runs', { cwd: work, log: quiet }), true);
  const files = g(remote, 'ls-tree', '-r', '--name-only', 'mm-runs').split('\n').sort();
  assert.deepEqual(files, ['README.md', 'runs/2026-10-07.json']); // no code on the branch

  // A second checkout (the next night) appends; a racing push from elsewhere is rebased over.
  const work2 = path.join(tmp, 'work2');
  g(tmp, 'clone', '--quiet', remote, work2);
  const dir2 = setup('mm-runs', { cwd: work2, log: quiet });
  writeRecord(dir2, { date: '2026-10-08', mode: 'probe', status: 'probe-ok' });
  writeRecord(dir, { date: '2026-10-08', mode: 'run', status: 'saved' });
  assert.equal(push('mm-runs', { cwd: work, log: quiet }), true);
  assert.equal(push('mm-runs', { cwd: work2, log: quiet }), true);
  assert.deepEqual(g(remote, 'ls-tree', '-r', '--name-only', 'mm-runs').split('\n').sort(),
    ['README.md', 'runs/2026-10-07.json', 'runs/2026-10-08.json', 'runs/2026-10-08.probe.json']);
  assert.equal(push('mm-runs', { cwd: work2, log: quiet }), false); // nothing new
});

test('a catch-up keeps the first run\'s items; counts follow the items', () => {
  const it = (n, kind) => ({ n, kind, title: `t${n}` });
  const first = { mode: 'run', items: [1, 2, 3].map((n) => it(n, n === 3 ? 'video' : 'reading')), counts: { readings: 2, videos: 1, liked: 1 } };
  const m = mergeItems(first, [it(4, 'reading'), it(3, 'video')], 0);
  assert.deepEqual(m.items.map((i) => i.n), [1, 2, 3, 4]);
  assert.deepEqual(m.counts, { readings: 3, videos: 1, liked: 1 });
  assert.deepEqual(mergeItems(null, [it(1, 'video')], 1).counts, { readings: 0, videos: 1, liked: 1 });
  assert.deepEqual(mergeItems({ mode: 'probe', items: [it(1, 'reading')] }, []).items, []);
});
