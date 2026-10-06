'use strict';

// Sends Signal messages, to the "My Memo" group when config.memoGroupId is set, else as a
// Note-to-Self (the fallback: removing the id restores it), through the signal-cli that song-ingest already
// links to Anthony's account. Same discipline as church-announcements' signal-send.js:
// a timeout, and a retry when a concurrent `receive` briefly holds signal-cli's lock.
// Sends are queued one at a time so two never race each other.

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');

const LOCK_RE = /config file is in use|database is locked|account is already in use|lock/i;
const home = (p) => String(p || '').replace(/^~(?=\/|$)/, os.homedir());

// The account number and signal-cli paths. The companion's own config wins (signalAccount,
// signalCliBin, javaHome, usually in the Git-ignored config.local.json); song-ingest's config is
// the fallback for anything not set there. In queue mode only the account is needed, so the
// companion keeps starting after song-ingest has left the Mac. Accepts the old argument
// (the song-ingest config path as a string) too.
function loadSignalSettings(cfg, readFile = (p) => fs.readFileSync(p, 'utf8')) {
  const own = typeof cfg === 'string' ? { songIngestConfig: cfg } : (cfg || {});
  let si = {};
  let siError = null;
  if (own.songIngestConfig) {
    try { si = JSON.parse(readFile(home(own.songIngestConfig))); } catch (e) { siError = e; }
  }
  const account = own.signalAccount || si.signalAccount;
  const bin = own.signalCliBin || si.signalCliBin;
  const javaHome = own.javaHome || si.javaHome;
  const queue = own.signalTransport === 'queue';
  if (!account || (!queue && !bin)) {
    throw siError || new Error('Signal settings missing: set signalAccount (and signalCliBin for file mode) in companion/config.local.json');
  }
  return { bin: bin ? home(bin) : null, javaHome: javaHome ? home(javaHome) : null, account: String(account) };
}

// On 2026-09-30 the first two real sends hung silently and were lost. The cause was the
// LaunchAgent's ProcessType Background: macOS throttled signal-cli (Java) until it never finished.
// The LaunchAgent is Standard now (the same send finishes in about 6 seconds). Input stays closed
// like church-announcements' sender, the limit is 3 minutes, and -v leaves signal-cli's last
// lines in the log if a send ever stalls again.
function sendArgs(settings, groupId, text) {
  const to = groupId ? ['-g', String(groupId)] : ['--note-to-self'];
  return ['-v', '-a', settings.account, 'send', ...to, '-m', text];
}

function makeSender({ settings, log, dryRun, groupId = null, retries = 3, backoffMs = 20000, timeoutMs = 180000 }) {
  let chain = Promise.resolve();

  function once(text) {
    return new Promise((resolve) => {
      const env = { ...process.env, JAVA_HOME: settings.javaHome };
      const child = spawn(settings.bin, sendArgs(settings, groupId, text),
        { env, stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
      let killed = false;
      const timer = setTimeout(() => { killed = true; child.kill(); }, timeoutMs);
      child.on('error', (e) => { clearTimeout(timer); resolve({ err: { code: e.code, killed: false }, stderr: e.message }); });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ err: code === 0 && !killed ? null : { code, killed }, stderr });
      });
    });
  }

  async function send(text) {
    if (dryRun) {
      log('[signal] (dry run) would send: ' + text.replace(/\n/g, ' / '));
      return true;
    }
    for (let attempt = 1; attempt <= retries; attempt++) {
      const started = Date.now();
      const { err, stderr } = await once(text);
      const secs = Math.round((Date.now() - started) / 1000);
      if (!err) {
        log(`[signal] sent in ${secs}s: ${text.split('\n')[0]}`);
        return true;
      }
      if (err.killed) {
        // Never resend after a timeout: the message may already be on Anthony's phone.
        const tail = stderr.trim().split('\n').slice(-3).join(' | ');
        log(`[signal] no answer after ${secs}s, stopped waiting (it may still have been delivered): ${text.split('\n')[0]}` +
          (tail ? ` -- signal-cli last said: ${tail}` : ' -- signal-cli printed nothing'));
        return false;
      }
      const said = stderr.trim().split('\n').filter((l) => !/ (DEBUG|INFO|TRACE) /.test(l)); // -v chatter aside
      const why = said.pop() || `exit ${err.code}`;
      if (LOCK_RE.test(said.concat(why).join('\n')) && attempt < retries) {
        log(`[signal] busy, retrying in ${backoffMs / 1000}s: ${why}`);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      log('[signal] send failed: ' + why);
      return false;
    }
    return false;
  }

  // Queue: each message waits for the one before it.
  return (text) => {
    const p = chain.then(() => send(text));
    chain = p.catch(() => {});
    return p;
  };
}

// Queue mode (config signalTransport "queue"): replies go to Supabase table signal_hub.outbox and
// the cloud Signal hub sends them through its signal-cli daemon. Each message gets one dedupe_key,
// and the hub sends a key at most once, so retrying the insert after a network error can never
// send twice (the same rule as never resending after a timeout, above).
// query(sql, params) -> rows. watch: log "sent" when the hub marks the row (needs select on our rows).
function makeQueueSender({ query, log, dryRun, groupId = null, retries = 3, backoffMs = 5000,
  newKey = () => 'my-memo:' + crypto.randomUUID(), watchMs = 2 * 60 * 1000, pollMs = 5000 }) {
  let chain = Promise.resolve();
  let canWatch = true;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const first = (text) => text.split('\n')[0];

  async function watch(key, text) {
    const end = Date.now() + watchMs;
    while (canWatch && Date.now() < end) {
      await sleep(pollMs);
      let rows;
      try {
        rows = await query('select sent_at, status, error from signal_hub.outbox where dedupe_key = $1', [key]);
      } catch (e) {
        canWatch = false; // e.g. no select grant: queueing still works, we just can't see the send
        log('[signal] cannot read send status from the queue: ' + e.message);
        return;
      }
      const r = rows && rows[0];
      if (r && r.sent_at) { log('[signal] sent by the cloud hub: ' + first(text)); return; }
      if (r && r.error) { log(`[signal] the cloud hub could not send (${r.error}): ${first(text)}`); return; }
    }
    if (canWatch) log('[signal] still queued after 2 minutes (the hub sends it when it can): ' + first(text));
  }

  async function send(text) {
    if (dryRun) {
      log('[signal] (dry run) would queue: ' + text.replace(/\n/g, ' / '));
      return true;
    }
    const key = newKey();
    const target = groupId ? 'my_memo_group' : 'note_to_self';
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        await query(
          'insert into signal_hub.outbox (requested_by, target_kind, body, dedupe_key) values ($1, $2, $3, $4) on conflict (dedupe_key) do nothing',
          ['my-memo', target, text, key]);
        log('[signal] queued: ' + first(text));
        watch(key, text).catch(() => {});
        return true;
      } catch (e) {
        if (attempt < retries) {
          log(`[signal] queue insert failed, retrying with the same key: ${e.message}`);
          await sleep(backoffMs);
        } else {
          log('[signal] queue insert failed: ' + e.message);
        }
      }
    }
    return false;
  }

  return (text) => {
    const p = chain.then(() => send(text));
    chain = p.catch(() => {});
    return p;
  };
}

module.exports = { loadSignalSettings, makeSender, makeQueueSender, sendArgs };
