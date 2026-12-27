#!/usr/bin/env node
// Browser smoke test for every app: loads each page in headless Chromium at iPhone and laptop
// sizes, in light and dark mode, and fails on:
//  - any console error or uncaught exception, or a local file that 404s
//  - wasted work while idle: reading the gamepad API with no controller connected, or forcing
//    style/layout reads (getComputedStyle / getBoundingClientRect) every frame
//  - controller menu navigation that doesn't move focus once a controller connects
// Screenshots land in scripts/.smoke/ (git-ignored) so you can look at what was tested.
//
// Usage: node scripts/smoke.mjs                       (all apps; needs Playwright)
//        node scripts/smoke.mjs game-checks           (only pages matching "game-checks")
//        node scripts/smoke.mjs game-checks pinball   (pages matching any given filter)
//        node scripts/smoke.mjs --jobs=4              (override parallel browser contexts)

import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
import { cpus } from 'node:os';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'scripts', '.smoke');

// Every app linked from the hub goes here. `heavy` marks 3D WebGL apps that share software
// SwiftShader CPU in headless Chromium, so they run at lower concurrency to avoid stalling.
const PAGES = [
  { name: 'hub', path: '/' },
  { name: 'pinball', path: '/pinball/', heavy: true },
  { name: 'skeeball', path: '/skeeball/?debug', heavy: true, done: skeeballRolls },
  { name: 'nerf-gun-fight', path: '/nerf-gun-fight/' },
  { name: 'wizard-mutations', path: '/wizard-mutations/' },
  { name: 'open-roadster', path: '/open-roadster/', heavy: true },
  { name: 'space-trio', path: '/space-trio/', heavy: true, done: spaceTrioPlays },
  { name: 'crawl', path: '/crawl/' },
  { name: 'crawl-gm', path: '/crawl/gm.html' },
  { name: 'crawl-play', path: '/crawl/play.html' },
  { name: 'crawl-tv', path: '/crawl/tv.html' },
  { name: 'crawl-world', path: '/crawl/world.html' },
  { name: 'crawl-world-playing', path: '/crawl/world.html', heavy: true, storage: crawlWorldMidGame, done: crawlWorldStillAlive },
  { name: 'crawl-world-host', path: '/crawl/world-host.html' },
  { name: 'crawl-lab', path: '/crawl/lab/', heavy: true, done: labPlaysATurn },
  { name: 'game-checks', path: '/game-checks/' },
  { name: 'game-checks-demo', path: '/game-checks/?demo' },
  { name: 'puppy-names', path: '/puppy-names/', heavy: true, done: puppyNamesHidesSecrets },
  { name: 'puppy-names-demo', path: '/puppy-names/?demo', heavy: true, done: puppyNamesRevealsOverlaps },
];

// Press Play, pick a different bowler, wind up with Space, let go, and see the ball leave their hand.
async function skeeballRolls(p) {
  const errs = [];
  await p.waitForFunction(() => !document.getElementById('playBtn').disabled, null, { timeout: 60000 });
  await p.click('#playBtn');
  await p.click('#cast button:nth-child(4)');
  await p.click('#rollBtn');
  await p.keyboard.down('Space');
  await p.waitForFunction(() => window.__skee.game.phase === 'charge' && window.__skee.game.power > 0.3, null, { timeout: 45000 }).catch(() => errs.push('holding Space did not wind up the roll'));
  await p.keyboard.up('Space');
  await p.waitForFunction(() => window.__skee.game.phase === 'roll', null, { timeout: 45000 }).catch(() => errs.push('letting go did not roll the ball'));
  return errs;
}

// Press Play, fly the pink ship, pause with P.
async function spaceTrioPlays(p) {
  const errs = [];
  await p.waitForFunction(() => !document.getElementById('goBtn').disabled, null, { timeout: 60000 });
  await p.click('#goBtn');
  await p.waitForFunction(() => window.spaceTrio.mode === 'play', null, { timeout: 15000 });
  const x = () => p.evaluate(() => window.spaceTrio.game.ships[0].x);
  const from = await x();
  await p.keyboard.down('KeyD');
  await p.waitForFunction((was) => window.spaceTrio.game.ships[0].x > was + 20, from, { timeout: 30000 }).catch(() => errs.push('the pink ship did not fly right'));
  await p.keyboard.up('KeyD');
  if (!await p.evaluate(() => window.spaceTrio.game.ships[0].human)) errs.push('the pink ship still belongs to the computer');
  await p.keyboard.press('KeyP');
  if (await p.evaluate(() => window.spaceTrio.mode) !== 'paused') errs.push('P did not pause');
  return errs;
}

// Crawl World with a crawler in a fight and a prompt cooldown that runs out while the test watches.
// An empty world never shows the bugs a player meets; the page once froze whenever a countdown ended.
async function crawlWorldMidGame() {
  const { createWorld, reduceWorld, buildWorldCatalog } = await import('../crawl/src/world/state.js');
  const now = Date.now();
  const { world } = reduceWorld(createWorld({ now }), { type: 'world/register', playerId: 'smoke', name: 'Smoke Test' }, { catalog: buildWorldCatalog(), now });
  Object.assign(world.crawlers.smoke, { hudUnlocked: true, roomId: 'hallway', discovered: ['staircase', 'hallway'], lastPromptAt: now - 13000, skillCooldowns: { 'skill:stealth': now + 540000 } });
  return { 'crawl-world-player-id-v1': 'smoke', 'crawl-world-demo-snapshot-v1': JSON.stringify({ world, at: now }) };
}
async function crawlWorldStillAlive(p, vp) {
  const errs = [];
  const send = p.locator('.world-prompt-bar button[type=submit]');
  await p.waitForFunction(() => document.querySelector('.world-prompt-bar button[type=submit]')?.textContent === 'Send', null, { timeout: 15000 })
    .catch(async () => errs.push(`the prompt cooldown ended but the button still says "${await send.textContent()}"`));
  for (const tab of ['Dungeon', 'Skills', 'Inventory', 'Combat']) {
    if (tab === 'Skills') await p.getByRole('button', { name: /Character Sheet/ }).click({ timeout: 15000 });
    if (tab !== 'Dungeon') await p.locator('.sheet-tab', { hasText: tab }).click({ timeout: 15000 });
    const wide = await p.evaluate(() => document.documentElement.scrollWidth);
    if (wide > vp.width) errs.push(`the ${tab} page is ${wide}px wide on a ${vp.width}px screen`);
  }
  // The fight is acted out in 3D, health only drops when the blow lands, and the skill used shows its progress.
  await p.locator('.sheet-tab', { hasText: 'Skills' }).click({ timeout: 15000 });
  if (!await p.locator('.sk-prog-track').count()) errs.push('the Skills page has no progress bars');
  await p.getByRole('button', { name: /Dungeon & Map/ }).click({ timeout: 15000 });
  await p.waitForFunction(() => document.querySelector('.warena-tag.foe') || !document.querySelector('.warena'), null, { timeout: 30000 })
    .catch(() => errs.push('the 3D fight never appeared'));
  if (!await p.locator('.warena-tag.me').count()) errs.push('your own crawler is not in the 3D fight');
  // Walk somewhere by pressing its room for as long as a hand does. An instant click hides the bug where
  // the room jumps out from under the pointer.
  await p.getByRole('button', { name: /Dungeon & Map/ }).click({ timeout: 15000 });
  const here = () => p.locator('.wmap-room.is-here').getAttribute('data-room');
  const from = await here();
  const next = p.locator('.wmap-room.is-known:not(.is-here) .box').first();
  await p.locator('.wmap-view').scrollIntoViewIfNeeded();
  const box = await next.boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(250);
  await p.mouse.up();
  await p.waitForTimeout(400);
  if (await here() === from) errs.push('pressing a room on the map did not walk there');
  return errs;
}

// The 3D room: start it, use the best thing on offer against a goblin, then let the goblins answer.
async function labPlaysATurn(p, vp) {
  const errs = [];
  if (await p.evaluate(() => matchMedia('(prefers-color-scheme: light)').matches)) return errs; // it looks the same in both; play once per screen size
  const mine = () => p.waitForFunction(() => !document.getElementById('end').disabled, null, { timeout: 60000 });
  await p.click('#start', { timeout: 30000 });
  await mine();
  await p.evaluate(() => document.querySelector('#tags .foe').click());
  if (!await p.locator('.chip').count()) errs.push('tapping a goblin offers nothing to do');
  await p.evaluate(() => document.querySelector('.chip').click());
  await mine();
  await p.evaluate(() => document.getElementById('end').click());
  await mine();
  const round = await p.locator('#round').textContent();
  if (!round.startsWith('Round 2')) errs.push(`after ending the turn it says "${round}"`);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth);
  if (wide > vp.width) errs.push(`the page is ${wide}px wide on a ${vp.width}px screen`);
  return errs;
}

// Honor-system click on Dad's blurred card, add a secret name, test Ready Early override + Special Guest,
// submit to zoom back out & re-blur, and verify real names never leak in the DOM.
async function puppyNamesHidesSecrets(p, vp) {
  const errs = [];
  const dadCard = p.locator('.member-card[data-member="dad"]');
  if (await dadCard.getAttribute('data-ready') !== 'red') errs.push('empty Dad list did not show red readiness state');
  await dadCard.click();
  await p.fill('#nameInput', 'GoldenSecretZephyr');
  await p.click('#addNameBtn');
  // Test per-list Ready Early override turning Dad green with 1 name
  await p.click('#readyOverrideBtn');
  await p.click('#lockHideBtn');
  await p.waitForSelector('#entryBackdrop', { state: 'hidden', timeout: 5000 });
  const leaked = await p.evaluate(() => document.body.innerHTML.includes('GoldenSecretZephyr'));
  if (leaked) errs.push('secret name leaked into the DOM after hiding');
  if (await dadCard.getAttribute('data-ready') !== 'green') errs.push('Dad list did not turn green after Ready Early override');
  const blurredCount = await p.locator('.member-card[data-member="dad"] .blur-glyphs').count();
  if (blurredCount !== 1) errs.push(`expected 1 blurred hint on Dad card, found ${blurredCount}`);

  // No cloud on localhost, so the save status must not claim names were saved to it
  const saveTitle = await p.locator('#saveStatusTitle').textContent();
  if (saveTitle !== 'Saved on this device only') errs.push(`save status says "${saveTitle}" with no cloud in use`);

  // Version history logs the change, keeps names hidden until asked, and purges them on close
  await p.click('#historyBtn');
  const historyText = () => p.locator('#historyList').textContent();
  if (!(await historyText()).includes('Dad · 1 name')) errs.push('History did not log the change to Dad’s list');
  if ((await historyText()).includes('GoldenSecretZephyr')) errs.push('History showed names before "Show names" was tapped');
  await p.click('#historyList .btn-ghost');
  if (!(await historyText()).includes('GoldenSecretZephyr')) errs.push('"Show names" did not show the names');
  await p.click('#historyCloseBtn');
  if (await p.evaluate(() => document.body.innerHTML.includes('GoldenSecretZephyr'))) errs.push('names leaked into the DOM after closing History');

  // Test adding a Special Guest list ("Grandma")
  await p.click('#addGuestBtn');
  await p.fill('#guestNameInput', 'Grandma');
  await p.click('#guestSubmitBtn');
  if (!await p.locator('.member-card[data-guest="true"]', { hasText: 'Grandma' }).count()) {
    errs.push('Special Guest card for Grandma did not appear');
  }
  const wide = await p.evaluate(() => document.documentElement.scrollWidth);
  if (wide > vp.width) errs.push(`the page is ${wide}px wide on a ${vp.width}px screen`);
  return errs;
}

// In demo mode (40 blurred names), verify Chat AI Studio (Copy Prompt / Paste Script), then run the 3-Act Couch Show.
async function puppyNamesRevealsOverlaps(p, vp) {
  const errs = [];
  const leakedBefore = await p.evaluate(() => document.body.innerHTML.includes('Clementine'));
  if (leakedBefore) errs.push('demo name leaked into the DOM before show');

  // Verify Chat AI Handoff Studio opens cleanly with Pathway A & Pathway B
  await p.click('#openHandoffBannerBtn');
  await p.waitForSelector('#copyPromptBtn', { state: 'visible', timeout: 5000 });
  await p.click('#handoffCloseBtn');
  await p.waitForSelector('#handoffBackdrop', { state: 'hidden', timeout: 5000 });

  await p.click('#startShowBtn');
  await p.waitForSelector('.scene-welcome', { timeout: 15000 });
  const photoShown = await p.waitForFunction(() => document.querySelector('.photo-layer.is-in')?.naturalWidth > 0, null, { timeout: 10000 }).catch(() => null);
  if (!photoShown) errs.push('the show opened without a puppy photo');

  // Voice Off: words and guitar only, and nothing left to say again
  await p.click('#showVoiceBtn');
  if (await p.textContent('#showVoiceBtn') !== 'Voice Off' || await p.isVisible('#showReplayBtn')) errs.push('Voice Off did not turn the voice off');
  await p.click('#showVoiceBtn');

  // Pause holds the scene still; Resume carries on
  await p.click('#showAutoBtn');
  if (await p.getAttribute('#showShell', 'data-paused') !== 'true') errs.push('Pause did not pause the show');
  await p.click('#showAutoBtn');

  // Step through Act 1 until the break asks if we're ready. Every clue MUST stay spoiler-free.
  for (let i = 0; i < 12; i += 1) {
    const leakedAct1 = await p.evaluate(() => /\b(Hazel|Buttercup|Clementine|Waffles)\b/i.test(document.getElementById('showBackdrop')?.innerHTML || ''));
    if (leakedAct1) errs.push('real dog name leaked into an Act 1 clue');
    if (await p.locator('#startParadeBtn').count()) break;
    await p.click('#showNextBtn');
  }
  if (!await p.locator('#startParadeBtn').count()) {
    errs.push('Act 1 did not reach the break before revealing names');
    return errs;
  }

  // Act 2: one name at a time, owners secret. The words fade in, so wait for the button to show.
  await p.click('#startParadeBtn', { timeout: 15000 });
  await p.waitForSelector('.scene-names-intro', { timeout: 10000 });
  await p.click('#showNextBtn');
  await p.waitForSelector('.scene-name .pup-name.is-in', { timeout: 15000 }).catch(() => errs.push('the first name never appeared'));
  const paradeOwnersLeaked = await p.evaluate(() => {
    const txt = document.getElementById('showStageBody')?.textContent || '';
    return /\b(Dad|Mom|Boy|Girl)\b/.test(txt);
  });
  if (paradeOwnersLeaked) errs.push('list owner label leaked into the anonymous names');

  // Act 3: the connection web, then the closing scene
  await p.locator('#showStageBody button', { hasText: /Skip to the connections/i }).click();
  await p.waitForSelector('.revealed-svg', { timeout: 10000 });
  const graphNodes = await p.locator('.revealed-svg .graph-node').count();
  if (graphNodes < 2) errs.push(`expected connection nodes in Act 3, found ${graphNodes}`);
  const stageWide = await p.evaluate(() => { const s = document.getElementById('showStageBody'); return s.scrollWidth - s.clientWidth; });
  if (stageWide > 0) errs.push(`the connection scene is ${stageWide}px too wide`);
  for (let i = 0; i < 12 && !await p.locator('#showOpenBoardBtn').count(); i += 1) await p.click('#showNextBtn');

  // Transition to full board & verify unanimous overlap Sunny
  await p.click('#showOpenBoardBtn', { timeout: 15000 });
  const hasSunny = await p.locator('.overlap-item.is-unanimous .overlap-name', { hasText: 'Sunny' }).count();
  if (!hasSunny) errs.push('unanimous overlap Sunny did not appear on reveal board');
  const wide = await p.evaluate(() => document.documentElement.scrollWidth);
  if (wide > vp.width) errs.push(`reveal view is ${wide}px wide on a ${vp.width}px screen`);
  return errs;
}

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844, isMobile: true, hasTouch: true },
  { name: 'laptop', width: 1280, height: 800 },
];
// Budgets for an idle page (no input) over ~1.2 seconds.
const MAX_LAYOUT_READS_PER_FRAME = 0.5;
const MAX_GAMEPAD_READS_WITHOUT_PAD = 2;

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  try {
    const body = await readFile(join(root, p));
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// Runs in the page before any app code: counts the expensive calls and fakes a controller
// that only "connects" when the test says so (the way browsers expose one after a button press).
function instrument() {
  const c = { frames: 0, layout: 0, pads: 0 };
  window.__smoke = c;
  const wrap = (obj, key, counter) => {
    const orig = obj[key];
    obj[key] = function (...a) { c[counter] += 1; return orig.apply(this, a); };
  };
  wrap(window, 'getComputedStyle', 'layout');
  wrap(Element.prototype, 'getBoundingClientRect', 'layout');
  const raf = window.requestAnimationFrame.bind(window);
  let last = -1;
  window.requestAnimationFrame = (cb) => raf((t) => { if (t !== last) { last = t; c.frames += 1; } cb(t); });
  const pad = { id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)', index: 0, connected: true, mapping: 'standard', timestamp: 1, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })) };
  let on = false;
  navigator.getGamepads = () => { c.pads += 1; return on ? [pad, null, null, null] : [null, null, null, null]; };
  window.__connectPad = () => { on = true; const e = new Event('gamepadconnected'); e.gamepad = pad; window.dispatchEvent(e); };
  window.__press = (i, down) => { pad.buttons[i] = { pressed: down, value: down ? 1 : 0, touched: down }; pad.timestamp += 1; };
}

const rawArgs = process.argv.slice(2);
let jobsOverride = Number(process.env.SMOKE_JOBS || 0) || 0;
const filters = [];
for (const a of rawArgs) {
  const m = /^--jobs=(\d+)$/.exec(a);
  if (m) jobsOverride = Math.max(1, Number(m[1]));
  else if (a && a !== '--all') filters.push(a);
}
const defaultLightJobs = Math.min(4, Math.max(2, cpus().length));
const lightJobs = jobsOverride || defaultLightJobs;
const heavyJobs = 1; // Heavy 3D WebGL apps saturate Chromium's single SwiftShader GPU process if overlapped in one browser.

const selected = PAGES.filter((p) => !filters.length || filters.some((f) => p.path.includes(f) || p.name.includes(f)));
const tStart = Date.now();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
await mkdir(outDir, { recursive: true });
const failures = [];
let runs = 0;

async function smokeOne({ page, vp, scheme }) {
  runs += 1;
  const label = `${page.name} @ ${vp.name}/${scheme}`;
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, colorScheme: scheme });
  const p = await ctx.newPage();
  const errs = [];
  const opTimeout = page.heavy ? 60000 : 30000;
  try {
    p.on('pageerror', (e) => errs.push(`exception: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') errs.push(`console.error: ${m.text()}`); });
    p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(base)) errs.push(`${r.status()} ${r.url().slice(base.length)}`); });
    await p.addInitScript(instrument);
    if (page.storage) await p.addInitScript((kv) => { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); }, await page.storage());
    await p.goto(base + page.path, { waitUntil: 'load', timeout: opTimeout });
    await p.waitForTimeout(page.heavy ? 2000 : 1400); // let it settle (fonts, first build, background warm-up)

    // idle budget
    const a = await p.evaluate(() => ({ ...window.__smoke }));
    await p.waitForTimeout(1200);
    const b = await p.evaluate(() => ({ ...window.__smoke }));
    const frames = Math.max(1, b.frames - a.frames);
    const layoutPerFrame = (b.layout - a.layout) / frames;
    if (layoutPerFrame > MAX_LAYOUT_READS_PER_FRAME) errs.push(`forces ${layoutPerFrame.toFixed(1)} style/layout reads per frame while idle (budget ${MAX_LAYOUT_READS_PER_FRAME}); cache measurements or only read on input/resize`);
    if (b.pads > MAX_GAMEPAD_READS_WITHOUT_PAD) errs.push(`read the gamepad API ${b.pads}× with no controller connected; only poll after a 'gamepadconnected' event`);
    await p.screenshot({ path: join(outDir, `${page.name}-${vp.name}-${scheme}.png`), timeout: opTimeout });

    // controller: connect, press D-pad down, something must show focus
    await p.evaluate(() => window.__connectPad());
    await p.waitForTimeout(150);
    await p.evaluate(() => window.__press(13, true));
    await p.waitForTimeout(150);
    await p.evaluate(() => window.__press(13, false));
    await p.waitForTimeout(150);
    const focused = await p.evaluate(() => !!document.querySelector('.gp-focus'));
    if (!focused) errs.push('controller connected and D-pad pressed, but nothing shows .gp-focus');

    if (page.done) errs.push(...await page.done(p, vp));

    console.log(`${errs.length ? '✗' : '✓'} ${label}  (${layoutPerFrame.toFixed(2)} layout reads/frame, ${b.pads} pad reads idle)`);
    for (const e of errs) failures.push(`${label}: ${e}`);
  } finally {
    await ctx.close();
  }
}

async function runPool(tasks, concurrency) {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (next < tasks.length) {
      const i = next;
      next += 1;
      await smokeOne(tasks[i]);
    }
  });
  await Promise.all(workers);
}

const lightTasks = [];
const heavyTasks = [];
for (const page of selected) {
  for (const vp of VIEWPORTS) {
    for (const scheme of ['light', 'dark']) {
      (page.heavy ? heavyTasks : lightTasks).push({ page, vp, scheme });
    }
  }
}

await runPool(lightTasks, lightJobs);
await runPool(heavyTasks, heavyJobs);

await browser.close();
server.close();
const elapsed = ((Date.now() - tStart) / 1000).toFixed(1);
if (failures.length) {
  console.error(`\n✗ ${failures.length} problem(s) in ${runs} page loads (${elapsed}s):\n`);
  for (const f of failures) console.error(` - ${f}`);
  process.exit(1);
}
console.log(`\n✓ ${runs} page loads clean in ${elapsed}s. Screenshots: scripts/.smoke/`);
