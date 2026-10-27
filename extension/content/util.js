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

  // When the extension updates itself, a page that was already open keeps this old script, which
  // can no longer reach the worker: its buttons would do nothing. Say so once, with a way out.
  // Styled inline, because the old page doesn't get the new keys.css either.
  let staleShown = false;
  function stale() {
    if (staleShown || !document.body) return;
    staleShown = true;
    const bar = document.createElement('div');
    bar.setAttribute('role', 'alert');
    bar.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483647;display:flex;flex-wrap:wrap;align-items:center;gap:10px;' +
      'padding:12px 14px;border-radius:12px;background:#1a1d24;color:#fff;font:15px/1.4 -apple-system,Arial,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.3)';
    bar.append('The My Memo helper was just updated. Reload this page to use its buttons.');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Reload page';
    b.style.cssText = 'min-height:44px;padding:0 16px;border:0;border-radius:10px;background:#5b8def;color:#0b1020;font:inherit;font-weight:700;cursor:pointer';
    b.addEventListener('click', () => location.reload());
    bar.append(b);
    document.body.append(bar);
  }

  // Messages to the background worker. Resolves null if the extension was just reloaded.
  async function send(msg) {
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (e) {
      if (!(chrome.runtime && chrome.runtime.id) || /context invalidated/i.test((e && e.message) || '')) stale();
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
