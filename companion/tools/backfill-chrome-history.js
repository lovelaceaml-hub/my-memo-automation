#!/usr/bin/env node
'use strict';

// One-off backfill: copies the Online Mission YouTube videos from Chrome Profile 5's own
// history into companion/data/online-mission.jsonl, for days before the recorder existed.
// Only church videos are taken (title or channel names WATV / WMSCOG / Church of God /
// Heavenly Mother...). Titles Chrome never saw (the tab closed too fast) come from
// YouTube's public oEmbed lookup.
//
//   node companion/tools/backfill-chrome-history.js 2026-09-27 [2026-09-30]
//
// Chrome keeps its History database locked while it runs, so a copy is read.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { History } = require('../lib/history.js');
const D = require('../lib/dates.js');

const [from, to = '9999-12-31'] = process.argv.slice(2);
if (!/^\d{4}-\d\d-\d\d$/.test(from || '')) {
  console.error('usage: backfill-chrome-history.js YYYY-MM-DD [YYYY-MM-DD]');
  process.exit(2);
}

const CHURCH = /WMSCOG|World Mission Society|Church of God|Heavenly Mother|God the Mother|Ahnsahnghong|Elohim|WATV|ASEZ|Passover/i;
const src = path.join(os.homedir(), 'Library/Application Support/Google/Chrome/Profile 5/History');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-chrome-'));
fs.copyFileSync(src, path.join(tmp, 'History'));
if (fs.existsSync(src + '-wal')) fs.copyFileSync(src + '-wal', path.join(tmp, 'History-wal'));

const db = new DatabaseSync(path.join(tmp, 'History'), { readOnly: true });
const rows = db.prepare(`
  SELECT v.visit_time / 1000 AS t, u.url AS url, u.title AS title
  FROM visits v JOIN urls u ON u.id = v.url
  WHERE u.url LIKE 'https://www.youtube.com/watch%' OR u.url LIKE 'https://m.youtube.com/watch%'
  ORDER BY v.visit_time`).all();
db.close();
fs.rmSync(tmp, { recursive: true, force: true });

async function oembed(url) {
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url));
    return r.ok ? await r.json() : null;
  } catch (_) {
    return null;
  }
}

(async () => {
  const history = new History(path.join(__dirname, '..', 'data', 'online-mission.jsonl'));
  const seen = new Set();
  let added = 0;
  for (const row of rows) {
    const when = new Date(row.t + Date.UTC(1601, 0, 1)); // Chrome counts milliseconds (here) from 1601
    const date = D.ymdIn('America/Los_Angeles', when);
    if (date < from || date > to) continue;
    const id = (row.url.match(/[?&]v=([\w-]+)/) || [])[1];
    if (!id || seen.has(date + id)) continue;
    seen.add(date + id);
    const url = `https://www.youtube.com/watch?v=${id}`;
    let title = String(row.title || '').replace(/\s+-\s+YouTube$/, '').trim();
    let author = '';
    if (!title || title === 'YouTube') {
      const o = await oembed(url);
      title = (o && o.title) || '';
      author = (o && o.author_name) || '';
    }
    if (!CHURCH.test(title + ' ' + author)) {
      const o = author ? null : await oembed(url);
      if (!o || !CHURCH.test(o.title + ' ' + o.author_name)) continue;
      title = title || o.title;
    }
    if (history.add({ date, kind: 'video', title: title || url, url, at: when.toISOString(), source: 'chrome-history' })) {
      added++;
      console.log(`${date}  ${title}`);
    }
  }
  console.log(`${added} video(s) added.`);
})();
