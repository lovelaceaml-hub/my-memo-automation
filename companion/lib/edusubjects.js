'use strict';

// The education subject record: for each member, the E.A and P.A subjects with the dates they
// listened and were evaluated. The extension sends one member at a time; the first member of a new
// run clears the last run, so people who left the list do not linger.

const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const date = (s) => (/^\d{4}-\d\d-\d\d$/.test(s || '') ? s : null);

function subject(r) {
  return {
    code: clip(r.code, 12),
    name: clip(r.name, 160),
    listenedBefore: date(r.listenedBefore),
    listenedAfter: date(r.listenedAfter),
    evaluated: r.evaluated === 'yes' ? 'yes' : date(r.evaluated),
    canEvaluate: r.canEvaluate !== false,
  };
}

function addEduMember(all, m, at) {
  const out = all && all.run === m.run ? { ...all } : { run: m.run, startedAt: at, members: [] };
  const member = {
    name: clip(m.name, 80), course: clip(m.course, 40), stage: clip(m.stage, 12), dept: clip(m.dept, 40),
    gender: clip(m.gender, 2), group: clip(m.group, 40), unit: clip(m.unit, 12), enrolled: m.enrolled !== false, at,
    ea: (Array.isArray(m.ea) ? m.ea : []).map(subject),
    pa: (Array.isArray(m.pa) ? m.pa : []).map(subject),
  };
  // Two people can share a name, so a member is the same only with the same name, group and unit.
  const same = (x) => x.name === member.name && x.dept === member.dept && x.gender === member.gender && x.group === member.group && x.unit === member.unit;
  out.members = [...(out.members || []).filter((x) => !same(x)), member];
  out.at = at;
  return out;
}

module.exports = { addEduMember };
