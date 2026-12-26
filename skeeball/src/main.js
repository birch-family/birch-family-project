// App shell: wires the rules, the 3D scene, camera, sound, input and menus together.

import * as THREE from '../../pinball/vendor/three.module.min.js';
import { PostFX } from '../../pinball/src/render/post.js';
import { createLeaderboard } from '../../pinball/src/leaderboard.js';
import { createGovernor } from '../../crawl/src/gfxauto.js';
import { createGamepadMenuNav, isDualSenseId, selectActiveGamepad } from '../../shared/gamepad-nav.js';
import { disposeWebGLRenderer, registerPageCleanup } from '../../shared/page-nav.js';
import { applyVersionPills } from '../../shared/version.js';
import { Game, RULES, ticketsFor } from './engine/game.js';
import { PHYS } from './engine/physics.js';
import { AlleyView } from './render/scene.js';
import { AlleyCamera } from './render/camera.js';
import { SkeeAudio } from './audio.js';
import { THEME } from './theme.js';
import { CHARACTERS, characterFor } from './characters.js';

applyVersionPills();

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const STORE = 'birch-skeeball-v1';
const fmt = (n) => n.toLocaleString();
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function load(key, fallback) {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(`${STORE}-${key}`) || '{}') }; } catch { return { ...fallback }; }
}
function save(key, value) {
  try { localStorage.setItem(`${STORE}-${key}`, JSON.stringify(value)); } catch { /* private mode */ }
}
const settings = load('settings', { muted: false, gfx: 'auto', jar: 0, games: 0 });
const saveSettings = () => save('settings', settings);
// pinball's score list, kept on this device only (no database address, so it never goes online)
const scores = createLeaderboard({ boards: ['skeeball'], storage: localStorage, prefix: STORE, fetchFn: null });

// ---------------------------------------------------------------- graphics
function deviceClass() {
  const ua = navigator.userAgent;
  if (/Silk|KF[A-Z]{2,4}\b|Kindle/.test(ua) || (navigator.deviceMemory || 4) <= 2 || (navigator.hardwareConcurrency || 4) <= 2) return 'low';
  return /iPhone|iPad|Android|Mobile/.test(ua) || (navigator.maxTouchPoints > 1 && /Mac/.test(ua)) ? 'medium' : 'high';
}
const device = deviceClass();
// The same trade-offs as pinball: render scale, glow, glow blur passes, multisampling.
const TIERS = [
  { id: 'lite', dpr: 1, post: false, levels: 3, samples: 0 },
  { id: 'smooth', dpr: 1, post: true, levels: 3, samples: 0 },
  { id: 'balanced', dpr: 1.5, post: true, levels: 4, samples: 2 },
  { id: 'sharp', dpr: 2, post: true, levels: 5, samples: 4 },
];
const LABEL = { auto: 'Auto', lite: 'Lite', smooth: 'Smooth', balanced: 'Balanced', sharp: 'Sharp' };
const newGovernor = () => createGovernor({ start: device === 'low' ? 0 : 2, ceiling: { low: 1, medium: 2, high: 3 }[device] });
let gfx = LABEL[params.get('gfx')] ? params.get('gfx') : LABEL[settings.gfx] ? settings.gfx : 'auto';
let governor = newGovernor();
const tierFor = () => (gfx === 'auto' ? governor.level : TIERS.findIndex((t) => t.id === gfx));
let tier = tierFor();

const canvas = $('gl');
const stage = $('stage');
const camera = new THREE.PerspectiveCamera(40, 1, 20, 24000);
const rig = new AlleyCamera(camera);
rig.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const audio = new SkeeAudio();
const game = new Game();
let renderer = null, post = null, view = null;
let size = { w: 1, h: 1 }; // measured on resize only

function applyTier() {
  const t = TIERS[tier];
  if (post) post.configure({ post: t.post, levels: t.levels, samples: t.samples });
  resize();
  syncGfx();
}
function resize() {
  size = { w: stage.clientWidth || 1, h: stage.clientHeight || 1 };
  camera.aspect = size.w / size.h;
  camera.updateProjectionMatrix();
  rig.resize(size.w, size.h);
  if (!renderer || !post) return;
  const dpr = Math.min(TIERS[tier].dpr, window.devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);
  renderer.setSize(size.w, size.h, false);
  post.setSize(Math.round(size.w * dpr), Math.round(size.h * dpr));
}
window.addEventListener('resize', resize);

let fps = 0, fpsT = 0, fpsN = 0, holdSecs = 0;
function holdFps() { holdSecs = 2; fpsT = 0; fpsN = 0; } // a rebuild skews the next couple of seconds
function syncGfx() {
  for (const b of document.querySelectorAll('.gfx-opt button')) b.setAttribute('aria-pressed', String(b.dataset.gfx === gfx));
  const now = gfx === 'auto' ? `using ${LABEL[TIERS[tier].id]}` : '';
  for (const el of document.querySelectorAll('.gfx-now')) el.textContent = now;
}
function setGfx(choice) {
  gfx = settings.gfx = choice;
  saveSettings();
  governor = newGovernor();
  tier = tierFor();
  applyTier();
  holdFps();
}
for (const b of document.querySelectorAll('.gfx-opt button')) b.addEventListener('click', () => setGfx(b.dataset.gfx));

const fpsEls = Array.from(document.querySelectorAll('.gfx-fps'));
function countFps(dt) {
  fpsT += dt;
  fpsN += 1;
  if (fpsT < 1) return;
  fps = fpsN / fpsT;
  fpsT = 0;
  fpsN = 0;
  if (holdSecs > 0) holdSecs -= 1;
  else if (gfx === 'auto' && !document.hidden) {
    const next = governor.feed(fps);
    if (next !== tier) { tier = next; applyTier(); holdFps(); }
  }
  if (overlayOpen()) for (const el of fpsEls) el.textContent = `${Math.round(fps)} fps`;
}

// ---------------------------------------------------------------- input
const input = { axis: 0, aim: null, spin: null, hold: false };
const keys = { left: false, right: false, hold: false };
const pointer = { id: null, hold: false, aim: null, spin: null, x: null, x0: null };
const pad = { axis: 0, hold: false, prevStart: false, prevHold: false };
let paused = false;
let usedTouch = matchMedia('(pointer: coarse)').matches;

const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'hold', ArrowDown: 'hold', KeyS: 'hold', Enter: 'hold' };
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const k = KEYMAP[e.code];
  if (k && game.playing && !overlayOpen()) {
    e.preventDefault();
    if (e.repeat) return; // Enter still held from pressing Play is not a wind-up
    audio.unlock();
    if (k === 'hold') game.press();
    keys[k] = true;
    return;
  }
  if (e.repeat) return;
  if (e.code === 'Space' && !overlayOpen()) e.preventDefault();
  if (e.code === 'Escape' && overlay === $('chooser')) toMenu();
  else if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  else if (e.code === 'KeyM') toggleMute();
});
window.addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (k) keys[k] = false;
});
/** Forget everything held down. Without a release the wind-up just carries on, so also call it off. */
function dropInput() {
  keys.left = keys.right = keys.hold = false;
  pointer.id = null;
  pointer.hold = false;
  pad.hold = false;
  pad.axis = 0;
  if (game.phase === 'charge') game.ready();
  recentre();
}
/** Every ball starts aimed at the middle, so wherever the pointer is now becomes the middle. */
function recentre() {
  pointer.aim = pointer.spin = null;
  pointer.x0 = pointer.x;
}
window.addEventListener('blur', dropInput);

// Mouse: move to aim, hold to wind up, and moving while you hold adds spin.
// Touch: ◀ ▶ to aim, hold anywhere on the picture to wind up, and sliding while you hold adds spin.
const touch = $('touch');
/** -1..1 for a move from where the pointer was. Reaches the end before the edge of the screen does. */
function slide(reach) {
  const d = pointer.x - pointer.x0;
  const room = d < 0 ? pointer.x0 : size.w - pointer.x0;
  return Math.max(-1, Math.min(1, d / Math.min(reach, Math.max(60, room - 8))));
}
touch.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.unlock();
  if (pointer.id !== null || !game.playing || e.button > 0) return;
  setTouch(e.pointerType === 'touch');
  try { touch.setPointerCapture(e.pointerId); } catch { /* already gone */ }
  pointer.id = e.pointerId;
  pointer.hold = true;
  game.press();
  pointer.x = pointer.x0 = e.clientX; // slides from here on are spin
  pointer.spin = null;
});
touch.addEventListener('pointermove', (e) => {
  const mine = e.pointerId === pointer.id;
  if (pointer.id !== null && !mine) return;
  pointer.x = e.clientX;
  if (pointer.x0 === null) pointer.x0 = pointer.x;
  if (!game.playing) return;
  if (mine) {
    if (pointer.spin !== null || Math.abs(pointer.x - pointer.x0) > 5) pointer.spin = slide(Math.min(230, size.w * 0.36));
  } else if (e.pointerType !== 'touch' && game.phase === 'aim') pointer.aim = slide(size.w * 0.4) * PHYS.MAX_ANGLE;
});
for (const [id, k] of [['aimL', 'left'], ['aimR', 'right']]) {
  const b = $(id);
  const set = (on) => { keys[k] = on; b.classList.toggle('down', on); };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.unlock();
    try { b.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    set(true);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => set(false));
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}
function setTouch(on) {
  usedTouch = on;
  $('aimPad').hidden = !on || !game.playing;
}
function endPointer(e) {
  if (e.pointerId !== pointer.id) return;
  pointer.id = null;
  pointer.hold = false;
  pointer.spin = null; // whatever spin it has by now stays on it
}
touch.addEventListener('pointerup', endPointer);
touch.addEventListener('lostpointercapture', endPointer);
touch.addEventListener('pointercancel', (e) => { if (e.pointerId === pointer.id) dropInput(); });
touch.addEventListener('contextmenu', (e) => e.preventDefault());

const visibleOverlay = () => ['pauseMenu', 'gameOver', 'chooser', 'menu'].map($).find((el) => !el.hidden) || null;
let overlay = $('menu'); // tracked so the frame loop never has to look it up
const overlayOpen = () => overlay !== null;
function showOverlay(el) {
  for (const id of ['menu', 'chooser', 'pauseMenu', 'gameOver']) $(id).hidden = $(id) !== el;
  rig.picking = el === $('chooser');
  overlay = visibleOverlay();
  $('tally').hidden = $('pauseBtn').hidden = !game.playing;
  setTouch(usedTouch);
  if (overlay) {
    menuNav.consumeCurrentButtons();
    menuNav.refresh(true);
  } else menuNav.clearFocus();
}

const menuNav = createGamepadMenuNav({
  autoPoll: false,
  isActive: overlayOpen,
  getItems: () => (overlay ? [...document.querySelectorAll('.hud a.hub, #muteBtn'), ...overlay.querySelectorAll('button')] : []),
  getInitialItem: () => overlay && overlay.querySelector('.primary'),
  wrapRow: true,
  wrapColumn: true,
  onBack: () => { if (paused) togglePause(false); else if (overlay === $('gameOver') || overlay === $('chooser')) toMenu(); },
  onStart: () => { if (paused) togglePause(false); else if (overlay) overlay.querySelector('.primary').click(); },
});
let padName = '', padIndex = null;
function pollPad(now) {
  if (!menuNav.hasGamepad() && !padName) return;
  const p = selectActiveGamepad(navigator.getGamepads ? navigator.getGamepads() : [], padIndex);
  const inMenu = overlayOpen(); // before the menu can act on this press
  menuNav.step(now);
  if (!p) {
    padName = '';
    padIndex = null;
    pad.axis = 0;
    pad.hold = false;
    $('padBadge').hidden = true;
    return;
  }
  padIndex = p.index;
  if (padName !== p.id) {
    padName = p.id;
    $('padBadge').hidden = false;
    $('padBadge').textContent = isDualSenseId(p.id) ? '🎮 PS5' : '🎮';
  }
  const down = (i) => !!(p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.3));
  const start = down(9);
  const hold = down(0) || down(7) || (p.axes[1] || 0) > 0.6; // ✕, R2, or pull the stick back
  if (overlayOpen()) {
    pad.axis = 0;
    pad.hold = false;
  } else {
    const x = p.axes[0] || 0;
    pad.axis = down(14) ? -1 : down(15) ? 1 : Math.abs(x) > 0.18 ? Math.sign(x) * Math.pow((Math.abs(x) - 0.18) / 0.82, 1.5) : 0;
    if (hold) audio.unlock();
    if (hold && !pad.prevHold && !inMenu) game.press();
    pad.hold = hold;
    if (start && !pad.prevStart) togglePause();
  }
  pad.prevStart = start;
  pad.prevHold = hold;
}
function rumble(weak, strong, ms) {
  if (!padName) return;
  const p = navigator.getGamepads()[padIndex];
  p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, weakMagnitude: weak, strongMagnitude: strong })?.catch?.(() => {});
}

// ---------------------------------------------------------------- flow
function startGame() {
  if (!view) return;
  audio.unlock();
  dropInput();
  paused = false;
  audio.resume();
  audio.startMusic();
  audio.setIntensity(1);
  view.scoreboard.clear();
  game.start(practice());
  shownScore = game.score;
  $('score').textContent = fmt(shownScore);
  showOverlay(null);
  drawPips();
}
/** #ball4 to #ball9, or #bonus, on the address starts there to practise it. Practice scores aren't kept. */
function practice() {
  if (location.hash === '#bonus') return { from: RULES.BALLS, score: RULES.BONUS_OVER + 10 };
  const m = /^#ball([2-9])$/.exec(location.hash);
  return m ? { from: Number(m[1]) } : {};
}
function toMenu() {
  paused = false;
  game.reset();
  game.phase = 'attract';
  audio.resume();
  audio.setIntensity(0);
  syncHud();
  renderMenu();
  showOverlay($('menu'));
}
function togglePause(force) {
  if (!game.playing) return;
  const next = force ?? !paused;
  if (next === paused) return;
  paused = next;
  dropInput();
  if (paused) audio.suspend(); else audio.resume();
  showOverlay(paused ? $('pauseMenu') : null);
}
function toggleMute() {
  settings.muted = !settings.muted;
  saveSettings();
  audio.setMuted(settings.muted);
  syncMute();
}
function syncMute() {
  $('muteBtn').textContent = settings.muted ? '🔇' : '🔊';
  $('muteBtn').setAttribute('aria-pressed', String(settings.muted));
}
const scoreList = (n, mine) => {
  const list = scores.top('skeeball', n);
  return list.length ? list.map((s) => `<li${s.id === mine ? ' class="you"' : ''}><span>${escapeHtml(s.name)}</span><b>${fmt(s.score)}</b></li>`).join('') : '<li class="empty">No scores yet. Set the first one.</li>';
};
function renderMenu() {
  $('menuScores').innerHTML = scoreList(5);
  $('jar').textContent = settings.jar ? `${fmt(settings.jar)} tickets won so far` : '';
}

let ticketTimer = 0;
function showGameOver() {
  if (game.phase !== 'gameover') return;
  const won = ticketsFor(game.score);
  $('finalScore').textContent = fmt(game.score);
  $('recap').innerHTML = game.results.map((r) => `<li class="${r.total ? (r.points === 500 ? 'bonus' : r.fire ? 'fire' : r.hot ? 'hot' : '') : 'zero'}">${r.total}</li>`).join('');
  $('entry').hidden = game.practice || !scores.qualifies('skeeball', game.score);
  $('practiceNote').hidden = !game.practice;
  $('initials').value = settings.name || '';
  $('board').innerHTML = scoreList(5);
  showOverlay($('gameOver'));
  // tickets click out of the machine one after another
  clearInterval(ticketTimer);
  let n = 0;
  const stepBy = Math.max(1, Math.ceil(won / 26));
  $('tickets').textContent = '0';
  ticketTimer = setInterval(() => {
    n = Math.min(won, n + stepBy);
    $('tickets').textContent = fmt(n);
    if (n) audio.onEvent({ type: 'ticket' });
    if (n >= won) clearInterval(ticketTimer);
  }, 70);
}
$('entry').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('entry').hidden) return;
  const mine = scores.add('skeeball', $('initials').value, game.score);
  settings.name = mine.name;
  saveSettings();
  $('initials').blur();
  $('entry').hidden = true;
  $('board').innerHTML = scoreList(5, mine.id);
  menuNav.refresh(true);
});
// ---- choosing a bowler
function pick(who, quiet) {
  settings.who = who.id;
  saveSettings();
  for (const b of $('cast').children) b.setAttribute('aria-pressed', String(b.dataset.who === who.id));
  $('whoName').textContent = who.name;
  $('whoLine').textContent = who.line;
  if (!view) return;
  view.setGuy(who);
  if (quiet) return;
  view.guy.hello();
  audio.onEvent({ type: 'pick' });
}
for (const who of CHARACTERS) {
  const b = document.createElement('button'), img = new Image();
  b.type = 'button';
  b.dataset.who = who.id;
  b.setAttribute('aria-label', who.name);
  img.src = `cast/${who.id}.jpg`;
  img.alt = '';
  b.append(img);
  b.addEventListener('click', () => { audio.unlock(); pick(who); });
  $('cast').append(b);
}
/** Build the other bowlers one at a time while nothing much is happening, so picking one is instant. */
function warmCast() {
  const next = leaving || !view ? null : CHARACTERS.find((c) => !view.guys.has(c.id));
  if (!next) return;
  const later = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
  later(() => {
    if (leaving || !view) return;
    if (!game.playing) view.warmGuy(next); // never in the middle of a roll
    setTimeout(warmCast, game.playing ? 3000 : 120);
  });
}
function choose() {
  if (!view) return;
  audio.unlock();
  pick(characterFor(settings.who), true);
  showOverlay($('chooser'));
}
$('playBtn').addEventListener('click', choose);
$('rollBtn').addEventListener('click', startGame);
$('chooserBack').addEventListener('click', toMenu);
$('againBtn').addEventListener('click', startGame);
$('restartBtn').addEventListener('click', startGame);
$('menuBtn').addEventListener('click', toMenu);
$('quitBtn').addEventListener('click', toMenu);
$('resumeBtn').addEventListener('click', () => togglePause(false));
$('pauseBtn').addEventListener('click', () => togglePause());
$('muteBtn').addEventListener('click', () => { audio.unlock(); toggleMute(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    togglePause(true);
    audio.suspend();
  } else if (!paused) audio.resume();
});

// ---------------------------------------------------------------- HUD (each write is skipped when nothing changed)
const hud = { meter: $('meter'), fill: $('meterFill'), last: $('meterLast'), fire: $('fire'), spin: $('spin'), spinDot: $('spinDot'), breeze: $('breeze'), goal: $('goal'), hint: $('hint'), score: $('score'), pops: $('pops'), live: $('live') };
const seen = { meter: null, power: -1, last: null, fire: null, tired: null, hint: null, over: null, spinOn: null, spin: null, breeze: null, goal: null };
let shownScore = 0;
function put(key, value, fn) {
  if (seen[key] === value) return;
  seen[key] = value;
  fn(value);
}
function hintText() {
  if (paused || settings.games > 3) return '';
  if (game.phase === 'charge' && game.results.length < 3) return 'Now left and right add spin';
  if (game.phase !== 'aim') return '';
  if (game.over) return 'Fill the meter past the line and curl it to the top corner';
  if (game.alley.gate) return 'Aim wide of the gate, then spin it back';
  if (game.alley.wind) return 'Aim into the breeze';
  if (game.alley.swayU) return 'Watch the targets, then time your roll';
  if (game.results.length > 1) return '';
  if (padName) return 'Stick to aim. Hold ✕ to wind up, let go to roll';
  return usedTouch ? 'Aim with the arrows. Hold anywhere else to wind up, lift to roll' : 'Aim first. Hold to wind up, let go to roll';
}
function syncHud() {
  put('meter', game.playing && game.phase !== 'result', (on) => { hud.meter.hidden = !on; });
  const winding = game.phase === 'charge' || game.phase === 'swing';
  put('over', game.over, (on) => { hud.meter.classList.toggle('over', on); hud.spin.classList.toggle('over', on); });
  put('power', winding ? Math.round((game.power / game.maxPower) * 200) / 200 : 0, (p) => { hud.fill.style.transform = `scaleY(${p})`; });
  put('last', game.phase === 'aim' || game.phase === 'charge' ? game.lastPower : null, (p) => {
    hud.last.hidden = p === null;
    if (p !== null) hud.last.style.bottom = `${(p / game.maxPower) * 100}%`;
  });
  put('tired', game.tired, (on) => hud.meter.classList.toggle('tired', on));
  put('spinOn', winding, (on) => { hud.spin.hidden = !on; });
  put('spin', winding ? Math.round((game.spin / game.maxSpin) * 100) : 0, (p) => { hud.spinDot.style.transform = `translateX(${p}%)`; });
  put('breeze', game.playing ? game.alley.wind : 0, (w) => {
    hud.breeze.hidden = !w;
    const n = Math.max(1, Math.round(Math.abs(w) * 4) - 1); // one arrow, two, then three
    hud.breeze.textContent = w > 0 ? `Breeze ${'›'.repeat(n)}` : `${'‹'.repeat(n)} Breeze`;
  });
  put('goal', game.practice || !game.playing ? '' : game.over ? 'open' : game.bonusReady && game.ballsLeft > 1 ? 'won' : game.ballsLeft > 1 ? 'todo' : '', (g) => {
    hud.goal.hidden = !g;
    hud.goal.className = `goal ${g}`;
    hud.goal.textContent = g === 'open' ? 'Bonus hole open!' : g === 'won' ? '★ Bonus unlocked' : `Beat ${RULES.BONUS_OVER} for the bonus`;
  });
  put('fire', game.onFire && game.playing, (on) => { hud.fire.hidden = !on; });
  put('hint', hintText(), (t) => { hud.hint.hidden = !t; hud.hint.textContent = t; });
  if (shownScore !== game.score) {
    // count up rather than jump
    shownScore += Math.max(1, Math.ceil((game.score - shownScore) * 0.18));
    if (shownScore > game.score) shownScore = game.score;
    hud.score.textContent = fmt(shownScore);
  }
}
function drawPips() {
  $('pips').innerHTML = Array.from({ length: RULES.BALLS }, (_, i) => `<i class="${i < game.results.length ? 'used' : i === game.results.length ? 'now' : ''}"></i>`).join('');
  $('pips').setAttribute('aria-label', `${game.ballsLeft} balls left`);
}
const pv = new THREE.Vector3();
function popup(e) {
  pv.set(e.x, e.z + 130, -e.y).project(camera);
  const el = document.createElement('div');
  el.className = `pop${e.points >= 100 || e.total >= 100 ? ' big' : e.points ? '' : ' miss'}`;
  el.textContent = e.points ? fmt(e.total) : e.blocked ? 'Blocked' : 'Gutter';
  if (e.mult > 1 && e.points) {
    const s = document.createElement('small');
    s.textContent = `${e.points} × ${e.mult}`;
    el.appendChild(s);
  }
  el.style.left = `${Math.min(84, Math.max(16, (pv.x + 1) * 50))}%`;
  el.style.top = `${Math.min(70, Math.max(24, (1 - pv.y) * 50))}%`;
  hud.pops.appendChild(el);
  setTimeout(() => el.remove(), 1250);
}

// ---------------------------------------------------------------- events
function handleEvents() {
  for (const e of game.events) {
    view.onEvent(e);
    rig.onEvent(e);
    audio.onEvent(e);
    switch (e.type) {
      case 'chargeTick': rumble(0.08 + e.power * 0.2, 0, 30); break;
      case 'swing': rumble(0.2, 0.3, 120); break;
      case 'land': rumble(0.2, 0.25, 60); break;
      case 'ballBack': recentre(); break;
      case 'ballReady':
        recentre();
        drawPips();
        if (e.wind) hud.live.textContent = `Breeze blowing ${e.wind > 0 ? 'right' : 'left'}.`;
        else if (e.gate) hud.live.textContent = e.bonus ? 'Bonus hole open.' : 'There is a gate in the lane. Spin the ball round it.';
        // the band heats up for the last few balls, and all the way for the final one
        audio.setIntensity(e.lastBall || game.onFire ? 3 : e.ball > 6 ? 2 : 1);
        break;
      case 'score':
        popup(e);
        drawPips();
        if (e.points) {
          hud.score.classList.remove('bump');
          requestAnimationFrame(() => hud.score.classList.add('bump'));
          rumble(Math.min(1, 0.3 + e.points / 200), Math.min(1, e.points / 110), Math.min(700, 90 + e.points * 2));
        }
        hud.live.textContent = `${e.points ? `${e.total} points` : e.blocked ? 'Blocked by the gate' : 'Gutter ball'}. Score ${game.score}. ${game.ballsLeft} balls left.`;
        break;
      case 'fireOn': audio.setIntensity(3); break;
      case 'gameOver':
        audio.setIntensity(0);
        if (!game.practice) {
          settings.jar += e.tickets;
          settings.games += 1;
          saveSettings();
        }
        setTimeout(showGameOver, 1500);
        break;
      default: break;
    }
  }
  game.events.length = 0;
  for (const m of game.msgs) view.scoreboard.push(m);
  game.msgs.length = 0;
}

// ---------------------------------------------------------------- loop
const dmdInfo = { score: 0, left: '', right: '', center: '' };
const rolling = { mode: 'none', x: 265, vx: 0, vy: 0 }; // the ball as the pinball audio engine expects it
const balls = [rolling];
let last = performance.now(), acc = 0, timeScale = 1, rafId = 0, leaving = false;

function frame(now) {
  if (leaving) { rafId = 0; return; }
  rafId = requestAnimationFrame(frame);
  const realDt = Math.min(0.1, (now - last) / 1000);
  countFps((now - last) / 1000);
  last = now;
  pollPad(now);
  if (!view || paused) {
    if (view) post.render(view.scene, camera);
    return;
  }
  advance(realDt);
  post.render(view.scene, camera);
}

/** Everything a frame does except drawing it. */
function advance(realDt) {
  input.axis = pad.axis || (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  input.hold = keys.hold || pointer.hold || pad.hold;
  if (input.axis) pointer.aim = null; // the keys take over until the pointer moves again
  if (game.phase !== 'aim') pointer.aim = null; // it was used the moment the wind-up began
  if (input.axis) pointer.spin = null;
  input.aim = pointer.aim;
  input.spin = pointer.spin;
  acc += realDt * timeScale;
  let simDt = 0;
  while (acc >= PHYS.DT) {
    game.step(PHYS.DT, input);
    acc -= PHYS.DT;
    simDt += PHYS.DT;
  }
  handleEvents();

  view.update(game, simDt, realDt, acc / PHYS.DT, realDt * timeScale);
  // slow motion eases in and out: time never changes speed in one go
  const pace = Math.min(game.pace, rig.update(realDt, game, view.at));
  timeScale += (pace - timeScale) * (1 - Math.exp(-(pace < timeScale ? 11 : 5) * realDt));
  dmdInfo.score = game.score;
  dmdInfo.left = game.playing ? `BALL ${game.ballNo}/${RULES.BALLS}` : game.phase === 'gameover' ? 'GAME OVER' : 'PRESS PLAY';
  dmdInfo.right = game.onFire ? 'FIRE 2X' : game.practice ? 'PRACTICE' : '';
  dmdInfo.center = game.hot && !game.onFire ? `HOT ${game.hot}` : '';
  view.scoreboard.update(realDt, dmdInfo);

  const b = game.alley.ball;
  rolling.mode = b && b.mode === 'free' && b.on !== 'air' ? 'free' : 'none';
  if (b) {
    rolling.x = 265 + b.x;
    rolling.vx = b.vx * 0.7;
    rolling.vy = b.vy * 0.7;
  }
  audio.update(balls, timeScale);
  syncHud();
}

function stopLoop() {
  leaving = true;
  cancelAnimationFrame(rafId);
  rafId = 0;
  clearInterval(ticketTimer);
}
registerPageCleanup(() => {
  stopLoop();
  menuNav.destroy();
  audio.close();
  try { post?.dispose(); view?.dispose(); } catch { /* going away anyway */ }
  post = view = null;
  if (renderer) disposeWebGLRenderer(renderer);
  renderer = null;
});
// the 3D scene is gone after leaving, so a page restored by the Back button starts afresh
window.addEventListener('pageshow', (e) => { if (e.persisted && leaving) location.reload(); });

// ---------------------------------------------------------------- boot
audio.setMuted(settings.muted);
audio.setTheme(THEME);
syncMute();
syncGfx();
renderMenu();
$('playBtn').disabled = true;
$('playBtn').textContent = 'Setting up the pier…';
resize();
rig.cut();
// build after first paint so opening the page never stalls
requestAnimationFrame(() => setTimeout(() => {
  if (leaving) return;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: device === 'low', powerPreference: 'high-performance', stencil: false });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); togglePause(true); });
    canvas.addEventListener('webglcontextrestored', applyTier);
    post = new PostFX(renderer, device);
    post.params.strength = 0.55;
    post.params.vignette = 0.75;
    view = new AlleyView(renderer, THEME, device, characterFor(settings.who));
    applyTier();
    $('playBtn').disabled = false;
    $('playBtn').textContent = 'Play';
    menuNav.refresh(true);
    last = performance.now();
    holdFps();
    rafId = requestAnimationFrame(frame);
    setTimeout(warmCast, 600);
  } catch (err) {
    console.error('Skeeball WebGL init failed:', err);
    $('playBtn').textContent = '3D graphics unavailable';
  }
}, 0));

// ?debug: lets test scripts play without waiting for real time (skips ahead, then draws once)
if (params.has('debug')) {
  window.__skee = {
    game, rig, audio, keys, advance, stop: () => { leaving = true; }, get timeScale() { return timeScale; }, get view() { return view; }, get fps() { return fps; },
    fast(seconds, hold, aimDeg, spin = null) {
      if (aimDeg !== undefined) game.angle = (aimDeg * Math.PI) / 180;
      leaving = true; // stops the page's own clock
      for (let t = 0; t < seconds - 1e-9; t += PHYS.DT) {
        game.step(PHYS.DT, { axis: 0, aim: null, spin, hold });
        if (game.events.length || game.msgs.length) handleEvents();
        view.update(game, PHYS.DT, PHYS.DT);
        rig.update(PHYS.DT, game, view.at);
      }
      syncHud();
      post.render(view.scene, camera);
    },
  };
}
