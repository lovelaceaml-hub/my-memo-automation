'use strict';

// Turns a Note-to-Self like "memo yesterday door to door, online, service: set up chairs"
// into a Daily Activity Memo job. Pure: no clock, no files. Pass `today` in.

const A = require('../../extension/shared/activities.js');
const D = require('./dates.js');

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const DAYS = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };

const ONLINE_LABELS = {
  youtube: 'watched a video',
  reply: 'commented',
  like: 'liked',
  web: 'viewed web content',
  other: 'other online activity',
};

const pad = (n) => String(n).padStart(2, '0');

function isMemoMessage(text) {
  return /^\s*(?:my\s*)?memo\b/i.test(String(text || ''));
}

function takeDate(rest, today, out) {
  const s = rest.replace(/^\s*for\s+/i, '');
  let m;
  const set = (ymd, len) => {
    out.date = ymd;
    out.dateGiven = true;
    return s.slice(len);
  };
  if ((m = s.match(/^(today|tonight)\b/i))) return set(today, m[0].length);
  if ((m = s.match(/^yesterday\b/i))) return set(D.addDays(today, -1), m[0].length);
  // Whole day names only, so "friends" never reads as Friday.
  if ((m = s.match(/^(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)(day|nesday|sday|rsday|urday)?\b/i)) &&
      (!m[2] || /^(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/i.test(m[0]))) {
    const want = DAYS[m[1].toLowerCase()];
    const back = (D.weekday(today) - want + 7) % 7;
    return set(D.addDays(today, -back), m[0].length);
  }
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\b/))) return set(`${m[1]}-${pad(m[2])}-${pad(m[3])}`, m[0].length);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    return set(withYear(today, +m[1], +m[2], m[3]), m[0].length);
  }
  if ((m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2})\b/i)) && MONTHS[m[1].slice(0, 3).toLowerCase()] &&
      (m[1].length === 3 || /^(january|february|march|april|may|june|july|august|september|sept|october|november|december)$/i.test(m[1]))) {
    return set(withYear(today, MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]), m[0].length);
  }
  return rest;
}

function withYear(today, month, day, yearText) {
  let year = +today.slice(0, 4);
  if (yearText) year = yearText.length === 2 ? 2000 + +yearText : +yearText;
  let ymd = `${year}-${pad(month)}-${pad(day)}`;
  // "12/31" typed on January 2 means last December; a date a few days ahead is a mistake to report.
  if (!yearText && ymd > D.addDays(today, 180)) ymd = `${year - 1}-${pad(month)}-${pad(day)}`;
  return ymd;
}

// Segments that swallow the rest of the line as free text.
const TEXT_FIELDS = [
  { re: /^visit(?:ed|ing)?\s+(?:a\s+)?(?:non[\s-]?members?|non[\s-]?saints?|guests?)\s*[:\-]?\s*/i, put: (o, t) => { o.visit.nonmember = t; } },
  { re: /^visit(?:ed|ing)?\s+(?:a\s+)?(?:members?|saints?|brothers?|sisters?)\s*[:\-]?\s*/i, put: (o, t) => { o.visit.member = t; } },
  { re: /^(?:volunteer\s+)?(?:service|served|serving)\b\s*[:\-]?\s*/i, put: (o, t) => { o.service = t; } },
  { re: /^(?:notes?|others?|etc)\s*:\s*|^notes?\s+/i, put: (o, t) => { o.others = t; } },
  { re: /^(?:edu(?:cation)?\s+)?meeting\b\s*[:\-]?\s*/i, put: (o, t) => { o.edu.meeting = t || true; } },
  { re: /^other\s+edu(?:cation)?\s*:\s*/i, put: (o, t) => { o.edu.other = t || true; } },
];

function parseMessage(text, opts) {
  const today = opts.today;
  const prefer = opts.prefer || [];
  const raw = String(text || '');
  const head = raw.match(/^\s*(?:my\s*)?memo\b[\s:,\-]*/i);
  if (!head) return { isMemo: false };

  const out = {
    isMemo: true, command: null, text: raw.trim(), date: today, dateGiven: false,
    activities: [], online: null, visit: {}, edu: {}, service: null, others: null,
    complete: false, preaching: {}, unknown: [], ambiguous: [], errors: [], warnings: [],
  };

  let rest = raw.slice(head[0].length);
  const bare = A.norm(rest);
  if (!bare || bare === 'help') return { ...out, command: 'help' };
  if (/^(status|how am i doing)$/.test(bare)) return { ...out, command: 'status' };
  if (/^(cancel|stop|undo)$/.test(bare)) return { ...out, command: 'cancel' };
  // "memo videos" / "memo videos yesterday": the day's Online Mission videos, to comment on.
  if (/^(videos?|youtube)\b/.test(bare)) {
    takeDate(rest.replace(/^\s*(videos?|youtube)\b[\s,:\-]*/i, ''), today, out);
    return { ...out, command: 'videos' };
  }

  rest = takeDate(rest, today, out).replace(/^[\s,:;\-]+/, '');
  if (out.date > today) out.errors.push(`${D.label(out.date)} hasn't happened yet.`);

  const after = A.norm(rest);
  if (/^(skip|none|nothing|no memo|off)( today)?$/.test(after)) return { ...out, command: 'skip' };
  if (/^(videos?|youtube)$/.test(after)) return { ...out, command: 'videos' };
  if (!after && out.dateGiven) return { ...out, command: 'help' };

  for (const line of rest.split(/\n|;/)) {
    const commaSegs = line.split(',');
    for (let i = 0; i < commaSegs.length; i++) {
      const seg = commaSegs[i].trim();
      if (!seg) continue;
      const field = TEXT_FIELDS.find((f) => f.re.test(seg));
      if (field) {
        const text = [seg.replace(field.re, ''), ...commaSegs.slice(i + 1)].join(',').trim();
        field.put(out, text);
        break; // the rest of this line belongs to that field
      }
      for (const part of seg.split(/\s+(?:and|&|\+)\s+/i)) classify(part.trim(), out, prefer);
    }
  }

  finish(out);
  return out;
}

function classify(seg, out, prefer) {
  const n = A.norm(seg);
  if (!n) return;
  let m;

  if (/^(complete|completed|submit|submitted|report|done|finish|finished)$/.test(n)) { out.complete = true; return; }

  if ((m = n.match(/^(\d+)\s*(?:new\s+)?(un ?connected|not connected|unconnect\w*|no contacts?)(?:\s+(?:people|persons?))?$/)) ||
      (m = n.match(/^(un ?connected|not connected)\s*(\d+)$/))) {
    const count = +(m[1].match(/\d/) ? m[1] : m[2]);
    out.preaching.unconnected = (out.preaching.unconnected || 0) + count;
    return;
  }
  if ((m = n.match(/^(\d+)\s*(?:new\s+)?(connected|contacts?|connections?)(?:\s+(?:people|persons?))?$/)) ||
      (m = n.match(/^(connected|contacts?)\s*(\d+)$/))) {
    const count = +(m[1].match(/\d/) ? m[1] : m[2]);
    out.preaching.connected = (out.preaching.connected || 0) + count;
    return;
  }

  const onlineSub =
    /^(watched( an?)?( videos?)?|youtube|videos?)$/.test(n) ? 'youtube'
      : /^(liked?|likes)$/.test(n) ? 'like'
        : /^(commented|comments?)$/.test(n) ? 'reply'
          : /^((viewed |read )?(web|website)( content)?|readings?)$/.test(n) ? 'web'
            : /^other online$/.test(n) ? 'other' : null;
  if (onlineSub) {
    out.online = out.online || {};
    out.online[onlineSub] = true;
    return;
  }
  if (/^(online|online mission|om)$/.test(n)) {
    out.online = out.online || {};
    out.online.auto = true;
    return;
  }

  if (/^((sermon|preaching) )?(evaluation|eval)$/.test(n) && n !== 'eval') { out.edu.sermonEval = true; return; }
  if (n === 'lms') { out.edu.lms = true; return; }

  const r = A.match(seg, prefer);
  if (r.hit) out.activities.push(r.hit.cd);
  else if (r.candidates) out.ambiguous.push({ text: seg, options: r.candidates.map((c) => c.name) });
  else out.unknown.push(seg);
}

function finish(out) {
  if (out.online) out.activities.push(127);
  out.activities = [...new Set(out.activities)];

  const hasEdu = Object.keys(out.edu).length > 0;
  const hasCounts = Object.keys(out.preaching).length > 0;
  const hasVisit = Object.keys(out.visit).length > 0;
  const filled = out.activities.length || hasEdu || hasCounts || hasVisit || out.service || out.others;
  const anything = filled || out.complete;

  if (out.unknown.length) out.errors.push(`I don't know "${out.unknown.join('", "')}".`);
  for (const a of out.ambiguous) out.errors.push(`"${a.text}" could be ${a.options.join(' or ')}. Say which.`);
  if (out.activities.length > 3) {
    out.errors.push(`My Memo allows 3 activities a day, and this names ${out.activities.length}: ${out.activities.map(A.nameOf).join(', ')}.`);
  }
  if (!anything && !out.errors.length) out.errors.push("I didn't find anything to fill in.");

  // My Memo's own rules for Education activities (codes 200-299), checked here so the answer is instant.
  const eduActs = out.activities.filter(A.isEdu);
  if (eduActs.length && !hasEdu) {
    out.errors.push(`${A.nameOf(eduActs[0])} is an Education activity, so My Memo needs one education detail with it: ` +
      '"meeting: <what it was>", "sermon evaluation", "lms", or "other edu: <what you did>".');
  }
  if (out.edu.meeting === true) out.errors.push('Say what the education meeting was, like "meeting: Sabbath education".');
  if (out.edu.other === true) out.errors.push('Say what the other education was, like "other edu: taught Bro. Kim".');

  if (hasEdu && !out.activities.some(A.isEdu)) {
    out.warnings.push('Education details only save when an Education activity is also ticked (for example "evangelist education").');
  }
  if (out.complete && !filled) out.command = 'complete';
}

// Plain lines describing a parsed job, for confirmations.
function describe(job) {
  const lines = [];
  for (const cd of job.activities || []) {
    if (cd === 127 && job.online) {
      const subs = Object.keys(ONLINE_LABELS).filter((k) => job.online[k]);
      lines.push('Online Mission' + (subs.length ? ` (${subs.map((k) => ONLINE_LABELS[k]).join(', ')})` : ''));
    } else lines.push(A.nameOf(cd));
  }
  if (job.preaching && (job.preaching.connected || job.preaching.unconnected)) {
    const bits = [];
    if (job.preaching.unconnected) bits.push(`${job.preaching.unconnected} unconnected`);
    if (job.preaching.connected) bits.push(`${job.preaching.connected} connected`);
    lines.push('Preaching: ' + bits.join(', '));
  }
  if (job.visit && job.visit.member) lines.push('Visited member: ' + job.visit.member);
  if (job.visit && job.visit.nonmember) lines.push('Visited nonmember: ' + job.visit.nonmember);
  const e = job.edu || {};
  if (e.meeting) lines.push('Education meeting' + (e.meeting === true ? '' : ': ' + e.meeting));
  if (e.sermonEval) lines.push('Sermon preaching evaluation');
  if (e.lms) lines.push('LMS education');
  if (e.other) lines.push('Other education' + (e.other === true ? '' : ': ' + e.other));
  if (job.service) lines.push('Service: ' + job.service);
  if (job.others) lines.push('Note: ' + job.others);
  return lines;
}

const HELP = [
  'How to send your Daily Activity Memo (Note to Self):',
  '• memo door to door, online',
  '• memo yesterday street, 3 unconnected, 1 connected',
  '• memo online, service: set up chairs',
  '• memo complete  (submit today to your leader)',
  '• memo skip  (no memo today, no reminder)',
  '• memo status',
  '• memo videos  (today\'s Online Mission videos, to comment on)',
  'Put "service:", "note:" or "visited member ..." at the end.',
].join('\n');

module.exports = { parseMessage, describe, isMemoMessage, HELP, ONLINE_LABELS };
