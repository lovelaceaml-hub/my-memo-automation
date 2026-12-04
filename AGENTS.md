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

- **Page visibility and reading timer:** Keep `document.visibilityState`, `document.hidden`, focus, blur, `#g_stayTimerText`, user agent, and `navigator.webdriver` authentic in both the extension and the cloud runner (plain browser behavior, without stealth plugins or `AutomationControlled` flags). Unattended runs are enabled (Anthony's decision D2, 2026-10-05); the cloud runner uses headed Chromium under Xvfb. Keep YouTube interactions read-only for dislikes/comments; the cloud runner skips Like and My Memo heart clicks (D3).
- **Signal:** song-ingest (`~/tools/song-ingest`) is the single Signal reader on this Mac. This app receives messages through song-ingest's `my-memo` tee into `companion/data/inbox/`: Anthony's one-member "My Memo" group (`companion/config.json` `memoGroupId`, where `memo` is optional) and Note to Self (`memo` required). Sending uses song-ingest's signal-cli settings and goes to the My Memo group when `memoGroupId` is set, else Note to Self (remove the id to fall back). church-announcements ignores `memo …` and `[My Memo]` notes on purpose (`organizer.js` `MY_MEMO_RE`).
- **Test sends:** Run the companion with `MMH_DRY_RUN=1` so Signal messages are logged rather than sent, and delete `companion/data/state.json` afterwards for dry runs (a leftover job for today suppresses the 9 PM reminder).
- **Local data:** `companion/data/` (token, jobs, inbox) and `extension/config.js` (the shared token) are Git-ignored. Keep cached My Memo pages in a local scratchpad outside the repo.
- **Chrome path:** Profile 5 loads the extension directly from `extension/` (the pinned copy). The old `~/Projects/my-memo-easy-keys` link was removed on 2026-10-02; if `chrome://extensions` shows a failed-to-load card for that old path, remove the card.
- **LaunchAgent ProcessType:** Use `ProcessType Standard` for `com.anthony.mymemo-helper` (macOS throttles `Background` until `signal-cli`/Java hangs for minutes).
- **Companion HTTP API:** Bound to loopback (`127.0.0.1:8797`), expects the `x-mmh-token` header, and rejects requests carrying a web-page `Origin`.
- **Completed button:** Pressing **Completed** submits the day to Anthony's leader and locks it; the helper triggers it when the message says `complete`, `done`, or `memo complete`.
- **Sign-in:** Anthony signs in to My Memo's full sign-in screen himself (WATV ID, password, common key). Since 2026-10-06, the extension enters the 6-digit PIN on My Memo's PIN screen (`#chkPw`), read from macOS Keychain (`security add-generic-password -s mymemo-helper -a pin -U -w`) through the companion's `GET /login-pin` (rate-limited to once per 10 minutes, unlogged, and unstored by the extension; missing Keychain item falls back to manual sign-in). For cloud runs (Anthony's decision D1, 2026-10-05), `cloud/online-mission.mjs` (run by `.github/workflows/online-mission.yml`) reads `MM_ID`, `MM_PASSWORD`, and `MM_COMMON_KEY` from repository secrets, masks inputs in screenshots, omits sign-in HTML/storageState, starts optional Playwright tracing only after sign-in, and runs at most two sign-ins per night (1:07 run plus 2:37 catch-up).
- **Cloud runner:** The nightly record is `runs/YYYY-MM-DD.json` on branch `mm-runs` (probe: `.probe.json`). Reports "Saved" after `#btnOnlineAct` is pressed and My Memo's confirm dialog is seen; until `attendanceSavedMarker` in `extension/shared/mission-selectors.js` is mapped from a probe, saves report as "saved (unconfirmed)" (beat status warn). Nightly mode is controlled by repository variable `MM_SCHEDULE_MODE` (`probe`/unset, `run`, `off`).
- **Heartbeats:** `mymemo-online-mission` records real outcomes: `ok:true` when attendance is saved (by the extension or pulled from the cloud record), `ok:false` when a run stopped or at the 7 AM watch when the day is unsaved. The 1 AM launcher writes `mymemo-online-mission-launch`; the companion writes `mymemo-helper`.
- **Signal transport:** `signalTransport` in `companion/config.json` (override in the Git-ignored `companion/config.local.json`): `files` (song-ingest's tee) or `queue` (the cloud Signal hub's Supabase queue, schema `signal_hub`, login role `signal_hub_mac`, password in Keychain item `signal-hub-mac`). `signalAccount` belongs in `config.local.json`; song-ingest's config is the fallback.
