// One panel for everything: a "My Memo" button in the corner opens it. Built in a shadow
// root so the site's styles never leak in. Other scripts fill its sections through MMH.panel.

(() => {
  if (window.top !== window || !window.MMH || MMH.panel) return;

  const host = document.createElement('div');
  host.id = 'mmh-root';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      /* Launcher and panel sit above My Memo's own bottom menu bar. */
      * { box-sizing: border-box; font-family: -apple-system, "Helvetica Neue", Arial, sans-serif; }
      .launcher {
        position: fixed; right: 16px; bottom: 76px; z-index: 2147483644;
        min-height: 48px; padding: 0 20px; border: 0; border-radius: 999px;
        background: #1f5fd6; color: #fff; font-size: 16px; font-weight: 700;
        box-shadow: 0 4px 14px rgba(0,0,0,.28); cursor: pointer;
      }
      .launcher .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 8px; background: #9ca3af; vertical-align: 1px; }
      .launcher .dot.ok { background: #4ade80; }
      .launcher .dot.warn { background: #fbbf24; }
      .panel {
        position: fixed; right: 16px; bottom: 136px; z-index: 2147483645;
        width: min(340px, calc(100vw - 32px)); max-height: calc(100vh - 170px); overflow: auto;
        background: #fff; color: #1a1a1a; border: 1px solid #d0d5dd; border-radius: 16px;
        box-shadow: 0 12px 36px rgba(0,0,0,.25); font-size: 15px; line-height: 1.4;
      }
      .panel[hidden] { display: none; }
      header { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px; background: #1f5fd6; color: #fff; border-radius: 15px 15px 0 0; }
      header strong { font-size: 16px; }
      section { padding: 12px 14px; border-top: 1px solid #eef0f3; }
      section:first-of-type { border-top: 0; }
      h3 { margin: 0 0 6px; font-size: 13px; letter-spacing: .4px; text-transform: uppercase; color: #525866; }
      .status { margin: 0 0 8px; }
      .buttons { display: flex; flex-wrap: wrap; gap: 8px; }
      button.act {
        min-height: 44px; padding: 0 16px; border-radius: 10px; border: 0; cursor: pointer;
        font-size: 15px; font-weight: 700; background: #1f5fd6; color: #fff;
      }
      button.act.quiet { background: #eef2fb; color: #1f3f8a; }
      button.act.stop { background: #fde2e1; color: #9b1c1c; }
      button:disabled { opacity: .5; cursor: default; }
      button:focus-visible, input:focus-visible { outline: 3px solid #f59e0b; outline-offset: 2px; }
      .close { background: transparent; color: #fff; border: 0; font-size: 22px; line-height: 1; width: 44px; height: 36px; cursor: pointer; border-radius: 8px; }
      .log { margin: 8px 0 0; padding: 8px 10px; max-height: 150px; overflow: auto; background: #f6f7f9; border-radius: 8px; font-size: 13px; color: #3f4450; list-style: none; }
      .log:empty { display: none; }
      .log li { margin: 1px 0; }
      form { display: flex; gap: 8px; margin-top: 4px; }
      input { flex: 1; min-width: 0; min-height: 44px; padding: 0 12px; font-size: 15px; border: 2px solid #b8c4dc; border-radius: 10px; }
      .reply { margin: 8px 0 0; white-space: pre-line; font-size: 14px; color: #1f2a44; }
      .reply:empty { display: none; }
      .hint { margin: 6px 0 0; font-size: 13px; color: #626a78; }
      footer { padding: 10px 14px 12px; font-size: 13px; color: #626a78; border-top: 1px solid #eef0f3; }
      kbd { font: 700 12px -apple-system, Arial, sans-serif; background: #f1f3f4; border: 1px solid #ccc; border-bottom-width: 2px; border-radius: 5px; padding: 1px 5px; }
    </style>
    <button class="launcher" aria-expanded="false" aria-controls="mmh-panel"><span class="dot" aria-hidden="true"></span>My Memo</button>
    <div class="panel" id="mmh-panel" role="dialog" aria-label="My Memo Helper" hidden>
      <header><strong>My Memo Helper</strong><button class="close" aria-label="Close">×</button></header>
      <section id="mission" aria-live="polite">
        <h3>Online Mission</h3>
        <p class="status">Checking…</p>
        <div class="buttons"></div>
        <ol class="log"></ol>
      </section>
      <section id="memo">
        <h3>Daily Activity Memo</h3>
        <p class="status" aria-live="polite">Checking…</p>
        <form>
          <input name="text" autocomplete="off" placeholder="door to door, online" aria-label="Memo, written like a Signal message">
          <button class="act" type="submit">Send</button>
        </form>
        <p class="reply" aria-live="polite"></p>
        <p class="hint">Same words as your Signal Note to Self, without "memo".</p>
      </section>
      <section id="more">
        <h3>More</h3>
        <div class="buttons">
          <button class="act quiet" type="button" data-page="guide">Guide</button>
          <button class="act quiet" type="button" data-page="settings">Settings</button>
          <button class="act quiet" type="button" data-page="history">Past videos</button>
          <button class="act quiet" type="button" data-page="group">Group record</button>
          <button class="act quiet" type="button" data-page="evaluations">Evaluations</button>
          <button class="act quiet" type="button" data-page="activity">Unit activity</button>
          <button class="act quiet" type="button" data-page="subjects">Education subjects</button>
          <button class="act quiet" type="button" data-page="records">More records</button>
        </div>
      </section>
      <footer>Press <kbd>H</kbd> to open or close this, <kbd>?</kbd> for all keys.</footer>
    </div>`;

  const panel = root.querySelector('.panel');
  const launcher = root.querySelector('.launcher');
  const setOpen = (open) => {
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    if (open) refresh();
  };
  launcher.addEventListener('click', () => setOpen(panel.hidden));
  root.querySelector('.close').addEventListener('click', () => setOpen(false));
  for (const b of root.querySelectorAll('[data-page]')) b.addEventListener('click', () => MMH.send({ type: 'open:page', page: b.dataset.page }));

  function section(id) {
    const s = root.getElementById(id);
    return {
      status(text) { s.querySelector('.status').textContent = text; },
      buttons(list) {
        const box = s.querySelector('.buttons');
        box.textContent = '';
        for (const b of list) {
          const el = document.createElement('button');
          el.className = 'act' + (b.kind ? ' ' + b.kind : '');
          el.textContent = b.label;
          el.disabled = !!b.disabled;
          el.addEventListener('click', b.onClick);
          box.appendChild(el);
        }
      },
      log(msg) {
        const ol = s.querySelector('.log');
        const li = document.createElement('li');
        li.textContent = msg;
        ol.appendChild(li);
        ol.scrollTop = ol.scrollHeight;
      },
      clearLog() { s.querySelector('.log').textContent = ''; },
    };
  }

  // ---- Daily Activity Memo section: status from the Mac helper, plus a type-in box ----

  const memo = section('memo');
  const reply = root.querySelector('.reply');
  const WORDS = { queued: 'waiting to be filled in', working: 'being filled in now', waiting: 'waiting for sign-in', saved: 'saved ✓', completed: 'completed ✓', failed: 'not saved ✗', cancelled: 'cancelled' };

  async function refresh() {
    const c = await MMH.send({ type: 'panel:status' });
    const dot = launcher.querySelector('.dot');
    if (!c || !c.ok || !c.status) {
      dot.className = 'dot warn';
      memo.status('The helper on your Mac is not answering, so messages cannot be filled in right now.');
      return;
    }
    dot.className = 'dot ok';
    const st = c.status;
    const job = st.jobs.find((j) => j.date === st.today && j.status !== 'cancelled');
    memo.status(job ? `Today: ${WORDS[job.status] || job.status}${job.detail && job.status === 'failed' ? ' (' + job.detail + ')' : ''}.`
      : st.skipped ? 'Today: skipped.' : `Today: nothing sent yet. Reminder at ${fmtTime(st.reminderTime)} if nothing comes in.`);
  }

  function fmtTime(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  }

  root.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = root.querySelector('input');
    const text = input.value.trim();
    if (!text) return;
    reply.textContent = 'Sending…';
    const r = await MMH.send({ type: 'panel:send', text });
    if (!r || r.error) reply.textContent = 'The helper on your Mac did not answer. ' + (r && r.error ? r.error : '');
    else {
      reply.textContent = r.reply || 'Done.';
      if (!/^Nothing saved/.test(r.reply || '')) input.value = '';
    }
    refresh();
  });

  (document.body || document.documentElement).appendChild(host);
  refresh();
  setInterval(() => { if (!panel.hidden) refresh(); }, 15000);

  MMH.panel = {
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(panel.hidden),
    isOpen: () => !panel.hidden,
    mission: section('mission'),
    memo,
    refresh,
    host,
  };
})();
