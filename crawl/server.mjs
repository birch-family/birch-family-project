#!/usr/bin/env node
// Party mode: run this on the GM's Mac and everyone in the room joins over home Wi-Fi.
//
//   node crawl/server.mjs                       (content from ../rpg-gamemaster next to this repo)
//   node crawl/server.mjs --content ~/somewhere/rpg-gamemaster --port 8080
//   node crawl/server.mjs --logs ~/Desktop/crawl-logs     (log somewhere else)   --no-logs (don't log)
//   node crawl/server.mjs --no-send                       (keep the logs on this Mac only)
//
// It serves the app, relays messages between the GM console and the other screens (Server-Sent
// Events down, POST up), and serves the PRIVATE content folder to this network only:
//  - pack.json (the whole adventure, GM notes included) only to the GM: this Mac, or a device
//    that opened the GM link with the key printed below;
//  - images under img/ to anyone on the Wi-Fi (the TV, tablet and phones need them).
// It also keeps a debug log for the night (one .jsonl file per run, in <content>/logs/): what every
// screen did, every game action, snapshots, errors and 🐞 marks. Read it with `node crawl/logs.mjs`.
// The logs send themselves to the PRIVATE content repo's `crawl-logs` branch (src/logship.js): a
// minute after start (last night's), every 10 minutes while there's anything new, and on the way out.
// That git push is the only thing here that talks to the internet. No dependencies: plain Node 18+.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, appendFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, extname, dirname, resolve } from 'node:path';
import { networkInterfaces, platform, release } from 'node:os';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { safeJoin, isLoopback, logDirFor, GM_MESSAGE_TYPES, PUBLIC_MESSAGE_TYPES } from './src/server-core.js';
import { cleanBatch, logFileName, makeEntry } from './src/logcore.js';
import { shipLogs, LOG_BRANCH } from './src/logship.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PORT = Number(arg('port', process.env.CRAWL_PORT || 8080));
const CONTENT = resolve(arg('content', process.env.CRAWL_CONTENT || join(repoRoot, '..', 'rpg-gamemaster')).replace(/^~(?=\/|$)/, process.env.HOME || '~'));
const GM_KEY = randomBytes(9).toString('base64url');
const STATIC_PREFIXES = ['/crawl/', '/shared/'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4' };
const IMAGE_EXT = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
const AUDIO_EXT = new Set(['.wav', '.mp3', '.ogg', '.m4a']);

const lanIps = () => Object.values(networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
const joinUrl = () => `http://${lanIps()[0] || 'localhost'}:${PORT}/crawl/`;
const contentFound = () => existsSync(join(CONTENT, 'pack.json'));
const availableAudio = () => {
  try {
    return readdirSync(join(CONTENT, 'audio')).filter((f) => !f.startsWith('.') && AUDIO_EXT.has(extname(f).toLowerCase())).sort();
  } catch { return []; }
};
const isGm = (req, url = null) => isLoopback(req.socket.remoteAddress) || req.headers['x-crawl-key'] === GM_KEY || url?.searchParams.get('key') === GM_KEY;
const ipOf = (req) => String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');

// ------------------------------------------------------------------ the debug log
const appDir = dirname(fileURLToPath(import.meta.url));
const NO_LOGS = args.includes('--no-logs');
const LOG_DIR = logDirFor({ override: arg('logs', process.env.CRAWL_LOGS)?.replace(/^~(?=\/|$)/, process.env.HOME || '~'), contentFound: contentFound(), content: CONTENT, appDir });
const MAX_LOG_FILE = 25 * 1024 * 1024; // then start a "-part2" file
const startedAt = new Date();
let logFile = null;
let logPart = 0;
let logBytes = 0;
let logBroken = false;
let logWritten = 0; // bytes written this run, so the sender knows when there's something new

function writeLog(entries) {
  if (NO_LOGS || logBroken || !entries.length) return;
  try {
    const text = `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`;
    if (!logFile || logBytes + text.length > MAX_LOG_FILE) {
      if (logFile) logPart += 1;
      mkdirSync(LOG_DIR, { recursive: true });
      logFile = join(LOG_DIR, logFileName(startedAt, logPart));
      logBytes = 0;
    }
    appendFileSync(logFile, text);
    logBytes += text.length;
    logWritten += text.length;
  } catch (e) {
    logBroken = true;
    console.error(`\n  Couldn't write the game log in ${LOG_DIR}: ${e.message}. The game still works; it just isn't logging.\n`);
  }
}
const slog = (ev, data = {}, lvl = 'info') => writeLog([makeEntry({ page: 'server', lvl, ev, data, now: new Date() })]);

// ---- sending the logs to the private repo, so they can be read without anyone remembering to
const SEND_LOGS = !NO_LOGS && !args.includes('--no-send') && process.env.CRAWL_SEND_LOGS !== '0';
const SEND_EVERY_MS = 10 * 60 * 1000;
let sending = null;
let sentUpTo = -1; // logWritten at the last successful send
let lastSend = null; // { sent, failed, message, at, why }
let lastFailure = '';
function sendLogs(why) {
  if (!SEND_LOGS) return Promise.resolve({ sent: false, failed: true, message: 'Sending logs is turned off (--no-send).' });
  if (sending) return sending;
  const upTo = logWritten;
  sending = shipLogs({ logDir: LOG_DIR, publicRoot: join(appDir, '..') }).then((r) => {
    lastSend = { ...r, at: Date.now(), why };
    if (!r.failed) sentUpTo = upTo;
    if (r.sent) { console.log(`  📤 ${r.message}`); lastFailure = ''; }
    // a failure goes in the log once (logging every retry would make "something new" forever)
    if (r.failed && r.message !== lastFailure) { lastFailure = r.message; console.log(`  📤 ${r.message}`); slog('logs-not-sent', { why, message: r.message }, 'warn'); }
    return lastSend;
  }).finally(() => { sending = null; });
  return sending;
}
if (SEND_LOGS) {
  setTimeout(() => { sendLogs('start'); }, 60 * 1000).unref(); // last night's log, if it never went
  setInterval(() => { if (logWritten !== sentUpTo) sendLogs('every 10 minutes'); }, SEND_EVERY_MS).unref();
}

/** Which version of the code and content is running: the commit and whether there are local edits. */
function gitVersion(dir) {
  try {
    const sha = execFileSync('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const dirty = execFileSync('git', ['-C', dir, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return `${sha}${dirty ? ' (+ local edits)' : ''}`;
  } catch { return 'unknown'; }
}

const stats = { views: 0, viewBytes: 0, intents: 0, fx: 0, refused: 0, logEntries: 0 };
setInterval(() => {
  slog('stats', { clients: clients.size, ...stats, memoryMB: Math.round(process.memoryUsage().rss / 1048576) });
}, 5 * 60 * 1000).unref();

process.on('uncaughtException', (e) => {
  slog('server-crash', { error: e }, 'error');
  console.error(e);
  process.exit(1);
});
let stopping = false;
async function stop() {
  if (stopping) process.exit(0); // a second Ctrl+C: don't wait for the log to send
  stopping = true;
  slog('server-stop', { minutes: Math.round((Date.now() - startedAt) / 60000), ...stats });
  if (SEND_LOGS && logFile) {
    console.log('\n  Sending tonight\'s log to the private repo… (Ctrl+C again to skip)');
    const r = await Promise.race([sendLogs('server stopped'), new Promise((ok) => setTimeout(() => ok({ failed: true, message: 'Took too long; it sends next time the server starts.' }), 45000))]);
    if (!r.sent) console.log(`  📤 ${r.message}`);
  }
  console.log(logFile ? `\n  Stopped. Tonight's log: ${logFile}\n` : '\n  Stopped.\n');
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, stop);

const clients = new Set();
let lastView = null;

function broadcast(msg) {
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients) res.write(line);
}

async function sendFile(req, res, file, extraHeaders = {}) {
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    const body = await readFile(file);
    const baseHeaders = {
      'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
      'accept-ranges': 'bytes',
      ...extraHeaders,
    };
    const range = req.headers.range;
    const m = typeof range === 'string' && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (m && body.length > 0) {
      const start = m[1] ? Number(m[1]) : Math.max(0, body.length - Number(m[2]));
      const end = m[2] && m[1] ? Math.min(body.length - 1, Number(m[2])) : body.length - 1;
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && end < body.length) {
        const chunk = body.subarray(start, end + 1);
        res.writeHead(206, { ...baseHeaders, 'content-range': `bytes ${start}-${end}/${body.length}`, 'content-length': chunk.length });
        res.end(chunk);
        return;
      }
      res.writeHead(416, { 'content-range': `bytes */${body.length}` });
      res.end();
      return;
    }
    res.writeHead(200, { ...baseHeaders, 'content-length': body.length });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  }
}

function readBody(req, limit = 512 * 1024) {
  return new Promise((ok, bad) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { bad(new Error('too big')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', bad);
  });
}

const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };

const server = createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (e) {
    slog('request-error', { url: req.url, method: req.method, error: e }, 'error');
    if (!res.headersSent) json(res, 500, { error: 'server error (it is in the log)' });
    else res.end();
  }
});

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const path = decodeURIComponent(url.pathname);

  if (path === '/' || path === '/crawl') { res.writeHead(302, { location: '/crawl/' }); res.end(); return; }

  // The app reads its mode from this module; on GitHub Pages the file in the repo says 'demo'.
  if (path === '/crawl/src/mode.js') {
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
    res.end("export const MODE = 'party';\n");
    return;
  }

  if (path === '/api/events' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    if (lastView) res.write(`data: ${JSON.stringify(lastView)}\n\n`);
    clients.add(res);
    const since = Date.now();
    slog('connect', { ip: ipOf(req), clients: clients.size, agent: req.headers['user-agent'] });
    const beat = setInterval(() => res.write(': beat\n\n'), 20000);
    req.on('close', () => {
      clearInterval(beat);
      clients.delete(res);
      slog('disconnect', { ip: ipOf(req), clients: clients.size, seconds: Math.round((Date.now() - since) / 1000) });
    });
    return;
  }

  if (path === '/api/log' && req.method === 'POST') {
    let body;
    try { body = JSON.parse(await readBody(req, 4 * 1024 * 1024)); } catch { json(res, 400, { error: 'bad log batch' }); return; }
    const ip = ipOf(req);
    const entries = cleanBatch(body).map((e) => ({ ...e, ip }));
    stats.logEntries += entries.length;
    writeLog(entries);
    json(res, 200, { ok: true });
    return;
  }

  if (path === '/api/send' && req.method === 'POST') {
    let msg;
    let raw;
    try { raw = await readBody(req); msg = JSON.parse(raw); } catch (e) { slog('send-rejected', { ip: ipOf(req), why: e.message }, 'warn'); json(res, 400, { error: 'bad message' }); return; }
    if (GM_MESSAGE_TYPES.has(msg?.type)) {
      if (!isGm(req)) { slog('send-rejected', { ip: ipOf(req), type: msg.type, why: 'not the GM' }, 'warn'); json(res, 403, { error: 'only the GM console can send that' }); return; }
      if (msg.type === 'view') { lastView = msg; stats.views += 1; stats.viewBytes += raw.length; }
    } else if (!PUBLIC_MESSAGE_TYPES.has(msg?.type)) {
      slog('send-rejected', { ip: ipOf(req), type: msg?.type, why: 'unknown message' }, 'warn');
      json(res, 400, { error: 'unknown message' });
      return;
    }
    // the GM console logs each action in full; here, who sent what, so a lost message shows up
    if (msg.type === 'hello') slog('hello', { ip: ipOf(req), role: msg.role, dev: msg.dev });
    else if (msg.type === 'intent') { stats.intents += 1; slog('intent', { ip: ipOf(req), by: msg.by, action: msg.action?.type }); }
    else if (msg.type === 'bug') slog('bug-relayed', { ip: ipOf(req), by: msg.by, note: msg.note }); // the phone logs the 🐞 itself
    else if (msg.type === 'refused') { stats.refused += 1; slog('refused', { to: msg.to, error: msg.error }, 'warn'); }
    else if (msg.type === 'fx') stats.fx += 1;
    broadcast(msg);
    json(res, 200, { ok: true });
    return;
  }

  if (path === '/api/send-logs' && req.method === 'POST') {
    if (!isGm(req, url)) { json(res, 403, { error: 'GM only' }); return; }
    json(res, 200, await sendLogs('the GM asked'));
    return;
  }

  if (path === '/api/info') {
    const gm = isGm(req, url);
    json(res, 200, { joinUrl: joinUrl(), lanIps: lanIps(), port: PORT, content: { found: contentFound(), folder: gm ? CONTENT : undefined }, audio: gm ? availableAudio() : undefined, gm, clients: clients.size, logs: gm ? { sending: SEND_LOGS, branch: LOG_BRANCH, last: lastSend } : undefined });
    return;
  }

  if (path.startsWith('/content/')) {
    const rel = path.slice('/content/'.length);
    if (rel === 'pack.json') {
      if (!isGm(req, url)) { json(res, 403, { error: 'GM only' }); return; }
      await sendFile(req, res, join(CONTENT, 'pack.json'));
      return;
    }
    if (rel.startsWith('audio/') && AUDIO_EXT.has(extname(rel).toLowerCase())) {
      if (!isGm(req, url)) { json(res, 403, { error: 'GM only' }); return; }
      const file = safeJoin(CONTENT, rel);
      if (!file) { json(res, 404, { error: 'not found' }); return; }
      await sendFile(req, res, file);
      return;
    }
    const file = rel.startsWith('img/') && IMAGE_EXT.has(extname(rel).toLowerCase()) ? safeJoin(CONTENT, rel) : null;
    if (!file) { json(res, 404, { error: 'not found' }); return; }
    await sendFile(req, res, file);
    return;
  }

  if (STATIC_PREFIXES.some((p) => path.startsWith(p))) {
    if (path.startsWith('/crawl/logs/')) { json(res, 404, { error: 'not found' }); return; } // never serve logs
    let rel = path.slice(1);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = safeJoin(repoRoot, rel);
    if (!file) { json(res, 404, { error: 'not found' }); return; }
    await sendFile(req, res, file);
    return;
  }

  json(res, 404, { error: 'not found' });
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\nPort ${PORT} is busy. Is the game already running? Or try: node crawl/server.mjs --port 8090\n`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  const local = `http://localhost:${PORT}/crawl`;
  slog('server-start', {
    app: gitVersion(repoRoot),
    content: contentFound() ? { folder: CONTENT, version: gitVersion(CONTENT) } : { folder: CONTENT, found: false },
    node: process.version,
    os: `${platform()} ${release()}`,
    port: PORT,
    lan: lanIps(),
  });
  console.log(`
  ┌───────────────────────────────────────────────────────────────┐
  │  CRAWL NIGHT is running (party mode)                          │
  └───────────────────────────────────────────────────────────────┘
  On this Mac:
    GM console   ${local}/gm.html
    TV           ${local}/tv.html     (drag that window onto the TV, then full screen)

  Phones and the table tablet (same Wi-Fi), or scan the QR code on the TV:
    ${joinUrl()}

  GM console from another device (keep this link private):
    ${joinUrl()}gm.html#key=${GM_KEY}

  Content: ${contentFound() ? `${CONTENT}` : `NOT FOUND at ${CONTENT} (using the sample adventure)`}
  Log:     ${NO_LOGS ? 'off (--no-logs)' : `${LOG_DIR}/  (something wrong? tap 🐞 on the GM console or a phone's Sheet tab)`}
  Sending: ${SEND_LOGS ? `the logs push to the private repo's ${LOG_BRANCH} branch every 10 minutes and when you stop` : 'off: the logs stay on this Mac (node crawl/logs.mjs send to push them)'}
  Stop with Ctrl+C. If macOS asks whether node may accept incoming connections, choose Allow.
`);
});
