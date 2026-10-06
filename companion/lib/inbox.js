'use strict';

// Reads the Note-to-Self messages, and Anthony's messages in his one-member "My Memo" Signal
// group (config.memoGroupId), that song-ingest copies ("tees") into our inbox folder.
// song-ingest is the only program allowed to read Signal on this Mac, so we never
// run our own receive. Each file is one raw signal-cli envelope.

const fs = require('fs');
const path = require('path');
const { isMemoMessage } = require('./parse.js');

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

// Anthony's own synced message in the "My Memo" group. Nobody else is in it.
function memoChat(env, account, memoGroupId) {
  if (!memoGroupId) return null;
  const e = (env && env.envelope) || env || {};
  const sent = e.syncMessage && e.syncMessage.sentMessage;
  if (!sent) return null;
  const gid = (sent.groupInfo && (sent.groupInfo.groupId || sent.groupInfo.id)) || (sent.groupV2 && sent.groupV2.id) || null;
  if (gid !== memoGroupId) return null;
  const body = String(sent.message || sent.body || '').trim();
  if (!body) return null;
  return { body, ts: e.timestamp || sent.timestamp || null, inGroup: true };
}

// The text to act on, or null. In the My Memo chat the leading word "memo" is optional
// ("status" means "memo status"); the helper's own "[My Memo]" replies are never answered.
// In Note to Self, "memo" is still required, since other programs read Note to Self too.
function memoText(msg) {
  const body = String((msg && msg.body) || '');
  if (msg && msg.inGroup) {
    if (/^\[My Memo\]/.test(body)) return null;
    return isMemoMessage(body) ? body : 'memo ' + body;
  }
  return isMemoMessage(body) ? body : null;
}

// Returns messages ready to handle and removes their files. A file that will not parse
// is retried for a minute (it may still be being written), then set aside in bad/.
function drain(dir, account, now = Date.now(), memoGroupId = null) {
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
    const msg = noteToSelf(env, account) || memoChat(env, account, memoGroupId);
    if (msg) out.push({ ...msg, file: name });
    fs.unlinkSync(file);
  }
  return out;
}

// Queue mode (config signalTransport "queue"): once the Signal hub runs in the cloud, it puts
// My Memo envelopes in Supabase table signal_hub.inbox (consumer "my-memo") instead of our inbox
// folder. Same filters as drain(); each row is acked only AFTER handle() finished, so a crash
// mid-way leaves it for the next pull (the Helper's "seen" list stops a double answer).
// query(sql, params) -> rows. Returns how many rows were acked.
async function pullCloud({ query, account, memoGroupId = null, handle, consumer = 'my-memo', limit = 20, log = () => {} }) {
  const rows = await query(
    'select id, envelope from signal_hub.inbox where consumer = $1 and acked_at is null order by id limit $2',
    [consumer, limit]);
  let acked = 0;
  for (const row of rows || []) {
    let env = row.envelope;
    if (typeof env === 'string') {
      try { env = JSON.parse(env); } catch (_) { env = null; }
    }
    const msg = env && (noteToSelf(env, account) || memoChat(env, account, memoGroupId));
    if (msg) {
      try {
        await handle(msg);
      } catch (e) {
        log(`[inbox] queue row ${row.id} failed, left for the next pull: ${e.message}`);
        break; // keep the order: later rows wait for this one
      }
    }
    await query('update signal_hub.inbox set acked_at = now() where id = $1 and acked_at is null', [row.id]);
    acked++;
  }
  return acked;
}

module.exports = { noteToSelf, memoChat, memoText, drain, pullCloud };
