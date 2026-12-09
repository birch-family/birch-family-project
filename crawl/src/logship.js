// Sends the night's debug logs to the PRIVATE content repo, so they can be read after the game
// without anyone remembering a command. Node only (the server and logs.mjs use it).
//
// The logs go to their own branch, `crawl-logs`, as a commit built with git plumbing and a
// temporary index: the content repo's checkout, its current branch and anything you're editing
// there are never touched, and it can't conflict with `main`. Read them with
//   git fetch origin crawl-logs && git show origin/crawl-logs:logs/<file>
// It refuses to push from (or to) the public app repo: logs hold adventure text.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readdirSync, rmSync } from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { isInside } from './server-core.js';

const run = promisify(execFile);
export const LOG_BRANCH = 'crawl-logs';

/** The .jsonl log files in a folder, oldest first. */
export function logFiles(logDir) {
  try { return readdirSync(logDir).filter((f) => f.endsWith('.jsonl')).sort().map((f) => join(logDir, f)); } catch { return []; }
}

/**
 * Push every log in logDir to `branch` of the repo logDir is in. Never throws.
 * Returns { sent, files, message, commit? }; sent is false when there was nothing new or it failed
 * (then `failed` is true and `message` says why, in words for the GM).
 */
export async function shipLogs({ logDir, publicRoot, remote = 'origin', branch = LOG_BRANCH, timeoutMs = 60000, now = new Date() }) {
  const files = logFiles(logDir);
  if (!files.length) return { sent: false, files: 0, message: 'No logs yet.' };
  if (publicRoot && isInside(logDir, publicRoot)) return { sent: false, failed: true, files: files.length, message: `The logs are in ${logDir}, inside the public app repo, so they won't be pushed. Run the server with the private content folder.` };
  const index = join(tmpdir(), `crawl-logs-index-${process.pid}-${Date.now()}`);
  const env = {
    ...process.env,
    GIT_INDEX_FILE: index,
    GIT_TERMINAL_PROMPT: '0', // never hang waiting for a password: fail and say so
    GIT_AUTHOR_NAME: 'Crawl Night logs', GIT_AUTHOR_EMAIL: 'crawl-night@localhost',
    GIT_COMMITTER_NAME: 'Crawl Night logs', GIT_COMMITTER_EMAIL: 'crawl-night@localhost',
  };
  const git = async (...a) => (await run('git', ['-C', logDir, ...a], { env, timeout: timeoutMs, maxBuffer: 1 << 20 })).stdout.trim();
  try {
    let top;
    try { top = await git('rev-parse', '--show-toplevel'); } catch { return { sent: false, failed: true, files: files.length, message: `${logDir} isn't in a git repo, so there's nowhere to send the logs.` }; }
    if (publicRoot && (isInside(top, publicRoot) || isInside(publicRoot, top))) return { sent: false, failed: true, files: files.length, message: 'Refusing: that is the public app repo.' };
    const tracking = `refs/remotes/${remote}/${branch}`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      // where the branch is now (it may not exist yet; offline, carry on from what we last pushed)
      await git('fetch', '--quiet', remote, `+refs/heads/${branch}:${tracking}`).catch(() => {});
      const parent = await git('rev-parse', '--verify', '--quiet', `${tracking}^{commit}`).catch(() => '');
      await git('read-tree', ...(parent ? [parent] : ['--empty']));
      for (const f of files) {
        const blob = await git('hash-object', '-w', '--', f);
        await git('update-index', '--add', '--cacheinfo', `100644,${blob},logs/${basename(f)}`);
      }
      const tree = await git('write-tree');
      if (parent && tree === await git('rev-parse', `${parent}^{tree}`)) return { sent: false, files: files.length, message: 'The logs are already sent. Nothing new.' };
      const stamp = now.toISOString().slice(0, 16).replace('T', ' ');
      const commit = await git('commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', `Crawl Night logs (${stamp} UTC)`);
      try {
        await git('push', '--quiet', remote, `${commit}:refs/heads/${branch}`);
      } catch (e) {
        // someone else pushed logs meanwhile: fetch and build on theirs, once
        if (attempt === 0 && /rejected|non-fast-forward|fetch first/i.test(String(e.stderr || e.message))) continue;
        throw e;
      }
      await git('update-ref', tracking, commit).catch(() => {});
      return { sent: true, files: files.length, commit, message: `Sent ${files.length} log file${files.length === 1 ? '' : 's'} to the private repo (branch ${branch}).` };
    }
    return { sent: false, failed: true, files: files.length, message: 'Couldn’t send the logs: the branch kept changing.' };
  } catch (e) {
    const why = String(e.stderr || e.message || e).split('\n').find((l) => l.trim()) || 'git failed';
    return { sent: false, failed: true, files: files.length, message: `Couldn’t send the logs (no internet, or GitHub wants a login?): ${why.trim().slice(0, 200)}` };
  } finally {
    rmSync(index, { force: true });
  }
}
