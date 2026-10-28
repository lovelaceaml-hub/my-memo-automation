// Unit Activity Record, by week: an overview (days completed per member, every week), then one
// section per week with members down the side and that week's days across. Each box lists the
// activities on that member's memo, or "not completed".

const grid = document.getElementById('grid');

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  e.append(...kids.filter((k) => k != null));
  return e;
}

const at = (ymd) => new Date(ymd + 'T12:00:00');
const ymdOf = (d) => d.toLocaleDateString('en-CA');
const dayLabel = (ymd) => at(ymd).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' });
const short = (ymd) => at(ymd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// The Sunday that starts a date's week.
function sundayOf(ymd) {
  const d = at(ymd);
  d.setDate(d.getDate() - d.getDay());
  return ymdOf(d);
}

const find = (days, date, name) => ((days[date] && days[date].members) || []).find((m) => m.name === name);

function dayCell(m) {
  if (!m) return el('td', { className: 'zero', textContent: '-' });
  if (!m.completed && !m.activities.length) return el('td', { className: 'zero', textContent: 'not completed' });
  if (!m.activities.length) return el('td', { className: 'acts', textContent: 'completed, nothing listed' });
  return el('td', { className: 'acts' }, ...m.activities.map((a) => el('div', { textContent: a.name })));
}

const nameCell = (n, me) => el('td', { className: 'name' }, n, me ? el('span', { className: 'sub', textContent: ' (you)' }) : null);

// Members (Anthony first) and which one is him.
function people(days, dates) {
  const names = [];
  let me = null;
  for (const d of dates) {
    for (const m of days[d].members || []) {
      if (!names.includes(m.name)) names.push(m.name);
      if (m.me) me = m.name;
    }
  }
  if (me) { names.splice(names.indexOf(me), 1); names.unshift(me); }
  return { names, me };
}

(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'unit:get' }).catch(() => null);
  grid.textContent = '';
  if (!r || !r.days) {
    grid.append(el('p', { className: 'note', textContent: 'The helper on your Mac is not answering right now, so the record cannot be shown.' }));
    return;
  }
  const days = r.days;
  const dates = Object.keys(days).sort().reverse();
  if (!dates.length) {
    grid.append(el('p', { className: 'note', textContent: 'Nothing recorded yet. The first record is made tonight at 9:15 PM.' }));
    return;
  }
  const { names, me } = people(days, dates);
  const weeks = [...new Set(dates.map(sundayOf))]; // newest first
  const inWeek = (sun) => dates.filter((d) => sundayOf(d) === sun).sort();
  const unit = days[dates[0]].unit;
  const weekLabel = (sun) => { const ds = inWeek(sun); return ds.length > 1 ? `${short(ds[0])} to ${short(ds.at(-1))}` : short(ds[0]); };

  // Overview: days completed out of the days recorded, per member and week.
  const done = (name, ds) => ds.filter((d) => (find(days, d, name) || {}).completed).length;
  grid.append(
    el('h2', { textContent: unit ? `Every week: ${unit}` : 'Every week' }),
    el('p', { className: 'note', textContent: 'Days with a completed memo, out of the days recorded that week.' }),
    el('div', { className: 'scroll' }, el('table', null,
      el('thead', null, el('tr', null, el('th', { className: 'name', textContent: 'Member' }),
        ...weeks.map((w) => el('th', null, `Week of ${short(w)}`, el('span', { className: 'sub', textContent: weekLabel(w) }))))),
      el('tbody', null, ...names.map((n) => el('tr', null, nameCell(n, n === me),
        ...weeks.map((w) => { const ds = inWeek(w); const c = done(n, ds); return el('td', { className: c ? '' : 'zero' }, el('span', { className: 'c', textContent: String(c) }), ` / ${ds.length}`); })))))),
  );

  // Each week's days, the newest open.
  for (const w of weeks) {
    const ds = inWeek(w);
    const all = names.reduce((s, n) => s + done(n, ds), 0);
    grid.append(el('details', { className: 'month', open: w === weeks[0] },
      el('summary', null, el('span', { className: 'm', textContent: `Week of ${short(w)}` }), ' ',
        el('span', { className: 'sum' }, el('span', { className: 'c', textContent: String(all) }), ` completed memos · ${weekLabel(w)}`)),
      el('div', { className: 'scroll' }, el('table', null,
        el('thead', null, el('tr', null, el('th', { className: 'name', textContent: 'Member' }), ...ds.map((d) => el('th', { textContent: dayLabel(d) })))),
        el('tbody', null, ...names.map((n) => el('tr', null, nameCell(n, n === me), ...ds.map((d) => dayCell(find(days, d, n))))))))));
  }
})();
