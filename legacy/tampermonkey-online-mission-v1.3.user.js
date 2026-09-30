// ==UserScript==
// @name         My Memo - Online Mission Autopilot
// @namespace    anthony.mymemo
// @version      1.3
// @description  Daily (or one-click) run of Today's Content on My Memo. Readings wait the full minute; videos open on YouTube, get a Like, and the tab closes.
// @match        https://mm.watv.org/*
// @match        https://www.youtube.com/watch*
// @match        https://www.youtube.com/shorts/*
// @match        https://m.youtube.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_openInTab
// @grant        window.close
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const PENDING_KEY = 'ytPending';   // set by My Memo when it opens a video
  const DONE_KEY = 'ytDone';         // set by YouTube after the Like
  const SAVE_KEY = 'saveAttendance'; // set when all 10 are done; the Online Mission page then saves attendance
  const PENDING_WINDOW_MS = 3 * 60 * 1000;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, timeoutMs, stepMs = 500) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      try { const v = fn(); if (v) return v; } catch (e) { /* keep waiting */ }
      await sleep(stepMs);
    }
    return null;
  }

  // ---------------------------------------------------------------- YouTube side
  if (/youtube\.com$/.test(location.hostname)) {
    const pending = GM_getValue(PENDING_KEY, null);
    if (!pending || Date.now() - pending.ts > PENDING_WINDOW_MS) return; // not opened by the autopilot

    (async () => {
      const findLike = () => {
        const sels = [
          'like-button-view-model button',
          'button[aria-label^="like this video" i]',
          'button[aria-label="I like this" i]',
        ];
        for (const s of sels) {
          const b = [...document.querySelectorAll(s)].find((x) => x.offsetParent !== null);
          if (b) return b;
        }
        return null;
      };
      const btn = await waitFor(findLike, 25000);
      let result = 'no-like-button';
      if (btn) {
        if (btn.getAttribute('aria-pressed') === 'true') {
          result = 'already-liked';
        } else {
          btn.click();
          await sleep(1500);
          result = btn.getAttribute('aria-pressed') === 'true' ? 'liked' : 'clicked';
        }
      }
      GM_setValue(PENDING_KEY, null);
      GM_setValue(DONE_KEY, { ts: pending.ts, result });
      await sleep(800);
      window.close();
    })();
    return;
  }

  // ---------------------------------------------------------------- My Memo side
  const $ = (s, root = document) => root.querySelector(s);
  const visible = (sel) => [...document.querySelectorAll(sel)].find((e) => e.offsetParent !== null);

  // Participate in Online Mission page: after a finished run, click "Save to Online Mission Attendance", then Ok.
  if (location.pathname === '/onlineMission_v2.wmc') {
    const req = GM_getValue(SAVE_KEY, 0);
    if (req && Date.now() - req < 2 * 60 * 1000) {
      GM_setValue(SAVE_KEY, 0);
      (async () => {
        const save = await waitFor(() => visible('#btnOnlineAct'), 15000);
        if (!save) return;
        save.click();
        const ok = await waitFor(() => visible('.uk-modal-close.uk-button-primary'), 10000);
        if (ok) ok.click();
      })();
    }
    return;
  }
  let running = false;
  let stopRequested = false;
  let openedTabs = [];

  // Open YouTube tabs in the background (no popup blocking, no focus stealing).
  const nativeOpen = unsafeWindow.open.bind(unsafeWindow);
  unsafeWindow.open = function (url, name, feats) {
    if (running && url && /youtu/.test(String(url))) {
      const t = GM_openInTab(String(url), { active: false, insert: true });
      openedTabs.push(t);
      return { closed: false, close() { try { t.close(); } catch (e) {} }, focus() {}, blur() {}, postMessage() {}, location: {} };
    }
    return nativeOpen(url, name, feats);
  };

  // ---- panel
  function buildPanel() {
    if ($('#mmAutoPanel')) return;
    const p = document.createElement('div');
    p.id = 'mmAutoPanel';
    p.innerHTML = `
      <style>
        #mmAutoPanel{position:fixed;right:16px;bottom:72px;z-index:2147483647;width:260px;font:13px/1.4 system-ui,sans-serif;
          background:#fff;color:#1f2937;border:1px solid #d1d5db;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.15);overflow:hidden}
        #mmAutoPanel .hd{background:#2f6fed;color:#fff;padding:8px 12px;font-weight:600;display:flex;justify-content:space-between;align-items:center}
        #mmAutoPanel .bd{padding:10px 12px}
        #mmAutoPanel button{border:0;border-radius:8px;padding:8px 10px;font-weight:600;cursor:pointer}
        #mmAutoRun{background:#2f6fed;color:#fff;width:100%}
        #mmAutoStop{background:#fee2e2;color:#b91c1c;width:100%;margin-top:6px;display:none}
        #mmAutoLog{margin-top:8px;max-height:150px;overflow:auto;font-size:12px;color:#4b5563}
        #mmAutoMin{background:transparent;color:#fff;padding:0 4px}
      </style>
      <div class="hd"><span>Online Mission Autopilot</span><button id="mmAutoMin" title="Hide">-</button></div>
      <div class="bd">
        <button id="mmAutoRun">Run all items</button>
        <button id="mmAutoStop">Stop after this item</button>
        <div id="mmAutoLog">Open Today's Content, then press Run.</div>
      </div>`;
    document.body.appendChild(p);
    $('#mmAutoRun').onclick = run;
    $('#mmAutoStop').onclick = () => { stopRequested = true; log('Stopping after this item…'); };
    $('#mmAutoMin').onclick = () => { const b = p.querySelector('.bd'); b.style.display = b.style.display === 'none' ? '' : 'none'; };
  }
  function log(msg) {
    const el = $('#mmAutoLog'); if (!el) return;
    if (el.dataset.started !== '1') { el.innerHTML = ''; el.dataset.started = '1'; }
    const line = document.createElement('div'); line.textContent = msg; el.appendChild(line); el.scrollTop = el.scrollHeight;
  }

  // ---- page helpers
  const activeSlide = () => $('.content-slide.active');
  const currentNum = () => parseInt(($('span.current') || {}).textContent, 10) || 0;
  const completeBtn = () => [...document.querySelectorAll('.mission-complete-btn')].find((b) => b.offsetParent !== null);
  const isDone = () => { const b = completeBtn(); return b && b.disabled; };
  // After item 10 the slider is replaced by "You've completed all today's missions!"
  const allDone = () => /completed all today.s missions/i.test(document.body.innerText);
  const title = () => ((activeSlide() && $('.content-title', activeSlide())) || {}).textContent?.trim() || '';

  // "Mission N completed / Score x2" reward pop-up: click its Ok button whenever it shows.
  function dismissPopups() {
    const ok = [...document.querySelectorAll('button, a, [role="button"]')].find((b) =>
      b.offsetParent !== null && /^ok$/i.test(b.textContent.trim()) && !b.closest('#mmAutoPanel'));
    if (ok) { ok.click(); log('  reward pop-up closed'); return true; }
    return false;
  }

  async function doReading() {
    const thumb = $('.site-thumb', activeSlide()) || $('.content-website-row', activeSlide());
    const timerDone = () => { const t = $('#g_stayTimerText'); return t && t.classList.contains('complete'); };
    thumb.click();
    // The timer label keeps "complete" from the previous reading, so wait for it to reset first.
    const started = await waitFor(() => !timerDone(), 15000, 300);
    if (!started) throw new Error('reading timer did not start');
    log('  reading… waiting 1 minute');
    // The site pauses the timer while this tab is hidden, so wait as long as needed.
    let warned = false;
    while (!timerDone()) {
      if (stopRequested && !running) return;
      if (document.visibilityState === 'hidden' && !warned) {
        log('  ⏸ Paused: keep the My Memo tab in front');
        warned = true;
      }
      if (document.visibilityState === 'visible') warned = false;
      await sleep(1000);
    }
    await sleep(1500);
    const back = $('.iframe-back-btn'); if (back) back.click();
    await sleep(1500);
    // Readings mark themselves done once the timer finishes; Completed is only a fallback.
    if (!isDone()) { const b = completeBtn(); if (b && !b.disabled) b.click(); }
  }

  async function doVideo() {
    const ts = Date.now();
    GM_setValue(DONE_KEY, null);
    GM_setValue(PENDING_KEY, { ts });
    openedTabs = [];
    $('.video-thumb', activeSlide()).click();
    log('  video opened on YouTube, liking…');
    const done = await waitFor(() => { const d = GM_getValue(DONE_KEY, null); return d && d.ts === ts ? d : null; }, 40000, 1000);
    log('  YouTube: ' + (done ? done.result : 'no response (check the tab)'));
    openedTabs.forEach((t) => { try { t.close(); } catch (e) {} });
    GM_setValue(PENDING_KEY, null);
    const reply = $('.action-icon.reply');
    if (reply && !reply.classList.contains('on')) { reply.click(); await sleep(700); }
    const b = completeBtn(); if (b && !b.disabled) b.click();
  }

  async function run() {
    if (running) return;
    if (!activeSlide()) { log('Open Today\'s Content first.'); return; }
    running = true; stopRequested = false;
    $('#mmAutoRun').disabled = true; $('#mmAutoStop').style.display = 'block';
    try {
      for (let guard = 0; guard < 15; guard++) {
        dismissPopups();
        const n = currentNum();
        if (!isDone()) {
          const isVideo = !!$('.video-thumb', activeSlide());
          log(`${String(n).padStart(2, '0')}/10 ${isVideo ? '[video]' : '[reading]'} ${title().slice(0, 40)}`);
          if (isVideo) await doVideo(); else await doReading();
          const ok = await waitFor(() => isDone() || allDone(), 8000);
          if (!ok) { log('  Not marked done. Stopped so you can check.'); break; }
          log('  ✓ done');
        }
        await sleep(1000);
        dismissPopups();
        if (n >= 10 || allDone()) { log('All 10 items complete.'); await finish(); break; }
        if (stopRequested) { log('Stopped.'); break; }
        // A reward pop-up can appear after Refresh too; close it while waiting for the next item.
        // Refresh only ever runs on a finished item, so a second try is safe if the first is slow.
        let moved = null;
        for (let attempt = 0; attempt < 2 && !moved; attempt++) {
          if (!isDone()) break;
          $('#btnRefreshRecommend').click();
          moved = await waitFor(() => { dismissPopups(); return currentNum() !== n || allDone(); }, 15000);
        }
        if (!moved) { log('Refresh did not advance. Stopped.'); break; }
        await sleep(800);
      }
    } catch (e) {
      log('Error: ' + e.message + '. Stopped.');
    } finally {
      running = false;
      $('#mmAutoRun').disabled = false; $('#mmAutoStop').style.display = 'none';
    }
  }

  // Close the last reward pop-up and Today's Content, then go back to the Online Mission page to save attendance.
  async function finish() {
    // The "Mission 10 completed" pop-up can take a moment to appear.
    await waitFor(dismissPopups, 5000);
    await sleep(1000);
    dismissPopups();
    const close = visible('.modal-header .modal-close-btn');
    if (close) { close.click(); await sleep(1200); }
    const back = visible('.btnBack');
    if (!back) { log('Back arrow not found. Save attendance by hand.'); return; }
    GM_setValue(SAVE_KEY, Date.now());
    log('Saving Online Mission attendance…');
    back.click();
  }

  // show the panel whenever Today's Content is on screen
  setInterval(() => { if ($('.mission-content-slider')) buildPanel(); }, 1500);

  // ---- daily auto-run: the 1 AM Mac timer opens the Stage Map with #autorun
  if (location.pathname === '/onlineMissionStageMap.wmc' && location.hash === '#autorun') {
    history.replaceState(null, '', location.pathname); // a manual reload will not start another run
    (async () => {
      // The site only counts reading time while the page is visible (screen unlocked, window not covered).
      await waitFor(() => document.visibilityState === 'visible', 24 * 60 * 60 * 1000, 2000);
      await sleep(2000);
      const stage = await waitFor(() => visible('.stage-item.step-current'), 20000);
      if (!stage) return;
      stage.click();
      const ready = await waitFor(() => activeSlide() || allDone(), 20000);
      buildPanel();
      if (!ready) { log('Auto-run: Today\'s Content did not open.'); return; }
      if (allDone()) { log('Auto-run: all of today\'s missions were already done.'); return; }
      log('Auto-run started.');
      run();
    })();
  }
})();
