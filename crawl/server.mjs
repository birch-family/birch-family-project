#!/usr/bin/env node
// Party mode: run this on the GM's Mac and everyone in the room joins over home Wi-Fi.
//
//   node crawl/server.mjs                       (content from ../rpg-gamemaster next to this repo)
//   node crawl/server.mjs --content ~/somewhere/rpg-gamemaster --port 8080
//   node crawl/server.mjs --logs ~/Desktop/crawl-logs     (log somewhere else)   --no-logs (don't log)
//   node crawl/server.mjs --no-send                       (keep the logs on this Mac only)
//   node crawl/server.mjs --tunnel                        (phones join from any network: see below)
//   node crawl/server.mjs --tunnel-url https://crawl.example.com   (your own tunnel to port+1)
//
// Local (the default): everyone joins over this Mac's Wi-Fi. --tunnel is for when that can't work
// (a guest network that keeps devices apart, a firewall, phones on cellular): it starts a
// Cloudflare quick tunnel (brew install cloudflared) to a second listener on port+1 that lets in
// only holders of tonight's join link (a new random key every start, in the QR code). The normal
// port then answers this Mac only. Screens on the tunnel collect messages by asking (long
// polling), because quick tunnels don't pass Server-Sent Events.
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
import { execFileSync, spawn } from 'node:child_process';
import { safeJoin, isLoopback, logDirFor, GM_MESSAGE_TYPES, PUBLIC_MESSAGE_TYPES, joinGate, quickTunnelUrl, quickTunnelFailure, MessageLog } from './src/server-core.js';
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
// --tunnel: Cloudflare quick tunnel; --tunnel-url: one you run yourself, pointed at TUNNEL_PORT
const TUNNEL = args.includes('--tunnel') || process.env.CRAWL_TUNNEL === '1';
let publicUrl = arg('tunnel-url', process.env.CRAWL_TUNNEL_URL || '')?.replace(/\/+$/, '') || null;
const TUNNELED = TUNNEL || !!publicUrl;
const TUNNEL_PORT = Number(arg('tunnel-port', PORT + 1));
const JOIN_KEY = randomBytes(18).toString('base64url'); // tonight's join link; a restart locks out the old one
let tunnelProc = null;
const STATIC_PREFIXES = ['/crawl/', '/shared/'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4' };
const IMAGE_EXT = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
const AUDIO_EXT = new Set(['.wav', '.mp3', '.ogg', '.m4a']);

const lanIps = () => Object.values(networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
const joinUrl = () => (TUNNELED && publicUrl ? `${publicUrl}/crawl/?join=${JOIN_KEY}` : `http://${lanIps()[0] || 'localhost'}:${PORT}/crawl/`);
const contentFound = () => existsSync(join(CONTENT, 'pack.json'));
// campaign packs (src/campaign/) beside pack.json, by id: floor-one.json → "floor-one"
const CAMPAIGN_IDS = ['floor-one'];
const campaignsFound = () => CAMPAIGN_IDS.filter((id) => existsSync(join(CONTENT, `${id}.json`)));
const availableAudio = () => {
  try {
    return readdirSync(join(CONTENT, 'audio')).filter((f) => !f.startsWith('.') && AUDIO_EXT.has(extname(f).toLowerCase())).sort();
  } catch { return []; }
};
// Through the tunnel every request comes from this Mac's own cloudflared, so "from this Mac" means
// nothing there: only the GM key counts.
const isGm = (req, url = null) => (!req.viaTunnel && isLoopback(req.socket.remoteAddress)) || req.headers['x-crawl-key'] === GM_KEY || url?.searchParams.get('key') === GM_KEY;
const ipOf = (req) => (req.viaTunnel
  ? `tunnel ${String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || '?').split(',')[0].trim()}`
  : String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''));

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

const stats = { views: 0, viewBytes: 0, intents: 0, fx: 0, refused: 0, logEntries: 0, turnedAway: 0 };
setInterval(() => {
  slog('stats', { clients: clientCount(), ...stats, memoryMB: Math.round(process.memoryUsage().rss / 1048576) });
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
  if (tunnelProc) tunnelProc.kill();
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

const clients = new Set(); // live connections (Server-Sent Events)
let lastView = null;
// screens that ask instead (long polling, over the tunnel): who's been seen, and who's waiting
const messages = new MessageLog();
const pollers = new Map(); // screen id → { at, ip }
const waiting = new Set(); // { res, since, timer }
const clientCount = () => clients.size + pollers.size;
setInterval(() => {
  for (const [id, p] of pollers) {
    if (Date.now() - p.at > 60000) { pollers.delete(id); slog('disconnect', { ip: p.ip, via: 'poll', clients: clientCount() }); }
  }
}, 30000).unref();

function broadcast(msg) {
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients) res.write(line);
  messages.push(msg);
  for (const w of [...waiting]) answerPoll(w);
}

function answerPoll(w) {
  waiting.delete(w);
  clearTimeout(w.timer);
  json(w.res, 200, messages.since(w.since));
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
  // TRANSPORT: how this screen hears the others (long polling through the tunnel, see net.js).
  if (path === '/crawl/src/mode.js') {
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
    res.end(`export const MODE = 'party';\nexport const TRANSPORT = '${req.viaTunnel ? 'poll' : 'events'}';\n`);
    return;
  }

  if (path === '/api/poll' && req.method === 'GET') {
    const id = String(url.searchParams.get('c') || '').slice(0, 80) || ipOf(req);
    if (!pollers.has(id)) slog('connect', { ip: ipOf(req), via: 'poll', clients: clientCount() + 1, agent: req.headers['user-agent'] });
    pollers.set(id, { at: Date.now(), ip: ipOf(req) });
    const since = Number(url.searchParams.get('since'));
    const now = messages.since(since);
    if (now.msgs.length || !(since >= 0)) { json(res, 200, now); return; }
    // nothing new yet: answer when something is, or after 25 s (well inside any tunnel's timeout)
    const w = { res, since, timer: null };
    w.timer = setTimeout(() => answerPoll(w), 25000);
    waiting.add(w);
    req.on('close', () => { if (waiting.delete(w)) clearTimeout(w.timer); });
    return;
  }

  if (path === '/api/events' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    if (lastView) res.write(`data: ${JSON.stringify(lastView)}\n\n`);
    clients.add(res);
    const since = Date.now();
    slog('connect', { ip: ipOf(req), clients: clientCount(), agent: req.headers['user-agent'] });
    const beat = setInterval(() => res.write(': beat\n\n'), 20000);
    req.on('close', () => {
      clearInterval(beat);
      clients.delete(res);
      slog('disconnect', { ip: ipOf(req), clients: clientCount(), seconds: Math.round((Date.now() - since) / 1000) });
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
    json(res, 200, { joinUrl: joinUrl(), tunnel: TUNNELED, lanIps: lanIps(), port: PORT, content: { found: contentFound(), campaigns: campaignsFound(), folder: gm ? CONTENT : undefined }, audio: gm ? availableAudio() : undefined, gm, clients: clientCount(), logs: gm ? { sending: SEND_LOGS, branch: LOG_BRANCH, last: lastSend } : undefined });
    return;
  }

  if (path.startsWith('/content/')) {
    const rel = path.slice('/content/'.length);
    if (rel === 'pack.json' || CAMPAIGN_IDS.some((id) => rel === `${id}.json`)) {
      if (!isGm(req, url)) { json(res, 403, { error: 'GM only' }); return; }
      await sendFile(req, res, join(CONTENT, rel));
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

// The tunnel's door: everything that comes through the tunnel arrives here (this Mac only), and
// gets in only with tonight's join link (then a cookie). Without it: "not found", nothing else.
const tunnelServer = createServer(async (req, res) => {
  req.viaTunnel = true;
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-robots-tag', 'noindex, nofollow');
  try {
    const url = new URL(req.url, 'http://x');
    const gate = joinGate({ url, cookieHeader: req.headers.cookie, key: JOIN_KEY, secure: !publicUrl || publicUrl.startsWith('https:') });
    if (gate.redirect) {
      slog('tunnel-join', { ip: ipOf(req), agent: req.headers['user-agent'] });
      res.writeHead(302, { location: gate.redirect, 'set-cookie': gate.cookie, 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (!gate.allow) {
      stats.turnedAway += 1;
      res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
      res.end('not found');
      return;
    }
    await handle(req, res);
  } catch (e) {
    slog('request-error', { url: req.url, method: req.method, error: e, via: 'tunnel' }, 'error');
    if (!res.headersSent) json(res, 500, { error: 'server error (it is in the log)' });
    else res.end();
  }
});

/** Start cloudflared's quick tunnel to the door; resolves to its https address. Exits if it can't. */
function startQuickTunnel() {
  return new Promise((ok) => {
    const bin = process.env.CLOUDFLARED || 'cloudflared';
    tunnelProc = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${TUNNEL_PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
    let url = null;
    let said = '';
    const give = setTimeout(() => {
      console.error(`\n  The tunnel didn't start within 45 s. cloudflared said:\n${said.split('\n').slice(-8).map((l) => `    ${l}`).join('\n')}\n  Is this Mac online? Or play on the local network: node crawl/server.mjs (without --tunnel)\n`);
      process.exit(1);
    }, 45000);
    let connected = false;
    const read = (d) => {
      said += d;
      if (!url && (url = quickTunnelUrl(said))) {
        clearTimeout(give);
        ok(url);
        setTimeout(() => {
          if (connected || stopping) return;
          console.error(`\n  ⚠️  The tunnel has an address but hasn't connected to Cloudflare yet. cloudflared said:\n${said.split('\n').filter((l) => /ERR|WRN/.test(l)).slice(-4).map((l) => `    ${l.trim()}`).join('\n')}\n  Phones can't join through it until it does. Is this Mac online (and not behind a firewall that blocks it)?\n`);
          slog('tunnel-not-connected', { url, said: said.slice(-2000) }, 'warn');
        }, 30000).unref();
      }
      if (!connected && /Registered tunnel connection/i.test(String(d))) {
        connected = true;
        console.log('  ✓ The tunnel is connected: phones can join from any network.');
        slog('tunnel-connected', { url });
      }
    };
    tunnelProc.stdout.on('data', read);
    tunnelProc.stderr.on('data', read);
    tunnelProc.on('error', (e) => {
      console.error(e.code === 'ENOENT'
        ? '\n  --tunnel needs cloudflared. Install it once: brew install cloudflared\n  (or play on the local network: node crawl/server.mjs without --tunnel)\n'
        : `\n  Couldn't start cloudflared: ${e.message}\n`);
      process.exit(1);
    });
    tunnelProc.on('exit', async (code) => {
      if (!url) {
        // it never got a tunnel: say why, and don't start with a QR code that leads nowhere
        console.error(`\n  Cloudflare didn't give us a tunnel. cloudflared said:\n${(quickTunnelFailure(said) || said.split('\n').slice(-6).join('\n')).split('\n').map((l) => `    ${l}`).join('\n')}\n
  Usually: try again in a minute (Cloudflare limits how often a computer can ask), check this Mac
  is online, or remove ~/.cloudflared/config.yml if you set up a named tunnel (quick tunnels won't
  start with one). Or play on the local network: node crawl/server.mjs (without --tunnel)\n`);
        slog('tunnel-failed', { code, said: said.slice(-3000) }, 'error');
        process.exit(1);
      }
      await new Promise((later) => setTimeout(later, 500)); // Ctrl+C reaches cloudflared too: that's not a failure
      if (stopping) return;
      console.error(`\n  ⚠️  The tunnel stopped (cloudflared exited, code ${code}). Phones on it can't reach the game. Restart the server to get a new tunnel and QR code.\n`);
      slog('tunnel-stopped', { code }, 'error');
    });
  });
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\nPort ${PORT} is busy. Is the game already running? Or try: node crawl/server.mjs --port 8090\n`);
  else console.error(e);
  process.exit(1);
});
tunnelServer.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\nPort ${TUNNEL_PORT} (the tunnel's) is busy. Try: --tunnel-port 8095\n`);
  else console.error(e);
  process.exit(1);
});

if (TUNNELED) {
  tunnelServer.listen(TUNNEL_PORT, '127.0.0.1', async () => {
    if (TUNNEL && !publicUrl) {
      console.log('  Starting the tunnel…');
      publicUrl = await startQuickTunnel();
    }
    start();
  });
} else start();

function start() {
  // with a tunnel, the normal port answers this Mac only (the GM console and the TV window): the
  // local network can't reach the game without tonight's link
  server.listen(PORT, TUNNELED ? '127.0.0.1' : '0.0.0.0', banner);
}

function banner() {
  const local = `http://localhost:${PORT}/crawl`;
  slog('server-start', {
    app: gitVersion(repoRoot),
    content: contentFound() ? { folder: CONTENT, version: gitVersion(CONTENT) } : { folder: CONTENT, found: false },
    node: process.version,
    os: `${platform()} ${release()}`,
    port: PORT,
    lan: TUNNELED ? 'off (tunnel)' : lanIps(),
    tunnel: TUNNELED ? { quick: TUNNEL, url: publicUrl, port: TUNNEL_PORT } : undefined,
  });
  const joining = TUNNELED
    ? `  Everyone else, on ANY network: scan the QR code on the TV, or send them this link.
  It's tonight's key (anyone with it can join; restarting the server makes a new one):
    ${joinUrl()}

  The TV or the GM console on another device:
    TV           ${publicUrl}/crawl/tv.html?join=${JOIN_KEY}
    GM console   ${publicUrl}/crawl/gm.html?join=${JOIN_KEY}#key=${GM_KEY}   (keep this one to yourself)

  The local network is off while the tunnel is on: only this Mac and those links reach the game.${TUNNEL ? '' : `
  Your tunnel must forward ${publicUrl} to http://127.0.0.1:${TUNNEL_PORT}.`}`
    : `  Player phones and computers (same Wi-Fi), or scan the QR code on the TV:
    ${joinUrl()}

  GM console from another device (keep this link private):
    ${joinUrl()}gm.html#key=${GM_KEY}`;
  console.log(`
  ┌───────────────────────────────────────────────────────────────┐
  │  CRAWL NIGHT is running (party mode${TUNNELED ? ', web tunnel)  ' : ')            '}            │
  └───────────────────────────────────────────────────────────────┘
  On this Mac:
    GM console   ${local}/gm.html
    TV           ${local}/tv.html     (drag that window onto the TV, then full screen)

${joining}

  Content: ${contentFound() ? `${CONTENT}` : `NOT FOUND at ${CONTENT} (using the sample adventure)`}
  Log:     ${NO_LOGS ? 'off (--no-logs)' : `${LOG_DIR}/  (something wrong? tap 🐞 on the GM console or a phone's Sheet tab)`}
  Sending: ${SEND_LOGS ? `the logs push to the private repo's ${LOG_BRANCH} branch every 10 minutes and when you stop` : 'off: the logs stay on this Mac (node crawl/logs.mjs send to push them)'}
  Stop with Ctrl+C.${TUNNELED ? '' : ' If macOS asks whether node may accept incoming connections, choose Allow.'}
`);
}
