# MyMemo Group Hub

Private site: https://mymemo-group-hub.lovelace-aml.chatgpt.site
Sites project: appgprj_6af4d64ec4848191bedd614cc4a04673

The browser reads private Sites R2 records and settings. Settings use conditional writes to prevent silent cross-device overwrites. The cloud workflow group-hub-sync.yml copies the existing group-status branch export at 06:05 and 07:05 UTC, and supports manual dispatch. It uses the repository secret MYMEMO_SITES_ACCESS. It does not sign into WATV, change source records, or send messages. Existing collection still depends on the original helper and its nightly schedule.

Settings here belong to this Site. The existing Claude dashboard and Sunday summary keep their existing settings source. Nothing writes goals back to that source.

Edit dist client files and worker/api.mjs. Run node scripts/build.mjs to embed the client assets into dist/server/index.js. Focused check: node checks/api.mjs. No full suite is authorized. Publish using the Sites workflow and preserve owner-private access.

Verified 2026-11-11: first and second cloud export transfers succeeded. All 15 views opened with actual records, no browser errors. Cloud settings save acknowledged; current stored goal preserved. API checks cover missing identity, cross-origin rejection, stale exports, and concurrent settings edits. Full repository suites were not run.
