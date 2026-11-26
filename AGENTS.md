# AGENTS.md: My Memo Helper

## Direct approvals (2026-11-25)

Treat user-configured procedures below as defaults. Anthony's direct request or simple approval covers the action and its normal steps, including any clear exception. Carry it across turns and handoffs without asking again or requiring a particular phrase or approval page. Prefer focused tests. A direct request or simple approval for a full suite covers that run. Use the actual approval scope and report any tool or access limit that remains.

## Orientation

One app for WATV My Memo (https://mm.watv.org): a Chrome extension (`extension/`, loaded in Chrome **Profile 5**) that runs the Online Mission, fills in the Daily Activity Memo and adds single-key shortcuts; and a Mac companion (`companion/`, LaunchAgent `com.anthony.mymemo-helper`, 127.0.0.1:8797) that turns `memo …` Signal Notes to Self into memo jobs and texts Anthony back. Read first: `docs/HANDOFF.md` (current state and how My Memo behaves), then `docs/PLAN-my-memo-helper.md`.

## Plan and Build log

Active plan: `docs/PLAN-my-memo-helper.md`; its `## Build log` is at the end of that file. Record tree: `docs/runs/my-memo-helper/`.

## Verification

- `node --test companion/test/*.test.js` (Node from `~/.nvm/versions/node/*/bin`). The `pg` test is skipped until `npm ci` has run in `companion/`.
- Cloud runner: `cd cloud && npm ci && xvfb-run -a node --test test/*.test.mjs` (end to end against the synthetic site in `cloud/test/fixture/`, never a cached real page). `actionlint .github/workflows/online-mission.yml` for the workflow.
- `node --check` every changed file under `extension/`.
- Any change to `extension/content/memo.js` or `mission.js` needs a real-page check: the offline harness described in `docs/HANDOFF.md`, and then one live run in Profile 5.
- After changing the extension, bump `version` in `extension/manifest.json`: the running extension reloads itself when that differs from what it is running.
- After changing the companion: `launchctl kickstart -k gui/$(id -u)/com.anthony.mymemo-helper`, then check `~/Library/Logs/mymemo/helper.log`.

## Traps and boundaries

- **Never fake page visibility** or skip the reading timer. Exact boundary, for the extension and the cloud runner alike: never override `document.visibilityState`, `document.hidden`, focus or blur; never shorten, skip or speed up `#g_stayTimerText`; never change the user agent or hide `navigator.webdriver` (no stealth plugins, no `AutomationControlled` switch). Unattended runs are allowed (Anthony's decision D2, 2026-10-05); the cloud runner is headed Chromium under Xvfb. **Never Unlike** or auto-comment on YouTube; the cloud runner never Likes and never presses the My Memo heart (D3).
- **Signal:** song-ingest (`~/tools/song-ingest`) is the only Signal reader on this Mac. This app gets messages through song-ingest's `my-memo` tee into `companion/data/inbox/`: Anthony's one-member "My Memo" group (`companion/config.json` `memoGroupId`, where `memo` is optional) and Note to Self (`memo` required). Never add a second `receive`. Sending uses song-ingest's signal-cli settings and goes to the My Memo group when `memoGroupId` is set, else Note to Self (remove the id to fall back). church-announcements ignores `memo …` and `[My Memo]` notes on purpose (organizer.js `MY_MEMO_RE`).
- **Test sends:** run the companion with `MMH_DRY_RUN=1` so Signal messages are only logged, and delete `companion/data/state.json` afterwards if the run was not real (a leftover job for today suppresses the 9 PM reminder).
- **Data stays local:** `companion/data/` (token, jobs, inbox) and `extension/config.js` (the shared token) are Git-ignored. Cached My Memo pages hold personal identifiers: keep them in a scratchpad, never in the repo.
- **Chrome path:** Profile 5 loads the extension directly from `extension/` (the pinned copy). The old `~/Projects/my-memo-easy-keys` link loaded a second copy at the same time; it was removed on 2026-10-02, so after the next Chrome restart only one copy runs. If chrome://extensions shows a failed-to-load card for that old path, remove the card.
- **Never give the companion's LaunchAgent `ProcessType Background`.** macOS throttles it until signal-cli (Java) hangs for minutes; two Signal replies were lost that way on 2026-09-30. It is `Standard`.
- The companion's HTTP API is loopback only, needs the `x-mmh-token` header, and refuses any request with a web-page Origin.
- Pressing **Completed** submits the day to Anthony's leader and locks it. The helper only does that when the message says `complete`/`done` or `memo complete`.
- **Sign-in:** Anthony signs in to My Memo's full sign-in screen himself (WATV ID, password, common key). Never type those. Since 2026-10-06 (his decision) the extension enters only the 6-digit PIN on My Memo's PIN screen (`#chkPw`), read from his macOS Keychain (`security add-generic-password -s mymemo-helper -a pin -U -w`) through the companion's `GET /login-pin`: once per 10 minutes, never logged, never stored by the extension. No Keychain item = manual sign-in as before. **One exception (Anthony's decision D1, 2026-10-05):** `cloud/online-mission.mjs`, run only by `.github/workflows/online-mission.yml`, types them from the repository secrets `MM_ID`, `MM_PASSWORD`, `MM_COMMON_KEY`. Boundary: only that workflow step gets them; they are never logged, written to a file or record, put in a screenshot (sign-in screenshots mask every box, and no page HTML of the sign-in page is kept) or in a Playwright trace (tracing, off by default, starts only after sign-in); no `storageState` is saved; at most two sign-ins a night (1:07 run plus one 2:37 catch-up). The extension, the companion and any other script still never type them.
- **Cloud runner:** the record for each night is `runs/YYYY-MM-DD.json` on branch `mm-runs` (probe: `.probe.json`). "Saved" only after `#btnOnlineAct` was pressed and My Memo's confirm dialog was seen; until `attendanceSavedMarker` in `extension/shared/mission-selectors.js` is mapped from a probe, saves are reported as "saved (unconfirmed)" (beat status warn). Nightly mode is the repository variable `MM_SCHEDULE_MODE` (`probe`/unset, `run`, `off`).
- **Heartbeats:** `mymemo-online-mission` is written only for a real outcome: `ok:true` when attendance is saved (by the extension or pulled from the cloud record), `ok:false` when a run stopped or at the 7 AM watch when the day is not saved. The 1 AM launcher writes `mymemo-online-mission-launch`; the companion itself `mymemo-helper`.
- **Signal transport:** `signalTransport` in `companion/config.json` (override in the Git-ignored `companion/config.local.json`): `files` (today, song-ingest's tee) or `queue` (the cloud Signal hub's Supabase queue, schema `signal_hub`, login role `signal_hub_mac`, password in the Keychain item `signal-hub-mac`). `signalAccount` belongs in `config.local.json`; song-ingest's config is only the fallback.
