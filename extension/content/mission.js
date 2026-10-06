// Online Mission autopilot (was the Tampermonkey script "My Memo - Online Mission Autopilot" v1.3).
// Works through Today's Content: readings wait out the site's real 1-minute timer; videos open on
// YouTube in a background tab, get a Like (never an Unlike), and the tab closes. After item 10 it
// saves Online Mission attendance. The site only counts reading time while the page is visible,
// and this never pretends otherwise.
//
// Daily run: the Mac opens the Stage Map with #mmh-autorun at 1:00 AM (scripts/open-online-mission.sh).

(() => {
  if (window.top !== window || !window.MMH || !MMH.panel) return;
  const { $, $$, sleep, waitFor, visible, send, today } = MMH;
  const ui = MMH.panel.mission;
  const AUTORUN = '#mmh-autorun';
  const path = location.pathname;

  const store = {
    get: async (k, d = null) => ((await chrome.storage.local.get(k))[k] ?? d),
    set: (k, v) => chrome.storage.local.set({ [k]: v }),
  };

  const report = (event) => send({ type: 'mission', event: { date: today(), ...event } });

  // The old Tampermonkey panel would run the same items twice. Hide it and say so once.
  function standDownOldScript() {
    const old = document.getElementById('mmAutoPanel');
    if (!old) return;
    old.remove();
    if (!standDownOldScript.said) {
      standDownOldScript.said = true;
      ui.log('The old Tampermonkey autopilot is still switched on. Please turn it off in Tampermonkey.');
    }
  }
  setInterval(standDownOldScript, 1500);

  // ---- signed out at 1 AM: remember, and start once Anthony signs back in ----
  if (path === '/login.wmc') {
    if (location.hash === AUTORUN) {
      store.set('pendingAutorun', today());
      // login.js may be entering the PIN; warn only if it isn't (or it didn't work).
      Promise.resolve(MMH.loginGate).then(() => send({ type: 'signedOut', context: 'autorun' }));
    }
    return;
  }
  // After signing in, My Memo lands on the home page (or straight back on the Stage Map).
  (async () => {
    if ((await store.get('pendingAutorun')) !== today()) return;
    if (path !== '/main.wmc' && path !== '/onlineMissionStageMap.wmc') return;
    await store.set('pendingAutorun', null);
    if (path === '/main.wmc') location.href = '/onlineMissionStageMap.wmc' + AUTORUN;
    else if (location.hash !== AUTORUN) autorun(); // already on the Stage Map: start here
  })();

  // ---- Participate in Online Mission page: save attendance after a finished run ----
  if (path === '/onlineMission_v2.wmc') {
    (async () => {
      const req = await store.get('saveAttendance', 0);
      if (!req || Date.now() - req > 2 * 60 * 1000) return showIdle();
      await store.set('saveAttendance', 0);
      const save = await waitFor(() => visible('#btnOnlineAct'), 15000);
      if (!save) return ui.log('Could not find "Save to Online Mission Attendance". Please press it by hand.');
      save.click();
      const ok = await waitFor(() => visible('.uk-modal-close.uk-button-primary'), 10000);
      if (ok) ok.click();
      ui.log('Online Mission attendance saved ✓');
      ui.status('Done for today ✓ Attendance saved.');
    })();
  }

  // ---- page helpers (Today's Content) ----
  const activeSlide = () => $('.content-slide.active');
  const currentNum = () => parseInt(($('span.current') || {}).textContent, 10) || 0;
  const completeBtn = () => $$('.mission-complete-btn').find((b) => b.offsetParent !== null);
  const isDone = () => { const b = completeBtn(); return b && b.disabled; };
  const allDone = () => /completed all today.s missions/i.test(document.body.innerText);
  const title = () => ((activeSlide() && $('.content-title', activeSlide())) || {}).textContent?.trim() || '';
  // The slider is on the Stage Map page all along, just hidden until today's stage is opened.
  // What the current item is: My Memo keeps each item's link on its slide (data-key), and a
  // video's thumbnail is YouTube's own image for that video ID.
  function currentItem() {
    const s = activeSlide();
    const video = !!$('.video-thumb', s);
    const img = video && $('.video-thumb img', s);
    const id = img && (img.getAttribute('src') || '').match(/\/vi\/([\w-]+)\//);
    let url = id ? `https://www.youtube.com/watch?v=${id[1]}` : (s.getAttribute('data-key') || '');
    if (url && !/^https?:\/\//.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    return { kind: video ? 'video' : 'reading', title: title(), url };
  }
  const onTodaysContent = () => MMH.shown($('.mission-content-slider'));

  let running = false;
  let stopRequested = false;
  let counts = { readings: 0, videos: 0 };

  // "Mission N completed / Score x2" reward pop-up: click its Ok whenever it shows.
  function dismissPopups() {
    const ok = $$('button, a, [role="button"]').find((b) =>
      b.offsetParent !== null && /^ok$/i.test(b.textContent.trim()));
    if (ok) { ok.click(); ui.log('  reward pop-up closed'); return true; }
    return false;
  }

  async function doReading() {
    const thumb = $('.site-thumb', activeSlide()) || $('.content-website-row', activeSlide());
    const timerDone = () => { const t = $('#g_stayTimerText'); return t && t.classList.contains('complete'); };
    thumb.click();
    // The timer label keeps "complete" from the previous reading, so wait for it to reset first.
    const started = await waitFor(() => !timerDone(), 15000, 300);
    if (!started) throw new Error('the reading timer did not start');
    ui.log('  reading… waiting 1 minute');
    let warned = false;
    while (!timerDone()) {
      if (document.visibilityState === 'hidden' && !warned) {
        ui.log('  ⏸ Paused: keep the My Memo window visible on screen');
        warned = true;
      }
      if (document.visibilityState === 'visible') warned = false;
      await sleep(1000);
    }
    await sleep(1500);
    const back = $('.iframe-back-btn');
    if (back) back.click();
    await sleep(1500);
    // Readings mark themselves done once the timer finishes; Completed is only a fallback.
    if (!isDone()) { const b = completeBtn(); if (b && !b.disabled) b.click(); }
    counts.readings++;
  }

  async function doVideo() {
    let result = null;
    const ts = Date.now();
    await store.set('ytDone', null);
    await send({ type: 'video:expect', ts });
    let opened = null;
    const onOpen = (e) => { opened = e.detail; send({ type: 'video:open', url: e.detail }); };
    document.addEventListener('mmh:open', onOpen);
    document.documentElement.dataset.mmhVideo = '1';
    try {
      $('.video-thumb', activeSlide()).click();
      ui.log('  video opened on YouTube, liking…');
      const done = await waitFor(async () => {
        const d = await store.get('ytDone');
        return d && d.ts === ts ? d : null;
      }, 40000, 1000);
      ui.log('  YouTube: ' + (done ? done.result : 'no answer (check the YouTube tab)'));
      result = { result: done ? done.result : 'no answer', url: opened };
    } finally {
      delete document.documentElement.dataset.mmhVideo;
      document.removeEventListener('mmh:open', onOpen);
      send({ type: 'video:clear' });
    }
    // My Memo's own record of the video: the heart is "Liked", the speech bubble "Commented".
    // They feed the Daily Activity Memo's Online Mission boxes. Press the heart only when the
    // YouTube Like really went through, and never when it is already on (a second press undoes it).
    const liked = result && /liked|Like clicked/.test(result.result);
    const heart = visible('.action-icon.heart');
    if (liked && heart && !heart.classList.contains('on')) { heart.click(); await sleep(700); ui.log('  My Memo heart pressed'); }
    const replyIcon = visible('.action-icon.reply');
    if (replyIcon && !replyIcon.classList.contains('on')) { replyIcon.click(); await sleep(700); }
    const b = completeBtn();
    if (b && !b.disabled) b.click();
    counts.videos++;
    return result;
  }

  async function run() {
    if (running) return;
    if (!activeSlide()) { ui.log("Open Today's Content first."); return; }
    running = true;
    stopRequested = false;
    counts = { readings: 0, videos: 0 };
    await store.set('missionRunning', Date.now());
    showRunning();
    report({ state: 'started' });
    let stoppedWhy = null;
    try {
      for (let guard = 0; guard < 15; guard++) {
        dismissPopups();
        const n = currentNum();
        if (!isDone()) {
          const item = currentItem();
          const isVideo = item.kind === 'video';
          ui.status(`Working on item ${n} of 10…`);
          ui.log(`${String(n).padStart(2, '0')}/10 ${isVideo ? '[video]' : '[reading]'} ${item.title.slice(0, 40)}`);
          const v = isVideo ? await doVideo() : (await doReading(), null);
          const ok = await waitFor(() => isDone() || allDone(), 8000);
          if (!ok) { stoppedWhy = `item ${n} was not marked done`; break; }
          ui.log('  ✓ done');
          // Kept on the Mac so Anthony can go back to the videos and leave a real comment.
          send({ type: 'mission:item', item: { date: today(), n, ...item, url: (v && v.url) || item.url, result: v && v.result } });
          await store.set('missionRunning', Date.now());
        }
        await sleep(1000);
        dismissPopups();
        if (n >= 10 || allDone()) { ui.log('All 10 items complete.'); await finish(); return; }
        if (stopRequested) { ui.log('Stopped.'); ui.status('Stopped. Press Run to carry on.'); return; }
        // Refresh only ever runs on a finished item, so a second try is safe if the first is slow.
        let moved = null;
        for (let attempt = 0; attempt < 2 && !moved; attempt++) {
          if (!isDone()) break;
          $('#btnRefreshRecommend').click();
          moved = await waitFor(() => { dismissPopups(); return currentNum() !== n || allDone(); }, 15000);
        }
        if (!moved) { stoppedWhy = `Refresh did not move past item ${n}`; break; }
        await sleep(800);
      }
      if (!stoppedWhy) stoppedWhy = 'it went round too many times';
    } catch (e) {
      stoppedWhy = e.message;
    } finally {
      running = false;
      await store.set('missionRunning', 0);
      if (stoppedWhy) {
        ui.log(`Stopped: ${stoppedWhy}.`);
        ui.status(`Stopped: ${stoppedWhy}. Check the page, then press Run.`);
        report({ state: 'stopped', detail: stoppedWhy, counts });
      }
      showRunButtons();
    }
  }

  // Close the last pop-up and Today's Content, then save attendance on the Online Mission page.
  async function finish() {
    await waitFor(dismissPopups, 5000);
    await sleep(1000);
    dismissPopups();
    report({ state: 'done', counts });
    ui.status('All 10 items done ✓ Saving attendance…');
    const close = visible('.modal-header .modal-close-btn');
    if (close) { close.click(); await sleep(1200); }
    const back = visible('.btnBack');
    if (!back) { ui.log('Back arrow not found. Please save attendance by hand.'); return; }
    await store.set('saveAttendance', Date.now());
    back.click();
  }

  // ---- panel ----
  function showRunning() {
    ui.buttons([{ label: 'Stop after this item', kind: 'stop', onClick: () => { stopRequested = true; ui.log('Stopping after this item…'); } }]);
  }
  function showRunButtons() {
    if (running) return;
    if (onTodaysContent()) {
      ui.status(allDone() ? 'All of today\'s items are done ✓' : 'Ready. Keep this window visible while it runs (about 10 minutes).');
      ui.buttons(allDone() ? [] : [{ label: 'Run all items', onClick: run }]);
    } else showIdle();
  }
  async function showIdle() {
    const c = await send({ type: 'panel:status' });
    const m = c && c.status && c.status.mission;
    ui.status(!m ? 'Not run yet today.' : m.state === 'done' ? 'Done for today ✓'
      : m.state === 'stopped' ? `Stopped earlier: ${m.detail || ''}` : 'Started today.');
    ui.buttons(m && m.state === 'done' ? [] : [{
      label: 'Start Online Mission', kind: 'quiet',
      onClick: () => { location.href = '/onlineMissionStageMap.wmc' + AUTORUN; },
    }]);
  }

  // Show the controls whenever Today's Content appears or goes away.
  let lastSeen = null;
  setInterval(() => {
    const seen = onTodaysContent();
    if (seen === lastSeen) return;
    lastSeen = seen;
    if (seen && !MMH.panel.isOpen()) MMH.panel.open();
    showRunButtons();
  }, 1500);
  if (path !== '/onlineMission_v2.wmc') showRunButtons();

  // ---- daily auto-run: the Mac opens the Stage Map with #mmh-autorun ----
  if (path === '/onlineMissionStageMap.wmc' && location.hash === AUTORUN) autorun();

  function autorun() {
    history.replaceState(null, '', location.pathname); // a manual reload will not start another run
    (async () => {
      MMH.panel.open();
      ui.status('Starting. Waiting for the screen to be visible…');
      if (document.visibilityState !== 'visible') report({ state: 'waiting' });
      // The site only counts reading time while the page is visible (screen unlocked, window not covered).
      await waitFor(() => document.visibilityState === 'visible', 24 * 60 * 60 * 1000, 2000);
      await sleep(2000);
      const other = await store.get('missionRunning', 0);
      if (other && Date.now() - other < 3 * 60 * 1000) { ui.log('Another window is already running the Online Mission.'); return; }
      // The Stage Map draws its stages a moment before they answer clicks, so an early click can
      // do nothing (2026-09-30, 2:09 PM). Click again, but only while Today's Content is still closed.
      let ready = null;
      for (let attempt = 1; attempt <= 4 && !ready; attempt++) {
        const stage = await waitFor(() => visible('.stage-item.step-current'), 20000);
        if (!stage) { ui.log("Auto-run: today's stage was not found."); report({ state: 'stopped', detail: "today's stage was not found on the Stage Map" }); return; }
        if (!onTodaysContent()) stage.click();
        ready = await waitFor(() => activeSlide() || allDone(), 8000);
      }
      if (!ready) { ui.log("Auto-run: Today's Content did not open."); report({ state: 'stopped', detail: "Today's Content did not open" }); return; }
      if (allDone()) { ui.log("Auto-run: all of today's items were already done."); report({ state: 'done', counts: null }); return; }
      ui.log('Auto-run started.');
      run();
    })();
  }
})();
