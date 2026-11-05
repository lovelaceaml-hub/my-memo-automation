#!/usr/bin/env node
// My Memo Online Mission, cloud runner (GitHub Actions, .github/workflows/online-mission.yml).
//
//   MODE=probe  sign in, open the Stage Map and Today's Content, read the current item and the
//               attendance page, map the selectors, sign out. Clicks no item and saves nothing.
//   MODE=run    sign in and do all 10 items (readings wait the site's real 1:00 timer; videos get
//               the reply icon and Completed, no YouTube Like, no heart), save attendance, prove it.
//
// Env: MM_ID, MM_PASSWORD, MM_COMMON_KEY, MM_PIN (secrets; never logged), MODE, MM_RUNS_DIR (a checkout
// of branch mm-runs; the record goes to runs/YYYY-MM-DD.json there), OUT_DIR (screenshots,
// result.json), SCHEDULED=1 for cron runs, GITHUB_RUN_ID, GITHUB_OUTPUT.
// Run it headed under a virtual display: xvfb-run -a node cloud/online-mission.mjs
//
// Boundary (Anthony, 2026-10-05, decisions D1 and D2): typing the three values is allowed for this
// runner only. No visibility or focus override, no timer skip, no user-agent or webdriver spoofing.
// No Playwright trace of the sign-in step; no storageState is saved.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { MissionRunner, Stop } from './lib/mission.mjs';
import {
  TZ, churchDate, churchHour, readRecord, writeRecord, decide, newRecord, succeeded, beatOf, mergeItems,
} from './lib/record.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { finishedOnOpen } = createRequire(import.meta.url)('../extension/shared/mission-selectors.js');

export function baseUrl(env = process.env) {
  const b = env.MM_BASE_URL;
  // Only a local test server may replace the real site.
  if (b && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(b)) return b;
  return 'https://mm.watv.org';
}

function setOutput(env, values) {
  if (!env.GITHUB_OUTPUT) return;
  const lines = Object.entries(values).map(([k, v]) => `${k}=${String(v ?? '').replace(/[\r\n]+/g, ' ')}`);
  fs.appendFileSync(env.GITHUB_OUTPUT, lines.join('\n') + '\n');
}

export async function main({ env = process.env, launch = null, now = () => new Date(), log = (m) => console.log(`${new Date().toISOString()} ${m}`) } = {}) {
  const mode = env.MODE === 'run' ? 'run' : 'probe';
  const outDir = path.resolve(env.OUT_DIR || path.join(HERE, 'out'));
  const runsDir = path.resolve(env.MM_RUNS_DIR || outDir);
  const shotsDir = path.join(outDir, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });

  const date = churchDate(now());
  const existing = readRecord(runsDir, date, mode);
  const go = decide({ mode, existing, scheduled: env.SCHEDULED === '1', hour: churchHour(now()) });
  if (!go.go) {
    log(`nothing to do for ${date} (${mode}): ${go.why}`);
    const ok = mode === 'probe' ? true : !!existing && succeeded(existing);
    fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify({ date, mode, skipped: true, why: go.why, ok }, null, 1));
    setOutput(env, { skipped: 'true', status: existing ? existing.status : 'none', detail: go.why, beat_status: ok ? 'ok' : 'warn', beat_detail: `skipped: ${go.why}`, record: '' });
    return 0;
  }

  const rec = newRecord({ date, mode, existing, now: now(), runId: env.GITHUB_RUN_ID || null });
  const t0 = Date.now();
  let browser = null;
  let page = null;
  let runner = null;
  const shot = async (name, { login = false } = {}) => {
    if (!page) return;
    try {
      // On the sign-in page every box is masked, so the ID (and anything typed) never shows.
      await page.screenshot({ path: path.join(shotsDir, `${name}.png`), fullPage: false, mask: login ? [page.locator('input')] : [] });
      if (!login) fs.writeFileSync(path.join(shotsDir, `${name}.html`), await page.content());
    } catch (e) {
      log(`screenshot ${name} failed: ${e.message}`);
    }
  };

  try {
    const { chromium } = launch ? { chromium: null } : await import('playwright');
    // Headed Chromium on the virtual display: a real window, honest user agent, nothing hidden.
    browser = launch ? await launch() : await chromium.launch({ headless: env.MM_HEADLESS === '1' });
    const context = await browser.newContext({ timezoneId: TZ, locale: 'en-US', viewport: { width: 1280, height: 900 } });
    page = await context.newPage();
    runner = new MissionRunner(page, {
      base: baseUrl(env), log, shot,
      readingLimitMs: +env.READING_LIMIT_MS || 5 * 60 * 1000,
    });

    await runner.signIn({ id: env.MM_ID, password: env.MM_PASSWORD, commonKey: env.MM_COMMON_KEY, pin: env.MM_PIN });
    rec.pcNotice = runner.pcNotice ? runner.pcNotice.seen : false;
    if (env.MM_TRACE === '1') await context.tracing.start({ screenshots: true, snapshots: true }); // after sign-in only

    const st = await runner.openToday();
    rec.visibility = st.visibility;

    if (mode === 'probe') {
      rec.loginForm = runner.loginMap;
      rec.selectors = await runner.mapSelectors();
      rec.current = st.allDone ? { allDone: true } : {
        n: st.num, kind: st.item && st.item.kind, title: st.item && st.item.title.slice(0, 300),
        isDone: st.isDone,
      };
      await shot('stage-map');
      rec.attendancePage = await runner.mapAttendance();
      await shot('attendance-page');
      rec.signedOut = await runner.signOut();
      rec.status = 'probe-ok';
      rec.detail = `signed in, Stage Map read (item ${st.allDone ? 'all done' : st.num}, page ${st.visibility})`;
    } else {
      // All 10 done already (by an earlier run tonight, or by hand): My Memo opens on a finished item.
      const alreadyDone = finishedOnOpen(st);
      if (alreadyDone) log('all of today\'s items are already done; saving attendance');
      else await runner.runItems();
      Object.assign(rec, mergeItems(existing, runner.items, runner.counts.liked));
      rec.itemsDone = rec.items.length;
      await runner.leaveToday();
      const saved = await runner.saveAttendance();
      rec.attendanceSaved = true;
      rec.attendanceConfirmed = saved.confirmed;
      rec.attendanceText = saved.text;
      rec.status = alreadyDone ? 'already-done' : 'saved';
      rec.detail = alreadyDone ? 'items were already done; attendance saved' : null;
    }
  } catch (e) {
    const stop = e instanceof Stop ? e : new Stop('stopped', e.message.split('\n')[0].slice(0, 200));
    rec.status = stop.status;
    rec.detail = stop.detail;
    if (runner) { Object.assign(rec, mergeItems(existing, runner.items, runner.counts.liked)); rec.itemsDone = rec.items.length; }
    if (runner && runner.loginMap && mode === 'probe') rec.loginForm = runner.loginMap;
    if (runner && runner.afterSave) rec.afterSave = runner.afterSave;
    // Both sign-in screens count: the full one (/login.wmc) and the PIN screen (/chk_personal_pwd.wmc),
    // so a failure there is masked and its page is never kept (review 2026-11-03).
    const onLogin = page && (/\/login\.wmc|\/chk_personal_pwd\.wmc/.test(page.url()) ||
      (await page.locator('#chkPw').isVisible().catch(() => false)));
    await shot('failed', { login: onLogin });
    log(`stopped: ${rec.status}: ${rec.detail}`);
  } finally {
    try {
      if (page && env.MM_TRACE === '1') await page.context().tracing.stop({ path: path.join(outDir, 'trace.zip') }).catch(() => {});
      if (browser) await browser.close();
    } catch (_) { /* closing anyway */ }
  }

  rec.finishedAt = new Date().toISOString();
  rec.durationS = Math.round((Date.now() - t0) / 1000);
  if (runner && runner.dialogs.length) rec.dialogs = runner.dialogs.map((d) => ({ type: d.type, message: d.message }));
  const file = writeRecord(runsDir, rec);
  const ok = succeeded(rec);
  const b = beatOf(rec);
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify({ date, mode, status: rec.status, ok, detail: rec.detail, beat: b }, null, 1));
  setOutput(env, { skipped: 'false', status: rec.status, detail: rec.detail || '', beat_status: b.status, beat_detail: b.detail, record: path.relative(runsDir, file), duration_s: rec.durationS });
  log(`${mode} ${date}: ${rec.status}${rec.detail ? ' (' + rec.detail + ')' : ''}; record ${file}`);
  return ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (e) => { console.error(e && e.stack); process.exit(2); });
}
