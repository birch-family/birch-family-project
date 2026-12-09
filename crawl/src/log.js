// The debug log for this screen. Every page (GM, TV, table, phones) writes short entries here;
// in party mode they're sent in small batches to crawl/server.mjs, which appends them to one log
// file per game night on the GM's Mac (in the private content folder, never this public repo).
// `node crawl/logs.mjs` reads them back; see crawl/README.md "Logs and bug reports".
//
// What gets logged, on purpose:
//  - page loads, connection drops and reconnects, messages refused;
//  - on the GM console: every game action with what it changed, and full-state snapshots;
//  - uncaught errors and promise rejections on any screen;
//  - 🐞 "something's wrong" marks from the GM console or a phone, with the note typed in.
// Never call it from a requestAnimationFrame loop: log events, not frames.

import { MODE } from './mode.js';
import { makeEntry, createRateCap, trimForLog } from './logcore.js';

const RING = 400;          // entries kept in memory (window.crawlLog, for the browser's dev tools)
const BATCH_MS = 1500;     // wait this long to group entries into one POST
const BATCH_MAX = 60;      // or send as soon as this many are waiting

let page = '?';
let dev = '';
const ring = [];
let queue = [];
let timer = null;
const cap = createRateCap({ max: 150, windowMs: 10_000 });

function deviceTag() {
  try {
    const s = MODE === 'party' ? localStorage : sessionStorage;
    return s.getItem('crawl-device') || '';
  } catch { return ''; }
}

function post(entries, beacon = false) {
  if (MODE !== 'party' || !entries.length) return;
  const body = JSON.stringify({ entries });
  if (beacon && navigator.sendBeacon) {
    navigator.sendBeacon('/api/log', new Blob([body], { type: 'application/json' }));
    return;
  }
  fetch('/api/log', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: body.length < 60_000 })
    .catch(() => {
      // offline (phone asleep, Wi-Fi blip): keep them for the next try, oldest dropped first
      queue = [...entries, ...queue].slice(-RING);
    });
}

function flush(beacon = false) {
  clearTimeout(timer);
  timer = null;
  const dropped = cap.takeDropped();
  if (dropped) queue.push(makeEntry({ page, dev, lvl: 'warn', ev: 'log-flood', data: { dropped }, now: new Date() }));
  const batch = queue;
  queue = [];
  post(batch, beacon);
}

/**
 * Add one entry. lvl: 'info' | 'warn' | 'error' | 'bug'. { raw: true } keeps the data whole
 * (game-state snapshots); raw entries, bugs and errors are never dropped by the flood guard.
 */
export function log(ev, data = {}, lvl = 'info', { raw = false } = {}) {
  if (!cap.allow(Date.now()) && !raw && lvl !== 'bug' && lvl !== 'error') return;
  if (!dev) dev = deviceTag();
  const entry = makeEntry({ page, dev, lvl, ev, data, now: new Date(), raw });
  ring.push(raw ? { ...entry, state: '(snapshot: see the log file)' } : entry);
  if (ring.length > RING) ring.shift();
  if (MODE !== 'party') return;
  queue.push(entry);
  if (lvl === 'error' || lvl === 'bug' || queue.length >= BATCH_MAX) flush();
  else if (!timer) timer = setTimeout(flush, BATCH_MS);
}

export const logWarn = (ev, data) => log(ev, data, 'warn');
export const logError = (ev, data) => log(ev, data, 'error');

/** A 🐞 mark: the player or GM says something went wrong, in their own words. */
export function logBug(note, data = {}) {
  log('bug', { note: String(note || '').slice(0, 1000), url: location.pathname + location.hash.replace(/key=[\w-]+/, 'key=…'), ...data }, 'bug');
}

/** The last few hundred entries from this screen (also on window.crawlLog). */
export const recentLog = () => ring.slice();

/** Start logging for this page: records the load and catches uncaught errors. Call once. */
export function startLog(pageName) {
  page = pageName;
  dev = deviceTag();
  window.crawlLog = ring;
  window.addEventListener('error', (e) => {
    log('page-error', { message: e.message, at: e.filename ? `${e.filename.replace(location.origin, '')}:${e.lineno}:${e.colno}` : undefined, stack: e.error?.stack }, 'error');
  });
  window.addEventListener('unhandledrejection', (e) => {
    log('promise-error', { reason: trimForLog(e.reason) }, 'error');
  });
  // phones lock and tabs close: send what's waiting before the page goes away
  window.addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => {
    log('visibility', { state: document.visibilityState });
    if (document.visibilityState === 'hidden') flush(true);
  });
  log('page-load', {
    mode: MODE,
    url: location.pathname,
    screen: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio || 1}x`,
    agent: navigator.userAgent,
  });
}
