// Open Roadster: input (keyboard, touch, controllers), the game loop, menus and HUD.
// Physics lives in sim.js, drawing in render.js, challenges in missions.js, numbers in tuning.js.

import { createWorld } from './world.js';
import { createSim, step, resetCar, recoverCar, rebuildWorld, setPlayers, addPoints } from './sim.js';
import { createView } from './render.js';
import { createAudio } from './audio.js';
import { TIERS, createAuto, startLevels } from './quality.js';
import { setFragmentLevel } from './fracture.js';
import { TUNING as T, mph } from './tuning.js';
import { createMissions, updateMissions, cancelChallenge, saveData, CHALLENGES } from './missions.js';
import { createGamepadMenuNav, isDualSenseId } from '../../shared/gamepad-nav.js';
import { registerPageCleanup } from '../../shared/page-nav.js';
import { applyVersionPills } from '../../shared/version.js';

applyVersionPills();
import { createPartySession } from './party-session.js';
import { normalizeRoomCode } from './party.js';

const $ = (id) => document.getElementById(id);
const STORE = 'openRoadster.v1';
const settings = Object.assign({ gfx: 'auto', muted: false, infiniteFuel: false, best: 0, players: 1, missions: {}, tuning: {} }, load());
function load() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } }
function save() { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* private mode */ } }

// tuning overrides from the Tune panel (only known numeric keys)
const DEFAULTS = { ...T };
for (const [k, v] of Object.entries(settings.tuning || {})) if (k in T && typeof v === 'number') T[k] = v;

// ---------------------------------------------------------------- setup
const world = createWorld(7);
const sim = createSim(world, Date.now() & 0xffff, settings.players === 2 ? 2 : 1);
sim.infiniteFuel = settings.infiniteFuel;
const missions = createMissions(world, settings.missions);

const ua = navigator.userAgent;
const { start: autoStart, ceiling: autoCeiling } = startLevels(ua);
const lowDevice = autoStart === 0;
const phone = matchMedia('(pointer: coarse)').matches;
// Defer heavy WebGL scene creation until after first paint so navigating here never freezes the
// previous page (e.g. Steam Deck Gaming Mode Firefox) and the ‹ Hub link stays usable if WebGL fails.
let realView = null;
const noop = () => {};
const view = {
  setLocalCount: (n) => realView?.setLocalCount(n),
  setCarColor: (i, hex) => realView?.setCarColor(i, hex),
  update: (dt, opts) => realView?.update(dt, opts),
  resize: (w, h, pr) => realView?.resize(w, h, pr),
  setDrawDistance: (far) => realView?.setDrawDistance(far),
  setScheme: (dark) => realView?.setScheme(dark),
  setQuality: (q) => realView?.setQuality(q),
  snapCamera: () => realView?.snapCamera(),
  resetBlocks: () => realView?.resetBlocks(),
  burst: (...a) => realView?.burst(...a),
  collapseDust: (id) => realView?.collapseDust(id),
  setPadMedal: (i, m) => realView?.setPadMedal(i, m),
  setBeacon: (id) => realView?.setBeacon(id),
  hideCollectible: (id) => realView?.hideCollectible(id),
  balloonColor: (i) => (realView ? realView.balloonColor(i) : 0xe53935),
  showAllCollectibles: () => realView?.showAllCollectibles(),
  shake: (a, p) => realView?.shake(a, p),
  toggleCamera: (p) => realView?.toggleCamera(p),
  get far() { return realView ? realView.far : 700; },
  get renderer() { return realView ? realView.renderer : null; },
  get scene() { return realView ? realView.scene : null; },
  noop,
};
const audio = createAudio();
audio.setMuted(settings.muted);

let state = 'menu'; // 'menu' | 'play' | 'pause' | 'tune'
let party = null; // the online party (created below, once the menus are wired)
// cars driven on this device: in an online party only the first; the rest are the other players'
const nLocal = () => (party && party.playing ? 1 : sim.cars.length);
let auto = createAuto(autoStart, autoCeiling);
let tier = settings.gfx === 'auto' ? auto.tier : TIERS.findIndex((t) => t.id === settings.gfx);
if (tier < 0) tier = autoStart;

function applyTier() {
  const t = TIERS[tier];
  view.setDrawDistance(t.far);
  view.setQuality(t);
  setFragmentLevel(sim.frags, t.pieces);
  resize();
  syncGfx();
}
function resize() {
  const pr = Math.min(window.devicePixelRatio || 1, TIERS[tier].pixelRatio);
  view.resize(window.innerWidth, window.innerHeight, pr);
}
window.addEventListener('resize', resize);

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
darkQuery.addEventListener('change', (e) => view.setScheme(e.matches));

const MEDAL_ICON = { gold: '🥇', silver: '🥈', bronze: '🥉' };

// ---------------------------------------------------------------- menus
function showMenu() {
  state = 'menu';
  cancelChallenge(missions);
  view.setBeacon(-1);
  document.body.classList.remove('playing');
  $('menu').hidden = false;
  syncPlayers();
  $('pauseMenu').hidden = true;
  $('tuneMenu').hidden = true;
  $('best').textContent = settings.best;
  fillProgress();
  menuNav.refresh(true);
}
function startGame() {
  if (!realView) return;
  audio.unlock();
  $('menu').hidden = true;
  $('pauseMenu').hidden = true;
  $('tuneMenu').hidden = true;
  document.body.classList.add('playing');
  if (state === 'menu') {
    setPlayers(sim, settings.players);
    for (let i = 0; i < sim.cars.length; i++) resetCar(sim, i);
    view.snapCamera();
    syncPlayers();
    toast(phone ? 'Hold JET to fly · BOOST to go fast' : sim.cars.length > 1 ? 'Glowing rings start challenges!' : 'SPACE to fly · SHIFT to boost', 3);
  }
  state = 'play';
  suppressPadUntilRelease = true;
  menuNav.refresh();
}
/** An online party has started: drive the one car this device has (party-session.js placed it). */
function enterParty() {
  cancelChallenge(missions);
  view.setBeacon(-1);
  showMission(false);
  state = 'pause'; // so startGame keeps the cars as they are
  view.snapCamera();
  startGame();
  syncPlayers();
}
function leftParty(message) {
  showMenu();
  if (message) toast(message, 3);
}
function pause(on = state === 'play') {
  if (on && state === 'play') {
    state = 'pause';
    keepBest();
    fillStats();
    $('quitChallengeBtn').hidden = !missions.active;
    // in an online party the city is shared: no rebuilding it; leaving ends your part in it
    $('rebuildBtn').hidden = $('quitBtn').hidden = !!party?.playing;
    $('leavePartyBtn').hidden = !party?.playing;
    $('pauseMenu').hidden = false;
    document.body.classList.remove('playing');
    menuNav.refresh(true);
  } else if (!on && (state === 'pause' || state === 'tune')) {
    startGame();
  }
}
function fillStats() {
  const s = sim.stats;
  $('stScore').textContent = sim.score;
  $('stP1').textContent = sim.cars[0].score;
  $('stP2').textContent = nLocal() > 1 ? sim.cars[1].score : 0;
  $('stP1Row').hidden = $('stP2Row').hidden = nLocal() < 2;
  $('stSmashed').textContent = s.smashed;
  $('stWrecked').textContent = s.wrecked;
  $('stDown').textContent = s.buildingsDown;
  $('stPopped').textContent = s.popped;
  $('stTop').textContent = `${Math.round(mph(s.topSpeed))} mph`;
  $('stAir').textContent = `${s.bestAir.toFixed(1)} s`;
  fillProgress();
}
/** Medals won and stars found, on the title screen and the pause menu. */
function fillProgress() {
  const html = world.pads.map((p) => {
    const d = CHALLENGES[p.challenge];
    const m = missions.medals[p.challenge];
    return `<li><span class="medal">${m ? MEDAL_ICON[m] : '○'}</span> <b>${d.title}</b> <span>${d.goal} in ${d.secs}s</span></li>`;
  }).join('');
  for (const el of document.querySelectorAll('.medal-list')) el.innerHTML = html;
  for (const el of document.querySelectorAll('.stars-found')) el.textContent = `${missions.found.size} / ${world.collectibles.length}`;
}
function keepBest() {
  if (sim.score > settings.best) { settings.best = sim.score; save(); }
}
function saveMissions() {
  settings.missions = saveData(missions);
  save();
}

$('playBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', () => pause(false));
$('pauseBtn').addEventListener('click', () => (state === 'play' ? pause(true) : state === 'pause' || state === 'tune' ? pause(false) : null));
$('recoverBtn').addEventListener('click', () => { for (let i = 0; i < nLocal(); i++) recoverCar(sim, i); pause(false); });
$('spawnBtn').addEventListener('click', () => {
  for (let i = 0; i < nLocal(); i++) resetCar(sim, i);
  view.snapCamera();
  pause(false);
});
$('rebuildBtn').addEventListener('click', () => {
  cancelChallenge(missions);
  view.setBeacon(-1);
  rebuildWorld(sim);
  view.resetBlocks();
  sim.score = 0;
  Object.assign(sim.stats, { smashed: 0, wrecked: 0, buildingsDown: 0, topSpeed: 0, bestAir: 0, popped: 0 });
  for (let i = 0; i < sim.cars.length; i++) { resetCar(sim, i); sim.cars[i].score = 0; }
  view.snapCamera();
  pause(false);
});
$('quitChallengeBtn').addEventListener('click', () => { cancelChallenge(missions); view.setBeacon(-1); pause(false); });
$('quitBtn').addEventListener('click', () => { keepBest(); showMenu(); });
$('leavePartyBtn').addEventListener('click', () => { keepBest(); party.end('You left the party.'); });
$('camBtn').addEventListener('click', () => { for (let i = 0; i < nLocal(); i++) view.toggleCamera(i); });
$('muteBtn').addEventListener('click', toggleMute);
function toggleMute() {
  settings.muted = !settings.muted;
  audio.setMuted(settings.muted);
  $('muteBtn').textContent = settings.muted ? '🔇' : '🔊';
  save();
}
$('muteBtn').textContent = settings.muted ? '🔇' : '🔊';

for (const box of document.querySelectorAll('.fuel-opt')) {
  box.checked = settings.infiniteFuel;
  box.addEventListener('change', () => {
    settings.infiniteFuel = box.checked;
    sim.infiniteFuel = box.checked;
    for (const b of document.querySelectorAll('.fuel-opt')) b.checked = box.checked;
    save();
  });
}

// 1 or 2 players (chosen on the title screen)
function syncPlayers() {
  for (const b of document.querySelectorAll('.players-opt button')) b.setAttribute('aria-pressed', String(Number(b.dataset.players) === settings.players));
  document.body.classList.toggle('two', state !== 'menu' ? nLocal() > 1 : settings.players === 2);
}
for (const b of document.querySelectorAll('.players-opt button')) {
  b.addEventListener('click', () => {
    settings.players = Number(b.dataset.players) === 2 ? 2 : 1;
    save();
    syncPlayers();
  });
}

// graphics choice
function syncGfx() {
  for (const b of document.querySelectorAll('.gfx-opt button')) b.setAttribute('aria-pressed', String(b.dataset.gfx === settings.gfx));
  const now = settings.gfx === 'auto' ? `Auto is using ${TIERS[tier].label}` : '';
  for (const el of document.querySelectorAll('.gfx-now')) el.textContent = now;
}
for (const b of document.querySelectorAll('.gfx-opt button')) {
  b.addEventListener('click', () => {
    settings.gfx = b.dataset.gfx;
    save();
    if (settings.gfx === 'auto') { auto = createAuto(autoStart, autoCeiling); tier = auto.tier; }
    else tier = TIERS.findIndex((t) => t.id === settings.gfx);
    applyTier();
  });
}

// ---------------------------------------------------------------- tuning panel (Pause → Tune)
// Sliders over the main TUNING numbers. Changes apply at once and are saved on this device.
const TUNE = [
  ['Top speed', 'topSpeed', 30, 80, 1, (v) => `${Math.round(mph(v))} mph`],
  ['Acceleration', 'accel', 6, 32, 1],
  ['Booster push', 'boostAccel', 15, 70, 1],
  ['Booster top speed', 'boostTopSpeed', 60, 170, 1, (v) => `${Math.round(mph(v))} mph`],
  ['Jet lift', 'jetAccel', 22, 55, 1],
  ['Gravity', 'gravity', 8, 32, 1],
  ['Grip (lower = driftier)', 'grip', 2, 20, 0.5],
  ['Steering', 'yawRate', 1.2, 3.6, 0.1],
  ['Ramp jumps', 'rampLaunch', 1, 2, 0.05],
  ['Fuel use', 'jetDrain', 4, 40, 1],
  ['Smash slow-down', 'breakDrag', 0.2, 1.2, 0.05],
  ['Buildings fall when ground floor is below', 'collapseRatio', 0.15, 0.85, 0.05, (v) => `${Math.round(v * 100)}%`],
  ['Roof smash landing speed', 'poundSpeed', 6, 30, 1],
];
const tuneRows = [];
for (const [label, key, min, max, stepV, fmt = (v) => String(Math.round(v * 100) / 100)] of TUNE) {
  const row = document.createElement('label');
  row.className = 'tune-row';
  row.innerHTML = `<span class="tune-name"></span><input type="range"><output></output>`;
  row.querySelector('.tune-name').textContent = label;
  const input = row.querySelector('input');
  const out = row.querySelector('output');
  Object.assign(input, { min, max, step: stepV });
  const show = () => { input.value = T[key]; out.textContent = fmt(T[key]); row.classList.toggle('changed', T[key] !== DEFAULTS[key]); };
  input.addEventListener('input', () => {
    T[key] = Number(input.value);
    if (T[key] === DEFAULTS[key]) delete settings.tuning[key]; else settings.tuning[key] = T[key];
    save();
    show();
  });
  tuneRows.push(show);
  $('tuneList').appendChild(row);
}
$('tuneBtn').addEventListener('click', () => {
  state = 'tune';
  for (const show of tuneRows) show();
  $('pauseMenu').hidden = true;
  $('tuneMenu').hidden = false;
  menuNav.refresh(true);
});
$('tuneResetBtn').addEventListener('click', () => {
  for (const [, key] of TUNE) T[key] = DEFAULTS[key];
  settings.tuning = {};
  save();
  for (const show of tuneRows) show();
});
$('tuneDoneBtn').addEventListener('click', () => {
  state = 'pause';
  $('tuneMenu').hidden = true;
  $('pauseMenu').hidden = false;
  menuNav.refresh(true);
});

// ---------------------------------------------------------------- toast messages
let toastAnim = null;
function toast(text, secs = 1.6) {
  const el = $('toast');
  el.textContent = text;
  if (toastAnim) toastAnim.cancel();
  toastAnim = el.animate(
    [
      { opacity: 0, transform: 'translateX(-50%) scale(0.7)' },
      { opacity: 1, transform: 'translateX(-50%) scale(1.08)', offset: 0.12 },
      { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.8 },
      { opacity: 0, transform: 'translateX(-50%) scale(1)' },
    ],
    { duration: secs * 1000, easing: 'ease-out' },
  );
}
const who = (p) => (nLocal() > 1 && p >= 0 ? `P${p + 1} ` : '');

// ---------------------------------------------------------------- keyboard
// One player: WASD or arrows. Two players: player 1 WASD + Space/Shift, player 2 arrows + / and .
const keys = new Set();
const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Slash', 'Period', 'Comma']);
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (state === 'play' && GAME_KEYS.has(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  audio.unlock();
  const two = nLocal() > 1;
  const typing = e.target instanceof HTMLInputElement;
  if (e.code === 'KeyF' && !typing) toggleFullscreen();
  else if (!$('party').hidden) {
    // the party screen: Escape closes the join form (the lobby has its own Leave button)
    if (e.code === 'Escape' && !party.active) party.close();
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state === 'play') pause(true); else if (state === 'pause' || state === 'tune') pause(false);
  } else if (e.code === 'KeyM') toggleMute();
  else if (state === 'play') {
    if (e.code === 'KeyC') view.toggleCamera(0);
    if (e.code === 'KeyR') recoverCar(sim, 0);
    if (two && (e.code === 'Enter' || e.code === 'NumpadEnter')) recoverCar(sim, 1);
    if (two && e.code === 'Quote') view.toggleCamera(1);
  } else if (state === 'menu' && (e.code === 'Enter' || e.code === 'Space') && document.activeElement === document.body) {
    e.preventDefault();
    startGame();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); if (state === 'play') pause(true); } });

// ---------------------------------------------------------------- touch (one set of controls per player)
const touch = [0, 1].map(() => ({ left: false, right: false, gas: false, brake: false, jet: false, boost: false }));
for (const b of document.querySelectorAll('.touch button')) {
  const k = b.dataset.k;
  const t = touch[Number(b.closest('.touch').dataset.p) || 0];
  const on = (e) => { e.preventDefault(); audio.unlock(); t[k] = true; b.classList.add('on'); };
  const off = () => { t[k] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', on);
  b.addEventListener('pointerup', off);
  b.addEventListener('pointercancel', off);
  b.addEventListener('pointerleave', off);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------------------------------------------------------------- controllers
// One player: whichever controller is used. Two players: the first controller drives player 1,
// the second player 2 (with one controller, player 2 uses the keyboard arrows).
let padSig = '';
let suppressPadUntilRelease = false;
const padIn = [0, 1].map(() => ({ steer: 0, throttle: 0, brake: 0, jet: false, boost: false, handbrake: false, prev: [] }));
const padList = [];

const menuNav = createGamepadMenuNav({
  autoPoll: false,
  isActive: () => state !== 'play',
  getItems: () => {
    const hud = Array.from(document.querySelectorAll('.hud a.hub, #camBtn, #muteBtn, #fullBtn')).filter((b) => !b.hidden);
    if (!$('party').hidden) return Array.from($('party').querySelectorAll('input, button')).filter((b) => !b.disabled && !b.closest('[hidden]'));
    if (!$('menu').hidden) return [...hud, ...$('menu').querySelectorAll('.players-opt button'), $('playBtn'), $('hostBtn'), $('joinMenuBtn'), ...$('menu').querySelectorAll('.gfx-opt button'), $('fuelOptLabel')];
    if (!$('pauseMenu').hidden) return [...hud, ...Array.from($('pauseMenu').querySelectorAll('.pause-actions button, .gfx-opt button')).filter((b) => !b.hidden), $('fuelOptLabel2')];
    if (!$('tuneMenu').hidden) return [$('tuneDoneBtn'), $('tuneResetBtn')];
    return [];
  },
  getInitialItem: () => (!$('party').hidden ? ($('partyLobby').hidden ? $('partyCodeInput') : $('partyReady')) : !$('menu').hidden ? $('playBtn') : !$('tuneMenu').hidden ? $('tuneDoneBtn') : $('resumeBtn')),
  wrapRow: true,
  wrapColumn: true,
  onBack: () => {
    if (!$('party').hidden) { if (!party.active) party.close(); }
    else if (state === 'pause') pause(false);
    else if (state === 'tune') $('tuneDoneBtn').click();
  },
  onStart: () => {
    if (!$('party').hidden) return;
    if (state === 'menu') startGame(); else if (state === 'pause' || state === 'tune') pause(false);
  },
});

function clearPad(p) { Object.assign(p, { steer: 0, throttle: 0, brake: 0, jet: false, boost: false, handbrake: false }); }

function pollPad(now) {
  // nothing to read until the browser reports a controller
  if (!menuNav.hasGamepad() && !padSig) return;
  const all = navigator.getGamepads ? navigator.getGamepads() : [];
  padList.length = 0;
  for (const g of all) if (g && g.connected) padList.push(g);
  const sig = padList.map((g) => g.id).join('|');
  if (sig !== padSig) {
    padSig = sig;
    $('padBadge').hidden = !padList.length;
    $('padBadge').textContent = (padList.some((g) => isDualSenseId(g.id)) ? '🎮 PS5' : '🎮') + (padList.length > 1 ? ` ×${padList.length}` : '');
  }
  menuNav.step(now);
  const two = nLocal() > 1;
  for (let i = 0; i < 2; i++) {
    const p = padIn[i];
    // one player: any controller drives; two players: controller i drives player i
    const g = two ? padList[i] : (i === 0 ? activePad() : null);
    if (!g || state !== 'play') {
      if (g) for (let b = 0; b < 17; b++) p.prev[b] = pressed(g, b);
      clearPad(p);
      continue;
    }
    readPad(g, p, i);
  }
}
function activePad() {
  for (const g of padList) if (g.buttons.some((b) => b.pressed) || g.axes.some((a) => Math.abs(a) > 0.3)) { lastPad = g.index; return g; }
  return padList.find((g) => g.index === lastPad) || padList[0] || null;
}
let lastPad = -1;
const value = (g, i) => (g.buttons[i] ? g.buttons[i].value || (g.buttons[i].pressed ? 1 : 0) : 0);
const pressed = (g, i) => value(g, i) > 0.3;

function readPad(g, p, player) {
  const b = (i) => pressed(g, i);
  const edge = (i) => b(i) && !p.prev[i];
  const sx = g.axes[0] || 0;
  p.steer = Math.abs(sx) > 0.15 ? sx : 0;
  if (b(14)) p.steer = -1;
  if (b(15)) p.steer = 1;
  p.throttle = Math.max(value(g, 7), b(12) ? 1 : 0);
  p.brake = Math.max(value(g, 6), b(13) ? 1 : 0);
  if (suppressPadUntilRelease) {
    // the button that started/resumed the game shouldn't also fire the jets
    if (!padList.some((q) => pressed(q, 0) || pressed(q, 9))) suppressPadUntilRelease = false;
    p.jet = false;
  } else p.jet = b(0);
  p.boost = b(2) || b(5);
  p.handbrake = b(1) || b(4);
  if (edge(3)) recoverCar(sim, player);
  if (edge(11) || edge(8)) view.toggleCamera(player);
  if (edge(9)) pause(true);
  for (let i = 0; i < 17; i++) p.prev[i] = b(i);
}

function rumble(weak, strong, ms, player = -1) {
  if (!padSig) return;
  padList.forEach((g, i) => {
    if (player >= 0 && nLocal() > 1 && i !== player) return;
    if (g.vibrationActuator && g.vibrationActuator.playEffect) {
      g.vibrationActuator.playEffect('dual-rumble', { duration: ms, weakMagnitude: weak, strongMagnitude: strong }).catch(() => {});
    }
  });
}

// ---------------------------------------------------------------- input → controls
const inputs = [0, 1].map(() => ({ throttle: 0, brake: 0, steer: 0, jet: false, boost: false, handbrake: false }));
const k = (...codes) => codes.some((c) => keys.has(c));
const KEYMAP = {
  solo: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], jet: ['Space', 'KeyJ'], boost: ['ShiftLeft', 'ShiftRight', 'KeyB'], drift: ['KeyX'] },
  p1: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], jet: ['Space'], boost: ['ShiftLeft', 'KeyQ'], drift: ['KeyX'] },
  p2: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], jet: ['Slash', 'ShiftRight', 'Numpad0'], boost: ['Period', 'NumpadDecimal'], drift: ['Comma'] },
};
function gatherInput() {
  const two = nLocal() > 1;
  for (let i = 0; i < nLocal(); i++) {
    const m = two ? (i === 0 ? KEYMAP.p1 : KEYMAP.p2) : KEYMAP.solo;
    const t = touch[i];
    const p = padIn[i];
    const inp = inputs[i];
    inp.throttle = Math.max(k(...m.up) || t.gas ? 1 : 0, p.throttle);
    inp.brake = Math.max(k(...m.down) || t.brake ? 1 : 0, p.brake);
    inp.steer = p.steer || (k(...m.right) || t.right ? 1 : 0) - (k(...m.left) || t.left ? 1 : 0);
    inp.jet = k(...m.jet) || t.jet || p.jet;
    inp.boost = k(...m.boost) || t.boost || p.boost;
    inp.handbrake = k(...m.drift) || p.handbrake;
  }
  return inputs;
}

// ---------------------------------------------------------------- what happened this frame
function handleEvents() {
  let smashPower = 0, smashPlayer = -1;
  for (const e of sim.events) {
    if (e.type === 'smash') {
      // chips, shards and dust come from render.js as each piece breaks away
      if (e.power > smashPower) { smashPower = e.power; smashPlayer = e.player; }
    } else if (e.type === 'bump' && e.power > 3) {
      audio.crash(e.power * 0.5);
      view.shake(Math.min(0.3, e.power * 0.02), e.player);
    } else if (e.type === 'wreck') {
      audio.crash(e.power, true);
      view.burst(e.x, e.y + 0.5, e.z, 14, 0xffc870, 8);
      if (e.byPlayer) { view.shake(0.6, e.player); rumble(0.6, 0.9, 250, e.player); toast(`${who(e.player)}+${e.points} CAR WRECKED!`); }
    } else if (e.type === 'collapse' && e.remote) {
      // another player brought it down: the dust and the rumble of it, their points
      audio.crash(18, true);
      view.collapseDust(e.building);
    } else if (e.type === 'collapse') {
      party?.feat('Building down!', e.points);
      audio.crash(30, true);
      view.shake(1.2);
      view.collapseDust(e.building);
      rumble(1, 1, 600);
      toast(`${who(e.player)}+${e.points} BUILDING DOWN!`, 2);
    } else if (e.type === 'air') {
      toast(`${who(e.player)}+${e.points} BIG AIR ${e.power.toFixed(1)}s`);
      if (e.power >= 3) party?.feat(`Big air ${e.power.toFixed(1)}s`, e.points);
    }
    else if (e.type === 'land') { view.shake(Math.min(0.5, e.power * 0.02), e.player); audio.crash(e.power * 0.3); rumble(0.3, 0.5, 120, e.player); }
    else if (e.type === 'pop') {
      audio.crash(8);
      audio.chime([660, 990]);
      view.burst(e.x, e.y, e.z, 40, view.balloonColor(e.balloon), 12);
      toast(`${who(e.player)}+${e.points} BALLOON POP!`);
      party?.feat('Balloon pop!', e.points);
    }
  }
  if (smashPower) {
    audio.crash(smashPower);
    view.shake(Math.min(0.45, 0.08 + smashPower * 0.008), smashPlayer);
    rumble(0.4, 0.6, 90, smashPlayer);
  }
  sim.events.length = 0;

  // challenges and collectibles
  for (const e of updateMissions(missions, sim, T.dt * stepsThisFrame)) {
    if (e.type === 'collect') {
      sim.actor = e.player;
      addPoints(sim, e.points);
      view.hideCollectible(e.id);
      const c = world.collectibles[e.id];
      view.burst(c.x, c.y, c.z, 24, 0xffd23f, 6);
      audio.chime([988, 1319, 1760]);
      toast(`${who(e.player)}★ ${e.found} / ${e.total}  +${e.points}`);
      party?.feat(`★ Star ${e.found}/${e.total}`, e.points);
      saveMissions();
    } else if (e.type === 'start') {
      view.setBeacon(e.building);
      audio.chime([523, 659, 784]);
      toast(`${e.def.title.toUpperCase()}!`, 2.2);
      showMission(true);
    } else if (e.type === 'complete') {
      view.setBeacon(-1);
      sim.actor = party?.playing ? 0 : -1; // a party scores each driver; at home it's the team's
      addPoints(sim, e.points);
      view.setPadMedal(missions.world.pads.findIndex((p) => p.challenge === e.id), missions.medals[e.id]);
      audio.chime([523, 659, 784, 1047]);
      rumble(0.5, 0.5, 300);
      toast(`${MEDAL_ICON[e.medal]} ${e.medal.toUpperCase()}! +${e.points}${e.newBest ? '  NEW BEST' : ''}`, 3);
      party?.feat(`${MEDAL_ICON[e.medal]} ${e.def.title}`, e.points);
      saveMissions();
      showMission(false);
    } else if (e.type === 'fail') {
      view.setBeacon(-1);
      audio.chime([392, 330, 262]);
      toast(`TIME'S UP · ${e.progress} / ${e.target}`, 2.5);
      showMission(false);
    }
  }
}

// ---------------------------------------------------------------- HUD (10× a second, writes only)
const hud = {
  score: $('score'), mission: $('mission'), mTitle: $('mTitle'), mGoal: $('mGoal'), mTime: $('mTime'), mProg: $('mProg'), stars: $('starCount'),
  last: 0, shownScore: -1, shownStars: -1, missionText: '',
  players: [0, 1].map((i) => ({
    speed: $(`speed${i}`), fuelBar: $(`fuelBar${i}`), label: $(`fuelLabel${i}`), score: $(`pscore${i}`),
    shownSpeed: -1, shownScore: -1, locked: null, fuel: -1,
  })),
};
function showMission(on) { hud.mission.hidden = !on; hud.missionText = ''; }

function updateHud(now) {
  if (now - hud.last < 100) return;
  hud.last = now;
  if (sim.score !== hud.shownScore) { hud.shownScore = sim.score; hud.score.textContent = sim.score; }
  if (missions.found.size !== hud.shownStars) { hud.shownStars = missions.found.size; hud.stars.textContent = `★ ${missions.found.size}/${world.collectibles.length}`; }
  party?.updateBoard();
  for (let i = 0; i < nLocal(); i++) {
    const c = sim.cars[i];
    const h = hud.players[i];
    const s = Math.round(mph(c.speed));
    if (s !== h.shownSpeed) { h.shownSpeed = s; h.speed.textContent = s; }
    if (c.score !== h.shownScore) { h.shownScore = c.score; h.score.textContent = c.score; }
    const f = Math.round((c.fuel / T.fuelMax) * 100);
    if (f !== h.fuel) { h.fuel = f; h.fuelBar.style.transform = `scaleX(${(f / 100).toFixed(2)})`; }
    if (h.locked !== c.fuelLock) {
      h.locked = c.fuelLock;
      h.fuelBar.classList.toggle('locked', h.locked);
      h.label.textContent = h.locked ? 'RECHARGING' : 'JETS';
    }
  }
  // a challenge underway, or the one you're driving towards
  const a = missions.active;
  let text;
  if (a) {
    text = `${a.def.title}|${a.def.goal}|${Math.ceil(Math.max(0, a.left))}s|${Math.min(a.progress, a.def.target)} / ${a.def.target}`;
  } else {
    const near = nearestPad();
    text = near ? `${CHALLENGES[near.challenge].title}|Drive into the ring: ${CHALLENGES[near.challenge].goal.toLowerCase()} in ${CHALLENGES[near.challenge].secs}s||${missions.medals[near.challenge] ? MEDAL_ICON[missions.medals[near.challenge]] : ''}` : '';
  }
  if (text !== hud.missionText) {
    hud.missionText = text;
    hud.mission.hidden = !text;
    hud.mission.classList.toggle('active', !!a);
    if (text) {
      const [t1, t2, t3, t4] = text.split('|');
      hud.mTitle.textContent = t1; hud.mGoal.textContent = t2; hud.mTime.textContent = t3; hud.mProg.textContent = t4;
    }
  }
}
function nearestPad() {
  let best = null, bestD = 40;
  for (const p of world.pads) {
    for (let i = 0; i < nLocal(); i++) {
      const c = sim.cars[i];
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bestD) { bestD = d; best = p; }
    }
  }
  return best;
}

// ---------------------------------------------------------------- the loop
let last = performance.now();
let acc = 0;
let stepsThisFrame = 0;
let fpsT = 0, fpsN = 0;
const mix = { speed: 0, jet: 0, boost: 0, throttle: 0, grounded: false }; // loudest car, for the engine sound
let frameRafId = 0;
let leaving = false;
function stopLoop() {
  leaving = true;
  if (frameRafId) {
    cancelAnimationFrame(frameRafId);
    frameRafId = 0;
  }
  keepBest();
}
function teardownPage() {
  stopLoop();
  menuNav.destroy();
  audio.close();
  if (party && typeof party.leave === 'function') {
    try { party.leave(); } catch { /* ignore */ }
  }
  if (realView && typeof realView.dispose === 'function') {
    try { realView.dispose(); } catch { /* ignore */ }
    realView = null;
  }
}
function frame(now) {
  if (leaving) { frameRafId = 0; return; }
  frameRafId = requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  pollPad(now);
  if (state === 'play') {
    gatherInput();
    acc += dt;
    let n = 0;
    while (acc >= T.dt && n < 12) { step(sim, inputs); acc -= T.dt; n += 1; }
    if (n === 12) acc = 0;
    stepsThisFrame = n;
    party?.tick(dt, now);
    handleEvents();
    updateHud(now);
  } else {
    acc = 0;
    // a paused party still keeps up with the others (their cars move, their breaks arrive)
    if (party?.playing) party.tick(dt, now);
    sim.events.length = 0;
  }
  view.update(dt, { menu: state === 'menu' });
  mix.speed = mix.jet = mix.boost = mix.throttle = 0;
  mix.grounded = false;
  for (let i = 0; i < nLocal(); i++) {
    const c = sim.cars[i];
    mix.speed = Math.max(mix.speed, c.speed); mix.jet = Math.max(mix.jet, c.jet); mix.boost = Math.max(mix.boost, c.boost);
    mix.throttle = Math.max(mix.throttle, inputs[i].throttle);
    mix.grounded = mix.grounded || c.grounded;
  }
  audio.update(mix, state === 'play');

  // frame rate, once a second: shown next to the Graphics choice, and Auto adapts to it
  if (realView) {
    fpsT += dt;
    fpsN += 1;
    if (fpsT >= 1) {
      const fps = fpsN / fpsT;
      fpsT = 0;
      fpsN = 0;
      if (state !== 'play') for (const el of document.querySelectorAll('.gfx-fps')) el.textContent = `${Math.round(fps)} fps`;
      if (settings.gfx === 'auto' && auto.sample(fps)) { tier = auto.tier; applyTier(); }
    }
  }
}

// ---------------------------------------------------------------- full screen
const fsDoc = document;
const fsOn = () => !!(fsDoc.fullscreenElement || fsDoc.webkitFullscreenElement);
function toggleFullscreen() {
  const root = document.documentElement;
  try {
    if (fsOn()) (fsDoc.exitFullscreen || fsDoc.webkitExitFullscreen).call(fsDoc);
    else {
      const req = root.requestFullscreen || root.webkitRequestFullscreen;
      const p = req && req.call(root, { navigationUI: 'hide' });
      if (p && p.catch) p.catch(() => {});
    }
  } catch { /* not allowed here */ }
}
// (iPhone Safari has no full screen for pages: Add to Home Screen does it instead, so no button)
$('fullBtn').hidden = !(fsDoc.fullscreenEnabled || fsDoc.webkitFullscreenEnabled);
$('fullBtn').addEventListener('click', toggleFullscreen);
const syncFull = () => $('fullBtn').setAttribute('aria-pressed', String(fsOn()));
document.addEventListener('fullscreenchange', syncFull);
document.addEventListener('webkitfullscreenchange', syncFull);

// ---------------------------------------------------------------- online party
party = createPartySession({ sim, view, settings, save, toast, onPlay: enterParty, onExit: leftParty });
$('hostBtn').addEventListener('click', () => { audio.unlock(); party.host(); menuNav.refresh(true); });
$('joinMenuBtn').addEventListener('click', () => { audio.unlock(); party.openChooser(); menuNav.refresh(true); });
// opened from a lobby's QR code: straight into that party
const invited = normalizeRoomCode(new URLSearchParams(location.search).get('room'));
if (invited.length === 4) {
  // (take the code out of the address, so reloading later doesn't rejoin a party that's over)
  const url = new URL(location.href);
  url.searchParams.delete('room');
  history.replaceState(null, '', url);
  party.join(invited);
}

syncPlayers();
syncGfx();
showMenu();
$('playBtn').disabled = true;
$('playBtn').textContent = 'Loading 3D city…';
frameRafId = requestAnimationFrame(frame);
registerPageCleanup(teardownPage);
window.addEventListener('pageshow', (e) => {
  if (e && e.persisted && leaving) {
    leaving = false;
    last = performance.now();
    if (!frameRafId) frameRafId = requestAnimationFrame(frame);
  }
});

// for debugging in the console and automated checks
window.__roadster = { sim, world, view, settings, missions, party, start: startGame, pause, setPlayerCount: (n) => { settings.players = n; syncPlayers(); } };

// Build the WebGL view after the title screen paints so navigation never stalls on slow/quirky GPUs.
requestAnimationFrame(() => setTimeout(() => {
  if (leaving) return;
  try {
    realView = createView($('view'), world, sim, {
      antialias: !lowDevice,
      onContextLost: () => {
        if (state === 'play') pause(true);
        toast('Graphics paused — restoring…', 3);
      },
      onContextRestored: () => {
        applyTier();
        view.setScheme(darkQuery.matches);
      },
    });
    for (const id of missions.found) realView.hideCollectible(id);
    world.pads.forEach((p, i) => realView.setPadMedal(i, missions.medals[p.challenge]));
    realView.setScheme(darkQuery.matches);
    applyTier();
    $('playBtn').disabled = false;
    $('playBtn').textContent = 'Drive!';
    menuNav.refresh(true);
    last = performance.now();
  } catch (err) {
    console.error('Open Roadster WebGL init failed:', err);
    $('playBtn').disabled = true;
    $('playBtn').textContent = '3D graphics unavailable';
    toast('3D graphics could not start here — tap ‹ Hub to go back', 5);
    menuNav.refresh(true);
  }
}, 0));
