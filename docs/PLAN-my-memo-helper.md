# Plan: My Memo Helper (one app for My Memo)

Started 2026-09-30. Goal, in Anthony's words: "one cohesive app that can complete online mission and can fill in my preaching numbers and my activity records automatically or by me sending a message."

Decisions (Anthony, 2026-09-30):
- Messages come in through **Signal Note to Self**, starting with the word `memo`.
- On days with no message, **nothing is filled in automatically**: a Signal reminder asks at 9:00 PM.
- When the helper fills in a memo it **presses Temporary Save, then sends a Signal confirmation** listing what My Memo actually kept. Completed (submit to the leader) only when the message says `complete`/`done`, or by replying `memo complete`.

## Section 1: Merge everything into one extension plus a Mac companion

- One Chrome extension, `extension/`: Online Mission autopilot (ported from the Tampermonkey script v1.3), Easy Keys (from the My Memo Easy Keys extension), the Daily Activity Memo filler, and one panel.
- One Mac companion, `companion/` (Node, no dependencies, LaunchAgent `com.anthony.mymemo-helper`, 127.0.0.1:8797): reads `memo …` Notes to Self from song-ingest's tee, queues jobs, sends confirmations, reminders and warnings, quiet hours 10:30 PM–6:30 AM.
- song-ingest gets a second tee (`my-memo`); church-announcements leaves `memo …` and `[My Memo]` notes alone.
- Verification: `node --test companion/test/*.test.js`; offline harness run of the memo filler against the cached real page (see Build log).

## Section 2: Switch-over and first live runs

- Chrome Profile 5 loads the new extension (the old Easy Keys folder now points at `extension/`, so a Chrome restart or one Reload is enough).
- Anthony signs in to My Memo in Profile 5 and turns off the Tampermonkey script.
- First live checks: one `memo …` message end to end; the 1:00 AM Online Mission run through the extension.

## Section 3: Preaching contacts on the Activity page

- Preaching counts (New Contact / New Unconnected Person) are entered per person on `write.wmc` (Activity menu, Connected / Unconnected). The memo page only shows them, and refuses to save a preaching activity without them.
- Map `write.wmc` live (it was never cached), then let `3 unconnected, 1 connected` in a message create those records before the memo is saved.

## Section 4: Tidy up

- Remove the Tampermonkey script and the `my-memo-script-server` preview entry.
- Optionally load the extension from `my-memo-automation/extension` directly and delete the `my-memo-easy-keys` link.

## Section 5: Scheduled chores, team members, group record, education report

Anthony's list of 2026-09-30: team members 2-3 from a name; auto-complete the memo from 3 days back or ask; Saturday 9 PM Church Activity Record; Tue/Sat 9 PM attendance and Saturday Sabbath School; monthly report on the 5th; Friday 6 PM education status in his layout; daily 9 PM group preaching record; failed schedules nag every 30 minutes until done or "stop"; the Online Mission nags every 6 hours until it completes.

## Build log

- 2026-09-30, Section 1 done. Mapped the Daily Activity Memo from Chrome's cache (activity codes, save/complete calls, the page's own checks). Built the extension and companion; 26 companion tests pass. Offline harness (cached `report_day_write_v2.wmc` plus a fake server) confirmed: the save payload is exactly right (`CHURCH_ACTIVITY_RECORD_GB_LIST=127,212`, `ONLINE_CD_LIST=10,12,20`, education and service text); Completed goes through; My Memo's own refusals come back word for word (no preaching details, education detail missing); an activity outside the Major Activities list is named with the person's list; preaching counts load when a preaching box is ticked. Found and handled My Memo's legacy rule that drops Service / Others / Visiting text unless a ticked code contains 7 / 8 / 5 (the confirmation names anything dropped). Companion installed and running; church-announcements `d164770` and song-ingest `c830d48` pushed.
- 2026-09-30, Section 2 started. `~/Projects/my-memo-easy-keys` is now a link to `extension/` (old code archived at `~/Projects/Archive/my-memo-easy-keys-v1`). The 1:00 AM launcher now opens `#mmh-autorun`, which the old Tampermonkey script ignores. Waiting on Anthony: restart Chrome, sign in to My Memo in Profile 5.
- 2026-09-30, Section 2: extension v2.0.0 loaded in Profile 5 and heartbeating; Anthony signed in to My Memo. Anthony kept song-ingest's 5-minute Signal check (offered: every minute).
- 2026-09-30, Section 2: first live `memo status` arrived and was answered, but both replies were lost: the companion ran as ProcessType Background and macOS throttled signal-cli until it hung. Switched to Standard (send to an unregistered test number: 6 s vs over 160 s); sends now close stdin, allow 3 minutes, run with -v, and never retry after a timeout.
- 2026-09-30 11:32, Section 2: live `memo status` round trip works; reply sent in 4 s after the Standard fix. Still to prove live: a real memo fill, and the 1:00 AM Online Mission through the extension.
- 2026-09-30 afternoon: today's Online Mission first stopped (Stage Map ignored an early click; fixed with a retry, v2.0.1, which the extension loaded by itself in 15 s), then ran through the extension: 6 readings, 4 videos, done 2:19 PM. Added the Online Mission record (v2.1.0): every item goes to `companion/data/online-mission.jsonl`; history page with Comment on YouTube and I commented; `memo videos [date]` in Signal. Backfilled 13 videos for Sep 27–30 from Chrome Profile 5's history. 30 companion tests pass.
- 2026-09-30 evening, Section 3 (unconnected part): mapped the Unconnected form live (read only). Messages like `memo street, 2 men 30s, 1 woman 50s` now create an Unconnected preaching record first, then fill the memo. Anthony's choices: say the groups; missing genders/ages spread randomly across 20s-40s; Bible as default tool; connected contacts later. Offline harness with the cached real form: payload matches a hand entry (`TARGET_AGE_GB=7,0,1:4,0,2:14,0,1`, method 102, tools `10,150`, Listener = type name); the page's own refusals are caught and nothing is saved twice. Also: v2.1.1 presses My Memo's heart after a YouTube Like (the memo's "Did you click Like" box follows it). 35 companion tests pass. Extension 2.2.0.
- 2026-09-30 3:21 PM: first live unconnected record from Signal (`memo acquaintance, 1 40m`, after fixing the parser to read age and gender run together such as `40m`/`m40`). Record created, memo saved, confirmation sent. Anthony keeps both Online Mission icons (heart and comment) pressed automatically.
- 2026-09-30 evening: several days in one message (one line per day; same-date lines joined; one reply now, one summary at the end), plain head counts (`street 12`), typo-tolerant activity names, partial results when an older day's memo is closed, and preaching-record progress kept on the Mac so a retry never re-enters a record. "Completed" now worded as the final, locking report for the day. 42 companion tests pass. Extension 2.3.0.
- 2026-09-30 3:33 PM: Anthony's 9-day list (Sep 1-25, 10 records, 147 people) replayed through the inbox: all 10 Unconnected records saved (progress 'saved' for each), Sep 25 memo updated, the other 8 memos closed by My Memo (reported as preaching entered, memo not changed), one summary sent. Checked in My Memo's My Activity list: each record present exactly once. Anthony's own manual records use the Listener box for the place ("UNLV", "Walmart in Reno"); offered a place option.
- 2026-09-30: place option (Anthony's choice): `at UNLV` / `@ UNLV` / `place: UNLV` puts the place in the record's Listener box, like his manual entries; short places get the type added to reach 4 characters. Offline harness: Listener `CSN (Street Preaching)`. 43 companion tests pass. Extension 2.4.0.
- 2026-09-30 night, Section 5: built the chores scheduler (reminders combined per tick, repeats every 30 minutes, quiet 23:31-06:30, `stop`/`done`), auto-complete of the day 3 back, group preaching record + page, Friday education report, team members 2-3. Mapped Our Group Activity and education status live (read only) and ran both readers on the live pages: 14 members each, statuses full/half/x read correctly. Offline form test: team member 2 = Skye Lynn Lovelace. church-announcements `3a585c3` leaves bare stop/done alone. 55 companion tests pass. Extension 2.5.0.
- 2026-09-30 evening: Guide and Settings pages (Anthony's request). Schedule is now settings-driven (built-ins + custom reminders, repeat off/15 min-24 h, archive, quiet last/first, default tools); only differences from defaults are stored. Previewed both pages with the real schedule at desktop and phone width (no sideways scroll); real companion save checked: unchanged save stores nothing, a bad time is refused. 59 companion tests pass. Extension 2.6.0.
- 2026-10-06: PIN sign-in (Anthony's choice: the helper may enter the 6-digit PIN from the Keychain; the full ID/password/common-key screen stays his). Reviewed the Codex "disabled login prototype" (86 tests, but no Keychain, fill or click code, and its event model could only ever sign in once); kept its observed selectors, not its code. Built `content/login.js`, worker `login:pin` (one try per 10 minutes, recorded before the PIN is fetched), companion `GET /login-pin` (chrome-extension Origin and token only, one read per 5 minutes, never logged), and a reason in the day's signed-out warning. Chromium harness with a stand-in PIN page: good PIN reaches `/main.wmc`; no item, Keychain trouble and wrong PIN (alert caught) each stop after one try. 67 companion tests pass. Extension 2.7.0. Still to do: Anthony stores the PIN, then one live sign-out in Profile 5.
- 2026-10-06 later: first live try did nothing. Two causes: the companion refused the PIN request silently because Chrome sends no Origin header on an extension's GET to a permitted host (the request is now a POST, which always carries it, and every refusal is logged), and My Memo also shows the PIN screen at `/chk_personal_pwd.wmc` (now recognized everywhere `/login.wmc` was). Extension 2.7.1, 68 companion tests pass. By the time the fix was loaded My Memo had moved on to the full sign-in screen, so the PIN entry itself is still unproven live.
