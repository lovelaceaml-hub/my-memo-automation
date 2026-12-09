'use strict';

// One small JSON file holds everything the companion remembers. Writes are atomic
// (temp file, then rename) so a crash never leaves half a file behind.

const fs = require('fs');
const path = require('path');

const EMPTY = () => ({
  jobs: [],          // Daily Activity Memo jobs, newest last
  missions: {},      // date -> what the Online Mission autopilot reported
  reminded: {},      // date -> when the evening reminder went out
  skipped: {},       // date -> true when Anthony said "memo skip"
  filled: {},        // date -> true when the extension saw that day's memo already filled in
  notices: {},       // key -> when a one-off warning was sent (signed out, stopped run, ...)
  seen: [],          // Signal message timestamps already handled
  held: [],          // messages waiting for quiet hours to end
  commented: {},     // Online Mission video link -> when Anthony ticked "I commented"
  chores: {},        // "date:chore" -> a scheduled reminder or check and where it stands (chores.js)
  settings: {},      // Anthony's changes to the schedule, his own reminders, night-time, default tools
  ext: {},           // what the Chrome extension last told us (lastSeen, signedIn, version, majors)
  cloudRuns: {},     // date -> the last cloud Online Mission record pulled from GitHub (cloudsync.js)
  nextId: 1,
});

class Store {
  constructor(file) {
    this.file = file;
    this.data = EMPTY();
    try {
      this.data = { ...EMPTY(), ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }

  save() {
    const d = this.data;
    if (d.jobs.length > 300) d.jobs = d.jobs.slice(-300);
    if (d.seen.length > 500) d.seen = d.seen.slice(-500);
    for (const key of ['missions', 'reminded', 'skipped', 'filled', 'notices', 'cloudRuns']) prune(d[key], 60);
    prune(d.chores, 600);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(d, null, 1));
    fs.renameSync(tmp, this.file);
  }
}

// Keep only the newest `keep` keys (keys are dates or date-prefixed, so they sort).
function prune(obj, keep) {
  const keys = Object.keys(obj).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - keep))) delete obj[k];
}

// A plain JSON file read whole and written atomically. A missing or unreadable file reads as {}.
// `indent` is passed to JSON.stringify (0 writes compact JSON, as the group status state is).
function jsonStore(file, indent = 1) {
  return {
    read() { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return {}; } },
    write(all) { fs.writeFileSync(file + '.tmp', JSON.stringify(all, null, indent)); fs.renameSync(file + '.tmp', file); },
  };
}

module.exports = { Store, jsonStore };
