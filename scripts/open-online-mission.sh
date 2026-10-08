#!/bin/bash
# Opens My Memo's Stage Map in Chrome (Profile 5, where the My Memo Helper extension
# lives). The #mmh-autorun tag tells the extension's Online Mission autopilot to start.
# (The old Tampermonkey script listened for #autorun; the new tag keeps it from also running.)
# Run daily at 1:00 AM by ~/Library/LaunchAgents/com.anthony.mymemo-online-mission.plist
# Its heartbeat only says Chrome was opened (job mymemo-online-mission-launch). The real outcome,
# job mymemo-online-mission, is written by the companion once attendance is saved (or not).
URL="https://mm.watv.org/onlineMissionStageMap.wmc#mmh-autorun"
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --profile-directory="Profile 5" --new-window "$URL" >/dev/null 2>&1 &
sleep 5
if pgrep -x "Google Chrome" >/dev/null; then ok=true; detail="Chrome opened"; else ok=false; detail="Chrome did not start"; fi
printf '{"job": "mymemo-online-mission-launch", "ts": "%s", "ok": %s, "detail": "%s"}\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$ok" "$detail" >> "$HOME/Automation/heartbeats.jsonl"
