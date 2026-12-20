// TV: the world. It picks what to show by itself (tvstage.js): the join code in the lobby; the
// story stage (the scene's art with the party standing in front of it, the card or the narrator's
// words over it, the battle map as a minimap); the battle map, big, when there's nothing to read;
// a fight on the map with the round, the attacks and the enemies' health in the rail. The party's
// health runs along the bottom. Every big show moment plays over it (stagefx.js).

import { connect, MODE } from './net.js';
import { h, fill, asset, portrait, healthBar, manaPips, scheduler, countdown, keepAwake } from './ui.js';
import { qrSvg } from './qr.js';
import { createStage } from './stagefx.js';
import { createRollShow } from './rollshow.js';
import { createBoardView } from './boardview.js';
import { unlock, play } from './sound.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { applyVersionPills } from '../../shared/version.js';

applyVersionPills();
import { startLog, log } from './log.js';
import { wordRanges, estimateChar } from './narration.js';
import { roomStatus, toneOf } from './status.js';
import { tvStage, cardDock } from './tvstage.js';
import { GFX_CHOICES } from './gfxauto.js';
import { createSessionTv } from './sessiontv.js';
import { poseArtFor } from './sheet-core.js';

startLog('tv');
keepAwake(); // the screen stays on while the game is open (awake.js)

const $ = (id) => document.getElementById(id);
const tvEl = $('tv');
const artEl = $('art');
const castEl = $('cast');
const miniEl = $('mini');
const titleEl = $('title');
const subEl = $('subtitle');
const timerEl = $('timer');
const clockEl = $('clock');
const groupEl = $('group');
const midEl = $('mid');
const orderEl = $('order');
const nowEl = $('now');
const partyEl = $('party');
const startEl = $('start');
const boardEl = $('board');
const boardView = createBoardView(boardEl, { label: 'Battle map with everyone\'s position' });
const miniView = createBoardView(miniEl, { label: 'Minimap: where everyone is' });
const sessionTv = createSessionTv(midEl, { demo: MODE === 'demo' });

let view = null;
let frozen = null; // while the fight show plays, the rail and party show the game as it was (fightshow.js)
let frozenAt = 0;
let lastQr = '';
let lastArt = null;
let stageMode = '';
const cards = new Map();
const stage = createStage($('fx'), { onShake: shake });
// every roll outside a fight gets the fight's 3D dice and slow tally too (rollshow.js); the dice
// module is fetched while the TV is idle, before the first roll needs it
let dice3d = null;
const warmDice = () => { if (dice3d === null && gfx !== 'flat') dice3d = import('./dice3d.js').then((m) => { dice3d = m.canDraw3d() ? m : false; }).catch(() => { dice3d = false; }); };
(window.requestIdleCallback || setTimeout)(warmDice);
const rollShow = createRollShow($('rollShow'), {
  getView: () => view,
  makeTray: (el) => (dice3d && dice3d.createDiceTray && gfx !== 'flat' ? dice3d.createDiceTray(el, { speed: 1 }) : null),
  // the card steps back while the dice roll, so the tally never lands on its text
  onBusy: (on) => cardEl.classList.toggle('under-roll', on),
});

connect({
  role: 'tv',
  onMessage(msg) {
    if (msg.type === 'view') { view = msg.view; stage.setView(view); render(); noteShowing(); }
    else if (msg.type === 'fx') for (const f of msg.fx) { route(f); if (f.kind === 'chat') vetSays(f); }
    else if (msg.type === 'narration') onNarration(msg);
  },
  onStatus(s) { $('startNote').textContent = s === 'online' ? 'TV screen · connected' : 'TV screen · waiting for the GM…'; },
});

// ------------------------------------------------------------------ the fight arena
// In a fight the stage turns into a 3D arena (arena3d.js) and the fight's moments play there one
// at a time (fightshow.js). three.js is fetched while the TV is idle, before the first fight. With
// "Flat map" picked (or no WebGL) fights stay on the battle map with the 2D effects.
const arenaEl = $('arena');
const hudEl = $('arenaHud');
const GFX_KEY = 'crawl-tv-gfx';
const gfxParam = new URLSearchParams(location.search).get('gfx');
let gfx = GFX_CHOICES.some((c) => c.id === gfxParam) ? gfxParam : (() => { try { return localStorage.getItem(GFX_KEY) || 'auto'; } catch { return 'auto'; } })();
let arenaMods = null;
let arena = null;
let show = null;
let arenaFailed = false;
const gfxSel = $('gfx');
for (const c of GFX_CHOICES) gfxSel.append(h('option', { value: c.id, selected: c.id === gfx }, c.label));
gfxSel.addEventListener('change', () => {
  gfx = gfxSel.value;
  try { localStorage.setItem(GFX_KEY, gfx); } catch { /* private mode */ }
  if (arena && gfx !== 'flat') arena.setGfx(gfx);
  render();
});
function loadArena() {
  if (arenaMods || gfx === 'flat') return;
  arenaMods = Promise.all([import('./arena3d.js'), import('./fightshow.js')]).then(([a, s]) => { arenaMods = { createArena: a.createArena, createFightShow: s.createFightShow }; render(); }).catch((e) => { arenaFailed = true; log('arena', { failed: String(e?.message || e) }); });
}
(window.requestIdleCallback || ((fn) => setTimeout(fn, 1500)))(loadArena);
function arenaReady() {
  if (arena) return true;
  if (arenaFailed || gfx === 'flat' || !arenaMods?.createArena) return false;
  arenaEl.hidden = false;
  arena = arenaMods.createArena(arenaEl, { gfx, onFps: (fps, level) => show?.fps(`${Math.round(fps)} fps · ${gfx === 'auto' ? `Auto (${level})` : level}`) });
  if (!arena) { arenaFailed = true; arenaEl.hidden = true; return false; }
  arenaEl.prepend(arena.canvas);
  show = arenaMods.createFightShow(arena, hudEl, {
    getView: () => view,
    onBusy: () => { frozen = view; frozenAt = Date.now(); },
    onIdle: () => { frozen = null; render(); },
  });
  return true;
}
const usingArena = () => !!arena && gfx !== 'flat';
/** A fight's moments go to the arena's show; everything else to the usual effects. */
function route(f) {
  if (f.kind === 'chase' || f.kind === 'stage') {
    // in a fight the arena plays it on its floor; otherwise the map does
    if (usingArena() && stageMode === 'fight' && f.hazard?.cells.length) { arena.burst(f.hazard.cells, f.hazard.fx); play(f.hazard.fx === 'blast' ? 'hit' : 'swoosh'); } else chaseFx(f);
    return;
  }
  if ((f.kind === 'encounter' || stageMode === 'fight') && gfx !== 'flat' && view?.board && arenaReady() && show.wants(f)) {
    if (f.kind === 'encounter') arena.sync(view, { apply: true });
    show.push(f);
    return;
  }
  if (String(f.kind).startsWith('session-')) { if (stageMode === 'session') sessionTv.fx(f); return; }
  if (rollShow.wants(f)) { rollShow.push(f); return; }
  stage.handle(f);
}

/** A chase's moment on the big map: the leg's hazard (junk flying, a thrown bomb, torches flaring)
 *  and each runner's Ground over their token. */
function chaseFx(f) {
  if (f.hazard?.cells.length) {
    boardView.burst(f.hazard.cells, f.hazard.fx);
    play(f.hazard.fx === 'blast' ? 'hit' : f.hazard.fx === 'junk' ? 'dice' : 'swoosh');
    if (f.hazard.fx === 'blast') { tvEl.classList.add('shake'); setTimeout(() => tvEl.classList.remove('shake'), 500); }
  }
  for (const m of f.marks || []) boardView.burst([m], 'mark', m.text, m.tone);
  if (f.marks?.length) play('step');
}

// ------------------------------------------------------------------ the veteran's chat bubble
// What the veteran says (and what the crawler who follows its lead does) pops up bottom left for a
// while; a long line stays longer. One timer, set per message.
const vetEl = $('vetBubble');
let vetHide = null;
function vetSays(f) {
  const v = view?.veteran;
  const c = f.from ? view?.crawlers.find((x) => x.id === f.from) : null;
  if (!c || (f.tone !== 'vet' && f.tone !== 'act')) return;
  vetEl.className = `tv-vet${f.tone === 'act' ? ' act' : ''}`;
  fill(vetEl, portrait(view.assetBase, c.portrait, c.name), h('div', null, h('div', { class: 'who' }, f.tone === 'vet' ? `🎓 ${c.name}${v?.crawlerId === c.id ? ' · the veteran' : ''}` : '🔍 Following the lead'), h('p', null, f.text)));
  vetEl.hidden = false;
  requestAnimationFrame(() => vetEl.classList.add('show'));
  clearTimeout(vetHide);
  vetHide = setTimeout(() => { vetEl.classList.remove('show'); setTimeout(() => { if (!vetEl.classList.contains('show')) vetEl.hidden = true; }, 500); }, Math.min(20000, 6000 + f.text.length * 60));
}

// ------------------------------------------------------------------ the narrator's chat bubble
// The GM console's narrator sends each paragraph as it starts and where the voice is ("at"); the
// words fade in at the voice's pace. Between updates the TV estimates from the speech rate, but
// never past the end of the piece the voice is saying. A light timer runs only while words show.
const narrEl = $('narration');
const narrWhoEl = $('narrationWho');
const narrWordsEl = $('narrationWords');
let narr = null; // { words: [{ el, start }], shown, base, baseAt, until, rate }
let narrTimer = null;
let narrHide = null;
let narrSafety = null;

function revealTo(pos) {
  if (!narr) return;
  while (narr.shown < narr.words.length && narr.words[narr.shown].start < pos) {
    narr.words[narr.shown].el.classList.add('on');
    narr.shown += 1;
  }
}

function narrTick() {
  if (!narr) return;
  revealTo(estimateChar(narr.base, Date.now() - narr.baseAt, narr.rate, narr.until));
}

function hideNarration(delay) {
  clearTimeout(narrHide);
  narrHide = setTimeout(() => {
    clearInterval(narrTimer);
    narrTimer = null;
    // the bubble fades out first, then the card comes up in its place: never both at once
    const done = narr;
    narrEl.classList.remove('show');
    narrHide = setTimeout(() => {
      if (narr !== done) return; // the next paragraph started meanwhile: it keeps the bubble
      narr = null;
      narrEl.hidden = true;
      markVoiced();
      render();
    }, 520);
  }, delay);
}

function onNarration(m) {
  clearTimeout(narrSafety);
  // if the GM console goes quiet mid-paragraph (closed, crashed), don't leave the bubble up forever
  narrSafety = setTimeout(() => hideNarration(0), 30_000);
  if (m.op === 'para') {
    clearTimeout(narrHide);
    if (narrWhoEl) narrWhoEl.textContent = m.who || '🎙️ Game Master';
    const ranges = wordRanges(m.text);
    const els = ranges.map((r) => h('span', { class: 'w' }, r.word));
    fill(narrWordsEl, els.flatMap((el, i) => (i ? [' ', el] : [el])));
    narrWordsEl.classList.toggle('long', String(m.text).length > 420);
    narr = { text: String(m.text || ''), words: ranges.map((r, i) => ({ el: els[i], start: r.start })), shown: 0, base: 0, baseAt: Date.now(), until: Number(m.until) || 0, rate: Number(m.rate) || 1 };
    markVoiced();
    if (narrEl.hidden) { narrEl.hidden = false; requestAnimationFrame(() => narrEl.classList.add('show')); }
    else narrEl.classList.add('show');
    if (!narrTimer) narrTimer = setInterval(narrTick, 90);
    if (stageMode !== 'story' && stageMode !== 'lobby') render();
    log('narration', { key: m.key, para: m.para, words: ranges.length });
  } else if (m.op === 'at' && narr) {
    const char = Number(m.char) || 0;
    revealTo(char);
    narr.base = Math.max(char, narr.base);
    narr.baseAt = Date.now();
    narr.until = Math.max(narr.base, Number(m.until) || 0);
  } else if (m.op === 'end') {
    clearTimeout(narrSafety);
    if (narr && m.why === 'done') { revealTo(Infinity); hideNarration(3000); }
    else hideNarration(400);
  }
}

// Log what the TV shows each time it changes (not every update), so "the TV showed the wrong
// thing" can be checked against what the GM did.
let showing = '';
function noteShowing() {
  const now = `${view.tv.mode}|${view.scene?.id || ''}|${view.board ? `${view.board.tokens.length} tokens` : 'no board'}|${view.encounter ? 'fight' : ''}`;
  if (now === showing) return;
  showing = now;
  log('showing', { mode: view.tv.mode, scene: view.scene?.id, board: view.board ? view.board.tokens.length : null, fight: view.encounter?.label || null });
}

const render = scheduler(() => {
  if (!view) return;
  const st = tvStage(view, { narrating: !!narr });
  // the arena stays up until the show has played the fight's last moment (its victory)
  if (st.mode !== 'fight' && show?.busy && usingArena() && arena.running) st.mode = 'fight';
  const mode = st.mode;
  // the show holds the rail and the party where they were, so no health bar gives a roll away
  // before the dice land (at most 30 s behind)
  if (frozen && Date.now() - frozenAt > 30_000) frozen = null;
  const pv = frozen && show?.busy ? frozen : view;
  // the card's room changes with the stage: fit it again (on the change, never per frame)
  if (mode !== stageMode) { stageMode = mode; tvEl.dataset.stage = mode; if (!cardEl.hidden) fitCard(); }
  const scene = view.scene;
  // the picture behind the story and the lobby (it drifts slowly; CSS does that, not a frame loop)
  const art = mode === 'story' || mode === 'lobby' || mode === 'session' ? st.art : '';
  if (art !== lastArt) {
    lastArt = art;
    artEl.style.backgroundImage = art ? `url("${asset(view.assetBase, art)}")` : '';
    artEl.classList.toggle('has', !!art);
  }
  const fight3d = mode === 'fight' && gfx !== 'flat' && arenaReady();
  const big = mode === 'map' || (mode === 'fight' && !fight3d);
  boardEl.hidden = !big;
  arenaEl.hidden = !fight3d;
  if (fight3d) { arena.sync(view); arena.start(); } else if (arena?.running) { arena.stop(); show.reset(); arena.clear(); }
  const hint = view.veteran?.lead?.spot || null; // where the veteran is beckoning (it pulses)
  // the way on glows: a door once the story's done, or where free roam gathers
  const exits = [...(view.explore?.exits.flatMap((e) => e.cells) || []), ...(view.roam?.gate || [])];
  // points of interest (roam.js): the TV marks them, but never a hidden one until someone's searched it
  const pois = (view.board?.pois || []).filter((x) => !x.hidden || x.searched.length);
  if (big && view.board) boardView.update(view.board, scene.map, view.assetBase, { hint, exits, pois });
  // on the big map the card keeps off the party: it docks at whichever edge covers fewer of them
  const low = big && view.board ? cardDock(view.board) === 'low' : false;
  if (low !== cardLow) { cardLow = low; cardEl.classList.toggle('dock-low', low); if (!cardEl.hidden) fitCard(); }
  miniEl.hidden = !st.minimap;
  if (st.minimap) miniView.update(view.board, scene.map, view.assetBase, { hint, exits, pois });
  renderCast(st);
  preloadArt();
  titleEl.textContent = mode === 'lobby' || mode === 'session' ? view.packTitle : scene?.title || view.packTitle;
  subEl.textContent = mode === 'session' ? view.campaign.phases.find((p) => p.id === view.campaign.phase)?.title || '' : mode === 'lobby' ? '' : scene?.subtitle || '';

  if (mode === 'session') { lastQr = ''; sessionTv.render(view); return; }
  sessionTv.reset();
  if (mode === 'lobby') renderLobby();
  else if (view.campaign?.crossroads) renderCrossroads(view.campaign.crossroads);
  else if (st.npc && !view.prompt) renderNpcSpotlight(st.npc, view.table?.line || '');
  else { fill(midEl); lastQr = ''; }

  const enc = pv.encounter;
  fill(orderEl, enc ? [
    h('div', { class: 'tv-round' }, enc.round ? `Round ${enc.round}` : 'Ambush!'),
    h('ol', { class: 'tv-steps' }, enc.phases.map((p) => h('li', { class: p.key === enc.phase ? 'now' : '' }, p.name))),
    // one row per foe: portrait, health, who it's swinging at, and active buffs/debuffs
    enc.monsters.length ? h('div', { class: 'tv-foes' }, enc.monsters.map((m) => {
      const atk = enc.attacks.filter((x) => x.attackerId === m.id);
      return h('div', { class: `foe${m.down ? ' down' : ''}${m.boss ? ' boss' : ''}` },
        h('div', { class: 'foe-head' },
          m.portrait ? portrait(view.assetBase, m.portrait, m.name, 'portrait foe-face') : null,
          h('span', { class: 'nm', title: m.name }, ...(([, base, num]) => [h('span', { class: 'b' }, base), num ? h('span', { class: 'n' }, num) : null])(m.name.match(/^(.*?)(\s+\d+)?$/)))),
        m.down ? h('span', { class: 'ko' }, '☠ down') : healthBar({ hp: m.hp, max: m.maxHp, label: `${m.name} health` }),
        atk.length ? h('span', { class: 'tg' }, atk.map((x) => `→ ${x.target} ${ATTACK_STATUS[x.status] ?? ''}`).join(' · ')) : null,
        m.effects?.length && !m.down ? h('div', { class: 'foe-fx' }, m.effects.map((e) => h('span', { class: `pill tag-${e.kind}` }, `${e.kind === 'buff' ? '▲' : '▼'} ${e.name}`))) : null);
    })) : null,
    // anything else swinging this round (a crawler turned, a trap)
    ...enc.attacks.filter((x) => !enc.monsters.some((m) => m.id === x.attackerId)).map((a) => h('div', { class: `atk ${a.status}` }, h('span', null, `${a.attacker} → ${a.target}`), h('small', null, ATTACK_STATUS[a.status] ?? ''))),
  ] : campaignRail());

  cards.clear();
  fill(partyEl, pv.crawlers.filter((c) => !c.absent).map((c) => {
    const isNow = !!enc && (enc.phase === 'act' || enc.phase === 'surprise') && c.actions > 0 && !c.down;
    const el = h('div', { class: `tv-crawler${isNow ? ' now' : ''}${c.down ? ' down' : ''}` },
      portrait(view.assetBase, c.portrait, c.name),
      h('div', { class: 'info' },
        h('b', null, c.name),
        healthBar({ hp: c.hp, max: c.maxHp, label: `${c.name} health` }),
        h('div', { class: 'meta' }, manaPips(c.mana, c.maxMana), enc ? h('span', { class: 'acts' }, '●'.repeat(c.actions)) : null, ' ', c.claimed ? '' : view.autopilot?.on ? '🤝 companion' : mode === 'lobby' ? 'not joined yet' : '', c.down ? (c.dying ? ` ☠ dying: ${c.dying}` : ' ☠') : '', c.effects.length ? ` ${c.effects.map((e) => `${e.kind === 'buff' ? '▲' : '▼'} ${e.name}`).join(' ')}` : '')),
    );
    cards.set(`c:${c.id}`, el);
    return el;
  }));
  renderTimer();
  renderClock();
  renderCard();
  renderGroup();
  renderNow();
});

// Crawler pictures are fetched once, early, so a fight's clash card never shows an empty frame.
const preloaded = new Set();
function preloadArt() {
  for (const c of view.crawlers) {
    if (!c.art || preloaded.has(c.art)) continue;
    preloaded.add(c.art);
    const img = new Image();
    img.src = asset(view.assetBase, c.art);
    img.decode().catch(() => {}); // decoded ahead, off the frame that first shows it
  }
}

// The party standing on the story stage: each crawler's full-body picture, breathing gently (a
// CSS animation). Whoever the moment is about steps forward; anyone down slumps.
let castKey = '';
function renderCast(st) {
  const key = st.cast.map((id) => {
    const c = view.crawlers.find((x) => x.id === id);
    return `${id}:${poseArtFor(c)}`;
  }).join(',');
  if (key !== castKey) {
    castKey = key;
    fill(castEl, st.cast.map((id, i) => {
      const c = view.crawlers.find((x) => x.id === id);
      const src = poseArtFor(c);
      const img = h('img', { src: asset(view.assetBase, src), alt: '', decoding: 'async' });
      // a wide picture (a cat, say) stands lower than a person; measured once, when it loads
      img.addEventListener('load', () => { if (img.naturalWidth > img.naturalHeight * 0.9) img.parentElement?.classList.add('wide'); }, { once: true });
      return h('div', { class: 'fig', 'data-id': id, style: { '--i': String(i) } }, img);
    }));
  }
  const focus = new Set(st.focus);
  for (const el of castEl.children) {
    const c = view.crawlers.find((x) => x.id === el.dataset.id);
    el.classList.toggle('focus', focus.has(el.dataset.id));
    el.classList.toggle('dim', focus.size > 0 && !focus.has(el.dataset.id));
    el.classList.toggle('down', !!c?.down);
  }
}

// One line over the party: what the game is waiting on right now (the same words as the phones).
let lastNow = '';
function renderNow() {
  const st = roomStatus(view);
  const key = st ? `${st.icon}${st.text}${st.hot}` : '';
  if (key === lastNow) return;
  lastNow = key;
  nowEl.hidden = !st;
  if (!st) return;
  nowEl.classList.toggle('hot', st.hot);
  fill(nowEl, h('span', { 'aria-hidden': 'true' }, st.icon), ' ', st.text);
}

// The System's card (autopilot's story steps): what to do, the question, everyone's rolls.
const cardEl = $('card');
const autoEl = $('auto');
let lastCard = '';
let cardLow = false;
function renderCard() {
  autoEl.hidden = !view.autopilot?.on;
  const p = view.prompt;
  // the lobby has the join code to scan: the card stays on the phones and the table there
  const show = p && stageMode !== 'lobby';
  const key = show ? JSON.stringify(p) : '';
  if (key === lastCard) return;
  lastCard = key;
  cardEl.hidden = !show;
  if (!show) { fill(cardEl); return; }
  cardEl.classList.toggle('long', `${p.text} ${p.question || ''}`.length > 320);
  cardEl.className = cardEl.className.replace(/\btone-\S+/g, '').trim();
  cardEl.classList.add(`tone-${p.tone || 'system'}`);
  const tone = toneOf(p);
  const npc = p.tone === 'npc' ? view.table?.npc : null;
  fill(cardEl,
    npc ? portrait(view.assetBase, npc.portrait, npc.name, 'portrait card-face') : null,
    h('div', { class: 'kicker' }, `${tone.icon} ${tone.label}`),
    h('h2', null, p.title),
    p.text && p.tone === 'recap' ? recapText(p.text) : p.text ? h('p', { class: 'text' }, p.text) : null,
    p.question ? h('p', { class: 'q' }, p.question, p.answer ? h('b', null, ` ${p.answer.map((x) => x.name).join(', ') || 'Nobody'}`) : null) : null,
    // a chase leg's roles: who took which (once the rolls are in, the card's text says how each went)
    p.stations && !p.stations.every((x) => x.result) ? h('div', { class: 'roles' }, p.stations.map((x) => h('div', { class: `role ${x.result || (x.crew.length ? 'taken' : 'open')}` },
      h('b', null, x.label), x.check ? h('small', null, x.check) : null,
      h('span', { class: 'crew' }, x.crew.length ? x.crew.map((m) => m.name).join(' & ') : p.picking ? 'open…' : 'nobody'),
      x.result ? h('span', { class: 'res' }, x.result === 'success' ? '✓' : x.result === 'fail' ? '✗' : '∅') : null))) : null,
    p.results.length ? h('div', { class: 'results' }, p.results.map((x) => h('span', { class: x.success ? 'ok' : 'no' }, `${x.name} ${x.total} · ${x.degreeName}`))) : null,
    p.picking ? h('p', { class: 'hint' }, '🎭 Pick your role on your phone. The companions take what’s left.') : p.rolling.length ? h('p', { class: 'hint' }, `🎲 Rolling: ${p.rolling.join(', ')}`) : p.continued ? h('p', { class: 'hint' }, '✓ On we go…') : h('p', { class: 'hint' }, p.question && !p.answer ? 'Answer on any phone.' : p.canContinue ? readyHint(p) : '⏳ One moment…'));
  markVoiced();
  fitCard();
}
window.addEventListener('resize', () => { if (!cardEl.hidden) fitCard(); });
/** A round's recap: one line per blow, the dice behind it in a softer colour after the dash. */
function recapText(text) {
  return h('div', { class: 'recap' }, text.split('\n').filter((l) => l.trim()).map((l) => {
    const [what, dice] = l.split(' — ');
    return h('div', { class: `recap-line${/^(❤️|👾|Next:)/u.test(l) ? ' recap-after' : ''}` }, what, dice ? h('span', { class: 'dice' }, ` — ${dice}`) : null);
  }));
}
/** A card too tall for its box steps its text down a size or two rather than being cut off.
 *  Measured once when the card changes (never per frame). */
function fitCard() {
  cardEl.classList.remove('fit1', 'fit2', 'fit3', 'fit4');
  // the last step lets the card grow taller rather than cut off its buttons
  for (const step of ['fit1', 'fit2', 'fit3', 'fit4']) {
    if (cardEl.hidden || cardEl.scrollHeight <= cardEl.clientHeight + 2) return;
    cardEl.classList.add(step);
  }
}
/** The narrator's bubble and the card share the top of the stage: while someone is being read
 *  aloud the card steps aside (the rail still says who the table is waiting on). */
function markVoiced() {
  cardEl.classList.toggle('voiced', !!narr);
}
/** Who's ready on the card, and who it's waiting for. */
function readyHint(p) {
  if (!p.ready?.length) return 'Tap ✓ I’m ready on your phone when you’ve read it.';
  return `✓ Ready: ${p.ready.join(', ')}${p.waiting?.length ? ` · waiting on ${p.waiting.join(', ')}` : ''}`;
}

// Resting as a group: the vote on everyone's phones, then the hours ticking by.
let lastGroup = '';
function renderGroup() {
  const r = view.rest;
  const ro = view.roam;
  const ai = view.aiGm?.busy ? view.aiGm : null;
  const key = JSON.stringify([r?.vote, r?.resting, ro, ai]);
  if (key === lastGroup) return;
  lastGroup = key;
  const v = r?.vote;
  const z = r?.resting;
  groupEl.hidden = !v && !z && !ro && !ai;
  groupEl.classList.toggle('ai-busy', !!ai);
  if (ai) {
    fill(groupEl,
      h('div', { class: 'kicker' }, '🤖 THE SYSTEM AI'),
      h('b', null, ai.note || 'Evaluating your questionable life choices…'),
      h('small', null, 'Hold tight — deciding rolls and consequences…'));
  } else if (ro && !z && !v) {
    // free roam (roam.js): everyone on their own; where to meet, and who's ready to move on
    fill(groupEl, h('div', { class: 'kicker' }, `🧭 ${ro.title || 'Free roam'}`),
      ro.text ? h('b', null, ro.text) : null,
      h('small', null, ro.label ? `Look around on your own, then meet at ${ro.label} (it glows).` : 'Look around on your own. 🔍 marks something worth a look.'),
      ro.leave.length ? h('div', { class: 'votes' }, ro.leave.map((x) => h('span', { class: 'yes' }, `✓ ${x.name}`)), h('span', null, 'ready to move on: the rest have a moment to finish up')) : null);
  } else if (z) {
    fill(groupEl, h('div', { class: 'kicker' }, '😴 Resting'), h('b', null, `${z.label}: hour ${Math.min(z.done + 1, z.hours)} of ${z.hours}`),
      h('div', { class: 'tv-rest-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(z.hours), 'aria-valuenow': String(z.done) }, h('span', { style: { width: `${Math.round((z.done / z.hours) * 100)}%` } })),
      h('small', null, 'Zzz… every hour comes off the floor clock.'));
  } else if (v) {
    fill(groupEl, h('div', { class: 'kicker' }, v.status === 'gm' ? '😴 Everyone said yes' : '😴 Rest vote'),
      h('b', null, `${v.byName} wants a ${v.label} (${v.hours} h)`),
      h('div', { class: 'votes' }, v.votes.map((x) => h('span', { class: x.yes ? 'yes' : '' }, `${x.yes ? '✓' : '…'} ${x.name}`))),
      h('small', null, v.status === 'gm' ? 'Waiting for the GM to decide…' : 'Vote on your phone. Everyone has to say yes.'));
  } else fill(groupEl);
}

const ATTACK_STATUS = { declared: '…', evading: '🎲', evaded: '🛡️', hit: '💥', rolling: '💥', done: '💥' };

function renderClock() {
  const c = view?.clock;
  // a race against the floor's collapse has its own countdown on screen: one clock, not two
  if (!c || c.hoursLeft === null || c.hoursLeft === undefined || view.timer?.race) { clockEl.hidden = true; return; }
  clockEl.hidden = false;
  const day = c.dayHours || 24;
  const totalMins = Math.max(0, Math.round(c.hoursLeft * 60));
  const d = Math.floor(totalMins / (day * 60));
  const rem = totalMins - d * day * 60;
  const hrs = Math.floor(rem / 60);
  const mins = rem % 60;
  fill(clockEl, h('small', null, `Floor ${c.floor} collapses in`), `${d ? `${d}d ` : ''}${hrs}h${mins ? ` ${mins}m` : ''}`);
}

function renderNpcSpotlight(npc, line) {
  lastQr = '';
  fill(midEl, h('div', { class: 'tv-npc-spotlight' },
    portrait(view.assetBase, npc.portrait, npc.name, 'portrait tv-npc-face'),
    h('div', { class: 'tv-npc-body' },
      h('div', { class: 'kicker' }, '💬 SPEAKING'),
      h('h2', null, npc.name),
      npc.description ? h('p', { class: 'tv-npc-desc' }, npc.description) : null,
      line ? h('blockquote', { class: 'tv-npc-line', role: 'status' }, `“${line}”`) : null)));
}

function renderCrossroads(cr) {
  lastQr = '';
  const byOpt = new Map(cr.options.map((o) => [o.id, []]));
  for (const [cid, oid] of Object.entries(cr.votes || {})) {
    const nm = view.crawlers.find((c) => c.id === cid)?.name;
    if (nm && byOpt.has(oid)) byOpt.get(oid).push(nm);
  }
  const top = Math.max(0, ...Object.values(cr.counts || {}));
  fill(midEl, h('div', { class: 'sz-tv sz-tv-door tv-crossroads' },
    cr.kind ? h('div', { class: 'kicker' }, `🧭 CROSSROADS · ${String(cr.kind).toUpperCase()}`) : null,
    h('h1', { class: 'sz-tv-question' }, cr.question),
    cr.text ? h('p', { class: 'sz-tv-blurb' }, cr.text) : null,
    h('div', { class: 'sz-tv-votes' },
      cr.options.map((o) => {
        const n = cr.counts[o.id] || 0;
        const who = byOpt.get(o.id) || [];
        return h('div', { class: `sz-tv-option${top && n === top ? ' lead' : ''}` },
          h('b', null, o.label),
          o.costText ? h('span', { class: 'pill cr-cost' }, `⏱ ${o.costText}`) : null,
          o.hint ? h('small', null, o.hint) : null,
          who.length ? h('div', { class: 'who' }, who.map((w) => h('span', { class: 'pill ok' }, w))) : null);
      }),
      h('p', { class: 'sz-tv-count' }, cr.missing.length ? `Vote on your phone · waiting for ${cr.missing.length}` : cr.tie ? 'Tied vote · GM decides!' : 'All votes in!'))));
}

function campaignRail() {
  const cp = view?.campaign;
  if (!cp || cp.phase !== 'play') return null;
  const bits = [];
  if (cp.guide) bits.push(h('div', { class: 'tv-rail-item' }, h('small', null, 'Game Guide'), h('b', null, `🎓 ${cp.guide.name}`)));
  if (cp.quests?.length) {
    const done = cp.quests.filter((q) => q.done).length;
    bits.push(h('div', { class: 'tv-rail-item' },
      h('small', null, `Tutorial Quests (${done}/${cp.quests.length})`),
      h('ul', { class: 'tv-rail-list' }, cp.quests.map((q) => h('li', { class: q.done ? 'done' : '' }, `${q.done ? '✓' : '○'} ${q.title}`)))));
  }
  if (cp.clocks?.length) {
    bits.push(h('div', { class: 'tv-rail-item' },
      h('small', null, 'Floor Clocks'),
      h('ul', { class: 'tv-rail-list' }, cp.clocks.map((c) => h('li', null, `${c.label} (${c.filled}/${c.segments})`)))));
  }
  return bits.length ? h('div', { class: 'tv-campaign-rail' }, bits) : null;
}

function renderLobby() {
  const url = MODE !== 'demo' && view.joinUrl ? view.joinUrl : '';
  const code = view.roomCode || '';
  const qrKey = `${url}|${code}`;
  if (url && qrKey === lastQr && midEl.firstChild) { updateJoined(); return; }
  lastQr = qrKey;
  fill(midEl, h('div', { class: 'lobby' },
    url ? h('div', { class: 'qr' }, qrSvg(url)) : h('div', { class: 'qr', style: { color: '#111', textAlign: 'center', fontSize: '1.4vw' } }, 'Sample mode', h('br'), 'Open play.html in another tab of this browser'),
    h('div', null,
      h('h2', null, 'Join the crawl'),
      code ? h('div', { class: 'tv-room-code' }, h('small', null, 'ROOM CODE (BIRCH FAMILY HUB)'), h('strong', null, code)) : null,
      h('p', { class: 'steps' }, code ? 'Scan the QR code, or open the Birch Family Hub and enter the 4-character code.' : view.joinAnywhere ? '1. Scan the code (any network works). 2. Pick your crawler.' : '1. Get on the Wi-Fi. 2. Scan the code. 3. Pick your crawler.'),
      // through the tunnel the link carries tonight's key: the QR code is enough, no need to spell it out
      url && !view.joinAnywhere ? h('p', { class: 'url' }, url) : null,
      h('div', { class: 'joined', id: 'joined' }),
    ),
  ));
  updateJoined();
}

function updateJoined() {
  const el = document.getElementById('joined');
  if (!el) return;
  fill(el, view.crawlers.filter((c) => !c.absent).map((c) => h('span', { class: c.claimed ? 'in' : '' }, `${c.claimed ? '✓ ' : ''}${c.name}`)));
}

let timerIv = null;
function renderTimer() {
  const t = view?.timer;
  timerEl.hidden = !t;
  if (!t) { clearInterval(timerIv); timerIv = null; return; }
  timerEl.classList.toggle('race', !!t.race);
  paintTimer();
  if (!timerIv) timerIv = setInterval(() => (view?.timer ? paintTimer() : renderTimer()), 1000);
}
// once a race has run out, the TV says what that means ("The floor is collapsing!") instead of 0:00
function paintTimer() {
  const t = view.timer;
  const out = t.race && t.endsAt <= Date.now();
  timerEl.classList.toggle('out', out);
  fill(timerEl, h('small', null, out ? '' : t.label), out ? t.done : countdown(t.endsAt));
}

function shake(targetId) {
  const el = cards.get(targetId);
  if (!el) return;
  el.classList.remove('shake');
  void el.offsetWidth; // restart the animation (on an event, not per frame)
  el.classList.add('shake');
}

$('startBtn').addEventListener('click', async () => {
  unlock();
  startEl.hidden = true;
  keepAwake();
  try { await document.documentElement.requestFullscreen?.(); } catch { /* not allowed: fine */ }
});

createGamepadMenuNav({
  getItems: () => (startEl.hidden ? [] : [$('startBtn')]),
  getInitialItem: (items) => items[0] || null,
});
