// Settings: the schedule of reminders and automatic checks, night-time, default preaching tools.
// Everything is kept by the helper on the Mac; this page reads it, edits a copy, and saves it whole.

const $ = (s) => document.querySelector(s);
const list = $('#list');
const archived = $('#archived');
const status = $('#status');
const saveBtn = $('#save');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const REPEATS = [[0, "Don't repeat"], [15, 'Every 15 minutes'], [30, 'Every 30 minutes'], [60, 'Every hour'], [120, 'Every 2 hours'], [360, 'Every 6 hours'], [720, 'Every 12 hours']];

let data = null; // { chores, quiet, defaultTools, tools }

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.filter((x) => x != null));
  return e;
}

function changed() {
  saveBtn.disabled = false;
  status.className = '';
  status.textContent = 'Unsaved changes';
}

// every: 'day' | [weekdays] | 'month:N'
function whenControls(c) {
  const mode = c.every === 'day' ? 'day' : typeof c.every === 'string' ? 'month' : 'week';
  const box = el('div', { className: 'fields' });
  const pick = el('select', { 'aria-label': 'How often' },
    el('option', { value: 'day', textContent: 'Every day' }),
    el('option', { value: 'week', textContent: 'On these days' }),
    el('option', { value: 'month', textContent: 'Once a month, on day' }));
  pick.value = mode;
  const days = el('div', { className: 'days', role: 'group', 'aria-label': 'Days of the week' });
  const chosen = new Set(Array.isArray(c.every) ? c.every : []);
  DAYS.forEach((name, i) => {
    const b = el('button', { type: 'button', className: 'day', textContent: name, 'aria-pressed': String(chosen.has(i)) });
    b.addEventListener('click', () => {
      chosen.has(i) ? chosen.delete(i) : chosen.add(i);
      b.setAttribute('aria-pressed', String(chosen.has(i)));
      c.every = [...chosen].sort();
      changed();
    });
    days.append(b);
  });
  const dom = el('input', { type: 'number', min: 1, max: 31, value: typeof c.every === 'string' ? c.every.slice(6) : 1, 'aria-label': 'Day of the month' });
  dom.addEventListener('input', () => { c.every = `month:${dom.value}`; changed(); });
  const show = () => {
    days.hidden = pick.value !== 'week';
    dom.hidden = pick.value !== 'month';
  };
  pick.addEventListener('change', () => {
    c.every = pick.value === 'day' ? 'day' : pick.value === 'month' ? `month:${dom.value || 1}` : [...chosen].sort();
    show();
    changed();
  });
  show();
  const time = el('input', { type: 'time', value: c.at, 'aria-label': 'Time' });
  time.addEventListener('input', () => { c.at = time.value; changed(); });
  const repeat = el('select', { 'aria-label': 'Repeat' }, ...REPEATS.map(([v, t]) => el('option', { value: v, textContent: t })));
  if (!REPEATS.some(([v]) => v === c.repeatMin)) repeat.append(el('option', { value: c.repeatMin, textContent: `Every ${c.repeatMin} minutes` }));
  repeat.value = String(c.repeatMin);
  repeat.addEventListener('change', () => { c.repeatMin = +repeat.value; changed(); });
  box.append(el('label', null, 'When ', pick), days, dom, el('label', null, 'at ', time), el('label', null, 'Repeat ', repeat));
  return box;
}

function card(c) {
  const isCheck = c.type === 'job' || c.type === 'mission'; // done by the helper itself
  const fixedText = c.type !== 'remind'; // built-in wording that isn't a message you edit
  const onOff = el('input', { type: 'checkbox', checked: c.enabled });
  onOff.addEventListener('change', () => { c.enabled = onOff.checked; box.classList.toggle('off', !c.enabled); changed(); });
  const name = c.builtin ? el('span', { className: 'name', textContent: c.label })
    : el('input', { className: 'name', value: c.label, 'aria-label': 'Reminder name', on: { input: (e) => { c.label = e.target.value; changed(); } } });
  const archive = el('button', { type: 'button', className: 'btn link', textContent: 'Archive', on: { click: () => { c.archived = true; changed(); render(); } } });
  const box = el('div', { className: 'card' + (c.enabled ? '' : ' off') },
    el('div', { className: 'card-top' }, name,
      el('span', { className: 'tag', textContent: isCheck ? 'Automatic' : c.builtin ? 'Reminder' : 'Your reminder' }),
      el('label', { className: 'switch' }, onOff, 'On'), archive));
  if (fixedText) box.append(el('p', { className: 'small', textContent: c.about || '' }));
  else {
    const msg = el('textarea', { value: c.text || '', 'aria-label': 'Reminder message', maxLength: 400 });
    msg.addEventListener('input', () => { c.text = msg.value; changed(); });
    box.append(msg);
    if (c.key === 'worship') box.append(el('p', { className: 'small', textContent: '{service} becomes "tonight\'s Third Day service" on Tuesdays and "today\'s Sabbath services" on Saturdays.' }));
  }
  box.append(whenControls(c));
  return box;
}

function render() {
  list.textContent = '';
  archived.textContent = '';
  for (const c of data.chores.filter((x) => !x.archived)) list.append(card(c));
  const gone = data.chores.filter((x) => x.archived);
  $('#archSection').hidden = !gone.length;
  for (const c of gone) {
    archived.append(el('div', { className: 'card off' }, el('div', { className: 'card-top' },
      el('span', { className: 'name', textContent: c.label }),
      el('button', { type: 'button', className: 'btn', textContent: 'Restore', on: { click: () => { c.archived = false; changed(); render(); } } }))));
  }
}

function renderTools() {
  const box = $('#tools');
  box.textContent = '';
  for (const t of data.tools) {
    const cb = el('input', { type: 'checkbox', checked: data.defaultTools.includes(t) });
    cb.addEventListener('change', () => {
      const set = new Set(data.defaultTools);
      cb.checked ? set.add(t) : set.delete(t);
      data.defaultTools = data.tools.filter((x) => set.has(x));
      changed();
    });
    box.append(el('label', null, cb, t));
  }
}

$('#add').addEventListener('click', () => {
  data.chores.unshift({ key: '', label: 'New reminder', text: '', type: 'remind', every: 'day', at: '21:00', repeatMin: 30, enabled: true, archived: false, builtin: false });
  render();
  changed();
  const first = list.querySelector('input.name');
  if (first) { first.focus(); first.select(); }
});

for (const id of ['#qLast', '#qFirst']) $(id).addEventListener('input', () => { data.quiet = { last: $('#qLast').value, first: $('#qFirst').value }; changed(); });

saveBtn.addEventListener('click', async () => {
  saveBtn.disabled = true;
  status.className = '';
  status.textContent = 'Saving…';
  const body = {
    chores: data.chores.map(({ key, label, text, every, at, repeatMin, enabled, archived: a }) => ({ key, label, text, every, at, repeatMin, enabled, archived: a })),
    quiet: data.quiet,
    defaultTools: data.defaultTools,
  };
  const r = await chrome.runtime.sendMessage({ type: 'settings:save', settings: body }).catch(() => null);
  if (r && r.ok) {
    data = r.settings;
    render();
    renderTools();
    status.className = 'ok';
    status.textContent = 'Saved ✓';
  } else {
    saveBtn.disabled = false;
    status.className = 'err';
    status.textContent = r && r.errors ? 'Not saved: ' + r.errors.join(' · ') : 'Not saved: the helper on your Mac did not answer.';
  }
});

window.addEventListener('beforeunload', (e) => { if (!saveBtn.disabled) e.preventDefault(); });

(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'settings:get' }).catch(() => null);
  if (!r || !r.chores) {
    list.textContent = '';
    list.append(el('p', { className: 'note', textContent: 'The helper on your Mac is not answering right now, so settings cannot be shown.' }));
    return;
  }
  data = r;
  $('#qLast').value = (r.quiet && r.quiet.last) || '23:30';
  $('#qFirst').value = (r.quiet && r.quiet.first) || '06:30';
  render();
  renderTools();
})();
