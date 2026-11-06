// Reads My Memo pages for scheduled chores (the Mac companion asks; nothing is changed):
//  - Our Group Activity for one day (preach_write.wmc?YYYYMMDD=...): every member's connected
//    and unconnected count. Only names and numbers are sent, never life numbers.
//  - Present Status of Education for All Members (worship/saintEduStatus.wmc): the two rates
//    and each member's course, stage and this/last month status.
//  - Search for preaching evaluation (All > Search for preaching evaluation,
//    mobileEdu50SubjectList.wmc): the last month of sermon evaluations, Presenter tab (the ones
//    Anthony received) and Evaluator tab (the ones he gave). Names stay masked as the page shows them.
//  - Church Activity Record for one day (worship/activityWrite.wmc?YYYYMMDD=...): for Anthony's
//    unit, each member's name, whether the memo is completed, and its activities (up to 3).
//    Life numbers are left out.
//  - Each member's details window on the education status page: the E.A and P.A subjects with
//    the dates they listened and were evaluated. These are the same reads the page's own details
//    button makes; nothing is entered. One message per member, because everyone is too big for one.

(() => {
  if (window.top !== window || !window.MMH) return;
  const { $, $$, waitFor, sleep, send } = MMH;
  const path = location.pathname;
  const EVALS = '/mobileEdu50SubjectList.wmc';
  const RECORD = '/worship/activityWrite.wmc';

  // Mapping: keep a copy of a page as it looks once loaded, so a new reader can be built from it.
  // Only opens the page and reads it. The copy stays on the Mac.
  (async () => {
    const r = await send({ type: 'job:mine' });
    const job = r && r.job;
    if (!job || job.kind !== 'page-map') return;
    send({ type: 'login:trace', step: `map:${job.mapName}:on:${location.pathname}` });
    await sleep(6000);
    const saved = await send({ type: 'page-map', name: job.mapName, path: location.pathname + location.search, html: document.documentElement.outerHTML });
    send({ type: 'job:result', result: saved && saved.ok ? { ok: true, detail: `${job.mapName}: ended on ${location.pathname}` } : { ok: false, detail: `${job.mapName}: could not save the copy` } });
  })();

  if (path !== '/preach_write.wmc' && path !== '/worship/saintEduStatus.wmc' && path !== EVALS && path !== RECORD) return;

  const text = (el) => (el ? el.innerText.replace(/\s+/g, ' ').trim() : '');
  const firstLine = (el) => (el ? el.innerText.split('\n').map((l) => l.trim()).filter(Boolean)[0] || '' : '');
  // "EvangelistⅡ" -> "Evangelist II"
  const course = (s) => s.replace(/Ⅰ/g, ' I').replace(/Ⅱ/g, ' II').replace(/Ⅲ/g, ' III').replace(/\s+/g, ' ').trim();

  async function readGroup(job) {
    const want = job.date.replace(/-/g, '');
    if (new URLSearchParams(location.search).get('YYYYMMDD') !== want) {
      return { ok: false, detail: `Our Group Activity opened another day than ${job.date}.` };
    }
    const ready = await waitFor(() => $$('input[id^="connect_"]').length > 0, 15000);
    if (!ready) return { ok: false, detail: `Our Group Activity showed no members for ${job.date} (only the last 3 days can be opened).` };
    await sleep(1500); // the counts are filled in just after the rows appear
    const members = $$('input[id^="connect_"]').map((c) => {
      const key = c.id.slice('connect_'.length);
      const u = document.getElementById('unconnect_' + key);
      const row = c.closest('tr');
      return {
        name: firstLine(row && row.querySelector('td, th')),
        connected: +c.value || 0,
        unconnected: +(u && u.value) || 0,
      };
    }).filter((m) => m.name);
    const group = $$('.on').map(text).filter((t) => t && t.length < 20).join(' ');
    return { ok: true, data: { members, group } };
  }

  function statusOf(cell) {
    const el = cell && cell.querySelector('[class*="status-"]');
    const cls = el ? String(el.className) : '';
    return /status-full/.test(cls) ? 'full' : /status-half/.test(cls) ? 'half' : /status-x/.test(cls) ? 'x' : null;
  }

  async function readEdu() {
    const isMember = (tr) => tr.querySelector('td.name') && tr.querySelector('td.item');
    const ready = await waitFor(() => $$('tr').some(isMember), 15000);
    if (!ready) return { ok: false, detail: 'The education status page showed no members.' };
    await sleep(1000);
    // "0.0%\n0/8" -> "0.0% (0/8)"
    const pct = (td) => { const parts = td ? td.innerText.split('\n').map((x) => x.trim()).filter(Boolean) : []; return parts[1] ? `${parts[0]} (${parts[1]})` : parts[0] || ''; };
    const rate = (re) => {
      const tr = $$('tr').find((r) => re.test(r.innerText));
      if (!tr) return null;
      const cells = [...tr.children];
      return { goal: text(cells[1]), thisMonth: pct(cells[2]), lastMonth: pct(cells[3]) };
    };
    const months = $$('th').map(text).filter((t) => /^\d\d\.\d\d$/.test(t));
    // Row cells: td.name, td.item (course), td.step (stage), this month, last month, details button.
    // "Waiting for Enrollment" / "Disenrolled" rows have one wide "-" cell instead of the last ones.
    const members = $$('tr').filter(isMember).map((tr) => {
      const step = tr.querySelector('td.step');
      const status = [...tr.children].filter((td) => !/\b(name|item|step|contentsBtn)\b/.test(td.className) && td.colSpan === 1);
      return {
        name: firstLine(tr.querySelector('td.name')),
        course: course(text(tr.querySelector('td.item'))),
        stage: step ? text(step) : '-',
        current: statusOf(status[0]),
        previous: statusOf(status[1]),
      };
    });
    return { ok: true, data: { participation: rate(/Participation Rate/i), completion: rate(/completion rate/i), months, members } };
  }

  async function pagePost(url, params) {
    const res = await fetch(url, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-requested-with': 'XMLHttpRequest' },
      body: new URLSearchParams(params),
    });
    if (!res.ok) throw new Error(`My Memo answered ${res.status}`);
    const body = await res.text();
    try { return JSON.parse(body); } catch (_) { throw new Error('My Memo did not answer with data (signed out?)'); }
  }

  // "20240117" or "2024-01-17" -> "2024-01-17"
  const isoDate = (s) => {
    const m = /^(\d{4})-?(\d\d)-?(\d\d)/.exec(String(s || ''));
    return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  };

  // One row of the details window's E.A or P.A table. Anthony's meaning (2026-11-04): the
  // "Education for Teacher" dates are when the member listened, "Completion" is when they were
  // evaluated. The page shows "-" for Completion on P.A subjects past chapter 7.
  const subjectRow = (work) => (r) => ({
    code: String(r.SUBJECT_TXT_CD || ''),
    name: String(r.SUBJECT_NM || ''),
    listenedBefore: isoDate(r.BF_BAP_YYYYMMDD),
    listenedAfter: isoDate(r.AF_BAP_YYYYMMDD),
    evaluated: r.STEP_COMPLETE_YN === 'Y' ? isoDate(r.STEP_DT) || 'yes' : null,
    canEvaluate: !(work === 'PREACHING' && Number(String(r.SUBJECT_TXT_CD).split('-')[0]) > 7),
  });

  async function pageSettled() {
    await sleep(800);
    await waitFor(() => { const l = $('#dvLoading'); return !l || getComputedStyle(l).display === 'none'; }, 15000);
    await sleep(400);
  }

  const onValue = (sel) => { const b = $(`${sel} button.on`); return b ? b.value : null; };
  const buttonFor = (sel, value) => $$(`${sel} button`).find((b) => b.value === value);
  async function pick(sel, value) {
    const b = buttonFor(sel, value);
    if (b && !b.classList.contains('on')) { b.click(); await pageSettled(); }
  }
  async function pickGender(value) {
    const r = $(`input[name="genderRadio"][value="${value}"]`);
    if (r && !r.checked) { r.click(); await pageSettled(); }
  }

  // Goes through the page's own filters (age group, M/F, group, unit), the way Anthony would, and
  // lists every enrolled member they offer. A unit button with value 0 means the whole group.
  async function listEveryone() {
    const found = new Map();
    const views = { tried: 0, withPeople: 0 };
    const collect = (where) => {
      const rows = $$('#eduStatusTable tbody tr').filter((tr) => tr.id && tr.querySelector('td.name'));
      views.tried++;
      if (rows.length) views.withPeople++;
      for (const tr of rows) {
        if (found.has(tr.id)) continue;
        // "Waiting for Enrollment" and "Disenrolled" rows have no details button, so no subjects.
        const b = tr.querySelector('button[data-enlsn]');
        found.set(tr.id, { lsn: b ? b.dataset.enlsn : null, name: firstLine(tr.querySelector('td.name')),
          course: course(text(tr.querySelector('td.item'))), stage: b ? text(tr.querySelector('td.step')) : '', unit: tr.getAttribute('sgroup') || '', ...where });
      }
    };
    const start = {
      dept: onValue('#deptContainer'),
      gender: ($('input[name="genderRadio"]:checked') || {}).value,
      lgroup: onValue('#lgroupContainer'),
      sgroup: onValue('#sgroupContainer'),
    };
    for (const deptValue of $$('#deptContainer button').map((b) => b.value)) {
      await pick('#deptContainer', deptValue);
      const dept = text(buttonFor('#deptContainer', deptValue));
      for (const gender of ['M', 'F']) {
        await pickGender(gender);
        for (const lg of $$('#lgroupContainer button').map((b) => b.value)) {
          await pick('#lgroupContainer', lg);
          const group = text(buttonFor('#lgroupContainer', lg));
          const units = $$('#sgroupContainer button').map((b) => b.value);
          for (const sg of units.includes('0') ? ['0'] : units) {
            await pick('#sgroupContainer', sg);
            collect({ dept, gender, group });
          }
        }
      }
    }
    // Put the page's filters back: My Memo remembers them for the next visit.
    if (start.dept) await pick('#deptContainer', start.dept);
    if (start.gender) await pickGender(start.gender);
    if (start.lgroup) await pick('#lgroupContainer', start.lgroup);
    if (start.sgroup) await pick('#sgroupContainer', start.sgroup);
    return { people: [...found.values()], views };
  }

  async function readEduSubjects(job) {
    const ready = await waitFor(() => $$('button[data-enlsn]').length > 0, 15000);
    if (!ready) return { ok: false, detail: 'The education status page showed no enrolled members.' };
    await sleep(1000);
    const stopAt = Date.now() + 8 * 60 * 1000; // the job's limit is 10 minutes
    const { people, views } = await listEveryone();
    const enrolled = people.filter((p) => p.lsn);
    let read = 0;
    const failed = [];
    for (const p of people) {
      if (Date.now() > stopAt) break;
      // Life numbers stay out of the record.
      const { lsn, ...who } = p;
      try {
        let ea = [];
        let pa = [];
        if (lsn) {
          const history = (work) => pagePost('/doServlet.soa', { key: 'education.GetEduHistoryAll', WORK_GB: work, EN_LIFE_SEQ_NO: lsn });
          ea = await history('ELOHIM');
          await sleep(150);
          pa = await history('PREACHING');
        }
        const saved = await send({ type: 'edu:subjects', member: { ...who, run: job.id, enrolled: !!lsn, ea: ea.map(subjectRow('ELOHIM')), pa: pa.map(subjectRow('PREACHING')) } });
        if (!saved || !saved.ok) throw new Error('the helper could not save it');
        if (lsn) read++;
      } catch (e) {
        failed.push(`${p.name}: ${e.message}`);
      }
      await sleep(150);
    }
    if (!read) return { ok: false, detail: 'No member could be read. ' + (failed[0] || '') };
    const left = enrolled.length - read - failed.length;
    const notes = [failed.length ? `${failed.length} failed (${failed[0]})` : '', left > 0 ? `${left} not reached in time` : ''].filter(Boolean);
    const seen = `${people.length} people in ${views.withPeople} of ${views.tried} views, ${people.length - enrolled.length} not enrolled`;
    return { ok: true, detail: `${read} of ${enrolled.length} enrolled members read (${seen})${notes.length ? ', ' + notes.join(', ') : ''}`, data: { read, total: enrolled.length, failed: failed.length } };
  }

  // The table only shows "MM-DD" and holds the last month, so the year is the one that puts the
  // date on or before today.
  function fullDate(mmdd) {
    const m = /^(\d\d)-(\d\d)$/.exec(mmdd || '');
    if (!m) return null;
    const now = new Date();
    const ymd = (y) => `${y}-${m[1]}-${m[2]}`;
    const today = now.toLocaleDateString('en-CA');
    return ymd(now.getFullYear()) <= today ? ymd(now.getFullYear()) : ymd(now.getFullYear() - 1);
  }

  // One tab: press its button (the page's own setTable redraws .historyTable), then read the rows.
  async function readEvalTab(value, role) {
    const btn = $(`button.saintGb[value="${value}"]`);
    if (!btn) return null;
    btn.click();
    await sleep(600);
    return $$('.historyTable tr').filter((tr) => tr.querySelector('td.date')).map((tr) => ({
      date: fullDate(text(tr.querySelector('td.date'))),
      role,
      presenter: text(tr.querySelector('td.target1 .nameInfo1')),
      evaluator: text(tr.querySelector('td.target')),
      subject: text(tr.querySelector('td.subject')),
    })).filter((x) => x.date);
  }

  async function readEvals() {
    // The page loads the month, then presses Presenter by itself; the table gets its header row.
    const ready = await waitFor(() => $('.historyTable tr'), 20000, 300);
    if (!ready) return { ok: false, detail: 'The preaching evaluation page did not show its list.' };
    await sleep(800);
    const presenter = await readEvalTab('EXAMINEE', 'presenter');
    const evaluator = await readEvalTab('EXAMINER', 'evaluator');
    if (!presenter || !evaluator) return { ok: false, detail: 'The Presenter and Evaluator tabs were not on the preaching evaluation page.' };
    return { ok: true, data: { rows: [...presenter, ...evaluator] } };
  }

  // Rows are tr[name=person] (id = the member's id, sgroup = the unit, reportYn = memo completed),
  // with td.name .nameCell and three .activityDiv[cd]. Anthony's unit is the one his own row is in
  // (his id is the page's EN_USER_LIFE_SEQ_NO). Mapped from Profile 5's cache, 2026-10-28.
  async function readUnit(job) {
    const want = job.date.replace(/-/g, '');
    if (new URLSearchParams(location.search).get('YYYYMMDD') !== want) {
      return { ok: false, detail: `The Church Activity Record opened another day than ${job.date}.` };
    }
    const ready = await waitFor(() => $$('tr[name=person]').length > 0, 15000);
    if (!ready) return { ok: false, detail: `The Church Activity Record showed no members for ${job.date}.` };
    await sleep(800);
    const src = $$('script:not([src])').map((x) => x.textContent).join('\n');
    const me = (/EN_USER_LIFE_SEQ_NO\s*:\s*"([0-9a-f]+)"/.exec(src) || [])[1];
    const mine = me && $$('tr[name=person]').find((tr) => tr.id === me);
    if (!mine) return { ok: false, detail: `I couldn't find your own row on the Church Activity Record for ${job.date}.` };
    const sgroup = mine.getAttribute('sgroup');
    const btn = $$('#sgroupContainer button').find((b) => b.value === sgroup);
    const blank = (t) => !t || t === 'undefined' || t === 'null';
    const members = $$('tr[name=person]').filter((tr) => tr.getAttribute('sgroup') === sgroup).map((tr) => ({
      name: text(tr.querySelector('td.name .nameCell')),
      me: tr === mine,
      completed: tr.getAttribute('reportYn') === 'Y',
      activities: $$('.activityDiv', tr).map((d) => ({ cd: +d.getAttribute('cd') || null, name: text(d) }))
        .filter((a) => !blank(a.name)),
      lsn: tr.id,
    })).filter((m) => m.name);
    // Each member's memo for the day, read with the same calls their Activity Report page makes:
    // the Bible studies under preaching (contact and subjects) and the members they educated.
    const scope = {
      EN_CHURCH_NO: (/EN_CHURCH_NO\s*:\s*"([0-9a-f]+)"/.exec(src) || [])[1] || '',
      EN_BRANCH_CHURCH_NO: ($('#branchSel option:checked') || {}).value || (/EN_BRANCH_CHURCH_NO\s*:[^']*'([0-9a-f]+)'/.exec(src) || [])[1] || '',
      DEPARTMENT_CD: onValue('span.group') || '',
      SEX_GB: ($('input[name=genderRadio]:checked') || {}).value || '',
      LGROUP_SEQ: onValue('#lgroupContainer') || '',
    };
    const gb = { ELOHIM_50SUBJECT_GB: 'E·A', PREACHING_SUBJECT_GB: 'P·A', MOSES_STICK_GB: 'MOSES', LMS: 'LMS', E: 'E·A', P: 'P·A', M: 'MOSES', L: 'LMS' };
    const subject = (...parts) => parts.map((x) => String(x || '').trim()).filter(Boolean).join(' ');
    let detailFailed = 0;
    for (const m of members) {
      if (!m.completed || !m.lsn) continue;
      try {
        const rows = await pagePost('/doServlet.soa', { key: 'attendance.GetPreacherActPreachStudy', YYYYMMDD: want, TIME_ZONE_GB: '1', EN_LIFE_SEQ_NO: m.lsn });
        const by = new Map();
        for (const r of Array.isArray(rows) ? rows : []) {
          const k = `${r.TARGET_SEQ}|${r.TARGET_NM}`;
          if (!by.has(k)) by.set(k, { contact: String(r.TARGET_NM || ''), kind: String(r.PREACH_ACT_GB_NM || ''), subjects: [] });
          const t = gb[r.SUBJECT_GB] ? subject(`(${gb[r.SUBJECT_GB]})`, r.SUBJECT_GB_CD_TEXT, r.SUBJECT_NM) : subject(r.SUBJECT_NM);
          if (t) by.get(k).subjects.push(t);
        }
        m.studies = [...by.values()];
        const day = await pagePost('/doServlet.soa', { key: 'attendance.GetPreacherActV2', EN_LIFE_SEQ_NO: m.lsn, YYYYMMDD: want, ...scope });
        const d0 = Array.isArray(day) ? day[0] : null;
        m.educated = [];
        if (d0 && d0.EDU_SAINT_STUDY_YN === 'Y' && d0.EN_ACT_DETAIL_NO) {
          const eds = await pagePost('/doServlet.soa', { key: 'attendance.GetPreacherActStudy', EN_LIFE_SEQ_NO: m.lsn, EN_ACT_DETAIL_NO: d0.EN_ACT_DETAIL_NO });
          const who = new Map();
          for (const r of Array.isArray(eds) ? eds : []) {
            const k = `${r.TARGET_SEQ}|${r.SAINT_NM}`;
            if (!who.has(k)) who.set(k, { name: String(r.SAINT_NM || ''), subjects: [] });
            const t = subject(gb[r.ACT_STUDY_GB] ? `(${gb[r.ACT_STUDY_GB]})` : '', r.ACT_STUDY_TXT_CD, r.ACT_STUDY_NM);
            if (t) who.get(k).subjects.push(t);
          }
          m.educated = [...who.values()];
        }
      } catch (e) {
        detailFailed++;
      }
      await sleep(150);
    }
    for (const m of members) delete m.lsn;
    return { ok: true, detail: detailFailed ? `${detailFailed} memos could not be opened` : undefined, data: { unit: btn ? text(btn) : null, members } };
  }

  (async () => {
    const r = await send({ type: 'page', signedIn: true, path });
    const job = r && r.job;
    if (!job) return;
    let result = null;
    try {
      if (job.kind === 'group-record' && path === '/preach_write.wmc') result = await readGroup(job);
      else if ((job.kind === 'edu-status' || job.kind === 'edu-record') && path === '/worship/saintEduStatus.wmc') result = await readEdu();
      else if (job.kind === 'edu-subjects' && path === '/worship/saintEduStatus.wmc') result = await readEduSubjects(job);
      else if (job.kind === 'eval-record' && path === EVALS) result = await readEvals();
      else if (job.kind === 'unit-activity' && path === RECORD) result = await readUnit(job);
    } catch (e) {
      result = { ok: false, detail: 'The helper hit a problem reading the page: ' + e.message };
    }
    if (result) send({ type: 'job:result', result });
  })();
})();
