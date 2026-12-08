#!/usr/bin/env node
// Party mode: run this on the GM's Mac and everyone in the room joins over home Wi-Fi.
//
//   node crawl/server.mjs                       (content from ../rpg-gamemaster next to this repo)
//   node crawl/server.mjs --content ~/somewhere/rpg-gamemaster --port 8080
//
// It serves the app, relays messages between the GM console and the other screens (Server-Sent
// Events down, POST up), and serves the PRIVATE content folder to this network only:
//  - pack.json (the whole adventure, GM notes included) only to the GM: this Mac, or a device
//    that opened the GM link with the key printed below;
//  - images under img/ to anyone on the Wi-Fi (the TV, tablet and phones need them).
// Nothing here talks to the internet. No dependencies: plain Node 18+.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, dirname, resolve } from 'node:path';
import { networkInterfaces } from 'node:os';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { safeJoin, isLoopback, GM_MESSAGE_TYPES, PUBLIC_MESSAGE_TYPES } from './src/server-core.js';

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
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
const IMAGE_EXT = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif']);

const lanIps = () => Object.values(networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
const joinUrl = () => `http://${lanIps()[0] || 'localhost'}:${PORT}/crawl/`;
const contentFound = () => existsSync(join(CONTENT, 'pack.json'));
const isGm = (req) => isLoopback(req.socket.remoteAddress) || req.headers['x-crawl-key'] === GM_KEY;

const clients = new Set();
let lastView = null;

function broadcast(msg) {
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients) res.write(line);
}

async function sendFile(res, file, extraHeaders = {}) {
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store', ...extraHeaders });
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
    const beat = setInterval(() => res.write(': beat\n\n'), 20000);
    req.on('close', () => { clearInterval(beat); clients.delete(res); });
    return;
  }

  if (path === '/api/send' && req.method === 'POST') {
    let msg;
    try { msg = JSON.parse(await readBody(req)); } catch { json(res, 400, { error: 'bad message' }); return; }
    if (GM_MESSAGE_TYPES.has(msg?.type)) {
      if (!isGm(req)) { json(res, 403, { error: 'only the GM console can send that' }); return; }
      if (msg.type === 'view') lastView = msg;
    } else if (!PUBLIC_MESSAGE_TYPES.has(msg?.type)) {
      json(res, 400, { error: 'unknown message' });
      return;
    }
    broadcast(msg);
    json(res, 200, { ok: true });
    return;
  }

  if (path === '/api/info') {
    json(res, 200, { joinUrl: joinUrl(), lanIps: lanIps(), port: PORT, content: { found: contentFound(), folder: isGm(req) ? CONTENT : undefined }, gm: isGm(req), clients: clients.size });
    return;
  }

  if (path.startsWith('/content/')) {
    const rel = path.slice('/content/'.length);
    if (rel === 'pack.json') {
      if (!isGm(req)) { json(res, 403, { error: 'GM only' }); return; }
      await sendFile(res, join(CONTENT, 'pack.json'));
      return;
    }
    const file = rel.startsWith('img/') && IMAGE_EXT.has(extname(rel).toLowerCase()) ? safeJoin(CONTENT, rel) : null;
    if (!file) { json(res, 404, { error: 'not found' }); return; }
    await sendFile(res, file);
    return;
  }

  if (STATIC_PREFIXES.some((p) => path.startsWith(p))) {
    let rel = path.slice(1);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = safeJoin(repoRoot, rel);
    if (!file) { json(res, 404, { error: 'not found' }); return; }
    await sendFile(res, file);
    return;
  }

  json(res, 404, { error: 'not found' });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\nPort ${PORT} is busy. Is the game already running? Or try: node crawl/server.mjs --port 8090\n`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  const local = `http://localhost:${PORT}/crawl`;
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

  Content: ${contentFound() ? `${CONTENT}` : `NOT FOUND at ${CONTENT} (using the demo adventure)`}
  Stop with Ctrl+C. If macOS asks whether node may accept incoming connections, choose Allow.
`);
});
