// The web tunnel (server.mjs --tunnel / --tunnel-url): the door lets in only tonight's join link,
// nothing through it counts as the GM's Mac, screens there poll, and the local network is shut.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { cookieValue, sameSecret, joinGate, quickTunnelUrl, quickTunnelFailure, MessageLog, JOIN_COOKIE } from '../src/server-core.js';

test('the join link sets a cookie and leaves the address bar; anything else is turned away', () => {
  const key = 'k3y-for-tonight_0123456789';
  const g = joinGate({ url: new URL(`http://x/crawl/play.html?join=${key}&x=1`), cookieHeader: '', key });
  assert.equal(g.redirect, '/crawl/play.html?x=1');
  assert.match(g.cookie, new RegExp(`^${JOIN_COOKIE}=${key}; Path=/; HttpOnly; SameSite=Lax; Max-Age=\\d+; Secure$`));
  assert.deepEqual(joinGate({ url: new URL('http://x/crawl/'), cookieHeader: `a=1; ${JOIN_COOKIE}=${key}`, key }), { allow: true });
  assert.deepEqual(joinGate({ url: new URL('http://x/crawl/?join=guess'), cookieHeader: '', key }), { allow: false });
  assert.deepEqual(joinGate({ url: new URL('http://x/crawl/'), cookieHeader: `${JOIN_COOKIE}=old-key`, key }), { allow: false }, 'last night’s cookie');
  assert.deepEqual(joinGate({ url: new URL('http://x/crawl/'), cookieHeader: '', key }), { allow: false });
  assert.equal(cookieValue('a=1; b = two', 'b'), 'two');
  assert.ok(sameSecret('abc', 'abc') && !sameSecret('abc', 'abd') && !sameSecret('abc', 'abcd') && !sameSecret('', ''));
  assert.equal(quickTunnelUrl('INF |  https://grand-tiny-words.trycloudflare.com   |'), 'https://grand-tiny-words.trycloudflare.com');
  assert.equal(quickTunnelUrl('INF Requesting new quick Tunnel on trycloudflare.com...'), null);
  // asking failed: the error names Cloudflare's API address, which is not a tunnel
  const failed = 'INF Requesting new quick Tunnel on trycloudflare.com...\nfailed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: i/o timeout';
  assert.equal(quickTunnelUrl(failed), null);
  assert.match(quickTunnelFailure(failed), /failed to request quick Tunnel/);
  assert.equal(quickTunnelUrl('see https://api.trycloudflare.com then |  https://ok-words.trycloudflare.com  |'), 'https://ok-words.trycloudflare.com');
});

test('polling screens get what they missed, or the latest state when too far behind', () => {
  const log = new MessageLog(3);
  assert.deepEqual(log.since(-1), { seq: 0, msgs: [] });
  log.push({ type: 'view', v: 1 });
  log.push({ type: 'fx', n: 1 });
  log.push({ type: 'view', v: 2 });
  assert.deepEqual(log.since(0).msgs, [{ type: 'fx', n: 1 }, { type: 'view', v: 2 }], 'an older view is left out');
  assert.deepEqual(log.since(-1).msgs, [{ type: 'view', v: 2 }], 'a new screen gets the state');
  log.push({ type: 'fx', n: 2 });
  log.push({ type: 'fx', n: 3 });
  assert.deepEqual(log.since(0).msgs, [{ type: 'view', v: 2 }], 'fell behind what is kept: the state');
  assert.deepEqual(log.since(4), { seq: 5, msgs: [{ type: 'fx', n: 3 }] });
  assert.deepEqual(log.since(99).msgs, [{ type: 'view', v: 2 }], 'a number from before a restart: the state');
});

// ---- the real server, with --tunnel-url pointing at its own door (as a tunnel would)
const port = 18500 + Math.floor(Math.random() * 400);
const door = port + 1;
let proc;
let out = '';
let joinKey = '';
let gmKey = '';
const local = (p, o) => fetch(`http://127.0.0.1:${port}${p}`, { redirect: 'manual', ...o });
const tunnel = (p, o = {}) => fetch(`http://127.0.0.1:${door}${p}`, { redirect: 'manual', ...o, headers: { 'cf-connecting-ip': '203.0.113.9', ...(o.headers || {}) } });

before(async () => {
  const server = fileURLToPath(new URL('../server.mjs', import.meta.url));
  proc = spawn(process.execPath, [server, '--port', String(port), '--tunnel-url', `https://crawl.example.test`, '--no-logs', '--content', '/nonexistent-crawl-content'], { stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout.on('data', (d) => { out += d; });
  proc.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !/Stop with Ctrl\+C/.test(out); i += 1) await new Promise((ok) => setTimeout(ok, 100));
  joinKey = out.match(/\?join=([\w-]+)/)?.[1] || '';
  gmKey = out.match(/#key=([\w-]+)/)?.[1] || '';
  assert.ok(joinKey && gmKey, `server started:\n${out}`);
});
after(() => proc?.kill());

test('through the tunnel: no link, no game; the link lets a phone in', async () => {
  for (const p of ['/crawl/', '/crawl/play.html', '/api/info', '/api/poll?since=-1', '/content/img/x.png', '/crawl/?join=guess']) {
    const r = await tunnel(p);
    assert.equal(r.status, 404, p);
    assert.equal(await r.text(), 'not found');
  }
  const r = await tunnel(`/crawl/?join=${joinKey}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/crawl/');
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const page = await tunnel('/crawl/', { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.match(await (await tunnel('/crawl/src/mode.js', { headers: { cookie } })).text(), /TRANSPORT = 'poll'/);
  assert.match(await (await local('/crawl/src/mode.js')).text(), /TRANSPORT = 'events'/);
  const info = await (await local('/api/info')).json();
  assert.equal(info.tunnel, true);
  assert.equal(info.joinUrl, `https://crawl.example.test/crawl/?join=${joinKey}`, 'the QR code carries the key');
});

test('through the tunnel, coming from this Mac is not the GM: only the GM key is', async () => {
  const cookie = `${JOIN_COOKIE}=${joinKey}`;
  assert.equal((await tunnel('/content/pack.json', { headers: { cookie } })).status, 403);
  const view = { type: 'view', view: {} };
  const sent = await tunnel('/api/send', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(view) });
  assert.equal(sent.status, 403, 'a phone can’t send game state');
  assert.equal((await tunnel('/api/send', { method: 'POST', headers: { cookie, 'x-crawl-key': gmKey }, body: JSON.stringify(view) })).status, 200, 'the GM link can');
  assert.equal((await (await tunnel('/api/info', { headers: { cookie } })).json()).gm, false);
});

test('a polling screen hears a message as soon as it is sent', async () => {
  const cookie = `${JOIN_COOKIE}=${joinKey}`;
  const first = await (await tunnel('/api/poll?since=-1&c=phone-1', { headers: { cookie } })).json();
  const t0 = Date.now();
  const waiting = tunnel(`/api/poll?since=${first.seq}&c=phone-1`, { headers: { cookie } }).then((r) => r.json());
  await new Promise((ok) => setTimeout(ok, 300));
  await local('/api/send', { method: 'POST', body: JSON.stringify({ type: 'hello', role: 'tv', dev: 'tv-1' }) });
  const got = await waiting;
  assert.ok(Date.now() - t0 < 3000, 'answered when the message came, not at the 25 s timeout');
  assert.deepEqual(got.msgs.map((m) => m.dev), ['tv-1']);
  assert.equal(got.seq, first.seq + 1);
  assert.ok((await (await local('/api/info')).json()).clients >= 1, 'polling screens count as connected');
});

test('with the tunnel on, the local network can’t reach the game', async () => {
  const lan = Object.values(networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address;
  if (!lan) return; // no network here to try
  await assert.rejects(fetch(`http://${lan}:${port}/crawl/`), 'the normal port answers this Mac only');
});
