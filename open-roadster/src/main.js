// Open Roadster: input (keyboard, touch, controller), the game loop, menus and HUD.
// Physics lives in sim.js, drawing in render.js, numbers to tune in tuning.js.

import { createWorld } from './world.js';
import { createSim, step, resetCar, recoverCar, rebuildWorld } from './sim.js';
import { createView } from './render.js';
import { createAudio } from './audio.js';
import { TIERS, createAuto } from './quality.js';
import { TUNING as T, mph } from './tuning.js';
import { createGamepadMenuNav, isDualSenseId, selectActiveGamepad } from '../../shared/gamepad-nav.js';

const $ = (id) => document.getElementById(id);
const STORE = 'openRoadster.v1';
const settings = Object.assign({ gfx: 'auto', muted: false, infiniteFuel: false, best: 0 }, load());
function load() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } }
function save() { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* private mode */ } }

// ---------------------------------------------------------------- setup
const world = createWorld(7);
const sim = createSim(world, Date.now() & 0xffff);
sim.infiniteFuel = settings.infiniteFuel;

const ua = navigator.userAgent;
const lowDevice = /Silk|KF[A-Z]{2,4}\b|Android [4-7]\./.test(ua) || (navigator.hardwareConcurrency || 8) <= 4;
const phone = matchMedia('(pointer: coarse)').matches;
const autoStart = lowDevice ? 0 : 1;
const autoCeiling = lowDevice ? 1 : 2;
const view = createView($('view'), world, sim, { antialias: !lowDevice });
const audio = createAudio();
audio.setMuted(settings.muted);

let state = 'menu'; // 'menu' | 'play' | 'pause'
let auto = createAuto(autoStart, autoCeiling);
let tier = settings.gfx === 'auto' ? auto.tier : TIERS.findIndex((t) => t.id === settings.gfx);
if (tier < 0) tier = autoStart;

function applyTier() {
  const t = TIERS[tier];
  view.setDrawDistance(t.far);
  resize();
  syncGfx();
}
function resize() {
  const pr = Math.min(window.devicePixelRatio || 1, TIERS[tier].pixelRatio);
  view.resize(window.innerWidth, window.innerHeight, pr);
}
window.addEventListener('resize', resize);

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
view.setScheme(darkQuery.matches);
darkQuery.addEventListener('change', (e) => view.setScheme(e.matches));

// ---------------------------------------------------------------- menus
function showMenu() {
  state = 'menu';
  document.body.classList.remove('playing');
  $('menu').hidden = false;
  $('pauseMenu').hidden = true;
  $('best').textContent = settings.best;
  menuNav.refresh(true);
}
function startGame() {
  audio.unlock();
  $('menu').hidden = true;
  $('pauseMenu').hidden = true;
  document.body.classList.add('playing');
  if (state === 'menu') {
    resetCar(sim);
    view.snapCamera();
    toast(phone ? 'Hold JET to fly · BOOST to go fast' : 'SPACE to fly · SHIFT to boost', 3);
  }
  state = 'play';
  suppressPadUntilRelease = true;
  menuNav.refresh();
}
function pause(on = state === 'play') {
  if (on && state === 'play') {
    state = 'pause';
    keepBest();
    fillStats();
    $('pauseMenu').hidden = false;
    document.body.classList.remove('playing');
    menuNav.refresh(true);
  } else if (!on && state === 'pause') {
    startGame();
  }
}
function fillStats() {
  const s = sim.stats;
  $('stScore').textContent = sim.score;
  $('stSmashed').textContent = s.smashed;
  $('stWrecked').textContent = s.wrecked;
  $('stDown').textContent = s.buildingsDown;
  $('stTop').textContent = `${Math.round(mph(s.topSpeed))} mph`;
  $('stAir').textContent = `${s.bestAir.toFixed(1)} s`;
}
function keepBest() {
  if (sim.score > settings.best) { settings.best = sim.score; save(); }
}

$('playBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', () => pause(false));
$('pauseBtn').addEventListener('click', () => (state === 'play' ? pause(true) : state === 'pause' ? pause(false) : null));
$('recoverBtn').addEventListener('click', () => { recoverCar(sim); pause(false); });
$('spawnBtn').addEventListener('click', () => { resetCar(sim); view.snapCamera(); pause(false); });
$('rebuildBtn').addEventListener('click', () => {
  rebuildWorld(sim);
  view.resetBlocks();
  sim.score = 0;
  Object.assign(sim.stats, { smashed: 0, wrecked: 0, buildingsDown: 0, topSpeed: 0, bestAir: 0 });
  resetCar(sim);
  view.snapCamera();
  pause(false);
});
$('quitBtn').addEventListener('click', () => { keepBest(); showMenu(); });
$('camBtn').addEventListener('click', () => view.toggleCamera());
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

// ---------------------------------------------------------------- keyboard
const keys = new Set();
const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (state === 'play' && GAME_KEYS.has(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  audio.unlock();
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state === 'play') pause(true); else if (state === 'pause') pause(false);
  } else if (e.code === 'KeyM') toggleMute();
  else if (state === 'play') {
    if (e.code === 'KeyC') view.toggleCamera();
    if (e.code === 'KeyR') recoverCar(sim);
  } else if (state === 'menu' && (e.code === 'Enter' || e.code === 'Space') && document.activeElement === document.body) {
    e.preventDefault();
    startGame();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); if (state === 'play') pause(true); } });

// ---------------------------------------------------------------- touch
const touch = { left: false, right: false, gas: false, brake: false, jet: false, boost: false };
for (const b of document.querySelectorAll('#touch button')) {
  const k = b.dataset.k;
  const on = (e) => { e.preventDefault(); audio.unlock(); touch[k] = true; b.classList.add('on'); };
  const off = () => { touch[k] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', on);
  b.addEventListener('pointerup', off);
  b.addEventListener('pointercancel', off);
  b.addEventListener('pointerleave', off);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------------------------------------------------------------- controller
let padName = '';
let preferredPad = null;
let suppressPadUntilRelease = false;
const pad = { steer: 0, throttle: 0, brake: 0, jet: false, boost: false, handbrake: false, prev: [] };

const menuNav = createGamepadMenuNav({
  autoPoll: false,
  isActive: () => state !== 'play',
  getItems: () => {
    const hud = Array.from(document.querySelectorAll('.hud a.hub, #camBtn, #muteBtn'));
    if (!$('menu').hidden) return [...hud, $('playBtn'), ...$('menu').querySelectorAll('.gfx-opt button'), $('fuelOptLabel')];
    if (!$('pauseMenu').hidden) return [...hud, ...$('pauseMenu').querySelectorAll('.pause-actions button, .gfx-opt button'), $('fuelOptLabel2')];
    return [];
  },
  getInitialItem: () => (!$('menu').hidden ? $('playBtn') : $('resumeBtn')),
  wrapRow: true,
  wrapColumn: true,
  onBack: () => { if (state === 'pause') pause(false); },
  onStart: () => { if (state === 'menu') startGame(); else if (state === 'pause') pause(false); },
});

function pollPad(now) {
  // nothing to read until the browser reports a controller
  if (!menuNav.hasGamepad() && !padName) return;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const p = selectActiveGamepad(pads, preferredPad);
  if (!p) {
    if (padName) { padName = ''; $('padBadge').hidden = true; }
    preferredPad = null;
    Object.assign(pad, { steer: 0, throttle: 0, brake: 0, jet: false, boost: false, handbrake: false });
    menuNav.step(now);
    return;
  }
  preferredPad = p.index;
  if (padName !== p.id) {
    padName = p.id;
    $('padBadge').hidden = false;
    $('padBadge').textContent = isDualSenseId(p.id) ? '🎮 PS5' : '🎮';
  }
  const val = (i) => (p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0);
  const b = (i) => val(i) > 0.3;
  menuNav.step(now);
  if (state !== 'play') {
    for (let i = 0; i < 17; i++) pad.prev[i] = b(i);
    Object.assign(pad, { steer: 0, throttle: 0, brake: 0, jet: false, boost: false, handbrake: false });
    return;
  }
  const edge = (i) => b(i) && !pad.prev[i];
  const sx = p.axes[0] || 0;
  pad.steer = Math.abs(sx) > 0.15 ? sx : 0;
  if (b(14)) pad.steer = -1;
  if (b(15)) pad.steer = 1;
  pad.throttle = Math.max(val(7), b(12) ? 1 : 0);
  pad.brake = Math.max(val(6), b(13) ? 1 : 0);
  if (suppressPadUntilRelease) {
    // the button that started/resumed the game shouldn't also fire the jets
    if (!b(0) && !b(9)) suppressPadUntilRelease = false;
    pad.jet = false;
  } else pad.jet = b(0);
  pad.boost = b(2) || b(5);
  pad.handbrake = b(1) || b(4);
  if (edge(3)) recoverCar(sim);
  if (edge(11) || edge(8)) view.toggleCamera();
  if (edge(9)) pause(true);
  for (let i = 0; i < 17; i++) pad.prev[i] = b(i);
}

function rumble(weak, strong, ms) {
  if (!padName) return;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of pads) {
    if (g && g.vibrationActuator && g.vibrationActuator.playEffect) {
      g.vibrationActuator.playEffect('dual-rumble', { duration: ms, weakMagnitude: weak, strongMagnitude: strong }).catch(() => {});
    }
  }
}

// ---------------------------------------------------------------- input → controls
const input = { throttle: 0, brake: 0, steer: 0, jet: false, boost: false, handbrake: false };
function gatherInput() {
  const k = (...codes) => codes.some((c) => keys.has(c));
  input.throttle = Math.max(k('KeyW', 'ArrowUp') || touch.gas ? 1 : 0, pad.throttle);
  input.brake = Math.max(k('KeyS', 'ArrowDown') || touch.brake ? 1 : 0, pad.brake);
  let steer = (k('KeyD', 'ArrowRight') || touch.right ? 1 : 0) - (k('KeyA', 'ArrowLeft') || touch.left ? 1 : 0);
  if (pad.steer) steer = pad.steer;
  input.steer = steer;
  input.jet = k('Space', 'KeyJ') || touch.jet || pad.jet;
  input.boost = k('ShiftLeft', 'ShiftRight', 'KeyB') || touch.boost || pad.boost;
  input.handbrake = k('KeyX') || pad.handbrake;
  return input;
}

// ---------------------------------------------------------------- what happened this frame
function handleEvents() {
  let smashPower = 0;
  for (const e of sim.events) {
    if (e.type === 'smash') smashPower = Math.max(smashPower, e.power);
    else if (e.type === 'bump' && e.power > 3) { audio.crash(e.power * 0.5); view.shake(Math.min(0.3, e.power * 0.02)); }
    else if (e.type === 'wreck') {
      audio.crash(e.power, true);
      if (e.byPlayer) { view.shake(0.6); rumble(0.6, 0.9, 250); toast(`+${e.points} CAR WRECKED!`); }
    } else if (e.type === 'collapse') {
      audio.crash(30, true);
      view.shake(1.2);
      rumble(1, 1, 600);
      toast(`+${e.points} BUILDING DOWN!`, 2);
    } else if (e.type === 'air') toast(`+${e.points} BIG AIR ${e.power.toFixed(1)}s`);
    else if (e.type === 'land') { view.shake(Math.min(0.5, e.power * 0.02)); audio.crash(e.power * 0.3); rumble(0.3, 0.5, 120); }
  }
  if (smashPower) {
    audio.crash(smashPower);
    view.shake(Math.min(0.45, 0.08 + smashPower * 0.008));
    rumble(0.4, 0.6, 90);
  }
  sim.events.length = 0;
}

// ---------------------------------------------------------------- HUD (10× a second, writes only)
const hud = { score: $('score'), speed: $('speed'), fuel: $('fuelBar'), fuelLabel: $('fuelLabel'), last: 0, shownScore: -1, shownSpeed: -1, locked: null };
function updateHud(now) {
  if (now - hud.last < 100) return;
  hud.last = now;
  if (sim.score !== hud.shownScore) { hud.shownScore = sim.score; hud.score.textContent = sim.score; }
  const s = Math.round(mph(sim.car.speed));
  if (s !== hud.shownSpeed) { hud.shownSpeed = s; hud.speed.textContent = s; }
  hud.fuel.style.transform = `scaleX(${(sim.car.fuel / T.fuelMax).toFixed(3)})`;
  if (hud.locked !== sim.car.fuelLock) {
    hud.locked = sim.car.fuelLock;
    hud.fuel.classList.toggle('locked', hud.locked);
    hud.fuelLabel.textContent = hud.locked ? 'RECHARGING' : 'JETS';
  }
}

// ---------------------------------------------------------------- the loop
let last = performance.now();
let acc = 0;
let fpsT = 0, fpsN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  pollPad(now);
  if (state === 'play') {
    gatherInput();
    acc += dt;
    let n = 0;
    while (acc >= T.dt && n < 12) { step(sim, input); acc -= T.dt; n += 1; }
    if (n === 12) acc = 0;
    handleEvents();
    updateHud(now);
  } else {
    acc = 0;
    sim.events.length = 0;
  }
  view.update(dt, { menu: state === 'menu' });
  audio.update(sim.car, state === 'play');

  // frame rate, once a second: shown next to the Graphics choice, and Auto adapts to it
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

applyTier();
showMenu();
requestAnimationFrame(frame);
window.addEventListener('pagehide', keepBest);

// for debugging in the console and automated checks
window.__roadster = { sim, world, view, settings, start: startGame, pause };
