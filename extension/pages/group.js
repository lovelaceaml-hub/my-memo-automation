// Group Preaching Record, by month: an overview (this month by week, then every month), then one
// section per month with members down the side and that month's days across (newest first).
// Every box is "connected · unconnected".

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
const short = (ymd) => at(ymd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function cell(c, u, tag = 'td') {
  const td = el(tag);
  if (!c && !u) { td.className = 'zero'; td.textContent = '-'; return td; }
  td.append(el('span', { className: 'c', textContent: String(c || 0) }), ' · ', String(u || 0));
  return td;
}

// Sum of the members' counts over some days: { name: [c, u] } plus '' for the group.
function sums(days, dates) {
  const out = { '': [0, 0] };
  for (const d of dates) {
    for (const m of (days[d] && days[d].members) || []) {
      const s = out[m.name] || (out[m.name] = [0, 0]);
      s[0] += m.connected; s[1] += m.unconnected;
      out[''][0] += m.connected; out[''][1] += m.unconnected;
    }
  }
  return out;
}

// Weeks of a month, Sunday to Saturday, cut at the month's edges: [{ label, dates }].
function weeksOf(ym, dates) {
  const weeks = [];
  for (const d of dates.filter((x) => x.startsWith(ym)).sort()) {
    const first = at(ym + '-01').getDay();
    const n = Math.floor((first + +d.slice(8) - 1) / 7);
    (weeks[n] || (weeks[n] = { n, dates: [] })).dates.push(d);
  }
  return weeks.filter(Boolean).map((w) => ({
    label: `Week ${w.n + 1}`,
    sub: w.dates.length > 1 ? `${short(w.dates[0])} to ${short(w.dates.at(-1))}` : short(w.dates[0]),
    dates: w.dates,
  }));
}

// Rows: each member, then the group total. cols: [{ label, sub, sum }].
function table(names, cols, caption) {
  const head = el('tr', null, el('th', { className: 'name', textContent: 'Member' }),
    ...cols.map((c) => el('th', null, c.label, c.sub ? el('span', { className: 'sub', textContent: c.sub }) : null)));
  const row = (name, label, cls) => el('tr', { className: cls || '' }, el('td', { className: 'name', textContent: label }),
    ...cols.map((c) => { const s = c.sum[name] || [0, 0]; return cell(s[0], s[1]); }));
  return el('div', { className: 'scroll' }, el('table', null, caption ? el('caption', { textContent: caption }) : null,
    el('thead', null, head), el('tbody', null, ...names.map((n) => row(n, n)), row('', 'Group total', 'total'))));
}

(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'group:get' }).catch(() => null);
  grid.textContent = '';
  if (!r || !r.days) {
    grid.append(el('p', { className: 'note', textContent: 'The helper on your Mac is not answering right now, so the record cannot be shown.' }));
    return;
  }
  const days = r.days;
  const dates = Object.keys(days).sort().reverse();
  if (!dates.length) {
    grid.append(el('p', { className: 'note', textContent: 'Nothing recorded yet. The first record is made tonight at 9 PM.' }));
    return;
  }
  const names = [];
  for (const d of dates) for (const m of days[d].members || []) if (!names.includes(m.name)) names.push(m.name);
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))]; // newest first
  const inMonth = (ym) => dates.filter((d) => d.startsWith(ym));

  // Overview: this month by week, then every month.
  const now = months[0];
  const weeks = weeksOf(now, dates);
  grid.append(
    el('h2', { textContent: `This month: ${monthLabel(now)}` }),
    table(names, [...weeks.map((w) => ({ label: w.label, sub: w.sub, sum: sums(days, w.dates) })),
      { label: 'Month', sub: `${inMonth(now).length} days recorded`, sum: sums(days, inMonth(now)) }]),
    el('h2', { textContent: 'Every month' }),
    table(names, months.map((ym) => ({ label: monthLabel(ym), sub: `${inMonth(ym).length} days`, sum: sums(days, inMonth(ym)) }))),
  );

  // Each month's days, the current month open.
  for (const ym of months) {
    const ds = inMonth(ym);
    const total = sums(days, ds);
    const g = total[''];
    const sec = el('details', { className: 'month', open: ym === now },
      el('summary', null, el('span', { className: 'm', textContent: monthLabel(ym) }), ' ',
        el('span', { className: 'sum' }, el('span', { className: 'c', textContent: String(g[0]) }), ` connected · ${g[1]} unconnected`)),
      table(names, [{ label: 'Month', sum: total }, ...ds.map((d) => ({ label: dayLabel(d), sum: sums(days, [d]) }))]));
    grid.append(sec);
  }
})();
