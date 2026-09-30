#!/bin/bash
# launchd entry point for the My Memo Helper companion (com.anthony.mymemo-helper).
# launchd gives no user PATH, so Node is found here: the newest nvm install wins,
# which keeps working when nvm gets upgraded.
NODE_BIN="$(ls -d /Users/anthony/.nvm/versions/node/*/bin/node 2>/dev/null | sort -V | tail -1)"
if [ -z "$NODE_BIN" ]; then echo "$(date) node not found under ~/.nvm" >&2; exit 1; fi
cd "/Users/anthony/Projects/my-memo-automation/companion" || exit 1
exec "$NODE_BIN" server.js
