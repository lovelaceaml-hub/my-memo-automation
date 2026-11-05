// Background worker for the My Memo Helper extension.
//  - Every 30 seconds: tells the Mac companion Chrome is alive, and asks it for memo jobs.
//  - Opens a background My Memo tab for each job and closes it when the page script reports back.
//  - Opens, tracks and closes the YouTube tabs the Online Mission autopilot uses for video items.
//  - Reloads itself when the copy of the extension on the Mac is a newer version.
// Service workers stop when idle, so everything worth keeping lives in chrome.storage.

try {
  importScripts('../config.js'); // written by companion/server.js on its first start
} catch (_) { /* not set up yet; the panel says so */ }

const CFG = self.MMH_CONFIG || null;
const START_URL = 'https://mm.watv.org/report_day.wmc';
const JOB_TIMEOUT = 10 * 60 * 1000; // preaching records plus the memo can take a few minutes
const YT = /^https:\/\/((www|m)\.)?youtube\.com\/|^https:\/\/youtu\.be\//;

const ses = {
  get: async (k, d = null) => (await chrome.storage.session.get(k))[k] ?? d,
  set: (k, v) => chrome.storage.session.set({ [k]: v }),
};
const loc = {
  get: async (k, d = null) => (await chrome.storage.local.get(k))[k] ?? d,
  set: (k, v) => chrome.storage.local.set({ [k]: v }),
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const version = () => chrome.runtime.getManifest().version;

async function api(method, path, body) {
  if (!CFG) throw new Error('the helper on the Mac has not been set up yet');
  const res = await fetch(`http://127.0.0.1:${CFG.port}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-mmh-token': CFG.token },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`the helper answered ${res.status}`);
  return res.json();
}

async function tell(event) {
  try {
    await api('POST', '/events', event);
  } catch (_) { /* the companion catches up on the next heartbeat */ }
}

// ---- heartbeat and jobs ------------------------------------------------------

(async () => {
  if (!(await chrome.alarms.get('poll'))) chrome.alarms.create('poll', { periodInMinutes: 0.5 });
})();
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'poll') poll(); });
chrome.runtime.onStartup.addListener(() => poll());
chrome.runtime.onInstalled.addListener(() => poll());

let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    let status;
    try {
      await api('POST', '/events', { type: 'heartbeat', version: version(), signedIn: await loc.get('signedIn') });
      status = await api('GET', '/status');
      await loc.set('companion', { ok: true, at: Date.now(), status });
    } catch (e) {
      await loc.set('companion', { ok: false, at: Date.now(), error: e.message });
      return;
    }
    if (status.extensionVersion && status.extensionVersion !== version() && !(await busy())) {
      chrome.runtime.reload(); // pick up the newer files on the Mac
      return;
    }
    await checkJob();
  } finally {
    polling = false;
  }
}

async function busy() {
  const running = await loc.get('missionRunning', 0);
  return !!(await ses.get('activeJob')) || (running && Date.now() - running < 20 * 60 * 1000);
}

async function checkJob() {
  const active = await ses.get('activeJob');
  if (active) {
    if (Date.now() - active.startedAt > JOB_TIMEOUT) {
      await finishJob(active, { ok: false, detail: `My Memo didn't finish within ${JOB_TIMEOUT / 60000} minutes.` });
    }
    return;
  }
  let job = null;
  try {
    ({ job } = await api('GET', '/jobs/next'));
  } catch (_) {
    return;
  }
  if (!job) return;
  const progress = job.progress || {}; // records already saved on an earlier try
  await ses.set('activeJob', { job, tabId: null, startedAt: Date.now(), progress });
  const tab = await openBackgroundTab(urlFor(job));
  await ses.set('activeJob', { job, tabId: tab.id, startedAt: Date.now(), progress });
}

// Where each kind of job starts: memo work from the Daily Activity Memo list; the group record
// straight on that day's Our Group Activity; the education report on its status page.
function urlFor(job) {
  if (job.kind === 'group-record') return `https://mm.watv.org/preach_write.wmc?YYYYMMDD=${job.date.replace(/-/g, '')}`;
  if (job.mapPath) return `https://mm.watv.org${job.mapPath}`; // page copies and the nightly records
  if (job.kind === 'edu-status' || job.kind === 'edu-subjects') return 'https://mm.watv.org/worship/saintEduStatus.wmc';
  if (job.kind === 'eval-record') return 'https://mm.watv.org/mobileEdu50SubjectList.wmc';
  if (job.kind === 'unit-activity') return `https://mm.watv.org/worship/activityWrite.wmc?YYYYMMDD=${job.date.replace(/-/g, '')}`;
  return START_URL;
}

// A quiet tab: never steals focus from what Anthony is doing.
async function openBackgroundTab(url) {
  const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
  if (!wins.length) {
    const w = await chrome.windows.create({ url, focused: false, state: 'minimized' });
    return w.tabs[0];
  }
  const win = wins.find((w) => w.focused) || wins[0];
  return chrome.tabs.create({ url, active: false, windowId: win.id });
}

async function finishJob(active, result) {
  await ses.set('activeJob', null);
  try {
    await api('POST', `/jobs/${active.job.id}/result`, result);
  } catch (_) { /* the companion retries the job after its own timeout */ }
  // A filled-in form stays open for Anthony to check and save.
  if (active.tabId && !(result && result.keepTab)) chrome.tabs.remove(active.tabId).catch(() => {});
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const active = await ses.get('activeJob');
  if (active && active.tabId === tabId) {
    await finishJob(active, { ok: false, detail: 'The My Memo tab was closed before it finished.' });
  }
});

// The toolbar button opens the Guide (which links to Settings and the other pages).
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL('pages/guide.html') }));

// ---- YouTube tabs for video items -------------------------------------------

async function registerVideoTab(tabId, exp) {
  const vids = await ses.get('videoTabs', {});
  vids[tabId] = { ts: exp.ts, opener: exp.opener };
  await ses.set('videoTabs', vids);
}

// A tab the page opened some other way (a plain link) while a video item is running.
chrome.tabs.onCreated.addListener(async (tab) => {
  const exp = await ses.get('videoExpect');
  if (!exp || tab.openerTabId !== exp.opener || Date.now() - exp.at > 60000) return;
  const url = tab.pendingUrl || tab.url || '';
  if (url && !YT.test(url) && url !== 'about:blank') return;
  await registerVideoTab(tab.id, exp);
  if (tab.active) chrome.tabs.update(exp.opener, { active: true }).catch(() => {}); // keep My Memo in front
});

async function openVideo(url, opener) {
  if (!YT.test(url)) return { ok: false };
  const exp = await ses.get('videoExpect');
  if (!exp || exp.opener !== opener || Date.now() - exp.at > 60000) return { ok: false };
  const o = await chrome.tabs.get(opener);
  const t = await chrome.tabs.create({ url, active: false, openerTabId: opener, windowId: o.windowId, index: o.index + 1 });
  await registerVideoTab(t.id, exp);
  return { ok: true };
}

async function videoDone(tabId, result) {
  const vids = await ses.get('videoTabs', {});
  const entry = vids[tabId];
  if (!entry) return {};
  delete vids[tabId];
  await ses.set('videoTabs', vids);
  await loc.set('ytDone', { ts: entry.ts, result });
  await sleep(800);
  chrome.tabs.remove(tabId).catch(() => {});
  return {};
}

// Close any video tab that never reported (a consent page, a slow load, ...).
async function clearVideos(opener) {
  await ses.set('videoExpect', null);
  const vids = await ses.get('videoTabs', {});
  for (const [id, v] of Object.entries(vids)) {
    if (v.opener === opener) {
      delete vids[id];
      chrome.tabs.remove(+id).catch(() => {});
    }
  }
  await ses.set('videoTabs', vids);
  return {};
}

// ---- My Memo PIN screen (content/login.js) ---------------------------------------
// One try per 10 minutes across all tabs, recorded before the PIN is fetched, so a wrong PIN
// is never tried twice in a row. The PIN goes straight to the asking tab and is not kept.

const PIN_GAP = 10 * 60 * 1000;
const PIN_BUSY = 60 * 1000; // another tab is entering it right now
let pinQueue = Promise.resolve();

function loginPin(sender) {
  const run = pinQueue.then(async () => {
    let url;
    try { url = new URL(sender.url); } catch (_) { return { ok: false, reason: 'forbidden-url' }; }
    if (sender.id !== chrome.runtime.id) return { ok: false, reason: 'forbidden-id' };
    if (sender.frameId !== 0) return { ok: false, reason: 'forbidden-frame' + sender.frameId };
    if (!sender.tab) return { ok: false, reason: 'forbidden-notab' };
    if (url.origin !== 'https://mm.watv.org') return { ok: false, reason: 'forbidden-origin' };
    // No address check beyond the site: My Memo's sign-in can post to /login_do.wmc and show the PIN
    // screen there under another address. Only login.js asks, and only with the PIN box on screen.
    // Page scripts cannot send extension messages.
    const last = await loc.get('pinTriedAt', 0);
    if (Date.now() - last < PIN_BUSY) return { ok: false, reason: 'busy' };
    if (Date.now() - last < PIN_GAP) return { ok: false, reason: 'cooldown' };
    await loc.set('pinTriedAt', Date.now());
    try {
      const res = await fetch(`http://127.0.0.1:${CFG.port}/login-pin`, { method: 'POST', headers: { 'x-mmh-token': CFG.token } });
      if (res.status === 404) return { ok: false, reason: 'off' }; // no PIN in the Keychain: sign in by hand
      if (!res.ok) return { ok: false, reason: 'unavailable' };
      const { pin } = await res.json();
      return /^\d{6}$/.test(pin) ? { ok: true, pin } : { ok: false, reason: 'unavailable' };
    } catch (_) {
      return { ok: false, reason: 'unavailable' };
    }
  });
  pinQueue = run.catch(() => {});
  return run;
}

// ---- messages from the page scripts -------------------------------------------

async function handle(msg, sender) {
  const tabId = sender.tab && sender.tab.id;
  switch (msg.type) {
    case 'page': {
      const was = await loc.get('signedIn');
      if (was !== msg.signedIn) {
        await loc.set('signedIn', msg.signedIn);
        if (msg.signedIn) tell({ type: 'signedIn' });
      }
      let active = await ses.get('activeJob');
      for (let i = 0; active && active.tabId == null && i < 10; i++) { await sleep(300); active = await ses.get('activeJob'); }
      const mine = active && active.tabId === tabId;
      return { job: mine ? active.job : null, progress: mine ? active.progress || {} : {} };
    }
    case 'job:result': {
      const active = await ses.get('activeJob');
      if (!active || active.tabId !== tabId) return { ok: false };
      await finishJob(active, msg.result);
      checkJob();
      return { ok: true };
    }
    case 'job:progress': {
      // Which preaching records are saved, or had Save pressed. Kept here so a page change can't lose it.
      const active = await ses.get('activeJob');
      if (!active || active.tabId !== tabId) return { ok: false };
      // Saved on the Mac first: if the Mac can't be told, Save must not be pressed.
      try {
        await api('POST', `/jobs/${active.job.id}/progress`, { record: msg.record, state: msg.state || null });
      } catch (_) {
        return { ok: false };
      }
      active.progress = active.progress || {};
      if (msg.state) active.progress[msg.record] = msg.state;
      else delete active.progress[msg.record];
      await ses.set('activeJob', active);
      return { ok: true };
    }
    case 'majors': tell({ type: 'majors', list: msg.list }); return {};
    case 'memoFilled': tell({ type: 'memoFilled', date: msg.date }); return {};
    case 'mission': tell({ type: 'mission', ...msg.event }); return {};
    case 'mission:item': tell({ type: 'missionItem', item: msg.item }); return {};
    case 'history:get': return api('GET', `/history?days=${+msg.days || 60}`);
    case 'history:redraft': return api('POST', '/comment-draft', { url: msg.url });
    case 'history:mark': await api('POST', '/events', { type: 'commented', url: msg.url, commented: !!msg.commented }); return { ok: true };
    case 'open:history': await chrome.tabs.create({ url: chrome.runtime.getURL('pages/history.html') }); return {};
    case 'open:group': await chrome.tabs.create({ url: chrome.runtime.getURL('pages/group.html') }); return {};
    case 'open:page': {
      if (!['guide', 'settings', 'history', 'group', 'evaluations', 'activity', 'subjects', 'records'].includes(msg.page)) return { ok: false };
      await chrome.tabs.create({ url: chrome.runtime.getURL(`pages/${msg.page}.html`) });
      return {};
    }
    case 'settings:get': return api('GET', '/settings');
    case 'settings:save': {
      // Answered even when the Mac refuses the changes, so the page can show why.
      const res = await fetch(`http://127.0.0.1:${CFG.port}/settings`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-mmh-token': CFG.token }, body: JSON.stringify(msg.settings),
      });
      return res.json();
    }
    case 'group:get': return api('GET', '/group');
    case 'evals:get': return api('GET', '/evaluations');
    case 'unit:get': return api('GET', '/unit-activity');
    case 'job:mine': {
      const active = await ses.get('activeJob');
      const mine = active && active.tabId === tabId;
      return { job: mine ? active.job : null, progress: mine ? active.progress || {} : {} };
    }
    case 'page-map': return api('POST', '/page-map', { name: msg.name, path: msg.path, html: msg.html });
    case 'edu:subjects': return api('POST', '/education-subjects', msg.member);
    case 'edu:subjects:get': return api('GET', '/education-subjects');
    case 'records:get': return api('GET', '/records');
    case 'signedOut':
      await loc.set('signedIn', false);
      tell({ type: 'signedOut', context: msg.context });
      return {};
    case 'login:pin': {
      const r = await loginPin(sender);
      tell({ type: 'loginTrace', step: 'worker:' + (r.ok ? 'pin-sent' : r.reason) });
      return r;
    }
    case 'login:trace': tell({ type: 'loginTrace', step: msg.step }); return {};
    case 'login:state': return { signedIn: (await loc.get('signedIn')) === true };
    case 'login:failed':
      // Sent before the page's own signed-out warning, so the one Signal message says why.
      await loc.set('signedIn', false);
      await tell({ type: 'signedOut', context: msg.context === 'autorun' ? 'autorun' : 'memo',
        loginReason: msg.reason === 'pin-rejected' ? 'pin-rejected' : 'pin-unavailable' });
      return {};
    case 'video:expect': await ses.set('videoExpect', { opener: tabId, ts: msg.ts, at: Date.now() }); return {};
    case 'video:open': return openVideo(msg.url, tabId);
    case 'video:clear': return clearVideos(tabId);
    case 'yt:hello': return { like: !!(await ses.get('videoTabs', {}))[tabId] };
    case 'yt:done': return videoDone(tabId, msg.result);
    case 'panel:status':
      try {
        const c = { ok: true, at: Date.now(), status: await api('GET', '/status') };
        await loc.set('companion', c);
        return c;
      } catch (e) {
        return { ok: false, error: e.message };
      }
    case 'panel:send': {
      const r = await api('POST', '/messages', { text: msg.text });
      setTimeout(poll, 500); // start on it now rather than at the next heartbeat
      return r;
    }
    default:
      return { error: 'unknown message' };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg, sender).then(sendResponse, (e) => sendResponse({ error: e.message }));
  return true; // answer asynchronously
});
