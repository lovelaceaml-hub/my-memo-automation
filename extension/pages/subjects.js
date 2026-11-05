// Education Subjects: everyone's counts at the top. Below, one person's subjects with their dates,
// and buttons that narrow the list to what that person has not listened to or not been evaluated on.

const grid = document.getElementById('grid');
const lead = document.getElementById('lead');

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  e.append(...kids.filter((k) => k != null));
  return e;
}

const heard = (s) => !!(s.listenedAfter || s.listenedBefore);
const shortDate = (d) => (d === 'yes' ? 'Yes' : d ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' }) : '');

const FILTERS = [
  { key: 'all', label: 'All subjects', keep: () => true },
  { key: 'listen', label: 'Not listened', keep: (s) => !heard(s) },
  { key: 'eval', label: 'Not evaluated', keep: (s) => s.canEvaluate && !s.evaluated },
];
const filterOf = (key) => FILTERS.find((f) => f.key === key);

let current = null; // the person shown
let filter = 'all';
let detail = null;
let table = null;

function subjectTable(rows) {
  const cell = (v) => el('td', { className: v ? 'done' : 'missing', textContent: shortDate(v) || 'Not yet' });
  const head = ['Subject', 'Listened, before baptism', 'Listened, after baptism', 'Evaluated'].map((t) => el('th', { textContent: t }));
  return el('div', { className: 'scroll' }, el('table', { className: 'evals' }, el('thead', null, el('tr', null, ...head)), el('tbody', null,
    ...rows.map((s) => {
      // Listening counts once, before or after baptism, so the other column is only blank.
      const listened = (v) => (v || heard(s) ? el('td', { className: v ? 'done' : 'none', textContent: shortDate(v) || '-' }) : cell(null));
      return el('tr', null,
        el('td', { className: 'subject', textContent: `${s.code} ${s.name}` }),
        listened(s.listenedBefore), listened(s.listenedAfter),
        s.canEvaluate ? cell(s.evaluated) : el('td', { className: 'none', textContent: 'n/a' }));
    }))));
}

function section(title, rows, f) {
  const shown = rows.filter(f.keep);
  const count = f.key === 'all' ? `${rows.length} subjects` : `${shown.length} of ${rows.length} left`;
  return [
    el('h3', null, `${title} `, el('span', { className: 'sum', textContent: count })),
    shown.length ? subjectTable(shown) : el('p', { className: 'note', textContent: 'Nothing left here.' }),
  ];
}

function drawPerson() {
  detail.textContent = '';
  if (!current) return;
  const both = [...current.ea, ...current.pa];
  detail.append(
    el('h2', { textContent: current.name }),
    el('p', { className: 'note', textContent: [current.course, current.stage ? `Stage ${current.stage}` : ''].filter(Boolean).join(', ') }),
    el('div', { className: 'filters' }, ...FILTERS.map((f) => el('button', {
      type: 'button',
      className: f.key === filter ? 'filter on' : 'filter',
      textContent: `${f.label} (${both.filter(f.keep).length})`,
      onclick: () => { filter = f.key; drawPerson(); },
    }))),
    ...section('E·A', current.ea, filterOf(filter)),
    ...section('P·A', current.pa, filterOf(filter)),
  );
}

function show(person, key) {
  current = person;
  filter = key;
  drawTable();
  drawPerson();
  detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function drawTable() {
  table.textContent = '';
  const heads = ['Name', 'Course', 'Stage', 'E·A listened', 'E·A evaluated', 'P·A listened', 'P·A evaluated'];
  const countCell = (m, done, total, key) => el('td', null, el('button', {
    type: 'button', className: 'count', textContent: `${done} / ${total}`, title: `Show what ${m.name} has left`, onclick: () => show(m, key),
  }));
  const rows = app.members.map((m) => {
    if (m.enrolled === false) {
      return el('tr', null, el('td', { className: 'name', textContent: m.name }), el('td', { textContent: m.course }), el('td', { className: 'none', colSpan: 5, textContent: 'No subject details in My Memo' }));
    }
    const evaluable = (rows2) => rows2.filter((s) => s.canEvaluate);
    return el('tr', { className: m === current ? 'picked' : '' },
      el('td', { className: 'name' }, el('button', { type: 'button', className: 'person', textContent: m.name, onclick: () => show(m, 'all') })),
      el('td', { textContent: m.course }), el('td', { textContent: m.stage }),
      countCell(m, m.ea.filter(heard).length, m.ea.length, 'listen'),
      countCell(m, evaluable(m.ea).filter((s) => s.evaluated).length, evaluable(m.ea).length, 'eval'),
      countCell(m, m.pa.filter(heard).length, m.pa.length, 'listen'),
      countCell(m, evaluable(m.pa).filter((s) => s.evaluated).length, evaluable(m.pa).length, 'eval'));
  });
  table.append(el('div', { className: 'scroll' }, el('table', null,
    el('thead', null, el('tr', null, ...heads.map((t, i) => el('th', { className: i ? '' : 'name', textContent: t })))),
    el('tbody', null, ...rows))));
}

const app = { members: [] };

(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'edu:subjects:get' }).catch(() => null);
  if (!r) { lead.textContent = 'The helper on your Mac is not answering right now, so the record cannot be shown.'; return; }
  app.members = (r.members || []).filter((m) => Array.isArray(m.ea))
    .sort((a, b) => (a.enrolled === false) - (b.enrolled === false) || a.name.localeCompare(b.name));
  if (!app.members.length) { lead.textContent = 'Nothing recorded yet. The record is made at 9:20 PM every night.'; return; }
  lead.textContent = `Recorded at 9:20 PM every night. Last read ${new Date(r.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}. Click a name for their subjects and dates, or a number for what they have left.`;
  table = el('div');
  detail = el('section', { id: 'person' });
  grid.append(table, detail);
  current = app.members.find((m) => m.enrolled !== false) || null;
  drawTable();
  drawPerson();
})();
