#!/usr/bin/env node
// Read and share Crawl Night's debug logs (written by crawl/server.mjs, one file per game night).
//
//   node crawl/logs.mjs                 list the log files, with how many 🐞 marks and errors each has
//   node crawl/logs.mjs show            the latest night as a readable timeline
//   node crawl/logs.mjs show <file>     a particular night (a name from the list, or a path)
//   node crawl/logs.mjs bugs            just the 🐞 marks and errors, each with the 2 minutes before it
//   node crawl/logs.mjs send            commit and push the logs to the PRIVATE content repo, so they
//                                        can be read to fix what went wrong
//
// Options: --content <folder> (default ../rpg-gamemaster), --logs <folder> (if the server used one).
// Logs hold names and details from the private adventure, so they only ever go to the private repo:
// `send` refuses if the log folder is inside this public repo.

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { logDirFor, isInside } from './src/server-core.js';

const appDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(appDir, '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const home = (p) => p?.replace(/^~(?=\/|$)/, process.env.HOME || '~');
const CONTENT = resolve(home(arg('content', process.env.CRAWL_CONTENT || join(repoRoot, '..', 'rpg-gamemaster'))));
const LOG_DIR = logDirFor({ override: home(arg('logs', process.env.CRAWL_LOGS)), contentFound: existsSync(join(CONTENT, 'pack.json')), content: CONTENT, appDir });
const words = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const command = words[0] || 'list';

function files() {
  if (!existsSync(LOG_DIR)) return [];
  return readdirSync(LOG_DIR).filter((f) => f.endsWith('.jsonl')).sort().map((f) => join(LOG_DIR, f));
}

/** A night's entries in time order (screens send in batches, so the file isn't quite in order). */
function read(file) {
  const entries = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line, i) => {
    try { return { ...JSON.parse(line), _i: i }; } catch { return { lvl: 'warn', ev: 'unreadable-line', t: '', page: '?', _i: i }; }
  });
  const at = (e) => Date.parse(e.t) || 0;
  return entries.sort((a, b) => at(a) - at(b) || a._i - b._i);
}

function pick(name) {
  const all = files();
  if (!name) return all[all.length - 1];
  if (existsSync(name)) return resolve(name);
  return all.find((f) => basename(f) === name || basename(f).includes(name));
}

const MARK = { info: ' ', warn: '!', error: '✗', bug: '🐞' };
const time = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--:--');

/** One readable line per entry. */
function line(e) {
  const who = `${e.page || '?'}${e.dev ? `/${String(e.dev).slice(-4)}` : ''}${e.ip ? ` ${e.ip}` : ''}`;
  let what;
  if (e.ev === 'action') {
    const ch = e.changed || {};
    const bits = [ch.said?.join(' | '), ch.scene && `scene ${ch.scene}`, ch.fight && `fight ${ch.fight}`, ch.crawlers?.join('; '), ch.monsters?.join('; '), ch.tokens?.join(', '), ch.moveRequests && `asks ${ch.moveRequests.join(', ')}`].filter(Boolean);
    what = `${e.type}${e.action?.by && e.action.by !== 'gm' ? ` (from ${String(e.action.by).slice(-4)})` : ''}${e.refused ? ` REFUSED: ${e.refused}` : ''}${bits.length ? ` → ${bits.join(' · ')}` : ''}`;
  } else if (e.ev === 'snapshot') {
    what = `[snapshot: ${e.why}] scene ${e.state?.sceneId}${e.state?.encounter ? `, fight round ${e.state.encounter.round} ${e.state.encounter.phase}` : ''}`;
  } else if (e.ev === 'bug') {
    const { t, page, dev, lvl, ev, ip, note, me, _i, ...rest } = e;
    what = `BUG MARKED: "${note}" ${JSON.stringify(rest)}`;
  } else {
    const { t, page, dev, lvl, ev, ip, _i, ...rest } = e;
    const s = JSON.stringify(rest);
    what = `${ev}${s !== '{}' ? ` ${s.length > 220 ? `${s.slice(0, 220)}…` : s}` : ''}`;
  }
  return `${time(e.t)} ${MARK[e.lvl] || ' '} ${who.padEnd(26)} ${what}`;
}

function list() {
  const all = files();
  console.log(`Log folder: ${LOG_DIR}`);
  if (!all.length) { console.log('No logs yet. They appear once node crawl/server.mjs has run.'); return; }
  for (const f of all) {
    const entries = read(f);
    const bugs = entries.filter((e) => e.lvl === 'bug').length;
    const errors = entries.filter((e) => e.lvl === 'error').length;
    console.log(`  ${basename(f)}  ${(statSync(f).size / 1024).toFixed(0).padStart(6)} KB  ${String(entries.length).padStart(6)} entries  ${bugs} 🐞  ${errors} errors`);
  }
}

function show(name) {
  const f = pick(name);
  if (!f) { console.log(`No log found${name ? ` matching "${name}"` : ''} in ${LOG_DIR}.`); process.exitCode = 1; return; }
  console.log(`${f}\n`);
  for (const e of read(f)) console.log(line(e));
}

function bugs(name) {
  const f = pick(name);
  if (!f) { console.log(`No log found in ${LOG_DIR}.`); process.exitCode = 1; return; }
  const entries = read(f);
  const marks = entries.map((e, i) => [e, i]).filter(([e]) => e.lvl === 'bug' || e.lvl === 'error');
  console.log(`${f}: ${marks.length} 🐞 marks and errors\n`);
  for (const [e, i] of marks) {
    const at = Date.parse(e.t);
    console.log(`──── ${time(e.t)} ${e.lvl === 'bug' ? `🐞 "${e.note}"` : `✗ ${e.ev}`} ────`);
    for (const before of entries.slice(0, i + 1)) if (at - Date.parse(before.t) <= 120_000) console.log(line(before));
    console.log('');
  }
}

function send() {
  if (!existsSync(LOG_DIR) || !files().length) { console.log(`No logs to send in ${LOG_DIR}.`); return; }
  if (isInside(LOG_DIR, repoRoot)) {
    console.log(`The logs are in ${LOG_DIR}, inside the PUBLIC repo, so they won't be pushed.\nRun the server with the private content folder (or --logs inside it), or attach the files another way.`);
    process.exitCode = 1;
    return;
  }
  const git = (...a) => execFileSync('git', ['-C', LOG_DIR, ...a], { encoding: 'utf8' }).trim();
  let top;
  try { top = git('rev-parse', '--show-toplevel'); } catch {
    console.log(`${LOG_DIR} isn't inside a git repo, so there's nowhere to push. Share the .jsonl files another way.`);
    process.exitCode = 1;
    return;
  }
  if (isInside(top, repoRoot) || isInside(repoRoot, top)) { console.log('Refusing: that is the public repo.'); process.exitCode = 1; return; }
  const rel = relative(top, LOG_DIR) || '.';
  git('add', '--', rel);
  if (!git('diff', '--cached', '--name-only', '--', rel)) { console.log('The logs are already pushed. Nothing new to send.'); return; }
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  git('commit', '-m', `Crawl Night logs (${stamp})`, '--', rel);
  console.log(`Committed the logs in ${top}. Pushing…`);
  try {
    execFileSync('git', ['-C', top, 'push'], { stdio: 'inherit' });
    console.log('Sent. Say "check the Crawl Night logs" and they can be read from the private repo.');
  } catch {
    console.log('The commit is made but the push failed (no internet, or GitHub wants a login). Run "git push" in that folder later.');
    process.exitCode = 1;
  }
}

if (command === 'list') list();
else if (command === 'show') show(words[1]);
else if (command === 'bugs') bugs(words[1]);
else if (command === 'send') send();
else { console.log('Usage: node crawl/logs.mjs [list | show [file] | bugs [file] | send]'); process.exitCode = 1; }
