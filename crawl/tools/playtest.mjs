// A play-test watchdog: plays the game under autopilot with bot phones and watches the TV for
// the things a family notices at once and a "no errors" check never does (see crawl/TESTING.md).
//
//   node crawl/server.mjs [--content <dir>] --port 8768 --no-logs     (in another terminal)
//   NODE_PATH=$(npm root -g) node crawl/tools/playtest.mjs --port 8768 --out /tmp/pt --minutes 30
//     [--from "<part of a scene title>"] [--phones 1]
//
// Needs Playwright (`npm i --no-save playwright`, as scripts/smoke.mjs). Writes TV screenshots on
// every change, phone screenshots now and then, and report.md listing every flag with the
// screenshot it came from. The flags:
//   old-roll-card    a roll shown as the small corner card instead of the 3D dice and tally
//   card-again       a card the table already saw comes back later in the same scene
//   ready-again      a phone is asked to tap Ready on a card it already tapped Ready on
//   card-over-party  on the map, the card covers a crawler's token
//   fight-no-pair    a fight roll with no "A ➜ B" caption (who's doing what to whom)
//   roll-over-card   a roll's tally is drawn on top of a card that's still showing
//   card-and-narrator the narrator's bubble and a card show at once (one fades in over the other)
//   mixed-message    the TV's "what now" line says something the screen contradicts: it's the
//                    players' call under autopilot, or "tap Ready" with no card up
//   stalled          the TV hasn't changed for 2 minutes while autopilot is on
//   error            a console error or page error on any screen
// A flag is a lead, not a verdict: look at the screenshot. And look at the rest of them too.
//
// The report and screenshots can hold private pack content: keep --out outside the repository.

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : a), []));
const PORT = args.port || '8768';
const OUT = args.out || 'playtest-out';
const MINUTES = Number(args.minutes || 30);
const PHONES = Number(args.phones || 1);
const base = `http://127.0.0.1:${PORT}/crawl`;
for (const d of ['tv', 'phone']) mkdirSync(join(OUT, d), { recursive: true });

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const t0 = Date.now();
const secs = () => Math.round((Date.now() - t0) / 1000);
const flags = [];
const timeline = [];
let shotN = 0;
let lastShot = '';
const flag = (kind, what, shot = lastShot) => {
  const key = `${kind}|${what}`;
  if (flags.some((f) => f.key === key)) return;
  flags.push({ key, kind, what, shot, t: secs() });
  console.log(`[${secs()}s] FLAG ${kind}: ${what}`);
};

async function seat(w, hgt, name) {
  const ctx = await browser.newContext({ colorScheme: 'dark', viewport: { width: w, height: hgt } });
  ctx.setDefaultTimeout(3000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => flag('error', `${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') flag('error', `${name}: ${m.text()}`); });
  p.on('dialog', (d) => d.accept());
  return p;
}

// ------------------------------------------------------------------ the seats
const gm = await seat(1440, 1000, 'gm');
await gm.goto(`${base}/gm.html?autopilotWait=0`);
await gm.waitForTimeout(1500);
await gm.click('[data-tab=setup]');
await gm.click('text=🔄 Reset game');
await gm.waitForTimeout(500);
await gm.click('[data-tab=scene]');
if (args.from) await gm.click(`.scene-list button:has-text("${args.from}")`).catch(() => flag('error', `no scene “${args.from}” in the GM's scene list`));
const tv = await seat(1280, 720, 'tv');
await tv.goto(`${base}/tv.html`);
await tv.click('#startBtn').catch(() => {});
await tv.waitForTimeout(1500);
const phones = [];
for (let i = 0; i < PHONES; i += 1) {
  const p = await seat(390, 844, `phone${i + 1}`);
  await p.goto(`${base}/play.html`);
  await p.waitForTimeout(1200);
  await p.locator('.pick-list button').nth(i).click({ timeout: 2000 }).catch(() => flag('error', `phone${i + 1} couldn't pick a crawler`));
  await p.waitForTimeout(600);
  phones.push({ p, name: `phone${i + 1}`, n: i, readied: new Map(), lastReady: '', walkedTo: new Set() });
}
// starting part-way through: the TV leaves the lobby (from the start, the game does that itself)
if (args.from && await gm.locator('#lobbyBtn[aria-pressed="true"]').count()) await gm.click('#lobbyBtn');
await gm.click('#autoBtn');

// ------------------------------------------------------------------ the bot players
async function tap(p, sel) {
  try {
    const l = p.locator(sel).first();
    if (await l.count() && await l.isVisible() && await l.isEnabled()) { await l.click({ timeout: 1000 }); return true; }
  } catch { /* re-rendered under us */ }
  return false;
}
async function play(ph) {
  const { p } = ph;
  if (await tap(p, '.tour button:has-text("No thanks")')) return 'tour';
  if (await tap(p, '.roll-sheet .rp-digital')) return 'roll';
  if (await tap(p, '.incoming-card button:has-text("Take it")')) return 'take';
  if (await p.locator('.prompt-card .check-opt').count()) {
    if (await tap(p, '.prompt-card .check-opt input')) { await tap(p, '.prompt-card button:has-text("Send answer")'); return 'answer'; }
  }
  // a leg with roles: pick one, as a player would (each phone a different one when it can)
  const roles = p.locator('.roles-pick .role-btn:not([disabled])');
  const nRoles = await roles.count().catch(() => 0);
  if (nRoles && !(await p.locator('.roles-pick .role-btn[aria-pressed="true"]').count())) {
    await p.waitForTimeout(800); // reads the roles first
    await roles.nth(ph.n % nRoles).click({ timeout: 1000 }).catch(() => {});
    return 'role';
  }
  // something worth a look next to you: search it; then tell the party what you found
  if (await tap(p, 'button:has-text("🔍 Search")')) return 'search';
  if (await tap(p, '.find-card button:has-text("Tell the party")')) return 'tell';
  const card = p.locator('.prompt-card');
  if (await card.locator('button', { hasText: 'ready' }).count()) {
    // the card's words (title and text), not its buttons: two messages can share a title
    const key = (await card.first().innerText().catch(() => '')).split('\n').map((l) => l.trim()).filter((l) => l && !/ready|waiting on|tap ✓/i.test(l)).slice(0, 4).join(' | ').slice(0, 240);
    // the same card asking again after this phone said Ready (and after something else came up)
    if (ph.readied.has(key) && ph.lastReady !== key) flag('ready-again', `${ph.name}: “${key}”`);
    await p.waitForTimeout(1200); // a person reads it first
    if (await tap(p, '.prompt-card button:has-text("ready")')) { ph.readied.set(key, secs()); ph.lastReady = key; return 'ready'; }
  }
  const attack = p.locator('.big-choice button:has-text("Attack")');
  if (await attack.count() && await attack.isEnabled().catch(() => false)) {
    await attack.click({ timeout: 1000 }).catch(() => {});
    // like a player: whichever weapon reaches someone (a ranged one when the mobs are far off)
    const weapons = p.locator('.opt-list:not(.targets) .opt');
    const n = await weapons.count().catch(() => 0);
    for (let w = 0; w < Math.max(n, 1); w += 1) {
      await weapons.nth(w).click({ timeout: 1500 }).catch(() => {});
      if (await tap(p, '.opt-list.targets .opt:not([disabled])') && await tap(p, 'button:has-text("Send")')) return 'attack';
    }
    if (n) await weapons.first().click({ timeout: 1500 }).catch(() => {});
    // everyone's out of reach: move toward one (the nearest that gets them in reach, if any does)
    if (await tap(p, '.move-toward:not(:has-text("still not close"))') || await tap(p, '.move-toward')) return 'move';
  }
  // nobody in reach and no way to attack: a player says they're done this round
  if (await p.locator('.big-choice button:has-text("Attack"):disabled').count() && await tap(p, '.pass-btn')) return 'pass';
  // free roam (or exploring): walk over to a spot worth a look first, once each
  const spots = p.locator('.board-pois .poi.open:not(.near)');
  for (let i = 0; i < await spots.count().catch(() => 0); i += 1) {
    const id = await spots.nth(i).getAttribute('data-poi').catch(() => null);
    if (!id || ph.walkedTo.has(id)) continue;
    const box = await spots.nth(i).boundingBox().catch(() => null);
    if (box && box.width > 2) { ph.walkedTo.add(id); await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await p.waitForTimeout(800); return 'walk to a spot'; }
  }
  // exploring after a scene: walk to the way out (it glows)
  const exit = p.locator('.board-exit').first();
  if (await exit.count()) {
    const box = await exit.boundingBox().catch(() => null);
    if (box && box.width > 2) { await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await p.waitForTimeout(800); return 'walk'; }
  }
  return '';
}

// ------------------------------------------------------------------ the TV, watched
const seen = new Map(); // card key → { scene, at: n-th card shown }
let cardN = 0;
let lastCard = '';
let lastStage = '';
let lastShotAt = 0;
let lastLook = '';
let lastChange = Date.now();
let scene = '';
async function look() {
  return tv.evaluate(() => {
    const vis = (el) => { if (!el || el.hidden || el.offsetParent === null) return false; const cs = getComputedStyle(el); return cs.opacity !== '0' && cs.visibility !== 'hidden'; };
    const card = document.getElementById('card');
    const r = card && vis(card) ? card.getBoundingClientRect() : null;
    const stage = document.querySelector('.tv')?.dataset.stage || '';
    const toks = stage === 'map' ? [...document.querySelectorAll('#board .tok')].filter((g) => g.dataset.id?.startsWith('c:')).map((g) => { const b = g.getBoundingClientRect(); return { id: g.dataset.id, x: b.x, y: b.y, w: b.width, h: b.height }; }) : [];
    const over = r ? toks.filter((b) => b.x < r.right && b.x + b.w > r.left && b.y < r.bottom && b.y + b.h > r.top).map((b) => b.id) : [];
    const oldRoll = [...document.querySelectorAll('.fx-roll')].filter(vis).map((e) => e.innerText.replace(/\s+/g, ' ').slice(0, 80));
    const fightTally = document.querySelector('#arenaHud .ah-tally.on');
    const caption = document.querySelector('#arenaHud .ah-caption.on')?.innerText || '';
    return {
      stage,
      scene: document.getElementById('title')?.innerText || '',
      card: r ? card.innerText.split('\n').map((l) => l.trim()).filter((l) => l && !/ready|waiting on|tap ✓|one moment|on we go/i.test(l)).slice(0, 4).join(' | ').slice(0, 240) : '',
      over,
      oldRoll,
      fightRoll: fightTally ? fightTally.innerText.split('\n')[0] : '',
      fightPurpose: fightTally ? (fightTally.className.match(/p-(\S+)/) || [])[1] : '',
      caption,
      now: document.getElementById('now')?.innerText || '',
      narrating: vis(document.getElementById('narration')),
      underRoll: !!card?.classList.contains('under-roll'),
      bothUp: vis(document.getElementById('narration')) && !!r && Number(getComputedStyle(card).opacity) > 0.2,
      rollOverCard: (() => {
        const t = document.querySelector('#rollShow .ah-tally.on');
        if (!t || !r || Number(getComputedStyle(card).opacity) < 0.2) return false;
        const b = t.getBoundingClientRect();
        return b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
      })(),
      rolls: !!document.querySelector('#rollShow .ah-tally.on'),
      busy: !!document.querySelector('.ah-verdict.on, .board-fx text'),
    };
  }).catch(() => null);
}
async function tvShot(tag) {
  shotN += 1;
  lastShot = `tv/${String(shotN).padStart(4, '0')}-${tag}.png`;
  lastShotAt = Date.now();
  await tv.screenshot({ path: join(OUT, lastShot) }).catch(() => {});
  timeline.push(`${secs()}s ${lastShot}`);
}

let phoneAt = 0;
let gmWhy = '';
let gmWhyAt = Date.now();
const deadline = t0 + MINUTES * 60_000;
let stopping = false;
process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });
while (Date.now() < deadline && !stopping) {
  for (const ph of phones) { const did = await play(ph).catch(() => ''); if (did) timeline.push(`${secs()}s ${ph.name} ${did}`); }
  const v = await look();
  if (!v) continue;
  if (v.scene !== scene) { scene = v.scene; timeline.push(`${secs()}s scene: ${scene}`); }
  const now = JSON.stringify(v);
  const changed = now !== lastLook;
  const quiet = Date.now() - lastChange; // how long the TV had been still before this look
  if (changed) { lastLook = now; lastChange = Date.now(); }
  const newStage = v.stage !== lastStage;
  lastStage = v.stage;
  if (changed && (newStage || v.card !== lastCard || v.rolls || v.fightRoll || v.busy || v.oldRoll.length)) await tvShot(newStage ? `stage-${v.stage || 'none'}` : v.fightRoll ? 'fight-roll' : v.rolls ? 'roll' : v.card !== lastCard ? 'card' : 'fx');
  else if (changed && quiet > 6000) await tvShot('tick');
  else if (Date.now() - lastShotAt > 30_000) await tvShot('still'); // a still screen gets looked at too
  // the checks
  if (v.oldRoll.length) flag('old-roll-card', v.oldRoll[0]);
  if (v.card && v.card !== lastCard) {
    cardN += 1;
    const was = seen.get(v.card);
    if (was && was.scene === v.scene && was.at < cardN - 1) flag('card-again', `“${v.card}” (first at ${was.t}s)`);
    seen.set(v.card, { scene: v.scene, at: cardN, t: secs() });
  }
  lastCard = v.card;
  if (v.over.length) flag('card-over-party', `${v.over.join(', ')} under “${v.card.slice(0, 60)}”`);
  if (v.fightRoll && /to-hit|damage/.test(v.fightPurpose || '') && !/➜/.test(v.caption)) flag('fight-no-pair', v.fightRoll);
  if (v.rollOverCard) flag('roll-over-card', `the tally is on top of “${v.card.slice(0, 60)}”`);
  if (/your call/i.test(v.now)) flag('mixed-message', `“${v.now}” while autopilot runs the story`);
  if (v.bothUp) flag('card-and-narrator', 'the narrator’s words and a card are up at once, one over the other');
  if (/tap ready/i.test(v.now) && !v.card && !v.narrating && !v.underRoll && v.stage !== 'fight') flag('mixed-message', `“${v.now}” with no card on the TV`);
  if (Date.now() - lastChange > 120_000) { flag('stalled', `${v.scene}: nothing changed for 2 minutes`); lastChange = Date.now(); }
  if (Date.now() - phoneAt > 20_000) {
    phoneAt = Date.now();
    for (const ph of phones) await ph.p.screenshot({ path: join(OUT, 'phone', `${String(secs()).padStart(5, '0')}-${ph.name}.png`) }).catch(() => {});
  }
  // what autopilot says it's doing (the GM console's status line): a long wait there is a stall too
  const why = (await gm.locator('.ap-status').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  if (why !== gmWhy) { gmWhy = why; gmWhyAt = Date.now(); timeline.push(`${secs()}s GM: ${why}`); }
  else if (Date.now() - gmWhyAt > 150_000 && !/break|brain/i.test(why)) { flag('stalled', `autopilot: “${why}” for over 2½ minutes`); gmWhyAt = Date.now(); }
  if (/end of the adventure/i.test(why)) { timeline.push(`${secs()}s the end`); break; }
  await tv.waitForTimeout(350);
}

const byKind = {};
for (const f of flags) (byKind[f.kind] ||= []).push(f);
const report = [
  `# Play-test report`,
  '',
  `${secs()} s, ${PHONES} phone${PHONES === 1 ? '' : 's'}, ${shotN} TV screenshots${args.from ? `, from ${args.from}` : ''}.`,
  '',
  flags.length ? `## Flags (${flags.length})` : '## No flags',
  '',
  ...Object.entries(byKind).flatMap(([k, list]) => [`### ${k}`, ...list.map((f) => `- ${f.t}s ${f.what} → ${f.shot}`), '']),
  '## Now look',
  '',
  'No flag is not a pass. Go through the TV screenshots against crawl/TESTING.md, scene by scene.',
  '',
  '## Timeline',
  '',
  ...timeline.map((x) => `- ${x}`),
].join('\n');
writeFileSync(join(OUT, 'report.md'), report);
console.log(`${flags.length} flag(s). Report: ${join(OUT, 'report.md')}`);
await browser.close();
