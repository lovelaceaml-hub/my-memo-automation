'use strict';

// The nightly My Memo records: attendance, Sabbath School, the festival, education goals, offline
// education and update notices, all in one local file. Only what the pages show, without life
// numbers or tithe columns.

const clip = (s, n = 120) => String(s == null ? '' : s).slice(0, n);
const num = (v) => (Number.isFinite(+v) ? +v : 0);

const eduMember = (m) => ({ name: clip(m.name, 80), course: clip(m.course, 40), stage: clip(m.stage, 12), current: clip(m.current, 8) || null, previous: clip(m.previous, 8) || null });
const festivalCell = (c) => ({ time: num(c && c.time), score: num(c && c.score) });

// Puts one job's result into the record. `newUpdates` holds notices not seen before (none on the
// first read, which only sets the starting point).
function applyRecord(all, kind, job, data, at) {
  const out = { ...all };
  let newUpdates = [];
  if (kind === 'rec-attendance') {
    out.attendance = { ...(all.attendance || {}), [`${job.date}|${clip(job.serviceTime, 4)}`]: {
      at, date: job.date, service: clip(job.serviceLabel, 40), months: (data.months || []).map((x) => clip(x, 6)),
      members: (data.members || []).map((m) => ({ name: clip(m.name, 80), onsite: !!m.onsite, arrived: clip(m.arrived, 8), online: !!m.online, individual: /^select$/i.test(m.individual || '') ? '' : clip(m.individual, 60), months: (m.months || []).map(num) })),
    } };
  } else if (kind === 'rec-school') {
    out.school = { ...(all.school || {}), [job.date]: { at, members: (data.members || []).map((m) => ({ name: clip(m.name, 80), attended: !!m.attended })) } };
  } else if (kind === 'rec-festival') {
    out.festival = { at, title: clip(data.title), period: clip(data.period, 40), members: (data.members || []).map((m) => ({
      name: clip(m.name, 80), total: num(m.total), simple: festivalCell(m.simple), valid: festivalCell(m.valid), baptism: festivalCell(m.baptism),
      attendance: festivalCell(m.attendance), education: festivalCell(m.education), online: festivalCell(m.online),
    })) };
  } else if (kind === 'rec-updates') {
    const seen = all.updates || null;
    const updates = (data.updates || []).map((u) => ({ title: clip(u.title, 200), date: clip(u.date, 12) }));
    if (seen) newUpdates = updates.filter((u) => !seen.some((x) => x.title === u.title && x.date === u.date));
    const kept = [...updates, ...(seen || []).filter((x) => !updates.some((u) => u.title === x.title && u.date === x.date))];
    out.updates = kept.slice(0, 100);
  } else if (kind === 'rec-contacts') {
    out.contacts = { at, list: (data.contacts || []).slice(0, 80).map((c) => ({ date: clip(c.date, 10), listener: clip(c.listener, 100), status: clip(c.status, 20),
      sessions: (c.sessions || []).slice(0, 60).map((x) => ({ date: clip(x.date, 10), kind: clip(x.kind, 40), subjects: (x.subjects || []).slice(0, 12).map((t) => clip(t, 160)) })) })) };
  } else if (kind === 'rec-offline') {
    const months = {};
    for (const [m, rows] of Object.entries(data.months || {})) {
      months[clip(m, 8)] = (rows || []).map((r) => ({ date: clip(r.date, 20), subject: clip(r.subject, 240), completed: !!r.completed }));
    }
    out.offline = { ...(all.offline || {}), ...months };
  } else if (kind === 'edu-record') {
    out.goals = { ...(all.goals || {}), [job.date]: { at, participation: data.participation || null, completion: data.completion || null, months: data.months || [], members: (data.members || []).map(eduMember) } };
  }
  return { all: out, newUpdates };
}

// Who has not completed their memo on the Church Activity Record in the 7 days up to `date`.
function notCompleted(unitDays, date, addDays) {
  const missing = new Map();
  for (let back = 0; back < 7; back++) {
    const day = unitDays[addDays(date, -back)];
    for (const m of (day && day.members) || []) {
      if (!m.me && !m.completed) missing.set(m.name, (missing.get(m.name) || 0) + 1);
    }
  }
  return [...missing].map(([name, days]) => ({ name, days })).sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
}

module.exports = { applyRecord, notCompleted };
