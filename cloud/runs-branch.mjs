#!/usr/bin/env node
// The nightly records live on an orphan branch, mm-runs, of this private repo (no code there,
// only runs/YYYY-MM-DD.json). Written with the workflow's own GITHUB_TOKEN.
//
//   node cloud/runs-branch.mjs setup <dir>   check out mm-runs into <dir> (created if missing)
//   node cloud/runs-branch.mjs push <dir>    commit runs/ in <dir> and push (rebases and retries
//                                           if another run pushed first)
// Run from inside the repo checkout. Never prints tokens (git uses the checkout's credentials).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRANCH = 'mm-runs';

function git(args, opts = {}) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
}

function remoteHasBranch(cwd, remote, branch) {
  // ls-remote prints nothing (and exits 0) when the branch is missing. Any error is a network or
  // sign-in problem: report it instead of starting a new, unrelated mm-runs (review 2026-11-03).
  return !!git(['ls-remote', '--heads', remote, branch], { cwd });
}

export function setup(dir, { cwd = process.cwd(), remote = 'origin', branch = BRANCH, log = console.log } = {}) {
  const abs = path.resolve(cwd, dir);
  if (fs.existsSync(path.join(abs, '.git'))) return abs;
  if (remoteHasBranch(cwd, remote, branch)) {
    git(['fetch', '--depth', '20', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`], { cwd });
    git(['worktree', 'add', '--force', '-B', branch, abs, `${remote}/${branch}`], { cwd });
    log(`checked out ${branch} into ${dir}`);
  } else {
    git(['worktree', 'add', '--force', '--detach', abs], { cwd });
    git(['checkout', '--orphan', branch], { cwd: abs });
    git(['rm', '-rf', '--quiet', '.'], { cwd: abs });
    fs.writeFileSync(path.join(abs, 'README.md'),
      '# mm-runs\n\nOne JSON record per night from the cloud Online Mission runner (`cloud/online-mission.mjs` on main).\n' +
      '`runs/YYYY-MM-DD.json` is the run, `runs/YYYY-MM-DD.probe.json` a probe. Written by GitHub Actions; read by the Mac companion.\n');
    log(`created orphan branch ${branch} in ${dir}`);
  }
  return abs;
}

export function push(dir, { cwd = process.cwd(), remote = 'origin', branch = BRANCH, log = console.log, tries = 4,
  name = 'my-memo-cloud-runner', email = '41898282+github-actions[bot]@users.noreply.github.com' } = {}) {
  const abs = path.resolve(cwd, dir);
  git(['add', '-A', '.'], { cwd: abs });
  if (!git(['status', '--porcelain'], { cwd: abs })) { log('nothing new to record'); return false; }
  const changed = git(['diff', '--cached', '--name-only'], { cwd: abs }).split('\n').filter(Boolean);
  git(['-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '--quiet', '-m', `record ${changed.join(', ')}`], { cwd: abs });
  for (let i = 1; i <= tries; i++) {
    try {
      git(['push', '--quiet', remote, `HEAD:refs/heads/${branch}`], { cwd: abs });
      log(`pushed ${changed.join(', ')} to ${branch}`);
      return true;
    } catch (e) {
      if (i === tries) throw new Error(`push to ${branch} failed after ${tries} tries: ${String(e.stderr || e.message).split('\n')[0]}`);
      log(`push rejected, rebasing on the newer ${branch} (try ${i})`);
      git(['fetch', '--depth', '20', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`], { cwd: abs });
      git(['-c', `user.name=${name}`, '-c', `user.email=${email}`, 'rebase', '--quiet', `${remote}/${branch}`], { cwd: abs });
    }
  }
  return false;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, dir] = process.argv.slice(2);
  try {
    if (cmd === 'setup' && dir) setup(dir);
    else if (cmd === 'push' && dir) push(dir);
    else { console.error('usage: runs-branch.mjs setup|push <dir>'); process.exit(64); }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
