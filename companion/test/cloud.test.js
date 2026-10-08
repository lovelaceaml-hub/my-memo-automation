'use strict';

// Cloud pieces of the companion: the GitHub cloud-run sync, the Signal queue (inbox pull and
// outbox sender), and Signal settings that no longer need song-ingest's config.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Helper } = require('../lib/core.js');
const { Store } = require('../lib/store.js');
const { History } = require('../lib/history.js');
const { CloudSync, keychainSecret, recordSaved } = require('../lib/cloudsync.js');
const { pullCloud } = require('../lib/inbox.js');
const { makeQueueSender, loadSignalSettings } = require('../lib/signal.js');
const { poolOptions, makeQuery } = require('../lib/queue.js');

const lv = (ymd, hhmm) => new Date(`${ymd}T${hhmm}:00-07:00`);

const RECORD = {
  date: '2026-10-07', runner: 'cloud', status: 'saved', startedAt: '2026-10-07T08:07:30Z', finishedAt: '2026-10-07T08:19:02Z',
  counts: { readings: 6, videos: 4, liked: 0 }, itemsDone: 10, attendanceSaved: true, attendanceConfirmed: false,
  attendanceText: 'Saved.', detail: null,
  items: [
    { n: 1, kind: 'reading', title: 'A reading', url: 'https://watv.org/a', result: null },
    { n: 2, kind: 'video', title: 'A video', url: 'https://www.youtube.com/watch?v=abcdefghijk', result: 'Like skipped (cloud)' },
  ],
};

function fakeGitHub(files) {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, auth: opts.headers.authorization });
    const m = url.match(/contents\/runs\/(\d{4}-\d\d-\d\d)\.json\?ref=mm-runs$/);
    const body = m && files[m[1]];
    if (!body) return { status: 404, ok: false, text: async () => '' };
    return { status: 200, ok: true, text: async () => JSON.stringify(body) };
  };
  return { fetch, calls };
}

function setup(at, cloudSync) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-cloud-'));
  const beats = [];
  const clock = { now: at };
  const history = new History(path.join(dir, 'online-mission.jsonl'));
  const h = new Helper({
    store: new Store(path.join(dir, 'state.json')),
    send: async () => true,
    config: { timezone: 'America/Los_Angeles', quietHours: '23:31-06:30', defaultTools: ['Bible'] },
    now: () => clock.now,
    history,
    beat: (job, ok, detail) => beats.push({ job, ok, detail }),
    cloudSync,
  });
  return { h, beats, history, clock };
}

test('cloud sync: a saved cloud run lands in history and in the day\'s mission state, once', async () => {
  const gh = fakeGitHub({ '2026-10-07': RECORD });
  const cs = new CloudSync({ repo: 'o/r', getToken: () => 'tkn', fetch: gh.fetch });
  const { h, beats, history, clock } = setup(lv('2026-10-07', '06:58'), cs);
  await h.tick();
  assert.equal(gh.calls.length, 2); // yesterday and today
  assert.match(gh.calls[1].url, /^https:\/\/api\.github\.com\/repos\/o\/r\/contents\/runs\/2026-10-07\.json\?ref=mm-runs$/);
  assert.equal(gh.calls[1].auth, 'Bearer tkn');
  assert.deepEqual(h.d.missions['2026-10-07'].state, 'saved');
  assert.equal(h.d.missions['2026-10-07'].runner, 'cloud');
  assert.deepEqual(beats, [{ job: 'mymemo-online-mission', ok: true, detail: '10 of 10 saved (6 readings, 4 videos, 0 liked, cloud)' }]);
  const rows = history.all();
  assert.equal(rows.length, 2);
  assert.equal(rows[1].source, 'cloud');
  assert.equal(rows[1].result, 'Like skipped (cloud)');
  assert.match(h.statusText(), /saved ✓ \(6 readings, 4 videos, 0 liked, cloud\)/);
  assert.deepEqual(h.videosText('2026-10-07').split('\n').slice(1), ['1. A video', 'https://www.youtube.com/watch?v=abcdefghijk']);

  // The 7 AM watch sees the day as saved and stays quiet.
  clock.now = lv('2026-10-07', '07:00');
  await h.tick();
  assert.equal(beats.length, 1);
  // Ten minutes later the same record again: nothing new.
  clock.now = lv('2026-10-07', '07:10');
  await h.tick();
  assert.equal(gh.calls.length, 4);
  assert.equal(history.all().length, 2);
  assert.equal(beats.length, 1);
});

test('cloud sync: no token means no calls at all; a failed cloud run does not mark the day', async () => {
  const gh = fakeGitHub({});
  const quiet = new CloudSync({ repo: 'o/r', getToken: () => null, fetch: gh.fetch });
  const a = setup(lv('2026-10-07', '08:00'), quiet);
  await a.h.tick();
  assert.equal(gh.calls.length, 0);

  const failed = { ...RECORD, status: 'signed-out-failed', attendanceSaved: false, detail: 'login did not finish', items: [] };
  const gh2 = fakeGitHub({ '2026-10-07': failed });
  const b = setup(lv('2026-10-07', '08:00'), new CloudSync({ repo: 'o/r', getToken: () => 't', fetch: gh2.fetch }));
  await b.h.tick();
  assert.equal(b.h.d.missions['2026-10-07'], undefined);
  assert.equal(b.h.d.cloudRuns['2026-10-07'].status, 'signed-out-failed');

  assert.equal(recordSaved({ status: 'already-done', attendanceSaved: true }), true);
  assert.equal(recordSaved({ status: 'already-done', attendanceSaved: false }), false);
  assert.equal(keychainSecret('x', () => { throw new Error('not found'); }), null);
  assert.equal(keychainSecret('x', () => 'secret\n'), 'secret');
});

// A tiny stand-in for the signal_hub tables.
function fakeQueue() {
  const db = { inbox: [], outbox: [], sql: [] };
  const query = async (sql, params) => {
    db.sql.push(sql);
    if (/^select id, envelope from signal_hub\.inbox/.test(sql)) {
      return db.inbox.filter((r) => r.consumer === params[0] && !r.acked_at).slice(0, params[1]);
    }
    if (/^update signal_hub\.inbox set acked_at/.test(sql)) {
      const r = db.inbox.find((x) => x.id === params[0]);
      if (r && !r.acked_at) r.acked_at = 'now';
      return [];
    }
    if (/^insert into signal_hub\.outbox/.test(sql)) {
      if (db.failInserts > 0) { db.failInserts--; throw new Error('connection reset'); }
      if (!db.outbox.some((r) => r.dedupe_key === params[3])) {
        db.outbox.push({ requested_by: params[0], target_kind: params[1], body: params[2], dedupe_key: params[3] });
      }
      return [];
    }
    if (/^select sent_at/.test(sql)) return db.outbox.filter((r) => r.dedupe_key === params[0]).map((r) => ({ sent_at: r.sent_at || null }));
    throw new Error('unexpected sql ' + sql);
  };
  return { db, query };
}

const ME = '+15550000000';
const GROUP = 'group-id=';
const groupEnv = (ts, message) => ({ envelope: { source: ME, timestamp: ts, syncMessage: { sentMessage: { timestamp: ts, message, groupInfo: { groupId: GROUP } } } } });

test('queue inbox: My Memo rows are handled, then acked; a failure leaves the row for the next pull', async () => {
  const { db, query } = fakeQueue();
  db.inbox.push({ id: 1, consumer: 'my-memo', envelope: groupEnv(10, 'status') });
  db.inbox.push({ id: 2, consumer: 'my-memo', envelope: JSON.stringify(groupEnv(11, 'videos')) });
  db.inbox.push({ id: 3, consumer: 'other', envelope: groupEnv(12, 'status') });
  db.inbox.push({ id: 4, consumer: 'my-memo', envelope: { envelope: { source: '+1999', timestamp: 13 } } }); // not ours: acked, ignored
  const handled = [];
  let fail = true;
  const handle = async (msg) => {
    if (msg.body === 'videos' && fail) { fail = false; throw new Error('boom'); }
    handled.push(msg.body);
  };
  assert.equal(await pullCloud({ query, account: ME, memoGroupId: GROUP, handle }), 1);
  assert.deepEqual(handled, ['status']);
  assert.equal(db.inbox[1].acked_at, undefined);
  assert.equal(await pullCloud({ query, account: ME, memoGroupId: GROUP, handle }), 2);
  assert.deepEqual(handled, ['status', 'videos']);
  assert.equal(db.inbox[3].acked_at, 'now');
  assert.equal(db.inbox[2].acked_at, undefined); // another consumer's row is never touched
});

test('queue sender: one outbox row per message, retried with the same key, never twice', async () => {
  const { db, query } = fakeQueue();
  const logs = [];
  let k = 0;
  const send = makeQueueSender({ query, log: (l) => logs.push(l), groupId: GROUP, backoffMs: 1, newKey: () => `my-memo:${++k}`, watchMs: 0 });
  db.failInserts = 1;
  assert.equal(await send('[My Memo] hello\nsecond line'), true);
  assert.equal(await send('[My Memo] again'), true);
  assert.deepEqual(db.outbox.map((r) => [r.requested_by, r.target_kind, r.dedupe_key]), [
    ['my-memo', 'my_memo_group', 'my-memo:1'], ['my-memo', 'my_memo_group', 'my-memo:2']]);
  assert.match(logs.join('\n'), /retrying with the same key/);

  const toSelf = makeQueueSender({ query, log: () => {}, newKey: () => 'my-memo:x', watchMs: 0 });
  await toSelf('hi');
  assert.equal(db.outbox.at(-1).target_kind, 'note_to_self');

  const dry = makeQueueSender({ query: async () => { throw new Error('must not be called'); }, log: () => {}, dryRun: true });
  assert.equal(await dry('x'), true);
});

test('Signal settings: the companion config wins, song-ingest\'s config is only a fallback', () => {
  const si = JSON.stringify({ signalAccount: '+1000', signalCliBin: '/opt/signal-cli', javaHome: '/opt/java' });
  const read = () => si;
  assert.deepEqual(loadSignalSettings('/x/config.json', read), { bin: '/opt/signal-cli', javaHome: '/opt/java', account: '+1000' });
  assert.equal(loadSignalSettings({ songIngestConfig: '/x', signalAccount: '+2000' }, read).account, '+2000');
  const gone = () => { const e = new Error('ENOENT: no such file'); e.code = 'ENOENT'; throw e; };
  // song-ingest has left the Mac: queue mode still starts with the account from our own config.
  assert.deepEqual(loadSignalSettings({ songIngestConfig: '/x', signalAccount: '+2000', signalTransport: 'queue' }, gone),
    { bin: null, javaHome: null, account: '+2000' });
  // ...but file mode cannot send without signal-cli, and says why.
  assert.throws(() => loadSignalSettings({ songIngestConfig: '/x', signalAccount: '+2000' }, gone), /ENOENT/);
});

test('queue connection: TLS on, password only from the caller, never from a file', () => {
  const o = poolOptions({ host: 'h', user: 'signal_hub_mac.ref', caFile: '/ca.crt' }, 'pw', () => 'CA');
  assert.deepEqual([o.host, o.port, o.database, o.user, o.password, o.max], ['h', 5432, 'postgres', 'signal_hub_mac.ref', 'pw', 1]);
  assert.deepEqual(o.ssl, { rejectUnauthorized: true, ca: 'CA' });
  assert.throws(() => poolOptions({ host: 'h', user: 'u' }, null), /no queue password/);
  class FakePool { constructor(opts) { this.opts = opts; } on() {} async query(sql, p) { return { rows: [{ sql, p }] }; } }
  const q = makeQuery({ host: 'h', user: 'u' }, 'pw', { Pool: FakePool });
  return q('select 1', [2]).then((rows) => assert.deepEqual(rows, [{ sql: 'select 1', p: [2] }]));
});

let hasPg = true;
try { require.resolve('pg'); } catch (_) { hasPg = false; }
test('the real pg package loads (queue mode dependency)', { skip: !hasPg && 'pg is not installed: run npm ci in companion/' }, () => {
  assert.equal(typeof require('pg').Pool, 'function');
});
