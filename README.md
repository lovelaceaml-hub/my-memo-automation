# My Memo Helper

## Quick links

- **Website:** none of its own. It works inside WATV My Memo (https://mm.watv.org) in Chrome, plus a small helper on this Mac.
- **Status:** In progress. The Mac helper and the Chrome extension are live; first real memo and first 1:00 AM run through the extension are next (see the Handoff).
- **Docs:**
  - [User Manual](docs/USER-MANUAL.md), how to send your memo by Signal and what each key does
  - [Handoff](docs/HANDOFF.md), current state, how My Memo behaves, and next work
  - [Active plan](docs/PLAN-my-memo-helper.md), numbered sections and Build log
  - [First build session transcript (2026-09-27)](docs/transcripts/2026-09-27-chrome-online-mission.md)
  - [All documents →](docs/)

## What it does

One app for the daily WATV My Memo site:

- **Online Mission autopilot**: every night at 1:00 AM it works through Today's Content and saves Online Mission attendance.
- **Nightly auto-submit**: every night the memo from 2 days before is submitted by itself with that day's Online Mission and, if My Memo shows preaching that day, Street Preaching.
- **Daily Activity Memo from a message**: send yourself `memo door to door, online` in Signal (Note to Self) and it fills in and saves that day's memo, then texts back what was saved. A 9:00 PM reminder comes if nothing was sent.
- **Easy Keys**: single-key shortcuts and one "My Memo" panel, for fewer clicks.

## Parts

- `extension/`: the Chrome extension (Chrome Profile 5). Content scripts for My Memo and YouTube, a background worker, and `shared/activities.js` (My Memo's activity codes and a name matcher, also used by the companion).
- `companion/`: the Mac helper (Node, no dependencies). LaunchAgent `com.anthony.mymemo-helper`, 127.0.0.1:8797.
- `scripts/open-online-mission.sh`: the 1:00 AM launcher (LaunchAgent `com.anthony.mymemo-online-mission`).
- `launchd/`: copies of both LaunchAgent files.
- `legacy/`: the retired Tampermonkey script, kept for reference.

## Ground rules

- The site's 1-minute reading timer only counts while the My Memo page is visible. The helper never fakes visibility.
- YouTube: Like only, never Unlike, no automatic comments (spam risk).
- The helper uses My Memo's own buttons, so My Memo's own checks still apply, and their messages are passed back word for word.
