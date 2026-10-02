// My Memo Easy Keys
// Single-key shortcuts for moving around mm.watv.org without repeated clicking.
// Keys only work when you are not typing in a text box.

(() => {
  if (window.top !== window || window.__mmkLoaded) return;
  window.__mmkLoaded = true;

  const HINT_LETTERS = "asdfjklghqwertyuiopzxcvbnm";
  const MAX_RECENT = 10;

  // ---------- storage (pinned and recent pages) ----------

  const store = {
    get(key) {
      return new Promise((resolve) => {
        try {
          chrome.storage.local.get(key, (r) => resolve((r && r[key]) || []));
        } catch (_) {
          resolve(JSON.parse(localStorage.getItem("mmk-" + key) || "[]"));
        }
      });
    },
    set(key, value) {
      try {
        chrome.storage.local.set({ [key]: value });
      } catch (_) {
        localStorage.setItem("mmk-" + key, JSON.stringify(value));
      }
    },
  };

  function pageName() {
    const heading = document.querySelector("h1, h2, .title, .tit, .page-title, header h3");
    const text = heading && heading.innerText.trim();
    if (text && text.length < 60) return text;
    const path = location.pathname.replace(/^\//, "").replace(/\.wmc$/, "");
    return (document.title || "My Memo") + (path ? " (" + path + ")" : "");
  }

  async function rememberVisit() {
    const recent = (await store.get("recent")).filter((p) => p.url !== location.href);
    recent.unshift({ url: location.href, name: pageName() });
    store.set("recent", recent.slice(0, MAX_RECENT));
  }

  // ---------- small helpers ----------

  function isTyping(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (el.isContentEditable) return true;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      const t = (el.type || "text").toLowerCase();
      return !["button", "submit", "checkbox", "radio", "reset", "image"].includes(t);
    }
    return false;
  }

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0";
  }

  function toast(msg) {
    const t = document.createElement("div");
    t.className = "mmk-toast";
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }

  function labelFor(el) {
    const text = (el.innerText || el.value || el.getAttribute("aria-label") || el.title || el.alt || "")
      .replace(/\s+/g, " ")
      .trim();
    if (text) return text.slice(0, 70);
    const img = el.querySelector && el.querySelector("img[alt]");
    return img ? img.alt : "";
  }

  function clickables() {
    const sel = [
      "a[href]", "button", "select", "summary", "label[for]",
      "input:not([type=hidden])", "textarea",
      "[onclick]", "[role=button]", "[role=link]", "[role=tab]", "[role=menuitem]",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");
    const seen = new Set();
    const out = [];
    document.querySelectorAll(sel).forEach((el) => {
      if (el.closest(".mmk-backdrop, .mmk-badge")) return;
      if (seen.has(el) || !isVisible(el)) return;
      // Skip an element whose parent is already a clickable in the list.
      for (let p = el.parentElement; p; p = p.parentElement) if (seen.has(p)) return;
      seen.add(el);
      out.push(el);
    });
    return out;
  }

  function activate(el) {
    if (isTyping(el)) {
      el.focus();
      return;
    }
    el.focus && el.focus({ preventScroll: true });
    el.click();
  }

  // ---------- F: click-by-letters ----------

  let hintState = null;

  function makeLabels(count) {
    const L = HINT_LETTERS;
    if (count <= L.length) return L.slice(0, count).split("");
    const labels = [];
    for (const a of L) for (const b of L) {
      labels.push(a + b);
      if (labels.length === count) return labels;
    }
    return labels;
  }

  function showHints() {
    const els = clickables();
    if (!els.length) return toast("Nothing to click on this screen");
    const labels = makeLabels(els.length);
    const items = els.map((el, i) => {
      const r = el.getBoundingClientRect();
      const tag = document.createElement("div");
      tag.className = "mmk-hint";
      tag.textContent = labels[i];
      tag.style.left = Math.max(0, r.left - 4) + "px";
      tag.style.top = Math.max(0, r.top - 4) + "px";
      document.body.appendChild(tag);
      return { el, label: labels[i], tag };
    });
    hintState = { items, typed: "" };
  }

  function clearHints() {
    if (!hintState) return;
    hintState.items.forEach((h) => h.tag.remove());
    hintState = null;
  }

  function hintKey(e) {
    if (e.key === "Escape") return clearHints();
    if (e.key === "Backspace") hintState.typed = hintState.typed.slice(0, -1);
    else if (e.key.length === 1 && /[a-z]/i.test(e.key)) hintState.typed += e.key.toLowerCase();
    else return;
    const typed = hintState.typed;
    const matches = hintState.items.filter((h) => h.label.startsWith(typed));
    if (!matches.length) return clearHints();
    const exact = matches.find((h) => h.label === typed);
    if (exact) {
      clearHints();
      return activate(exact.el);
    }
    hintState.items.forEach((h) => {
      const show = h.label.startsWith(typed);
      h.tag.style.display = show ? "" : "none";
      if (show) h.tag.innerHTML = '<span class="mmk-typed">' + typed + "</span>" + h.label.slice(typed.length);
    });
  }

  // ---------- G: Go-to panel ----------

  let panel = null;

  function closePanel() {
    if (panel) panel.remove();
    panel = null;
  }

  async function openGoTo() {
    closePanel();
    const pinned = await store.get("pinned");
    const recent = (await store.get("recent")).filter((r) => r.url !== location.href);
    const onScreen = clickables()
      .filter((el) => el.matches("a[href], [role=link], [role=tab], [role=menuitem], [onclick], button"))
      .map((el) => ({ el, name: labelFor(el) }))
      .filter((x) => x.name.length > 1);

    panel = document.createElement("div");
    panel.className = "mmk-backdrop";
    panel.innerHTML =
      '<div class="mmk-panel" role="dialog" aria-label="Go to">' +
      "<h2>Go to</h2>" +
      '<input class="mmk-search" placeholder="Type a few letters, then Enter. Or press a number." />' +
      '<div class="mmk-list"></div>' +
      '<p class="mmk-tip">Arrow keys move, Enter opens, Esc closes. Press P on any page to pin it here.</p>' +
      "</div>";
    document.body.appendChild(panel);
    panel.addEventListener("mousedown", (e) => { if (e.target === panel) closePanel(); });

    const search = panel.querySelector(".mmk-search");
    const list = panel.querySelector(".mmk-list");
    let rows = [];
    let active = 0;

    const all = [
      ...pinned.map((p) => ({ kind: "Pinned pages", name: p.name, go: () => (location.href = p.url), url: p.url })),
      ...recent.map((p) => ({ kind: "Recent pages", name: p.name, go: () => (location.href = p.url) })),
      ...onScreen.map((x) => ({ kind: "Buttons and links on this screen", name: x.name, go: () => activate(x.el) })),
    ];

    function render() {
      const q = search.value.trim().toLowerCase();
      const shown = all.filter((x) => !q || x.name.toLowerCase().includes(q));
      list.innerHTML = "";
      rows = [];
      let lastKind = null;
      shown.forEach((item, i) => {
        if (item.kind !== lastKind) {
          const h = document.createElement("h3");
          h.textContent = item.kind;
          list.appendChild(h);
          lastKind = item.kind;
        }
        const row = document.createElement("div");
        row.className = "mmk-row";
        const num = document.createElement("span");
        num.className = "mmk-num";
        num.textContent = i < 9 ? String(i + 1) : "";
        const label = document.createElement("span");
        label.className = "mmk-label";
        label.textContent = item.name;
        row.append(num, label);
        if (item.kind === "Pinned pages") {
          const rm = document.createElement("button");
          rm.className = "mmk-remove";
          rm.title = "Unpin";
          rm.textContent = "x";
          rm.addEventListener("click", async (e) => {
            e.stopPropagation();
            const left = (await store.get("pinned")).filter((p) => p.url !== item.url);
            store.set("pinned", left);
            toast("Unpinned");
            openGoTo();
          });
          row.appendChild(rm);
        }
        row.addEventListener("click", () => { closePanel(); item.go(); });
        list.appendChild(row);
        rows.push({ row, item });
      });
      if (!shown.length) list.innerHTML = '<p class="mmk-empty">No matches.</p>';
      active = 0;
      highlight();
    }

    function highlight() {
      rows.forEach((r, i) => r.row.classList.toggle("mmk-active", i === active));
      if (rows[active]) rows[active].row.scrollIntoView({ block: "nearest" });
    }

    search.addEventListener("input", render);
    search.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); return closePanel(); }
      if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(active + 1, rows.length - 1); return highlight(); }
      if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(active - 1, 0); return highlight(); }
      if (e.key === "Enter" && rows[active]) {
        e.preventDefault();
        const it = rows[active].item;
        closePanel();
        return it.go();
      }
      if (!search.value && /^[1-9]$/.test(e.key) && rows[+e.key - 1]) {
        e.preventDefault();
        const it = rows[+e.key - 1].item;
        closePanel();
        it.go();
      }
    });

    render();
    search.focus();
  }

  // ---------- P: pin this page ----------

  async function pinPage() {
    const pinned = await store.get("pinned");
    if (pinned.some((p) => p.url === location.href)) return toast("This page is already pinned");
    pinned.push({ url: location.href, name: pageName() });
    store.set("pinned", pinned);
    toast("Pinned: " + pageName());
  }

  // ---------- ?: help ----------

  function showHelp() {
    closePanel();
    panel = document.createElement("div");
    panel.className = "mmk-backdrop";
    const keys = [
      ["F", "Put a letter on every button. Type the letter to click it."],
      ["G", "Go to: pinned pages, recent pages, and this screen's links."],
      ["P", "Pin this page so it is always in the G list."],
      ["B", "Back to the previous page."],
      ["N", "Forward again."],
      ["D", "Scroll down half a screen."],
      ["U", "Scroll up half a screen."],
      ["T", "Jump to the top."],
      ["E", "Jump to the end."],
      ["Esc", "Close whatever is open."],
      ["?", "Show this list."],
    ];
    panel.innerHTML =
      '<div class="mmk-panel" role="dialog" aria-label="Shortcuts"><h2>My Memo Easy Keys</h2><div class="mmk-keys">' +
      keys.map(([k, d]) => "<div><kbd>" + k + "</kbd></div><div>" + d + "</div>").join("") +
      '</div><p class="mmk-tip">Keys only work when you are not typing in a text box.</p></div>';
    document.body.appendChild(panel);
    panel.addEventListener("mousedown", () => closePanel());
  }

  // ---------- keyboard ----------

  document.addEventListener(
    "keydown",
    (e) => {
      if (hintState) {
        e.preventDefault();
        e.stopPropagation();
        return hintKey(e);
      }
      if (panel) {
        if (e.key === "Escape") { e.preventDefault(); closePanel(); }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTyping(document.activeElement)) return;

      const half = innerHeight / 2;
      const actions = {
        f: showHints,
        g: openGoTo,
        p: pinPage,
        b: () => history.back(),
        n: () => history.forward(),
        d: () => scrollBy({ top: half, behavior: "smooth" }),
        u: () => scrollBy({ top: -half, behavior: "smooth" }),
        t: () => scrollTo({ top: 0, behavior: "smooth" }),
        e: () => scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" }),
        "?": showHelp,
      };
      const run = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!run) return;
      e.preventDefault();
      e.stopPropagation();
      run();
    },
    true
  );

  addEventListener("scroll", clearHints, { passive: true });
  addEventListener("resize", clearHints);

  // ---------- start ----------

  const badge = document.createElement("button");
  badge.className = "mmk-badge";
  badge.textContent = "Keys: ?";
  badge.title = "My Memo Easy Keys: click or press ? for the shortcut list";
  badge.addEventListener("click", showHelp);
  document.body.appendChild(badge);

  rememberVisit();
})();
