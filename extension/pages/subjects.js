// Education Subjects: for each member, how many E.A and P.A subjects they have listened to and been
// evaluated on, then every subject with its dates.

const grid = document.getElementById('grid');
const lead = document.getElementById('lead');

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  e.append(...kids.filter((k) => k != null));
  return e;
}

const listened = (s) => s.listenedAfter || s.listenedBefore;
const shortDate = (d) => (d && d !== 'yes' ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit' }) : d ? 'Yes' : '');
const counts = (rows) => ({
  heard: rows.filter(listened).length,
  evaluated: rows.filter((s) => s.evaluated).length,
  total: rows.length,
  canEvaluate: rows.filter((s) => s.canEvaluate).length,
});

function subjectTable(rows) {
  const head = ['Subject', 'Listened, before baptism', 'Listened, after baptism', 'Evaluated'].map((t) => el('th', { textContent: t }));
  const cell = (v) => el('td', { className: v ? 'done' : 'none', textContent: shortDate(v) || '–' });
  return el('div', { className: 'scroll' }, el('table', { className: 'evals' }, el('thead', null, el('tr', null, ...head)), el('tbody', null,
    ...rows.map((s) => el('tr', null,
      el('td', { className: 'subject', textContent: `${s.code} ${s.name}` }),
      cell(s.listenedBefore), cell(s.listenedAfter),
      s.canEvaluate ? cell(s.evaluated) : el('td', { className: 'none', textContent: 'n/a' }))))));
}

function memberBlock(m) {
  if (m.enrolled === false) return null; // My Memo has no subject details for them
  const ea = counts(m.ea);
  const pa = counts(m.pa);
  return el('details', { className: 'month' },
    el('summary', null, el('span', { className: 'm', textContent: m.name }), ' ',
      el('span', { className: 'sum', textContent: `E·A listened ${ea.heard}, evaluated ${ea.evaluated} · P·A listened ${pa.heard}, evaluated ${pa.evaluated}` })),
    el('h3', { textContent: 'E·A' }), subjectTable(m.ea),
    el('h3', { textContent: 'P·A' }), subjectTable(m.pa));
}

function overview(members) {
  const heads = ['Name', 'Course', 'Stage', 'E·A listened', 'E·A evaluated', 'P·A listened', 'P·A evaluated'];
  return el('div', { className: 'scroll' }, el('table', null,
    el('thead', null, el('tr', null, ...heads.map((t, i) => el('th', { className: i ? '' : 'name', textContent: t })))),
    el('tbody', null, ...members.map((m) => {
      if (m.enrolled === false) {
        return el('tr', null, el('td', { className: 'name', textContent: m.name }), el('td', { textContent: m.course }), el('td', { className: 'none', colSpan: 5, textContent: 'No subject details in My Memo' }));
      }
      const ea = counts(m.ea);
      const pa = counts(m.pa);
      return el('tr', null, el('td', { className: 'name', textContent: m.name }), el('td', { textContent: m.course }), el('td', { textContent: m.stage }),
        el('td', { textContent: `${ea.heard} / ${ea.total}` }), el('td', { textContent: `${ea.evaluated} / ${ea.canEvaluate}` }),
        el('td', { textContent: `${pa.heard} / ${pa.total}` }), el('td', { textContent: `${pa.evaluated} / ${pa.canEvaluate}` }));
    }))));
}

(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'edu:subjects:get' }).catch(() => null);
  if (!r) { lead.textContent = 'The helper on your Mac is not answering right now, so the record cannot be shown.'; return; }
  const members = (r.members || []).filter((m) => Array.isArray(m.ea));
  if (!members.length) { lead.textContent = 'Nothing recorded yet. The record is made at 9:20 PM every night.'; return; }
  lead.textContent = `From each member's E·A / P·A tab in Present Status of Education for All Members, recorded at 9:20 PM every night. Last read ${new Date(r.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}, ${members.length} members.`;

  const label = (m) => [m.dept, m.gender, m.group ? `Group ${m.group}` : ''].filter(Boolean).join(', ');
  const groups = [...new Set(members.map(label))];
  const search = el('input', { type: 'search', placeholder: 'Find a name' });
  const groupPick = el('select', null, el('option', { value: '', textContent: 'Everyone' }), ...groups.map((g) => el('option', { value: g, textContent: g })));
  const body = el('div');
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = members.filter((m) => (!groupPick.value || label(m) === groupPick.value) && (!q || m.name.toLowerCase().includes(q)));
    body.textContent = '';
    for (const g of groups) {
      const mine = shown.filter((m) => label(m) === g).sort((a, b) => a.name.localeCompare(b.name));
      if (!mine.length) continue;
      body.append(el('h2', { textContent: g || 'Members' }), overview(mine), ...mine.map(memberBlock).filter(Boolean));
    }
    if (!shown.length) body.append(el('p', { className: 'note', textContent: 'No one matches.' }));
  };
  search.addEventListener('input', draw);
  groupPick.addEventListener('change', draw);
  grid.append(el('div', { className: 'controls' }, search, groupPick), body);
  draw();
})();
