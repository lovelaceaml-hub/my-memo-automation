#!/usr/bin/env node
// Heartbeat to the ops monitor (Supabase Edge Function "beat", lane X1a), per the monitoring
// contract: POST {v:1, job, host, status, ts, run_id?, duration_s?, detail?} with header X-Ops-Token.
//
//   node cloud/beat.mjs <start|ok|warn|fail> [detail] [duration_s]
//
// URL from OPS_BEAT_URL, token from OPS_TOKEN_CLOUD. When either is unset this only logs a line
// and exits 0, so nothing breaks before the secrets exist. A failed beat never fails the job.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rfc3339 } from './lib/record.mjs';

export const JOB = 'mymemo-online-mission';
const STATUSES = new Set(['start', 'ok', 'warn', 'fail']);

export function payload({ status, detail = null, durationS = null, runId = null, now = new Date() }) {
  if (!STATUSES.has(status)) throw new Error(`beat status must be start, ok, warn or fail (got ${status})`);
  const p = { v: 1, job: JOB, host: 'gha', status, ts: rfc3339(now) };
  if (runId) p.run_id = String(runId);
  if (durationS != null && durationS !== '' && Number.isFinite(+durationS)) p.duration_s = Math.round(+durationS);
  if (detail) p.detail = String(detail).slice(0, 500);
  return p;
}

export async function beat({ env = process.env, status, detail, durationS, fetch = globalThis.fetch, log = console.log }) {
  const body = payload({ status, detail, durationS, runId: env.GITHUB_RUN_ID || null });
  if (!env.OPS_BEAT_URL || !env.OPS_TOKEN_CLOUD) {
    log(`beat skipped (OPS_BEAT_URL or OPS_TOKEN_CLOUD not set): ${body.status} ${body.detail || ''}`.trim());
    return false;
  }
  try {
    const res = await fetch(env.OPS_BEAT_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ops-token': env.OPS_TOKEN_CLOUD },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    log(`beat ${body.status}: HTTP ${res.status}`);
    return res.ok;
  } catch (e) {
    log(`beat ${body.status} failed: ${e.message}`);
    return false;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [status, detail, durationS] = process.argv.slice(2);
  beat({ status, detail, durationS }).then(() => process.exit(0), (e) => { console.error(e.message); process.exit(0); });
}
