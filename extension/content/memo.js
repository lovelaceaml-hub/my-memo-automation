// Daily Activity Memo filler. The Mac companion turns a "memo ..." message into a job; the
// background worker opens My Memo in a background tab for it; this script opens that day's
// memo (report_day_write_v2.wmc), ticks the activities, fills the boxes, presses Temporary
// Save (and Completed when asked), then reads the page back and reports what was saved.
//
// The page's own buttons do the saving, so My Memo's own checks (3 activities at most,
// preaching details required, entry period closed) still apply and are passed back word for word.

(() => {
  if (window.top !== window || !window.MMH) return;
  const { $, $$, sleep, waitFor, shown, send, bridge, dialogText, closeDialog, confirmDialog, today, label } = MMH;
  const A = window.MMH_ACTIVITIES;
  const path = location.pathname;
  const WRITE = '/report_day_write_v2.wmc';
  // Church Activity Record (All > Church Activity Record), one day for the unit. Its Activity Report
  // button opens a member's memo in the leader's mode, where a completed day can still be saved
  // until the group's report for that day is in (mapped live 2026-10-27).
  const RECORD = '/worship/activityWrite.wmc';
  const onLogin = MMH.onLoginPage;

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

  // Temporary Save, then re-read what My Memo kept into job.keptLines. Returns a failure, or null.
  async function tempSave() {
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
    currentJob.keptLines = kept;
    return null;
  }

  const preachCount = () => (+($('#connectCnt') || {}).textContent || 0) + (+($('#no_connectCnt') || {}).textContent || 0);

  // The day this tab is opening through the Church Activity Record. Kept in the tab, which only
  // lives for the job, so the memo page can tell which way it was opened.
  const viaRecord = {
    get() { try { return sessionStorage.getItem('mmhViaRecord') || ''; } catch (_) { return ''; } },
    set(date) { try { sessionStorage.setItem('mmhViaRecord', date); } catch (_) { /* no route without it */ } },
  };

  // On the Church Activity Record: Anthony's own row (the page names the signed-in member, whose
  // id is that row's id), then its Activity Report button.
  async function openOwnMemo(job) {
    const want = job.date.replace(/-/g, '');
    if (new URLSearchParams(location.search).get('YYYYMMDD') !== want) {
      return { ok: false, detail: `The Church Activity Record opened another day than ${label(job.date)}.` };
    }
    const ready = await waitFor(() => $$('tr[name=person]').length > 0, 15000);
    if (!ready) return { ok: false, detail: `The Church Activity Record showed no members for ${label(job.date)}.` };
    const src = $$('script:not([src])').map((x) => x.textContent).join('\n');
    const me = (/EN_USER_LIFE_SEQ_NO\s*:\s*"([0-9a-f]+)"/.exec(src) || [])[1];
    const row = me && $$('tr[name=person]').find((tr) => tr.id === me);
    const btn = row && row.querySelector('button.btnHistory');
    if (!btn) return { ok: false, detail: `I couldn't find your own row on the Church Activity Record for ${label(job.date)}.` };
    btn.click(); // opens the memo; this script carries on there
    return null;
  }

  // The nightly submit. In Anthony's order: Online Mission (what was done that day), Street
  // Preaching when My Memo shows preaching for the day, then the standing week's education box
  // (Group Education, WM Gathering: one box, two answers) and Weekly Worship while a slot is left.
  // Weekly Worship gives its slot to Street Preaching. Never more than My Memo's 3 activities.
  // Returns what it changed (empty when the memo already had all of it).
  async function autoFill(job, mine) {
    const byCd = new Map(mine.map((m) => [m.cd, m]));
    const count = () => mine.filter((m) => m.box.checked).length;
    const r = job.routine || {};
    const added = [];
    const om = byCd.get(127);
    if (job.online && om) {
      if (!om.box.checked && count() < 3) { om.box.click(); await sleep(400); added.push(127); }
      if (om.box.checked) {
        for (const [key, [sel]] of Object.entries(ONLINE_BOXES)) {
          if (job.online[key] && $(sel) && !$(sel).checked) { tick(sel); if (!added.length) added.push('online'); }
        }
      }
    }
    // Street Preaching: tick it, let the page load the day's preaching count, keep it only if there is some.
    const worship = r.worship ? byCd.get(r.worship) : null;
    const street = byCd.get(102);
    const preaching = mine.some((m) => m.box.checked && m.cd >= 100 && m.cd < 120);
    if (job.autoStreet && street && !preaching) {
      const freed = count() >= 3 && worship && worship.box.checked;
      if (freed) { worship.box.click(); await sleep(300); }
      if (count() < 3) {
        street.box.click();
        if (await waitFor(() => preachCount() > 0, 8000, 300)) added.push(102);
        else { street.box.click(); await sleep(300); if (freed) { worship.box.click(); await sleep(300); } }
      }
    }
    // Education: Anthony's box (or an education box already ticked), with each answer for the day,
    // and "sermon preaching evaluation" when he presented or evaluated that day.
    if (r.edu || job.sermonEval) {
      const isEdu = (cd) => cd >= 200 && cd < 210;
      const box = mine.find((m) => m.box.checked && isEdu(m.cd)) || byCd.get(r.eduCode) || mine.find((m) => isEdu(m.cd));
      if (box && !box.box.checked && count() < 3) { box.box.click(); await sleep(400); added.push(box.cd); }
      if (box && box.box.checked) {
        const answer = async (chk, field, text) => {
          const before = ($(field) || {}).value || '';
          const was = !!($(chk) && $(chk).checked);
          tick(chk); await sleep(200); addText(field, text);
          if (!was || (($(field) || {}).value || '') !== before) added.push(text);
        };
        const e = r.edu || {};
        if (e.meeting) await answer('#chkEduMeetingYN', '#eduMeetingNM', e.meeting);
        if (e.other) await answer('#chkEduEtcYN', '#eduEtcContent', e.other);
        if (job.sermonEval && $('#chkEduSelfPracticeYN') && !$('#chkEduSelfPracticeYN').checked) {
          tick('#chkEduSelfPracticeYN'); await sleep(200);
          if ($('#chkEduSelfPracticeYN').checked) added.push('sermonEval');
        }
      }
    }
    if (worship && !worship.box.checked && count() < 3) {
      worship.box.click(); await sleep(300); added.push(worship.cd);
    }
    return added;
  }

  let currentJob = null;

  async function fill(job) {
    currentJob = job;
    const day = label(job.date);
    if (!(await pageReady())) return { ok: false, detail: "The Daily Activity Memo page didn't finish loading." };
    const shownDate = ($('#preachDate') || {}).value;
    if (shownDate !== job.date) return { ok: false, detail: `My Memo opened ${shownDate || 'another day'} instead of ${day}.` };

    const mine = majors();
    send({ type: 'majors', list: mine.map(({ cd, name }) => ({ cd, name })) });
    const locked = $('#btnTemp') && $('#btnTemp').disabled;
    // Nightly submit of the day 3 days back (counting today): add that day's Online Mission and
    // Street Preaching, save, then Completed below. Nothing to put on it: ask Anthony instead.
    let autoAdded = [];
    if (job.auto) {
      const empty = !mine.some((m) => m.box.checked);
      // Preaching entered after the group's report for the day went in: My Memo shows the count,
      // the memo has no preaching, and even the leader's mode can't change it now.
      const missed = job.autoStreet && !mine.some((m) => m.box.checked && m.cd >= 100 && m.cd < 120) && preachCount() > 0;
      if (locked && missed && !empty) return { ok: true, completed: true, state: 'reported', preached: preachCount(), lines: [] };
      if (locked) return empty ? { ok: true, state: 'closed' } : { ok: true, completed: true, state: 'already', lines: [] };
      autoAdded = await autoFill(job, mine);
      if (!mine.some((m) => m.box.checked)) return { ok: true, state: 'empty' };
      if (autoAdded.length) {
        const saved = await tempSave();
        if (saved) return saved;
      }
    }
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

      const saved = await tempSave();
      if (saved) return saved;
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
    return { ok: true, completed, state: completed ? 'completed' : 'saved', added: autoAdded, preached: preachCount(), lines: job.keptLines || readBack() };
  }

  // ---- Unconnected preaching records (Activity > Unconnected > Region of My Church) ----
  //
  // One record per preaching type: date, people counted by gender and age, type, tools.
  // Save asks "You cannot register a real name... continue?"; after OK, My Memo only opens
  // another page when the save worked. Progress lives in the background worker, and Save is
  // never pressed twice for the same record: if the outcome is unclear, the job stops and says so.

  const PREACH_URL = '/write_new.wmc?CONNECTION=N&OTHER_AREA=N&FESTIVAL_YN=&PREV=ACT';
  const PREACH_PAGE = '/write_new.wmc';
  // Box names on the form (checked 2026-09-30): each age row has Adults(M) then Adults(F).
  const AGE_INPUT = {
    M70: 'nage19', F70: 'nage20', M60: 'nage1', F60: 'nage6', M50: 'nage2', F50: 'nage7',
    M40: 'nage3', F40: 'nage8', M30: 'nage4', F30: 'nage9', M20: 'nage5', F20: 'nage10',
    MWY: 'nage11', FWY: 'nage12', MUY: 'nage13', FUY: 'nage14', MHS: 'nage15', FHS: 'nage16', MMS: 'nage17', FMS: 'nage18',
  };

  let lastAlert = '';
  document.addEventListener('mmh:alert', (e) => { lastAlert = e.detail; });

  function setValue(el, value) {
    el.value = value;
    for (const t of ['input', 'change', 'keyup', 'blur']) el.dispatchEvent(new Event(t, { bubbles: true }));
  }

  // Team member 2 or 3: pick the name from "History, past 1 year" (#tabs-21 / #tabs-31), else
  // search "Member of My Church" (#tabs-23 / #tabs-33). "skye" matches "Skye Lynn Lovelace".
  async function pickPartner(slot, name) {
    const want = A.norm(name);
    const matching = (buttons) => {
      const named = buttons.map((b) => ({ b, n: A.norm(b.getAttribute('name') || '') })).filter((x) => x.n);
      const exact = named.filter((x) => x.n === want);
      const hits = exact.length ? exact : named.filter((x) => x.n.split(' ').includes(want) || x.n.startsWith(want + ' '));
      const byName = new Map();
      for (const h of hits) if (!byName.has(h.n)) byName.set(h.n, h.b);
      return [...byName.values()];
    };
    let hits = matching($$(`#tabs-${slot}1 button.btnNameSave`));
    if (!hits.length) {
      const tab = $(`#tabs-${slot}3`);
      const input = tab && $('input.inputSrh', tab);
      const go = tab && $('.btnSaintSearch', tab);
      if (input && go) {
        setValue(input, name);
        go.click();
        await waitFor(() => $$('button.btnNameSave', tab).length || lastAlert, 8000, 250);
        hits = matching($$('button.btnNameSave', tab));
      }
    }
    if (hits.length !== 1) {
      return { ok: false, detail: hits.length ? `Team member "${name}" could be ${hits.map((b) => b.getAttribute('name')).join(' or ')}; send the full name`
        : `I couldn't find a team member called "${name}"` };
    }
    hits[0].click();
    const filled = await waitFor(() => ($(`#partnerNm${slot}`) || {}).value, 3000, 200);
    return filled ? { ok: true } : { ok: false, detail: `Choosing "${name}" as team member ${slot} did not take` };
  }

  async function fillRecord(job, rec, i, count) {
    const n = `preaching record ${i + 1} of ${count}`;
    const ok = await waitFor(() => $('#preachDate') && $('#btnSave') && $$('input[name^=nage]').length >= 20, 20000);
    if (!ok) return { ok: false, detail: `The Unconnected preaching form didn't load (${n}).` };
    await sleep(1500); // the page fills in the region and team member 1 after it loads
    if (!/Las Vegas|Region of My Church/i.test(document.body.innerText)) {
      return { ok: false, detail: 'The Unconnected form did not open on "Region of My Church", so nothing was entered.' };
    }

    setValue($('#preachDate'), job.date);
    // "Listener" must be 4-100 characters and never a real name. Anthony puts the place there
    // ("UNLV"); without one the preaching type goes in ("Street Preaching"). A short place gets
    // the type added so it reaches 4 characters ("CSN (Street Preaching)").
    const place = (rec.place || '').trim();
    const listener = !place ? A.nameOf(rec.type) : place.length >= 4 ? place : `${place} (${A.nameOf(rec.type)})`;
    if ($('#nickName')) setValue($('#nickName'), listener.slice(0, 100));
    for (const [key, c] of Object.entries(rec.people)) {
      const box = $(`input[name="${AGE_INPUT[key]}"]`);
      if (!box) return { ok: false, detail: `The form has no box for ${key} (${n}).` };
      setValue(box, String(c));
    }
    const typeSel = $$('select').find((sel) => sel.querySelector('option[value="101"]'));
    if (!typeSel || !typeSel.querySelector(`option[value="${rec.type}"]`)) {
      return { ok: false, detail: `The form doesn't offer ${A.nameOf(rec.type)} as a preaching type.` };
    }
    setValue(typeSel, String(rec.type));
    const toolSel = $('#multiCombo') || $('select[multiple]');
    for (const cd of rec.tools || []) {
      const opt = toolSel && toolSel.querySelector(`option[value="${cd}"]`);
      if (opt) opt.selected = true;
    }
    if (toolSel) toolSel.dispatchEvent(new Event('change', { bubbles: true }));
    for (const [k, name] of (rec.partners || []).entries()) {
      const picked = await pickPartner(k + 2, name);
      if (!picked.ok) return { ok: false, detail: `${picked.detail} (${n} was not saved)` };
    }
    await sleep(500);

    // Record that Save is about to be pressed before pressing it, so a page change can't cause a second save.
    const marked = await send({ type: 'job:progress', record: i, state: 'saving' });
    if (!marked || !marked.ok) return { ok: false, detail: `Couldn't keep track of ${n}, so it was not saved.` };
    lastAlert = '';
    while (dialogText()) { closeDialog(); await sleep(300); }
    $('#btnSave').click();

    // Either My Memo's "real name" confirmation, or a mistake message.
    const asked = await waitFor(() => lastAlert || (/real name|continue registering/i.test(dialogText()) && 'confirm') || dialogText(), 10000, 250);
    if (asked !== 'confirm') {
      const why = lastAlert || dialogText() || 'nothing happened';
      closeDialog();
      await send({ type: 'job:progress', record: i, state: null }); // not saved, safe to try again later
      return { ok: false, detail: `My Memo didn't save ${n}: "${why}"` };
    }
    confirmDialog();
    // On success My Memo opens another page, and this script ends there. Still here after 25 s means trouble.
    const failed = await waitFor(() => lastAlert || (dialogText() && !/real name|continue registering/i.test(dialogText()) && dialogText()), 25000, 250);
    const why = failed || 'no answer';
    closeDialog();
    return { ok: false, detail: `I pressed Save on ${n} but couldn't tell whether My Memo kept it (${why}). Please check Activity > History before sending it again.` };
  }

  // ---- open the memo page for a date, from any My Memo page ----

  // Through the Church Activity Record (Anthony's choice, 2026-10-27): it lists 7 days where the
  // Daily Activity Memo list shows 3, and its leader's mode still saves a completed day until the
  // group's report is in. Older days, which the record no longer shows, open the plain way.
  async function openDay(job) {
    const ymd = job.date.replace(/-/g, '');
    const back = Math.round((Date.parse(today()) - Date.parse(job.date)) / 864e5);
    if (back >= 0 && back <= 6 && viaRecord.get() !== job.date) { // a second time here: the record didn't open
      viaRecord.set(job.date);
      location.href = `${RECORD}?YYYYMMDD=${ymd}`;
      return null;
    }
    const r = await bridge({ fn: 'commonNewWindow', args: [WRITE, 'self', { YYYYMMDD: ymd, REPORT_YN: 'N' }] });
    if (r.error && path !== '/report_day.wmc') location.href = '/report_day.wmc';
    else if (r.error) return { ok: false, detail: "Couldn't open the Daily Activity Memo page." };
    return null;
  }

  // ---- start ----

  (async () => {
    const r = await send({ type: 'page', signedIn: !onLogin, path });
    const job = r && r.job;
    const progress = (r && r.progress) || {};

    if (!job) {
      // Anthony opened today's memo himself and it already has something in it: no reminder needed.
      if (path === WRITE && (await pageReady())) {
        const d = ($('#preachDate') || {}).value;
        send({ type: 'majors', list: majors().map(({ cd, name }) => ({ cd, name })) });
        if (d === today() && majors().some((m) => m.box.checked)) send({ type: 'memoFilled', date: d });
      }
      return;
    }

    if (!onLogin && job.kind && job.kind !== 'memo' && job.kind !== 'complete-check') return; // reports.js reads those pages
    document.documentElement.dataset.mmhJob = '1'; // bridge.js catches the page's alert() boxes while this is set
    let result;
    let memoStep = false;
    try {
      const records = (job.preaching && job.preaching.records) || [];
      const saving = records.findIndex((_, i) => progress[i] === 'saving');
      if (saving >= 0 && !onLogin && path !== PREACH_PAGE) {
        // Save was pressed and My Memo moved on to another page: that record is in.
        await send({ type: 'job:progress', record: saving, state: 'saved' });
        progress[saving] = 'saved';
      }
      const next = records.findIndex((_, i) => progress[i] !== 'saved');
      // login.js may be entering the PIN: after a good one this tab moves on and the job carries on there.
      if (onLogin && !(await MMH.loginGate)) result = { ok: false, retry: true, reason: 'signed-out', detail: 'Chrome is signed out of My Memo.' };
      else if (saving >= 0 && progress[saving] === 'saving') {
        result = { ok: false, detail: `I pressed Save on preaching record ${saving + 1} but My Memo came back to the same form, so I stopped. Please check Activity > History before sending it again.` };
      } else if (next >= 0) {
        if (path !== PREACH_PAGE) location.href = PREACH_URL;
        else result = await fillRecord(job, records[next], next, records.length);
      } else {
        memoStep = true; // every preaching record is saved; now the memo itself
        if (path === WRITE) result = await fill(job);
        else if (path === RECORD && viaRecord.get() === job.date) result = await openOwnMemo(job);
        else result = await openDay(job);
      }
      // The preaching records are in even if that day's memo can't be changed (older days close).
      if (memoStep && records.length && result && !result.ok && !result.retry) {
        result = { ok: true, partial: true, memoProblem: result.detail, lines: [] };
      }
    } catch (e) {
      result = { ok: false, detail: 'The helper hit a problem: ' + e.message };
    }
    if (result && job.date && viaRecord.get() === job.date) result.viaRecord = true;
    if (result) send({ type: 'job:result', result });
  })();
})();
