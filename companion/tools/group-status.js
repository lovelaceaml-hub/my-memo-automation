#!/usr/bin/env node
'use strict';

// Build the group status by hand: prints the week's Sunday text; with --publish also pushes it.
// Normally the companion does this every night (lib/groupstatus.js).

const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('../lib/dates.js');
const G = require('../lib/groupstatus.js');
const { ghToken } = require('../lib/cloudsync.js');

const DIR = path.resolve(__dirname, '..');
const json = (p, or) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return or; } };
const cfg = { ...json(path.join(DIR, 'config.json'), {}), ...json(path.join(DIR, 'config.local.json'), {}) };
const data = (f) => json(path.join(DIR, 'data', f), {});
const c = cfg.groupStatus;
const today = D.ymdIn(cfg.timezone);

let prayer = [];
try { prayer = G.readZoomFolder(c.prayerFolder.replace(/^~/, os.homedir())); } catch (e) { console.error('Prayer reports not read:', e.message); }
const goals = data('group-status-state.json').goals || {};
const status = G.buildStatus({
  groupDays: data('group-activity.json'), unitDays: data('unit-activity.json'), evals: data('evaluations.json').rows || [],
  education: data('education-status.json'), subjects: data('education-subjects.json'), records: data('records.json'), extras: [...(cfg.groupExtraMembers || []), ...(goals.addMembers || [])],
  aliases: goals.aliases || {}, prayer, today,
});

(async () => {
  console.log(`Members: ${status.roster.length}; days: ${new Set(status.daily.map((r) => r.date)).size}; Zoom names outside the group: ${new Set(status.zoom.map((z) => z.name)).size}`);
  console.log(G.weeklySummary(status, D.addDays(G.weekOf(today), -7), goals));
  if (process.argv.includes('--publish')) {
    const changed = await G.publish({ repo: c.repo, branch: c.branch, files: G.statusFiles(status), token: ghToken() });
    console.log(`Pushed: ${changed} file(s) changed`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
