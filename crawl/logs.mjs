#!/usr/bin/env node
// Read and share Crawl Night's debug logs (written by crawl/server.mjs, one file per game night).
//
//   node crawl/logs.mjs                 list the log files, with how many 🐞 marks and errors each has
//   node crawl/logs.mjs show            the latest night as a readable timeline
//   node crawl/logs.mjs show <file>     a particular night (a name from the list, or a path)
//   node crawl/logs.mjs bugs            just the 🐞 marks and errors, each with the 2 minutes before it
//   node crawl/logs.mjs send            push the logs to the PRIVATE content repo's crawl-logs branch,
//                                        so they can be read to fix what went wrong (the server also
//                                        does this by itself; see src/logship.js)
//   node crawl/logs.mjs fetch           a game night on the WEBSITE: bring its log home from the relay
//                                        (sealed there by the GM console; opened with the GM key in
//                                        <content>/crawl-keys.json), then send it like `send`.
//                                        --no-send just fetches. --db/--ns: Firebase's emulator, for tests.
//
// Options: --content <folder> (default ../rpg-gamemaster), --logs <folder> (if the server used one).
// Logs hold names and details from the private adventure, so they only ever go to the private repo:
// `send` refuses if the log folder is inside this public repo.

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { logDirFor, isInside } from './src/server-core.js';
import { fetchRelayLogs } from './src/logfetch.js';
import { FIREBASE } from './src/cloud-config.js';
import { shipLogs, LOG_BRANCH } from './src/logship.js';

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

async function send() {
  const r = await shipLogs({ logDir: LOG_DIR, publicRoot: repoRoot });
  console.log(r.message);
  if (r.sent) console.log(`Say "check the Crawl Night logs" and they can be read from the private repo's ${LOG_BRANCH} branch.`);
  if (r.failed) process.exitCode = 1;
}

async function fetchLogs() {
  if (isInside(LOG_DIR, repoRoot)) { console.log(`The log folder ${LOG_DIR} is inside the public app repo. Use --content with the private content folder.`); process.exitCode = 1; return; }
  let gm = '';
  try { gm = JSON.parse(readFileSync(join(CONTENT, 'crawl-keys.json'), 'utf8')).gm || ''; } catch { /* below */ }
  if (!gm) { console.log(`No GM key in ${join(CONTENT, 'crawl-keys.json')} (crawl/seal.mjs makes it).`); process.exitCode = 1; return; }
  try {
    const r = await fetchRelayLogs({ gmKey: gm, logDir: LOG_DIR, db: arg('db', FIREBASE.databaseURL), ns: arg('ns', '') });
    console.log(r.message);
  } catch (e) {
    console.log(`Couldn't fetch the logs: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  if (!args.includes('--no-send')) await send();
}

if (command === 'list') list();
else if (command === 'show') show(words[1]);
else if (command === 'bugs') bugs(words[1]);
else if (command === 'send') send();
else if (command === 'fetch') fetchLogs();
else { console.log('Usage: node crawl/logs.mjs [list | show [file] | bugs [file] | send | fetch]'); process.exitCode = 1; }
