// More Records: what the nightly records chore has saved, one tab per subject.

const grid = document.getElementById('grid');
const lead = document.getElementById('lead');

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  e.append(...kids.filter((k) => k != null));
  return e;
}

const yes = (v, on = 'Yes', off = 'No') => el('td', { className: v ? 'yes' : 'no', textContent: v ? on : off });
const td = (t, className = '') => el('td', { textContent: t == null || t === '' ? '-' : String(t), className });
const firstName = (n) => String(n).split(' ')[0];

function table(heads, rows) {
  return el('div', { className: 'scroll' }, el('table', { className: 'evals' },
    el('thead', null, el('tr', null, ...heads.map((t) => el('th', { textContent: t })))),
    el('tbody', null, ...rows.map((r) => el('tr', null, ...r)))));
}
const none = (t) => el('p', { className: 'note', textContent: t });
const section = (title, open, ...kids) => el('details', { className: 'month', open }, el('summary', null, el('span', { className: 'm', textContent: title })), ...kids);
const newestFirst = (o) => Object.entries(o || {}).sort((a, b) => (a[0] < b[0] ? 1 : -1));

const TABS = {
  Attendance: (r) => {
    const days = newestFirst(r.attendance);
    if (!days.length) return [none('Nothing recorded yet.')];
    return days.map(([, s], i) => section(`${s.date}${s.service ? ', ' + s.service : ''}: ${s.members.filter((m) => m.onsite).length} on site, ${s.members.filter((m) => m.online).length} online, of ${s.members.length}`, i === 0,
      table(['Name', 'On site', 'Arrived', 'Online', 'Individual', ...(s.months || [])],
        s.members.map((m) => [td(m.name), yes(m.onsite), td(m.arrived), yes(m.online), td(m.individual), ...m.months.map((x) => td(x))]))));
  },
  'Sabbath School': (r) => {
    const days = newestFirst(r.school);
    if (!days.length) return [none('Nothing recorded yet.')];
    return days.map(([date, s], i) => section(`${date}: ${s.members.filter((m) => m.attended).length} of ${s.members.length}`, i === 0,
      table(['Name', 'Sabbath School'], s.members.map((m) => [td(m.name), yes(m.attended)]))));
  },
  Festival: (r) => {
    const f = r.festival;
    if (!f) return [none('Nothing recorded yet.')];
    const cols = [['simple', 'Simple'], ['valid', 'Valid'], ['baptism', 'Baptism'], ['attendance', 'Attendance'], ['education', 'Education'], ['online', 'Online Mission']];
    return [el('p', { className: 'note', textContent: [f.title, f.period].filter(Boolean).join(', ') + '. This is the latest festival My Memo shows; each number is time, then score.' }),
      table(['Name', 'Total score', ...cols.map((c) => c[1])],
        [...f.members].sort((a, b) => b.total - a.total).map((m) => [td(m.name), td(m.total), ...cols.map(([k]) => td(`${m[k].time} / ${m[k].score}`))]))];
  },
  'Education goals': (r) => {
    const days = newestFirst(r.goals);
    if (!days.length) return [none('Nothing recorded yet.')];
    const [, g] = days[0];
    const rate = (x) => (x ? `${x.thisMonth} (goal ${x.goal}, last month ${x.lastMonth})` : '-');
    const label = { full: 'Completed', half: 'Took part', x: 'Not yet' };
    const enrolled = g.members.filter((m) => m.current);
    const behind = enrolled.filter((m) => m.current !== 'full');
    return [
      table(['', 'This month'], [[td('Participation'), td(rate(g.participation))], [td('Course completion'), td(rate(g.completion))]]),
      el('h3', { textContent: `Not completed this month (${behind.length} of ${enrolled.length})` }),
      behind.length ? table(['Name', 'Course', 'Stage', 'This month', 'Last month'], behind.map((m) => [td(m.name), td(m.course), td(m.stage), td(label[m.current] || '-'), td(label[m.previous] || '-')])) : none('Everyone has completed this month.'),
    ];
  },
  'Offline education': (r) => {
    const months = newestFirst(r.offline);
    if (!months.length) return [none('Nothing recorded yet.')];
    return [el('p', { className: 'note', textContent: 'Your own participation, from My Offline Education Participation Status.' }),
      ...months.map(([m, rows]) => section(m, true, rows.length ? table(['Date', 'Subject', 'Done'], rows.map((x) => [td(x.date), td(x.subject, 'subject'), yes(x.completed)])) : none('No education that month.')))];
  },
  'Update notices': (r) => {
    if (!(r.updates || []).length) return [none('Nothing recorded yet.')];
    return [table(['Date', 'Notice'], r.updates.map((u) => [td(u.date), td(u.title, 'subject')]))];
  },
};

(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'records:get' }).catch(() => null);
  if (!r) { lead.textContent = 'The helper on your Mac is not answering right now, so the record cannot be shown.'; return; }
  lead.textContent = 'Saved from My Memo at 9:30 PM every night. The helper only reads these pages.';
  const body = el('div');
  const bar = el('div', { className: 'filters' });
  const draw = (name) => {
    bar.textContent = '';
    bar.append(...Object.keys(TABS).map((t) => el('button', { type: 'button', className: t === name ? 'filter on' : 'filter', textContent: t, onclick: () => draw(t) })));
    body.textContent = '';
    body.append(...TABS[name](r));
  };
  grid.append(bar, body);
  draw('Attendance');
})();
