'use strict';

// Sends Signal messages, to the "My Memo" group when config.memoGroupId is set, else as a
// Note-to-Self (the fallback: removing the id restores it), through the signal-cli that song-ingest already
// links to Anthony's account. Same discipline as church-announcements' signal-send.js:
// a timeout, and a retry when a concurrent `receive` briefly holds signal-cli's lock.
// Sends are queued one at a time so two never race each other.

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');

const LOCK_RE = /config file is in use|database is locked|account is already in use|lock/i;
const home = (p) => String(p || '').replace(/^~(?=\/|$)/, os.homedir());

function loadSignalSettings(songIngestConfigPath) {
  const c = JSON.parse(fs.readFileSync(home(songIngestConfigPath), 'utf8'));
  return { bin: home(c.signalCliBin), javaHome: home(c.javaHome), account: String(c.signalAccount) };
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

module.exports = { loadSignalSettings, makeSender, sendArgs };
