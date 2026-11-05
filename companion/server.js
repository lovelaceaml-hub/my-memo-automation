#!/usr/bin/env node
'use strict';

// My Memo Helper companion. Runs on Anthony's Mac under launchd (com.anthony.mymemo-helper).
//  - Reads "memo ..." Note-to-Self messages, and anything typed in the "My Memo" Signal chat,
//    that song-ingest tees into data/inbox/ (signalTransport "files", today), or that the cloud
//    Signal hub puts in its Supabase queue (signalTransport "queue", after the hub moves).
//  - Pulls the cloud Online Mission run's record from GitHub (lib/cloudsync.js).
//  - Serves jobs to the My Memo Helper Chrome extension on 127.0.0.1 (loopback only,
//    shared token required, web pages refused).
//  - Sends Signal confirmations, the evening reminder and "signed out" warnings.
//  - Hands the extension the My Memo PIN from the Keychain when My Memo asks for it (lib/pin.js).

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const { Store } = require('./lib/store.js');
const { Helper } = require('./lib/core.js');
const { History } = require('./lib/history.js');
const { drain, pullCloud, memoText } = require('./lib/inbox.js');
const { isMemoMessage } = require('./lib/parse.js');
const { loadSignalSettings, makeSender, makeQueueSender } = require('./lib/signal.js');
const { CloudSync, keychainSecret, ghToken } = require('./lib/cloudsync.js');
const { makeQuery } = require('./lib/queue.js');
const { pinRoute } = require('./lib/pin.js');
const { CommentDrafts } = require('./lib/comments.js');
const { GroupStatus, readZoomFolder } = require('./lib/groupstatus.js');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(__dirname, 'data');
const home = (p) => String(p).replace(/^~(?=\/|$)/, os.homedir());
// config.json (in Git) plus config.local.json (Git-ignored, this Mac only: signalAccount,
// signalTransport, anything personal or being switched over).
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
try {
  Object.assign(cfg, JSON.parse(fs.readFileSync(path.join(__dirname, 'config.local.json'), 'utf8')));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
const dryRun = process.env.MMH_DRY_RUN === '1';

function log(msg) {
  console.log(`${new Date().toISOString()} ${msg}`);
}

// ---- shared token, also written into the extension so it can call us -------

function ensureToken() {
  const file = path.join(DATA, 'token');
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  let token = '';
  try { token = fs.readFileSync(file, 'utf8').trim(); } catch (_) { /* first run */ }
  if (!/^[a-f0-9]{48}$/.test(token)) {
    token = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(file, token + '\n', { mode: 0o600 });
  }
  const extCfg = path.join(ROOT, 'extension', 'config.js');
  const body = `// Written by companion/server.js. Not in Git.\nself.MMH_CONFIG = { port: ${cfg.port}, token: '${token}' };\n`;
  let old = '';
  try { old = fs.readFileSync(extCfg, 'utf8'); } catch (_) { /* first run */ }
  if (old !== body) fs.writeFileSync(extCfg, body, { mode: 0o600 });
  return token;
}

const token = ensureToken();
const signal = loadSignalSettings(cfg);

// Signal transport: "files" (song-ingest tee + the Mac's signal-cli, today) or "queue" (the cloud
// hub's Supabase queue). If queue mode cannot start, say so and fall back to files when possible.
let queryQueue = null;
if (cfg.signalTransport === 'queue') {
  try {
    const qc = cfg.signalQueue || {};
    queryQueue = makeQuery(qc, keychainSecret(qc.keychainService || 'signal-hub-mac'), { log });
  } catch (e) {
    log('[queue] queue mode could not start: ' + e.message + (signal.bin ? '; using files mode' : '; Signal is off'));
  }
}
const send = queryQueue
  ? makeQueueSender({ query: queryQueue, log, dryRun, groupId: cfg.memoGroupId || null })
  : signal.bin ? makeSender({ settings: signal, log, dryRun, groupId: cfg.memoGroupId || null })
    : async (text) => { log('[signal] not sent (no Signal transport): ' + text.split('\n')[0]); return false; };
const store = new Store(path.join(DATA, 'state.json'));

function launchChrome() {
  execFile('/usr/bin/open', ['-na', 'Google Chrome', '--args', `--profile-directory=${cfg.chromeProfile}`,
    'https://mm.watv.org/report_day.wmc'], (err) => { if (err) log('[chrome] open failed: ' + err.message); });
}

const history = new History(path.join(DATA, 'online-mission.jsonl'));

// Each member's connected / unconnected count per day, recorded at 9 PM (Our Group Activity).
const groupFile = path.join(DATA, 'group-activity.json');
const groupStore = {
  read() { try { return JSON.parse(fs.readFileSync(groupFile, 'utf8')); } catch (_) { return {}; } },
  write(all) { fs.writeFileSync(groupFile + '.tmp', JSON.stringify(all, null, 1)); fs.renameSync(groupFile + '.tmp', groupFile); },
};

// Sermon evaluations seen on Search for preaching evaluation (the page keeps one month).
const evalFile = path.join(DATA, 'evaluations.json');
const evalStore = {
  read() { try { return JSON.parse(fs.readFileSync(evalFile, 'utf8')); } catch (_) { return {}; } },
  write(all) { fs.writeFileSync(evalFile + '.tmp', JSON.stringify(all, null, 1)); fs.renameSync(evalFile + '.tmp', evalFile); },
};

// Each unit member's activities per day from the Church Activity Record, Anthony included (9:15 PM).
const unitFile = path.join(DATA, 'unit-activity.json');
const unitStore = {
  read() { try { return JSON.parse(fs.readFileSync(unitFile, 'utf8')); } catch (_) { return {}; } },
  write(all) { fs.writeFileSync(unitFile + '.tmp', JSON.stringify(all, null, 1)); fs.renameSync(unitFile + '.tmp', unitFile); },
};

// The last education status read (Friday 6 PM), kept for the group status.
const eduFile = path.join(DATA, 'education-status.json');
const eduStore = {
  read() { try { return JSON.parse(fs.readFileSync(eduFile, 'utf8')); } catch (_) { return {}; } },
  write(all) { fs.writeFileSync(eduFile + '.tmp', JSON.stringify(all, null, 1)); fs.renameSync(eduFile + '.tmp', eduFile); },
};

// The nightly records: attendance, Sabbath School, festival, goals, offline education, notices.
const recordsFile = path.join(DATA, 'records.json');
const recordsStore = {
  read() { try { return JSON.parse(fs.readFileSync(recordsFile, 'utf8')); } catch (_) { return {}; } },
  write(all) { fs.writeFileSync(recordsFile + '.tmp', JSON.stringify(all, null, 1)); fs.renameSync(recordsFile + '.tmp', recordsFile); },
};

// Each member's education subjects, one member at a time (each run replaces the last).
const { addEduMember } = require('./lib/edusubjects.js');
const eduSubjectsFile = path.join(DATA, 'education-subjects.json');
const eduSubjectsStore = {
  read() { try { return JSON.parse(fs.readFileSync(eduSubjectsFile, 'utf8')); } catch (_) { return {}; } },
  write(all) { fs.writeFileSync(eduSubjectsFile + '.tmp', JSON.stringify(all, null, 1)); fs.renameSync(eduSubjectsFile + '.tmp', eduSubjectsFile); },
};

// The same launcher the 1:00 AM timer uses (opens the Stage Map with #mmh-autorun).
function launchMission() {
  execFile('/bin/launchctl', ['kickstart', `gui/${process.getuid()}/com.anthony.mymemo-online-mission`],
    (err) => { if (err) log('[mission] relaunch failed: ' + err.message); });
}

// The cloud Online Mission run's record (GitHub, branch mm-runs). No Keychain token: no-op.
const cs = cfg.cloudSync || {};
const cloudSync = cs.enabled === false || !cs.repo ? null : new CloudSync({
  repo: cs.repo, branch: cs.branch || 'mm-runs', everyMs: (+cs.everyMin || 10) * 60 * 1000, log,
  getToken: () => keychainSecret(cs.keychainService || 'mymemo-github-read') || ghToken(),
});

const helper = new Helper({ store, send, config: cfg, history, groupStore, evalStore, unitStore, eduStore, recordsStore, launchChrome, launchMission, beat: heartbeat, cloudSync, log });
const loginPin = pinRoute({ log });
// Comment drafts for the Past videos page, written in the background one video at a time.
const drafts = new CommentDrafts({ file: path.join(DATA, 'comment-drafts.json'), history, log, config: cfg.commentDrafts || {},
  isCommented: (url) => !!helper.d.commented[url] });

// ---- HTTP API for the extension ---------------------------------------------

function extensionVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'extension', 'manifest.json'), 'utf8')).version;
  } catch (_) {
    return null;
  }
}

function sameToken(given) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readBody(req, max = 65536) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { reject(new Error('too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || '';
  const reply = (code, obj) => {
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
    if (origin.startsWith('chrome-extension://')) {
      Object.assign(headers, {
        'access-control-allow-origin': origin,
        'access-control-allow-headers': 'content-type, x-mmh-token',
        'access-control-allow-methods': 'GET, POST',
      });
    }
    res.writeHead(code, headers);
    res.end(obj === undefined ? '' : JSON.stringify(obj));
  };

  // Web pages always send their Origin; only our extension (or no browser at all) gets in.
  if (origin && !origin.startsWith('chrome-extension://')) return reply(403, { error: 'forbidden' });
  if (req.method === 'OPTIONS') return reply(204);
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/health') return reply(200, { ok: true });
  if (!sameToken(req.headers['x-mmh-token'])) return reply(401, { error: 'bad token' });

  try {
    if (req.method === 'GET' && url.pathname === '/status') {
      return reply(200, { ...helper.publicStatus(), extensionVersion: extensionVersion() });
    }
    if (req.method === 'GET' && url.pathname === '/history') {
      const items = helper.historyList(Math.min(+url.searchParams.get('days') || 60, 400));
      return reply(200, { items: items.map((i) => (i.kind === 'video' ? { ...i, draft: (drafts.get(i.url) || {}).text || null } : i)) });
    }
    if (req.method === 'POST' && url.pathname === '/comment-draft') {
      const body = await readBody(req);
      return reply(200, { ok: drafts.redo(body.url) });
    }
    if (req.method === 'GET' && url.pathname === '/settings') {
      return reply(200, helper.publicSettings());
    }
    if (req.method === 'POST' && url.pathname === '/settings') {
      const r = helper.saveSettings(await readBody(req));
      return reply(r.ok ? 200 : 400, r);
    }
    if (req.method === 'GET' && url.pathname === '/group') {
      return reply(200, { days: groupStore.read() });
    }
    if (req.method === 'GET' && url.pathname === '/unit-activity') {
      return reply(200, { days: unitStore.read() });
    }
    if (req.method === 'GET' && url.pathname === '/evaluations') {
      return reply(200, { rows: evalStore.read().rows || [] });
    }
    if (req.method === 'GET' && url.pathname === '/education-subjects') {
      return reply(200, eduSubjectsStore.read());
    }
    if (req.method === 'POST' && url.pathname === '/education-subjects') {
      const m = await readBody(req, 1024 * 1024);
      if (!m || !m.name) return reply(400, { ok: false });
      eduSubjectsStore.write(addEduMember(eduSubjectsStore.read(), m, new Date().toISOString()));
      return reply(200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/records') {
      return reply(200, recordsStore.read());
    }
    if (req.method === 'POST' && url.pathname === '/page-map/run') {
      const body = await readBody(req);
      return reply(200, { added: helper.mapPages(Array.isArray(body.pages) ? body.pages : []) });
    }
    if (req.method === 'POST' && url.pathname === '/page-map') {
      const body = await readBody(req, 8 * 1024 * 1024);
      if (!/^[a-z0-9-]{1,40}$/.test(body.name || '')) return reply(400, { ok: false });
      const dir = path.join(DATA, 'page-map');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${body.name}.html`), `<!-- ${String(body.path).replace(/--/g, '')} -->\n${String(body.html || '')}`);
      return reply(200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/chores/run') {
      const body = await readBody(req);
      return reply(200, { ok: helper.runChoreNow(String(body.key || '')) });
    }
    if (req.method === 'POST' && url.pathname === '/login-pin') {
      const r = await loginPin(origin);
      return reply(r.status, r.body);
    }
    if (req.method === 'GET' && url.pathname === '/jobs/next') {
      return reply(200, { job: helper.claimNext() });
    }
    let m;
    if (req.method === 'POST' && (m = url.pathname.match(/^\/jobs\/(\d+)\/result$/))) {
      const ok = await helper.jobResult(m[1], await readBody(req));
      return reply(ok ? 200 : 404, { ok });
    }
    if (req.method === 'POST' && (m = url.pathname.match(/^\/jobs\/(\d+)\/progress$/))) {
      const b = await readBody(req);
      const ok = helper.jobProgress(m[1], b.record, b.state || null);
      return reply(ok ? 200 : 404, { ok });
    }
    if (req.method === 'POST' && url.pathname === '/events') {
      await helper.event(await readBody(req));
      return reply(200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/messages') {
      const body = await readBody(req);
      const text = String(body.text || '').trim();
      const withPrefix = isMemoMessage(text) ? text : 'memo ' + text;
      return reply(200, { reply: await helper.handleMessage(withPrefix, 'panel') });
    }
    return reply(404, { error: 'not found' });
  } catch (e) {
    log('[http] ' + req.method + ' ' + url.pathname + ' failed: ' + e.stack);
    return reply(500, { error: e.message });
  }
});

// ---- timers -------------------------------------------------------------------

const handleSignal = async (msg) => {
  const text = memoText(msg);
  if (text) await helper.handleMessage(text, 'signal', msg.ts);
};

let pulling = false;
async function checkInbox() {
  try {
    // The tee folder is always read (empty once song-ingest has left the Mac).
    // One message that fails is logged on its own; the rest of the batch is still handled (review 2026-11-03).
    for (const msg of drain(path.join(DATA, 'inbox'), signal.account, Date.now(), cfg.memoGroupId || null)) {
      try { await handleSignal(msg); } catch (e) { log('[inbox] ' + (msg.file || 'message') + ': ' + e.stack); }
    }
  } catch (e) {
    log('[inbox] ' + e.stack);
  }
  if (!queryQueue || pulling) return;
  pulling = true;
  try {
    await pullCloud({ query: queryQueue, account: signal.account, memoGroupId: cfg.memoGroupId || null, handle: handleSignal, log });
  } catch (e) {
    log('[inbox] queue: ' + e.message);
  } finally {
    pulling = false;
  }
}

// One line in ~/Automation/heartbeats.jsonl (read by Watchman and fleet-health). Job
// "mymemo-helper" is the companion itself; "mymemo-online-mission" is written by the Helper only
// for a real outcome (attendance saved, or not saved with the reason).
function heartbeat(job, ok, detail) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const ts = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  const line = JSON.stringify({ job, ts, ok: !!ok, detail }).replace(/":/g, '": ').replace(/,"/g, ', "');
  try { fs.appendFileSync(home(cfg.heartbeatsFile), line + '\n'); } catch (e) { log('[heartbeat] ' + e.message); }
}

let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try { await helper.tick(); } catch (e) { log('[tick] ' + e.stack); } finally { ticking = false; }
}

server.on('error', (e) => {
  log('[http] ' + e.message);
  process.exit(1);
});

// The group status: built and pushed nightly, texted on Sunday evening (lib/groupstatus.js).
const groupStatusFile = path.join(DATA, 'group-status-state.json');
const gsCfg = cfg.groupStatus || {};
const groupStatus = !gsCfg.enabled ? null : new GroupStatus({
  config: gsCfg, helper, beat: heartbeat, log, getToken: () => ghToken(),
  readStores: () => ({
    groupDays: groupStore.read(), unitDays: unitStore.read(), evals: evalStore.read().rows || [],
    education: eduStore.read(), subjects: eduSubjectsStore.read(), records: recordsStore.read(), extras: cfg.groupExtraMembers || [],
  }),
  readPrayer: () => readZoomFolder(home(gsCfg.prayerFolder)),
  stateStore: {
    read() { try { return JSON.parse(fs.readFileSync(groupStatusFile, 'utf8')); } catch (_) { return {}; } },
    write(all) { fs.writeFileSync(groupStatusFile + '.tmp', JSON.stringify(all)); fs.renameSync(groupStatusFile + '.tmp', groupStatusFile); },
  },
});

server.listen(cfg.port, '127.0.0.1', () => {
  log(`My Memo Helper companion listening on 127.0.0.1:${cfg.port}${dryRun ? ' (dry run: Signal messages are only logged)' : ''}` +
    `; Signal: ${queryQueue ? 'cloud queue' : 'files'}; cloud run sync: ${cloudSync ? 'on' : 'off'}`);
  heartbeat('mymemo-helper', true, 'started');
  checkInbox();
  setInterval(checkInbox, 15 * 1000);
  setInterval(tick, 60 * 1000);
  setInterval(() => drafts.step().catch((e) => log('[comments] ' + e.message)), 60 * 1000);
  setInterval(() => heartbeat('mymemo-helper', true, 'running'), 30 * 60 * 1000);
  if (groupStatus) setInterval(() => groupStatus.step().catch((e) => log('[group-status] ' + e.message)), 60 * 1000);
});
