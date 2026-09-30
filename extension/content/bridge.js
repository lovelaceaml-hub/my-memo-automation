// Runs inside the My Memo page itself (MAIN world) so the helper can use the page's own
// functions and catch the YouTube tabs it opens. Talks to the helper's content scripts only
// through two DOM events: mmh:call in, mmh:reply out.

(() => {
  if (window.__mmhBridge) return;
  window.__mmhBridge = true;

  // While the autopilot is on a video item, open YouTube in a background tab through the
  // extension instead of a pop-up (a scripted click cannot open pop-ups, and a foreground
  // tab would hide My Memo and pause its reading timer).
  const nativeOpen = window.open;
  window.open = function (url) {
    try {
      if (document.documentElement.dataset.mmhVideo === '1' && url && /youtu/.test(String(url))) {
        document.dispatchEvent(new CustomEvent('mmh:open', { detail: String(new URL(url, location.href)) }));
        return { closed: false, close() {}, focus() {}, blur() {}, postMessage() {}, location: {} };
      }
    } catch (e) { /* fall through to the real window.open */ }
    return nativeOpen.apply(this, arguments);
  };

  // While the helper works a job in this tab, the page's own alert() boxes (My Memo's entry form
  // uses them for mistakes) would freeze a background tab. Catch them and pass the words on.
  const nativeAlert = window.alert;
  window.alert = function (msg) {
    if (document.documentElement.dataset.mmhJob === '1') {
      document.dispatchEvent(new CustomEvent('mmh:alert', { detail: String(msg) }));
      return undefined;
    }
    return nativeAlert.apply(this, arguments);
  };

  // Only these page functions may be called, and only with plain data.
  const CALLABLE = new Set(['commonNewWindow', 'getPreacherAct']);

  document.addEventListener('mmh:call', (e) => {
    let req;
    try { req = JSON.parse(e.detail); } catch (_) { return; }
    const out = { id: req.id, result: null, error: null };
    try {
      if (req.get === 'majors') {
        out.result = (window.g_bookmarkData || [])
          .filter((b) => +b.CD > 0)
          .map((b) => ({ cd: +b.CD, name: String(b.ACT || '') }));
      } else if (CALLABLE.has(req.fn) && typeof window[req.fn] === 'function') {
        window[req.fn].apply(window, req.args || []);
        out.result = 'ok';
      } else {
        out.error = 'not-available';
      }
    } catch (err) {
      out.error = String((err && err.message) || err);
    }
    document.dispatchEvent(new CustomEvent('mmh:reply', { detail: JSON.stringify(out) }));
  });
})();
