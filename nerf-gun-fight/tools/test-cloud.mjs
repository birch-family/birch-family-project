#!/usr/bin/env node
// Foam Blitz party mode over Firebase, end to end, against Firebase's database emulator: a TV and
// two phones, one of them with WebRTC switched off so it has to play through the cloud. Checks the
// download-saving behavior (net-cloud.js): writes never ask for an echo, only the cloud phone gets
// the deflated state, the state is cleared once no phone needs it, rooms carry a heartbeat, a TV
// clears rooms it opened before, and closing pages deletes what they wrote.
//
// Not part of check.mjs (it needs Java, firebase-tools and Playwright). The app code is unchanged:
// a test-only script in each page sends its Firebase requests (fetch, EventSource, sendBeacon) to
// the emulator instead, and every request to the real database address is blocked and counted as a
// failure, so this test can never touch the family's real database.
//
//   node nerf-gun-fight/tools/firebase-rules.mjs <dir>/rules.json
//   cd <dir> && npx firebase-tools emulators:start --only database --project demo-crawl
//        (with <dir>/firebase.json pointing "database.rules" at rules.json; port 9000 by default)
//   node nerf-gun-fight/tools/test-cloud.mjs [--emulator http://127.0.0.1:9000]

import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { APP_VERSION, DEFAULT_DB_URL, DB_ROOT_PATH } from '../js/net-config.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const EMU = arg('emulator', 'http://127.0.0.1:9000');
const NS = 'demo-crawl-default-rtdb';
const DB_HOST = new URL(DEFAULT_DB_URL).host;
const EMU_ORIGIN = new URL(EMU).origin;
const ver = APP_VERSION.replace(/^v/, '');

const admin = (method, path, body) => fetch(`${EMU}/${DB_ROOT_PATH}/${path}.json?ns=${NS}`, {
  method,
  headers: { authorization: 'Bearer owner' },
  body: body === undefined ? undefined : JSON.stringify(body),
}).then((r) => r.json());

let fails = 0;
const check = (what, ok, extra = '') => {
  if (!ok) fails += 1;
  console.log(`${ok ? '✓' : '✗'} ${what}${extra ? ` (${extra})` : ''}`);
};
const waitFor = async (fn, ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.wav': 'audio/wav', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
let browser;
const site = http.createServer((req, res) => {
  let fp = join(root, decodeURIComponent((req.url || '/').split('?')[0]));
  if (existsSync(fp) && statSync(fp).isDirectory()) fp = join(fp, 'index.html');
  if (!existsSync(fp)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(fp)] || 'application/octet-stream' });
  res.end(readFileSync(fp));
});

// Test-only: point the page's Firebase requests at the emulator (the app itself is unchanged).
function useEmulator({ host, emu, ns }) {
  const to = (u) => {
    const s = String(u);
    if (!s.includes(host)) return u;
    const x = new URL(s);
    return `${emu}${x.pathname}${x.search ? `${x.search}&` : '?'}ns=${ns}`;
  };
  const realFetch = window.fetch.bind(window);
  window.fetch = (u, o) => realFetch(typeof u === 'string' || u instanceof URL ? to(u) : u, o);
  const RealES = window.EventSource;
  window.EventSource = class extends RealES { constructor(u, o) { super(to(u), o); } };
  const beacon = navigator.sendBeacon?.bind(navigator);
  if (beacon) navigator.sendBeacon = (u, d) => beacon(to(u), d);
}
const leaks = [];
async function emulatorContext(opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(useEmulator, { host: DB_HOST, emu: EMU, ns: NS });
  return ctx;
}
/**
 * A page that can't reach the real database: Chromium's own blocklist refuses the address (unlike
 * Playwright's request interception, it doesn't drop the beacons a closing page sends), and any
 * attempt is recorded as a failure.
 */
async function emulatorPage(ctx) {
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urls: [`*${DB_HOST}*`] });
  page.on('request', (req) => { if (new URL(req.url()).host === DB_HOST) leaks.push(req.url()); });
  return page;
}

await new Promise((r) => site.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${site.address().port}/nerf-gun-fight`;

browser = await chromium.launch({
  args: [
    '--disable-features=WebRtcHideLocalIpsWithMdns',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
  ],
});

const errors = [];
const writes = [];
function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${label} console: ${m.text()}`); });
  const state = { requests: 0, closed: 0 };
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.origin !== EMU_ORIGIN) return;
    if (req.method() !== 'GET' && req.method() !== 'OPTIONS') writes.push(`${label} ${req.method()} ${u.pathname}${u.search}`);
    if (u.pathname.endsWith('/state.json') && req.method() === 'GET') state.requests += 1;
  });
  page.on('requestfailed', (req) => { if (new URL(req.url()).pathname.endsWith('/state.json')) state.closed += 1; });
  return state;
}

try {
  await admin('DELETE', '');
  // Two rooms this TV "opened" on an earlier day: one still says so (cleared), one was since taken
  // by another TV (left alone).
  const meta = (hostId) => ({ hostId, mode: 'squad', map: 'livingroom', phase: 'lobby', updatedAt: 1 });
  await admin('PUT', 'GONE', { alive: Date.now(), down: { meta: meta('host_old') } });
  await admin('PUT', 'KEEP', { alive: Date.now(), down: { meta: meta('host_someone_else') } });

  const tvCtx = await emulatorContext({ viewport: { width: 1280, height: 720 } });
  await tvCtx.addInitScript(() => {
    if (location.protocol === 'http:' && !sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('foam-blitz-my-rooms', JSON.stringify([{ code: 'GONE', hostId: 'host_old' }, { code: 'KEEP', hostId: 'host_mine' }]));
    }
  });
  const tv = await emulatorPage(tvCtx);
  watch(tv, 'tv');
  await tv.goto(`${base}/tv.html?v=${ver}`);
  await tv.waitForFunction(() => /^[A-Z0-9]{4}$/.test(document.getElementById('lobbyRoomCode')?.textContent.trim() || ''));
  const code = (await tv.textContent('#lobbyRoomCode')).trim();
  const room = await waitFor(() => admin('GET', code).then((r) => r?.down?.meta && r));
  check('the TV opens its room with a server-time heartbeat', room && Math.abs(room.alive - Date.now()) < 60e3, `alive ${room?.alive}`);
  check('the TV clears a room it opened before', await waitFor(async () => (await admin('GET', 'GONE')) === null));
  check('a code another TV has since used is left alone', (await admin('GET', 'KEEP'))?.down?.meta?.hostId === 'host_someone_else');
  const mine = JSON.parse(await tv.evaluate(() => localStorage.getItem('foam-blitz-my-rooms')));
  check('the TV now remembers only this room', mine.length === 1 && mine[0].code === code, JSON.stringify(mine));

  const join = async (name, { webrtc }) => {
    const ctx = await emulatorContext({ viewport: { width: 420, height: 840 } });
    if (!webrtc) await ctx.addInitScript(() => { window.RTCPeerConnection = undefined; });
    const page = await emulatorPage(ctx);
    const st = watch(page, name);
    await page.goto(`${base}/play.html?room=${code}&v=${ver}`);
    await page.waitForSelector('#colorSwatches button');
    await page.fill('#nameInput', name);
    await page.click('#joinBtn');
    await page.waitForSelector('#waitScreen:not(.hidden)');
    return { ctx, page, st };
  };
  const p2p = await join('Peer', { webrtc: true });
  const cloud = await join('Cloudy', { webrtc: false });
  await tv.waitForFunction(() => /Peer/.test(document.getElementById('rosterList')?.textContent) && /Cloudy/.test(document.getElementById('rosterList')?.textContent));
  const peerLink = await waitFor(async () => /P2P/.test(await p2p.page.textContent('#waitLinkPill')), 15000);
  check('the WebRTC phone gets a direct P2P link', peerLink, await p2p.page.textContent('#waitLinkPill'));
  check('the other phone stays on the cloud', /CLOUD/.test(await cloud.page.textContent('#waitLinkPill')));

  await p2p.page.click('#readyBtn');
  await cloud.page.click('#readyBtn');
  await tv.click('#tvStartBtn');
  await tv.waitForSelector('#tvHud:not(.hidden)');
  await cloud.page.waitForSelector('#hud:not(.hidden)');
  const t0 = await cloud.page.evaluate(() => window.NERF.phoneClient.matchTimer);
  await tv.waitForTimeout(3000);
  const t1 = await cloud.page.evaluate(() => window.NERF.phoneClient.matchTimer);
  const fighters = await cloud.page.evaluate(() => window.NERF.phoneClient.fighterMap.size);
  check('the cloud phone follows the match through Firebase', t1 < t0 && fighters > 0, `timer ${t0} -> ${t1}, ${fighters} fighters`);
  const stateNode = await admin('GET', `${code}/state`);
  check('the cloud copy of the state is deflated text', typeof stateNode?.z === 'string' && Number.isFinite(stateNode?.q), `${stateNode?.z?.length} chars`);
  check('the P2P phone streams no state (any stream it opened before P2P is closed)', p2p.st.requests === p2p.st.closed, `${p2p.st.requests} opened, ${p2p.st.closed} closed`);

  // The cloud phone leaves: its player entry goes, and with every phone on P2P the state goes too.
  const cloudId = await cloud.page.evaluate(() => window.NERF.phoneClient.playerId);
  await cloud.page.goto('about:blank'); // a real unload: pagehide + beforeunload
  check('a closed phone page removes its player', await waitFor(async () => (await admin('GET', `${code}/up/players/${cloudId}`)) === null));
  check('the cloud state is cleared once no phone needs it', await waitFor(async () => (await admin('GET', `${code}/state`)) === null));

  const bad = writes.filter((w) => !w.includes('print=silent'));
  check(`every one of ${writes.length} writes asks Firebase not to echo it`, writes.length > 0 && bad.length === 0, bad.slice(0, 3).join('; '));

  await p2p.page.goto('about:blank');
  await tv.goto('about:blank');
  check('closing the TV deletes its room', await waitFor(async () => (await admin('GET', code)) === null));
  check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  check('no request went to the real database', leaks.length === 0, leaks.slice(0, 3).join(' | '));
} finally {
  await browser?.close();
  site.close();
}

console.log(fails ? `\n${fails} check(s) failed` : '\nFoam Blitz over Firebase works end to end');
process.exitCode = fails ? 1 : 0;
