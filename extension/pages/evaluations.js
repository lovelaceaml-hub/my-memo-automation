// Evaluation Record: an overview of each month (presented, evaluated), then the Presenter and
// Evaluator lists grouped by month, newest first.

const grid = document.getElementById('grid');

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  e.append(...kids.filter((k) => k != null));
  return e;
}

const at = (ymd) => new Date(ymd + 'T12:00:00');
const dayLabel = (ymd) => at(ymd).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' });
const monthLabel = (ym) => at(ym + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

const ROLES = [
  { key: 'presenter', title: 'Presenter', what: 'evaluations you received' },
  { key: 'evaluator', title: 'Evaluator', what: 'evaluations you gave' },
];

function list(rows) {
  const head = el('tr', null, ...['Date', 'Presenter', 'Evaluator', 'Subject'].map((t) => el('th', { textContent: t })));
  return el('div', { className: 'scroll' }, el('table', { className: 'evals' }, el('thead', null, head), el('tbody', null,
    ...rows.map((x) => el('tr', null, el('td', { textContent: dayLabel(x.date) }), el('td', { textContent: x.presenter }),
      el('td', { textContent: x.evaluator }), el('td', { className: 'subject', textContent: x.subject }))))));
}

(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'evals:get' }).catch(() => null);
  grid.textContent = '';
  if (!r || !Array.isArray(r.rows)) {
    grid.append(el('p', { className: 'note', textContent: 'The helper on your Mac is not answering right now, so the record cannot be shown.' }));
    return;
  }
  if (!r.rows.length) {
    grid.append(el('p', { className: 'note', textContent: 'Nothing recorded yet. The first record is made tonight at 8:50 PM.' }));
    return;
  }
  const rows = [...r.rows].sort((a, b) => (a.date < b.date ? 1 : -1));
  const months = [...new Set(rows.map((x) => x.date.slice(0, 7)))];
  const count = (ym, role) => rows.filter((x) => x.role === role && x.date.startsWith(ym)).length;

  // Overview: one row per month.
  grid.append(el('h2', { textContent: 'Every month' }), el('div', { className: 'scroll' }, el('table', null,
    el('thead', null, el('tr', null, el('th', { className: 'name', textContent: 'Month' }), ...ROLES.map((x) => el('th', { textContent: x.title })))),
    el('tbody', null, ...months.map((ym) => el('tr', null, el('td', { className: 'name', textContent: monthLabel(ym) }),
      ...ROLES.map((x) => { const n = count(ym, x.key); return el('td', { className: n ? '' : 'zero', textContent: n ? String(n) : '-' }); })))))));

  for (const role of ROLES) {
    grid.append(el('h2', { textContent: `${role.title}: ${role.what}` }));
    const mine = rows.filter((x) => x.role === role.key);
    if (!mine.length) { grid.append(el('p', { className: 'note', textContent: 'None recorded yet.' })); continue; }
    for (const ym of months) {
      const m = mine.filter((x) => x.date.startsWith(ym));
      if (!m.length) continue;
      grid.append(el('details', { className: 'month', open: ym === months[0] },
        el('summary', null, el('span', { className: 'm', textContent: monthLabel(ym) }), ' ', el('span', { className: 'sum', textContent: `${m.length}` })),
        list(m)));
    }
  }
})();
