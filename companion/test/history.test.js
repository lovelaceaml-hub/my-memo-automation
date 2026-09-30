'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { History, keyOf } = require('../lib/history.js');
const { Helper } = require('../lib/core.js');
const { Store } = require('../lib/store.js');
const { parseMessage } = require('../lib/parse.js');

function setup(at = '2026-09-30T21:30:00Z') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmh-hist-'));
  const sent = [];
  const history = new History(path.join(dir, 'online-mission.jsonl'));
  const h = new Helper({
    store: new Store(path.join(dir, 'state.json')), history,
    send: async (t) => { sent.push(t); return true; },
    config: { timezone: 'America/Los_Angeles', reminderTime: '21:00' },
    now: () => new Date(at),
  });
  return { h, sent, history, dir };
}

const item = (n, kind, title, url, date = '2026-09-30') => ({ type: 'missionItem', item: { date, n, kind, title, url, result: kind === 'video' ? 'liked' : null } });

test('every Online Mission item is kept, once per day', async () => {
  const { h, history } = setup();
  await h.event(item(1, 'video', 'Why Passover?', 'https://www.youtube.com/watch?v=abc123XYZ_1'));
  await h.event(item(2, 'reading', 'Mother’s Love', 'https://watv.org/bible_word/mothers-love/'));
  await h.event(item(1, 'video', 'Why Passover?', 'https://youtu.be/abc123XYZ_1')); // same video again
  assert.equal(history.all().length, 2);
  assert.equal(keyOf('https://youtu.be/abc123XYZ_1'), 'yt:abc123XYZ_1');
});

test('"memo videos" answers with the day\'s video links for commenting', async () => {
  const { h, sent } = setup();
  await h.event(item(1, 'video', 'Why Passover?', 'https://www.youtube.com/watch?v=aaa111'));
  await h.event(item(3, 'video', 'The Tree of Life', 'https://www.youtube.com/watch?v=bbb222'));
  await h.event(item(2, 'reading', 'Mother’s Love', 'https://watv.org/x'));
  await h.handleMessage('memo videos', 'signal', 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0], '[My Memo] Online Mission videos, Wed, Sep 30:\n1. Why Passover?\nhttps://www.youtube.com/watch?v=aaa111\n2. The Tree of Life\nhttps://www.youtube.com/watch?v=bbb222');

  await h.event({ type: 'commented', url: 'https://www.youtube.com/watch?v=aaa111', commented: true });
  assert.match(h.videosText('2026-09-30'), /Why Passover\? \(commented ✓\)/);
  assert.equal(h.historyList().find((r) => r.title === 'Why Passover?').commented, true);
});

test('"memo videos" falls back to the last day that had videos, and names an empty day', async () => {
  const { h } = setup();
  await h.event(item(1, 'video', 'Older video', 'https://www.youtube.com/watch?v=old1', '2026-09-28'));
  assert.match(h.videosText(null), /Mon, Sep 28:\n1\. Older video/);
  assert.match(h.videosText('2026-09-29'), /No Online Mission videos recorded for Tue, Sep 29/);
});

test('the parser knows the videos command, with or without a date', () => {
  const today = '2026-09-30';
  assert.equal(parseMessage('memo videos', { today }).command, 'videos');
  const y = parseMessage('memo videos yesterday', { today });
  assert.equal(y.command, 'videos');
  assert.equal(y.date, '2026-09-29');
  assert.equal(parseMessage('memo monday videos', { today }).date, '2026-09-28');
  assert.equal(parseMessage('memo monday videos', { today }).command, 'videos');
});
