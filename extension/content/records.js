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

  const READERS = { 'rec-dates': readDates, 'rec-attendance': readAttendance, 'rec-school': readSchool, 'rec-festival': readFestival, 'rec-updates': readUpdates, 'rec-offline': readOffline };

  (async () => {
    if (MMH.onLoginPage) return; // memo.js reports the sign-in
    const r = await send({ type: 'job:mine' });
    const job = r && r.job;
    const read = job && READERS[job.kind];
    if (!read) return;
    let result;
    try {
      result = await read(job);
    } catch (e) {
      result = { ok: false, detail: 'The helper hit a problem reading the page: ' + e.message };
    }
    send({ type: 'job:result', result });
  })();
})();
