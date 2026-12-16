'use strict';

// Scheduled chores: reminders and checks that repeat until they are done.
//
//  - A chore opens on its day and time. Reminders repeat every 30 minutes (the Online Mission
//    watch every 6 hours) until the thing is done, or Anthony replies "done" or "stop".
//    Quiet hours (config.quietHours, "23:31-06:30": the last repeat is at 11:30 PM) hold repeats.
//  - Job chores hand work to the Chrome extension (auto-complete a memo, record the group's
//    preaching, read education status). A failed job is retried and reported every 30 minutes.
//
// Days of the week: 0 Sunday ... 2 Tuesday, 5 Friday, 6 Saturday (the Sabbath).
// These methods are added to Helper (core.js); `this` is the Helper.

const D = require('./dates.js');
const { applyRecord, notCompleted } = require('./records.js');
const A = require('../../extension/shared/activities.js');

const MIN = 60 * 1000;
const P = '[My Memo]';
const REPLY = '(Reply "done" when it is entered, or "stop".)';

// Anthony's standing week (2026-10-18): what the nightly submit puts on a day's memo besides
// Online Mission and Street Preaching. Both education answers go under one education box, so
// education takes one of My Memo's 3 slots; Weekly Worship gets the third only on a day with no
// Street Preaching. config.routine (same shape) replaces it.
const ROUTINE = {
  eduCode: 204, // Education for Title/Position Holders: Anthony's education box
  meeting: { text: 'Group Education', days: [2, 3, 4, 6] }, // "Did you participate in an education meeting?"
  other: { text: 'WM Gathering', days: [1, 2, 3, 4, 5] }, // "Did you participate in other education activity?"
  worship: { code: 301, days: [2, 5, 6] }, // Weekly Worship
};

// The built-in schedule. Settings (the extension's Settings page) can switch each one on or off,
// archive it, and change its days, time, repeat and (for reminders) wording; Anthony can also add
// his own reminders. Stored overrides live in state.json under settings (see choreDefs below).
// every: 'day' | [weekdays] | 'month:N'.  repeatMin: 0 = remind once, no repeats.
const RECORD_KINDS = ['rec-contacts', 'rec-festival', 'rec-updates', 'rec-offline', 'edu-record', 'rec-dates', 'rec-school', 'rec-attendance'];

const DEFAULTS = [
  { key: 'autocomplete', type: 'job', job: 'complete-check', label: "Complete today's memo", every: 'day', at: '21:00', repeatMin: 30,
    about: "Fills today's memo and presses Completed, so it shows on the Church Activity Record that night (Anthony's choice, 2026-10-18): Online Mission, Street Preaching when My Memo shows preaching today, Education (Group Education Tue, Wed, Thu, Sat; WM Gathering Mon to Fri; sermon preaching evaluation on days you presented or evaluated) and Weekly Worship (Tue, Fri, Sat) when a slot is left. The 6 days before are checked too, through the Church Activity Record: preaching or an evaluation that shows up later is added. Only a day with nothing asks you to send it." },
  { key: 'memo', type: 'memo', label: 'Daily Activity Memo reminder', every: 'day', at: '21:00', repeatMin: 30,
    about: "Reminds you when nothing has been sent for that day's Daily Activity Memo. Stops as soon as you send it." },
  { key: 'group', type: 'job', job: 'group-record', label: "Record the group's preaching", every: 'day', at: '21:00', repeatMin: 30,
    about: "Saves every member's connected and unconnected count for the last 3 days from Our Group Activity (see Group preaching record)." },
  { key: 'evals', type: 'job', job: 'eval-record', label: 'Record preaching evaluations', every: 'day', at: '20:50', repeatMin: 30,
    about: "Saves the last month from Search for preaching evaluation (Presenter: the ones you received; Evaluator: the ones you gave), so the 9 PM memo ticks \"sermon preaching evaluation\" on those days (see Evaluation record)." },
  { key: 'unit-activity', type: 'job', job: 'unit-activity', label: "Record the unit's activities", every: 'day', at: '21:15', repeatMin: 30,
    about: "Saves what you and each member of your unit have on the Church Activity Record for the last 7 days (activities show once a memo is completed), so late entries are caught (see Unit activity record)." },
  { key: 'edu-subjects', type: 'job', job: 'edu-subjects', label: "Record members' education subjects", every: 'day', at: '21:20', repeatMin: 30,
    about: "Saves each member's E.A and P.A subjects with their dates from the Present Status of Education for All Members (see Education subjects)." },
  { key: 'records', type: 'job', job: 'records', label: 'Record attendance, festival and education', every: 'day', at: '21:30', repeatMin: 30,
    about: 'Saves attendance, Sabbath School, the festival scores, education goals and offline education, and texts you new update notices (see More records). It only reads: nothing is ticked or saved.' },
  { key: 'edu', type: 'job', job: 'edu-status', label: 'Education status report', every: [5], at: '18:00', repeatMin: 30,
    about: "Texts you the Present Status of Education for All Members: both rates and everyone's course, stage and marks." },
  { key: 'worship', type: 'remind', label: 'Worship attendance', every: [2, 6], at: '21:00', repeatMin: 30, words: ['attendance', 'worship'],
    text: 'Enter worship attendance (All > Attendance Record) for {service}.' },
  { key: 'sabbath-school', type: 'remind', label: 'Sabbath School attendance', every: [6], at: '21:00', repeatMin: 30, words: ['sabbath', 'school'],
    text: "Enter today's Sabbath School attendance (All > Sabbath School Attendance Record)." },
  { key: 'activity-record', type: 'remind', label: 'Church Activity Record', every: [6], at: '21:00', repeatMin: 30, words: ['activity', 'record', 'church'],
    text: 'Enter the Church Activity Record for the last 7 days, for everyone in your unit including you (All > Church Activity Record).' },
  { key: 'monthly', type: 'remind', label: 'Monthly Report', every: 'month:5', at: '09:00', repeatMin: 30, words: ['monthly', 'report'],
    text: 'Complete the Monthly Report (All > Monthly Report).' },
  { key: 'mission', type: 'mission', label: 'Online Mission watch', every: 'day', at: '07:00', repeatMin: 360,
    about: "If the 1 AM Online Mission hasn't finished by this time, opens it again and reminds you until it's done." },
];

// {service} in a reminder: which service that day is.
function fill(text, date) {
  const day = D.weekday(date);
  const service = day === 2 ? "tonight's Third Day service" : day === 6 ? "today's Sabbath services" : "today's service";
  return String(text).replace(/\{service\}/g, service).replace(/\{date\}/g, D.label(date));
}

// Words that "done <words>" can match, from a reminder's name.
const wordsOf = (label) => String(label).toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);

function dueOn(chore, ymd) {
  if (chore.every === 'day') return true;
  if (typeof chore.every === 'string' && chore.every.startsWith('month:')) return +ymd.slice(8, 10) === +chore.every.slice(6);
  return Array.isArray(chore.every) && chore.every.includes(D.weekday(ymd));
}

const minutesOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

const methods = {
  chores() { return this.d.chores; },

  // ---- settings ----

  settings() {
    const st = this.d.settings || (this.d.settings = {});
    st.chores = st.chores || {};
    st.custom = st.custom || [];
    return st;
  },

  // The schedule as it stands: built-ins with Anthony's changes, then his own reminders.
  choreDefs() {
    const st = this.settings();
    const builtins = DEFAULTS.map((d) => ({ enabled: true, archived: false, ...d, ...(st.chores[d.key] || {}), builtin: true }));
    const custom = st.custom.map((c) => ({ type: 'remind', enabled: true, archived: false, repeatMin: 30, ...c, words: wordsOf(c.label), builtin: false }));
    return [...builtins, ...custom];
  },

  choreDef(key) { return this.choreDefs().find((c) => c.key === key) || null; },
  labelOf(key) { return (this.choreDef(key) || { label: key }).label; },

  quietHours() { return this.settings().quietHours || this.config.quietHours; },
  defaultTools() { return this.settings().defaultTools || this.config.defaultTools || []; },

  publicSettings() {
    const q = /^(\d\d):(\d\d)-(\d\d:\d\d)$/.exec(this.quietHours() || '');
    const last = q ? minutesToHHMM(minutesOf(`${q[1]}:${q[2]}`) - 1) : null;
    return {
      chores: this.choreDefs().map(({ words, ...c }) => c),
      quiet: q ? { last, first: q[3] } : null,
      defaultTools: this.defaultTools(),
      tools: A.TOOLS.map((t) => t.name),
    };
  },

  // Saves what the Settings page sends. Everything is checked; anything wrong is refused whole.
  saveSettings(body) {
    const st = this.settings();
    const errors = [];
    const next = { chores: {}, custom: [] };
    const known = new Map(DEFAULTS.map((d) => [d.key, d]));
    for (const c of Array.isArray(body.chores) ? body.chores : []) {
      const bad = checkChore(c);
      if (bad) { errors.push(`${c.label || c.key || 'A reminder'}: ${bad}`); continue; }
      const common = { enabled: !!c.enabled, archived: !!c.archived, every: c.every, at: c.at, repeatMin: +c.repeatMin };
      if (known.has(c.key)) {
        // Only what differs from the built-in default is kept, so later default changes still arrive.
        const d = known.get(c.key);
        const base = { enabled: true, archived: false, every: d.every, at: d.at, repeatMin: d.repeatMin };
        const o = {};
        for (const [k, v] of Object.entries(common)) if (JSON.stringify(v) !== JSON.stringify(base[k])) o[k] = v;
        if (d.type === 'remind' && c.text && String(c.text).trim() !== d.text) o.text = String(c.text).trim();
        if (Object.keys(o).length) next.chores[c.key] = o;
      } else {
        const key = /^custom-\d+$/.test(c.key || '') ? c.key : `custom-${this.d.nextId++}`;
        next.custom.push({ key, label: String(c.label).trim(), text: String(c.text).trim(), ...common });
      }
    }
    let quietHours = st.quietHours;
    if (body.quiet) {
      const { last, first } = body.quiet;
      if (!TIME.test(last || '') || !TIME.test(first || '')) errors.push('Night-time: give both times as HH:MM.');
      else quietHours = `${minutesToHHMM(minutesOf(last) + 1)}-${first}`;
    }
    let defaultTools = st.defaultTools;
    if (Array.isArray(body.defaultTools)) {
      const names = body.defaultTools.filter((n) => A.tool(n));
      if (names.length !== body.defaultTools.length) errors.push('Default tools: one of them is not a My Memo tool.');
      else if (names.length > 3) errors.push('Default tools: My Memo takes at most 3.');
      else defaultTools = names.map((n) => A.tool(n).name);
    }
    if (errors.length) return { ok: false, errors };
    Object.assign(st, next, { quietHours, defaultTools });
    this.store.save();
    this.log('[settings] saved');
    return { ok: true, settings: this.publicSettings() };
  },

  // Called every minute from tick().
  async tickChores() {
    const today = this.today();
    if (!this.d.autoSubmit) {
      // Once, after the update: days that were waiting for a message get submitted by themselves.
      this.d.autoSubmit = this.iso();
      for (const [id, inst] of Object.entries(this.chores())) {
        if (inst.key === 'autocomplete' && inst.waiting === 'memo' && inst.status === 'open') {
          delete inst.waiting;
          this.startChoreJobs(this.choreDef('autocomplete'), inst, id);
        }
      }
    }
    const nowMin = D.minutesIn(this.config.timezone, this.now());
    const due = []; // reminders that come due together go out as one message
    for (const c of this.choreDefs()) {
      if (!c.enabled || c.archived) continue;
      const id = `${today}:${c.key}`;
      if (dueOn(c, today) && nowMin >= minutesOf(c.at) && !this.chores()[id]) await this.openChore(c, today, due);
    }
    for (const [id, inst] of Object.entries(this.chores())) {
      if (inst.status !== 'open' && inst.status !== 'running') continue;
      const c = this.choreDef(inst.key);
      if (!c || !c.enabled || c.archived) { inst.status = 'stopped'; inst.doneAt = this.iso(); continue; } // switched off in Settings
      if (this.choreFinished(c, inst)) { inst.status = 'done'; inst.doneAt = this.iso(); continue; }
      if (inst.status === 'running') continue; // its job reports back
      // The mission can only run on its own day: an old one left open nagged and reported red for weeks.
      if (c.type === 'mission' && inst.date < today) { inst.status = 'stopped'; inst.doneAt = this.iso(); continue; }
      if (!c.repeatMin) continue; // "remind once"
      if (this.ms(inst.lastAt) >= c.repeatMin * MIN && !this.quiet()) await this.repeatChore(c, inst, id, due);
    }
    if (due.length === 1) await this.notify(due[0]);
    else if (due.length) {
      const body = due.map((t) => '• ' + t.replace(/^\[My Memo\] /, '').replace(/ \(Reply "done" when it is entered, or "stop"\.\)$/, '')).join('\n');
      await this.notify(`${P} Reminders:\n${body}\nReply "done" when entered (or "done attendance", "done sabbath"...), or "stop".`);
    }
    this.store.save();
  },

  // The standing week's activities for a date (ROUTINE above, or config.routine).
  routineFor(date) {
    const r = this.config.routine || ROUTINE;
    const wd = D.weekday(date);
    const on = (x) => !!(x && Array.isArray(x.days) && x.days.includes(wd) && (x.text || x.code));
    const edu = {};
    if (on(r.meeting)) edu.meeting = r.meeting.text;
    if (on(r.other)) edu.other = r.other.text;
    return { eduCode: r.eduCode || null, edu: Object.keys(edu).length ? edu : null, worship: on(r.worship) ? r.worship.code : null };
  },

  // Was the day's Online Mission done? Its items count even when the final attendance save did
  // not go through (the cloud run did all 10 items on Oct 12-17 and then failed to save).
  onlineDone(date) {
    const m = this.d.missions[date];
    if (m && (m.state === 'saved' || m.state === 'done')) return true;
    return !!(this.history && this.history.all().some((r) => r.date === date));
  },

  choreFinished(c, inst) {
    if (c.type === 'memo') return this.memoInHand(inst.date);
    if (c.type === 'mission') { const m = this.d.missions[inst.date]; return !!(m && m.state === 'saved'); }
    return false;
  },

  memoInHand(date) {
    const d = this.d;
    return !!(d.skipped[date] || d.filled[date] ||
      d.jobs.some((j) => j.date === date && j.kind === 'complete-check' && j.result && j.result.completed) ||
      // Tonight's submit is filling it: an empty day still gets its own question from that job.
      d.jobs.some((j) => j.date === date && j.kind === 'complete-check' && j.auto && ['queued', 'working', 'waiting'].includes(j.status)) ||
      d.jobs.some((j) => j.date === date && (!j.kind || j.kind === 'memo') && ['queued', 'working', 'waiting', 'saved', 'completed'].includes(j.status)));
  },

  async openChore(c, today, due) {
    const id = `${today}:${c.key}`;
    const inst = { key: c.key, date: today, status: 'open', openedAt: this.iso(), lastAt: this.iso(), count: 0 };
    this.chores()[id] = inst;
    if (this.choreFinished(c, inst)) { inst.status = 'done'; inst.doneAt = this.iso(); return; }
    if (c.type === 'job') { this.startChoreJobs(c, inst, id); return; }
    await this.remindChore(c, inst, due);
  },

  async repeatChore(c, inst, id, due) {
    inst.lastAt = this.iso();
    if (c.type === 'job' && inst.waiting !== 'memo') {
      await this.notify(`${P} Still trying: ${c.label} for ${D.label(inst.subject || inst.date)} did not work (${inst.detail || 'no answer'}). I'm trying again now. (Reply "stop" to stop.)`);
      this.startChoreJobs(c, inst, id, true);
      return;
    }
    await this.remindChore(c, inst, due);
  },

  // Sends the reminder, or adds it to `due` so tickChores can send everything due as one message.
  async remindChore(c, inst, due) {
    inst.lastAt = this.iso();
    inst.count++;
    const again = inst.count > 1 ? ' (reminder)' : '';
    let text;
    if (c.type === 'memo') {
      const m = this.d.missions[inst.date];
      const om = m && m.state === 'saved' ? 'Online Mission is done ✓.' : "Online Mission hasn't finished today.";
      text = `${P} No Daily Activity Memo for ${D.label(inst.date)} yet${again}. ${om}\nReply like: memo door to door, online\n(or "memo skip" for no memo that day, or "stop")`;
    } else if (c.type === 'mission') {
      const m = this.d.missions[inst.date];
      const signedOut = !!this.d.notices[`${inst.date}:signed-out`] && (!m || m.state !== 'started');
      const why = !m ? (signedOut ? "hasn't run: Chrome was signed out of My Memo" : "hasn't run")
        : m.state === 'waiting' ? 'is waiting for the screen to be unlocked'
          : m.state === 'started' ? "started but hasn't finished"
            : m.state === 'done' ? 'finished its items but attendance was not saved'
              : `stopped (${m.detail || 'no reason given'})`;
      // Honest heartbeat: red until the day is saved, so Watchman and fleet-health see it by 7 AM.
      const beatWhy = !m ? (signedOut ? 'signed out of My Memo since the 1:00 AM launch' : 'not run yet')
        : m.state === 'waiting' ? 'waiting for the screen' : m.state === 'started' ? 'started, not finished'
          : m.state === 'done' ? 'items done, attendance not saved' : `stopped: ${m.detail || 'no reason given'}`;
      this.beat('mymemo-online-mission', false, `not saved at ${inst.count > 1 ? 'reminder' : '7 AM watch'}: ${beatWhy}`);
      const reopen = !m || m.state === 'stopped' || m.state === 'done';
      if (reopen) { try { this.launchMission(); } catch (e) { this.log('[mission] relaunch failed: ' + e.message); } }
      text = `${P} Today's Online Mission ${why}${again}. ${reopen ? "I've opened it again; keep the My Memo window visible until it finishes." : 'Unlock the Mac and keep the My Memo window visible.'} (Reply "stop" to stop these.)`;
    } else if (c.type === 'job' && inst.waiting === 'memo') {
      text = `${P} There's nothing on the Daily Activity Memo for ${D.label(inst.subject)} to complete${again}. Send what you did that day, like: memo ${+inst.subject.slice(5, 7)}/${+inst.subject.slice(8)} street 12. It gets completed right after. (Or "memo ${+inst.subject.slice(5, 7)}/${+inst.subject.slice(8)} skip", or "stop".)`;
    } else {
      text = `${P} ${fill(c.text, inst.date)}${inst.key === 'activity-record' ? this.notCompletedLine(inst.date) : ''}${again} ${REPLY}`;
    }
    if (due) due.push(text);
    else await this.notify(text);
  },

  // ---- job chores ----

  // A form to fill in and leave open for Anthony: the helper never presses Save on these.
  addFillJob(r, source) {
    const today = this.today();
    const id = `${today}:fill`;
    const inst = this.chores()[id] || (this.chores()[id] = { key: 'fill', date: today, status: 'running', openedAt: this.iso(), lastAt: this.iso(), count: 0, jobIds: [] });
    const school = r.command === 'school';
    const connected = r.command === 'connected';
    const extra = connected
      ? { kind: 'connect-new', connected: { ...r.connected, tools: this.defaultTools().map((name) => A.tool(name)).filter(Boolean).map((t) => t.cd) }, mapPath: '/write_new.wmc?CONNECTION=Y&OTHER_AREA=N&FESTIVAL_YN=&PREV=ACT' }
      : school
      ? { kind: 'school-fill', school: r.school, mapPath: `/worship/sabbathSchool_v2.wmc?YYYYMMDD=${r.date.replace(/-/g, '')}` }
      : { kind: 'eval-fill', evaluation: { ...r.evaluation, presenter: this.fullName(r.evaluation.presenter) }, mapPath: '/mobileEdu50SubjectWrite.wmc' };
    const job = { id: this.d.nextId++, chore: id, date: r.date, status: 'queued', createdAt: this.iso(), attempts: 0, source,
      text: r.text, activities: [], preaching: { records: [] }, ...extra };
    this.d.jobs.push(job);
    inst.jobIds.push(job.id);
    if (connected) return `Saving a Connected record for ${D.label(r.date)}: ${r.connected.listener}.`;
    return school ? `Filling in Sabbath School for ${D.label(r.date)}. I won't save it.` : `Filling in the evaluation for ${extra.evaluation.presenter}, subject ${extra.evaluation.code}. I won't save it.`;
  },

  // "rodrigo" becomes the full name when exactly one person in the unit record matches.
  fullName(typed) {
    const days = this.unitStore ? this.unitStore.read() : {};
    const latest = days[Object.keys(days).sort().pop()];
    const words = typed.toLowerCase().split(/\s+/);
    const found = ((latest && latest.members) || []).filter((m) => words.every((w) => m.name.toLowerCase().split(/\s+/).includes(w)));
    return found.length === 1 ? found[0].name : typed;
  },

  // For the Church Activity Record reminder: who still has memos to complete this week.
  notCompletedLine(date) {
    if (!this.unitStore) return '';
    const list = notCompleted(this.unitStore.read(), date, D.addDays);
    return list.length ? ` Not completed in the last 7 days: ${list.map((x) => `${x.name.split(' ')[0]} (${x.days})`).join(', ')}.` : '';
  },

  // Keep a copy of each My Memo page (opened and read only), to build new readers from.
  mapPages(pages) {
    const today = this.today();
    const id = `${today}:page-map`;
    const inst = this.chores()[id] || (this.chores()[id] = { key: 'page-map', date: today, status: 'running', openedAt: this.iso(), lastAt: this.iso(), count: 0, jobIds: [] });
    let added = 0;
    for (const p of pages) {
      if (!/^[a-z0-9-]{1,40}$/.test(p.name || '') || !/^\/[\w/.?=&-]{1,300}$/.test(p.path || '')) continue;
      const job = { id: this.d.nextId++, kind: 'page-map', chore: id, date: today, status: 'queued', createdAt: this.iso(), attempts: 0,
        source: 'chore', text: `Map ${p.name}`, activities: [], preaching: { records: [] }, mapName: p.name, mapPath: p.path };
      this.d.jobs.push(job);
      inst.jobIds.push(job.id);
      added++;
    }
    this.store.save();
    return added;
  },

  // Start a job chore now instead of at its time (counts as that day's run).
  runChoreNow(key) {
    const c = this.choreDef(key);
    if (!c || c.type !== 'job') return false;
    const today = this.today();
    const id = `${today}:${key}`;
    const inst = this.chores()[id] || (this.chores()[id] = { key, date: today, status: 'open', openedAt: this.iso(), lastAt: this.iso(), count: 0 });
    this.startChoreJobs(c, inst, id);
    this.store.save();
    return true;
  },

  startChoreJobs(c, inst, id, retry = false) {
    inst.status = 'running';
    inst.lastAt = this.iso();
    inst.jobIds = [];
    const make = (date, extra = {}) => {
      const job = {
        id: this.d.nextId++, kind: c.job, chore: id, date, status: 'queued', createdAt: this.iso(), attempts: 0,
        source: 'chore', text: `${c.label} ${date}`, activities: [], preaching: { records: [] }, ...extra,
      };
      this.d.jobs.push(job);
      inst.jobIds.push(job.id);
      return job;
    };
    if (c.job === 'complete-check') {
      // Today, completed the same night so the Church Activity Record shows it (Anthony, 2026-10-18).
      inst.subject = inst.subject || inst.date;
      // Submitted by itself: the day's Online Mission (when its items were done), Street Preaching
      // (when My Memo shows preaching that day) and the standing week's education and worship are
      // added first, then Completed.
      const auto = (date) => ({ completeOnly: true, complete: true, auto: true, autoStreet: true,
        routine: this.routineFor(date), online: this.onlineDone(date) ? { auto: true } : null,
        sermonEval: this.evalOn(date) });
      make(inst.subject, auto(inst.subject));
      // The 6 days before, the rest of the Church Activity Record's week: a missed night is caught
      // up quietly, and preaching entered after a day was completed is added to it then.
      for (let back = 6; back >= 1; back--) {
        const date = D.addDays(inst.date, -back);
        if (date !== inst.subject) make(date, { ...auto(date), catchUp: true });
      }
    } else if (c.job === 'group-record') {
      for (const back of [2, 1, 0]) make(D.addDays(inst.date, -back));
    } else if (c.job === 'unit-activity') {
      // The Church Activity Record's week: today and the 6 days before.
      for (let back = 6; back >= 0; back--) make(D.addDays(inst.date, -back));
    } else if (c.job === 'records') {
      make(inst.date, { kind: 'rec-contacts', mapPath: '/myActivity.wmc?CONNECTION=Y&PREV=ACT' });
      make(inst.date, { kind: 'rec-festival', mapPath: '/groupActivity.wmc' });
      make(inst.date, { kind: 'rec-updates', mapPath: '/pgUpdate/list.wmc' });
      make(inst.date, { kind: 'rec-offline', mapPath: '/eduOfflineSelfCheck.wmc' });
      make(inst.date, { kind: 'edu-record', mapPath: '/worship/saintEduStatus.wmc' });
      make(inst.date, { kind: 'rec-dates', mapPath: '/worship/worship.wmc' });
      // The last two Sabbaths, today included.
      const sabbath = D.addDays(inst.date, -D.weekday(inst.date) + (D.weekday(inst.date) === 6 ? 6 : -1));
      for (const day of [sabbath, D.addDays(sabbath, -7)]) make(day, { kind: 'rec-school', mapPath: `/worship/sabbathSchool_v2.wmc?YYYYMMDD=${day.replace(/-/g, '')}` });
    } else {
      make(inst.date);
    }
    this.log(`[chore ${id}] ${retry ? 'retrying' : 'started'}: ${inst.jobIds.length} job(s)`);
  },

  // A chore job reported back (from jobResult).
  async choreJobResult(job, res) {
    const inst = this.chores()[job.chore];
    if (!inst) return;
    const c = this.choreDef(inst.key) || { label: job.kind };
    if (job.kind === 'page-map') return; // a mapping aid: logged, never a text message
    if (job.kind === 'connect-new') {
      if (job.source === 'signal') await this.notify(`${P} ${res.ok ? res.detail : `The Connected record wasn't saved: ${res.detail || 'no answer'}`}`);
      return;
    }
    if (job.kind === 'school-fill' || job.kind === 'eval-fill') {
      const what = job.kind === 'school-fill' ? `Sabbath School for ${D.label(job.date)}` : `The evaluation for ${job.date ? D.label(job.date) : 'today'}`;
      const text = res.ok
        ? `${P} ${what} is filled in, not saved.\n${res.detail}\nCheck the My Memo tab in Chrome, then press Save yourself.`
        : `${P} ${what} wasn't filled in: ${res.detail || 'no answer'}. Nothing was saved.`;
      if (job.source === 'signal') await this.notify(text);
      return;
    }
    if (job.kind === 'complete-check' && job.catchUp) {
      // An older open day: completed if anything is on it (or already was), never a question.
      if (res.ok && res.completed) this.d.filled[job.date] = true;
      this.log(`[chore ${job.chore}] ${job.date} ${res.ok ? res.state || 'ok' : 'failed: ' + (res.detail || 'no answer')}`);
      const news = [(res.added || []).includes(102) && `Street Preaching (My Memo now shows ${res.preached} preaching that day)`,
        (res.added || []).includes('sermonEval') && 'sermon preaching evaluation'].filter(Boolean);
      if (res.ok && res.completed && news.length) {
        await this.notify(`${P} Added ${news.join(' and ')} to ${D.label(job.date)} and completed it:\n${(res.lines || []).map((l) => '• ' + l).join('\n')}`);
      } else if (!res.ok && !res.retry) {
        // Once a night, so a page change on My Memo's side doesn't send six messages.
        await this.once(`${inst.date}:catch-up-failed`, `${P} Checking ${D.label(job.date)} through the Church Activity Record didn't work: ${res.detail || 'no answer'}. I'll try again tomorrow night.`);
      } else if (res.ok && res.state === 'reported') {
        await this.once(`${job.date}:preaching-reported`, `${P} My Memo shows ${res.preached} preaching on ${D.label(job.date)}, but that day's memo has no preaching and your group's report for it is already in, so I can't add it. Ask your group leader if it needs fixing.`);
      }
      return;
    }
    if (RECORD_KINDS.includes(job.kind)) {
      const mine = () => this.d.jobs.filter((j) => inst.jobIds.includes(j.id));
      if (res.ok && res.data) {
        if (job.kind === 'rec-dates') {
          // The newest four services the page offers, each read from its own form.
          for (const s of (res.data.services || []).slice(0, 4)) {
            const nextJob = { id: this.d.nextId++, kind: 'rec-attendance', chore: job.chore, date: s.date, status: 'queued', createdAt: this.iso(), attempts: 0,
              source: 'chore', text: `${c.label} ${s.date}`, activities: [], preaching: { records: [] }, serviceTime: s.time, serviceLabel: s.label,
              mapPath: `/worship/write.wmc?YYYYMMDD=${s.date.replace(/-/g, '')}&TIME_ZONE_GB=${s.time}&LAST_TIME_ZONE_GB=${s.last}&TIME_ZONE_GB_LIST=${s.list}` };
            this.d.jobs.push(nextJob);
            inst.jobIds.push(nextJob.id);
          }
        } else if (this.recordsStore) {
          const { all, newUpdates } = applyRecord(this.recordsStore.read(), job.kind, job, res.data, this.iso());
          this.recordsStore.write(all);
          if (newUpdates.length) await this.notify(`${P} New in My Memo:\n${newUpdates.map((u) => `• ${u.title} (${u.date})`).join('\n')}`);
        }
        delete res.data; // the record holds it, so the job list stays small
      }
      if (!res.ok) {
        inst.detail = res.detail || res.reason || 'no answer';
        await this.once(`${inst.date}:records-failed`, `${P} ${c.label} didn't fully work: ${inst.detail}. I'll try again in 30 minutes. (Reply "stop" to stop.)`);
      }
      if (mine().some((j) => ['queued', 'working', 'waiting'].includes(j.status))) return;
      if (mine().every((j) => j.status === 'saved')) { inst.status = 'done'; inst.doneAt = this.iso(); } else { inst.status = 'open'; inst.lastAt = this.iso(); }
      return;
    }
    if (job.kind === 'unit-activity') {
      // Seven days a night: a failure is told once a night and the whole week tried again later.
      if (res.ok && res.data) this.saveUnitDay(job.date, res.data);
      const mine = this.d.jobs.filter((j) => inst.jobIds.includes(j.id));
      if (!res.ok) {
        inst.detail = res.detail || res.reason || 'no answer';
        await this.once(`${inst.date}:unit-activity-failed`, `${P} ${c.label} for ${D.label(job.date)} didn't work: ${inst.detail}. I'll try again in 30 minutes. (Reply "stop" to stop.)`);
      }
      if (mine.some((j) => ['queued', 'working', 'waiting'].includes(j.status))) return;
      if (mine.every((j) => j.status === 'saved')) { inst.status = 'done'; inst.doneAt = this.iso(); } else { inst.status = 'open'; inst.lastAt = this.iso(); }
      return;
    }
    if (!res.ok) {
      inst.status = 'open';
      inst.detail = res.detail || res.reason || 'no answer';
      inst.lastAt = this.iso();
      await this.notify(`${P} ${c.label} for ${D.label(job.date)} didn't work: ${inst.detail}. I'll try again in 30 minutes. (Reply "stop" to stop.)`);
      return;
    }
    if (job.kind === 'complete-check') {
      if (res.state === 'closed') {
        // Nothing on it and My Memo no longer takes entries for that day.
        inst.status = 'done';
        inst.doneAt = this.iso();
        this.d.skipped[job.date] = true;
        await this.notify(`${P} ${D.label(job.date)} could not be submitted: My Memo has closed that day and nothing was on it. Ask your group leader if it needs entering.`);
        return;
      }
      if (res.state === 'empty') {
        inst.status = 'open';
        inst.waiting = 'memo';
        await this.remindChore(c, inst);
        return;
      }
      inst.status = 'done';
      inst.doneAt = this.iso();
      if (res.completed) this.d.filled[job.date] = true; // its memo reminder can stop
      if (res.completed && res.state !== 'already') {
        await this.notify(`${P} Auto-completed ${D.label(job.date)} (final report for that day):\n${(res.lines || []).map((l) => '• ' + l).join('\n')}`);
      }
      return;
    }
    if (job.kind === 'group-record') {
      if (res.data) this.saveGroupDay(job.date, res.data);
      const mine = this.d.jobs.filter((j) => inst.jobIds.includes(j.id));
      if (mine.every((j) => j.status === 'saved')) { inst.status = 'done'; inst.doneAt = this.iso(); }
      return;
    }
    if (job.kind === 'eval-record') {
      if (res.data) this.saveEvals(res.data.rows || []);
      inst.status = 'done';
      inst.doneAt = this.iso();
      return;
    }
    if (job.kind === 'edu-subjects') {
      inst.status = 'done';
      inst.doneAt = this.iso();
      return;
    }
    if (job.kind === 'edu-status') {
      inst.status = 'done';
      inst.doneAt = this.iso();
      if (this.eduStore && res.data) this.eduStore.write({ at: this.iso(), ...res.data });
      await this.say(this.eduReport(res.data), false);
    }
  },

  // After Anthony fills in a day the auto-complete was waiting on, complete it.
  afterMemoSaved(date) {
    for (const [id, inst] of Object.entries(this.chores())) {
      if (inst.key === 'autocomplete' && inst.waiting === 'memo' && inst.subject === date && inst.status === 'open') {
        delete inst.waiting;
        this.startChoreJobs(this.choreDef('autocomplete'), inst, id);
      }
    }
  },

  // ---- replies ----

  stopChores() {
    const open = Object.values(this.chores()).filter((i) => i.status === 'open' || i.status === 'running');
    open.forEach((i) => { i.status = 'stopped'; i.doneAt = this.iso(); });
    return open.length ? `Stopped: ${[...new Set(open.map((i) => this.labelOf(i.key)))].join(', ')}.` : 'No reminders were running.';
  },

  doneChores(about) {
    const words = String(about || '').toLowerCase().split(/\s+/).filter(Boolean);
    const open = Object.values(this.chores()).filter((i) => i.status === 'open' && (!words.length ||
      ((this.choreDef(i.key) || {}).words || [i.key]).some((w) => words.some((x) => w.startsWith(x) || x.startsWith(w)))));
    open.forEach((i) => { i.status = 'done'; i.doneAt = this.iso(); });
    return open.length ? `Marked done: ${[...new Set(open.map((i) => this.labelOf(i.key)))].join(', ')}. Thank you.`
      : words.length ? `Nothing open matches "${about}". Open now: ${this.openLabels() || 'nothing'}.` : 'Nothing was waiting.';
  },

  openLabels() {
    return [...new Set(Object.values(this.chores()).filter((i) => i.status === 'open').map((i) => this.labelOf(i.key)))].join(', ');
  },

  // ---- group preaching record and education status ----

  saveGroupDay(date, data) {
    if (!this.groupStore) return;
    const all = this.groupStore.read();
    all[date] = { at: this.iso(), group: data.group || null, members: (data.members || []).map((m) => ({
      name: String(m.name || '').slice(0, 80), connected: +m.connected || 0, unconnected: +m.unconnected || 0,
    })) };
    this.groupStore.write(all);
  },

  // One day of the Church Activity Record for Anthony's unit. Read again each night for a week, so
  // the newest read of a day replaces the one before.
  saveUnitDay(date, data) {
    if (!this.unitStore || !(data.members || []).length) return;
    const all = this.unitStore.read();
    all[date] = { at: this.iso(), unit: data.unit ? String(data.unit).slice(0, 60) : null, members: data.members.map((m) => ({
      name: String(m.name || '').slice(0, 80), me: !!m.me, completed: !!m.completed,
      activities: (m.activities || []).slice(0, 3).map((a) => ({ cd: Number.isInteger(a.cd) ? a.cd : null, name: String(a.name || '').slice(0, 80) })),
      // Bible studies under preaching (contact, kind, subjects) and the members this person educated.
      // Absent (not empty) when the memo was not read, so an older record is not wiped.
      ...(Array.isArray(m.studies) ? { studies: m.studies.slice(0, 20).map((x) => ({ contact: String(x.contact || '').slice(0, 80), kind: String(x.kind || '').slice(0, 60),
        subjects: (x.subjects || []).slice(0, 12).map((t) => String(t).slice(0, 160)) })) } : {}),
      ...(Array.isArray(m.educated) ? { educated: m.educated.slice(0, 20).map((x) => ({ name: String(x.name || '').slice(0, 80),
        subjects: (x.subjects || []).slice(0, 12).map((t) => String(t).slice(0, 160)) })) } : {}),
    })) };
    this.unitStore.write(all);
  },

  // Sermon evaluations: My Memo shows only the last month, so every row seen is kept.
  saveEvals(rows) {
    if (!this.evalStore) return;
    const all = this.evalStore.read();
    const list = Array.isArray(all.rows) ? all.rows : [];
    const key = (x) => [x.date, x.role, x.presenter, x.evaluator, x.subject].join('|');
    const seen = new Set(list.map(key));
    for (const x of rows) {
      if (!/^\d{4}-\d\d-\d\d$/.test(x.date || '') || !['presenter', 'evaluator'].includes(x.role)) continue;
      const row = { date: x.date, role: x.role };
      for (const f of ['presenter', 'evaluator', 'subject']) row[f] = String(x[f] || '').slice(0, 120);
      if (!seen.has(key(row))) { seen.add(key(row)); list.push(row); }
    }
    list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    this.evalStore.write({ at: this.iso(), rows: list });
  },

  // Did Anthony present or evaluate a sermon that day?
  evalOn(date) {
    if (!this.evalStore) return false;
    const rows = this.evalStore.read().rows || [];
    return rows.some((x) => x.date === date);
  },

  eduReport(data) {
    const sym = { full: '●', half: '◐', x: '✗' };
    const rate = (r) => `goal ${r.goal} · this month ${r.thisMonth} · last month ${r.lastMonth}`;
    const lines = [`${P} Education status for all members (${D.label(this.today())})`];
    if (data && data.participation) lines.push(`Education participation rate: ${rate(data.participation)}`);
    if (data && data.completion) lines.push(`Course completion rate: ${rate(data.completion)}`);
    const cur = (data && data.months && data.months[0]) || 'this month';
    const prev = (data && data.months && data.months[1]) || 'last month';
    lines.push('', `Name — Course, Stage — ${cur} / ${prev}`);
    for (const m of (data && data.members) || []) {
      lines.push(`${m.name} — ${m.course}${m.stage && m.stage !== '-' ? ', ' + m.stage : ''} — ${sym[m.current] || '–'} / ${sym[m.previous] || '–'}`);
    }
    lines.push('', '● completed · ◐ took part · ✗ did not take part');
    return lines.join('\n');
  },
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesToHHMM = (m) => { const x = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

function checkChore(c) {
  if (!c || typeof c !== 'object') return 'not readable';
  if (!TIME.test(c.at || '')) return 'the time must look like 21:00';
  const every = c.every;
  const okEvery = every === 'day' || (Array.isArray(every) && every.length && every.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) ||
    (typeof every === 'string' && /^month:([1-9]|[12]\d|3[01])$/.test(every));
  if (!okEvery) return 'pick at least one day';
  const r = +c.repeatMin;
  if (!(r === 0 || (Number.isInteger(r) && r >= 15 && r <= 1440))) return 'repeat must be off, or every 15 minutes to 24 hours';
  const isBuiltin = DEFAULTS.some((d) => d.key === c.key);
  if (!isBuiltin) {
    if (!String(c.label || '').trim() || String(c.label).length > 60) return 'give it a name (up to 60 letters)';
    if (!String(c.text || '').trim() || String(c.text).length > 400) return 'write the reminder message (up to 400 letters)';
  } else if (c.text != null && String(c.text).length > 400) return 'the message can be at most 400 letters';
  return null;
}

function installChores(Helper) {
  Object.assign(Helper.prototype, methods);
}

module.exports = { installChores, DEFAULTS, dueOn };
