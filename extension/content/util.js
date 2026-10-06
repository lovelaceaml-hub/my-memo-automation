// Shared helpers for the My Memo content scripts. Everything hangs off one global, MMH.

(() => {
  if (window.top !== window || window.MMH) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function waitFor(fn, timeoutMs, stepMs = 500) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      try {
        const v = await fn(); // fn may be sync or async
        if (v) return v;
      } catch (_) { /* keep waiting */ }
      await sleep(stepMs);
    }
    return null;
  }

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];

  // True when the element is actually drawn (works for fixed-position dialogs too).
  function shown(el) {
    if (!el) return false;
    const s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0;
  }
  const visible = (sel) => $$(sel).find(shown) || null;

  // Messages to the background worker. Resolves null if the extension was just reloaded.
  async function send(msg) {
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (_) {
      return null;
    }
  }

  // Call an allowed function inside the page (see bridge.js).
  let seq = 0;
  function bridge(req, timeoutMs = 5000) {
    return new Promise((resolve) => {
      const id = `r${++seq}-${Date.now()}`;
      const onReply = (e) => {
        let d;
        try { d = JSON.parse(e.detail); } catch (_) { return; }
        if (d.id !== id) return;
        document.removeEventListener('mmh:reply', onReply);
        clearTimeout(timer);
        resolve(d);
      };
      const timer = setTimeout(() => {
        document.removeEventListener('mmh:reply', onReply);
        resolve({ error: 'timeout' });
      }, timeoutMs);
      document.addEventListener('mmh:reply', onReply);
      document.dispatchEvent(new CustomEvent('mmh:call', { detail: JSON.stringify({ ...req, id }) }));
    });
  }

  // The site's UIkit dialogs ("Saved", error messages, ...).
  const openDialog = () => $$('.uk-modal.uk-open').find(shown) || null;
  const dialogText = () => {
    const d = openDialog();
    const c = d && ($('.uk-modal-content', d) || d);
    return c ? c.innerText.trim() : '';
  };
  function closeDialog() {
    const d = openDialog();
    const b = d && ($('.uk-modal-footer button, .uk-modal-footer .uk-button', d) || $('.uk-modal-close', d));
    if (b) b.click();
    return !!b;
  }

  // The OK/Confirm button of a UIkit confirm dialog (never its Cancel).
  function confirmDialog() {
    const d = openDialog();
    if (!d) return false;
    const b = $('.js-modal-confirm', d) || $$('.uk-modal-footer button, .uk-modal-footer .uk-button', d)
      .find((x) => !/cancel|no\b/i.test(x.textContent) && !x.classList.contains('js-modal-confirm-cancel'));
    if (b) b.click();
    return !!b;
  }

  // Local calendar date (the Mac is on church time).
  const today = () => new Date().toLocaleDateString('en-CA');
  // Signed out: My Memo shows its sign-in or PIN screen at either of these addresses.
  const onLoginPage = ['/login.wmc', '/chk_personal_pwd.wmc'].includes(location.pathname);

  function label(ymd) {
    return new Date(ymd + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'mmk-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  window.MMH = { sleep, waitFor, $, $$, shown, visible, send, bridge, openDialog, dialogText, closeDialog, confirmDialog, today, label, toast, onLoginPage };
})();
