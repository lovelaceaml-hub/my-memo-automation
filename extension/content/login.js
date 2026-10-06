// My Memo's PIN screen. When Chrome is signed out, My Memo usually asks only for the 6-digit
// personal PIN (#chkPw, "Confirmed" #btnChkPw). The PIN comes from the Mac's Keychain through
// the companion; this types it in once and presses Confirmed. One try per 10 minutes: if My Memo
// is still on the PIN screen afterwards, it stops and the Signal warning says so.
//
// The full sign-in screen (WATV ID, password, common key) is never touched: Anthony signs in there.
//
// If the page opens on the full sign-in screen, it keeps watching for 30 minutes in case My Memo
// switches to the PIN screen without loading a new page.
//
// MMH.loginGate resolves false when nobody is signing in automatically, so mission.js and memo.js
// can send their usual "signed out" warning. After a good PIN My Memo leaves this page and the
// gate never resolves here; the scripts on the next page carry on (pendingAutorun, waiting jobs).

(() => {
  if (window.top !== window || !window.MMH) return;
  const { sleep, waitFor, visible, send } = MMH;
  const context = location.hash === '#mmh-autorun' ? 'autorun' : 'memo';

  // Typed the way a person would, so the page's own listeners see the value.
  function enter(input, pin) {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, pin);
    for (const type of ['input', 'change', 'keyup']) input.dispatchEvent(new Event(type, { bubbles: true }));
  }

  // Each step goes to the Mac's helper.log, so a failure can be traced. Never the PIN.
  const trace = (step) => send({ type: 'login:trace', step });

  async function run() {
    if (!MMH.onLoginPage) return false;
    trace('page:' + location.pathname.replace(/\W/g, ''));
    const input = await waitFor(() => visible('#chkPw'), 5000);
    if (!input || !visible('#btnChkPw')) {
      // The full sign-in screen: Anthony signs in himself. My Memo may switch this page to the PIN
      // screen later (after his ID and password, or by itself), so keep watching while it is open.
      trace('full-sign-in-screen');
      watchForPin();
      return false;
    }
    return enterPin(input);
  }

  function watchForPin() {
    (async () => {
      const input = await waitFor(() => visible('#btnChkPw') && visible('#chkPw'), 30 * 60 * 1000, 1000);
      if (!input) return;
      trace('pin-screen-appeared');
      await enterPin(input);
    })().catch((e) => trace('error:' + (e && e.name)));
  }

  async function enterPin(input) {
    trace('asking:' + location.pathname.replace(/\W/g, ''));
    const r = await send({ type: 'login:pin' });
    if (r && r.reason === 'busy') {
      // Another tab is entering the PIN. If that works, this tab follows it in.
      const ok = await waitFor(async () => ((await send({ type: 'login:state' })) || {}).signedIn, 45000, 1500);
      if (ok) { location.href = '/main.wmc'; return new Promise(() => {}); }
      return false;
    }
    if (!r || !r.ok) {
      if (r && r.reason === 'unavailable') await send({ type: 'login:failed', reason: 'pin-unavailable', context });
      return false; // 'off' (no Keychain item) and 'cooldown' get the plain warning
    }

    // A wrong PIN may come back as an alert() box; bridge.js catches those while mmhJob is set.
    document.documentElement.dataset.mmhJob = '1';
    let alerted = false;
    document.addEventListener('mmh:alert', () => { alerted = true; });
    enter(input, r.pin);
    await sleep(300);
    visible('#btnChkPw').click();
    trace('pin-entered');

    // A good PIN moves My Memo to its home page and this script goes with it.
    // Still here after an alert or 20 seconds: My Memo did not take it.
    await waitFor(() => alerted, 20000);
    input.value = '';
    trace(alerted ? 'pin-rejected-alert' : 'still-on-pin-screen');
    await send({ type: 'login:failed', reason: 'pin-rejected', context });
    return false;
  }

  MMH.loginGate = run().catch((e) => { trace('error:' + (e && e.name)); return false; });
})();
