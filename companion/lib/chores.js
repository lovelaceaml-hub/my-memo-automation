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

const MIN = 60 * 1000;
const P = '[My Memo]';
const REPLY = '(Reply "done" when it is entered, or "stop".)';

const CHORES = [
  { key: 'memo', every: 'day', at: '21:00', type: 'memo', label: 'Daily Activity Memo' },
  { key: 'autocomplete', every: 'day', at: '21:00', type: 'job', job: 'complete-check', label: 'Auto-complete the memo from 3 days ago' },
  { key: 'group', every: 'day', at: '21:00', type: 'job', job: 'group-record', label: "Record the group's preaching" },
  { key: 'edu', every: [5], at: '18:00', type: 'job', job: 'edu-status', label: 'Education status' },
  { key: 'worship', every: [2, 6], at: '21:00', type: 'remind', words: ['attendance', 'worship'], label: 'Worship attendance',
    text: (day) => `Enter worship attendance (All > Attendance Record) for ${day === 2 ? "tonight's Third Day service" : "today's Sabbath services"}.` },
  { key: 'sabbath-school', every: [6], at: '21:00', type: 'remind', words: ['sabbath', 'school'], label: 'Sabbath School attendance',
    text: () => "Enter today's Sabbath School attendance (All > Sabbath School Attendance Record)." },
  { key: 'activity-record', every: [6], at: '21:00', type: 'remind', words: ['activity', 'record', 'church'], label: 'Church Activity Record',
    text: () => 'Enter the Church Activity Record for the last 7 days, for everyone in your unit including you (All > Church Activity Record).' },
  { key: 'monthly', every: 'month:5', at: '09:00', type: 'remind', words: ['monthly', 'report'], label: 'Monthly Report',
    text: () => 'Complete the Monthly Report (All > Monthly Report).' },
  { key: 'mission', every: 'day', at: '07:00', type: 'mission', repeatMin: 360, label: 'Online Mission' },
];

const byKey = new Map(CHORES.map((c) => [c.key, c]));

function dueOn(chore, ymd) {
  if (chore.every === 'day') return true;
  if (typeof chore.every === 'string' && chore.every.startsWith('month:')) return +ymd.slice(8, 10) === +chore.every.slice(6);
  return chore.every.includes(D.weekday(ymd));
}

const minutesOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

const methods = {
  chores() { return this.d.chores; },

  // Called every minute from tick().
  async tickChores() {
    const today = this.today();
    const nowMin = D.minutesIn(this.config.timezone, this.now());
    const due = []; // reminders that come due together go out as one message
    for (const c of CHORES) {
      const id = `${today}:${c.key}`;
      if (dueOn(c, today) && nowMin >= minutesOf(c.at) && !this.chores()[id]) await this.openChore(c, today, due);
    }
    for (const [id, inst] of Object.entries(this.chores())) {
      if (inst.status !== 'open' && inst.status !== 'running') continue;
      const c = byKey.get(inst.key);
      if (!c) continue;
      if (this.choreFinished(c, inst)) { inst.status = 'done'; inst.doneAt = this.iso(); continue; }
      if (inst.status === 'running') continue; // its job reports back
      const every = (c.repeatMin || 30) * MIN;
      if (this.ms(inst.lastAt) >= every && !this.quiet()) await this.repeatChore(c, inst, id, due);
    }
    if (due.length === 1) await this.notify(due[0]);
    else if (due.length) {
      const body = due.map((t) => '• ' + t.replace(/^\[My Memo\] /, '').replace(/ \(Reply "done" when it is entered, or "stop"\.\)$/, '')).join('\n');
      await this.notify(`${P} Reminders:\n${body}\nReply "done" when entered (or "done attendance", "done sabbath"...), or "stop".`);
    }
    this.store.save();
  },

  choreFinished(c, inst) {
    if (c.type === 'memo') return this.memoInHand(inst.date);
    if (c.type === 'mission') { const m = this.d.missions[inst.date]; return !!(m && m.state === 'done'); }
    return false;
  },

  memoInHand(date) {
    const d = this.d;
    return !!(d.skipped[date] || d.filled[date] ||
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
      const om = m && m.state === 'done' ? 'Online Mission is done ✓.' : "Online Mission hasn't finished today.";
      text = `${P} No Daily Activity Memo for ${D.label(inst.date)} yet${again}. ${om}\nReply like: memo door to door, online\n(or "memo skip" for no memo that day, or "stop")`;
    } else if (c.type === 'mission') {
      const m = this.d.missions[inst.date];
      const why = !m ? "hasn't run" : m.state === 'waiting' ? 'is waiting for the screen to be unlocked'
        : m.state === 'started' ? "started but hasn't finished" : `stopped (${m.detail || 'no reason given'})`;
      if (!m || m.state === 'stopped') { try { this.launchMission(); } catch (e) { this.log('[mission] relaunch failed: ' + e.message); } }
      text = `${P} Today's Online Mission ${why}${again}. ${!m || m.state === 'stopped' ? "I've opened it again; keep the My Memo window visible until it finishes." : 'Unlock the Mac and keep the My Memo window visible.'} (Reply "stop" to stop these.)`;
    } else if (c.type === 'job' && inst.waiting === 'memo') {
      text = `${P} There's nothing on the Daily Activity Memo for ${D.label(inst.subject)} to complete${again}. Send what you did that day, like: memo ${+inst.subject.slice(5, 7)}/${+inst.subject.slice(8)} street 12. It gets completed right after. (Or "memo ${+inst.subject.slice(5, 7)}/${+inst.subject.slice(8)} skip", or "stop".)`;
    } else {
      text = `${P} ${c.text(D.weekday(inst.date))}${again} ${REPLY}`;
    }
    if (due) due.push(text);
    else await this.notify(text);
  },

  // ---- job chores ----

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
      // "3 days ago" counting today: the oldest day My Memo still lets a leader fill in.
      inst.subject = inst.subject || D.addDays(inst.date, -2);
      make(inst.subject, { completeOnly: true, complete: true, auto: true });
    } else if (c.job === 'group-record') {
      for (const back of [2, 1, 0]) make(D.addDays(inst.date, -back));
    } else {
      make(inst.date);
    }
    this.log(`[chore ${id}] ${retry ? 'retrying' : 'started'}: ${inst.jobIds.length} job(s)`);
  },

  // A chore job reported back (from jobResult).
  async choreJobResult(job, res) {
    const inst = this.chores()[job.chore];
    if (!inst) return;
    const c = byKey.get(inst.key);
    if (!res.ok) {
      inst.status = 'open';
      inst.detail = res.detail || res.reason || 'no answer';
      inst.lastAt = this.iso();
      await this.notify(`${P} ${c.label} for ${D.label(job.date)} didn't work: ${inst.detail}. I'll try again in 30 minutes. (Reply "stop" to stop.)`);
      return;
    }
    if (job.kind === 'complete-check') {
      if (res.state === 'empty') {
        inst.status = 'open';
        inst.waiting = 'memo';
        await this.remindChore(c, inst);
        return;
      }
      inst.status = 'done';
      inst.doneAt = this.iso();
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
    if (job.kind === 'edu-status') {
      inst.status = 'done';
      inst.doneAt = this.iso();
      await this.say(this.eduReport(res.data), false);
    }
  },

  // After Anthony fills in a day the auto-complete was waiting on, complete it.
  afterMemoSaved(date) {
    for (const [id, inst] of Object.entries(this.chores())) {
      if (inst.key === 'autocomplete' && inst.waiting === 'memo' && inst.subject === date && inst.status === 'open') {
        delete inst.waiting;
        this.startChoreJobs(byKey.get('autocomplete'), inst, id);
      }
    }
  },

  // ---- replies ----

  stopChores() {
    const open = Object.values(this.chores()).filter((i) => i.status === 'open' || i.status === 'running');
    open.forEach((i) => { i.status = 'stopped'; i.doneAt = this.iso(); });
    return open.length ? `Stopped: ${[...new Set(open.map((i) => byKey.get(i.key).label))].join(', ')}.` : 'No reminders were running.';
  },

  doneChores(about) {
    const words = String(about || '').toLowerCase().split(/\s+/).filter(Boolean);
    const open = Object.values(this.chores()).filter((i) => i.status === 'open' && (!words.length ||
      (byKey.get(i.key).words || [i.key]).some((w) => words.some((x) => w.startsWith(x) || x.startsWith(w)))));
    open.forEach((i) => { i.status = 'done'; i.doneAt = this.iso(); });
    return open.length ? `Marked done: ${[...new Set(open.map((i) => byKey.get(i.key).label))].join(', ')}. Thank you.`
      : words.length ? `Nothing open matches "${about}". Open now: ${this.openLabels() || 'nothing'}.` : 'Nothing was waiting.';
  },

  openLabels() {
    return [...new Set(Object.values(this.chores()).filter((i) => i.status === 'open').map((i) => byKey.get(i.key).label))].join(', ');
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

function installChores(Helper) {
  Object.assign(Helper.prototype, methods);
}

module.exports = { installChores, CHORES };
