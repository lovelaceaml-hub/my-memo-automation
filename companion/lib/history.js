'use strict';

// A lasting record of every Online Mission item: one JSON line per item in
// data/online-mission.jsonl (date, number, video or reading, title, link, result).
// Anthony uses it to go back to the videos and leave a real comment.

const fs = require('fs');
const path = require('path');

// One key per piece of content, so the same video found twice (recorder and a Chrome
// history backfill) is kept once.
function keyOf(url) {
  const s = String(url || '');
  const yt = s.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/)([\w-]{6,})/);
  return yt ? 'yt:' + yt[1] : s.replace(/^https?:\/\//, '').replace(/[#?].*$/, '').replace(/\/+$/, '');
}

class History {
  constructor(file) {
    this.file = file;
  }

  all() {
    let text = '';
    try { text = fs.readFileSync(this.file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const out = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch (_) { /* skip a damaged line */ }
    }
    return out;
  }

  // Adds an item unless that content is already recorded for that date. Returns true if added.
  add(item) {
    if (!/^\d{4}-\d\d-\d\d$/.test(item.date) || !item.url) return false;
    const key = keyOf(item.url);
    if (this.all().some((r) => r.date === item.date && keyOf(r.url) === key)) return false;
    const rec = {
      date: item.date,
      n: Number.isInteger(item.n) ? item.n : null,
      kind: item.kind === 'video' ? 'video' : 'reading',
      title: String(item.title || '').slice(0, 300),
      url: String(item.url).slice(0, 500),
      result: item.result ? String(item.result).slice(0, 60) : null,
      at: item.at || new Date().toISOString(),
      source: item.source || 'autopilot',
    };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.appendFileSync(this.file, JSON.stringify(rec) + '\n');
    return true;
  }

  // Newest day first; within a day, in the order they were done.
  recent(fromDate) {
    return this.all()
      .filter((r) => r.date >= fromDate)
      .sort((a, b) => (a.date === b.date ? (a.n ?? 99) - (b.n ?? 99) || a.at.localeCompare(b.at) : b.date.localeCompare(a.date)));
  }

  videos(date) {
    return this.recent(date).filter((r) => r.date === date && r.kind === 'video');
  }

  lastVideoDate(onOrBefore) {
    const dates = this.all().filter((r) => r.kind === 'video' && r.date <= onOrBefore).map((r) => r.date).sort();
    return dates.length ? dates[dates.length - 1] : null;
  }
}

module.exports = { History, keyOf };
