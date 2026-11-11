
const G = window.GroupGoals;
const TABS = [['summary', 'Summary'], ['stats', 'Members'], ['activity', 'Activity'], ['studies', 'Studies'], ['subjects', 'Subjects'], ['contacts', 'My contacts'], ['records', 'Records'], ['overview', 'Goals'], ['members', 'Goal table'], ['person', 'Day by day'], ['education', 'EDU LMS and evaluations'], ['enter', 'Enter numbers'], ['people', 'People and units'], ['goals', 'Goals and categories'], ['zoom', 'Zoom names']];
// The first five are the main tabs; the rest sit in a "More" list to keep the bar short.
const MAIN = ['summary', 'stats', 'activity', 'studies', 'subjects', 'contacts', 'records'];
const S = { status: null, config: G.normalize(null), updated: null, week: null, tab: 'summary', range: 'week', compare: 'same', unit: 'all', statusShown: 'all', showInactive: false, person: null, chart: null, sort: null, sortUp: false, error: '', readonly: true, confirm: null, today: '' };
let db = null;
let dirty = false;

// ---- small helpers ----

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = !!v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}
const shortDay = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const longDay = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const select = (attrs, options, value) => {
  const el = h('select', attrs, options.map(([v, label]) => h('option', { value: v }, label)));
  el.value = value;
  return el;
};
const results = () => {
  const today = S.status.today || S.today;
  return G.allWeeks(S.status, S.config).map((w) => {
    const r = G.evaluate(S.status, S.config, w, today);
    const active = (list) => list.filter((m) => m.status !== 'inactive');
    const units = r.units.map((x) => ({ ...x, members: active(x.members) }));
    const u = units.find((x) => x.unit.id === S.unit);
    return { ...r, units, members: active(u ? u.members : r.members), groups: u ? u.groups : r.groups };
  });
};
const unitName = (id) => (S.config.units.find((u) => u.id === id) || {}).name || '';
const STATUS_WORDS = { established: 'Established', new: 'New', inactive: 'Inactive' };
const statusTag = (m) => (m.status === 'established' ? null : h('span', { class: `tag ${m.status}` }, STATUS_WORDS[m.status] || m.status));
const members = () => (S.status.roster || []).map((m) => m.name);
const activeNames = () => members().filter((n) => G.personInfo(S.config, n).status !== 'inactive').sort((a, b) => G.statusRank(G.personInfo(S.config, a).status) - G.statusRank(G.personInfo(S.config, b).status));
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const shown = (c) => {
  if (!c || c.value === null) return '';
  return c.possible !== null ? `${c.value} of ${c.possible}` : String(c.value);
};
const goalWords = (cat) => {
  if (cat.goalType === 'none' || cat.goal === null || cat.goal === '') return 'No goal set';
  return cat.goalType === 'share' ? `Goal: ${cat.goal}% of days each` : `Goal: ${cat.goal} each per week`;
};
const pill = (cell) => {
  const text = shown(cell);
  if (!text) return '';
  return ['met', 'missed', 'behind'].includes(cell.state) ? h('span', { class: `pill ${cell.state}` }, text) : text;
};

let saveGeneration=0;
function save(rerender) {
  const generation=++saveGeneration;
  const configSnapshot=JSON.parse(JSON.stringify(S.config));
  dirty = true;
  const note = document.getElementById('saved');
  note.textContent = 'Saving…';
  note.hidden = false;
  clearTimeout(save.timer);
  save.timer = setTimeout(async () => {
    try {
      
      if (demoMode) demoConfig = JSON.parse(JSON.stringify(S.config)); else { localStorage.setItem(STORE_CONFIG, JSON.stringify(S.config)); await saveCloud(configSnapshot); }
      if(generation!==saveGeneration)return;
      dirty = false;
      note.textContent = demoMode ? 'Example updated · not saved' : 'Saved across your devices';
      setTimeout(() => { if (!dirty) note.hidden = true; }, 1500);
    } catch (e) {
      note.textContent = e.message || 'Not synced. Download a backup to keep your changes.';
    }
  }, 500);
  if (rerender) render();
}

// ---- charts ----

function bars(rows, { width, height, goal, label, labelDates }) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('class', 'bars');
  svg.setAttribute('role', 'img');
  const top = label ? 18 : 2;
  const bottom = labelDates ? 20 : 2;
  const max = Math.max(1, goal || 0, ...rows.map((r) => r.value || 0));
  const y = (v) => top + (height - top - bottom) * (1 - v / max);
  const step = width / Math.max(rows.length, 1);
  const gap = Math.min(step * 0.25, 8);
  const add = (name, attrs, text) => {
    const el = document.createElementNS(ns, name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text !== undefined) el.textContent = text;
    svg.append(el);
    return el;
  };
  const skip = step < 44 ? 2 : 1;
  rows.forEach((r, i) => {
    const x = i * step + gap / 2;
    const w = Math.min(step - gap, 44);
    const cx = x + w / 2;
    if (r.value !== null) {
      const rect = add('rect', { x, y: y(r.value), width: w, height: Math.max(y(0) - y(r.value), 1), rx: 3, class: `${r.now ? 'now' : ''} ${r.open ? 'open' : ''}` });
      if (r.onclick) { rect.style.cursor = 'pointer'; rect.addEventListener('click', r.onclick); }
      if (label) add('text', { x: cx, y: y(r.value) - 5, 'text-anchor': 'middle' }, r.label);
    }
    if (labelDates && (rows.length - 1 - i) % skip === 0) add('text', { x: cx, y: height - 5, 'text-anchor': 'middle' }, shortDay(r.week));
  });
  if (goal) add('line', { x1: 0, x2: width, y1: y(goal), y2: y(goal), class: 'goal' });
  return svg;
}

const trendRows = (all, catId) => all.map((r) => {
  const g = r.groups.find((x) => x.cat.id === catId);
  if (!g || !g.counted) return { week: r.week, value: null, open: !r.complete, now: r.week === S.week };
  const share = g.possible > 0;
  const value = share ? pct(g.total, g.possible) : g.total;
  return { week: r.week, value, label: share ? `${value}%` : String(value), open: !r.complete, now: r.week === S.week, onclick: () => { S.week = r.week; render(); } };
});

// ---- This week ----

function overview(all, now) {
  const follow = now.members.filter((m) => m.followUp.length);
  const newOnes = now.members.filter((m) => m.status === 'new');
  const prevIdx = all.findIndex((r) => r.week === now.week) - 1;
  const prev = prevIdx >= 0 ? all[prevIdx] : null;
  if (!S.chart || !now.cats.some((c) => c.id === S.chart)) S.chart = now.cats[0] && now.cats[0].id;
  const cards = now.groups.map((g) => {
    const share = g.possible > 0;
    const before = prev && prev.groups.find((x) => x.cat.id === g.cat.id);
    const value = share ? pct(g.total, g.possible) : g.total;
    const was = before && before.counted ? (before.possible > 0 ? pct(before.total, before.possible) : before.total) : null;
    const change = was === null ? '' : value === was ? 'Same as the week before' : `${value > was ? '+' : ''}${value - was}${share ? ' points' : ''} from the week before`;
    return h('button', { class: 'card score', 'aria-pressed': String(S.chart === g.cat.id), onclick: () => { S.chart = g.cat.id; render(); } },
      h('h3', null, g.cat.name),
      h('div', { class: 'big' }, g.counted ? (share ? `${value}%` : String(g.total)) : ''),
      g.counted ? h('p', { class: 'small muted' }, share ? `${g.total} of ${g.possible} days. ` : '', g.withGoal ? `${g.atGoal} of ${g.withGoal} members at goal.` : goalWords(g.cat) + '.') : h('p', { class: 'small muted' }, g.cat.source === 'manual' ? 'Nothing entered for this week yet.' : 'No records for this week.'),
      g.groupGoal !== null ? h('p', { class: 'small' }, h('span', { class: `pill ${g.groupState}` }, `Group goal ${g.groupGoal}${g.cat.goalType === 'share' ? '%' : ''}`)) : null,
      g.cat.source === 'prayer' ? h('p', { class: 'small muted' }, 'Only people who have joined a gathering.') : null,
      change ? h('p', { class: 'small muted' }, change) : null,
    );
  });
  const chartBox = h('div', { id: 'chart-box' });
  const chartGroup = now.groups.find((g) => g.cat.id === S.chart);
  after.push(() => {
    if (!chartGroup) return;
    chartBox.replaceChildren(bars(trendRows(all, S.chart), { width: Math.max(chartBox.clientWidth, 260), height: 210, goal: chartGroup.groupGoal, label: true, labelDates: true }));
  });
  return [
    h('section', { id: 'takeaway' },
      h('h2', null, !now.complete ? 'This week is still going. Nothing counts as missed until Saturday ends.' : follow.length ? `${follow.length} of ${now.members.length} members need follow-up.` : 'Everyone is on track.'),
    ),
    h('section', { class: 'grid', 'aria-label': 'Categories' }, cards,
      h('button', { class: 'card add', onclick: () => go('goals', 'new-name') }, '+ Add a category or goal')),
    S.unit === 'all' ? unitsCard(now) : null,
    h('section', { class: 'two' },
      h('div', { class: 'card' },
        h('h2', null, chartGroup ? `${chartGroup.cat.name}, week by week` : 'Week by week'),
        h('p', { class: 'small muted' }, 'Tap a card above to change this chart, or a bar to open that week. The lighter bar is a week still in progress.', chartGroup && chartGroup.groupGoal !== null ? ' The dashed line is the group goal.' : ''),
        chartBox),
      h('div', { class: 'card', id: 'follow-up' },
        h('h2', null, 'Follow up'),
        follow.length
          ? h('ul', { class: 'follow' }, follow.map((m) => h('li', null, h('button', { class: 'link', onclick: () => openPerson(m.name) }, m.name), h('div', { class: 'small muted' }, m.followUp.join(', ')))))
          : h('p', { class: 'muted' }, now.complete ? 'Nobody this week.' : 'Shows once the week is over.'),
        h('p', { class: 'small muted' }, 'You choose what counts here under Goals and categories.')),
    ),
    newOnes.length ? h('section', { class: 'card', id: 'new-members' },
      h('h2', null, 'New members'),
      h('ul', { class: 'follow' }, newOnes.map((m) => h('li', null,
        h('button', { class: 'link', onclick: () => openPerson(m.name) }, m.name),
        h('div', { class: 'small muted' }, [unitName(m.unit), ...now.cats.filter((c) => shown(m.cells[c.id])).map((c) => `${c.name} ${shown(m.cells[c.id])}`)].filter(Boolean).join(', ') || 'No records this week')))))
      : null,
  ];
}

function unitsCard(now) {
  if (!now.units.length) return null;
  const figure = (g) => (!g.counted ? '' : g.possible > 0 ? `${pct(g.total, g.possible)}%` : String(g.total));
  return h('section', { class: 'card', id: 'units' },
    h('h2', null, 'Units side by side'),
    h('p', { class: 'small muted' }, 'Tap a unit to see only its members.'),
    h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
      h('thead', null, h('tr', null, h('th', { class: 'sticky' }, 'Unit'), h('th', null, 'Leader'), h('th', { class: 'n' }, 'Active'), h('th', { class: 'n' }, 'New'), now.cats.map((c) => h('th', { class: 'n' }, c.name)), h('th', { class: 'n' }, 'Follow up'))),
      h('tbody', null, now.units.map((u) => h('tr', null,
        h('td', { class: 'sticky' }, h('button', { class: 'link', onclick: () => { S.unit = u.unit.id; render(); } }, u.unit.name)),
        h('td', null, u.unit.leader || ''),
        h('td', { class: 'n' }, u.members.length),
        h('td', { class: 'n' }, u.members.filter((m) => m.status === 'new').length),
        u.groups.map((g) => h('td', { class: 'n' }, figure(g))),
        h('td', { class: 'n' }, u.members.filter((m) => m.followUp.length).length))))))
  );
}

// ---- Members ----

function memberTable(now) {
  const rows = now.members.filter((m) => S.statusShown === 'all' || m.status === S.statusShown);
  const value = (m) => {
    if (!S.sort) return m.followUp.length;
    if (S.sort === '__name') return m.name;
    if (S.sort === '__unit') return unitName(m.unit);
    const c = m.cells[S.sort];
    if (!c || c.value === null) return -1;
    return c.possible ? c.value / c.possible : c.value;
  };
  rows.sort((a, b) => {
    const out = G.statusRank(a.status) - G.statusRank(b.status); // new members stay at the bottom
    if (out) return out;
    const x = value(a);
    const y = value(b);
    const d = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return (S.sortUp ? d : -d) || a.name.localeCompare(b.name);
  });
  const head = (id, label, cls) => h('th', { class: cls, 'aria-sort': S.sort === id ? (S.sortUp ? 'ascending' : 'descending') : null },
    h('button', { onclick: () => { if (S.sort === id) S.sortUp = !S.sortUp; else { S.sort = id; S.sortUp = id === '__name'; } render(); } }, label));
  return h('section', { class: 'card', id: 'members' },
    h('h2', null, 'Members this week'),
    h('div', { class: 'legend small muted' },
      h('span', { class: 'pill met' }, 'At goal'), h('span', { class: 'pill missed' }, 'Missed'), h('span', { class: 'pill behind' }, 'Not there yet'),
      h('span', null, 'A blank means no record for that person. Tap a heading to sort, a name to open the person.')),
    h('div', { class: 'row' }, h('label', { class: 'field' }, 'Show', select({ id: 'status-shown', onchange: (e) => { S.statusShown = e.target.value; render(); } }, [['all', 'Everyone'], ['established', 'Established'], ['new', 'New']], S.statusShown))),
    h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
      h('thead', null, h('tr', null, head('__name', 'Member', 'sticky'), S.config.units.length ? head('__unit', 'Unit') : null, now.cats.map((c) => head(c.id, c.name, 'n')), h('th', null, 'Follow up'))),
      h('tbody', null, rows.map((m) => h('tr', null,
        h('td', { class: 'sticky' }, h('button', { class: 'link', onclick: () => openPerson(m.name) }, m.name), statusTag(m)),
        S.config.units.length ? h('td', { class: 'small' }, unitName(m.unit)) : null,
        now.cats.map((c) => h('td', { class: 'n' }, pill(m.cells[c.id]))),
        h('td', { class: 'small' }, m.followUp.join(', ')))))))
  );
}

// ---- One person ----

function personView(all, now) {
  const names = now.members.map((m) => m.name);
  if (!names.includes(S.person)) S.person = names[0];
  const me = now.members.find((m) => m.name === S.person);
  if (!me) return h('p', { class: 'muted' }, 'No members yet.');
  const daily = G.linkedDaily(S.status, S.config).filter((d) => d.name === me.name && d.date >= now.week && d.date <= now.weekEnd);
  const cards = now.cats.map((cat) => {
    const cell = me.cells[cat.id];
    const box = h('div');
    const rows = all.map((r) => {
      const c = (r.members.find((m) => m.name === me.name) || { cells: {} }).cells[cat.id];
      const v = !c || c.value === null ? null : c.possible ? pct(c.value, c.possible) : c.value;
      return { week: r.week, value: v, open: !r.complete, now: r.week === now.week, onclick: () => { S.week = r.week; render(); } };
    });
    after.push(() => box.replaceChildren(bars(rows, { width: Math.max(box.clientWidth, 160), height: 48 })));
    const custom = (cat.overrides || {})[me.name];
    return h('div', { class: 'card' },
      h('h3', null, cat.name),
      h('div', { class: 'big' }, pill(cell) || h('span', { class: 'muted small' }, 'No record')),
      box,
      cat.goalType === 'none' ? h('p', { class: 'small muted' }, 'No goal set') : h('label', { class: 'field' },
        `Personal goal${cat.goalType === 'share' ? ' (% of days)' : ''}`,
        h('input', { type: 'number', min: 0, step: 'any', value: custom === undefined || custom === null ? '' : custom, placeholder: String(cat.goal ?? ''), 'aria-label': `Personal goal for ${cat.name}`, onchange: (e) => {
          cat.overrides = cat.overrides || {};
          if (e.target.value === '') delete cat.overrides[me.name]; else cat.overrides[me.name] = +e.target.value;
          save(false);
        } })),
    );
  });
  return [
    h('div', { class: 'row' }, h('label', { class: 'field' }, 'Member', select({ id: 'person-pick', onchange: (e) => { S.person = e.target.value; render(); } }, names.map((n) => [n, n]), me.name))),
    h('p', { class: 'small muted' }, [unitName(me.unit), STATUS_WORDS[me.status]].filter(Boolean).join(', ')),
    me.followUp.length ? h('p', null, h('strong', null, 'Follow up: '), me.followUp.join(', ')) : null,
    h('section', { class: 'grid' }, cards),
    h('section', { class: 'card', id: 'days' }, h('h2', null, 'Day by day'),
      daily.length ? h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
        h('thead', null, h('tr', null, ['Date', 'Connected', 'Unconnected', 'Memo', 'Activities', 'Prayer', 'Minutes'].map((t, i) => h('th', { class: [1, 2, 6].includes(i) ? 'n' : null }, t)))),
        h('tbody', null, daily.map((d) => h('tr', null,
          h('td', null, longDay(d.date)), h('td', { class: 'n' }, d.connected ?? ''), h('td', { class: 'n' }, d.unconnected ?? ''),
          h('td', null, d.memo ?? ''), h('td', null, (d.acts || []).join(', ')), h('td', null, d.prayer ?? ''), h('td', { class: 'n' }, d.prayerMinutes ?? '')))))) : h('p', { class: 'muted' }, 'No days on record for this week.')),
  ];
}

// ---- Enter numbers ----

function enterView(now) {
  const cats = S.config.categories.filter((c) => c.source === 'manual' && !c.hidden);
  if (!cats.length) {
    return h('section', { class: 'card' }, h('h2', null, 'Nothing to enter yet'),
      h('p', null, 'This is where you type numbers My Memo and Zoom can\'t supply, such as visits or Bible studies. Add a category and choose "I enter it by hand".'),
      h('div', null, h('button', { class: 'primary', onclick: () => go('goals', 'new-name') }, 'Add a category')));
  }
  const put = (catId, name, value) => {
    const e = S.config.entries;
    e[now.week] = e[now.week] || {};
    e[now.week][catId] = e[now.week][catId] || {};
    if (value === null) delete e[now.week][catId][name]; else e[now.week][catId][name] = value;
    save(false);
  };
  return h('section', { class: 'card', id: 'enter' },
    h('h2', null, `Numbers for ${shortDay(now.week)} to ${shortDay(now.weekEnd)}`),
    h('p', { class: 'small muted' }, 'Leave a box empty if you have no number for that person. An empty box never counts against anyone.'),
    h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
      h('thead', null, h('tr', null, h('th', { class: 'sticky' }, 'Member'), cats.map((c) => h('th', null, c.name)))),
      h('tbody', null, now.members.map((m) => h('tr', null,
        h('td', { class: 'sticky' }, m.name),
        cats.map((c) => {
          const v = (((S.config.entries[now.week] || {})[c.id]) || {})[m.name];
          const id = `e-${c.id}-${m.name}`.replace(/\W/g, '_');
          return h('td', null, c.manualKind === 'yesno'
            ? h('input', { type: 'checkbox', id, checked: v === 1, 'aria-label': `${c.name} for ${m.name}`, onchange: (e) => put(c.id, m.name, e.target.checked ? 1 : 0) })
            : h('input', { type: 'number', id, min: 0, step: 'any', value: v ?? '', 'aria-label': `${c.name} for ${m.name}`, onchange: (e) => put(c.id, m.name, e.target.value === '' ? null : +e.target.value) }));
        })))))));
}

// ---- Goals and categories ----

function newId(name) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category';
  const taken = new Set(S.config.categories.map((c) => c.id));
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

function goalFields(cat, sources, onchange) {
  const src = sources.find((s) => s.id === cat.source);
  const kinds = [['none', 'No goal'], ['count', 'A number each week']];
  if (src && src.days) kinds.push(['share', 'A share of the days']);
  return [
    h('label', { class: 'field' }, 'Goal for each person', select({ onchange: (e) => {
      cat.goalType = e.target.value;
      if (cat.goalType !== 'none' && (cat.goal === null || cat.goal === undefined)) cat.goal = cat.goalType === 'share' ? 50 : 1;
      onchange();
    } }, kinds, cat.goalType)),
    cat.goalType === 'none' ? null : h('label', { class: 'field' }, cat.goalType === 'share' ? 'Percent of days' : 'Number each week',
      h('input', { type: 'number', min: 0, step: 'any', value: cat.goal ?? '', onchange: (e) => { cat.goal = e.target.value === '' ? null : +e.target.value; save(false); } })),
    h('label', { class: 'field' }, cat.goalType === 'share' ? 'Group goal (percent)' : 'Group goal (total each week)',
      h('input', { type: 'number', min: 0, step: 'any', value: cat.groupGoal ?? '', placeholder: 'None', onchange: (e) => { cat.groupGoal = e.target.value === '' ? null : +e.target.value; save(false); } })),
  ];
}

function categoryEditor(cat, i, sources) {
  const list = S.config.categories;
  const move = (d) => { const j = i + d; [list[i], list[j]] = [list[j], list[i]]; save(true); };
  const srcOptions = sources.map((s) => [s.id, s.label]);
  if (!sources.some((s) => s.id === cat.source)) srcOptions.push([cat.source, cat.source]);
  const custom = Object.keys(cat.overrides || {}).length;
  return h('div', { class: `card editor ${cat.hidden ? 'off' : ''}`, id: `cat-${cat.id}` },
    h('div', { class: 'fields' },
      h('label', { class: 'field' }, 'Name', h('input', { type: 'text', value: cat.name, onchange: (e) => { cat.name = e.target.value.trim() || cat.name; save(false); } })),
      h('label', { class: 'field' }, 'Where the number comes from', select({ onchange: (e) => {
        cat.source = e.target.value;
        const s = sources.find((x) => x.id === cat.source);
        if (cat.goalType === 'share' && !(s && s.days)) cat.goalType = 'count';
        save(true);
      } }, srcOptions, cat.source)),
      cat.source === 'manual' ? h('label', { class: 'field' }, 'What you enter', select({ onchange: (e) => { cat.manualKind = e.target.value; save(true); } }, [['number', 'A number'], ['yesno', 'Yes or no']], cat.manualKind || 'number')) : null,
      goalFields(cat, sources, () => save(true))),
    h('div', { class: 'tools' },
      h('div', { class: 'row' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: cat.followUp, onchange: (e) => { cat.followUp = e.target.checked; save(false); } }), 'Missing the goal means follow-up'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !cat.hidden, onchange: (e) => { cat.hidden = !e.target.checked; save(true); } }), 'Show on the page')),
      h('div', { class: 'row' },
        h('button', { disabled: i === 0, onclick: () => move(-1), 'aria-label': `Move ${cat.name} up` }, 'Up'),
        h('button', { disabled: i === list.length - 1, onclick: () => move(1), 'aria-label': `Move ${cat.name} down` }, 'Down'),
        S.confirm === cat.id
          ? [h('span', { class: 'small' }, cat.source === 'manual' ? 'Remove it? Numbers you entered stay saved.' : 'Remove it?'),
            h('button', { class: 'danger', onclick: () => { list.splice(i, 1); S.confirm = null; save(true); } }, 'Remove'),
            h('button', { onclick: () => { S.confirm = null; render(); } }, 'Keep')]
          : h('button', { class: 'danger', onclick: () => { S.confirm = cat.id; render(); } }, 'Remove'))),
    cat.goalType === 'none' ? null : h('details', { open: custom > 0 ? true : null },
      h('summary', { class: 'small' }, `Personal goals${custom ? ` (${custom})` : ''}`),
      h('div', { class: 'people' }, members().map((n) => h('label', { class: 'field' }, n,
        h('input', { type: 'number', min: 0, step: 'any', value: (cat.overrides || {})[n] ?? '', placeholder: String(cat.goal ?? ''), onchange: (e) => {
          cat.overrides = cat.overrides || {};
          if (e.target.value === '') delete cat.overrides[n]; else cat.overrides[n] = +e.target.value;
          save(false);
        } }))))),
  );
}

function goalsView() {
  const sources = G.sources(S.status);
  const draft = S.draft || (S.draft = { name: '', source: 'manual', goalType: 'count', goal: 1, groupGoal: null, followUp: false, hidden: false, overrides: {} });
  const nameInput = h('input', { type: 'text', id: 'new-name', value: draft.name, placeholder: 'For example, Bible studies', oninput: (e) => { draft.name = e.target.value; } });
  const addIt = () => {
    const name = draft.name.trim();
    if (!name) { nameInput.focus(); return; }
    S.config.categories.push({ ...draft, name, id: newId(name) });
    S.draft = null;
    save(true);
  };
  return [
    h('section', { class: 'card editor', id: 'new-category' },
      h('h2', null, 'Add a category'),
      h('div', { class: 'fields' },
        h('label', { class: 'field' }, 'Name', nameInput),
        h('label', { class: 'field' }, 'Where the number comes from', select({ id: 'new-source', onchange: (e) => {
          draft.source = e.target.value;
          const s = sources.find((x) => x.id === draft.source);
          if (draft.goalType === 'share' && !(s && s.days)) draft.goalType = 'count';
          render();
        } }, sources.map((s) => [s.id, s.label]), draft.source)),
        draft.source === 'manual' ? h('label', { class: 'field' }, 'What you enter', select({ onchange: (e) => { draft.manualKind = e.target.value; } }, [['number', 'A number'], ['yesno', 'Yes or no']], draft.manualKind || 'number')) : null,
        goalFields(draft, sources, () => render())),
      h('div', { class: 'tools' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: draft.followUp, onchange: (e) => { draft.followUp = e.target.checked; } }), 'Missing the goal means follow-up'),
        h('button', { class: 'primary', onclick: addIt }, 'Add category'))),
    h('section', { class: 'stack', id: 'categories' },
      h('h2', null, 'Your categories'),
      h('p', { class: 'small muted' }, 'Changes save on this device and update this view. Download goals.json to transfer them to your existing workflow. New activities appear when you import an updated MyMemo export.'),
      S.config.categories.map((c, i) => categoryEditor(c, i, sources))),
  ];
}

// ---- People and units ----

function peopleView() {
  const hidden = new Set(S.config.hiddenMembers || []);
  const added = S.config.addMembers || [];
  const units = S.config.units;
  let person = '';
  const change = (name, field, value) => {
    S.config.people[name] = { ...G.personInfo(S.config, name), [field]: value };
    save(true);
  };
  const keepFocus = (e, fn) => {
    const id = e.target.id;
    fn();
    const el = document.getElementById(id);
    if (el) el.focus();
  };
  const info = members().map((n) => G.personInfo(S.config, n));
  const count = (s) => info.filter((p) => p.status === s).length;
  const fieldId = (kind, n) => `${kind}-${n}`.replace(/\W/g, '_');
  const rank = (n) => G.statusRank(G.personInfo(S.config, n).status);
  const listed = members().filter((n) => S.showInactive || rank(n) < 2).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return [
    h('section', { class: 'card', id: 'unit-list' },
      h('h2', null, 'Units'),
      h('div', { class: 'stack' }, units.map((u, i) => h('div', { class: 'row' },
        h('label', { class: 'field' }, 'Name', h('input', { type: 'text', value: u.name, onchange: (e) => { u.name = e.target.value.trim() || u.name; save(true); } })),
        h('label', { class: 'field' }, 'Leader', select({ onchange: (e) => { u.leader = e.target.value; save(true); } }, [['', 'None yet'], ...[...new Set([...activeNames(), ...(u.leader ? [u.leader] : [])])].map((n) => [n, n])], u.leader || '')),
        h('span', { class: 'small muted' }, `${info.filter((p) => p.unit === u.id).length} people`),
        S.confirm === u.id
          ? [h('span', { class: 'small' }, 'Remove it? Its people stay in the group with no unit.'),
            h('button', { class: 'danger', onclick: () => {
              units.splice(i, 1);
              for (const p of Object.values(S.config.people)) if (p.unit === u.id) p.unit = null;
              S.confirm = null;
              save(true);
            } }, 'Remove'),
            h('button', { onclick: () => { S.confirm = null; render(); } }, 'Keep')]
          : h('button', { class: 'danger', onclick: () => { S.confirm = u.id; render(); } }, 'Remove')))),
      h('div', null, h('button', { onclick: () => {
        const taken = new Set(units.map((u) => u.id));
        let n = units.length + 1;
        while (taken.has(`unit-${n}`)) n++;
        units.push({ id: `unit-${n}`, name: `Unit ${n}`, leader: '' });
        save(true);
      } }, 'Add a unit'))),
    h('section', { class: 'card', id: 'people' },
      h('h2', null, 'People in the group'),
      h('p', { class: 'small muted' }, `${count('established')} established, ${count('new')} new. Untick "On the page" to leave someone off completely.`),
      h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
        h('thead', null, h('tr', null, h('th', { class: 'sticky' }, 'Member'), h('th', null, 'Status'), h('th', null, 'Unit'), h('th', null, 'On the page'))),
        h('tbody', null, listed.map((n) => {
          const p = G.personInfo(S.config, n);
          return h('tr', { class: p.status === 'inactive' ? 'inactive' : null },
            h('td', { class: 'sticky' }, n),
            h('td', null, select({ id: fieldId('status', n), 'aria-label': `Status for ${n}`, onchange: (e) => keepFocus(e, () => change(n, 'status', e.target.value)) }, Object.entries(STATUS_WORDS), p.status)),
            h('td', null, select({ id: fieldId('unit', n), 'aria-label': `Unit for ${n}`, onchange: (e) => keepFocus(e, () => change(n, 'unit', e.target.value || null)) }, [['', 'No unit'], ...units.map((u) => [u.id, u.name])], p.unit || '')),
            h('td', null, h('input', { type: 'checkbox', checked: !hidden.has(n), 'aria-label': `Show ${n} on the page`, onchange: (e) => {
              S.config.hiddenMembers = (S.config.hiddenMembers || []).filter((x) => x !== n);
              if (!e.target.checked) S.config.hiddenMembers.push(n);
              save(false);
            } })));
        })))),
      count('inactive') ? h('div', null, h('button', { onclick: () => { S.showInactive = !S.showInactive; render(); } }, `${S.showInactive ? 'Hide' : 'Show'} inactive (${count('inactive')})`)) : null,
      h('p', { class: 'small muted' }, 'Added names are included in your goals.json export. They appear in activity reports once your helper includes them in a new status export.'),
      added.filter((n) => !members().includes(n)).length ? h('p', { class: 'small muted' }, `Waiting for the next update: ${added.filter((n) => !members().includes(n)).join(', ')}`) : null,
      h('div', { class: 'row' },
        h('label', { class: 'field' }, 'Add a person (full name)', h('input', { type: 'text', id: 'new-person', oninput: (e) => { person = e.target.value; } })),
        h('button', { onclick: () => {
          const n = person.trim();
          if (!n) return;
          S.config.addMembers = [...added.filter((x) => x !== n), n];
          save(true);
        } }, 'Add person'))),
  ];
}

// ---- Zoom names ----

function zoomView() {
  const aliases = S.config.aliases || {};
  const ignored = new Set(S.config.zoomIgnored || []);
  const byName = new Map();
  for (const z of S.status.zoom || []) {
    const row = byName.get(z.name) || { name: z.name, times: 0, last: '' };
    row.times++;
    if (z.date > row.last) row.last = z.date;
    byName.set(z.name, row);
  }
  const all = [...byName.values()].sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));
  const open = all.filter((r) => !aliases[r.name] && !ignored.has(r.name));
  const linked = Object.entries(aliases);
  const people = [['', 'Link to…'], ...activeNames().map((n) => [n, n])];
  return [
    h('section', { class: 'card', id: 'zoom-open' },
      h('h2', null, 'Zoom names nobody in the group matches'),
      h('p', { class: 'small muted' }, 'If one of these is your member under a nickname, link them and their attendance counts right away. People from outside your group can be set aside.'),
      open.length ? h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Zoom name'), h('th', { class: 'n' }, 'Gatherings'), h('th', null, 'Last seen'), h('th', null, ''))),
        h('tbody', null, open.map((r) => h('tr', null,
          h('td', null, r.name), h('td', { class: 'n' }, r.times), h('td', null, shortDay(r.last)),
          h('td', null, h('div', { class: 'row' },
            select({ 'aria-label': `Link ${r.name} to a member`, onchange: (e) => { if (e.target.value) { S.config.aliases = { ...aliases, [r.name]: e.target.value }; save(true); } } }, people, ''),
            h('button', { onclick: () => { S.config.zoomIgnored = [...(S.config.zoomIgnored || []), r.name]; save(true); } }, 'Not in my group')))))))) : h('p', { class: 'muted' }, 'All sorted.')),
    linked.length ? h('section', { class: 'card', id: 'zoom-linked' }, h('h2', null, 'Linked names'),
      h('ul', { class: 'follow' }, linked.map(([z, m]) => h('li', { class: 'row' }, h('span', null, `${z} counts as ${m}`), h('button', { onclick: () => {
        const next = { ...aliases }; delete next[z]; S.config.aliases = next; save(true);
      } }, 'Unlink'))))) : null,
    ignored.size ? h('section', { class: 'card', id: 'zoom-ignored' }, h('details', null, h('summary', null, `Set aside (${ignored.size})`),
      h('ul', { class: 'follow' }, [...ignored].sort().map((z) => h('li', { class: 'row' }, h('span', null, z), h('button', { onclick: () => {
        S.config.zoomIgnored = S.config.zoomIgnored.filter((x) => x !== z); save(true);
      } }, 'Bring back')))))) : null,
  ];
}

// ---- Education and evaluations ----

function educationView() {
  const table = (cols, rows) => h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
    h('thead', null, h('tr', null, cols.map(([, t]) => h('th', null, t)))),
    h('tbody', null, rows.map((r) => h('tr', null, cols.map(([f]) => h('td', null, r[f] ?? '')))))));
  const rank = (n) => G.statusRank(G.personInfo(S.config, n).status);
  const edu = (S.status.education || []).filter((r) => rank(r.name) < 2).sort((a, b) => rank(a.name) - rank(b.name));
  const evals = (S.status.evaluations || []).filter((r) => rank(r.presenter) < 2);
  return h('section', { class: 'two' },
    h('div', { class: 'card', id: 'education' }, h('h2', null, 'EDU LMS status'),
      edu.length ? table([['name', 'Member'], ['current', 'This month'], ['previous', 'Last month'], ['course', 'Course'], ['stage', 'Stage']], edu.map((r) => ({ ...r, current: lmsWord(r.current), previous: lmsWord(r.previous) })))
        : h('p', { class: 'muted' }, 'Import an export containing the education report to see EDU LMS progress.')),
    h('div', { class: 'card', id: 'evaluations' }, h('h2', null, 'Sermon evaluations you gave'),
      h('p', { class: 'small muted' }, 'Only the ones on your own My Memo account. Other leaders\' evaluations aren\'t visible to you.'),
      evals.length ? table([['date', 'Date'], ['presenter', 'Presenter'], ['subject', 'Subject']], evals) : h('p', { class: 'muted' }, 'None yet.')));
}

// ---- Summary, Members and Contacts: the five numbers, made easy to read at a glance ----

const METRICS = G.METRICS;
const addDay = (ymd, n) => G.addDays(ymd, n);
const monthStart = (ymd) => `${ymd.slice(0, 8)}01`;
const monthEnd = (ymd) => { const d = new Date(`${ymd.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
const monthShift = (ymd, n) => { const d = new Date(`${ymd.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const sameDayIn = (first, ymd) => { const last = monthEnd(first); const want = `${first.slice(0, 8)}${ymd.slice(8)}`; return want > last ? last : want; };
const monthName = (ymd, style = 'long') => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: style });
const rangeLabel = ([a, b]) => (a === b ? shortDay(a) : a.slice(0, 7) === b.slice(0, 7) ? `${shortDay(a)} to ${+b.slice(8)}` : `${shortDay(a)} to ${shortDay(b)}`);
const todayIs = () => S.status.today || S.today;
const capDay = (d) => (d > todayIs() ? todayIs() : d);

// The range on screen, the one it is compared with, and the six up to it for the small trend bars.
function ranges(now) {
  if (S.range === 'month') {
    const end = capDay(now.weekEnd);
    const first = monthStart(end);
    const full = end === monthEnd(end);
    const prevFirst = monthShift(first, -1);
    const whole = full || S.compare === 'full';
    const prev = whole ? [prevFirst, monthEnd(prevFirst)] : [prevFirst, sameDayIn(prevFirst, end)];
    const trend = [5, 4, 3, 2, 1, 0].map((k) => { const f = monthShift(first, -k); return k ? [f, monthEnd(f)] : [first, end]; });
    return { cur: [first, end], prev, trend, full, title: full ? monthName(first) : `${monthName(first)} so far`, vs: whole ? monthName(prevFirst) : `the same days in ${monthName(prevFirst)}` };
  }
  const trend = [5, 4, 3, 2, 1, 0].map((k) => [addDay(now.week, -7 * k), capDay(addDay(now.week, 6 - 7 * k))]);
  return { cur: [now.week, capDay(now.weekEnd)], prev: [addDay(now.week, -7), addDay(now.week, -1)], trend, full: true, title: `Week of ${rangeLabel([now.week, now.weekEnd])}`, vs: 'last week' };
}

let dailyCache = null;
function everyDay() {
  if (!dailyCache || dailyCache.status !== S.status || dailyCache.config !== S.config) dailyCache = { status: S.status, config: S.config, rows: G.linkedDaily(S.status, S.config) };
  return dailyCache.rows;
}
const statsFor = (name, [from, to]) => G.statsFor(S.status, S.config, name, from, to, everyDay());
const groupStats = (names, r) => { const list = names.map((n) => statsFor(n, r)); return Object.fromEntries(METRICS.map((m) => [m.id, G.addUp(list, m.id)])); };

function delta(a, b) {
  if (!a.known || !b.known) return null;
  const d = a.value - b.value;
  return h('span', { class: `chg ${d > 0 ? 'up' : d < 0 ? 'down' : 'flat'}` }, d > 0 ? `▲ ${d}` : d < 0 ? `▼ ${-d}` : 'same');
}
// Small bars for the last six ranges; the dark one is the range on screen.
function spark(values) {
  const max = Math.max(1, ...values.map((v) => v || 0));
  return h('div', { class: 'spark', 'aria-hidden': 'true' }, values.map((v, i) => h('span', { class: i === values.length - 1 ? 'now' : '', style: `height:${Math.max(6, Math.round(((v || 0) / max) * 100))}%` })));
}
// Green when done, amber when part done, red when nothing, grey when there is no record.
function tone(c) {
  if (!c.known) return 'none';
  if (c.possible) { const p = c.value / c.possible; return p >= 0.7 ? 'good' : p > 0 ? 'some' : 'zero'; }
  return c.value > 0 ? 'good' : 'zero';
}
const cellText = (c) => (!c.known ? 'Not recorded' : c.possible ? `${c.value}/${c.possible}` : String(c.value));
const LMS_WORD = { 'Completed': 'Complete', 'Took part': 'In progress', 'Did not take part': 'Incomplete' };
const lmsWord = (v) => (v ? LMS_WORD[v] || v : 'Not recorded');
const lmsTone = { 'Completed': 'good', 'Took part': 'some', 'Did not take part': 'zero' };
const lmsOf = (name) => (S.status.education || []).find((r) => r.name === name);
const openMember = (n) => { S.statsPerson = n; go('stats'); };

function rangeBar(R) {
  return h('div', { class: 'row' },
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Range' },
      [['week', 'Week'], ['month', 'Month']].map(([id, t]) => h('button', { 'aria-pressed': String((S.range || 'week') === id), onclick: () => { S.range = id; render(); } }, t))),
    S.range === 'month' && !R.full
      ? select({ 'aria-label': 'Compare with', onchange: (e) => { S.compare = e.target.value; render(); } }, [['same', 'vs same days last month'], ['full', 'vs all of last month']], S.compare || 'same') : null);
}

function summaryView(now) {
  const R = ranges(now);
  const names = now.members.map((m) => m.name);
  const cur = groupStats(names, R.cur);
  const prev = groupStats(names, R.prev);
  const trend = R.trend.map((r) => groupStats(names, r));
  const tiles = METRICS.map((m) => {
    const a = cur[m.id];
    return h('div', { class: `card tile t-${tone(a)}` },
      h('div', { class: 'tile-name' }, m.name),
      h('div', { class: 'tile-row' },
        h('div', null, h('div', { class: 'big' }, a.known ? String(a.value) : 'Not recorded'),
          a.possible ? h('div', { class: 'small muted' }, `${pct(a.value, a.possible)}% of ${a.possible}`) : null),
        spark(trend.map((t) => t[m.id].value))),
      a.possible ? h('div', { class: 'meter', title: `${a.value} of ${a.possible}` }, h('span', { style: `width:${pct(a.value, a.possible)}%` })) : null,
      h('div', { class: 'small' }, delta(a, prev[m.id]) || h('span', { class: 'muted' }, 'nothing to compare'), prev[m.id].known ? h('span', { class: 'muted' }, ` vs ${R.vs} (${prev[m.id].value})`) : null));
  });
  const per = names.map((n) => statsFor(n, R.cur));
  const nobody = [['preaching', 'No preaching'], ['prayer', 'No prayer'], ['online', 'No Online Mission']]
    .map(([id, t]) => [t, names.filter((n, i) => per[i][id].known && per[i][id].value === 0)]).filter(([, l]) => l.length);
  const lmsLeft = names.filter((n) => { const e = lmsOf(n); return e && e.current && e.current !== 'Completed'; });
  if (lmsLeft.length) nobody.push(['EDU LMS not complete this month', lmsLeft]);
  const chips = (list) => h('div', { class: 'chips' }, list.map((n) => h('button', { class: 'chip', onclick: () => openMember(n) }, n)));
  return h('section', { class: 'stack' },
    h('div', { class: 'tools' }, h('div', null, h('h2', null, R.title), h('p', { class: 'small muted' }, `Compared with ${R.vs}`)), rangeBar(R)),
    h('div', { class: 'tiles' }, tiles),
    nobody.length ? h('div', { class: 'card' }, h('h2', null, 'Follow up'),
      h('div', { class: 'follow-grid' }, nobody.map(([t, l]) => h('div', null, h('div', { class: 'small muted' }, `${t} (${l.length})`), chips(l))))) : null,
    h('div', { class: 'card' }, h('div', { class: 'tools' }, h('h2', null, 'Members'),
      h('div', { class: 'legend small' }, h('span', { class: 'sw good' }), 'done', h('span', { class: 'sw some' }), 'part', h('span', { class: 'sw zero' }), 'none', h('span', { class: 'sw none' }), 'no record')),
      h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', { class: 'heat' },
        h('thead', null, h('tr', null, h('th', { class: 'sticky' }, ''), h('th', null, 'EDU LMS'), METRICS.map((m) => h('th', null, m.name)))),
        h('tbody', null, names.map((n, i) => {
          const e = lmsOf(n);
          return h('tr', null,
            h('th', { class: 'sticky' }, h('button', { class: 'link', onclick: () => openMember(n) }, n)),
            h('td', { class: `hc ${e && e.current ? lmsTone[e.current] || 'none' : 'none'}` }, e ? lmsWord(e.current) : 'Not enrolled'),
            METRICS.map((m) => h('td', { class: `hc ${tone(per[i][m.id])}` }, cellText(per[i][m.id]))));
        }))))),
    h('details', { class: 'small muted about' }, h('summary', null, 'How these are counted'),
      h('ul', null,
        h('li', null, 'Online Mission: days with Online Mission on a completed Daily Activity Memo. The helper sees memos for your unit only, from Oct 22.'),
        h('li', null, 'Prayer: Zoom gatherings attended for 5 minutes or more, for people who have joined at least once.'),
        h('li', null, 'Preaching: connected and unconnected people from Our Group Activity. Contacts who studied: the connected ones.'),
        h('li', null, 'Evaluations: sermon evaluations on your own My Memo account.'),
        h('li', null, 'Small bars show the last six weeks or months; the dark one is the range on screen.'))));
}

function memberView(now) {
  const names = now.members.map((m) => m.name);
  if (!names.length) return h('p', { class: 'muted' }, 'No active members.');
  if (!names.includes(S.statsPerson)) S.statsPerson = names[0];
  const name = S.statsPerson;
  const m = now.members.find((x) => x.name === name);
  const R = ranges(now);
  const cur = statsFor(name, R.cur);
  const prev = statsFor(name, R.prev);
  const trend = R.trend.map((r) => statsFor(name, r));
  const e = lmsOf(name);
  const subj = (S.status.subjects || []).find((s) => s.name === name && s.enrolled);
  const heardN = (rows) => rows.filter((s) => s.listenedAfter || s.listenedBefore).length;
  const evalN = (rows) => rows.filter((s) => s.canEvaluate && s.evaluated).length;
  const bar = (label, done, total, key) => h('button', { class: 'progress', title: 'Show what is left', onclick: () => { S.subjectPerson = name; S.subjectFilter = key; go('subjects'); } },
    h('span', { class: 'small' }, `${label} `, h('b', null, `${done} of ${total}`)), h('span', { class: 'meter' }, h('span', { style: `width:${pct(done, total)}%` })));
  const mine = /lovelace/i.test(name) && ((S.status.records || {}).contacts || []).length;
  return h('section', { class: 'stack' },
    h('div', { class: 'chips people-pick' }, names.map((n) => h('button', { class: 'chip', 'aria-pressed': String(n === name), onclick: () => { S.statsPerson = n; render(); } }, n))),
    h('div', { class: 'tools' }, h('div', null, h('h2', null, name, statusTag(m)), h('p', { class: 'small muted' }, `${R.title}, compared with ${R.vs}${m.unit ? ` · ${unitName(m.unit)}` : ''}`)), rangeBar(R)),
    h('div', { class: 'tiles' }, METRICS.map((mt) => {
      const a = cur[mt.id];
      return h('div', { class: `card tile t-${tone(a)}` }, h('div', { class: 'tile-name' }, mt.name),
        h('div', { class: 'tile-row' }, h('div', { class: 'big' }, cellText(a)), spark(trend.map((t) => t[mt.id].value))),
        h('div', { class: 'small' }, delta(a, prev[mt.id]) || h('span', { class: 'muted' }, a.known ? '' : 'no record'), prev[mt.id].known ? h('span', { class: 'muted' }, ` vs ${cellText(prev[mt.id])}`) : null));
    })),
    recordedDays(name, now.week) ? h('div', { class: 'card' }, h('div', { class: 'tools' }, h('h2', null, 'Activity this week'), h('span', { class: 'small muted' }, `${enteredDays(name, now.week)} of ${recordedDays(name, now.week)} days entered`, monthLine(name, now.week))),
      h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', { class: 'week-grid' }, h('thead', null, h('tr', null, weekDays(now.week).map((d) => h('th', null, new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' }))))),
        h('tbody', null, h('tr', null, weekDays(now.week).map((d) => dayCell(name, d))))))) : null,
    recordedDays(name, now.week) ? h('div', { class: 'two' },
      h('div', { class: 'card' }, h('div', { class: 'tools' }, h('h2', null, 'Memo calendar'), monthLine(name, now.week)),
        h('div', { class: 'streaks' }, h('div', null, h('div', { class: 'big' }, String(streakOf(name).now)), h('div', { class: 'small muted' }, 'days in a row now')),
          h('div', null, h('div', { class: 'big' }, String(streakOf(name).best)), h('div', { class: 'small muted' }, 'best run'))),
        monthCalendar(name, now.week)),
      h('div', { class: 'card stack' }, h('h2', null, 'Studies this week'), memberStudies(name, now))) : null,
    h('div', { class: 'two' },
      h('div', { class: 'card' }, h('h2', null, 'EDU LMS'),
        e ? h('div', { class: 'stack' }, h('p', null, h('b', null, e.course), e.stage && e.stage !== '-' ? `, stage ${e.stage}` : ''),
          h('div', { class: 'row' }, h('span', { class: `pill hc ${lmsTone[e.current] || 'none'}` }, `This month: ${lmsWord(e.current)}`), h('span', { class: `pill hc ${lmsTone[e.previous] || 'none'}` }, `Last month: ${lmsWord(e.previous)}`)))
          : h('p', { class: 'muted' }, 'Not enrolled.')),
      h('div', { class: 'card' }, h('h2', null, 'Subjects'),
        subj ? h('div', { class: 'stack' }, bar('E·A listened', heardN(subj.ea), subj.ea.length, 'listen'), bar('E·A evaluated', evalN(subj.ea), subj.ea.filter((s) => s.canEvaluate).length, 'eval'),
          bar('P·A listened', heardN(subj.pa), subj.pa.length, 'listen'), bar('P·A evaluated', evalN(subj.pa), subj.pa.filter((s) => s.canEvaluate).length, 'eval'))
          : h('p', { class: 'muted' }, 'No subject details in My Memo.'))),
    h('div', { class: 'row' }, h('button', { onclick: () => { S.person = name; go('person'); } }, 'Day by day'), mine ? h('button', { onclick: () => go('contacts') }, 'My contacts and their subjects') : null));
}

// ---- Activity: was each day's memo entered, and its up to 3 activities ----

const ACT_SHORT = { 'Online Mission': 'Online', 'Street Preaching': 'Street', 'Door-to-Door Preaching': 'Door', 'Work Mission': 'Work', 'Family Mission': 'Family',
  'Campus Mission': 'Campus', 'Acquaintance Preaching': 'Acquaint.', 'Weekly Worship': 'Worship', 'Education for Title/Position Holders': 'Edu (title)',
  'Education for Evangelists': 'Edu (evang.)', 'Education for New Members': 'Edu (new)', 'Other Education': 'Edu (other)' };
const actShort = (a) => ACT_SHORT[a] || (a.length > 12 ? `${a.slice(0, 11)}.` : a);
const actKind = (a) => (/Online/.test(a) ? 'k-online' : /Preach|Mission/.test(a) ? 'k-preach' : /Educ/.test(a) ? 'k-edu' : /Worship/.test(a) ? 'k-worship' : 'k-other');
const weekDays = (week) => [0, 1, 2, 3, 4, 5, 6].map((i) => addDay(week, i));
const dayRow = (name, date) => everyDay().find((d) => d.name === name && d.date === date);

// One day's cell: always three slots. Filled slots show the day's activities; empty slots stay
// outlined (red when the memo was not entered, grey when there is no record or the day is still to come).
const slots = (acts) => h('div', { class: 'acts' }, [0, 1, 2].map((i) => (acts[i]
  ? h('span', { class: `slot act ${actKind(acts[i])}` }, actShort(acts[i])) : h('span', { class: 'slot' }, ''))));
function dayCell(name, date) {
  if (date > todayIs()) return h('td', { class: 'day later', title: 'Still to come' }, slots([]));
  const d = dayRow(name, date);
  if (!d || d.memo === null || d.memo === undefined) return h('td', { class: 'day none', title: 'No record' }, slots([]));
  if (d.memo !== 'Completed') return date === todayIs() ? h('td', { class: 'day later', title: 'Not in yet today' }, slots([])) : h('td', { class: 'day zero', title: 'Memo not entered' }, slots([]));
  const acts = (d.acts || []).slice(0, 3);
  return h('td', { class: 'day good', title: acts.join(', ') || 'Entered' }, slots(acts));
}
const enteredDays = (name, week) => weekDays(week).filter((date) => { const d = dayRow(name, date); return d && d.memo === 'Completed'; }).length;
// Days that count: past days on record, and today once it is entered (today is not missed yet).
const counts = (d) => d && d.memo != null && (d.date < todayIs() || d.memo === 'Completed');
const recordedDays = (name, week) => weekDays(week).filter((date) => date <= todayIs() && counts(dayRow(name, date))).length;
// The month total beside a name: days entered of days on record, and activities, for the month the week ends in.
function monthTotal(name, week) {
  const end = addDay(week, 6) > todayIs() ? todayIs() : addDay(week, 6);
  const month = end.slice(0, 7);
  const rows = everyDay().filter((d) => d.name === name && d.date.startsWith(month) && d.date <= todayIs() && counts(d));
  const done = rows.filter((d) => d.memo === 'Completed');
  const acts = done.reduce((n, d) => n + Math.min(3, (d.acts || []).length), 0);
  const label = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' });
  return { label, rec: rows.length, got: done.length, acts };
}
const monthLine = (name, week) => { const t = monthTotal(name, week); return t.rec
  ? h('span', { class: 'mtotal' }, `${t.label}: `, h('b', null, `${t.got}/${t.rec}`), ` days, ${t.acts} activit${t.acts === 1 ? 'y' : 'ies'}`, streakOf(name).now > 1 ? h('span', { class: 'streak' }, ` · ${streakOf(name).now} in a row`) : null) : null; };

function activityView(now) {
  const names = now.members.map((m) => m.name);
  const days = weekDays(now.week);
  const withRecord = names.filter((n) => recordedDays(n, now.week));
  const allIn = withRecord.filter((n) => enteredDays(n, now.week) === recordedDays(n, now.week));
  return h('section', { class: 'stack' },
    h('div', null, h('h2', null, `Activity, week of ${rangeLabel([now.week, now.weekEnd])}`),
      h('p', { class: 'small muted' }, withRecord.length ? `${allIn.length} of ${withRecord.length} members entered every day so far. Each day can hold up to 3 activities.` : 'No activity record for this week.')),
    h('div', { class: 'card' }, h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', { class: 'week-grid' },
      h('thead', null, h('tr', null, h('th', { class: 'sticky' }, ''), days.map((d) => h('th', null, new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' }), h('br'), h('span', { class: 'small muted' }, shortDay(d)))), h('th', null, 'Entered'))),
      h('tbody', null, names.map((n) => {
        const rec = recordedDays(n, now.week);
        const got = enteredDays(n, now.week);
        return h('tr', null, h('th', { class: 'sticky' }, h('button', { class: 'link', onclick: () => openMember(n) }, n), monthLine(n, now.week)),
          days.map((d) => dayCell(n, d)),
          h('td', { class: `hc ${!rec ? 'none' : got === rec ? 'good' : got ? 'some' : 'zero'}` }, rec ? `${got}/${rec}` : 'Not recorded'));
      }))))),
    h('div', { class: 'legend small' }, h('span', { class: 'act k-online' }, 'Online Mission'), h('span', { class: 'act k-preach' }, 'Preaching'), h('span', { class: 'act k-edu' }, 'Education'),
      h('span', { class: 'act k-worship' }, 'Worship'), h('span', { class: 'act k-other' }, 'Other'), h('span', { class: 'sw zero' }), 'not entered', h('span', { class: 'sw none' }), 'no record'),
    h('p', { class: 'small muted' }, 'Beside each name: the month so far, days entered of days on record, and how many activities were entered.'),
    h('p', { class: 'small muted' }, 'From the Church Activity Record, read every night for the last 7 days. The helper sees your unit only, from Oct 22.'));
}

// ---- My contacts: a board by stage, with the last study and the next subject ----

const dec = (t) => { const x = document.createElement('textarea'); x.innerHTML = String(t || ''); return x.value; };
const codeOf = (t) => { const m = /^(?:\([^)]*\)\s*)?(\d+)-(\d+)\b/.exec(t); return m ? [+m[1], +m[2]] : null; };
const byCode = (a, b) => { const x = codeOf(a) || [99, 99]; const y = codeOf(b) || [99, 99]; return x[0] - y[0] || x[1] - y[1] || a.localeCompare(b); };
const daysSince = (ymd) => (ymd ? Math.round((Date.parse(todayIs()) - Date.parse(ymd)) / 86400000) : null);
const STALE_DAYS = 14;
const QUIET_DAYS = 60; // longer than this: shown as quiet, not as a follow-up

// Every subject you have taught, per kind of study, in order: the list "next subject" picks from.
function subjectCatalogue(list) {
  const cat = new Map();
  for (const c of list) for (const x of c.sessions) for (const t of x.subjects) {
    if (!cat.has(x.kind)) cat.set(x.kind, new Set());
    cat.get(x.kind).add(dec(t));
  }
  return new Map([...cat].map(([k, v]) => [k, [...v].sort(byCode)]));
}
function contactInfo(c, cat) {
  const sessions = c.sessions.map((x) => ({ ...x, subjects: x.subjects.map(dec) }));
  const last = sessions.map((x) => x.date).filter(Boolean).sort().pop() || '';
  const kinds = new Map();
  for (const x of sessions) { if (!kinds.has(x.kind)) kinds.set(x.kind, new Set()); x.subjects.forEach((t) => kinds.get(x.kind).add(t)); }
  const latestKind = (sessions.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0] || {}).kind;
  // Next: carry on after the furthest subject studied in that series; else the first one not studied.
  const nextIn = (kind, done) => {
    const all = cat.get(kind) || [];
    const far = Math.max(-1, ...[...done].map((t) => all.indexOf(t)));
    return all.slice(far + 1).find((t) => !done.has(t)) || all.find((t) => !done.has(t)) || null;
  };
  const next = [...kinds].map(([kind, done]) => ({ kind, done: [...done].sort(byCode), next: nextIn(kind, done) }))
    .sort((a, b) => (b.kind === latestKind) - (a.kind === latestKind) || b.done.length - a.done.length);
  const count = new Set(sessions.flatMap((x) => x.subjects)).size;
  return { ...c, last, kinds: next, count, idle: daysSince(last || c.date) };
}
const STAGES = [['Connected', 'some'], ['Attending', 'good'], ['Baptized', 'good'], ['Not connected', 'zero']];

function contactsView() {
  const raw = (S.status.records || {}).contacts || [];
  if (!raw.length) return h('div', { class: 'card' }, h('h2', null, 'My contacts'), h('p', { class: 'muted' }, 'Import an updated MyMemo export containing these records.'));
  const cat = subjectCatalogue(raw);
  const list = raw.map((c) => contactInfo(c, cat)).sort((a, b) => (b.last || b.date).localeCompare(a.last || a.date));
  const need = (c) => c.status !== 'Baptized' && c.idle != null && c.idle >= STALE_DAYS && c.idle <= QUIET_DAYS;
  const quiet = (c) => c.status !== 'Baptized' && c.idle != null && c.idle > QUIET_DAYS;
  const stale = list.filter(need);
  const open = (c) => { S.contactOpen = c.listener + c.date; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const card = (c) => {
    const flag = need(c);
    const first = c.kinds[0];
    return h('button', { class: `card cboard${flag ? ' stale' : quiet(c) ? ' quiet' : ''}`, onclick: () => open(c) },
      h('span', { class: 'cname' }, c.listener),
      h('span', { class: 'small muted' }, `${c.count} subject${c.count === 1 ? '' : 's'}${c.last ? ` · last ${shortDay(c.last)}` : ''}`),
      flag ? h('span', { class: 'pill hc zero' }, `No study in ${Math.floor(c.idle / 7)} weeks`) : quiet(c) ? h('span', { class: 'small muted' }, 'Quiet for over 2 months') : null,
      first && first.next ? h('span', { class: 'small' }, h('b', null, 'Next: '), first.next) : null);
  };
  const sel = list.find((c) => c.listener + c.date === S.contactOpen);
  return h('section', { class: 'stack' },
    h('div', null, h('h2', null, 'My contacts'),
      h('p', { class: 'small muted' }, `${list.length} contacts by stage. ${stale.length ? `${stale.length} need a follow-up: no study in 2 weeks to 2 months (red).` : 'No one needs a follow-up right now.'} Contacts quiet for over 2 months are greyed. Tap a contact for their subjects and what to teach next.`)),
    sel ? contactDetail(sel) : null,
    h('div', { class: 'board' }, STAGES.map(([stage, tone]) => {
      const rank = (c) => (need(c) ? 0 : quiet(c) ? 2 : 1);
      const here = list.filter((c) => (c.status || 'Connected') === stage).sort((a, b) => rank(a) - rank(b) || (b.last || b.date).localeCompare(a.last || a.date));
      if (!here.length) return null;
      return h('div', { class: 'col' }, h('h3', null, h('span', { class: `sw ${tone}` }), `${stage} (${here.length})`), here.map(card));
    })));
}

function contactDetail(c) {
  return h('div', { class: 'card stack' },
    h('div', { class: 'tools' }, h('div', null, h('h2', null, c.listener), h('p', { class: 'small muted' }, `${c.status || 'Connected'} · first met ${shortDay(c.date)}${c.last ? ` · last study ${shortDay(c.last)}` : ''}`)),
      h('button', { onclick: () => { S.contactOpen = null; render(); } }, 'Close')),
    c.kinds.length ? h('div', { class: 'two' }, c.kinds.map((k) => h('div', null,
      h('h3', null, k.kind), k.next ? h('p', { class: 'next' }, h('b', null, 'Next to teach: '), k.next) : h('p', { class: 'small muted' }, 'Every subject you have taught in this series is done.'),
      h('ul', { class: 'subj' }, k.done.map((t) => h('li', null, t)))))) : h('p', { class: 'muted small' }, 'No subjects recorded.'),
    h('p', { class: 'small muted' }, '"Next to teach" carries on after the furthest subject this contact has studied in that series, using the order of the subjects you have taught any contact.'));
}

// ---- Studies: Bible studies under preaching, and members educated, from each memo ----

const studyRows = (from, to) => everyDay().filter((d) => d.date >= from && d.date <= to);
function studiesIn(from, to, who) {
  const studies = []; const edu = [];
  for (const d of studyRows(from, to)) {
    if (who && d.name !== who && !(d.educated || []).some((x) => x.name === who)) continue;
    if (!who || d.name === who) for (const x of d.studies || []) studies.push({ date: d.date, by: d.name, contact: x.contact, kind: x.kind, subjects: x.subjects });
    for (const x of d.educated || []) if (!who || d.name === who || x.name === who) edu.push({ date: d.date, by: d.name, name: x.name, subjects: x.subjects });
  }
  const order = (a, b) => b.date.localeCompare(a.date) || a.by.localeCompare(b.by);
  return { studies: studies.sort(order), edu: edu.sort(order) };
}
const subjChips = (list) => h('div', { class: 'chips' }, (list || []).map((t) => h('span', { class: 'pill' }, dec(t))));
function studyTables({ studies, edu }, showBy) {
  return [
    h('div', { class: 'card' }, h('h2', null, `Bible studies (${studies.length})`),
      studies.length ? h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Day'), showBy ? h('th', null, 'Taught by') : null, h('th', null, 'Contact'), h('th', null, 'Subjects'))),
        h('tbody', null, studies.map((x) => h('tr', null, h('td', { class: 'nowrap' }, shortDay(x.date)), showBy ? h('td', null, h('button', { class: 'link', onclick: () => openMember(x.by) }, x.by)) : null,
          h('td', null, h('b', null, x.contact), x.kind ? h('span', { class: 'mtotal' }, x.kind) : null), h('td', null, subjChips(x.subjects)))))))
        : h('p', { class: 'muted' }, 'No Bible studies in these memos.')),
    h('div', { class: 'card' }, h('h2', null, `Members educated (${edu.length})`),
      edu.length ? h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Day'), h('th', null, 'Educated by'), h('th', null, 'Member'), h('th', null, 'Subjects'))),
        h('tbody', null, edu.map((x) => h('tr', null, h('td', { class: 'nowrap' }, shortDay(x.date)), h('td', null, h('button', { class: 'link', onclick: () => openMember(x.by) }, x.by)),
          h('td', null, h('b', null, x.name)), h('td', null, subjChips(x.subjects)))))))
        : h('p', { class: 'muted' }, 'No member education in these memos.')),
  ];
}
function studiesView(now) {
  const month = (capDay(now.weekEnd)).slice(0, 7);
  let last = `${month}-28`; while (addDay(last, 1).slice(0, 7) === month) last = addDay(last, 1);
  const span = S.studySpan === 'month' ? [`${month}-01`, capDay(last)] : [now.week, capDay(now.weekEnd)];
  const data = studiesIn(span[0], span[1]);
  const teachers = new Set(data.studies.map((x) => x.by));
  const contacts = new Set(data.studies.map((x) => x.contact));
  return h('section', { class: 'stack' },
    h('div', { class: 'tools' }, h('div', null, h('h2', null, `Studies, ${S.studySpan === 'month' ? new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }) : `week of ${rangeLabel([now.week, now.weekEnd])}`}`),
      h('p', { class: 'small muted' }, `${data.studies.length} Bible stud${data.studies.length === 1 ? 'y' : 'ies'} with ${contacts.size} contact${contacts.size === 1 ? '' : 's'} by ${teachers.size} member${teachers.size === 1 ? '' : 's'}; ${data.edu.length} member education${data.edu.length === 1 ? '' : 's'}.`)),
      h('div', { class: 'seg' }, [['week', 'Week'], ['month', 'Month']].map(([k, l]) => h('button', { 'aria-pressed': String((S.studySpan || 'week') === k), onclick: () => { S.studySpan = k; render(); } }, l)))),
    ...studyTables(data, true),
    h('p', { class: 'small muted' }, 'From each completed memo on the Church Activity Record (preaching Bible studies and "education of existing members"), read every night for the last 7 days. Your unit only, from Oct 30.'));
}

function memberStudies(name, now) {
  const { studies, edu } = studiesIn(now.week, capDay(now.weekEnd), name);
  const gave = edu.filter((x) => x.by === name); const got = edu.filter((x) => x.name === name);
  const line = (head, body) => h('div', null, h('p', { class: 'small' }, h('b', null, head)), body);
  if (!studies.length && !edu.length) return h('p', { class: 'muted' }, 'No Bible studies or member education in this week\'s memos.');
  return h('div', { class: 'stack' },
    studies.length ? line(`Bible studies (${studies.length})`, h('ul', { class: 'subj' }, studies.map((x) => h('li', null, `${shortDay(x.date)}: `, h('b', null, x.contact), ` · ${x.subjects.map(dec).join(', ')}`)))) : null,
    gave.length ? line(`Educated members (${gave.length})`, h('ul', { class: 'subj' }, gave.map((x) => h('li', null, `${shortDay(x.date)}: `, h('b', null, x.name), ` · ${x.subjects.map(dec).join(', ')}`)))) : null,
    got.length ? line(`Was educated (${got.length})`, h('ul', { class: 'subj' }, got.map((x) => h('li', null, `${shortDay(x.date)}: by `, h('b', null, x.by), ` · ${x.subjects.map(dec).join(', ')}`)))) : null);
}

// ---- Streaks and the month calendar ----

function streakOf(name) {
  let day = todayIs(); let n = 0;
  const row = (date) => dayRow(name, date);
  if (!(row(day) || {}).memo || row(day).memo !== 'Completed') day = addDay(day, -1); // today may not be in yet
  for (;;) { const d = row(day); if (!d || d.memo !== 'Completed') break; n++; day = addDay(day, -1); }
  let best = 0; let run = 0;
  for (const d of everyDay().filter((x) => x.name === name && x.memo != null).sort((a, b) => a.date.localeCompare(b.date))) {
    run = d.memo === 'Completed' ? run + 1 : 0; best = Math.max(best, run);
  }
  return { now: n, best };
}
function monthCalendar(name, week) {
  const end = addDay(week, 6) > todayIs() ? todayIs() : addDay(week, 6);
  const month = end.slice(0, 7);
  const first = `${month}-01`;
  const pad = new Date(`${first}T12:00:00Z`).getUTCDay();
  const days = []; for (let d = first; d.slice(0, 7) === month; d = addDay(d, 1)) days.push(d);
  const cell = (date) => {
    if (date > todayIs()) return h('div', { class: 'cal later' }, h('span', null, +date.slice(8)));
    const d = dayRow(name, date);
    const st = !d || d.memo == null ? 'none' : d.memo === 'Completed' ? 'good' : date === todayIs() ? 'later' : 'zero';
    const n = st === 'good' ? Math.min(3, (d.acts || []).length) : 0;
    return h('div', { class: `cal ${st}`, title: st === 'good' ? (d.acts || []).join(', ') || 'Entered' : st === 'zero' ? 'Not entered' : 'No record' },
      h('span', null, +date.slice(8)), h('i', null, [0, 1, 2].map((i) => h('b', { class: i < n ? 'on' : '' }))));
  };
  return h('div', { class: 'calendar' }, ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => h('div', { class: 'cal-h' }, x)),
    Array.from({ length: pad }, () => h('div', null)), days.map(cell));
}

// ---- Subjects: who has listened to and been evaluated on what ----

const heard = (s) => !!(s.listenedAfter || s.listenedBefore);
const SUBJECT_FILTERS = [
  ['all', 'All subjects', () => true],
  ['listen', 'Not listened', (s) => !heard(s)],
  ['eval', 'Not evaluated', (s) => s.canEvaluate && !s.evaluated],
];
const dayText = (d) => (d === 'yes' ? 'Yes' : d || '');
const notActive = (n) => G.statusRank(G.personInfo(S.config, n).status) >= 2;

function subjectsView() {
  const everyone = (S.status.subjects || []).filter((m) => !notActive(m.name));
  const people = everyone.filter((m) => m.enrolled);
  if (!everyone.length) return h('div', { class: 'card' }, h('h2', null, 'Subjects'), h('p', { class: 'muted' }, 'Import an updated MyMemo export containing these records.'));
  if (!people.some((m) => m.name === S.subjectPerson)) S.subjectPerson = people.length ? people[0].name : null;
  const filter = S.subjectFilter || 'all';
  const show = (name, key) => { S.subjectPerson = name; S.subjectFilter = key; render(); };
  const count = (rows, test) => rows.filter(test).length;
  const evaluable = (rows) => rows.filter((s) => s.canEvaluate);
  const numberCell = (m, done, total, key) => h('td', null, h('button', { class: 'linkish', title: `Show what ${m.name} has left`, onclick: () => show(m.name, key) }, `${done} / ${total}`));
  const person = people.find((m) => m.name === S.subjectPerson);
  const both = person ? [...person.ea, ...person.pa] : [];
  const pick = SUBJECT_FILTERS.find((f) => f[0] === filter);
  const list = (title, rows) => {
    const shownRows = rows.filter(pick[2]);
    return [
      h('h3', null, `${title} `, h('span', { class: 'small muted' }, filter === 'all' ? `${rows.length} subjects` : `${shownRows.length} of ${rows.length} left`)),
      shownRows.length ? h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
        h('thead', null, h('tr', null, ['Subject', 'Listened, before baptism', 'Listened, after baptism', 'Evaluated'].map((t) => h('th', null, t)))),
        h('tbody', null, shownRows.map((s) => {
          const done = heard(s);
          const listenCell = (v) => h('td', null, v ? h('b', null, v) : done ? h('span', { class: 'muted' }, '-') : h('span', { class: 'pill miss' }, 'Not yet'));
          return h('tr', null, h('td', null, `${s.code} ${s.name}`), listenCell(s.listenedBefore), listenCell(s.listenedAfter),
            h('td', null, !s.canEvaluate ? h('span', { class: 'muted' }, 'n/a') : s.evaluated ? h('b', null, dayText(s.evaluated)) : h('span', { class: 'pill miss' }, 'Not yet')));
        })))) : h('p', { class: 'muted' }, 'Nothing left here.'),
    ];
  };
  return h('section', { class: 'stack' },
    h('div', { class: 'card' }, h('h2', null, 'Everyone'),
      h('p', { class: 'small muted' }, 'Listened is the "Education for Teacher" date on My Memo\'s E·A / P·A tab. Evaluated is its "Completion" date. Click a name for their subjects and dates, or a number for what they have left.'),
      h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
        h('thead', null, h('tr', null, ['Member', 'Course', 'Stage', 'E·A listened', 'E·A evaluated', 'P·A listened', 'P·A evaluated'].map((t) => h('th', null, t)))),
        h('tbody', null, everyone.map((m) => (m.enrolled
          ? h('tr', null, h('td', null, h('button', { class: 'linkish', onclick: () => show(m.name, 'all') }, m.name)), h('td', null, m.course), h('td', null, m.stage),
            numberCell(m, count(m.ea, heard), m.ea.length, 'listen'), numberCell(m, count(evaluable(m.ea), (s) => s.evaluated), evaluable(m.ea).length, 'eval'),
            numberCell(m, count(m.pa, heard), m.pa.length, 'listen'), numberCell(m, count(evaluable(m.pa), (s) => s.evaluated), evaluable(m.pa).length, 'eval'))
          : h('tr', null, h('td', null, m.name), h('td', null, m.course), h('td', { colspan: 5, class: 'muted' }, 'No subject details in My Memo')))))))),
    person ? h('div', { class: 'card' }, h('h2', null, person.name),
      h('p', { class: 'small muted' }, [person.course, person.stage ? `Stage ${person.stage}` : ''].filter(Boolean).join(', ')),
      h('div', { class: 'tabs', style: 'flex-wrap: wrap' }, SUBJECT_FILTERS.map(([key, label, test]) => h('button', { 'aria-current': key === filter ? 'page' : null, onclick: () => show(person.name, key) }, `${label} (${count(both, test)})`))),
      list('E·A', person.ea), list('P·A', person.pa)) : null);
}

// ---- More records: attendance, Sabbath School, festival, goals, offline, notices ----

function recordsView() {
  const r = S.status.records || {};
  const table = (heads, rows) => h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Scrollable data table' }, h('table', null,
    h('thead', null, h('tr', null, heads.map((t) => h('th', null, t)))),
    h('tbody', null, rows.map((cells) => h('tr', null, cells.map((c) => h('td', null, c)))))));
  const yes = (v, on = 'Yes', off = 'No') => h('span', { class: `pill ${v ? 'met' : 'miss'}` }, v ? on : off);
  const active = (list) => (list || []).filter((m) => !notActive(m.name));
  const none = (t) => h('p', { class: 'muted' }, t);
  const fold = (title, open, body) => h('details', { open }, h('summary', null, title), body);
  const cols = [['simple', 'Simple'], ['valid', 'Valid'], ['baptism', 'Baptism'], ['attendance', 'Attendance'], ['education', 'Education'], ['online', 'Online Mission']];
  const latestGoal = (r.goals || [])[0];
  const rate = (x) => (x ? `${x.thisMonth} (goal ${x.goal}, last month ${x.lastMonth})` : '');
  const f = r.festival;
  return h('section', { class: 'stack' },
    h('div', { class: 'two' },
      h('div', { class: 'card' }, h('h2', null, 'Education goals'),
        latestGoal ? table(['', longDay(latestGoal.date)], [['Participation', rate(latestGoal.participation)], ['Course completion', rate(latestGoal.completion)]]) : none('Nothing recorded yet.'),
        h('p', { class: 'small muted' }, 'Who hasn\'t completed this month is on the Education and evaluations tab.')),
      h('div', { class: 'card' }, h('h2', null, 'Messages you can send'),
        h('p', { class: 'small muted' }, 'In your My Memo chat. Sabbath School and evaluations fill in the form in Chrome and you press Save. A connected contact saves straight away, and the listener is never a real name.'),
        table(['Message', 'What it does'], [
          [h('code', null, 'school sat all but josh'), 'Sabbath School'],
          [h('code', null, 'eval rodrigo 3-1 5 4 5 4+ 5 5 good flow'), 'Evaluation: voice, attitude, contents, flow, understanding, emotivity'],
          [h('code', null, 'connected UNLV friend, m40, campus, acquaintance'), 'Connected contact: listener, age, classification, type'],
        ]))),
    h('div', { class: 'card' }, h('h2', null, 'Attendance'),
      (r.attendance || []).length ? r.attendance.map((s, i) => {
        const list = active(s.members);
        return fold(`${longDay(s.date)}${s.service ? `, ${s.service}` : ''}: ${list.filter((m) => m.onsite).length} on site, ${list.filter((m) => m.online).length} online, of ${list.length}`, i === 0,
          table(['Member', 'On site', 'Arrived', 'Online', 'Individual', ...(s.months || [])], list.map((m) => [m.name, yes(m.onsite), m.arrived || '', yes(m.online), /^select$/i.test(m.individual || '') ? '' : m.individual || '', ...(m.months || []).map(String)])));
      }) : none('Nothing recorded yet.')),
    h('div', { class: 'card' }, h('h2', null, 'Sabbath School'),
      h('p', { class: 'small muted' }, 'What has been entered on My Memo\'s form. A day nobody has entered yet shows everyone as No.'),
      (r.school || []).length ? r.school.map((s, i) => {
        const list = active(s.members);
        return fold(`${longDay(s.date)}: ${list.filter((m) => m.attended).length} of ${list.length}`, i === 0, table(['Member', 'Sabbath School'], list.map((m) => [m.name, yes(m.attended)])));
      }) : none('Nothing recorded yet.')),
    h('div', { class: 'card' }, h('h2', null, 'Festival'),
      f ? [h('p', { class: 'small muted' }, `${[f.title, f.period].filter(Boolean).join(', ')}. The latest festival My Memo shows. Each number is time, then score.`),
        table(['Member', 'Total score', ...cols.map((c) => c[1])], active(f.members).slice().sort((a, b) => b.total - a.total).map((m) => [m.name, String(m.total), ...cols.map(([k]) => `${m[k].time} / ${m[k].score}`)]))]
        : none('Nothing recorded yet.')),
    h('div', { class: 'two' },
      h('div', { class: 'card' }, h('h2', null, 'Your offline education'),
        (r.offline || []).length ? r.offline.map((m) => fold(m.month, true, m.rows.length ? table(['Date', 'Subject', 'Done'], m.rows.map((x) => [x.date, x.subject, yes(x.completed)])) : none('No education that month.'))) : none('Nothing recorded yet.')),
      h('div', { class: 'card' }, h('h2', null, 'My Memo update notices'),
        (r.updates || []).length ? table(['Date', 'Notice'], r.updates.map((u) => [u.date, u.title])) : none('Nothing recorded yet.'))));
}

// ---- the page ----

let after = [];
function openPerson(name) { S.person = name; go('person'); }
function go(tab, focusId) {
  S.tab = tab;
  try { history.replaceState(null, '', `#${tab}`); } catch (_) { /* the frame may refuse; the tab still changes */ }
  render();
  window.scrollTo(0, 0);
  if (!focusId) document.getElementById('app').focus({preventScroll:true});
  if (focusId) { const el = document.getElementById(focusId); if (el) el.focus(); }
}

function render() {
  const app = document.getElementById('app');
  if (S.error) { app.replaceChildren(h('p', { class: 'note' }, S.error), h('button', {onclick:pickImport}, 'Choose another export')); return; }
  if (!S.status) { welcome(); return; }
  after = [];
  if (S.unit !== 'all' && !S.config.units.some((u) => u.id === S.unit)) S.unit = 'all';
  const all = results();
  if (!all.length) { welcome('This export has no dated activity yet. Import a newer export to see your dashboard.'); return; }
  const weeks = all.map((r) => r.week);
  if (!weeks.includes(S.week)) {
    // Open on the current week (the one holding today), else the latest week on record.
    const cur = all.find((r) => r.week <= todayIs() && todayIs() <= r.weekEnd);
    S.week = (cur || all[all.length - 1]).week;
  }
  const at = weeks.indexOf(S.week);
  const now = all[at];
  const stale = S.status.today && S.today && (Date.parse(S.today) - Date.parse(S.status.today)) / 86400000 >= 2;
  const views = {
    summary: () => summaryView(now), stats: () => memberView(now), contacts: () => contactsView(), activity: () => activityView(now), studies: () => studiesView(now), overview: () => overview(all, now), members: () => memberTable(now), person: () => personView(all, now),
    enter: () => enterView(now), people: () => peopleView(), goals: () => goalsView(), zoom: () => zoomView(), education: () => educationView(), subjects: () => subjectsView(), records: () => recordsView(),
  };
  const zoomOpen = new Set((S.status.zoom || []).map((z) => z.name).filter((n) => !(S.config.aliases || {})[n] && !(S.config.zoomIgnored || []).includes(n))).size;
  app.replaceChildren(...[
    dashboardHeading(),
    stale ? h('p', { class: 'note' }, `The last update was ${shortDay(S.status.today)}. The nightly export has not supplied newer records yet.`) : null,
    S.readonly ? h('p', { class: 'note' }, 'You can look at this page here, but changes can\'t be saved from this view.') : null,
    h('nav', { class: 'bar', 'aria-label': 'Week and sections' },
      h('div', { class: 'bar-top' },
        h('div', { class: 'week' },
          h('button', { disabled: at === 0, 'aria-label': 'Week before', onclick: () => { S.week = weeks[at - 1]; render(); } }, '‹'),
          select({ id: 'week-pick', 'aria-label': 'Week', onchange: (e) => { S.week = e.target.value; render(); } },
            all.slice().reverse().map((r) => [r.week, `${shortDay(r.week)} to ${shortDay(r.weekEnd)}${r.complete ? '' : ' (so far)'}`]), S.week),
          h('button', { disabled: at === weeks.length - 1, 'aria-label': 'Week after', onclick: () => { S.week = weeks[at + 1]; render(); } }, '›')),
        S.config.units.length && ['summary', 'stats', 'activity', 'overview', 'members', 'enter'].includes(S.tab)
          ? select({ id: 'unit-pick', 'aria-label': 'Unit', onchange: (e) => { S.unit = e.target.value; render(); } }, [['all', 'Whole group'], ...S.config.units.map((u) => [u.id, u.name])], S.unit)
          : null),
      h('div', { class: 'tabs' }, TABS.filter(([id]) => MAIN.includes(id)).map(([id, label]) => h('button', { 'aria-current': S.tab === id ? 'page' : null, onclick: () => go(id) }, label)),
        select({ class: `more${MAIN.includes(S.tab) ? '' : ' on'}`, 'aria-label': 'More', onchange: (e) => { if (e.target.value) go(e.target.value); } },
          [['', 'More…'], ...TABS.filter(([id]) => !MAIN.includes(id)).map(([id, label]) => [id, id === 'zoom' && zoomOpen ? `${label} (${zoomOpen})` : label])], MAIN.includes(S.tab) ? '' : S.tab))),
    views[S.tab](),
  ].flat(Infinity).filter(Boolean));
  for (const fn of after) fn(); updateShell();
}

function fail(message) { S.error = message; render(); }

let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => {
 if (S.status && !['INPUT','SELECT'].includes(document.activeElement?.tagName)) render();
}, 200); });
