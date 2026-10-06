# AGENTS.md: My Memo Helper

## Orientation

One app for WATV My Memo (https://mm.watv.org): a Chrome extension (`extension/`, loaded in Chrome **Profile 5**) that runs the Online Mission, fills in the Daily Activity Memo and adds single-key shortcuts; and a Mac companion (`companion/`, LaunchAgent `com.anthony.mymemo-helper`, 127.0.0.1:8797) that turns `memo …` Signal Notes to Self into memo jobs and texts Anthony back. Read first: `docs/HANDOFF.md` (current state and how My Memo behaves), then `docs/PLAN-my-memo-helper.md`.

## Plan and Build log

Active plan: `docs/PLAN-my-memo-helper.md`; its `## Build log` is at the end of that file. Record tree: `docs/runs/my-memo-helper/`.

## Verification

- `node --test companion/test/*.test.js` (Node from `~/.nvm/versions/node/*/bin`).
- `node --check` every changed file under `extension/`.
- Any change to `extension/content/memo.js` or `mission.js` needs a real-page check: the offline harness described in `docs/HANDOFF.md`, and then one live run in Profile 5.
- After changing the extension, bump `version` in `extension/manifest.json`: the running extension reloads itself when that differs from what it is running.
- After changing the companion: `launchctl kickstart -k gui/$(id -u)/com.anthony.mymemo-helper`, then check `~/Library/Logs/mymemo/helper.log`.

## Traps and boundaries

- **Never fake page visibility** or skip the reading timer. **Never Unlike** or auto-comment on YouTube.
- **Signal:** song-ingest (`~/tools/song-ingest`) is the only Signal reader on this Mac. This app gets messages through song-ingest's `my-memo` tee into `companion/data/inbox/`: Anthony's one-member "My Memo" group (`companion/config.json` `memoGroupId`, where `memo` is optional) and Note to Self (`memo` required). Never add a second `receive`. Sending uses song-ingest's signal-cli settings and goes to the My Memo group when `memoGroupId` is set, else Note to Self (remove the id to fall back). church-announcements ignores `memo …` and `[My Memo]` notes on purpose (organizer.js `MY_MEMO_RE`).
- **Test sends:** run the companion with `MMH_DRY_RUN=1` so Signal messages are only logged, and delete `companion/data/state.json` afterwards if the run was not real (a leftover job for today suppresses the 9 PM reminder).
- **Data stays local:** `companion/data/` (token, jobs, inbox) and `extension/config.js` (the shared token) are Git-ignored. Cached My Memo pages hold personal identifiers: keep them in a scratchpad, never in the repo.
- **Chrome path:** Profile 5 loads the extension directly from `extension/` (the pinned copy). The old `~/Projects/my-memo-easy-keys` link loaded a second copy at the same time; it was removed on 2026-10-02, so after the next Chrome restart only one copy runs. If chrome://extensions shows a failed-to-load card for that old path, remove the card.
- **Never give the companion's LaunchAgent `ProcessType Background`.** macOS throttles it until signal-cli (Java) hangs for minutes; two Signal replies were lost that way on 2026-09-30. It is `Standard`.
- The companion's HTTP API is loopback only, needs the `x-mmh-token` header, and refuses any request with a web-page Origin.
- Pressing **Completed** submits the day to Anthony's leader and locks it. The helper only does that when the message says `complete`/`done` or `memo complete`.
- **Sign-in:** Anthony signs in to My Memo's full sign-in screen himself (WATV ID, password, common key). Never type those. Since 2026-10-06 (his decision) the extension enters only the 6-digit PIN on My Memo's PIN screen (`#chkPw`), read from his macOS Keychain (`security add-generic-password -s mymemo-helper -a pin -U -w`) through the companion's `GET /login-pin`: once per 10 minutes, never logged, never stored by the extension. No Keychain item = manual sign-in as before.
