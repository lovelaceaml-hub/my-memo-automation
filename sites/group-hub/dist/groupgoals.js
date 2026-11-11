// Categories and goals for the group status: which numbers the group tracks, where each comes from,
// and what counts as on track. Anthony edits them on the status page; the page and the Sunday text
// both use this file, so they always agree. No Node or browser features: the page build inlines it.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GroupGoals = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const PRAYER_MINUTES = 5; // the same line the attendance sheet uses: 5 minutes or more counts

  const DEFAULT_CONFIG = {
    categories: [
      { id: 'preaching', name: 'Preaching', source: 'preaching', goalType: 'count', goal: 1, groupGoal: null, followUp: true, hidden: false, overrides: {} },
      { id: 'memos', name: 'Daily memos', source: 'memos', goalType: 'share', goal: 50, groupGoal: null, followUp: true, hidden: false, overrides: {} },
      { id: 'prayer', name: 'Prayer gatherings', source: 'prayer', goalType: 'share', goal: 50, groupGoal: null, followUp: true, hidden: false, overrides: {} },
      { id: 'evaluations', name: 'Sermon evaluations', source: 'evaluations', goalType: 'none', goal: null, groupGoal: null, followUp: false, hidden: false, overrides: {} },
    ],
    aliases: {}, // Zoom name -> member name
    zoomIgnored: [], // Zoom names that are not in this group
    addMembers: [],
    hiddenMembers: [],
    units: [], // { id, name, leader }
    people: {}, // member name -> { status: established, new or inactive; unit: a unit's id }
    entries: {}, // week -> category id -> member name -> number, for hand-entered categories
  };

  function normalize(config) {
    const c = config && typeof config === 'object' ? config : {};
    const copy = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    const out = { ...copy, ...c };
    if (!Array.isArray(out.categories)) out.categories = copy.categories;
    out.categories = out.categories.map((k) => ({ groupGoal: null, followUp: false, hidden: false, overrides: {}, goalType: 'none', goal: null, ...k }));
    if (!Array.isArray(out.units)) out.units = [];
    if (!out.people || typeof out.people !== 'object') out.people = {};
    return out;
  }

  const personInfo = (config, name) => ({ status: 'established', unit: null, ...(config.people || {})[name] });
  const statusRank = (status) => (status === 'inactive' ? 2 : status === 'new' ? 1 : 0); // lists run established, then new, then inactive

  const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const weekOf = (ymd) => addDays(ymd, -new Date(`${ymd}T12:00:00Z`).getUTCDay()); // the Sunday it starts on
  const has = (v) => v !== null && v !== undefined;

  // Each number source the page can offer. Activities come from the records, so a new one My Memo
  // starts reporting shows up by itself.
  function sources(status) {
    const acts = new Set();
    for (const d of (status && status.daily) || []) for (const a of d.acts || []) acts.add(a);
    return [
      { id: 'preaching', label: 'Preaching, connected and unconnected', days: false },
      { id: 'connected', label: 'Preaching, connected only', days: false },
      { id: 'unconnected', label: 'Preaching, unconnected only', days: false },
      { id: 'memos', label: 'Daily memos completed', days: true },
      { id: 'prayer', label: 'Prayer gatherings attended', days: true },
      { id: 'evaluations', label: 'Sermon evaluations', days: false },
      ...[...acts].sort().map((a) => ({ id: `activity:${a}`, label: `My Memo activity: ${a}`, days: true })),
      { id: 'manual', label: 'I enter it by hand', days: false },
    ];
  }

  // The day rows with Zoom names Anthony linked to a member counted in. Names the companion already
  // matched are not in status.zoom, so nothing is counted twice.
  function linkedDaily(status, config) {
    const aliases = config.aliases || {};
    const extra = new Map(); // "date|member" -> minutes
    for (const z of status.zoom || []) {
      const who = aliases[z.name];
      if (!who) continue;
      const key = `${z.date}|${who}`;
      extra.set(key, (extra.get(key) || 0) + z.minutes);
    }
    if (!extra.size) return status.daily || [];
    return (status.daily || []).map((d) => {
      const more = extra.get(`${d.date}|${d.name}`);
      if (!more || !has(d.prayerMinutes)) return d;
      const minutes = d.prayerMinutes + more;
      return { ...d, prayerMinutes: minutes, prayer: minutes >= PRAYER_MINUTES ? 'Attended' : 'Absent' };
    });
  }

  function weekValue(cat, name, week, days, status, config) {
    const known = (f) => days.filter((d) => has(d[f]));
    const total = (f) => known(f).reduce((n, d) => n + d[f], 0);
    const s = cat.source;
    if (s === 'preaching') return known('connected').length ? { value: total('connected') + total('unconnected') } : null;
    if (s === 'connected' || s === 'unconnected') return known(s).length ? { value: total(s) } : null;
    if (s === 'memos') {
      const k = known('memo');
      return k.length ? { value: k.filter((d) => d.memo === 'Completed').length, possible: k.length } : null;
    }
    if (s === 'prayer') {
      const k = known('prayer');
      return k.length ? { value: k.filter((d) => d.prayer === 'Attended').length, possible: k.length } : null;
    }
    if (s === 'evaluations') {
      if (!known('connected').length && !known('memo').length) return null;
      return { value: (status.evaluations || []).filter((e) => e.presenter === name && weekOf(e.date) === week).length };
    }
    if (s.startsWith('activity:')) {
      const act = s.slice('activity:'.length);
      const k = known('memo');
      return k.length ? { value: k.filter((d) => (d.acts || []).includes(act)).length, possible: k.length } : null;
    }
    if (s === 'manual') {
      const v = ((((config.entries || {})[week] || {})[cat.id]) || {})[name];
      return has(v) && v !== '' ? { value: +v } : null;
    }
    return null;
  }

  function targetFor(cat, name) {
    if (cat.goalType === 'none') return null;
    const o = (cat.overrides || {})[name];
    return has(o) && o !== '' ? +o : (has(cat.goal) && cat.goal !== '' ? +cat.goal : null);
  }

  // met, missed, behind (the week isn't over yet), none (no goal set) or blank (no record).
  function cellState(cat, got, target, complete) {
    if (!got) return 'blank';
    if (target === null) return 'none';
    const reached = cat.goalType === 'share' ? (got.possible ? (got.value / got.possible) * 100 >= target : null) : got.value >= target;
    if (reached === null) return 'blank';
    if (reached) return 'met';
    return complete ? 'missed' : 'behind';
  }

  function needsLine(cat, got, target) {
    if (cat.goalType === 'share') return `${cat.name} ${got.value} of ${got.possible} days`;
    return `${cat.name} ${got.value} of ${target}`;
  }

  // The totals for one set of members. Group goals only apply to the whole group, not to a unit.
  function totals(cats, members, complete, withGroupGoal) {
    return cats.map((cat) => {
      const cs = members.map((m) => m.cells[cat.id]).filter((c) => c.value !== null);
      const total = cs.reduce((n, c) => n + c.value, 0);
      const possible = cs.reduce((n, c) => n + (c.possible || 0), 0);
      const withGoal = cs.filter((c) => c.state !== 'none' && c.state !== 'blank');
      const groupGoal = withGroupGoal && has(cat.groupGoal) && cat.groupGoal !== '' ? +cat.groupGoal : null;
      let groupState = 'none';
      if (groupGoal !== null && cs.length) {
        const reached = cat.goalType === 'share' ? (possible ? (total / possible) * 100 >= groupGoal : false) : total >= groupGoal;
        groupState = reached ? 'met' : (complete ? 'missed' : 'behind');
      }
      return { cat, total, possible, counted: cs.length, withGoal: withGoal.length, atGoal: withGoal.filter((c) => c.state === 'met').length, groupGoal, groupState };
    });
  }

  // Everything one week shows: each member's cell per category, and the totals for the group and each
  // unit. Someone inactive keeps their numbers but isn't held to a goal, flagged or counted in a total.
  // Prayer counts only people who have joined a gathering at least once; the rest stay blank.
  function evaluate(status, rawConfig, week, today) {
    const config = normalize(rawConfig);
    const end = addDays(week, 6);
    const complete = end < today;
    const everyDay = linkedDaily(status, config);
    const joined = new Set(everyDay.filter((d) => d.prayer === 'Attended').map((d) => d.name));
    const daily = everyDay.filter((d) => d.date >= week && d.date <= end);
    const hidden = new Set(config.hiddenMembers || []);
    const roster = (status.roster || []).filter((m) => !hidden.has(m.name));
    const cats = config.categories.filter((c) => !c.hidden);
    const members = roster.map((m) => {
      const days = daily.filter((d) => d.name === m.name);
      const info = personInfo(config, m.name);
      const inactive = info.status === 'inactive';
      const cells = {};
      const followUp = [];
      for (const cat of cats) {
        const got = cat.source === 'prayer' && !joined.has(m.name) ? null : weekValue(cat, m.name, week, days, status, config);
        const target = targetFor(cat, m.name);
        const worked = cellState(cat, got, target, complete);
        const state = inactive && worked !== 'blank' ? 'none' : worked;
        cells[cat.id] = { value: got ? got.value : null, possible: got && has(got.possible) ? got.possible : null, target, state };
        if (cat.followUp && state === 'missed') followUp.push(needsLine(cat, got, target));
      }
      return { name: m.name, inMyMemo: m.inMyMemo, status: info.status, unit: info.unit, cells, followUp };
    }).sort((a, b) => statusRank(a.status) - statusRank(b.status));
    const active = members.filter((m) => m.status !== 'inactive');
    const groups = totals(cats, active, complete, true);
    const units = config.units.map((unit) => ({
      unit,
      members: members.filter((m) => m.unit === unit.id),
      groups: totals(cats, active.filter((m) => m.unit === unit.id), complete, false),
    }));
    return { week, weekEnd: end, complete, members, groups, units, cats };
  }

  function allWeeks(status, rawConfig) {
    const config = normalize(rawConfig);
    const weeks = new Set((status.daily || []).map((d) => weekOf(d.date)));
    for (const w of Object.keys(config.entries || {})) weeks.add(w);
    return [...weeks].sort();
  }

  // The Sunday text's lines, one per category that has a record that week.
  function summaryLines(result) {
    const lines = [];
    for (const g of result.groups) {
      if (!g.counted) continue;
      const amount = g.cat.goalType === 'share' || g.possible ? `${g.total} of ${g.possible}` : `${g.total}`;
      const bits = [];
      if (g.withGoal) bits.push(`${g.atGoal} of ${g.withGoal} members at goal`);
      if (g.groupGoal !== null) bits.push(`group goal ${g.groupGoal}${g.cat.goalType === 'share' ? '%' : ''}${g.groupState === 'met' ? ' reached' : ' missed'}`);
      lines.push(`${g.cat.name}: ${amount}${bits.length ? ` (${bits.join(', ')})` : ''}`);
    }
    return lines;
  }

  // The five numbers the status page and the Sunday text lead with, for one member and a date range.
  const METRICS = [
    { id: 'online', name: 'Online Mission' },
    { id: 'prayer', name: 'Prayer gatherings' },
    { id: 'preaching', name: 'Preaching' },
    { id: 'studied', name: 'Contacts who studied' },
    { id: 'evaluations', name: 'Evaluations' },
  ];
  function statsFor(status, config, name, from, to, everyDay) {
    const all = everyDay || linkedDaily(status, normalize(config));
    const days = all.filter((d) => d.name === name && d.date >= from && d.date <= to);
    const sum = (f) => days.reduce((n, d) => n + (d[f] || 0), 0);
    const memoDays = days.filter((d) => d.acts !== null && d.acts !== undefined);
    // Prayer counts only for people who have joined a gathering at least once.
    const joined = all.some((d) => d.name === name && d.prayer === 'Attended');
    const held = joined ? days.filter((d) => d.prayer !== null && d.prayer !== undefined) : [];
    const preached = days.some((d) => d.connected !== null && d.connected !== undefined);
    return {
      online: { value: memoDays.filter((d) => (d.acts || []).includes('Online Mission')).length, possible: memoDays.length, known: memoDays.length > 0 },
      prayer: { value: held.filter((d) => d.prayer === 'Attended').length, possible: held.length, known: held.length > 0 },
      preaching: { value: sum('connected') + sum('unconnected'), possible: 0, known: preached },
      studied: { value: sum('connected'), possible: 0, known: preached },
      evaluations: { value: (status.evaluations || []).filter((e) => e.presenter === name && e.date >= from && e.date <= to).length, possible: 0, known: true },
    };
  }
  function addUp(list, id) {
    return list.reduce((acc, x) => ({ value: acc.value + x[id].value, possible: acc.possible + (x[id].possible || 0), known: acc.known || x[id].known }), { value: 0, possible: 0, known: false });
  }

  return { METRICS, statsFor, addUp, PRAYER_MINUTES, DEFAULT_CONFIG, normalize, personInfo, statusRank, addDays, weekOf, sources, linkedDaily, targetFor, evaluate, allWeeks, summaryLines };
});
