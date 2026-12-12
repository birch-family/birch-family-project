#!/usr/bin/env node
// Game night from the website, end to end, against Firebase's emulators: seal the sample adventure,
// open the GM console with its link, start the night (and get on the GM list), join from two phones
// and the TV with the QR link, claim a crawler, check the relay holds nothing readable, then end the
// night and see every screen say so. Not part of check.mjs (it needs Java, firebase-tools and
// Playwright). Start the emulators first (see test-firebase-rules.mjs), then:
//
//   node crawl/tools/test-cloud.mjs [--shots <dir>]
//
// It also checks the night's debug log: every screen's entries reach the GM console, are left on the
// relay sealed when the night ends, and come home with the fetch that `node crawl/logs.mjs fetch` runs.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join, extname, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { sealContent } from '../seal.mjs';
import { fetchRelayLogs } from '../src/logfetch.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DB = 'http://127.0.0.1:9411';
const NS = 'demo-crawl-default-rtdb';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : '';
const admin = (method, path, body) => fetch(`${DB}/${path}.json?ns=${NS}`, { method, headers: { authorization: 'Bearer owner' }, body: body === undefined ? undefined : JSON.stringify(body) }).then((r) => r.json());

let fails = 0;
const check = (what, ok, extra = '') => { if (!ok) fails += 1; console.log(`${ok ? '✓' : '✗'} ${what}${extra ? ` (${extra})` : ''}`); };

// 1. seal the sample adventure into a scratch folder, served as crawl/sealed/
const tmp = mkdtempSync(join(tmpdir(), 'crawl-cloud-'));
const sealed = join(tmp, 'sealed');
const { cpSync } = await import('node:fs');
cpSync(join(ROOT, 'crawl', 'demo'), join(tmp, 'content'), { recursive: true });
const made = await sealContent({ content: join(tmp, 'content'), out: sealed, site: 'x/', quiet: true });
const gmKey = made.link.split('#gm=')[1];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.startsWith('/crawl/sealed/') ? join(sealed, path.slice('/crawl/sealed/'.length)) : join(ROOT, path);
  try {
    if (!(await stat(file)).isFile()) throw new Error('dir');
    if (!TYPES[extname(file)] && !file.endsWith('.bin')) console.log('untyped:', path);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const site = `http://127.0.0.1:${server.address().port}/crawl/`;

await admin('DELETE', '');
const browser = await chromium.launch();
const errors = [];
const page = async (ctx, url, name) => {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  await p.goto(url);
  return p;
};
try {
  // 2. without a key, pages show only a note
  const stranger = await browser.newContext();
  const nosy = await page(stranger, `${site}play.html?cloud=emu`, 'stranger');
  await nosy.waitForSelector('.offline-note');
  check('a page without tonight’s code shows only a note', /scan the QR code/i.test(await nosy.textContent('body')));
  const nosyGm = await page(stranger, `${site}gm.html?cloud=emu`, 'stranger-gm');
  await nosyGm.waitForSelector('.offline-note');
  check('the GM screen without the GM link shows only a note', /GM link/.test(await nosyGm.textContent('body')));

  // 3. the GM opens the console with the GM link; the key leaves the address bar
  const mac = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const gm = await page(mac, `${site}gm.html?cloud=emu#gm=${gmKey}`, 'gm');
  await gm.waitForFunction(() => document.getElementById('packTitle')?.textContent && !/Loading/i.test(document.getElementById('packTitle').textContent)).catch(async (e) => {
    console.log(errors, await gm.textContent('body'));
    throw e;
  });
  check('the key is off the address bar', !gm.url().includes('#'));
  await gm.click('[data-tab="setup"]');
  check('the sealed copy loaded', /sealed copy/.test(await gm.textContent('#pane')));
  await gm.click('text=Start game night');
  await gm.waitForSelector('code', { timeout: 15000 });
  const uid = (await gm.textContent('#pane code')).trim();
  check('a browser not on the GM list can’t start a night', /isn’t on the GM list/.test(await gm.textContent('#pane')), uid);
  await admin('PUT', `gms/${uid}`, true);
  await gm.click('text=Start game night');
  await gm.waitForSelector('text=Game night · ends', { timeout: 15000 });
  const tvUrl = await gm.getAttribute('a:has-text("Open the TV screen")', 'href');
  const playUrl = tvUrl.replace('tv.html', 'play.html');
  check('the night is on, with a QR link', /#s=[\w-]{20,}$/.test(playUrl));

  // 4. the TV and two phones join with the link
  const tv = await page(await browser.newContext({ viewport: { width: 1280, height: 720 } }), tvUrl, 'tv');
  const phone1 = await page(await browser.newContext({ ...devices['iPhone 13'] }), playUrl, 'phone1');
  const phone2 = await page(await browser.newContext({ ...devices['iPhone 13'] }), playUrl, 'phone2');
  await phone1.waitForSelector('.pick', { timeout: 20000 });
  check('a phone sees the crawlers', (await phone1.$$('.pick')).length > 0);
  const pics = await phone1.$$eval('.pick img', (imgs) => imgs.map((i) => i.src));
  check('pictures come out of the sealed copy', pics.length > 0 && pics.every((s) => s.startsWith('blob:')), `${pics.length}`);
  await phone1.click('.pick');
  await gm.waitForFunction(() => /1 phone/.test(document.getElementById('netText').textContent), null, { timeout: 15000 });
  check('the GM sees the phone’s claim', true);
  await phone2.waitForSelector('.pick .pill:has-text("taken")', { timeout: 15000 });
  check('the other phone sees it taken', true);
  await tv.waitForSelector('.lobby .qr svg', { timeout: 15000 });
  check('the TV shows the join QR code', true);
  if (shots) {
    await gm.screenshot({ path: join(shots, 'cloud-gm.png') });
    await phone1.screenshot({ path: join(shots, 'cloud-phone.png') });
    await tv.screenshot({ path: join(shots, 'cloud-tv.png') });
  }

  // 5. the relay never holds anything readable
  const dump = JSON.stringify(await admin('GET', ''));
  const pack = JSON.parse(await readFile(join(ROOT, 'crawl', 'demo', 'pack.json'), 'utf8'));
  const words = [pack.title, ...pack.crawlers.map((c) => c.name), ...pack.scenes.map((s) => s.title)].filter((w) => w && w.length > 3);
  check('nothing on the relay is readable', words.every((w) => !dump.includes(w)), `${dump.length} bytes, ${words.length} words looked for`);

  // 6. the GM ends the night: every screen says so, the link opens nothing, and the log is saved
  await phone1.evaluate(() => import('./src/log.js').then((m) => m.logBug('e2e: something looked off')));
  await gm.waitForTimeout(4000); // the screens' log batches go up every couple of seconds
  await gm.click('text=End game night');
  await gm.waitForSelector('text=log is saved', { timeout: 20000 });
  check('ending the night saves the log', true);
  await phone2.waitForSelector('text=Game night is over', { timeout: 15000 });
  check('a phone says the night is over', true);
  await tv.waitForSelector('text=Game night is over', { timeout: 15000 });
  check('the TV says the night is over', true);
  const late = await page(await browser.newContext({ ...devices['iPhone 13'] }), playUrl, 'late');
  await late.waitForSelector('text=Game night is over', { timeout: 15000 });
  check('the old QR link opens nothing', !/pick/.test(await late.innerHTML('body')));
  check('the room is gone from the relay', (await admin('GET', 'rooms')) === null);
  // 7. the log on the relay is sealed; fetch brings it home with the GM key, then clears it
  const logDump = JSON.stringify(await admin('GET', 'logs'));
  check('the log is on the relay', logDump.length > 100, `${logDump.length} bytes`);
  check('nothing in it is readable', !/something looked off|page-load|phone1/.test(logDump) && words.every((w) => !logDump.includes(w)));
  const logDir = join(tmp, 'logs');
  const got = await fetchRelayLogs({ gmKey, logDir, db: DB, ns: NS });
  const lines = got.files.flatMap((f) => readFileSync(join(logDir, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
  const pages = new Set(lines.map((e) => e.page));
  check('fetch opens the night’s log', got.lines > 10 && got.files.every((f) => /-web\.jsonl$/.test(f)), got.message);
  check('it has every screen’s entries', ['gm', 'play', 'tv'].every((p) => pages.has(p)), [...pages].join(','));
  check('a phone’s 🐞 is in it', lines.some((e) => e.lvl === 'bug' && /looked off/.test(e.note)));
  check('the GM’s game snapshots are whole', lines.some((e) => e.ev === 'snapshot' && e.state?.crawlers));
  check('fetch clears the relay', (await admin('GET', 'logs')) === null);
  check('no page errors', !errors.length, errors.slice(0, 5).join(' | '));
} catch (e) {
  console.log('errors so far:', errors);
  throw e;
} finally {
  await browser.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} check(s) failed` : '\nWebsite game night works end to end');
process.exit(fails ? 1 : 0);
