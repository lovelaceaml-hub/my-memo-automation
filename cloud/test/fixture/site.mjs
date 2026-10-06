// A synthetic stand-in for My Memo's sign-in page, Stage Map / Today's Content and Online Mission
// attendance page, built only from the selectors and behaviour written down in docs/HANDOFF.md.
// It is NOT a cached copy of the real site (those hold personal identifiers and stay out of Git).
// Its reading timer only runs while the page is visible, like the real one.

import http from 'node:http';

export const CREDS = { id: 'test-id', password: 'test-password', key: 'test-key' };

const ITEMS = Array.from({ length: 10 }, (_, i) => {
  const n = i + 1;
  const video = [3, 5, 8, 9].includes(n);
  return video
    ? { n, kind: 'video', title: `Synthetic video ${n}`, yt: `vid${String(n).padStart(8, '0')}` }
    : { n, kind: 'reading', title: `Synthetic reading ${n}`, key: `watv.org/synthetic/reading-${n}` };
});

const page = (title, body, script = '') => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>.hidden{display:none}.modal{position:fixed;inset:40px;background:#fff;border:1px solid #333;padding:10px}
.uk-modal{display:none}.uk-modal.uk-open{display:block;position:fixed;top:30%;left:30%;background:#eee;padding:20px}
.popup{position:fixed;top:10px;right:10px;background:#ffd;padding:10px}</style></head>
<body>${body}<script>${script}</script></body></html>`;

function loginPage() {
  return page('Login', `
<div id="pcNotice" class="popup"><p>PC에서 사용할수 없습니다. Not available on PC.</p><button type="button" onclick="this.parentNode.remove()">Close</button></div>
<ul><li>WATV 로그인</li><li>생명번호</li></ul>
<div id="tab-id"><form onsubmit="return false">
  <label>WATV 아이디 <input type="text" name="uid" id="uid"></label>
  <label>비밀번호 <input type="password" name="upw" id="upw"></label>
  <label>Common Key <input type="text" name="ckey" id="ckey"></label>
  <label><input type="checkbox" name="saveId"> 아이디 저장</label>
  <button type="button" id="btnLogin">로그인</button>
</form></div>
<div id="tab-life" class="hidden"><form><input type="text" name="lifeNo"><input type="text" name="birth"><input type="text" name="ckey2"><button type="button">로그인</button></form></div>`, `
document.getElementById('btnLogin').addEventListener('click', async () => {
  const r = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ id: uid.value, password: upw.value, key: ckey.value }) });
  if (r.ok) location.href = '/main.wmc'; else alert('The Common Key is not correct.');
});`);
}

function stageMapPage(state) {
  const items = JSON.stringify(ITEMS);
  return page('Stage Map', `
<div class="stages"><div class="stage-item">Day 1</div><div class="stage-item step-current" id="stage">Today</div></div>
<div class="mission-content-slider modal hidden" id="slider">
  <div class="modal-header"><span class="current" id="cur"></span>/10 <button class="modal-close-btn" onclick="slider.classList.add('hidden')">X</button></div>
  <div id="slides"></div>
  <div id="frame" class="hidden"><button class="iframe-back-btn" onclick="frame.classList.add('hidden')">Back</button></div>
  <span id="g_stayTimerText" class="complete">1:00</span>
  <button class="mission-complete-btn" id="complete">Completed</button>
  <button id="btnRefreshRecommend">Refresh</button>
  <p id="alldone"></p>
</div>
<a class="btnBack" href="/onlineMission_v2.wmc">Back</a>
<a href="/logout.wmc">Logout</a>`, `
const ITEMS = ${items};
const S = ${JSON.stringify({ done: state.done, timerMs: state.timerMs })};
let cur = Math.min(S.done + 1, 10); let done = S.done;
const post = (p, b) => fetch(p, { method: 'POST', body: JSON.stringify(b || {}) });
function render() {
  if (done >= 10) { slides.innerHTML = ''; alldone.textContent = "You have completed all today's missions."; complete.disabled = true; return; }
  const it = ITEMS[cur - 1];
  cur_ = it;
  document.getElementById('cur').textContent = cur;
  slides.innerHTML = it.kind === 'video'
    ? '<div class="content-slide active" data-key="youtube.com/watch?v=' + it.yt + '"><div class="content-title">' + it.title + '</div>' +
      '<div class="video-thumb"><img src="https://img.youtube.com/vi/' + it.yt + '/mqdefault.jpg" width="120" height="68" alt=""></div>' +
      '<span class="action-icon heart" data-type="like">♥</span> <span class="action-icon reply">💬</span></div>'
    : '<div class="content-slide active" data-key="' + it.key + '"><div class="content-title">' + it.title + '</div>' +
      '<div class="site-thumb">Open</div></div>';
  complete.disabled = cur <= done;
  wire();
}
let cur_ = null;
function finishItem() { done = Math.max(done, cur); complete.disabled = true; post('/api/done', { n: cur });
  const p = document.createElement('div'); p.className = 'popup'; p.innerHTML = 'Mission ' + cur + ' completed <button>Ok</button>';
  p.querySelector('button').onclick = () => p.remove(); document.body.appendChild(p); }
function wire() {
  const st = document.querySelector('.site-thumb');
  if (st) st.onclick = () => {
    frame.classList.remove('hidden'); g_stayTimerText.classList.remove('complete');
    let left = S.timerMs; let last = Date.now();
    const t = setInterval(() => { const now = Date.now(); if (document.visibilityState === 'visible') left -= now - last; last = now;
      if (left <= 0) { clearInterval(t); g_stayTimerText.classList.add('complete'); finishItem(); } }, 50);
  };
  const vt = document.querySelector('.video-thumb');
  if (vt) vt.onclick = () => { window.open('/yt?v=' + cur_.yt, '_blank'); };
  document.querySelectorAll('.action-icon').forEach((a) => a.onclick = () => {
    a.classList.toggle('on'); post('/api/icon', { type: a.classList.contains('heart') ? 'heart' : 'reply', on: a.classList.contains('on') });
  });
}
complete.onclick = () => { if (!complete.disabled && cur_ && cur_.kind === 'video') finishItem(); };
btnRefreshRecommend.onclick = () => {
  if (cur > done) { post('/api/swap'); render(); return; } // refreshing an unfinished item swaps it
  setTimeout(() => { cur = Math.min(cur + 1, 11); if (cur > 10) done = 10; render(); }, 200);
};
stage.onclick = () => { if (!S.ready) { S.ready = true; return; } slider.classList.remove('hidden'); render(); };
setTimeout(() => { S.ready = true; }, 300); // stages draw before they answer clicks
`);
}

function attendancePage(state) {
  return page('Online Mission', `
<h1>Participate in Online Mission</h1>
<p id="st">${state.attended ? 'Attendance saved' : 'Not saved yet'}</p>
<button id="btnOnlineAct">Save to Online Mission Attendance</button>
<div class="uk-modal" id="dlg"><div class="uk-modal-dialog"><div class="uk-modal-content">Saved.</div>
<div class="uk-modal-footer"><button class="uk-modal-close uk-button uk-button-primary">OK</button></div></div></div>`, `
btnOnlineAct.onclick = async () => { await fetch('/api/attend', { method: 'POST' }); dlg.classList.add('uk-open'); };
document.querySelector('.uk-modal-close').onclick = () => dlg.classList.remove('uk-open');`);
}

export function startSite({ timerMs = 400, done = 0 } = {}) {
  const state = { timerMs, done, attended: false, swaps: 0, hearts: 0, replies: 0, logins: 0, badLogins: 0, sessions: new Set() };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const sid = /(?:^|; )sid=(\w+)/.exec(req.headers.cookie || '');
    const signedIn = sid && state.sessions.has(sid[1]);
    const send = (code, body, headers = {}) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', ...headers }); res.end(body); };
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const json = () => { try { return JSON.parse(body || '{}'); } catch (_) { return {}; } };
      if (req.method === 'POST' && url.pathname === '/api/login') {
        const b = json();
        if (b.id === CREDS.id && b.password === CREDS.password && b.key === CREDS.key) {
          state.logins++;
          const s = String(Math.random()).slice(2);
          state.sessions.add(s);
          return send(200, '{}', { 'set-cookie': `sid=${s}; Path=/` });
        }
        state.badLogins++;
        return send(403, '{}');
      }
      if (url.pathname === '/login.wmc') return send(200, loginPage());
      if (url.pathname === '/logout.wmc') { if (sid) state.sessions.delete(sid[1]); return send(302, '', { location: '/login.wmc' }); }
      if (url.pathname === '/yt') return send(200, page('YouTube', '<p>video</p>'));
      if (!signedIn) return send(302, '', { location: '/login.wmc' });
      if (req.method === 'POST' && url.pathname === '/api/done') { state.done = Math.max(state.done, json().n || 0); return send(200, '{}'); }
      if (req.method === 'POST' && url.pathname === '/api/swap') { state.swaps++; return send(200, '{}'); }
      if (req.method === 'POST' && url.pathname === '/api/icon') { const b = json(); if (b.type === 'heart') state.hearts++; else state.replies++; return send(200, '{}'); }
      if (req.method === 'POST' && url.pathname === '/api/attend') { state.attended = true; return send(200, '{}'); }
      if (url.pathname === '/main.wmc') return send(200, page('Home', '<a href="/onlineMissionStageMap.wmc">Online Mission</a> <a href="/logout.wmc">Logout</a>'));
      if (url.pathname === '/onlineMissionStageMap.wmc') return send(200, stageMapPage(state));
      if (url.pathname === '/onlineMission_v2.wmc') return send(200, attendancePage(state));
      return send(404, 'not found');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ url: `http://127.0.0.1:${server.address().port}`, state, close: () => new Promise((r) => server.close(r)) });
  }));
}
