// Reads more My Memo pages for the nightly "records" chore (the Mac companion asks). Every reader
// only looks at the page: no box is ticked and no Save, Temporary Save or Report is pressed, even on
// the attendance forms. Life numbers and tithe columns are left out.

(() => {
  if (window.top !== window || !window.MMH) return;
  const { $, $$, waitFor, sleep, send } = MMH;
  const text = (el) => (el ? el.innerText.replace(/\s+/g, ' ').trim() : '');
  const firstLine = (el) => (el ? el.innerText.split('\n').map((l) => l.trim()).filter(Boolean)[0] || '' : '');
  const num = (el) => { const n = parseFloat(text(el)); return Number.isFinite(n) ? n : 0; };
  const people = () => $$('tr[name="person"]');

  async function settled() {
    await sleep(800);
    await waitFor(() => { const l = $('#dvLoading'); return !l || getComputedStyle(l).display === 'none'; }, 15000);
    await sleep(400);
  }

  // Attendance Record: the worship days and times the page offers.
  async function readDates() {
    const radios = () => $$('.worshipDay input[name="worshipTime"]');
    if (!(await waitFor(() => radios().length > 0, 15000))) return { ok: false, detail: 'The Attendance Record showed no worship days.' };
    await settled();
    const services = [];
    for (const day of $$('.worshipDay')) {
      const times = $$('input[name="worshipTime"]', day);
      const list = times.map((r) => r.value);
      for (const r of times) {
        services.push({ date: `${day.id.slice(0, 4)}-${day.id.slice(4, 6)}-${day.id.slice(6, 8)}`, time: r.value, last: list[list.length - 1], list: list.join('-') + '-', label: text(r.parentElement) });
      }
    }
    return { ok: true, data: { services } };
  }

  // One service's form: who was there on site, online or by individual worship.
  async function readAttendance() {
    if (!(await waitFor(() => people().length > 0, 15000))) return { ok: false, detail: 'The attendance form showed no members.' };
    await settled();
    const members = people().map((tr) => {
      const counts = $$('td.ws', tr).slice(-3).map(num);
      const onsite = $('.spCheck', tr);
      const online = $('input[value="online"]', tr);
      const individual = $('select[name="worshipCode1"]', tr);
      return {
        name: firstLine($('td.name', tr)),
        onsite: !!(onsite && onsite.hasAttribute('checked')),
        arrived: text($('.spArrive', tr)),
        online: !!(online && online.checked),
        individual: individual && individual.selectedIndex > 0 && !/^select$/i.test(text(individual.selectedOptions[0])) ? text(individual.selectedOptions[0]) : '',
        months: counts,
      };
    });
    const heads = $$('th.attCnt, th.ws').map(text).filter((t) => /^\d\d-\d\d$/.test(t));
    return { ok: true, data: { members, months: heads.slice(-3) } };
  }

  async function readSchool() {
    if (!(await waitFor(() => people().length > 0, 15000))) return { ok: false, detail: 'The Sabbath School form showed no members.' };
    await settled();
    return { ok: true, data: { members: people().map((tr) => {
      const box = $('input[value="schoolAtt"]', tr);
      return { name: firstLine($('td.name', tr)), attended: !!(box && box.checked) };
    }) } };
  }

  // The festival on /groupActivity.wmc: each person has a Time row and a Score row.
  async function readFestival() {
    if (!(await waitFor(() => people().length > 0, 15000))) return { ok: false, detail: 'The festival page showed no members.' };
    await settled();
    const period = (document.body.innerText.match(/\d{4}\.\d\d\.\d\d\s*~\s*\d{4}\.\d\d\.\d\d/) || [''])[0];
    const title = ($$('h1, h2, h3, .title, .tit').map(text).find((t) => /festival/i.test(t))) || 'Preaching festival';
    const cols = ['simple', 'valid', 'baptism', 'attendance', 'education', 'online'];
    const members = people().map((tr) => {
      const time = $$('td.cnt', tr).map(num);
      const scoreRow = tr.nextElementSibling;
      const score = scoreRow ? $$('td.cnt', scoreRow).map(num) : [];
      const row = { name: firstLine($('.nameCell', tr) || $('td.name', tr)), total: time[0] || 0 };
      cols.forEach((c, i) => { row[c] = { time: time[i + 1] || 0, score: score[i] || 0 }; });
      return row;
    });
    return { ok: true, data: { title, period, members } };
  }

  async function readUpdates() {
    await waitFor(() => $$('.card .title').length > 0, 15000);
    await settled();
    return { ok: true, data: { updates: $$('.card').map((c) => {
      const title = text($('.title', c));
      const date = (text(c).match(/\d{4}\.\d\d\.\d\d/) || [''])[0];
      return { title, date };
    }).filter((u) => u.title) } };
  }

  // My Offline Education Participation Status, for each month the page offers.
  async function readOffline() {
    await waitFor(() => $$('#btnMonthArea .btnMonth').length > 0, 15000);
    await settled();
    const months = {};
    for (const value of $$('#btnMonthArea .btnMonth').map((b) => b.value)) {
      const b = $$('#btnMonthArea .btnMonth').find((x) => x.value === value);
      if (b && !b.classList.contains('on')) { b.click(); await settled(); }
      months[value] = $$('.eduOffMeeting').map((m) => ({
        date: text($('.meetingDate', m)),
        subject: text($('.offLstFlexL div', m)),
        completed: !!$('.completeY', m),
      }));
    }
    return { ok: true, data: { months } };
  }

  // Your own connected contacts (Activity > Connected) and the subjects each has studied, read with
  // the same calls the list and each contact's page make. Listener names stay as My Memo masks them.
  async function readContacts() {
    const trace = (step) => send({ type: 'login:trace', step: 'contacts:' + step });
    trace('start');
    await settled();
    const post = async (params) => {
      const res = await fetch('/doServlet.soa', { method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-requested-with': 'XMLHttpRequest' }, body: new URLSearchParams(params) });
      const body = await res.text();
      try { return JSON.parse(body); } catch (_) { throw new Error('My Memo did not answer with data'); }
    };
    const d = new Date();
    const ymd = (x) => `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
    const from = new Date(d); from.setFullYear(d.getFullYear() - 3);
    let list = await post({ key: 'gospel.GetPreachingRecord', ST_YYYYMMDD: ymd(from), EN_YYYYMMDD: ymd(d), CONNECT_YN: 'Y' });
    if (!Array.isArray(list)) list = (list && list.rows) || [];
    trace('list:' + list.length);
    const STATUS = { 1: 'Connected', 2: 'Not connected', 3: 'Baptized' };
    const contacts = [];
    for (const c of list.slice(0, 80)) {
      const rows = await post({ key: 'gospel.GetPreachingRecordConnection', ORDER_GB: 'DATE', EN_PREACH_RECORD_NO: c.EN_PREACH_RECORD_NO, VERSION: '2' });
      const sessions = (Array.isArray(rows) ? rows : []).map((r) => {
        const codes = String(r.PREACH_STUDY_SUBJECT_GB_CD_TEXT || '').split(',').filter(Boolean);
        const names = String(r.PREACH_STUDY_SUBJECT_GB_NM || '').split(',');
        return {
          date: String(r.PROMISE_DT || '').slice(0, 10),
          kind: r.ACT_GB === 'GROWING' ? 'Growing Academy' : r.PREACH_ACT_GB_NM || 'Basic Truth',
          subjects: codes.map((code, i) => `${code.replace(/APP-DEF/, 'Countermeasures ').replace(/APP-TRUTH/, 'Sermon Preaching ').replace(/APP-VOD/, 'Videos ')} ${names[i] || ''}`.replace(/\s+/g, ' ').trim()),
        };
      });
      contacts.push({ date: String(c.YYYYMMDD || '').slice(0, 10), listener: String(c.TARGET_PERSON_NM || ''), status: c.ATTENDANT_YN === 'Y' ? 'Attending' : STATUS[c.PREACH_STATUS_GB] || '', sessions });
      if (contacts.length % 10 === 0) trace('read:' + contacts.length);
      await sleep(150);
    }
    return { ok: true, detail: `${contacts.length} connected contacts`, data: { contacts } };
  }

  // ---- forms filled in from a message. Nothing here presses Save, Temporary Save or Report. ----

  // One typed name to one row: every typed word must be a word of the name.
  function matchNames(typed, rows) {
    const missing = [];
    const matched = new Set();
    for (const t of typed) {
      const words = t.toLowerCase().split(/\s+/);
      const hits = rows.filter((r) => words.every((w) => r.name.toLowerCase().split(/\s+/).includes(w)));
      if (hits.length === 1) matched.add(hits[0]);
      else missing.push(hits.length ? `"${t}" matches ${hits.map((r) => r.name).join(' and ')}` : `"${t}" is not on the list`);
    }
    return { matched, missing };
  }

  async function fillSchool(job) {
    if (!(await waitFor(() => people().length > 0, 15000))) return { ok: false, detail: 'The Sabbath School form showed no members.' };
    await settled();
    const rows = people().map((tr) => ({ name: firstLine($('td.name', tr)), box: $('input[value="schoolAtt"]', tr) })).filter((r) => r.box);
    if (rows.every((r) => r.box.disabled)) return { ok: false, detail: 'This form is locked, so it has probably been reported already.' };
    const { mode, names } = job.school;
    const { matched, missing } = matchNames(names, rows);
    if (missing.length) return { ok: false, detail: missing.join('; ') };
    for (const r of rows) {
      const want = mode === 'all' || (mode === 'allBut' ? !matched.has(r) : matched.has(r));
      if (r.box.checked !== want && !r.box.disabled) r.box.click();
    }
    const first = (r) => r.name.split(' ')[0];
    const yes = rows.filter((r) => r.box.checked);
    const no = rows.filter((r) => !r.box.checked);
    return { ok: true, keepTab: true, detail: `Attended (${yes.length}): ${yes.map(first).join(', ') || 'nobody'}.\nNot attended (${no.length}): ${no.map(first).join(', ') || 'nobody'}.` };
  }

  const SCORE_GROUPS = [['Voice', 'gr6'], ['Attitude', 'gr5'], ['Contents', 'gr1'], ['Flow', 'gr2'], ['Understanding', 'gr3'], ['Emotivity', 'gr4']];

  function setField(el, value) {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function fillEval(job) {
    const ev = job.evaluation;
    if (!(await waitFor(() => $('#name2') && $('.btnSearchR'), 15000))) return { ok: false, detail: 'The evaluation form did not open.' };
    await settled();
    setField($('#eval_dt'), job.date);
    $('#name2').value = ev.presenter;
    $('.btnSearchR').click();
    const found = await waitFor(() => $('#life_seq_no2').value || $$('#tblResult .btnNameSave').length, 10000);
    if (!found) return { ok: false, detail: `No one was found for "${ev.presenter}".` };
    if (!$('#life_seq_no2').value) {
      const rows = $$('#tblResult tr').filter((tr) => $('.btnNameSave', tr)).map((tr) => ({ name: firstLine(tr), btn: $('.btnNameSave', tr) }));
      const { matched } = matchNames([ev.presenter], rows);
      if (matched.size !== 1) return { ok: false, detail: `"${ev.presenter}" matches ${rows.length} people: ${rows.slice(0, 6).map((r) => r.name).join(', ')}. Send the full name.` };
      [...matched][0].btn.click();
    }
    if (!(await waitFor(() => { const l = $('.elcaOkLayer'); return l && getComputedStyle(l).display !== 'none'; }, 10000))) {
      return { ok: false, detail: 'My Memo did not accept that presenter.' };
    }
    const sermon = $('#group_nm1');
    if (sermon && !sermon.checked) sermon.click();
    setField($('#eval_lang'), 'ENG');
    const stage = ev.code.split('-')[0];
    if (![...$('#LEVEL_GB').options].some((o) => o.value === stage)) return { ok: false, detail: `The form has no stage ${stage}.` };
    setField($('#LEVEL_GB'), stage);
    // The list numbers subjects within the stage: "3-1" is "1. The Trinity" under stage 3.
    const number = ev.code.split('-')[1];
    const subject = await waitFor(() => [...$('#SUBJECT_GB').options].find((o) => o.text.trim().startsWith(number + '.')), 10000);
    if (!subject) return { ok: false, detail: `Stage ${stage} has no subject ${ev.code}. It lists: ${[...$('#SUBJECT_GB').options].slice(1, 4).map((o) => o.text.trim()).join('; ')}.` };
    setField($('#SUBJECT_GB'), subject.value);
    SCORE_GROUPS.forEach(([, g], i) => {
      const pick = (name, label) => { const b = $$(`button[name="${name}"]`).find((x) => x.textContent.trim() === label); if (b) b.click(); };
      pick(`${g}-1`, ev.scores[i].n);
      pick(`${g}-2`, ev.scores[i].pm);
    });
    if (ev.opinion) setField($('#EXAMINER_MEMO'), ev.opinion);
    const shown = SCORE_GROUPS.map(([label, g]) => `${label} ${$(`#${g}-1`).value}${$(`#${g}-2`).value === '0' ? '' : $(`#${g}-2`).value}`).join(', ');
    return { ok: true, keepTab: true, detail: `Presenter: ${text($('.presenter')) || ev.presenter}\nSubject: ${subject.text.trim()}\nDate: ${$('#eval_dt').value}\n${shown}${ev.opinion ? `\nOpinion: ${ev.opinion}` : ''}` };
  }

  // ---- a Connected preaching record, saved from Anthony's message (his choice, like Unconnected) ----

  async function saveConnected(job, progress) {
    const c = job.connected;
    const said = `Connected record for ${job.date}, ${c.listener}`;
    // After Save, My Memo opens another page and this script starts again. Never press Save twice.
    if (progress && progress[0]) {
      if (location.pathname === '/write_new.wmc') return { ok: false, detail: `Save was already pressed for the ${said}, and My Memo came back to the form. Please check Activity > Connected.` };
      return { ok: true, detail: `Saved: ${said}. See it in Activity > Connected.` };
    }
    if (!(await waitFor(() => $('#preachDate') && $('#btnSave') && $('#cdAgeGb'), 20000))) return { ok: false, detail: 'The Connected form did not load.' };
    await sleep(1500); // the page fills in the region and team member 1 after it loads
    if (!/Las Vegas/i.test(text($('#areaName')))) return { ok: false, detail: 'The form did not open on the region of your church.' };
    if (!$('#partnerLsn1').value) return { ok: false, detail: 'The form did not fill in you as team member 1.' };
    document.documentElement.dataset.mmhJob = '1'; // My Memo's plain alerts come to this script
    let lastAlert = '';
    document.addEventListener('mmh:alert', (e) => { lastAlert = e.detail; });
    const fill = (el, v) => { el.value = v; for (const t of ['input', 'change', 'keyup', 'blur']) el.dispatchEvent(new Event(t, { bubbles: true })); };
    fill($('#preachDate'), job.date);
    fill($('#nickName'), c.listener);
    fill($('#cdAgeGb'), String(c.age));
    fill($('#cdBaptismPreachType'), String(c.klass));
    fill($('#cdBaptismPreachMethod'), String(c.type));
    if (c.memo && $('#memo')) fill($('#memo'), c.memo);
    const tools = $('#multiCombo');
    for (const cd of c.tools || []) { const o = tools.querySelector(`option[value="${cd}"]`); if (o) o.selected = true; }
    tools.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(500);
    const check = [['#preachDate', job.date], ['#nickName', c.listener], ['#cdAgeGb', String(c.age)], ['#cdBaptismPreachType', String(c.klass)], ['#cdBaptismPreachMethod', String(c.type)]];
    const wrong = check.find(([s, v]) => $(s).value !== v);
    if (wrong) return { ok: false, detail: `The form did not take ${wrong[0]}, so nothing was saved.` };
    const marked = await send({ type: 'job:progress', record: 0, state: 'saving' });
    if (!marked || !marked.ok) return { ok: false, detail: "Couldn't keep track of the record, so it was not saved." };
    while (MMH.dialogText()) { MMH.closeDialog(); await sleep(300); }
    $('#btnSave').click();
    const asked = await waitFor(() => lastAlert || (/real name|continue registering/i.test(MMH.dialogText()) && 'confirm') || MMH.dialogText(), 10000, 250);
    if (asked !== 'confirm') {
      const why = lastAlert || MMH.dialogText() || 'nothing happened';
      MMH.closeDialog();
      await send({ type: 'job:progress', record: 0, state: null }); // not saved
      return { ok: false, detail: `My Memo did not save it: "${why}"` };
    }
    MMH.confirmDialog();
    // On success the page changes and this script ends here. Still here after 25 seconds means trouble.
    const failed = await waitFor(() => lastAlert || (MMH.dialogText() && !/real name|continue registering/i.test(MMH.dialogText()) && MMH.dialogText()), 25000, 250);
    MMH.closeDialog();
    return { ok: false, detail: `I pressed Save but couldn't tell whether My Memo kept it (${failed || 'no answer'}). Please check Activity > Connected before sending it again.` };
  }

  const READERS = { 'rec-contacts': readContacts, 'connect-new': saveConnected, 'school-fill': fillSchool, 'eval-fill': fillEval, 'rec-dates': readDates, 'rec-attendance': readAttendance, 'rec-school': readSchool, 'rec-festival': readFestival, 'rec-updates': readUpdates, 'rec-offline': readOffline };

  (async () => {
    if (MMH.onLoginPage) return; // memo.js reports the sign-in
    const r = await send({ type: 'job:mine' });
    const job = r && r.job;
    const read = job && READERS[job.kind];
    if (!read) return;
    let result;
    try {
      result = await read(job, r.progress);
    } catch (e) {
      result = { ok: false, detail: 'The helper hit a problem reading the page: ' + e.message };
    }
    send({ type: 'job:result', result });
  })();
})();
