// Online Mission History: lists what the autopilot did (kept by the Mac companion) so Anthony
// can reopen a video and leave a real comment. "I commented" is saved on the Mac too, so the
// Signal reply to "memo videos" shows it. Each video carries a comment draft written on the Mac
// (companion/lib/comments.js): Copy puts it on the clipboard, and Comment on YouTube copies it too.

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

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) { return false; }
}

// The drafted comment under a video, with Copy and New draft.
function draftBox(i) {
  if (!i.draft) {
    return i.commented ? null : el('p', { className: 'draft waiting', textContent: 'A comment draft is being written on your Mac. Reopen this page in a few minutes.' });
  }
  const copyBtn = el('button', { type: 'button', className: 'small', textContent: 'Copy' });
  copyBtn.addEventListener('click', async () => {
    copyBtn.textContent = (await copy(i.draft)) ? 'Copied' : 'Copy failed';
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 2000);
  });
  const again = el('button', { type: 'button', className: 'small quiet', textContent: 'New draft' });
  again.addEventListener('click', async () => {
    const r = await chrome.runtime.sendMessage({ type: 'history:redraft', url: i.url }).catch(() => null);
    again.disabled = true;
    again.textContent = r && r.ok ? 'Writing a new one, reopen in a minute' : 'The helper did not answer';
  });
  return el('div', { className: 'draft' },
    el('span', { className: 'label', textContent: 'Draft comment' }),
    el('p', { className: 'text', textContent: i.draft }),
    el('div', { className: 'buttons' }, copyBtn, again));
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
        row.classList.add('video');
        const open = el('a', { className: 'open', href: i.url, target: '_blank', rel: 'noopener', textContent: 'Comment on YouTube' });
        if (i.draft) open.addEventListener('click', () => { copy(i.draft); });
        row.append(open);
        const box2 = el('input', { type: 'checkbox', checked: !!i.commented });
        const mark = el('label', { className: 'mark' + (i.commented ? ' on' : '') }, box2, 'I commented');
        box2.addEventListener('change', async () => {
          mark.classList.toggle('on', box2.checked);
          i.commented = box2.checked;
          const r = await chrome.runtime.sendMessage({ type: 'history:mark', url: i.url, commented: box2.checked }).catch(() => null);
          if (!r || !r.ok) { box2.checked = !box2.checked; i.commented = box2.checked; mark.classList.toggle('on', box2.checked); alert('The helper on your Mac did not answer, so that tick was not saved.'); }
        });
        row.append(mark);
        const draft = draftBox(i);
        if (draft) row.append(draft);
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
