// Online Mission History: lists what the autopilot did (kept by the Mac companion) so Anthony
// can reopen a video and leave a real comment. "I commented" is saved on the Mac too, so the
// Signal reply to "memo videos" shows it.

const list = document.getElementById('list');
const videosOnly = document.getElementById('videosOnly');
let items = [];

try { videosOnly.checked = localStorage.getItem('mmh-videos-only') === '1'; } catch (_) { /* fine */ }

function dayLabel(ymd) {
  return new Date(ymd + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  e.append(...kids.filter((k) => k != null));
  return e;
}

function render() {
  const shown = videosOnly.checked ? items.filter((i) => i.kind === 'video') : items;
  list.textContent = '';
  if (!shown.length) {
    list.append(el('p', { className: 'note', textContent: items.length ? 'No videos in this list yet.' : 'Nothing recorded yet. Items are kept from the next Online Mission run on.' }));
    return;
  }
  const byDay = new Map();
  for (const i of shown) {
    if (!byDay.has(i.date)) byDay.set(i.date, []);
    byDay.get(i.date).push(i);
  }
  for (const [date, rows] of byDay) {
    list.append(el('h2', { textContent: dayLabel(date) }));
    const box = el('section', { className: 'day' });
    // Videos first: those are the ones to come back to.
    rows.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'video' ? -1 : 1));
    for (const i of rows) {
      const link = el('a', { href: i.url, target: '_blank', rel: 'noopener', textContent: i.title || i.url });
      const extra = i.source === 'chrome-history' ? 'found in Chrome history' : i.source === 'cloud' ? (i.result || 'cloud run') : (i.result || null);
      const row = el('div', { className: 'item' },
        el('span', { className: 'kind', textContent: i.kind === 'video' ? 'Video' : 'Reading' }),
        el('span', { className: 'title' }, link, extra ? el('small', { textContent: extra }) : null));
      if (i.kind === 'video') {
        row.append(el('a', { className: 'open', href: i.url, target: '_blank', rel: 'noopener', textContent: 'Comment on YouTube' }));
        const box2 = el('input', { type: 'checkbox', checked: !!i.commented });
        const mark = el('label', { className: 'mark' + (i.commented ? ' on' : '') }, box2, 'I commented');
        box2.addEventListener('change', async () => {
          mark.classList.toggle('on', box2.checked);
          i.commented = box2.checked;
          const r = await chrome.runtime.sendMessage({ type: 'history:mark', url: i.url, commented: box2.checked }).catch(() => null);
          if (!r || !r.ok) { box2.checked = !box2.checked; i.commented = box2.checked; mark.classList.toggle('on', box2.checked); alert('The helper on your Mac did not answer, so that tick was not saved.'); }
        });
        row.append(mark);
      }
      box.append(row);
    }
    list.append(box);
  }
}

videosOnly.addEventListener('change', () => {
  try { localStorage.setItem('mmh-videos-only', videosOnly.checked ? '1' : '0'); } catch (_) { /* fine */ }
  render();
});

(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'history:get', days: 365 }).catch(() => null);
  if (!r || !Array.isArray(r.items)) {
    list.textContent = '';
    list.append(el('p', { className: 'note', textContent: 'The helper on your Mac is not answering right now, so the history cannot be shown.' }));
    return;
  }
  items = r.items;
  render();
})();
