// Daily Activity Memo filler. The Mac companion turns a "memo ..." message into a job; the
// background worker opens My Memo in a background tab for it; this script opens that day's
// memo (report_day_write_v2.wmc), ticks the activities, fills the boxes, presses Temporary
// Save (and Completed when asked), then reads the page back and reports what was saved.
//
// The page's own buttons do the saving, so My Memo's own checks (3 activities at most,
// preaching details required, entry period closed) still apply and are passed back word for word.

(() => {
  if (window.top !== window || !window.MMH) return;
  const { $, $$, sleep, waitFor, shown, send, bridge, dialogText, closeDialog, today, label } = MMH;
  const A = window.MMH_ACTIVITIES;
  const path = location.pathname;
  const WRITE = '/report_day_write_v2.wmc';
  const onLogin = path === '/login.wmc';

  const ONLINE_BOXES = {
    youtube: ['#chkOnlineYoutubeYn', 'watched a video'],
    reply: ['#chkOnlineReplyYn', 'commented'],
    like: ['#chkOnlineGoodYn', 'liked'],
    web: ['#chkOnlineViewYn', 'viewed web content'],
    other: ['#chkOnlineOtherYn', 'other online activity'],
  };

  // ---- reading the memo page ----

  // The person's Major Activities, in the same order as the checkbox row.
  function majors() {
    const names = $$('#tblActSel tr.trDepth2 th').map((th) => th.textContent.trim());
    return $$('#tblActSel input[name=attendCk]').map((box, i) => ({ cd: +box.value, name: names[i] || A.nameOf(box.value), box }));
  }

  function readBack() {
    const lines = [];
    for (const m of majors()) {
      if (!m.box.checked) continue;
      if (m.cd === 127) {
        const subs = Object.values(ONLINE_BOXES).filter(([sel]) => $(sel) && $(sel).checked).map(([, words]) => words);
        lines.push(m.name + (subs.length ? ` (${subs.join(', ')})` : ''));
      } else lines.push(m.name);
    }
    const connected = +($('#connectCnt') || {}).textContent || 0;
    const unconnected = +($('#no_connectCnt') || {}).textContent || 0;
    if (connected || unconnected) lines.push(`Preaching recorded for the day: ${unconnected} unconnected, ${connected} new contact${connected === 1 ? '' : 's'}`);
    const val = (sel) => (($(sel) || {}).value || '').trim();
    const on = (sel) => !!($(sel) && $(sel).checked);
    if (on('#chkVisitSaint') && val('#visitSaintNM')) lines.push('Visited member: ' + val('#visitSaintNM'));
    if (on('#chkVisitNoSaint') && val('#visitNoSaintNM')) lines.push('Visited nonmember: ' + val('#visitNoSaintNM'));
    if (on('#chkEduMeetingYN')) lines.push('Education meeting' + (val('#eduMeetingNM') ? ': ' + val('#eduMeetingNM') : ''));
    if (on('#chkEduSelfPracticeYN')) lines.push('Sermon preaching evaluation');
    if (on('#lmsChkEduStudyYN')) lines.push('LMS education');
    if (on('#chkEduEtcYN')) lines.push('Other education' + (val('#eduEtcContent') ? ': ' + val('#eduEtcContent') : ''));
    if (val('#serveContent')) lines.push('Service: ' + val('#serveContent'));
    if (val('#etcContent')) lines.push('Note: ' + val('#etcContent'));
    return lines;
  }

  // ---- filling ----

  function tick(sel) {
    const box = $(sel);
    if (box && !box.checked && !box.disabled) box.click(); // a real click runs the page's own show/hide code
    return !!box;
  }

  // Adds to whatever is already in the box instead of wiping it.
  function addText(sel, text) {
    const el = $(sel);
    if (!el || typeof text !== 'string' || !text) return;
    const old = el.value.trim();
    if (old.toLowerCase().includes(text.toLowerCase())) return;
    el.value = old ? `${old}; ${text}` : text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function pressAndRead(button, timeoutMs = 15000) {
    while (dialogText()) { closeDialog(); await sleep(300); }
    button.click();
    const text = await waitFor(dialogText, timeoutMs, 300);
    await sleep(300);
    closeDialog();
    return text || '';
  }

  async function pageReady() {
    const ok = await waitFor(() => $$('#tblActSel input[name=attendCk]').length > 0, 25000);
    if (!ok) return false;
    // The page loads the day's saved data a moment later and redraws the table.
    await sleep(2000);
    await waitFor(() => !shown($('#dvLoading')), 10000, 300);
    return true;
  }

  async function fill(job) {
    const day = label(job.date);
    if (!(await pageReady())) return { ok: false, detail: "The Daily Activity Memo page didn't finish loading." };
    const shownDate = ($('#preachDate') || {}).value;
    if (shownDate !== job.date) return { ok: false, detail: `My Memo opened ${shownDate || 'another day'} instead of ${day}.` };

    const mine = majors();
    send({ type: 'majors', list: mine.map(({ cd, name }) => ({ cd, name })) });
    const locked = $('#btnTemp') && $('#btnTemp').disabled;
    if (locked) {
      if (job.completeOnly) return { ok: true, completed: true, lines: ['(it was already completed)'] };
      return { ok: false, detail: `${day} is already completed, or its entry period has closed, so it can't be changed. Ask your group leader if it needs fixing.` };
    }

    if (!job.completeOnly) {
      const byCd = new Map(mine.map((m) => [m.cd, m]));
      const missing = job.activities.filter((cd) => !byCd.has(cd));
      if (missing.length) {
        return {
          ok: false,
          detail: `${missing.map(A.nameOf).join(' and ')} ${missing.length > 1 ? "aren't" : "isn't"} one of your Major Activities. ` +
            `Yours are: ${mine.map((m) => m.name).join(', ')}. (To add one, use "Setting Major Activities" on the memo page.)`,
        };
      }
      for (const cd of job.activities) {
        const box = byCd.get(cd).box;
        if (!box.checked) { box.click(); await sleep(400); }
      }
      const ticked = mine.filter((m) => m.box.checked);
      if (ticked.length > 3) {
        return { ok: false, detail: `That would make ${ticked.length} activities for ${day} (${ticked.map((m) => m.name).join(', ')}), and My Memo allows 3.` };
      }

      if (job.online && byCd.get(127) && byCd.get(127).box.checked) {
        for (const [key, [sel]] of Object.entries(ONLINE_BOXES)) if (job.online[key]) tick(sel);
      }
      const v = job.visit || {};
      if (v.member) { tick('#chkVisitSaint'); await sleep(200); addText('#visitSaintNM', v.member); }
      if (v.nonmember) { tick('#chkVisitNoSaint'); await sleep(200); addText('#visitNoSaintNM', v.nonmember); }
      const e = job.edu || {};
      if (e.meeting) { tick('#chkEduMeetingYN'); await sleep(200); addText('#eduMeetingNM', e.meeting === true ? '' : e.meeting); }
      if (e.sermonEval) tick('#chkEduSelfPracticeYN');
      if (e.lms) tick('#lmsChkEduStudyYN');
      if (e.other) { tick('#chkEduEtcYN'); await sleep(200); addText('#eduEtcContent', e.other === true ? '' : e.other); }
      if (job.service) addText('#serveContent', job.service);
      if (job.others) addText('#etcContent', job.others);
      await sleep(500);

      const asFilled = readBack();
      const said = await pressAndRead($('#btnTemp'));
      if (!/^saved/i.test(said)) return { ok: false, detail: said ? `My Memo said: "${said}"` : 'My Memo did not answer the save.' };

      // Reload the day from My Memo so the confirmation shows what it really kept. (My Memo quietly
      // drops some boxes: it only keeps Service, Others and Visiting text when a ticked activity code
      // contains a 7, an 8 or a 5 — an old rule in its own save code.)
      await bridge({ fn: 'getPreacherAct' });
      await sleep(2500);
      await waitFor(() => !shown($('#dvLoading')), 10000, 300);
      const kept = readBack();
      if (!kept.length) {
        kept.push(...asFilled, '(could not re-read the day from My Memo afterwards)');
      } else {
        const dropped = asFilled.filter((l) => /^(Service|Note|Visited)/.test(l) && !kept.includes(l));
        if (dropped.length) kept.push(`My Memo did not keep: ${dropped.join('; ')}`);
      }
      job.keptLines = kept;
    }

    let completed = false;
    if (job.complete) {
      $('#btnReport').click();
      const layer = await waitFor(() => $$('.reportPrcLayer').find(shown), 10000, 300);
      if (!layer) return { ok: false, detail: 'Saved, but the Completed window did not open. Press Completed by hand.' };
      await sleep(800);
      const finishBtn = $$('button.btnFinish').find((b) => /putPreacherActReport/.test(b.getAttribute('onclick') || '') && shown(b));
      if (!finishBtn) return { ok: false, detail: 'Saved, but the final Completed button was not found. Press it by hand.' };
      finishBtn.click();
      const result = await waitFor(() => shown($('#reportCompleteLayer')) || dialogText(), 15000, 300);
      if (!shown($('#reportCompleteLayer'))) {
        const t = dialogText();
        closeDialog();
        return { ok: false, detail: `Saved, but Completed did not go through. My Memo said: "${t || 'nothing'}"` };
      }
      completed = !!result;
    }
    return { ok: true, completed, lines: job.keptLines || readBack() };
  }

  // ---- open the memo page for a date, from any My Memo page ----

  async function openDay(job) {
    const ymd = job.date.replace(/-/g, '');
    const r = await bridge({ fn: 'commonNewWindow', args: [WRITE, 'self', { YYYYMMDD: ymd, REPORT_YN: 'N' }] });
    if (r.error && path !== '/report_day.wmc') location.href = '/report_day.wmc';
    else if (r.error) return { ok: false, detail: "Couldn't open the Daily Activity Memo page." };
    return null;
  }

  // ---- start ----

  (async () => {
    const r = await send({ type: 'page', signedIn: !onLogin, path });
    const job = r && r.job;

    if (!job) {
      // Anthony opened today's memo himself and it already has something in it: no reminder needed.
      if (path === WRITE && (await pageReady())) {
        const d = ($('#preachDate') || {}).value;
        send({ type: 'majors', list: majors().map(({ cd, name }) => ({ cd, name })) });
        if (d === today() && majors().some((m) => m.box.checked)) send({ type: 'memoFilled', date: d });
      }
      return;
    }

    let result;
    try {
      if (onLogin) result = { ok: false, retry: true, reason: 'signed-out', detail: 'Chrome is signed out of My Memo.' };
      else if (path !== WRITE) result = await openDay(job);
      else result = await fill(job);
    } catch (e) {
      result = { ok: false, detail: 'The helper hit a problem: ' + e.message };
    }
    if (result) send({ type: 'job:result', result });
  })();
})();
