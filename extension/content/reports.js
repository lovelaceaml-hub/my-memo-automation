// Reads two My Memo pages for scheduled chores (the Mac companion asks; nothing is changed):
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

(() => {
  if (window.top !== window || !window.MMH) return;
  const { $, $$, waitFor, sleep, send } = MMH;
  const path = location.pathname;
  const EVALS = '/mobileEdu50SubjectList.wmc';
  const RECORD = '/worship/activityWrite.wmc';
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
    })).filter((m) => m.name);
    return { ok: true, data: { unit: btn ? text(btn) : null, members } };
  }

  (async () => {
    const r = await send({ type: 'page', signedIn: true, path });
    const job = r && r.job;
    if (!job) return;
    let result = null;
    try {
      if (job.kind === 'group-record' && path === '/preach_write.wmc') result = await readGroup(job);
      else if (job.kind === 'edu-status' && path === '/worship/saintEduStatus.wmc') result = await readEdu();
      else if (job.kind === 'eval-record' && path === EVALS) result = await readEvals();
      else if (job.kind === 'unit-activity' && path === RECORD) result = await readUnit(job);
    } catch (e) {
      result = { ok: false, detail: 'The helper hit a problem reading the page: ' + e.message };
    }
    if (result) send({ type: 'job:result', result });
  })();
})();
