'use strict';

// Reads the Note-to-Self messages that song-ingest copies ("tees") into our inbox folder.
// song-ingest is the only program allowed to read Signal on this Mac, so we never
// run our own receive. Each file is one raw signal-cli envelope.

const fs = require('fs');
const path = require('path');

// Mirrors church-announcements/envelope.js: a synced sent message with no group whose
// destination is our own account is a Note-to-Self.
function noteToSelf(env, account) {
  const e = (env && env.envelope) || env || {};
  const sent = e.syncMessage && e.syncMessage.sentMessage;
  if (!sent) return null;
  if ((sent.groupInfo && (sent.groupInfo.groupId || sent.groupInfo.id)) || sent.groupV2) return null;
  const dest = sent.destination || sent.destinationNumber || sent.destinationUuid || null;
  const src = e.sourceNumber || e.sourceUuid || e.source || null;
  const mine = dest ? String(dest) === account : String(src) === account;
  if (!mine) return null;
  const body = String(sent.message || sent.body || '').trim();
  if (!body) return null;
  return { body, ts: e.timestamp || sent.timestamp || null };
}

// Returns messages ready to handle and removes their files. A file that will not parse
// is retried for a minute (it may still be being written), then set aside in bad/.
function drain(dir, account, now = Date.now()) {
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const out = [];
  for (const name of names) {
    const file = path.join(dir, name);
    let env;
    try {
      env = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      const age = now - fs.statSync(file).mtimeMs;
      if (age > 60000) {
        fs.mkdirSync(path.join(dir, 'bad'), { recursive: true });
        fs.renameSync(file, path.join(dir, 'bad', name));
      }
      continue;
    }
    const msg = noteToSelf(env, account);
    if (msg) out.push({ ...msg, file: name });
    fs.unlinkSync(file);
  }
  return out;
}

module.exports = { noteToSelf, drain };
