'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CommentDrafts, vttText, cleanDraft } = require('../lib/comments.js');
const { History } = require('../lib/history.js');

const VTT = `WEBVTT
Kind: captions
Language: en

00:00:01.000 --> 00:00:03.000
<c>This earth is not</c> our home

00:00:03.000 --> 00:00:05.000
This earth is not our home

00:00:05.000 --> 00:00:08.000
like clay in the potter&#39;s hands
`;

function setup({ captions = true, reply = 'I was moved by how our life here is like a mist, so I want to store up heavenly blessings.' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-comments-'));
  const history = new History(path.join(dir, 'online-mission.jsonl'));
  const calls = [];
  const commented = new Set();
  let clock = Date.parse('2026-10-27T20:00:00Z');
  const run = async (cmd, args, opts = {}) => {
    calls.push({ cmd, args, input: opts.input });
    if (cmd === 'yt-dlp' && args.includes('--write-subs')) {
      if (captions) {
        const out = args[args.indexOf('-o') + 1].replace('%(id)s.%(ext)s', 'x.en.vtt');
        fs.writeFileSync(out, VTT + ' word'.repeat(40));
      }
      return '';
    }
    if (cmd === 'yt-dlp') return 'About the heavenly citizens and the hope of heaven.';
    if (typeof reply === 'function') return reply();
    return reply;
  };
  const drafts = new CommentDrafts({ file: path.join(dir, 'drafts.json'), history, run, isCommented: (u) => commented.has(u),
    config: { ytDlp: 'yt-dlp', claude: 'claude' }, now: () => clock });
  const video = (date, n, id, title = 'A video') => history.add({ date, n, kind: 'video', title, url: `https://www.youtube.com/watch?v=${id}` });
  return { drafts, history, calls, commented, video, tick: (ms) => { clock += ms; } };
}

test('captions become plain text without the rolling repeats', () => {
  assert.equal(vttText(VTT), "This earth is not our home like clay in the potter's hands");
});

test('a draft is cleaned to paste as it is, and a non-comment is refused', () => {
  assert.equal(cleanDraft('  "I loved this \u2014 thank you, Heavenly Mother."\n'), 'I loved this, thank you, Heavenly Mother.');
  assert.equal(cleanDraft("I can't help with that."), null);
  assert.equal(cleanDraft('Too short'), null);
  assert.equal(cleanDraft('I loved it. '.repeat(20)), null); // too long to be a simple comment
});

test('drafts the newest video first from its captions, skips readings and commented videos', async () => {
  const { drafts, history, calls, commented, video } = setup();
  video('2026-10-25', 5, 'oldVideo01');
  video('2026-10-27', 7, 'newVideo01', 'The Happiness of Heavenly Citizens');
  history.add({ date: '2026-10-27', n: 8, kind: 'reading', title: 'Feast of Dedication', url: 'https://churchofgod.wiki/en/Feast_of_Dedication' });
  video('2026-10-26', 3, 'doneVideo1');
  commented.add('https://www.youtube.com/watch?v=doneVideo1');

  const first = await drafts.step();
  assert.equal(first.from, 'captions');
  assert.match(first.text, /store up heavenly blessings/);
  assert.equal(drafts.get('https://www.youtube.com/watch?v=newVideo01').title, 'The Happiness of Heavenly Citizens');
  const ask = calls.find((c) => c.cmd === 'claude');
  assert.match(ask.input, /^Title: The Happiness of Heavenly Citizens\n\nTranscript:\nThis earth is not our home/);
  assert.ok(ask.args.includes('--system-prompt'));

  await drafts.step();
  assert.ok(drafts.get('https://www.youtube.com/watch?v=oldVideo01'));
  // The second request gets another style and is told to stay away from the first one's opening.
  const asks = calls.filter((c) => c.cmd === 'claude');
  assert.match(asks[0].input, /Style for this comment: Start with thanks/);
  assert.match(asks[1].input, /Style for this comment: Start with the point itself/);
  assert.match(asks[1].input, /Do not start with any of these: "i was"\./);
  assert.equal(await drafts.step(), null); // the commented video and the reading are left alone
  assert.equal(drafts.get('https://www.youtube.com/watch?v=doneVideo1'), null);
});

test('no captions: the description is used; a failed draft waits 6 hours; New draft goes first', async () => {
  let answer = 'Sorry, error.';
  const { drafts, video, tick } = setup({ captions: false, reply: () => answer });
  video('2026-10-27', 7, 'videoAAAA1');
  assert.equal(await drafts.step(), null);
  assert.match(drafts.get('https://www.youtube.com/watch?v=videoAAAA1').error, /did not look like a comment/);
  answer = 'Thank you for reminding me that the hope of heaven gives us strength each day.';
  assert.equal(await drafts.step(), null); // still waiting
  tick(6 * 60 * 60 * 1000 + 1);
  const d = await drafts.step();
  assert.equal(d.from, 'description');

  answer = 'I realized again how precious the New Covenant is, thank you Heavenly Father and Heavenly Mother.';
  assert.equal(drafts.redo('https://www.youtube.com/watch?v=videoAAAA1'), true);
  const again = await drafts.step();
  assert.match(again.text, /New Covenant/);
  assert.equal(drafts.get('https://www.youtube.com/watch?v=videoAAAA1').redo, undefined);
});

test('with the shared runner, drafts go through claude-run and failures are named', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-runner-'));
  const runner = path.join(dir, 'claude-run');
  fs.writeFileSync(runner, '#!/bin/sh\n');
  fs.chmodSync(runner, 0o755);
  const calls = [];
  let fail = false;
  const run = async (cmd, args, opts = {}) => {
    calls.push({ cmd, args, input: opts.input, timeout: opts.timeout });
    if (cmd === runner) {
      if (fail) throw Object.assign(new Error('Command failed'), { code: 10, stderr: 'claude-run: signed-out: Failed to authenticate\n' });
      return 'Thank you for reminding me that the hope of heaven gives us strength each day.';
    }
    return 'About the heavenly citizens and the hope of heaven.';
  };
  const history = new History(path.join(dir, 'history.json'));
  const drafts = new CommentDrafts({ file: path.join(dir, 'drafts.json'), history, run,
    config: { ytDlp: 'yt-dlp', claudeRunner: runner } });
  history.add({ date: '2026-10-27', n: 7, kind: 'video', title: 'A video', url: 'https://www.youtube.com/watch?v=runnerVid1' });
  const first = await drafts.step();
  assert.ok(first && first.text.startsWith('Thank you'));
  const ask = calls.find((c) => c.cmd === runner);
  assert.deepEqual(ask.args.slice(0, 7), ['--model', 'sonnet', '--timeout', '180', '--caller', 'mymemo-helper', '--']);
  assert.ok(ask.args.includes('--system-prompt'));
  assert.match(ask.input, /^Title: A video/);
  assert.equal(ask.timeout, 195000);

  fail = true;
  drafts.redo('https://www.youtube.com/watch?v=runnerVid1');
  assert.equal(await drafts.step(), null);
  assert.equal(drafts.get('https://www.youtube.com/watch?v=runnerVid1').error, 'claude signed out: signed-out: Failed to authenticate');
  fs.rmSync(dir, { recursive: true, force: true });
});
