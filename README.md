# My Memo Helper

## Quick links

- **Website:** none of its own. It works inside WATV My Memo (https://mm.watv.org) in Chrome, plus a small helper on this Mac.
- **Repo:** https://github.com/lovelaceaml-hub/my-memo-automation (private)
- **Status:** Live. The Mac helper, the Chrome extension and the nightly cloud Online Mission run are in daily use (see the Handoff). Latest review: [2026-11-03](docs/reviews/2026-11-03-review.md).
- **Docs:**
  - [User Manual](docs/USER-MANUAL.md), how to send your memo by Signal and what each key does
  - [Handoff](docs/HANDOFF.md), current state, how My Memo behaves, and next work
  - [Active plan](docs/PLAN-my-memo-helper.md), numbered sections and Build log
  - [First build session transcript (2026-09-27)](docs/transcripts/2026-09-27-chrome-online-mission.md)
  - [All documents →](docs/)

## What it does

One app for the daily WATV My Memo site:

- **Online Mission autopilot**: every night it works through Today's Content and saves Online Mission attendance. Since 2026-10-08 the cloud runner (GitHub Actions, `cloud/`) does this at 1:07 AM without the Mac; the Mac's launcher (3:00 AM in the repo copy) and its 7 AM watch are the fallback (see the Handoff for where the switch-over stands).
- **Nightly auto-submit**: every night today's memo is completed with the day's Online Mission, Street Preaching if My Memo shows preaching, and the standing week. The 6 days before are rechecked, and preaching that shows up after a day was completed is added through the Church Activity Record.
- **Daily Activity Memo from a message**: send `door to door, online` in your Signal **My Memo** chat (or `memo door to door, online` as a Note to Self) and it fills in and saves that day's memo, then texts back what was saved. A 9:00 PM reminder comes if nothing was sent.
- **Easy Keys**: single-key shortcuts and one "My Memo" panel, for fewer clicks.

## Parts

- `extension/`: the Chrome extension (Chrome Profile 5). Content scripts for My Memo and YouTube, a background worker, and `shared/activities.js` (My Memo's activity codes and a name matcher, also used by the companion).
- `companion/`: the Mac helper (Node; runs with no dependencies in Signal file mode, needs `npm ci` for the `pg` package only in queue mode). LaunchAgent `com.anthony.mymemo-helper`, 127.0.0.1:8797. Pulls the cloud run's record from GitHub (`lib/cloudsync.js`).
- `cloud/`: the cloud Online Mission runner (Playwright, `online-mission.mjs`, modes probe and run) and its GitHub Actions workflow `.github/workflows/online-mission.yml`. Nightly records go to the orphan branch `mm-runs` (`runs/YYYY-MM-DD.json`).
- `extension/shared/mission-selectors.js`: the Online Mission page map (selectors, paths, words), shared by the extension and the cloud runner.
- `scripts/open-online-mission.sh`: the Mac Online Mission launcher (LaunchAgent `com.anthony.mymemo-online-mission`; 1:00 AM originally, 3:00 AM backup in the repo copy since the cloud run went live).
- `launchd/`: copies of both LaunchAgent files.
- `legacy/`: the retired Tampermonkey script, kept for reference.

## Ground rules

- The site's 1-minute reading timer only counts while the My Memo page is visible. The helper never fakes visibility: no override of page visibility or focus, no skipped or shortened timer, no changed user agent, no hidden `navigator.webdriver`. Unattended runs are allowed (Anthony, 2026-10-05): the cloud runner uses a real Chromium window on a virtual screen, and the page is visible because nothing covers it.
- Sign-in: Anthony signs in to My Memo himself on the Mac; the extension never types his ID, password or Common Key. Since 2026-10-06 (his choice) it types only the 6-digit PIN on My Memo's PIN screen, read from the Mac's Keychain through the companion. The one exception is the cloud runner, which types the WATV ID, password, Common Key and PIN from four GitHub Actions secrets (Anthony, 2026-10-05 and 2026-10-08). Nothing else may read or type them.
- YouTube: Like only, never Unlike, no automatic comments (spam risk). The cloud runner does not Like at all (no Google sign-in in the cloud) and so never presses My Memo's heart; it presses the reply icon, as on the Mac.
- The helper uses My Memo's own buttons, so My Memo's own checks still apply, and their messages are passed back word for word.

## Private Group Hub

https://mymemo-group-hub.lovelace-aml.chatgpt.site

Connection and source: [Group Hub](sites/group-hub/README.md).
