// The Online Mission, driven with Playwright. A port of extension/content/mission.js using the
// same shared selectors (extension/shared/mission-selectors.js), with these differences:
//  - it signs in itself (ID, password, Common Key from GitHub Actions secrets; Anthony's D1),
//  - videos: the YouTube window opens and is closed again; no YouTube Like, and the My Memo
//    heart is never pressed (it means "liked on YouTube"); the reply icon and Completed are,
//  - it proves the attendance save (confirm dialog seen, then a re-check once mapped).
// Boundary (Anthony's D2): it never overrides page visibility or focus, never shortens or skips
// the reading timer, never changes the user agent or hides navigator.webdriver.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PATHS, SEL, LOGIN, WORDS, itemUrl, finishedOnOpen } = require('../../extension/shared/mission-selectors.js');

const clean0 = (t) => String(t || '').split('\n')[0].slice(0, 120);

export class Stop extends Error {
  constructor(status, detail) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeoutMs, stepMs = 500) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (_) { /* page busy or navigating: keep waiting */ }
    if (Date.now() >= end) return null;
    await sleep(stepMs);
  }
}

const vis = (sel) => `${sel} >> visible=true`;

// Everything the loop needs to know about Today's Content, read in one go inside the page.
function pageState({ SEL: S, allDone }) {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const shown = (el) => {
    if (!el) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && el.getClientRects().length > 0;
  };
  const slide = $(S.activeSlide);
  const btn = $$(S.completeBtn).find((b) => b.offsetParent !== null);
  const timer = $(S.stayTimer);
  let item = null;
  if (slide) {
    const video = !!$(S.videoThumb, slide);
    const img = video && $(S.videoThumbImg, slide);
    item = {
      kind: video ? 'video' : 'reading',
      title: ((($(S.title, slide)) || {}).textContent || '').trim(),
      thumbSrc: img ? img.getAttribute('src') : null,
      dataKey: slide.getAttribute('data-key'),
    };
  }
  return {
    path: location.pathname,
    visibility: document.visibilityState,
    slide: !!slide,
    sliderShown: shown($(S.slider)),
    num: parseInt(($(S.currentNum) || {}).textContent, 10) || 0,
    isDone: !!(btn && btn.disabled),
    completeEnabled: !!(btn && !btn.disabled),
    allDone: new RegExp(allDone.source, allDone.flags).test(document.body ? document.body.innerText : ''),
    timerDone: !!(timer && timer.classList.contains(S.stayTimerDoneClass)),
    readingOpen: shown($(S.iframeLayer)),
    item,
  };
}

// "Mission N completed" reward pop-ups: press their Ok (the same rule as the extension).
// Returns what the pop-up said (short), or false when there was none.
function pressOk({ ok }) {
  const re = new RegExp(ok.source, ok.flags);
  const b = [...document.querySelectorAll('button, a, [role="button"]')]
    .find((x) => x.offsetParent !== null && re.test(x.textContent.trim()));
  if (!b) return false;
  const box = b.closest('.uk-modal-dialog, .uk-modal, [role="dialog"], .popup') || b.parentElement;
  const said = String((box && box.innerText) || '').replace(/\s+/g, ' ').replace(/\s*ok\s*$/i, '').trim().slice(0, 120);
  b.click();
  return said || 'Ok';
}

// Marks the WATV ID, password and Common Key boxes of the visible sign-in form (in that order
// around the password box), and its Login button. Returns only field names, never values.
function markLogin({ pinned, submitText }) {
  const shown = (el) => {
    if (!el) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && el.getClientRects().length > 0;
  };
  const describe = (i) => ({ tag: i.tagName.toLowerCase(), type: i.getAttribute('type') || '', name: i.name || '', id: i.id || '', placeholder: (i.placeholder || '').slice(0, 40) });
  const typed = (i) => ['', 'text', 'password', 'tel', 'number', 'email'].includes((i.getAttribute('type') || '').toLowerCase());
  let id; let pw; let key;
  if (pinned.id && pinned.password && pinned.commonKey) {
    id = document.querySelector(pinned.id); pw = document.querySelector(pinned.password); key = document.querySelector(pinned.commonKey);
  } else {
    pw = [...document.querySelectorAll('input[type="password"]')].find(shown);
    if (!pw) return { ok: false, why: 'no visible password box on the sign-in page' };
    let box = pw.parentElement;
    const fields = (root) => [...root.querySelectorAll('input')].filter((i) => typed(i) && shown(i));
    while (box && fields(box).length < 3) box = box.parentElement;
    if (!box) return { ok: false, why: 'the sign-in form does not have 3 boxes' };
    const list = fields(box);
    const at = list.indexOf(pw);
    id = list[at - 1]; key = list[at + 1];
  }
  if (!id || !pw || !key) return { ok: false, why: 'could not tell the ID, password and Common Key boxes apart' };
  id.setAttribute('data-mmh-login', 'id');
  pw.setAttribute('data-mmh-login', 'password');
  key.setAttribute('data-mmh-login', 'key');
  const re = new RegExp(submitText.source, submitText.flags);
  let root = key.form || key.parentElement;
  let btn = null;
  while (root && !btn) {
    btn = [...root.querySelectorAll('button, a, input[type="submit"], input[type="button"]')]
      .filter(shown).find((b) => re.test((b.textContent || b.value || '').trim())) || null;
    root = root.parentElement;
  }
  if (btn) btn.setAttribute('data-mmh-login', 'submit');
  return { ok: true, fields: [describe(id), describe(pw), describe(key)], submit: btn ? { tag: btn.tagName.toLowerCase(), id: btn.id || '', className: String(btn.className || '').slice(0, 60) } : null };
}

// The site's "Not available on PC" notice: find it, and close it with its own Close button.
function pcNotice({ notice }) {
  const re = new RegExp(notice.source, notice.flags);
  const shown = (el) => el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length > 0;
  const holders = [...document.querySelectorAll('div, section, dialog')].filter((el) => shown(el) && re.test(el.innerText || ''));
  if (!holders.length) return { seen: false, closed: false };
  const inner = holders[holders.length - 1];
  let root = inner;
  let close = null;
  while (root && !close) {
    close = [...root.querySelectorAll('button, a')].filter(shown).find((b) => /^close$|^닫기$/i.test(b.textContent.trim()));
    root = root.parentElement;
  }
  if (close) close.click();
  return { seen: true, closed: !!close };
}

export class MissionRunner {
  // page: a Playwright page. opts: { base, log, shot(name, {login}) }
  constructor(page, { base, log = () => {}, shot = async () => {}, readingLimitMs = 5 * 60 * 1000 }) {
    this.afterSave = null;
    Object.assign(this, { page, base, log, shot, readingLimitMs });
    this.dialogs = [];
    this.acceptConfirm = false;
    this.counts = { readings: 0, videos: 0, liked: 0 };
    this.items = [];
    page.on('dialog', async (d) => {
      this.dialogs.push({ type: d.type(), message: String(d.message()).slice(0, 200), at: Date.now() });
      try {
        if (d.type() === 'confirm' && !this.acceptConfirm) await d.dismiss();
        else await d.accept();
      } catch (_) { /* already handled */ }
    });
  }

  url(p) { return this.base + p; }
  path() { try { return new URL(this.page.url()).pathname; } catch (_) { return ''; } }
  state() { return this.page.evaluate(pageState, { SEL, allDone: { source: WORDS.allDone.source, flags: WORDS.allDone.flags } }); }
  pressOk() { return this.page.evaluate(pressOk, { ok: { source: WORDS.popupOk.source, flags: WORDS.popupOk.flags } }).catch(() => false); }
  async visible(sel, timeoutMs = 0) {
    const loc = this.page.locator(vis(sel)).first();
    if (!timeoutMs) return (await loc.count()) ? loc : null;
    try { await loc.waitFor({ state: 'visible', timeout: timeoutMs }); return loc; } catch (_) { return null; }
  }
  signedOut() { return [PATHS.login, PATHS.pin].includes(this.path()); }
  guardSignedIn(where) {
    if (this.signedOut()) throw new Stop('signed-out-failed', `My Memo signed out ${where}`);
  }

  // ---- sign in -------------------------------------------------------------------------------
  async signIn({ id, password, commonKey, pin }) {
    if (!id || !password || !commonKey) throw new Stop('stopped', 'MM_ID, MM_PASSWORD or MM_COMMON_KEY is not set');
    const page = this.page;
    await page.goto(this.url(PATHS.login), { waitUntil: 'domcontentloaded', timeout: 45000 });
    await sleep(1500);
    const notice = await page.evaluate(pcNotice, { notice: { source: LOGIN.pcNotice.source, flags: LOGIN.pcNotice.flags } });
    this.pcNotice = notice;
    if (notice.seen) this.log(`sign-in page shows "Not available on PC" (closed with its own button: ${notice.closed})`);
    await sleep(500);
    const map = await page.evaluate(markLogin, {
      pinned: { id: LOGIN.id, password: LOGIN.password, commonKey: LOGIN.commonKey },
      submitText: { source: LOGIN.submitText.source, flags: LOGIN.submitText.flags },
    });
    this.loginMap = map.ok ? { fields: map.fields, submit: map.submit } : { why: map.why };
    if (!map.ok) {
      await this.shot('login-form', { login: true });
      throw new Stop(notice.seen && !notice.closed ? 'blocked' : 'stopped', `sign-in form not understood: ${map.why}`);
    }
    // Values go straight into the boxes; they are never logged, traced or written anywhere.
    await page.fill('[data-mmh-login="id"]', id);
    await page.fill('[data-mmh-login="password"]', password);
    await page.fill('[data-mmh-login="key"]', commonKey);
    const before = this.dialogs.length;
    if (map.submit) await page.click('[data-mmh-login="submit"]');
    else await page.press('[data-mmh-login="key"]', 'Enter');
    const left = await waitFor(() => this.path() !== PATHS.login && this.path() !== '', 30000, 500);
    if (!left) {
      await this.shot('login-failed', { login: true });
      const said = this.dialogs.slice(before).map((d) => d.message).join(' | ');
      const onPage = await page.evaluate(() => {
        const d = [...document.querySelectorAll('.uk-modal.uk-open, [role="alert"], .alert, .error')].find((x) => x.getClientRects().length);
        return d ? d.innerText.trim().slice(0, 200) : '';
      }).catch(() => '');
      const why = said || onPage || 'still on the sign-in page after 30 seconds';
      const blocked = LOGIN.pcNotice.test(why) || /captcha|robot|blocked|차단/i.test(why);
      throw new Stop(blocked ? 'blocked' : 'signed-out-failed', `sign-in failed: ${why}`);
    }
    if (this.path() === PATHS.pin || (await page.locator('#chkPw').isVisible().catch(() => false))) await this.enterPin(pin);
    await sleep(1500);
    this.log(`signed in (now on ${this.path()})`);
  }

  // My Memo's 6-digit PIN screen (#chkPw, button "Confirmed" #btnChkPw), shown right after sign-in.
  // The PIN is typed once (Anthony, 2026-10-08); a refusal stops the run, it is never tried again.
  async enterPin(pin) {
    const page = this.page;
    if (!pin) {
      await this.shot('login-pin', { login: true });
      throw new Stop('signed-out-failed', 'sign-in led to the PIN screen and MM_PIN is not set');
    }
    const box = await this.visible('#chkPw', 10000);
    const btn = await this.visible('#btnChkPw', 5000);
    if (!box || !btn) {
      await this.shot('login-pin', { login: true });
      throw new Stop('signed-out-failed', 'the PIN screen did not show its PIN box and Confirmed button');
    }
    const before = this.dialogs.length;
    await page.fill('#chkPw', pin); // never logged, traced or written anywhere
    await btn.click();
    const left = await waitFor(async () => !this.signedOut() && !(await page.locator('#chkPw').isVisible().catch(() => false)), 20000, 500);
    if (!left) {
      await this.shot('login-pin-failed', { login: true });
      const said = this.dialogs.slice(before).map((d) => d.message).join(' | ');
      throw new Stop('signed-out-failed', `My Memo did not accept the PIN${said ? ': ' + said : ''}`);
    }
    this.log('PIN accepted');
  }

  // ---- Stage Map -> Today's Content ----------------------------------------------------------
  async openToday() {
    await this.page.goto(this.url(PATHS.stageMap), { waitUntil: 'domcontentloaded', timeout: 45000 });
    this.guardSignedIn('before the Stage Map opened');
    let st = null;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const stage = await this.visible(SEL.stageCurrent, 20000);
      if (!stage) throw new Stop('stopped', "today's stage was not found on the Stage Map");
      // A pop-up left open (such as the bonus box on every 7th stage: once an item of the day is
      // done, clicking the stage opens the box and My Memo says "Congratulations! You earned 5
      // bonus points!") covers the stage, so every later click would land on it (2026-10-13).
      const said = await this.pressOk();
      if (said) { this.lastPopup = said; this.log(`pop-up on the Stage Map closed with its Ok: ${said}`); await sleep(1000); }
      st = await this.state();
      if (!st.sliderShown) await stage.click({ timeout: 10000 }).catch(() => {});
      st = await waitFor(async () => {
        const p = await this.pressOk();
        if (p) { this.lastPopup = p; this.log(`pop-up on the Stage Map closed with its Ok: ${p}`); }
        const s = await this.state();
        return s.slide || s.allDone ? s : null;
      }, 8000);
      if (st) break;
    }
    if (!st) throw new Stop('stopped', `Today's Content did not open${this.lastPopup ? ` (My Memo said: ${this.lastPopup})` : ''}`);
    // The item's Completed button is drawn a moment after its slide; read the state again then.
    await sleep(1500);
    st = await this.state();
    this.visibility = st.visibility;
    return st;
  }

  // ---- items -----------------------------------------------------------------------------------
  async doReading(n) {
    const slide = this.page.locator(SEL.activeSlide);
    const thumb = (await slide.locator(vis(SEL.readingThumb)).count()) ? slide.locator(vis(SEL.readingThumb)).first()
      : slide.locator(vis(SEL.readingRow)).first();
    await thumb.click({ timeout: 10000 });
    // The timer label keeps "complete" from the previous reading, so wait for it to reset first.
    const started = await waitFor(async () => !(await this.state()).timerDone, 15000, 300);
    if (!started) throw new Stop('stopped', `item ${n}: the reading timer did not start`);
    // The site's own 1:00 timer, waited out in full. Nothing here touches it.
    const done = await waitFor(async () => (await this.state()).timerDone, this.readingLimitMs, 1000);
    if (!done) {
      const st = await this.state().catch(() => ({}));
      throw new Stop('stopped', `item ${n}: the reading timer did not finish (page ${st.visibility || 'unknown'})`);
    }
    await sleep(1500);
    await this.closeReading(n);
    // Readings mark themselves done once the timer finishes; Completed is only a fallback.
    const st = await this.state();
    if (!st.isDone && st.completeEnabled) await this.page.locator(vis(SEL.completeBtn)).first().click({ timeout: 10000 });
    this.counts.readings++;
    return null;
  }

  // Close the reading window with its own "← Close". My Memo's "Mission 7 completed / Score x2"
  // and "Mission 10 completed" pop-ups come up over it as the timer ends, so press their Ok first;
  // a window left open covers Refresh (2026-10-12 to 16: "locator.click: Timeout" after item 7).
  async closeReading(n) {
    await waitFor(() => this.pressOk(), 2000, 300);
    for (let attempt = 0; attempt < 4; attempt++) {
      await this.pressOk();
      if (!(await this.state()).readingOpen) return;
      const back = await this.visible(SEL.iframeBack);
      if (back) await back.click({ timeout: 3000 }).catch(() => {});
      if (await waitFor(async () => !(await this.state()).readingOpen, 3000, 300)) return;
    }
    throw new Stop('stopped', `item ${n}: the reading window did not close`);
  }

  async doVideo() {
    const page = this.page;
    const popup = page.waitForEvent('popup', { timeout: 15000 }).catch(() => null);
    await page.locator(SEL.activeSlide).locator(vis(SEL.videoThumb)).first().click({ timeout: 10000 });
    const win = await popup;
    let opened = null;
    if (win) {
      await win.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
      opened = win.url() && win.url() !== 'about:blank' ? win.url() : null;
      await sleep(3000);
      await win.close().catch(() => {});
      await page.bringToFront().catch(() => {});
    }
    // No YouTube Like in the cloud (no Google session; Anthony's D3), so the heart, which means
    // "liked on YouTube", stays off. The reply icon is pressed as on the Mac (his 2026-09-30 choice).
    const reply = await this.visible(SEL.reply);
    if (reply && !(await reply.evaluate((el, on) => el.classList.contains(on), SEL.iconOnClass))) {
      await reply.click({ timeout: 10000 }).catch(() => {});
      await sleep(700);
    }
    const st = await this.state();
    if (!st.isDone && st.completeEnabled) await page.locator(vis(SEL.completeBtn)).first().click({ timeout: 10000 });
    this.counts.videos++;
    return { url: opened, result: 'Like skipped (cloud)' };
  }

  // The same loop as mission.js run(): only ever Refresh a finished item.
  async runItems() {
    for (let guard = 0; guard < 15; guard++) {
      this.guardSignedIn('during the run');
      await this.pressOk();
      let st = await this.state();
      const n = st.num;
      if (!st.isDone && !st.allDone) {
        const item = { kind: st.item ? st.item.kind : 'reading', title: st.item ? st.item.title : '', url: st.item ? itemUrl({ video: st.item.kind === 'video', thumbSrc: st.item.thumbSrc, dataKey: st.item.dataKey }) : '' };
        this.log(`${String(n).padStart(2, '0')}/10 [${item.kind}] ${item.title.slice(0, 40)}`);
        const v = item.kind === 'video' ? await this.doVideo() : await this.doReading(n);
        const ok = await waitFor(async () => { const s = await this.state(); return s.isDone || s.allDone; }, 8000);
        if (!ok) throw new Stop('stopped', `item ${n} was not marked done`);
        this.items.push({ n, kind: item.kind, title: item.title.slice(0, 300), url: (v && v.url) || item.url, result: v ? v.result : null, at: new Date().toISOString() });
        this.log('  done');
      }
      await sleep(1000);
      await this.pressOk();
      st = await this.state();
      if (n >= 10 || st.allDone) return;
      if (st.readingOpen) await this.closeReading(n);
      let moved = null;
      for (let attempt = 0; attempt < 2 && !moved; attempt++) {
        if (!(await this.state()).isDone) break;
        await this.page.locator(vis(SEL.refresh)).first().click({ timeout: 10000 });
        moved = await waitFor(async () => { await this.pressOk(); const s = await this.state(); return s.num !== n || s.allDone; }, 15000);
      }
      if (!moved) throw new Stop('stopped', `Refresh did not move past item ${n}`);
      await sleep(800);
    }
    throw new Stop('stopped', 'it went round too many times');
  }

  // ---- attendance --------------------------------------------------------------------------------
  async leaveToday() {
    await waitFor(() => this.pressOk(), 5000);
    await sleep(1000);
    await this.pressOk();
    if ((await this.state().catch(() => ({}))).readingOpen) await this.closeReading(10);
    const close = await this.visible(SEL.contentClose);
    if (close) { await close.click({ timeout: 10000 }).catch(() => {}); await sleep(1200); }
    const back = await this.visible(SEL.back);
    if (back) {
      await back.click({ timeout: 10000 }).catch(() => {});
      await waitFor(() => this.path() === PATHS.attendance, 15000);
    }
    if (this.path() !== PATHS.attendance) {
      await this.page.goto(this.url(PATHS.attendance), { waitUntil: 'domcontentloaded', timeout: 45000 });
    }
    this.guardSignedIn('before attendance was saved');
  }

  // Press "Save to Online Mission Attendance", require My Memo's confirm dialog, then re-check.
  async saveAttendance() {
    const save = await this.visible(SEL.saveAttendance, 15000);
    if (!save) throw new Stop('stopped', 'attendance not saved ("Save to Online Mission Attendance" was not found)');
    await this.closePurpose();
    const before = this.dialogs.length;
    this.acceptConfirm = true;
    let text = '';
    try {
      // A late "Mission 10 completed" pop-up can still cover Save (2026-11-01 and 11-02: the first run
      // stopped with "locator.click: Timeout"). Press its Ok and try Save once more.
      await this.pressOk();
      await save.click({ timeout: 10000 }).catch(async (e) => {
        // If My Memo already answered (the click did land), never press Save a second time.
        if (this.dialogs.length > before || (await this.visible(SEL.attendanceOk, 1000))) return;
        this.log(`Save click did not land (${String(e.message).split('\n')[0].slice(0, 80)}); pressing pop-up Oks and trying once more`);
        await this.pressOk();
        await this.closePurpose();
        await save.click({ timeout: 10000 });
      });
      const ok = await this.visible(SEL.attendanceOk, 20000);
      if (ok) {
        text = await this.page.evaluate(({ open, content }) => {
          const d = [...document.querySelectorAll(open)].find((x) => x.getClientRects().length);
          const c = d && (d.querySelector(content) || d);
          return c ? c.innerText.trim().slice(0, 200) : '';
        }, { open: SEL.openDialog, content: SEL.dialogContent }).catch(() => '');
        // The answer is read before Ok is pressed, so a stuck Ok never loses a "Saved".
        await ok.click({ timeout: 10000 }).catch(async () => {
          this.log('the Ok of the Save answer did not take a click; pressing it on the page');
          await ok.evaluate((el) => el.click()).catch(() => {});
        });
      } else {
        const native = this.dialogs.slice(before);
        if (!native.length) {
          // What was on screen instead (2026-11-04: Save landed but no answer the runner knows).
          // Kept in the record as afterSave; short UI text only, never the whole page.
          this.afterSave = await this.describeScreen();
          throw new Stop('stopped', 'attendance not confirmed (no dialog after Save)');
        }
        text = native.map((d) => d.message).join(' | ');
      }
      await sleep(1500);
      await this.pressOk();
    } finally {
      this.acceptConfirm = false;
    }
    // Only My Memo's "Saved" is a save; "Save failed" or a date refusal is not.
    if (!WORDS.attendanceSaved.test(text.trim())) throw new Stop('stopped', `attendance not saved: My Memo said "${text || 'nothing'}"`);
    let confirmed = null;
    if (SEL.attendanceSavedMarker) {
      await this.page.goto(this.url(PATHS.attendance), { waitUntil: 'domcontentloaded', timeout: 45000 });
      confirmed = !!(await this.visible(SEL.attendanceSavedMarker, 10000));
    }
    return { text: text || null, confirmed };
  }

  // A short, plain description of the attendance page after Save: where we are, the Save button's
  // state and what covers it, any visible pop-up, alert or toast, and the text right around Save.
  // Every piece is cut short, so the record never holds the page itself.
  async describeScreen() {
    return this.page.evaluate(({ save, purpose }) => {
      const clean = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
      const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
      const name = (el) => el ? clean(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : ''), 80) : null;
      const btn = document.querySelector(save);
      let coveredBy = null;
      if (shown(btn)) {
        const r = btn.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (top && top !== btn && !btn.contains(top)) coveredBy = name(top);
      }
      const popSel = '.uk-modal.uk-open, .uk-notification-message, [role="dialog"], [role="alert"], .swal2-popup, .modal.show, .modal.in, .alert, .toast, .layer, .popup, .pop, .dim';
      const popups = [...document.querySelectorAll(popSel)].filter(shown).slice(0, 5)
        .map((el) => ({ el: name(el), text: clean(el.innerText, 150) }));
      // The text around Save: its container (up to 2 levels, never the whole page) and its neighbours.
      let box = btn;
      for (let i = 0; box && i < 2 && box.parentElement && box.parentElement !== document.body; i++) box = box.parentElement;
      const around = box ? [box.previousElementSibling && box.previousElementSibling.previousElementSibling, box.previousElementSibling,
        box !== btn ? box : null, box.nextElementSibling].filter((el) => el && shown(el) && el.tagName !== 'SCRIPT') : [];
      const nearText = clean(around.map((el) => clean(el.innerText, 120)).filter(Boolean).join(' | '), 200);
      const buttons = [...document.querySelectorAll('button, a.btn, a[class*="btn"], input[type="button"]')].filter(shown)
        .map((b) => clean(b.innerText || b.value, 40)).filter(Boolean).slice(0, 15);
      return {
        path: location.pathname,
        saveButton: btn ? { visible: shown(btn), disabled: !!btn.disabled, text: clean(btn.innerText, 60), coveredBy } : null,
        purposeOpen: shown(document.querySelector(purpose)),
        popups,
        nearSave: nearText || null,
        buttons,
      };
    }, { save: SEL.saveAttendance, purpose: SEL.purposePage }).catch((e) => ({ error: clean0(e.message) }));
  }

  // The "Purpose of Online Mission" sheet over the attendance page: closed with its own Close, as a
  // person does once (My Memo then remembers it in a cookie). Until then it covers Save.
  async closePurpose() {
    const open = () => this.page.evaluate((S) => {
      const el = document.querySelector(S);
      return !!(el && getComputedStyle(el).display !== 'none' && el.getClientRects().length);
    }, SEL.purposePage).catch(() => false);
    for (let attempt = 0; attempt < 3 && (await open()); attempt++) {
      const close = await this.visible(SEL.purposeClose);
      if (close) await close.click({ timeout: 5000 }).catch(() => {});
      if (await waitFor(async () => !(await open()), 3000, 300)) { this.log('"Purpose of Online Mission" closed with its own Close'); return; }
    }
    if (await open()) throw new Stop('stopped', 'attendance not saved (the "Purpose of Online Mission" page would not close)');
  }

  // ---- probe (read only) --------------------------------------------------------------------------
  async mapSelectors() {
    return this.page.evaluate((S) => {
      const out = {};
      for (const [k, v] of Object.entries(S)) {
        if (typeof v !== 'string' || /Class$/.test(k)) continue;
        const all = [...document.querySelectorAll(v)];
        out[k] = { found: all.length, visible: all.filter((x) => x.getClientRects().length > 0).length };
      }
      return out;
    }, SEL);
  }

  // What the attendance page shows, to map "already saved" (no clicks).
  async mapAttendance() {
    await this.page.goto(this.url(PATHS.attendance), { waitUntil: 'domcontentloaded', timeout: 45000 });
    this.guardSignedIn('on the attendance page');
    await sleep(2000);
    return this.page.evaluate((S) => {
      const shown = (el) => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
      const b = document.querySelector(S.saveAttendance);
      const short = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      const buttons = [...document.querySelectorAll('button, a.btn, a[class*="btn"], input[type="button"]')]
        .filter(shown).map((x) => ({ text: short(x.textContent || x.value), id: x.id || '', className: short(x.className) })).slice(0, 25);
      const hints = [...document.querySelectorAll('body *')]
        .filter((el) => el.children.length === 0 && shown(el) && /attend|saved|complete|출석|완료|저장/i.test(el.textContent || ''))
        .map((el) => ({ tag: el.tagName.toLowerCase(), className: short(el.className), text: short(el.textContent) })).slice(0, 25);
      return {
        saveButton: b ? { visible: shown(b), disabled: !!b.disabled || /disabled/.test(b.className), text: short(b.textContent || b.value), className: short(b.className) } : null,
        buttons,
        hints,
      };
    }, SEL);
  }

  async signOut() {
    let link = await this.visible(LOGIN.logout);
    if (!link) {
      await this.page.goto(this.url(PATHS.home), { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      link = await this.visible(LOGIN.logout, 5000);
    }
    if (!link) return false;
    await link.click({ timeout: 10000 }).catch(() => {});
    return !!(await waitFor(() => this.signedOut(), 10000));
  }
}
