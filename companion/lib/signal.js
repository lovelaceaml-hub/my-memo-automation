'use strict';

// Sends Signal Note-to-Self messages through the signal-cli that song-ingest already
// links to Anthony's account. Same discipline as church-announcements' signal-send.js:
// a timeout, and a retry when a concurrent `receive` briefly holds signal-cli's lock.
// Sends are queued one at a time so two never race each other.

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');

const LOCK_RE = /config file is in use|database is locked|account is already in use|lock/i;
const home = (p) => String(p || '').replace(/^~(?=\/|$)/, os.homedir());

function loadSignalSettings(songIngestConfigPath) {
  const c = JSON.parse(fs.readFileSync(home(songIngestConfigPath), 'utf8'));
  return { bin: home(c.signalCliBin), javaHome: home(c.javaHome), account: String(c.signalAccount) };
}

// signal-cli can take over a minute on a send (Java start-up, then the send itself). On
// 2026-09-30 a 60-second limit cut one off after the message had already been delivered.
function makeSender({ settings, log, dryRun, retries = 3, backoffMs = 20000, timeoutMs = 180000 }) {
  let chain = Promise.resolve();

  function once(text) {
    return new Promise((resolve) => {
      const env = { ...process.env, JAVA_HOME: settings.javaHome };
      execFile(settings.bin, ['-a', settings.account, 'send', '--note-to-self', '-m', text],
        { env, timeout: timeoutMs }, (err, _stdout, stderr) => resolve({ err, stderr: String(stderr || '') }));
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
        log(`[signal] no answer after ${secs}s, stopped waiting (it may still have been delivered): ${text.split('\n')[0]}`);
        return false;
      }
      const why = stderr.trim().split('\n').pop() || `exit ${err.code}`;
      if (LOCK_RE.test(stderr) && attempt < retries) {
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

module.exports = { loadSignalSettings, makeSender };
