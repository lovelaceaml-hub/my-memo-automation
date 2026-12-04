# AGENTS.md: My Memo Helper

Shared defaults: `~/.claude/INSTRUCTIONS.md`

## Orientation

One app for WATV My Memo (https://mm.watv.org): a Chrome extension (`extension/`, loaded in Chrome **Profile 5**) that runs the Online Mission, fills in the Daily Activity Memo and adds single-key shortcuts; and a Mac companion (`companion/`, LaunchAgent `com.anthony.mymemo-helper`, 127.0.0.1:8797) that turns `memo …` Signal Notes to Self into memo jobs and texts Anthony back. Read first: `docs/HANDOFF.md` (current state and how My Memo behaves), then `docs/PLAN-my-memo-helper.md`.

## Plan and Build log

Active plan: `docs/PLAN-my-memo-helper.md`; its `## Build log` is at the end of that file. Record tree: `docs/runs/my-memo-helper/`.

## Verification

- `node --test companion/test/*.test.js` (Node from `~/.nvm/versions/node/*/bin`). The `pg` test is skipped until `npm ci` has run in `companion/`.
- Cloud runner: `cd cloud && npm ci && xvfb-run -a node --test test/*.test.mjs` (end to end against the synthetic site in `cloud/test/fixture/`). `actionlint .github/workflows/online-mission.yml` for the workflow.
- `node --check` every changed file under `extension/`.
- For changes to `extension/content/memo.js` or `mission.js`, verify with the offline harness described in `docs/HANDOFF.md` and a live run in Profile 5.
- After changing the extension, bump `version` in `extension/manifest.json`: the running extension reloads itself when that differs from what it is running.
- After changing the companion: `launchctl kickstart -k gui/$(id -u)/com.anthony.mymemo-helper`, then check `~/Library/Logs/mymemo/helper.log`.

## Technical notes and conventions

- **Page visibility and reading timer:** Keep `document.visibilityState`, `document.hidden`, focus, blur, `#g_stayTimerText`, user agent, and `navigator.webdriver` authentic in both the extension and cloud runner (no stealth plugins or `AutomationControlled` flags). Unattended runs are enabled (D2, 2026-10-05); the cloud runner uses headed Chromium under Xvfb, keeps YouTube dislikes/comments read-only, and skips Like and My Memo heart clicks (D3).
- **Signal:** `song-ingest` (`~/tools/song-ingest`) is the sole Signal reader on this Mac and tees messages into `companion/data/inbox/` from Anthony's "My Memo" group (`companion/config.json` `memoGroupId`, `memo` prefix optional) and Note to Self (`memo` required). Replies use song-ingest's `signal-cli` settings and go to `memoGroupId` when set, else Note to Self. `church-announcements` intentionally ignores `memo …` and `[My Memo]` notes (`organizer.js` `MY_MEMO_RE`).
- **Test sends:** Run the companion with `MMH_DRY_RUN=1` to log without sending, and delete `companion/data/state.json` afterward so the 9 PM reminder is not suppressed.
- **Local data:** `companion/data/` and `extension/config.js` are Git-ignored. Keep cached My Memo pages in a local scratchpad outside the repo.
- **Chrome path:** Profile 5 loads the extension directly from `extension/`.
- **LaunchAgent ProcessType:** Use `ProcessType Standard` for `com.anthony.mymemo-helper` (`Background` throttles `signal-cli`/Java).
- **Companion HTTP API:** Bound to `127.0.0.1:8797`, requires `x-mmh-token`, and rejects requests with a web-page `Origin`.
- **Completed button:** Submits and locks the day for Anthony's leader; triggered by `complete`, `done`, or `memo complete`.
- **Sign-in:** Anthony completes My Memo's full sign-in screen manually. For the 6-digit PIN screen (`#chkPw`), the extension reads the PIN from macOS Keychain (`security add-generic-password -s mymemo-helper -a pin -U -w`) via `GET /login-pin` (rate-limited to 1 per 10 min, unlogged, unstored; falls back to manual sign-in if missing). For cloud runs (D1, 2026-10-05), `cloud/online-mission.mjs` (`.github/workflows/online-mission.yml`) reads `MM_ID`, `MM_PASSWORD`, and `MM_COMMON_KEY` from repo secrets, masks inputs in screenshots, omits sign-in HTML/`storageState`, starts tracing only after sign-in, and runs at most twice nightly (1:07 + 2:37 catch-up).
- **Cloud runner:** Nightly record is `runs/YYYY-MM-DD.json` on branch `mm-runs` (probe: `.probe.json`). Reports "Saved" after `#btnOnlineAct` + confirm dialog, or "saved (unconfirmed)" (`warn`) until `attendanceSavedMarker` in `extension/shared/mission-selectors.js` is mapped. Controlled by repo variable `MM_SCHEDULE_MODE` (`probe`/unset, `run`, `off`).
- **Heartbeats:** `mymemo-online-mission` logs `ok:true` when attendance is saved and `ok:false` on stop or unsaved 7 AM watch. Launcher writes `mymemo-online-mission-launch`; companion writes `mymemo-helper`.
- **Signal transport:** `signalTransport` in `companion/config.json` (override in Git-ignored `companion/config.local.json`): `files` (song-ingest tee) or `queue` (Supabase `signal_hub`, role `signal_hub_mac`, Keychain `signal-hub-mac`). Put `signalAccount` in `config.local.json` (falls back to song-ingest config).
