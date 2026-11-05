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
  return /^\s*(?:my\s*)?memo\b/i.test(String(text || '')) || isReply(text);
}

// Replies to a reminder: "stop", "done", "done attendance" (with or without "memo" in front).
function isReply(text) {
  return /^\s*(stop|done)\b/i.test(String(text || ''));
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
  { re: /^tools?\s*[:\-]\s*/i, put: (o, t) => { o.toolsText = t; } },
  { re: /^(?:place|where|location|listener)\s*[:\-]\s*/i, put: (o, t) => { setPlace(o, t); } },
  { re: /^(?:with|team|partners?|team members?)\s*[:\-]?\s+/i, put: (o, t) => { o.partners = (o.partners || []).concat(t.split(/,|\s+and\s+|&/).map((x) => x.trim()).filter(Boolean)); } },
];

// Where the preaching happened ("at UNLV"): goes in the record's Listener box, the way Anthony
// fills it in by hand. A place named after a preaching type belongs to that type's record.
function setPlace(out, text) {
  const place = String(text || '').trim().replace(/\s+/g, ' ');
  if (!place) return;
  out.places = out.places || {};
  out.places[out.lastType || 'any'] = place;
}

// People preached to, for an Unconnected preaching record: "2 men 30s", "1 woman", "2m30",
// "1 college woman", "3 unconnected". Genders or ages left out are filled in later (core.js).
const GENDER = {
  m: 'M', man: 'M', men: 'M', male: 'M', males: 'M', guy: 'M', guys: 'M', boy: 'M', boys: 'M', brother: 'M', brothers: 'M', gentleman: 'M', gentlemen: 'M',
  f: 'F', woman: 'F', women: 'F', female: 'F', females: 'F', lady: 'F', ladies: 'F', girl: 'F', girls: 'F', sister: 'F', sisters: 'F',
};
const GROUP_PHRASES = [
  [/\b(high school|highschool|hs)\b/, 'HS'],
  [/\b(middle school|junior high|ms)\b/, 'MS'],
  [/\b(college|university|uni|uy)\b/, 'UY'],
  [/\b(young adults?|workers?|working|wy)\b/, 'WY'],
];
const PEOPLE_FILLER = new Set(['unconnected', 'un', 'people', 'person', 'persons', 'preached', 'listener', 'listeners', 'to',
  'student', 'students', 'adult', 'adults', 'in', 'their', 'years', 'old', 'yo', 'age', 'aged', 'new']);

function parsePeople(n) {
  // A plain number is a head count ("street 12"), unless it is an activity code like 101.
  if (/^\d+$/.test(n) && !(+n > 100 && A.match(n).hit)) return { count: +n, gender: null, age: null };
  let m = n.match(/^(\d+)\s*([mf])\s*(\d{2})s?$/);
  if (m) return { count: +m[1], gender: GENDER[m[2]], age: decade(m[3]) };
  m = n.match(/^(\d+)\s+(.+)$/);
  if (!m) return null;
  const g = { count: +m[1], gender: null, age: null };
  let rest = m[2];
  for (const [re, grp] of GROUP_PHRASES) if (re.test(rest)) { g.age = grp; rest = rest.replace(re, ' '); }
  let meaningful = !!g.age;
  for (const w of rest.split(/\s+/).filter(Boolean)) {
    const d = w.match(/^(\d{2})s?$/);
    if (d) { g.age = decade(d[1]); meaningful = true; continue; }
    // Age and gender run together, either order: "40m", "40sm", "m40", "f50s".
    const ag = w.match(/^(\d{2})s?([mf])$/) || w.match(/^([mf])(\d{2})s?$/);
    if (ag) {
      const [age, gen] = /\d/.test(ag[1]) ? [ag[1], ag[2]] : [ag[2], ag[1]];
      g.age = decade(age);
      g.gender = GENDER[gen];
      meaningful = true;
      continue;
    }
    if (/^teen(s|agers?)?$/.test(w)) { g.age = 'teen'; meaningful = true; continue; }
    if (GENDER[w]) { g.gender = GENDER[w]; meaningful = true; continue; }
    if (PEOPLE_FILLER.has(w)) { meaningful = true; continue; }
    return null; // some other word: not a people segment
  }
  return meaningful ? g : null;
}

// 34 -> "30", 75 -> "70" (the form's last row is 70s+), 15 -> "teen" (must be high or middle school).
function decade(d) {
  const n = Math.floor(+d / 10) * 10;
  if (n >= 70) return '70';
  if (n < 20) return 'teen';
  return String(n);
}

// A list of days in one message: every line that starts with a date begins a new day; lines
// without a date belong to the day above them; lines with the same date are joined.
// Returns one "memo ..." text per day, or null when the message is about a single day.
function splitDays(text, today) {
  const head = String(text || '').match(/^\s*(?:my\s*)?memo\b[\s:,\-]*/i);
  if (!head) return null;
  const lines = String(text).slice(head[0].length).split('\n').map((l) => l.trim()).filter(Boolean);
  const dateOf = (line) => {
    const probe = { dateGiven: false };
    const rest = takeDate(line, today, probe);
    return probe.dateGiven ? { date: probe.date, rest: rest.replace(/^[\s,:;\-]+/, '') } : null;
  };
  if (lines.filter(dateOf).length < 2) return null;
  const days = new Map();
  let current = null;
  for (const line of lines) {
    const d = dateOf(line);
    if (d) {
      current = d.date;
      if (!days.has(current)) days.set(current, []);
      if (d.rest) days.get(current).push(d.rest);
    } else if (current) days.get(current).push(line);
    else return null; // text before the first date: treat the message as one day
  }
  return [...days].map(([date, parts]) => `memo ${date} ${parts.join('\n')}`);
}

const CONNECTED_AGE = { m70: 19, m60: 1, m50: 2, m40: 3, m30: 4, m20: 5, f70: 20, f60: 6, f50: 7, f40: 8, f30: 9, f20: 10, my: 11, fy: 12, mu: 13, fu: 14, mh: 15, fh: 16, mm: 17, fm: 18 };
const CONNECTED_CLASS = { family: 110, work: 111, military: 112, campus: 113, school: 114, mall: 115, shopping: 115, public: 116, neighborhood: 117, other: 118 };
const CONNECTED_TYPE = { door: 101, street: 102, booth: 103, event: 104, acquaintance: 105 };

// Listener, age, classification, type, in that order, split by commas. The form takes one person.
function parseConnected(body, today, out) {
  const rest = takeDate(body, today, out).replace(/^[\s,:;\-]+/, '');
  if (out.date > today) out.errors.push(`${D.label(out.date)} hasn't happened yet.`);
  const parts = rest.split(',').map((x) => x.trim()).filter(Boolean);
  const how = 'Say the listener (not a real name), age, classification and type, like: connected UNLV friend, m40, campus, acquaintance.';
  if (parts.length < 4) { out.errors.push(how); return { ...out, command: 'connected', connected: null }; }
  const key = (s) => s.toLowerCase().replace(/s\+?$/, '').replace(/\s+/g, '');
  const firstWord = (s) => s.toLowerCase().split(/\s+/)[0];
  const age = CONNECTED_AGE[key(parts[1])];
  const klass = CONNECTED_CLASS[firstWord(parts[2])];
  const type = CONNECTED_TYPE[firstWord(parts[3])];
  if (parts[0].length < 4 || parts[0].length > 100) out.errors.push('The listener must be 4 to 100 letters, and never a real name.');
  if (!age) out.errors.push(`"${parts[1]}" isn't an age I know. Use m20 to m70, f20 to f70, my or fy (young adult), mu or fu (university), mh or fh (high school), mm or fm (middle school).`);
  if (!klass) out.errors.push(`"${parts[2]}" isn't a classification I know: ${Object.keys(CONNECTED_CLASS).join(', ')}.`);
  if (!type) out.errors.push(`"${parts[3]}" isn't a type I know: ${Object.keys(CONNECTED_TYPE).join(', ')}.`);
  return { ...out, command: 'connected', connected: { listener: parts[0], age, ageText: parts[1], klass, type, memo: parts.slice(4).join(', ').slice(0, 200) } };
}

const nameList = (s) => s.split(/,|\band\b/i).map((x) => x.trim()).filter(Boolean);

function parseSchool(body, today, out) {
  const rest = takeDate(body, today, out).replace(/^[\s,:;\-]+/, '');
  if (!out.dateGiven) out.date = D.addDays(today, -((D.weekday(today) + 1) % 7)); // the latest Sabbath
  if (out.date > today) out.errors.push(`${D.label(out.date)} hasn't happened yet.`);
  else if (D.weekday(out.date) !== 6) out.errors.push(`${D.label(out.date)} isn't a Sabbath.`);
  const words = rest.trim();
  let school = null;
  if (/^all$/i.test(words)) school = { mode: 'all', names: [] };
  else if (/^none$/i.test(words)) school = { mode: 'list', names: [] };
  else if (/^all\s+(but|except)\b/i.test(words)) school = { mode: 'allBut', names: nameList(words.replace(/^all\s+(but|except)\b/i, '')) };
  else if (words) school = { mode: 'list', names: nameList(words) };
  if (!school || (school.mode === 'allBut' && !school.names.length)) out.errors.push('Say who attended, like: school sat all but josh, or: school 10/31 anthony, rodrigo.');
  return { ...out, command: 'school', school };
}

// Voice, Attitude, Contents, Flow, Understanding, Emotivity: 1 to 5, each with an optional + or -.
function parseEval(body, today, out) {
  const rest = takeDate(body, today, out).replace(/^[\s,:;\-]+/, '');
  if (out.date > today) out.errors.push(`${D.label(out.date)} hasn't happened yet.`);
  const m = rest.match(/^(.+?)\s+(\d{1,2}-\d{1,2})\s+((?:[1-5][+-]?\s*){6})(?:\s*(.*))?$/s);
  if (!m) {
    out.errors.push('Say the presenter, subject and six scores (voice, attitude, contents, flow, understanding, emotivity), like: eval rodrigo 3-1 5 4 5 4+ 5 5 good flow.');
    return { ...out, command: 'eval', evaluation: null };
  }
  const scores = m[3].trim().split(/\s+/).map((s) => ({ n: s[0], pm: s[1] || '0' }));
  return { ...out, command: 'eval', evaluation: { presenter: m[1].trim(), code: m[2], scores, opinion: (m[4] || '').trim() } };
}

function parseMessage(text, opts) {
  const today = opts.today;
  const prefer = opts.prefer || [];
  let raw = String(text || '');
  if (isReply(raw)) raw = 'memo ' + raw.trim();
  const head = raw.match(/^\s*(?:my\s*)?memo\b[\s:,\-]*/i);
  if (!head) return { isMemo: false };

  const out = {
    isMemo: true, command: null, text: raw.trim(), date: today, dateGiven: false,
    activities: [], online: null, visit: {}, edu: {}, service: null, others: null,
    complete: false, preaching: { groups: [], connected: 0 }, unknown: [], ambiguous: [], errors: [], warnings: [],
  };

  let rest = raw.slice(head[0].length);
  const bare = A.norm(rest);
  if (!bare || bare === 'help') return { ...out, command: 'help' };
  if (/^(status|how am i doing)$/.test(bare)) return { ...out, command: 'status' };
  if (/^(cancel|undo)$/.test(bare)) return { ...out, command: 'cancel' };
  let rm;
  if ((rm = bare.match(/^(stop|done)\b\s*(.*)$/))) return { ...out, command: rm[1], about: rm[2] };
  // "memo videos" / "memo videos yesterday": the day's Online Mission videos, to comment on.
  if (/^(videos?|youtube)\b/.test(bare)) {
    takeDate(rest.replace(/^\s*(videos?|youtube)\b[\s,:\-]*/i, ''), today, out);
    return { ...out, command: 'videos' };
  }

  // "memo connected 10/20 UNLV friend, m40, campus, acquaintance": a Connected preaching record.
  if (/^connected\b[^,\n]*,/i.test(rest.trim())) return parseConnected(rest.trim().replace(/^connected\b[\s:\-]*/i, ''), today, out);
  // "memo school sat all but josh": fills in the Sabbath School form, without saving it.
  if (/^school\b/i.test(rest.trim())) return parseSchool(rest.trim().replace(/^school\b[\s,:\-]*/i, ''), today, out);
  // "memo eval rodrigo 3-1 5 4 5 4+ 5 5 good flow": fills in a preaching evaluation, without saving it.
  if (/^eval\b/i.test(rest.trim())) return parseEval(rest.trim().replace(/^eval\b[\s,:\-]*/i, ''), today, out);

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
  // "street 33 at UNLV", "at Walmart in Reno", "street @ UNLV": the place, then the rest.
  const at = seg.match(/^(.*?)(?:^|\s+)(?:at|@)\s+(.+)$/i);
  if (at && !/^\d+$/.test(at[2].trim())) {
    if (at[1].trim()) classify(at[1].trim(), out, prefer);
    setPlace(out, at[2]);
    return;
  }
  const n = A.norm(seg);
  if (!n) return;
  let m;

  if (/^(complete|completed|submit|submitted|report|done|finish|finished)$/.test(n)) { out.complete = true; return; }

  if ((m = n.match(/^(\d+)\s*(?:new\s+)?(connected|contacts?|connections?)(?:\s+(?:people|persons?))?$/)) ||
      (m = n.match(/^(connected|contacts?)\s*(\d+)$/))) {
    out.preaching.connected += +(m[1].match(/\d/) ? m[1] : m[2]);
    return;
  }
  if ((m = n.match(/^(un ?connected|not connected)\s*(\d+)$/))) {
    out.preaching.groups.push({ count: +m[2], gender: null, age: null, type: out.lastType || null });
    return;
  }
  const people = parsePeople(n);
  if (people) {
    out.preaching.groups.push({ ...people, type: out.lastType || null });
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

  // "street 2 men 30s 1 woman 50s" typed without commas: a preaching type, then people groups.
  const COUNT_START = /\s+(?=\d+\s+[a-z]|\d+[mf]\d)/i;
  const lead = seg.match(/^(\D+?)\s+(\d.*)$/);
  if (lead && A.match(lead[1], prefer).hit) {
    classify(lead[1], out, prefer);
    for (const part of lead[2].split(COUNT_START)) classify(part, out, prefer);
    return;
  }
  if (/^\d/.test(n) && COUNT_START.test(seg)) {
    for (const part of seg.split(COUNT_START)) classify(part, out, prefer);
    return;
  }

  const r = A.match(seg, prefer);
  if (r.hit) {
    out.activities.push(r.hit.cd);
    if (A.PREACH_TYPES.includes(r.hit.cd)) out.lastType = r.hit.cd; // people named after this go with it
  }
  else if (r.candidates) out.ambiguous.push({ text: seg, options: r.candidates.map((c) => c.name) });
  else out.unknown.push(seg);
}

function finish(out) {
  if (out.online) out.activities.push(127);
  out.activities = [...new Set(out.activities)];

  const hasEdu = Object.keys(out.edu).length > 0;
  buildRecords(out);
  delete out.lastType;
  const hasCounts = out.preaching.records.length > 0;
  const hasVisit = Object.keys(out.visit).length > 0;
  const filled = out.activities.length || hasEdu || hasCounts || hasVisit || out.service || out.others;
  const anything = filled || out.complete;

  // On a preaching message, a leftover name is a preaching team member ("street, 30 20m, skye").
  if (out.preaching.records.length && out.unknown.length) {
    const names = out.unknown.filter((u) => /^[a-z][a-z .'\-]{1,40}$/i.test(u));
    out.partners = (out.partners || []).concat(names);
    out.unknown = out.unknown.filter((u) => !names.includes(u));
  }
  if (out.partners && out.partners.length) {
    if (!out.preaching.records.length) out.errors.push('Team members only go on a preaching record, and this message has no people preached to.');
    if (out.partners.length > 2) out.errors.push(`My Memo has room for 2 more team members besides you, and this names ${out.partners.length}: ${out.partners.join(', ')}.`);
    for (const r of out.preaching.records) r.partners = out.partners.slice(0, 2);
  }
  delete out.partners;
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

// Turns the people groups into Unconnected preaching records, one per preaching type.
function buildRecords(out) {
  const p = out.preaching;
  p.records = [];
  if (p.connected) {
    out.errors.push('Connected contacts need a nickname and details, so please enter those in My Memo for now. ' +
      'The helper can record unconnected preaching (for example "street, 2 men 30s").');
  }
  let tools = null;
  if (out.toolsText != null) {
    tools = [];
    for (const name of out.toolsText.split(/,|\s+and\s+|&/).map((t) => t.trim()).filter(Boolean)) {
      const t = A.tool(name);
      if (t) tools.push(t.cd);
      else out.errors.push(`I don't know the preaching tool "${name}". Tools: ${A.TOOLS.map((x) => x.name).join(', ')}.`);
    }
    delete out.toolsText;
    if (tools.length > 3) out.errors.push(`My Memo takes at most 3 preaching tools, and this names ${tools.length}.`);
  }
  if (!p.groups.length) {
    if (tools) out.warnings.push('Tools only go on preaching records, and this message has no people preached to.');
    if (out.places) out.warnings.push('A place only goes on a preaching record, and this message has no people preached to.');
    delete out.places;
    delete p.groups;
    return;
  }
  const types = out.activities.filter((cd) => A.PREACH_TYPES.includes(cd));
  if (!types.length) {
    out.errors.push('Say how you preached (door to door, street, booth, event or acquaintance) so the preaching record has a type, ' +
      'like "memo street, 2 men 30s".');
  }
  for (const g of p.groups) {
    if (g.age === 'teen') out.errors.push('For people in their 10s, say "high school" or "middle school".');
    const type = g.type || types[0];
    if (!type) continue;
    let rec = p.records.find((r) => r.type === type);
    if (!rec) p.records.push((rec = { type, groups: [], tools }));
    rec.groups.push({ count: g.count, gender: g.gender, age: g.age });
  }
  const places = out.places || {};
  for (const r of p.records) r.place = places[r.type] || places.any || null;
  if (Object.keys(places).length && !p.records.length) out.warnings.push('A place only goes on a preaching record, and this message has no people preached to.');
  delete out.places;
  for (const r of p.records) {
    const total = r.groups.reduce((n, g) => n + g.count, 0);
    if (r.place && r.place.length > 100) out.errors.push('The place can be at most 100 characters.');
    if (total > 100) out.errors.push(`My Memo takes at most 100 people in one record, and this has ${total}.`);
  }
  delete p.groups;
}

const AGE_WORDS = { WY: 'young adult worker', UY: 'university student', HS: 'high school student', MS: 'middle school student' };

// "2 men 30s", "1 woman 50s", "1 young adult worker (man)".
function groupText(key, count) {
  const g = key[0];
  const age = key.slice(1);
  if (AGE_WORDS[age]) return `${count} ${AGE_WORDS[age]}${count === 1 ? '' : 's'} (${g === 'M' ? 'male' : 'female'})`;
  const who = g === 'M' ? (count === 1 ? 'man' : 'men') : (count === 1 ? 'woman' : 'women');
  return `${count} ${who} ${age === '70' ? '70s+' : age + 's'}`;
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
  for (const r of (job.preaching && job.preaching.records) || []) {
    const people = r.people ? Object.entries(r.people).map(([k, c]) => groupText(k, c)).join(', ')
      : r.groups.map((g) => `${g.count}${g.gender ? ' ' + g.gender : ''}${g.age ? ' ' + g.age : ''}`).join(', ');
    const tools = r.tools && r.tools.length ? ` · tools: ${r.tools.map((cd) => (A.TOOLS.find((t) => t.cd === cd) || {}).name).join(', ')}` : '';
    const where = (r.place ? ` at ${r.place}` : '') + (r.partners && r.partners.length ? ` with ${r.partners.join(' and ')}` : '');
    lines.push(`Unconnected preaching, ${A.nameOf(r.type)}${where}: ${people}${r.spread ? ' (genders/ages not given were spread across 20s-40s)' : ''}${tools}`);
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
  '• memo street, 2 men 30s, 1 woman 50s  (unconnected preaching)',
  '• memo street 12 at UNLV  (the place goes in the Listener box)',
  '• memo street, 30 20m, skye  (skye = preaching team member)',
  '• memo yesterday door to door, 3 people, tools: bible, brochure',
  '• Several days at once, one line each:  memo\n  9/1 street 12\n  9/2 acquaintance, 1 40m',
  '• memo online, service: set up chairs',
  '• memo complete  (submit today to your leader)',
  '• memo skip  (no memo today, no reminder)',
  '• memo status',
  '• stop  (stop the reminders)   • done  (mark reminders done; or "done attendance")',
  '• memo videos  (today\'s Online Mission videos, to comment on)',
  '• memo connected UNLV friend, m40, campus, acquaintance  (saves a Connected preaching record; never a real name)',
  '• memo school sat all but josh  (fills in Sabbath School; you press Save)',
  '• memo eval rodrigo 3-1 5 4 5 4+ 5 5 good flow  (voice, attitude, contents, flow, understanding, emotivity; you press Save)',
  'Put "service:", "note:" or "visited member ..." at the end.',
].join('\n');

module.exports = { parseMessage, splitDays, describe, isMemoMessage, isReply, HELP, ONLINE_LABELS, groupText };
