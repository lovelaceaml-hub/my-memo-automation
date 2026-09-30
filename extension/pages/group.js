// Group Preaching Record: members down the side, days across (newest first), "connected · unconnected".

const grid = document.getElementById('grid');

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  e.append(...kids.filter((k) => k != null));
  return e;
}

function dayLabel(ymd) {
  return new Date(ymd + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' });
}

function cell(c, u) {
  const td = el('td');
  if (!c && !u) { td.className = 'zero'; td.textContent = '–'; return td; }
  td.append(el('span', { className: 'c', textContent: String(c || 0) }), ' · ', String(u || 0));
  return td;
}

(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'group:get' }).catch(() => null);
  grid.textContent = '';
  if (!r || !r.days) {
    grid.append(el('p', { className: 'note', textContent: 'The helper on your Mac is not answering right now, so the record cannot be shown.' }));
    return;
  }
  const dates = Object.keys(r.days).sort().reverse().slice(0, 30);
  if (!dates.length) {
    grid.append(el('p', { className: 'note', textContent: 'Nothing recorded yet. The first record is made tonight at 9 PM.' }));
    return;
  }
  const names = [];
  for (const d of dates) for (const m of r.days[d].members || []) if (!names.includes(m.name)) names.push(m.name);
  const head = el('tr', null, el('th', { className: 'name', textContent: 'Member' }), ...dates.map((d) => el('th', { textContent: dayLabel(d) })));
  const rows = names.map((name) => el('tr', null, el('td', { className: 'name', textContent: name }),
    ...dates.map((d) => { const m = (r.days[d].members || []).find((x) => x.name === name) || {}; return cell(m.connected, m.unconnected); })));
  const total = el('tr', { className: 'total' }, el('td', { className: 'name', textContent: 'Group total' }),
    ...dates.map((d) => { const ms = r.days[d].members || []; return cell(ms.reduce((a, m) => a + m.connected, 0), ms.reduce((a, m) => a + m.unconnected, 0)); }));
  grid.append(el('table', null, el('thead', null, head), el('tbody', null, ...rows, total)));
})();
