'use strict';

// Comment drafts for the Online Mission videos (Anthony, 2026-10-27: "a comment drafted that I
// can paste into YouTube, 1-2 sentences about what I realized or liked about the video"; then
// "way too complex and long. Just simple comments": now one plain sentence).
//
// For each video he has not ticked "I commented" on, one at a time in the background: yt-dlp
// fetches the video's captions (no download), and the Claude command on this Mac (his own
// subscription) writes the comment from them. Without captions, the title and description are
// used. Drafts live in data/comment-drafts.json; the Past videos page shows them with Copy.
// Nothing is ever posted: Anthony pastes it himself.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const RETRY_MS = 6 * 60 * 60 * 1000; // a failed video is tried again after 6 hours

// Short and simple (Anthony, 2026-10-27: the first drafts were "way too complex and long").
const SYSTEM = [
  "You write a short YouTube comment for a member of the World Mission Society Church of God (WATV) who just watched one of the church's videos.",
  'One short, simple sentence, 8 to 18 words, like a real viewer would type: plain everyday words, first person, warm.',
  'Mention one thing from the video they liked or learned. Use the church\'s words only if natural (Heavenly Mother, Zion, the Passover).',
  'No hashtags, no emojis, no quotation marks, no dashes, no Bible verse numbers, nothing about a mission or points. Reply with the comment only.',
].join(' ');

// Each draft gets the next of these, so the comments don't all start "I love..." (Anthony,
// 2026-10-27: "all the comments are too similar now").
const STYLES = [
  'Start with thanks, for example "Thank you for..." or "Thank you, Heavenly Mother, for...".',
  'Start with the point itself as a statement, for example "Our true home is in heaven." then a short reaction.',
  'Start with "Amen" or "Hallelujah", then the point.',
  'Start with what it made you want to do, for example "This makes me want to..." or "I want to...".',
  'Start with "So true" or "What a beautiful reminder" and then the point.',
  'Start with "Today I learned" or "I never knew".',
  'Start with the name of the truth or teaching from the video, for example "The Sabbath..." or "The New Covenant Passover...".',
  'Start with "This video" or "This lesson" and say what it showed you.',
];
const opening = (t) => String(t || '').toLowerCase().replace(/[^a-z' ]/g, '').split(' ').filter(Boolean).slice(0, 2).join(' ');

const videoId = (url) => (String(url || '').match(/(?:[?&]v=|youtu\.be\/|\/shorts\/)([\w-]{6,})/) || [])[1] || null;

// WebVTT captions to plain text: cue text only, tags removed, the rolling repeats of auto
// captions dropped.
function vttText(vtt) {
  const out = [];
  for (let line of String(vtt).split('\n')) {
    line = line.trim();
    if (!line || line.includes('-->') || /^(WEBVTT|Kind:|Language:|NOTE)/.test(line) || /^\d+$/.test(line)) continue;
    line = line.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
    if (line && out[out.length - 1] !== line) out.push(line);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

// What the Claude command sent back, made safe to paste: one paragraph, no wrapping quotes or
// dashes, at most about 2 sentences. null when it doesn't look like a comment.
function cleanDraft(text) {
  let t = String(text || '').replace(/\s+/g, ' ').trim().replace(/^["'\u201c\u201d]+|["'\u201c\u201d]+$/g, '').trim();
  t = t.replace(/\s*[\u2014\u2013]\s*/g, ', ');
  if (t.length < 15 || t.length > 200 || /^(i can'?t|i cannot|sorry|error)/i.test(t)) return null;
  return t;
}

function defaultRun(cmd, args, { input, timeout = 120000, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024, env }, (err, stdout, stderr) => {
      if (err) { err.stderr = String(stderr || '').slice(-300); return reject(err); }
      resolve(String(stdout));
    });
    if (input != null) child.stdin.end(input);
  });
}

function firstExisting(list) {
  return list.find((p) => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch (_) { return false; } }) || null;
}

const RUNNER_FAILURES = { 2: 'bad arguments', 3: 'claude not found', 10: 'signed out', 11: 'limit reached', 12: 'timed out', 13: 'failed' };

// The runner's stderr is one line that never holds the prompt or the draft.
function runnerError(e) {
  const kind = RUNNER_FAILURES[e && e.code] || 'failed';
  const why = String((e && e.stderr) || '').trim().replace(/^claude-run:\s*/, '');
  return new Error(`claude ${kind}${why ? `: ${why}` : ''}`);
}

class CommentDrafts {
  constructor({ file, history, isCommented = () => false, log = () => {}, run = defaultRun, config = {}, now = () => Date.now() }) {
    Object.assign(this, { file, history, isCommented, log, run, now });
    const home = os.homedir();
    const pyfw = '/Library/Frameworks/Python.framework/Versions';
    const pythons = (() => { try { return fs.readdirSync(pyfw).sort().reverse().map((v) => path.join(pyfw, v, 'bin/yt-dlp')); } catch (_) { return []; } })();
    this.ytDlp = config.ytDlp || firstExisting(['/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp', ...pythons, path.join(home, '.local/bin/yt-dlp')]);
    // The shared Claude runner (automation-scripts bin/claude-run) owns the sign-in (Keychain
    // "claude-unattended" token, else the normal login), a clean environment, isolation, the
    // timeout, and an exit code per failure (10 signed out, 11 limit reached, 12 timeout).
    // config.claudeRunner: a path, or false to call claude directly. When config.claude names
    // a claude binary and no runner is set, claude is called directly, as before.
    this.runner = config.claudeRunner === false ? null
      : config.claudeRunner ? firstExisting([config.claudeRunner])
        : config.claude ? null : firstExisting([path.join(home, 'Automation/bin/claude-run')]);
    this.claude = config.claude || firstExisting([path.join(home, '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude']);
    this.model = config.model || 'sonnet';
    this.busy = false;
  }

  read() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { return {}; } }
  write(all) { fs.writeFileSync(this.file + '.tmp', JSON.stringify(all, null, 1)); fs.renameSync(this.file + '.tmp', this.file); }

  get(url) { const id = videoId(url); return id ? this.read()[id] || null : null; }

  // The next video that needs a draft: newest first, not commented on, not failed recently.
  next() {
    if (!this.history) return null;
    const all = this.read();
    const vids = this.history.all().filter((r) => r.kind === 'video' && videoId(r.url))
      .sort((a, b) => (a.date === b.date ? (b.n ?? 0) - (a.n ?? 0) : b.date.localeCompare(a.date)));
    const seen = new Set();
    for (const v of vids) {
      const id = videoId(v.url);
      if (seen.has(id)) continue;
      seen.add(id);
      const d = all[id];
      if (this.isCommented(v.url) && !(d && d.redo)) continue;
      if (d && d.text && !d.redo) continue;
      if (d && d.failedAt && !d.redo && this.now() - Date.parse(d.failedAt) < RETRY_MS) continue;
      return v;
    }
    return null;
  }

  // Ask for a fresh draft of one video; the background step picks it up first.
  redo(url) {
    const id = videoId(url);
    if (!id) return false;
    const all = this.read();
    all[id] = { ...(all[id] || {}), redo: true };
    this.write(all);
    return true;
  }

  // One video per call; the server calls this every minute.
  async step() {
    if (this.busy || !this.ytDlp || !(this.runner || this.claude)) return null;
    const all0 = this.read();
    const redoId = Object.keys(all0).find((id) => all0[id].redo);
    const v = (redoId && this.history && this.history.all().find((r) => videoId(r.url) === redoId)) || this.next();
    if (!v) return null;
    this.busy = true;
    const id = videoId(v.url);
    try {
      const { text, from } = await this.draft(v);
      const all = this.read();
      all[id] = { text, from, title: v.title, at: new Date(this.now()).toISOString() };
      this.write(all);
      this.log(`[comments] drafted ${id} (${from})`);
      return all[id];
    } catch (e) {
      const all = this.read();
      all[id] = { ...(all[id] || {}), redo: false, failedAt: new Date(this.now()).toISOString(), error: String(e.message || e).slice(0, 200) };
      this.write(all);
      this.log(`[comments] ${id} failed: ${all[id].error}`);
      return null;
    } finally {
      this.busy = false;
    }
  }

  async draft(v) {
    const env = { ...process.env, PATH: [path.dirname(this.ytDlp), ...(this.claude ? [path.dirname(this.claude)] : []), '/usr/bin', '/bin', process.env.PATH || ''].join(':') };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-subs-'));
    let words = '';
    let from = 'captions';
    try {
      await this.run(this.ytDlp, ['--skip-download', '--write-auto-subs', '--write-subs', '--sub-langs', 'en.*,en', '--sub-format', 'vtt',
        '--no-playlist', '-o', path.join(dir, '%(id)s.%(ext)s'), v.url], { env }).catch(() => '');
      const vtt = fs.readdirSync(dir).filter((f) => f.endsWith('.vtt')).sort((a, b) => a.length - b.length)[0];
      if (vtt) words = vttText(fs.readFileSync(path.join(dir, vtt), 'utf8'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    if (words.split(' ').length < 30) {
      from = 'description';
      words = String(await this.run(this.ytDlp, ['--skip-download', '--no-playlist', '--print', 'description', v.url], { env }).catch(() => '')).trim();
    }
    words = words.split(' ').slice(0, 6000).join(' ');
    // A different style each time, and the openings of the latest drafts to stay away from.
    const done = Object.values(this.read()).filter((d) => d.text).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const style = STYLES[done.length % STYLES.length];
    const avoid = [...new Set(done.slice(0, 8).map((d) => opening(d.text)).filter(Boolean))];
    const input = `Title: ${v.title || ''}\n\n${from === 'captions' ? 'Transcript' : 'Description'}:\n${words || '(none)'}\n\n` +
      `Style for this comment: ${style}` + (avoid.length ? `\nDo not start with any of these: ${avoid.map((a) => `"${a}"`).join(', ')}.` : '') + '\n';
    const out = this.runner
      ? await this.run(this.runner, ['--model', this.model, '--timeout', '180', '--caller', 'mymemo-helper', '--', '--system-prompt', SYSTEM],
        { input, env, timeout: 195000 }).catch((e) => { throw runnerError(e); })
      : await this.run(this.claude, ['-p', '--model', this.model, '--tools', '', '--strict-mcp-config', '--no-session-persistence',
        '--system-prompt', SYSTEM], { input, env, timeout: 180000 });
    const text = cleanDraft(out);
    if (!text) throw new Error('the draft did not look like a comment');
    return { text, from };
  }
}

module.exports = { CommentDrafts, vttText, cleanDraft, videoId, opening };
