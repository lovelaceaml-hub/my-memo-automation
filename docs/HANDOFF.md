# Handoff: My Memo Helper

Updated 2026-11-04 (review of 2026-11-03: [docs/reviews/2026-11-03-review.md](reviews/2026-11-03-review.md)).

## Where things stand

- **Reminder texts are off (Anthony, 2026-11-12: "Remove the My Memo message reminders in the signal").** In Settings, switched off: Daily Activity Memo reminder, Worship attendance, Sabbath School attendance, Church Activity Record, Monthly Report (stored in `companion/data/state.json` `settings.chores`). The backlog of open reminders since 2026-10-03 (three Signal texts every 30 minutes) was closed; stale Online Mission watch days (Oct 12 to 17, Nov 8) and the three month-old "nothing to complete" requests (Oct 13 to 15) were marked done. Still on: the automatic jobs, the 7 AM Online Mission watch, and the nightly completion, which can still ask once about an empty day or report a failed job. Turn any reminder back on in the extension's Settings page.

- **One app now.** The Tampermonkey Online Mission script and the My Memo Easy Keys extension are merged into one Chrome extension (`extension/`), with a Mac companion (`companion/`) that reads `memo …` Signal Notes to Self. Plan and Build log: [PLAN-my-memo-helper.md](PLAN-my-memo-helper.md).
- **Companion is live**: LaunchAgent `com.anthony.mymemo-helper`, 127.0.0.1:8797, log `~/Library/Logs/mymemo/helper.log`, heartbeat job `mymemo-helper`.
- **Extension is running in Chrome Profile 5** (first v2.0.0 reporting to the companion and signed in to My Memo since 2026-09-30 10:35; the version in the repo is now 2.18.0). Profile 5 loads it directly from `extension/` (pinned). Until 2026-10-02 a second copy also loaded through the old `~/Projects/my-memo-easy-keys` link; that link is gone, so one copy runs after Chrome restarts. It reloads itself whenever `extension/manifest.json` has a new version.
- **Signal delay is a choice:** song-ingest checks Signal every 5 minutes, so a `memo …` text takes up to about 6 minutes end to end. Anthony chose on 2026-09-30 to keep 5 minutes rather than check every minute. The My Memo panel's type-in box skips Signal and starts within seconds.
- **Mac Online Mission launcher** (LaunchAgent `com.anthony.mymemo-online-mission`, 1:00 AM originally, 3:00 AM backup in the repo copy since the cloud run went live) opens `onlineMissionStageMap.wmc#mmh-autorun`. The old Tampermonkey script is switched off (Anthony, 2026-09-30).
- **Chrome was signed out of My Memo at 1:00 AM on 2026-09-30** (Easy Keys history shows `login.wmc#autorun`), so that night's run did not happen. The extension now messages Anthony when this happens and starts the run after he signs in.
- **Unconnected preaching records are live (v2.2.0).** First real run 2026-09-30 3:21 PM: `memo acquaintance, 1 40m` created the Acquaintance Preaching record (1 man 40s, Bible), the memo saved in about 25 seconds, and the Signal confirmation went out. My Memo fills the memo's Online Mission row by itself from the day's Online Mission (watched / commented / viewed web). Connected contacts are not built.
## How My Memo behaves (learned)

Online Mission (from the 2026-09-27 build, still true):
- Items must be done in order; Refresh before an item is done swaps it for a new item.
- Each Today's Content slide carries its link in `data-key` (My Memo's `normalizeUrl(CONTENT_URL)`); a video's thumbnail is `img.youtube.com/vi/<videoId>/mqdefault.jpg`. The page global `g_missionContents` holds the items. The Stage Map draws its stages a moment before they answer clicks, so the autopilot retries the stage click.
- Reading: open item, wait the 1:00 timer (counts only while the page is visible), Close; it marks itself done, then Refresh.
- Video: thumbnail opens YouTube; the extension opens it in a background tab, Likes (never Unlikes), closes it; then the Comment icon, Completed, Refresh.
- Video items have two My Memo icons: `.action-icon.heart` (data-type like → `postOnlineAttend(this, 'LIKE')`) and `.action-icon.reply` (→ 'REPLY'). Each click toggles; `.on` means set. They are what the Daily Activity Memo's "Did you click Like" / "Did you post a comment" boxes follow. Until v2.1.1 the autopilot pressed only the reply icon, so Like never showed on the memo. Anthony chose (2026-09-30) to keep pressing **both** icons on every video, even though no comment is written at the time; he comments later from the history page.
- "Mission N completed / Score x2" pop-ups need Ok. After item 10: Ok, Today's Content X (`.modal-header .modal-close-btn`), back arrow (`.btnBack`) to `/onlineMission_v2.wmc`, "Save to Online Mission Attendance" (`#btnOnlineAct`), then Ok.

Daily Activity Memo (`report_day_write_v2.wmc`, mapped 2026-09-30 from Chrome's cache):
- Opened with a POST: `commonNewWindow('/report_day_write_v2.wmc', 'self', {YYYYMMDD, REPORT_YN})` (exists on every page via common.js). The date is fixed by the server.
- The activity row shows the person's **Major Activities** (up to 16, from `attendance.GetPreacherActBookmark`); checkboxes `input[name=attendCk]` with value = activity code. Codes: 101 to 118 preaching types, 120 to 126 evangelism support, **127 Online Mission**, 201 to 213 education/management, 301 to 306 worship, 401 to 409 administration, 501 to 502 construction (full list in `extension/shared/activities.js`).
- At most 3 activities. Preaching codes (100 to 119) need that day's contacts (`#connectCnt` / `#no_connectCnt`, loaded when a preaching box is ticked) or the page refuses. Online Mission needs a sub-item (`#chkOnlineYoutubeYn` 10, `#chkOnlineReplyYn` 11, `#chkOnlineGoodYn` 12, `#chkOnlineViewYn` 20, `#chkOnlineOtherYn` 30). Education codes (200s) need one of meeting (with text), member study, sermon evaluation, LMS, other (with text).
- **Legacy quirk in My Memo's save code:** Service text is only sent if the ticked codes string contains "7", Others if it contains "8", Visiting if it contains "5". The helper re-reads the day after saving and reports anything dropped.
- Temporary Save = `#btnTemp` → `attendance.PostPreacherActV2` → alert "Saved". Completed = `#btnReport` → `.reportPrcLayer` → `button.btnFinish[onclick*=putPreacherActReport]` → `#reportCompleteLayer`. After Completed or once the entry period ends, `#btnTemp` is disabled.
- **Unconnected preaching form** (mapped live 2026-09-30, read only): Activity → Unconnected → `write.wmc?CONNECTION=N` (region choice) → "Region of My Church" → `write_new.wmc?CONNECTION=N&OTHER_AREA=N&FESTIVAL_YN=&PREV=ACT` (loads directly). Fields: `#preachDate` (not future, within 12 months), `#nickName` Listener (required, 4-100 chars, never a real name; the helper puts the place from `at <place>`, else the type name), age boxes `input[name=nageN]` counted per gender (Adults M/F: 70s+ 19/20, 60s 1/6, 50s 2/7, 40s 3/8, 30s 4/9, 20s 5/10; WY 11/12, UY 13/14, HS 15/16, MS 17/18), type `#cdBaptismPreachMethod` 101-105, tools `#multiCombo` (1-3 required; Bible = 10), team member 1 pre-filled with Anthony. Save `#btnSave` → UIkit confirm "You cannot register a real name… continue registering?" → `gospel.PostNewPreachingRecord` → on `OUT_RET` OK the page moves to `myActivity.wmc` (or `report.wmc`/`manage_list.wmc`). Mistakes come as UIkit alerts and native `alert()`; bridge.js catches native ones while `data-mmh-job` is set. The helper marks "saving" in the background worker before confirming and never presses Save twice for a record.
- Connected contacts (`write.wmc?CONNECTION=Y`) are not built yet. The My Activity list (`myActivity.wmc?CONNECTION=N&PREV=ACT`, last 45 days, "View More") shows each record's date and masked Listener: the way to check records exist exactly once. Anthony's manual records use Listener for the place.

## How to check it

- `node --test companion/test/*.test.js` (119 tests on 2026-12-09; the `pg` test is skipped until `npm ci` has run in `companion/`).
- `cd cloud && npm ci && xvfb-run -a node --test test/*.test.mjs` (16 tests on 2026-12-09, 8 of them end to end against the synthetic site in `cloud/test/fixture/site.mjs`).
- Offline harness (not in Git; it holds cached personal pages): rebuild `report_day_write_v2.wmc` and its scripts from Chrome Profile 5's cache, serve them with a fake `doServlet.soa`, and inject the content scripts with a stand-in `chrome.runtime`. Used on 2026-09-30; results in the plan's Build log.
- Live: send `status` in the My Memo chat (or `memo status` as a Note to Self); the reply arrives in My Memo within about 6 minutes (song-ingest reads Signal every 5 minutes).

## Next

1. Done 2026-09-30: Chrome restarted, signed in to My Memo, Tampermonkey script switched off, `memo status` round trip confirmed on Anthony's phone.
2. Done: first live memo end to end (2026-09-30) and first run through the extension (2026-10-19, see the plan's Build log).
3. Section 3: unconnected preaching records are done (2026-09-30); connected contacts (`write.wmc?CONNECTION=Y`) are still to build.
4. Cloud runner: secrets added, probe passed and sign-in fields pinned (2026-10-08); `MM_SCHEDULE_MODE=run` since then. Still open: map `attendanceSavedMarker` (still `null` in `extension/shared/mission-selectors.js`, so cloud saves say "unconfirmed"), and decide whether the Mac launcher (3 AM in the repo copy `launchd/com.anthony.mymemo-online-mission.plist`) stays as a backup or is switched off (the 7 AM watch stays). Whether it is still loaded on the Mac is unverified.

## Private Sites Group Hub (2026-11-11)

The existing private Sites project now has cloud storage for records and settings. Source and connection notes: sites/group-hub/README.md. A separate read-only export workflow supplies the existing nightly snapshot. The original helper and Claude goals sync remain unchanged.

## Historical log

Older session logs and historical release notes were archived to [docs/archive/HANDOFF-archive.md](archive/HANDOFF-archive.md).
