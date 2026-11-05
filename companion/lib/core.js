'use strict';

// The companion's brain: turns messages into Daily Activity Memo jobs, hands them to the
// Chrome extension, and tells Anthony in Signal what happened. No timers or network here;
// server.js calls tick() on a timer and wires in the real sender, clock and Chrome launcher.

const D = require('./dates.js');
const A = require('../../extension/shared/activities.js');
const { countsText, ITEMS_PER_DAY } = require('../../extension/shared/mission-selectors.js');
const { parseMessage, splitDays, describe, groupText, HELP } = require('./parse.js');
const { installChores } = require('./chores.js');

const P = '[My Memo]';
const MIN = 60 * 1000;
const CLAIM_TIMEOUT = 6 * MIN;     // a job the extension took but never answered
const MAX_ATTEMPTS = 3;
const EXT_ASLEEP = 3 * MIN;        // no word from the extension for this long means Chrome is closed
const LAUNCH_AFTER = 1 * MIN;      // give a running Chrome a chance before opening one
const STUCK_AFTER = 15 * MIN;      // tell Anthony a memo is still waiting
const MISSION_JOB = 'mymemo-online-mission'; // heartbeat job: written only for a real outcome

// A day's Online Mission is finished only when attendance is saved ("saved"). "done" means the
// items are done but the save has not been seen yet.
const missionSaved = (m) => !!(m && m.state === 'saved');

// Why the extension could not enter the PIN by itself (extension/content/login.js).
const LOGIN_REASONS = {
  'pin-rejected': 'I entered the PIN from the Keychain but My Memo did not accept it, so I stopped trying.',
  'pin-unavailable': "I couldn't get the PIN from the Mac (Keychain or the helper).",
};

class Helper {
  constructor({ store, send, config, history = null, groupStore = null, evalStore = null, unitStore = null, eduStore = null, recordsStore = null, now = () => new Date(), random = Math.random,
    launchChrome = () => {}, launchMission = () => {}, beat = () => {}, cloudSync = null, log = () => {} }) {
    Object.assign(this, { store, send, config, history, groupStore, evalStore, unitStore, eduStore, recordsStore, now, random, launchChrome, launchMission, beat, cloudSync, log });
  }

  get d() { return this.store.data; }
  today() { return D.ymdIn(this.config.timezone, this.now()); }
  iso() { return this.now().toISOString(); }
  ms(iso) { return iso ? this.now() - new Date(iso) : Infinity; }

  // ---- messages ------------------------------------------------------------

  // source is 'signal' (a Note-to-Self) or 'panel' (typed into the My Memo page).
  // Returns the reply text (null when the message is not ours or was already handled).
  async handleMessage(text, source = 'signal', ts = null) {
    if (ts != null) {
      if (this.d.seen.includes(ts)) return null;
      this.d.seen.push(ts);
    }
    const days = splitDays(text, this.today());
    if (days) return this.handleDays(days, text, source);
    const r = parseMessage(text, { today: this.today(), prefer: (this.d.ext.majors || []).map((m) => m.cd) });
    if (!r.isMemo) { this.store.save(); return null; }

    let reply = null;
    let tellNow = true;
    if (r.command === 'help') reply = HELP;
    else if (r.command === 'status') reply = this.statusText();
    else if (r.command === 'cancel') reply = this.cancel();
    else if (r.command === 'videos') reply = this.videosText(r.dateGiven ? r.date : null);
    else if (r.command === 'stop') reply = this.stopChores();
    else if (r.command === 'done') reply = this.doneChores(r.about);
    else if (r.command === 'skip') {
      this.d.skipped[r.date] = true;
      reply = `No memo for ${D.label(r.date)}. I won't remind you about it.`;
    } else if (r.errors.length) {
      reply = `Nothing saved. ${r.errors.join(' ')}\nSend "memo help" for examples.`;
    } else if (r.command === 'school' || r.command === 'eval' || r.command === 'connected') {
      reply = this.addFillJob(r, source);
    } else {
      const job = this.addJob(r, source);
      reply = `Got it. Filling in ${D.label(job.date)}:\n` + (describe(job).map((l) => '• ' + l).join('\n') || '• Completed button');
      tellNow = false; // Signal hears once, after the save
    }
    this.store.save();
    this.log(`[message] ${source}: ${text.replace(/\n/g, ' / ')} -> ${reply ? reply.split('\n')[0] : 'job'}`);
    if (source === 'signal' && tellNow) await this.say(reply);
    return reply;
  }

  // Each Unconnected record gets exact boxes: {"M30": 2, "F50": 1}. Where Anthony left out a
  // gender or an age, each person goes to a random gender and a random 20s/30s/40s (his choice,
  // 2026-09-30), and the record says so. Tools default to config.defaultTools (Bible).
  preachingRecords(records) {
    const pick = (list) => list[Math.floor(this.random() * list.length) % list.length];
    const defaults = this.defaultTools().map((name) => A.tool(name)).filter(Boolean).map((t) => t.cd);
    return (records || []).map((r) => {
      const people = {};
      let spread = false;
      for (const g of r.groups) {
        for (let i = 0; i < g.count; i++) {
          if (!g.gender || !g.age) spread = true;
          const key = (g.gender || pick(['M', 'F'])) + (g.age || pick(['20', '30', '40']));
          people[key] = (people[key] || 0) + 1;
        }
      }
      return { type: r.type, people, spread, tools: r.tools || defaults, place: r.place || null };
    });
  }

  // Several days in one message: one job per day, one reply now, one summary when all are done.
  async handleDays(days, text, source) {
    const prefer = (this.d.ext.majors || []).map((m) => m.cd);
    const batch = `b${this.d.nextId}`;
    const started = [];
    const refused = [];
    for (const t of days) {
      const r = parseMessage(t, { today: this.today(), prefer });
      const why = r.command ? 'that line is not a memo entry' : r.errors.join(' ');
      if (why) refused.push(`${D.label(r.date)}: ${why}`);
      else {
        const job = this.addJob(r, source);
        job.batch = batch;
        started.push(job);
      }
    }
    this.store.save();
    const parts = [];
    if (started.length) {
      parts.push(`Got it: ${started.length} day${started.length > 1 ? 's' : ''} (${started.map((j) => D.label(j.date)).join('; ')}). ` +
        `I'll text you once they're all entered, in about ${Math.max(1, Math.ceil(started.length * 0.6))} minute${started.length > 1 ? 's' : ''}.`);
    }
    if (refused.length) {
      parts.push(`${started.length ? 'Not started' : 'Nothing saved'} for these; please send them again corrected:\n` + refused.map((x) => '• ' + x).join('\n'));
    }
    const reply = parts.join('\n\n');
    this.log(`[message] ${source}: ${days.length} days -> ${started.length} started, ${refused.length} refused`);
    if (source === 'signal') await this.say(reply);
    return reply;
  }

  // When the last job of a multi-day message finishes: one summary line per day.
  async finishBatch(job) {
    const jobs = this.d.jobs.filter((j) => j.batch === job.batch);
    if (jobs.some((j) => ['queued', 'working', 'waiting'].includes(j.status)) || job.source !== 'signal') return;
    const lines = jobs.map((j) => {
      const res = j.result || {};
      const recs = ((j.preaching && j.preaching.records) || []).map((r) => {
        const total = Object.values(r.people).reduce((a, b) => a + b, 0);
        const who = !r.spread && Object.keys(r.people).length <= 2 ? Object.entries(r.people).map(([k, c]) => groupText(k, c)).join(', ') : `${total} people`;
        return `${A.nameOf(r.type).replace(/ Preaching$/, '')} ${who}${r.place ? ' at ' + r.place : ''}`;
      }).join('; ');
      const what = recs || (j.activities || []).map(A.nameOf).join(', ');
      if (j.status === 'failed' || j.status === 'cancelled') return `✗ ${D.label(j.date)}: ${what}. ${res.detail || 'not saved'}`;
      const memo = res.partial ? `preaching entered; memo not changed (${res.memoProblem})` : res.completed ? 'memo Completed' : 'memo saved';
      return `✓ ${D.label(j.date)}: ${what}. ${memo}`;
    });
    const ok = jobs.filter((j) => j.status === 'saved' || j.status === 'completed').length;
    await this.answer(jobs[jobs.length - 1], `${P} ${ok} of ${jobs.length} days entered:\n${lines.join('\n')}`);
  }

  addJob(r, source) {
    const job = {
      id: this.d.nextId++,
      date: r.date,
      text: r.text,
      source,
      activities: r.activities,
      online: r.online,
      visit: r.visit,
      edu: r.edu,
      service: r.service,
      others: r.others,
      preaching: { records: this.preachingRecords(r.preaching.records) },
      complete: r.complete,
      completeOnly: r.command === 'complete',
      warnings: r.warnings,
      status: 'queued',
      createdAt: this.iso(),
      attempts: 0,
    };
    delete this.d.skipped[job.date];
    this.d.jobs.push(job);
    return job;
  }

  cancel() {
    const open = this.d.jobs.filter((j) => j.status === 'queued' || j.status === 'waiting');
    open.forEach((j) => { j.status = 'cancelled'; j.finishedAt = this.iso(); });
    return open.length ? `Cancelled ${open.length} memo${open.length > 1 ? 's' : ''} that had not been filled in yet.`
      : 'Nothing was waiting to be filled in.';
  }

  // ---- the Chrome extension ------------------------------------------------

  // The extension asks for work. Returns a job (with Online Mission details resolved) or null.
  claimNext() {
    const job = this.d.jobs.find((j) => j.status === 'queued' || (j.status === 'waiting' && this.d.ext.signedIn));
    if (!job) return null;
    job.status = 'working';
    job.claimedAt = this.iso();
    job.attempts++;
    this.store.save();
    return { ...job, online: job.online ? this.resolveOnline(job) : null };
  }

  // "online" alone means: tick what the autopilot actually did that day. "Did you click Like"
  // follows real YouTube Likes only (the cloud run never Likes).
  resolveOnline(job) {
    const o = { ...job.online };
    if (o.auto) {
      const m = this.d.missions[job.date];
      let did = m && (m.state === 'saved' || m.state === 'done') && m.counts;
      const items = !did && this.history ? this.history.all().filter((r) => r.date === job.date) : [];
      if (items.length) {
        // The mission's own counts are missing (a stopped run): count the items it recorded.
        did = { videos: items.filter((r) => r.kind === 'video').length, readings: items.filter((r) => r.kind !== 'video').length,
          liked: items.filter((r) => /^(already )?liked$/i.test(r.result || '')).length };
      }
      if (did) Object.assign(o, { youtube: did.videos > 0, like: (did.liked || 0) > 0, web: did.readings > 0 });
      else Object.assign(o, { youtube: true, like: true, web: true });
    }
    delete o.auto;
    return o;
  }

  // Which preaching records of a job are saved, or had Save pressed. Kept here so a retry
  // never enters a record twice.
  jobProgress(id, record, state) {
    const job = this.d.jobs.find((j) => j.id === +id);
    if (!job || !Number.isInteger(record)) return false;
    job.progress = job.progress || {};
    if (state) job.progress[record] = state;
    else delete job.progress[record];
    this.store.save();
    return true;
  }

  async jobResult(id, res) {
    const job = this.d.jobs.find((j) => j.id === +id);
    if (!job) return false;
    job.finishedAt = this.iso();
    job.result = res;
    const day = D.label(job.date);

    if (job.chore) {
      job.status = res.ok ? 'saved' : res.retry ? 'waiting' : 'failed';
      if (res.retry && res.reason === 'signed-out') await this.signedOut('memo');
      else await this.choreJobResult(job, res);
      this.log(`[job ${job.id}] ${job.kind} ${job.status}${res.detail ? ': ' + res.detail : ''}`);
      this.store.save();
      return true;
    }
    if (res.ok) this.afterMemoSaved(job.date);

    if (job.batch) {
      job.status = res.ok ? (res.completed ? 'completed' : 'saved') : res.retry ? 'waiting' : 'failed';
      if (res.retry && res.reason === 'signed-out') await this.signedOut('memo');
      this.log(`[job ${job.id}] ${job.status}${res.detail ? ': ' + res.detail : ''}`);
      this.store.save();
      await this.finishBatch(job);
      return true;
    }
    if (res.ok) {
      job.status = res.completed ? 'completed' : 'saved';
      // Preaching records first (what was entered on the Activity page), then the memo as My Memo kept it.
      const records = describe({ activities: [], preaching: job.preaching });
      const memo = res.lines && res.lines.length ? res.lines : describe({ ...job, preaching: null });
      const lines = [...records, ...memo].map((l) => '• ' + l);
      const how = res.partial ? `preaching entered, but the memo was not changed: ${res.memoProblem}`
        : res.completed ? 'saved and marked Completed (the final report for that day; it is now locked)' : 'saved (temporary save)';
      const text = [`${P} ${day} ${how}:`, ...lines];
      if (!res.completed && !res.partial) text.push('Reply "memo complete" to mark it Completed (final and locked), or send corrections the same way.');
      if (job.warnings && job.warnings.length) text.push('Note: ' + job.warnings.join(' '));
      if (job.source === 'signal') await this.answer(job, text.join('\n'));
    } else if (res.retry) {
      job.status = 'waiting';
      if (res.reason === 'signed-out') await this.signedOut('memo');
    } else {
      job.status = 'failed';
      if (job.source === 'signal') await this.answer(job, `${P} I couldn't save ${day}. ${res.detail || res.reason || 'Something went wrong.'}`);
    }
    this.log(`[job ${job.id}] ${job.status}${res.detail ? ': ' + res.detail : ''}`);
    this.store.save();
    return true;
  }

  async event(e) {
    const ext = this.d.ext;
    if (e.type === 'heartbeat') {
      ext.lastSeen = this.iso();
      if (typeof e.signedIn === 'boolean') ext.signedIn = e.signedIn;
      if (e.version) ext.version = e.version;
    } else if (e.type === 'majors' && Array.isArray(e.list)) {
      ext.majors = e.list.filter((m) => Number.isInteger(m.cd)).map((m) => ({ cd: m.cd, name: String(m.name || '') }));
    } else if (e.type === 'mission' && /^\d{4}-\d\d-\d\d$/.test(e.date)) {
      const prev = this.d.missions[e.date];
      // "saved" is final for the day; "done" is not overwritten by a later start or wait.
      const keep = missionSaved(prev) || (prev && prev.state === 'done' && (e.state === 'waiting' || e.state === 'started'));
      if (!keep) {
        const counts = e.counts || (e.state === 'saved' && prev && prev.counts) || null;
        this.d.missions[e.date] = { state: e.state, counts, detail: e.detail || null, at: this.iso() };
        if (e.runner) this.d.missions[e.date].runner = e.runner;
      }
      if (e.state === 'saved' && !keep) {
        const m = this.d.missions[e.date];
        this.beat(MISSION_JOB, true, `${ITEMS_PER_DAY} of ${ITEMS_PER_DAY} saved (${countsText(m.counts)}${m.runner === 'cloud' ? ', cloud' : ''})`);
      }
      if (e.state === 'stopped' && !keep) {
        this.beat(MISSION_JOB, false, `stopped: ${e.detail || 'no reason given'}`);
        await this.once(`${e.date}:mission-stopped`,
          `${P} The Online Mission stopped: ${e.detail || 'something did not finish'}. Open My Memo and press "Run all items" to finish it.`);
      }
    } else if (e.type === 'signedOut') {
      ext.signedIn = false;
      await this.signedOut(e.context || 'memo', e.loginReason);
    } else if (e.type === 'signedIn') {
      ext.signedIn = true;
    } else if (e.type === 'loginTrace') {
      // Step names from extension/content/login.js and the worker; letters, digits and dashes only.
      this.log(`[login] extension: ${String(e.step || '').replace(/[^a-z0-9:-]/gi, '').slice(0, 40)}`);
    } else if (e.type === 'missionItem' && this.history) {
      if (this.history.add(e.item || {})) this.log(`[history] ${e.item.date} ${e.item.kind} ${e.item.title}`);
    } else if (e.type === 'commented' && e.url) {
      if (e.commented) this.d.commented[e.url] = this.iso();
      else delete this.d.commented[e.url];
    } else if (e.type === 'memoFilled' && /^\d{4}-\d\d-\d\d$/.test(e.date)) {
      this.d.filled[e.date] = true; // filled on the site some other way, so no reminder
    }
    this.store.save();
  }

  async signedOut(context, loginReason) {
    const what = context === 'autorun' ? "start today's Online Mission" : 'fill in your memo';
    // Fixed wording only: never page text, errors or anything that could hold the PIN.
    const why = Object.hasOwn(LOGIN_REASONS, loginReason || '') ? LOGIN_REASONS[loginReason] + ' ' : '';
    await this.once(`${this.today()}:signed-out`,
      `${P} Chrome is signed out of My Memo, so I can't ${what}. ${why}Sign in to My Memo in Chrome and I'll carry on by myself.`);
  }

  // ---- timer ---------------------------------------------------------------

  async tick() {
    const d = this.d;

    // The cloud Online Mission run's record (GitHub mm-runs branch), before the 7 AM watch looks.
    if (this.cloudSync) {
      try { await this.cloudSync.maybeRun(this); } catch (e) { this.log('[cloudsync] ' + e.message); }
    }
    const extAsleep = this.ms(d.ext.lastSeen) > EXT_ASLEEP;

    // Morning: send whatever was held back overnight, as one message.
    if (d.held.length && !this.quiet()) {
      const held = d.held.splice(0);
      this.store.save();
      await this.say(held.map((h) => h.text).join('\n\n'), false);
    }

    for (const j of d.jobs) {
      if (j.status === 'working' && this.ms(j.claimedAt) > CLAIM_TIMEOUT) {
        const unsure = Object.values(j.progress || {}).includes('saving');
        if (unsure) {
          // Save was pressed on a preaching record and nobody heard back: never try again blindly.
          j.status = 'failed';
          j.finishedAt = this.iso();
          j.result = { ok: false, detail: 'Save was pressed on a preaching record but My Memo never answered, so I stopped. Please check Activity > History before sending it again.' };
          if (j.batch) await this.finishBatch(j);
          else if (j.source === 'signal') await this.notify(`${P} ${D.label(j.date)}: ${j.result.detail}`);
        } else if (j.attempts >= MAX_ATTEMPTS) {
          j.status = 'failed';
          j.finishedAt = this.iso();
          j.result = { ok: false, detail: `tried ${MAX_ATTEMPTS} times without an answer from My Memo` };
          if (j.batch) await this.finishBatch(j);
          else if (j.source === 'signal') await this.notify(`${P} I tried ${MAX_ATTEMPTS} times and couldn't save ${D.label(j.date)}. Please check My Memo.`);
        } else j.status = 'queued';
      }
      const waiting = j.status === 'queued' || j.status === 'waiting';
      if (waiting && extAsleep && this.ms(j.createdAt) > LAUNCH_AFTER && !j.launchedAt) {
        j.launchedAt = this.iso();
        this.log(`[job ${j.id}] Chrome looks closed; opening it`);
        try { this.launchChrome(); } catch (e) { this.log('[chrome] could not open: ' + e.message); }
      }
      const firstOfBatch = !j.batch || d.jobs.find((x) => x.batch === j.batch && ['queued', 'waiting'].includes(x.status)) === j;
      if (waiting && firstOfBatch && this.ms(j.createdAt) > STUCK_AFTER && !j.stuckNoticeAt && j.source === 'signal' && !j.chore) {
        j.stuckNoticeAt = this.iso();
        const why = j.status === 'waiting' || d.ext.signedIn === false ? 'Chrome is signed out of My Memo'
          : extAsleep ? "Chrome with the My Memo Helper isn't running" : 'My Memo has not answered yet';
        await this.notify(`${P} Your memo for ${D.label(j.date)} is still waiting: ${why}. It will go through by itself once that's fixed.`);
      }
    }

    await this.tickChores(); // the 9 PM memo reminder and every other scheduled chore
    this.store.save();
  }

  // ---- status --------------------------------------------------------------

  statusText() {
    const today = this.today();
    const m = this.d.missions[today];
    const mission = !m ? 'not run yet'
      : missionSaved(m) ? `saved ✓ (${countsText(m.counts)}${m.runner === 'cloud' ? ', cloud' : ''})`
        : m.state === 'done' ? `items done (${countsText(m.counts)}), attendance not saved yet`
          : `${m.state}${m.detail ? ': ' + m.detail : ''}`;
    const job = [...this.d.jobs].reverse().find((j) => j.date === today && j.status !== 'cancelled');
    const memo = !job ? (this.d.skipped[today] ? 'skipped' : 'nothing sent yet') : job.status;
    const chrome = this.ms(this.d.ext.lastSeen) > EXT_ASLEEP ? 'not running' : this.d.ext.signedIn === false ? 'running, signed out' : 'running ✓';
    const open = this.openLabels();
    return `${D.label(today)}\nOnline Mission: ${mission}\nDaily Activity Memo: ${memo}\nChrome helper: ${chrome}` +
      (open ? `\nWaiting on: ${open}` : '');
  }

  // Signal-friendly list of a day's videos with their links (tap one to comment from the phone).
  videosText(date) {
    if (!this.history) return 'No Online Mission record yet.';
    const day = date || this.history.lastVideoDate(this.today());
    const list = day ? this.history.videos(day) : [];
    if (!list.length) return `No Online Mission videos recorded for ${D.label(date || this.today())}.`;
    const lines = list.map((v, i) => `${i + 1}. ${v.title}${this.d.commented[v.url] ? ' (commented ✓)' : ''}\n${v.url}`);
    return `Online Mission videos, ${D.label(day)}:\n${lines.join('\n')}`;
  }

  // Past Online Mission items for the history page, newest day first.
  historyList(days = 60) {
    if (!this.history) return [];
    return this.history.recent(D.addDays(this.today(), -days)).map((r) => ({ ...r, commented: !!this.d.commented[r.url] }));
  }

  publicStatus() {
    const today = this.today();
    const jobs = this.d.jobs.filter((j) => !j.chore).slice(-5).reverse().map((j) => ({
      id: j.id, date: j.date, text: j.text, status: j.status, source: j.source,
      detail: j.result && (j.result.detail || j.result.reason) || null,
    }));
    return {
      open: this.openLabels(),
      today, mission: this.d.missions[today] || null, skipped: !!this.d.skipped[today],
      reminderTime: '21:00', jobs, ext: this.d.ext,
    };
  }

  // ---- sending -------------------------------------------------------------

  async say(text, prefix = true) {
    const body = prefix && !text.startsWith(P) ? `${P} ${text}` : text;
    return this.send(body);
  }

  async once(key, text) {
    if (this.d.notices[key]) return false;
    this.d.notices[key] = this.iso();
    this.store.save();
    await this.notify(text);
    return true;
  }

  // Quiet hours (config.quietHours, e.g. "22:30-06:30"): news the helper finds on its own waits
  // until morning. Answers to a message Anthony has just sent always go straight out.
  quiet() {
    const q = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(this.quietHours() || '');
    if (!q) return false;
    const now = D.minutesIn(this.config.timezone, this.now());
    const start = +q[1] * 60 + +q[2];
    const end = +q[3] * 60 + +q[4];
    return start <= end ? now >= start && now < end : now >= start || now < end;
  }

  async notify(text) {
    if (!this.quiet()) return this.say(text, false);
    this.d.held.push({ text, at: this.iso() });
    this.store.save();
    this.log('[quiet hours] holding: ' + text.split('\n')[0]);
    return true;
  }

  async answer(job, text) {
    return this.ms(job.createdAt) < 15 * MIN ? this.say(text, false) : this.notify(text);
  }
}

installChores(Helper);

module.exports = { Helper, PREFIX: P, MISSION_JOB, missionSaved };
