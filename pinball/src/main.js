// App shell: wires the rules engine, renderer, camera director, audio and UI together.

import * as THREE from '../vendor/three.module.min.js';
import { Game, LEVELUP, MISSION_TIME, TILT } from './engine/game.js';
import { PHYS, ballInShooterLane } from './engine/physics.js';
import { TableView, toWorld } from './render/scene.js';
import { PostFX } from './render/post.js';
import { Director } from './render/director.js';
import { AudioEngine } from './audio/audio.js';
import { DMD } from './ui/dmd.js';
import { BonusTutorial } from './ui/tutorial.js';
import { THEMES, TABLE_ORDER } from './themes.js';
import { createLeaderboard, demoServer } from './leaderboard.js';
import { LEADERBOARD_DB } from './leaderboard-config.js';
import { createGamepadMenuNav, isDualSenseId, selectActiveGamepad } from '../../shared/gamepad-nav.js';
import { disposeWebGLRenderer, registerPageCleanup } from '../../shared/page-nav.js';
import { applyVersionPills } from '../../shared/version.js';

applyVersionPills();

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const STORE = 'birch-pinball-v2';

// ---------------------------------------------------------------- settings
const settings = Object.assign(
  { table: 'cyber', muted: false, cinema: true, quality: 'auto', gfx: 'auto', tutorial: true },
  JSON.parse(localStorage.getItem(`${STORE}-settings`) || '{}'),
);
// older saves kept a raw quality level; map it onto the new graphics choices
if (settings.quality !== 'auto' && settings.gfx === 'auto') {
  settings.gfx = { high: 'sharp', medium: 'balanced', low: 'smooth' }[settings.quality] || 'auto';
  settings.quality = 'auto';
}
if (params.get('t') && THEMES[params.get('t')]) settings.table = params.get('t');
const demo = params.get('demo');
if (demo === 'levelup' && !(params.get('t') && THEMES[params.get('t')])) settings.table = 'cyber';
const saveSettings = () => localStorage.setItem(`${STORE}-settings`, JSON.stringify(settings));

// ---------------------------------------------------------------- high scores
// Saved on this device, and shared with the family once connected (see leaderboard.js).
// ?lb=demo previews the shared board against a built-in fake database (passcode: demo).
const lbDemo = params.get('lb') === 'demo';
const lb = createLeaderboard({
  dbUrl: lbDemo ? 'https://demo.invalid' : LEADERBOARD_DB,
  boards: TABLE_ORDER,
  storage: localStorage,
  fetchFn: lbDemo ? demoServer({ boards: TABLE_ORDER }) : (...a) => fetch(...a),
  prefix: lbDemo ? `${STORE}-demo` : STORE,
});
const topScores = (id, n = 5) => lb.top(id, n);

function detectQuality() {
  const ua = navigator.userAgent;
  const fire = /Silk|KF[A-Z]{2,4}\b|Kindle/.test(ua);
  const mem = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  if (fire || mem <= 2 || cores <= 2) return 'low';
  const mobile = /iPhone|iPad|Android|Mobile/.test(ua) || (navigator.maxTouchPoints > 1 && /Mac/.test(ua));
  return mobile ? 'medium' : 'high';
}

// ---------------------------------------------------------------- graphics
// What the device can do (sets the starting point for Auto and the texture detail).
const device = detectQuality();
// Each tier trades pixels and glow for frames. dpr = render scale, levels = glow blur passes,
// samples = MSAA on the glow pass, tex = table artwork resolution (changing it rebuilds the table).
const TIERS = [
  { id: 'lite', dpr: 1, post: false, levels: 3, samples: 0 },
  { id: 'smooth', dpr: 1, post: true, levels: 3, samples: 0 },
  { id: 'balanced', dpr: 1.5, post: true, levels: 4, samples: 2 },
  { id: 'sharp', dpr: 2, post: true, levels: 5, samples: 4 },
];
const tierIndex = (id) => TIERS.findIndex((t) => t.id === id);
const GFX_LABEL = { auto: 'Auto', smooth: 'Smooth', balanced: 'Balanced', sharp: 'Sharp', lite: 'Lite' };
const forcedQ = params.get('q'); // ?q=high|medium|low for testing
const pickGfx = () => (forcedQ ? ({ high: 'sharp', medium: 'balanced', low: 'smooth' }[forcedQ] || 'auto') : settings.gfx);
// Auto starts a step below the device's best guess on laptops (they were struggling at full tilt),
// then climbs only if frames hold steady, and never past what the device class allows.
const autoStart = device === 'low' ? 0 : 2;
const autoCeiling = device === 'low' ? 1 : device === 'medium' ? 2 : 3;
const texFor = (gfx) => {
  if (device === 'low') return 'low';
  if (gfx === 'sharp') return 'high';
  if (gfx === 'smooth') return 'medium';
  return device; // auto + balanced: what the device class handles
};
let gfx = pickGfx();
let tier = gfx === 'auto' ? autoStart : tierIndex(gfx);
let texQuality = texFor(gfx);

const canvas = $('gl');
// Defer heavy WebGL renderer + scene creation until after first paint so navigating here never
// freezes the previous page (e.g. Steam Deck Gaming Mode Flatpak Firefox) and ‹ Hub stays live.
let renderer = null;
let dpr = 1;
const camera = new THREE.PerspectiveCamera(40, 1, 10, 20000);
const director = new Director(camera);
director.setEnabled(settings.cinema);
let post = null;
const audio = new AudioEngine();
const dmd = new DMD($('dmd'));

let game = null;
let view = null;

// Built tables are kept, so switching tables or restarting doesn't repaint the artwork and
// recompile every shader (that was a ~0.3-1 s freeze on each click).
const views = new Map();
const viewKey = (tableId) => `${tableId}:${texQuality}`;
function viewFor(g) {
  if (!renderer) return null;
  const key = viewKey(g.tableId);
  let v = views.get(key);
  if (!v) {
    v = new TableView(renderer, g, texQuality);
    views.set(key, v);
  }
  return v;
}
function dropViews(keep) {
  for (const [key, v] of views) {
    if (v !== keep) {
      v.dispose();
      views.delete(key);
    }
  }
}

// Build the other tables while the menu sits idle, and upload their textures and shaders
// up front, so the first click on each one is instant too.
let warmTimer = 0;
function warmTables() {
  clearTimeout(warmTimer);
  if (!renderer || device === 'low') return; // tablets: build on demand, keep memory down
  const todo = TABLE_ORDER.filter((id) => !views.has(viewKey(id)));
  if (!todo.length) return;
  warmTimer = setTimeout(() => {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1));
    idle(() => {
      if (!renderer || $('menu').hidden || !game) return; // only between games
      const id = todo[0];
      const v = viewFor(new Game(id, {}));
      if (!v) return;
      v.scene.traverse((o) => {
        const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        for (const m of ms) for (const k of ['map', 'emissiveMap', 'alphaMap']) if (m[k]) renderer.initTexture(m[k]);
      });
      const done = renderer.compileAsync ? renderer.compileAsync(v.scene, camera) : Promise.resolve();
      done.catch(() => {}).then(warmTables);
    }, { timeout: 2000 });
  }, 1200);
}

function newGame(tableId) {
  settings.table = tableId;
  saveSettings();
  game = new Game(tableId, { demo });
  if (renderer) {
    view = viewFor(game);
    view?.reset();
  }
  holdFps();
  const theme = game.theme;
  dmd.setColor(theme.colors.dmd);
  document.documentElement.style.setProperty('--accent', theme.colors.primary);
  document.documentElement.style.setProperty('--accent2', theme.colors.secondary);
  $('tableName').textContent = theme.short;
  audio.setTheme(theme);
  director.reset();
  dmd.clear();
  renderAttractScores();
}

function applyTier() {
  const t = TIERS[tier];
  dpr = Math.min(t.dpr, window.devicePixelRatio || 1);
  if (post) post.configure({ post: t.post, levels: t.levels, samples: t.samples });
  resize();
  syncGfx();
}

function resize() {
  dmd.resize();
  if (!renderer || !post) return;
  const stage = $('stage');
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  director.resize(w, h);
  if (peek) {
    peek.cam.aspect = w / h;
    peek.cam.updateProjectionMatrix();
    peek.d.resize(w, h);
  }
  post.setSize(Math.round(w * dpr), Math.round(h * dpr));
}
window.addEventListener('resize', resize);
if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);

// ---------------------------------------------------------------- input
const keys = { left: false, right: false, plunge: false };
const touch = { left: new Set(), right: new Set(), plunge: false };
const pad = { left: false, right: false, plunge: false, prev: {} };
let paused = false;

const KEYMAP = {
  ArrowLeft: 'left', KeyZ: 'left', ShiftLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', Slash: 'right', ShiftRight: 'right', KeyL: 'right',
  Space: 'plunge', ArrowDown: 'plunge', Enter: 'plunge', KeyS: 'plunge',
};

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  audio.unlock();
  if (tut.active) {
    if (e.code === 'Escape') tut.close(false);
    return;
  }
  const k = KEYMAP[e.code];
  if (k) {
    e.preventDefault();
    if (game.phase === 'attract' || game.phase === 'gameover') {
      if (k === 'plunge' && !e.repeat && !overlayOpen()) startGame();
      return;
    }
    keys[k] = true;
    return;
  }
  if (e.repeat) return;
  switch (e.code) {
    case 'ArrowUp': case 'KeyW': e.preventDefault(); doNudge(0); break;
    case 'KeyQ': doNudge(-1); break;
    case 'KeyE': doNudge(1); break;
    case 'KeyP': case 'Escape': togglePause(); break;
    case 'KeyM': toggleMute(); break;
    case 'KeyC': toggleCinema(); break;
    case 'KeyF': toggleFullscreen(); break;
    default: break;
  }
});
window.addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (k) keys[k] = false;
});
// Never leave a flipper held up by an input we missed the release of
// (app switch, notification, screenshot shortcut, a finger lifted off-screen).
function releaseAll() {
  keys.left = keys.right = keys.plunge = false;
  touch.left.clear();
  touch.right.clear();
  touch.plunge = false;
}
window.addEventListener('blur', releaseAll);
window.addEventListener('pagehide', releaseAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
window.addEventListener('keyup', (e) => { if (e.key === 'Meta') releaseAll(); });

// touch: left half / right half flip; the launch pad appears when a ball waits in the lane
const touchLayer = $('touch');
// Fingers are tracked with touch events, whose e.touches list is the ground truth of
// what is on the glass: any finger missing from it is released, even if its end event
// was lost (iOS can drop pointerup/pointercancel). Mouse/pen use pointer events.
const sideOf = (x) => {
  const r = touchLayer.getBoundingClientRect();
  return x - r.left < r.width / 2 ? touch.left : touch.right;
};
const canFlip = () => game && (game.phase === 'play' || game.phase === 'drained');
touchLayer.addEventListener('touchstart', (e) => {
  audio.unlock();
  e.preventDefault();
  if (!canFlip()) return;
  for (const t of e.changedTouches) sideOf(t.clientX).add(`t${t.identifier}`);
}, { passive: false });
function syncTouches(e) {
  const live = new Set([...e.touches].map((t) => `t${t.identifier}`));
  for (const set of [touch.left, touch.right]) {
    for (const id of set) if (id[0] === 't' && !live.has(id)) set.delete(id);
  }
}
for (const type of ['touchend', 'touchcancel']) window.addEventListener(type, syncTouches, { passive: true });
window.addEventListener('touchstart', syncTouches, { passive: true });
touchLayer.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;
  audio.unlock();
  if (!canFlip()) return;
  e.preventDefault();
  try { touchLayer.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  sideOf(e.clientX).add(e.pointerId);
});
const endTouch = (e) => { touch.left.delete(e.pointerId); touch.right.delete(e.pointerId); };
touchLayer.addEventListener('pointerup', endTouch);
touchLayer.addEventListener('pointercancel', endTouch);
touchLayer.addEventListener('lostpointercapture', endTouch);
touchLayer.addEventListener('contextmenu', (e) => e.preventDefault());

const launchBtn = $('launch');
launchBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  audio.unlock();
  try { launchBtn.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  touch.plunge = true;
});
const endLaunch = () => { touch.plunge = false; };
launchBtn.addEventListener('pointerup', endLaunch);
launchBtn.addEventListener('pointercancel', endLaunch);
launchBtn.addEventListener('lostpointercapture', endLaunch);
$('nudge').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); doNudge(0); });

function doNudge(dir) {
  if (!game || game.phase !== 'play' || paused) return;
  if (game.nudge(dir || (Math.random() < 0.5 ? -1 : 1))) rumble(0.5, 0.5, 120);
}
const nudgeBtn = $('nudge');
function syncNudgeBtn() {
  const t = game && game.tilt;
  nudgeBtn.classList.toggle('tilted', !!(t && t.tilted));
  nudgeBtn.classList.toggle('warn', !!(t && !t.tilted && t.meter > TILT.warn - 1));
  nudgeBtn.textContent = t && t.tilted ? 'TILT' : 'NUDGE';
}

// gamepad (PS5 DualSense / standard mapping)
let padName = '';
let preferredPadIdx = null;
let suppressPlungerUntilRelease = false;

function isMenuNavActive() {
  return overlayOpen() || !$('demoHint').hidden;
}

const menuNav = createGamepadMenuNav({
  autoPoll: false,
  isActive: () => isMenuNavActive(),
  getItems: () => {
    if (!$('familyDlg').hidden) {
      return Array.from(document.querySelectorAll('#familyDlg button'));
    }
    if (tut.active) {
      return Array.from(document.querySelectorAll('#tutorial .tut-row button'));
    }
    const hudItems = Array.from(document.querySelectorAll('.hud a.hub, #fsBtn, #cinemaBtn, #muteBtn'));
    if (!$('menu').hidden) {
      return [
        ...hudItems,
        ...Array.from($('tables').querySelectorAll('.table-card')),
        ...($('lbStatus').hidden ? [] : [$('lbBtn')]),
        ...Array.from(document.querySelectorAll('#menu .gfx-opt button')),
        $('playBtn'),
        $('tutOptLabel'),
      ];
    }
    if (!$('pauseMenu').hidden) {
      return [...hudItems, ...Array.from(document.querySelectorAll('#pauseMenu button'))];
    }
    if (!$('gameOver').hidden) {
      return [...hudItems, ...Array.from(document.querySelectorAll('#gameOver button'))];
    }
    if (!$('demoHint').hidden) {
      return [...hudItems, $('demoHint')];
    }
    return [];
  },
  getInitialItem: (items) => {
    if (!$('familyDlg').hidden) return $('famClose');
    if (tut.active) return document.querySelector('#tutorial .tut-next');
    if (!$('menu').hidden) return $('playBtn');
    if (!$('pauseMenu').hidden) return $('resumeBtn');
    if (!$('gameOver').hidden) return $('againBtn');
    if (!$('demoHint').hidden) return $('demoHint');
    return items[0] || null;
  },
  wrapRow: true,
  wrapColumn: true,
  onBack: () => {
    if (tut.active) {
      // ○ / B steps back through the tutorial, and leaves it from the first step
      if (tut.i > 0) tut.go(tut.i - 1);
      else tut.close(false);
      menuNav.refresh(true);
    } else if (!$('familyDlg').hidden) {
      $('familyDlg').hidden = true;
      menuNav.consumeCurrentButtons();
      menuNav.refresh(true);
    } else if (!$('pauseMenu').hidden) {
      suppressPlungerUntilRelease = true;
      togglePause(false);
    } else if (!$('gameOver').hidden) {
      $('gameOver').hidden = true;
      showMenu();
    }
  },
  onStart: () => {
    if (!$('familyDlg').hidden) {
      $('familyDlg').hidden = true;
      menuNav.consumeCurrentButtons();
      menuNav.refresh(true);
    } else if (tut.active) {
      // Options / Start skips straight to the game
      tut.close(true);
    } else if (!$('menu').hidden) {
      // same as pressing Play, so the bonus tutorial box is respected
      suppressPlungerUntilRelease = true;
      $('playBtn').click();
    } else if (!$('gameOver').hidden) {
      suppressPlungerUntilRelease = true;
      startGame();
    } else if (!$('pauseMenu').hidden) {
      suppressPlungerUntilRelease = true;
      togglePause(false);
    } else if (!$('demoHint').hidden) {
      $('demoHint').click();
    }
  },
  onShoulder: (dir) => {
    if ($('menu').hidden || !$('familyDlg').hidden) return;
    const idx = TABLE_ORDER.indexOf(game.tableId);
    const nextId = TABLE_ORDER[(idx + dir + TABLE_ORDER.length) % TABLE_ORDER.length];
    const card = $('tables').querySelector(`.table-card[data-id="${nextId}"]`);
    if (card) {
      card.click();
      const focused = menuNav.getFocusedElement();
      if (focused && focused.classList.contains('table-card')) {
        menuNav.focusElement(card);
      }
    }
  },
});

function pollPad(now = performance.now()) {
  // nothing to read until the browser reports a controller (one more pass after unplugging resets state)
  if (!menuNav.hasGamepad() && !padName) return null;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const p = selectActiveGamepad(pads, preferredPadIdx);
  if (!p) {
    if (padName) { padName = ''; $('padBadge').hidden = true; }
    preferredPadIdx = null;
    pad.left = pad.right = pad.plunge = false;
    menuNav.step(now);
    return null;
  }
  preferredPadIdx = p.index;
  if (padName !== p.id) {
    padName = p.id;
    $('padBadge').hidden = false;
    $('padBadge').textContent = isDualSenseId(p.id) ? '🎮 PS5' : '🎮';
  }
  const b = (i) => !!(p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.3));
  const rawPlunge = b(0) || b(13) || (p.axes[1] || 0) > 0.6;

  if (isMenuNavActive()) {
    pad.left = pad.right = pad.plunge = false;
    menuNav.step(now);
    for (const i of [0, 3, 9, 12]) pad.prev[i] = b(i);
    return p;
  }

  menuNav.step(now);
  pad.left = b(4) || b(6);
  pad.right = b(5) || b(7);
  if (suppressPlungerUntilRelease) {
    if (!rawPlunge) suppressPlungerUntilRelease = false;
    pad.plunge = false;
  } else {
    pad.plunge = rawPlunge;
  }
  const edge = (i) => b(i) && !pad.prev[i];
  if (edge(3) || edge(12)) { audio.unlock(); doNudge(0); }
  if (edge(9)) togglePause();
  if (edge(0) && (game.phase === 'attract' || game.phase === 'gameover') && !overlayOpen()) { audio.unlock(); startGame(); }
  for (const i of [0, 3, 9, 12]) pad.prev[i] = b(i);
  return p;
}
function rumble(weak, strong, ms) {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of pads) {
    if (g && g.vibrationActuator && g.vibrationActuator.playEffect) {
      g.vibrationActuator.playEffect('dual-rumble', { duration: ms, weakMagnitude: weak, strongMagnitude: strong }).catch(() => {});
    }
  }
}

// ---------------------------------------------------------------- graphics choice (menu + pause)
function syncGfx() {
  for (const b of document.querySelectorAll('.gfx-opt button')) {
    b.setAttribute('aria-pressed', String(b.dataset.gfx === gfx));
  }
  const now = gfx === 'auto' ? `Auto is using ${GFX_LABEL[TIERS[tier].id]}` : '';
  for (const el of document.querySelectorAll('.gfx-now')) el.textContent = now;
}
function syncFps() {
  if ($('menu').hidden && $('pauseMenu').hidden) return; // only shown in the menus
  const txt = fps ? `${Math.round(fps)} fps` : '';
  for (const el of document.querySelectorAll('.gfx-fps')) el.textContent = txt;
}
function setGfx(choice) {
  if (!GFX_LABEL[choice]) return;
  gfx = choice;
  settings.gfx = choice;
  saveSettings();
  const tex = texFor(choice);
  if (tex !== texQuality) {
    // artwork resolution changed: rebuild this table now, the rest lazily
    texQuality = tex;
    if (renderer && game) {
      view = viewFor(game);
      dropViews(view);
      warmTables();
    }
  }
  autoCap = autoCeiling;
  probe = null;
  slowSecs = 0;
  fastSecs = 0;
  tier = choice === 'auto' ? autoStart : tierIndex(choice);
  applyTier();
  holdFps();
}
for (const b of document.querySelectorAll('.gfx-opt button')) {
  b.addEventListener('click', () => setGfx(b.dataset.gfx));
}

// ---------------------------------------------------------------- UI buttons
function overlayOpen() {
  return !$('menu').hidden || !$('pauseMenu').hidden || !$('gameOver').hidden || !$('familyDlg').hidden || tut.active;
}
function toggleMute() {
  settings.muted = !settings.muted;
  audio.setMuted(settings.muted);
  $('muteBtn').textContent = settings.muted ? '🔇' : '🔊';
  $('muteBtn').setAttribute('aria-pressed', String(settings.muted));
  saveSettings();
}
function toggleCinema() {
  settings.cinema = !settings.cinema;
  director.setEnabled(settings.cinema);
  $('cinemaBtn').classList.toggle('off', !settings.cinema);
  $('cinemaBtn').setAttribute('aria-pressed', String(settings.cinema));
  flashToast(settings.cinema ? 'Cinematic camera ON' : 'Cinematic camera OFF');
  saveSettings();
}
function toggleFullscreen() {
  const d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else {
    const el = d.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) req.call(el, { navigationUI: 'hide' });
  }
}
function togglePause(force) {
  if (!game || (game.phase !== 'play' && game.phase !== 'drained')) return;
  paused = force ?? !paused;
  $('pauseMenu').hidden = !paused;
  if (paused) {
    audio.suspend();
    $('rules').innerHTML = rulesHtml(game.theme);
    menuNav.consumeCurrentButtons();
    menuNav.refresh(true);
  } else {
    suppressPlungerUntilRelease = true;
    menuNav.clearFocus();
    audio.resume();
  }
}
let toastT = 0;
function flashToast(t) {
  const el = $('toast');
  el.textContent = t;
  el.classList.add('show');
  toastT = 1.6;
}

$('muteBtn').addEventListener('click', toggleMute);
$('cinemaBtn').addEventListener('click', toggleCinema);
$('fsBtn').addEventListener('click', toggleFullscreen);
$('pauseBtn').addEventListener('click', () => togglePause());
$('resumeBtn').addEventListener('click', () => togglePause(false));
$('restartBtn').addEventListener('click', () => { togglePause(false); startGame(); });
$('menuBtn').addEventListener('click', () => { togglePause(false); showMenu(); });
$('againBtn').addEventListener('click', () => { $('gameOver').hidden = true; startGame(); });
$('tablesBtn').addEventListener('click', () => { $('gameOver').hidden = true; showMenu(); });
$('playBtn').addEventListener('click', () => {
  audio.unlock();
  if ($('tutOpt').checked && game.theme.levelUp) openTutorial();
  else startGame();
});
$('tutOpt').checked = !!settings.tutorial;
$('tutOpt').addEventListener('change', () => { settings.tutorial = $('tutOpt').checked; saveSettings(); });
if (!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)) $('fsBtn').hidden = true;
$('muteBtn').textContent = settings.muted ? '🔇' : '🔊';
$('cinemaBtn').classList.toggle('off', !settings.cinema);
audio.setMuted(settings.muted);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (game && game.phase === 'play' && !paused) togglePause(true);
    audio.suspend();
  } else {
    if (!paused) audio.resume();
    if (!$('menu').hidden) refreshScores();
  }
});

function rulesHtml(theme) {
  const m = theme.missions.map((x) => `<li><b>${x.name}</b> — ${x.desc}</li>`).join('');
  const keep = 'Every ball you have when it ends is fired back onto the reset table as a multiball.';
  const wiz = {
    wings: `<p><b>LEVEL UP:</b> finish all three missions, then shoot the ${theme.vault}. The grid transforms into a three-table mega machine: 50 seconds of 3× scoring with extra flippers and balls. ${keep}</p>`,
    broadside: `<p><b>BROADSIDE:</b> finish all three missions, then shoot the ${theme.vault}. An enemy ship surfaces beyond your table for 45 seconds. Every ramp you make fires your ball across onto her deck. Hit her galleon 5 times to sink her: each ship sunk raises your plunder multiplier (2× up to 5×) and a faster one sails in. She fires back too, and her cannonballs land on your table as extra balls. ${keep}</p>`,
    summit: `<p><b>THE SUMMIT:</b> finish all three missions, then shoot the ${theme.vault}. Your table sinks and a three-tier mountain rises in its place for 50 seconds, with flippers on every tier. Shoot the chairlift scoop to ride up a tier: scoring is 2× at base camp, 3× on the ridge and 4× at the top. Sink the summit hole for a jackpot that grows each time, and each summit brings another climber. ${keep}</p>`,
  }[theme.levelUp] || `<p><b>${theme.wizard}:</b> finish all three missions, then shoot the ${theme.vault} for 4-ball wizard multiball.</p>`;
  return `
    <p><b>Lock &amp; multiball:</b> make 2 ramps to light lock, open the ${theme.vault} (${theme.id === 'pirate' ? 'hit the ghost galleon 3×' : 'knock down the drop targets'}) and shoot it. Three locks start ${theme.multiball}. Jackpots on ramps and loop; then a super jackpot at the vault.</p>
    <p><b>Missions:</b> hit the 3 targets on the right to light a mission, then shoot the open ${theme.vault} to start it (a lit mission always starts before a lock). Each one has ${MISSION_TIME} seconds, and finished missions stay done between balls.</p>
    <ul>${m}</ul>
    ${wiz}
    <p><b>Lanes:</b> light all 3 top lanes to raise the bonus multiplier and relight the kickback. Flip to rotate the lit lanes. Hit the blinking lane off the plunger for a skill shot.</p>
    <p><b>Combos:</b> chain ramps and the loop within 4 seconds.</p>
    <p class="fine">Every ramp and the vault feed an inlane, and the camera only goes cinematic while the ball is safely on a rail or in the vault.</p>`;
}

// ---------------------------------------------------------------- menu / game flow
function buildMenu() {
  const grid = $('tables');
  grid.innerHTML = '';
  for (const id of TABLE_ORDER) {
    const t = THEMES[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'table-card';
    b.dataset.id = id;
    b.style.setProperty('--c1', t.colors.primary);
    b.style.setProperty('--c2', t.colors.secondary);
    const best = topScores(id)[0];
    b.innerHTML = `<span class="tc-name">${t.name}</span><span class="tc-tag">${t.tagline}</span>${t.levelUp ? `<span class="tc-badge">${t.wizard} mode</span>` : ''}<span class="tc-best">${best ? `Best ${fmt(best.score)} · ${best.name}` : 'No scores yet'}</span>`;
    b.setAttribute('aria-pressed', String(id === settings.table));
    b.addEventListener('click', () => {
      audio.unlock();
      if (id !== game.tableId) newGame(id);
      for (const c of grid.children) c.setAttribute('aria-pressed', String(c.dataset.id === id));
    });
    b.addEventListener('dblclick', () => startGame());
    grid.appendChild(b);
  }
}
function showMenu() {
  if (game.phase === 'play' || game.phase === 'drained') {
    game.phase = 'attract';
  }
  buildMenu();
  $('menu').hidden = false;
  audio.setIntensity(0);
  refreshScores();
  warmTables();
  menuNav.consumeCurrentButtons();
  menuNav.refresh(true);
}
function startGame() {
  if (!renderer || !view) return;
  audio.unlock();
  suppressPlungerUntilRelease = true;
  $('menu').hidden = true;
  $('gameOver').hidden = true;
  if (game.phase !== 'attract' && game.phase !== 'gameover') newGame(game.tableId);
  game.startGame();
  director.reset();
  dmd.clear();
  audio.startMusic();
  audio.setIntensity(1);
  paused = false;
  menuNav.clearFocus();
}
const scoreItems = (list, empty, mark) => (list.length
  ? list.map((s) => `<li${s.id === mark ? ' class="you"' : ''}><span>${escapeHtml(s.name)}</span><b>${fmt(s.score)}</b></li>`).join('')
  : `<li class="empty">${empty}</li>`);
function renderAttractScores() {
  $('menuScores').innerHTML = scoreItems(topScores(game.tableId), 'Be the first on the board');
  $('boardTitle').textContent = lb.connected ? `Family top 5 · ${THEMES[game.tableId].short}` : `Top scores on this device`;
  renderLbStatus();
}
function renderLbStatus() {
  const el = $('lbStatus');
  if (!lb.available) { el.hidden = true; return; }
  el.hidden = false;
  const msg = {
    local: 'Scores stay on this device.',
    synced: 'Family leaderboard · up to date',
    stale: 'Family leaderboard · syncing…',
    offline: 'Family leaderboard · offline, scores will upload later',
    error: 'Family leaderboard · couldn\u2019t reach it, will retry',
    'bad-passcode': 'Family board not found · join again',
  }[lb.status] || '';
  el.querySelector('span').textContent = msg;
  el.querySelector('button').textContent = lb.connected ? (lb.status === 'bad-passcode' ? 'Join again' : 'Settings') : 'Join family board';
}
let lastSync = 0;
function refreshScores(force = false) {
  renderAttractScores();
  if (!lb.connected || (!force && performance.now() - lastSync < 20000)) return Promise.resolve();
  lastSync = performance.now();
  return lb.sync().then(() => {
    renderAttractScores();
    buildMenuBests();
  });
}
function buildMenuBests() {
  for (const c of $('tables').children) {
    const best = topScores(c.dataset.id)[0];
    const el = c.querySelector('.tc-best');
    if (el) el.textContent = best ? `Best ${fmt(best.score)} · ${best.name}` : 'No scores yet';
  }
}

// family leaderboard dialog
function openFamily() {
  const dlg = $('familyDlg');
  $('famMsg').textContent = '';
  $('famPass').value = '';
  $('famNew').hidden = true;
  $('famJoin').hidden = lb.connected && lb.status !== 'bad-passcode';
  $('famJoined').hidden = !$('famJoin').hidden;
  if (lbDemo) $('famMsg').textContent = 'Preview mode: the passcode is "demo".';
  dlg.hidden = false;
  menuNav.consumeCurrentButtons();
  menuNav.refresh(true);
  if (!$('famJoin').hidden) setTimeout(() => $('famPass').focus(), 50);
}
$('lbBtn').addEventListener('click', openFamily);
$('famClose').addEventListener('click', () => {
  $('familyDlg').hidden = true;
  menuNav.consumeCurrentButtons();
  menuNav.refresh(true);
});
$('famLeave').addEventListener('click', () => {
  lb.disconnect();
  $('familyDlg').hidden = true;
  renderAttractScores();
  buildMenuBests();
  menuNav.consumeCurrentButtons();
  menuNav.refresh(true);
});
// A passcode no board uses yet is most likely a typo, so starting a new board takes a second,
// deliberate press (famNew).
async function joinFamily(create) {
  const pass = $('famPass').value.trim();
  if (!pass) return;
  $('famGo').disabled = true;
  $('famNew').disabled = true;
  $('famMsg').textContent = create ? 'Starting the family board…' : 'Checking…';
  const r = await lb.connect(pass, { create });
  $('famGo').disabled = false;
  $('famNew').disabled = false;
  const showNew = !r.ok && r.error === 'no-board';
  if ($('famNew').hidden !== !showNew) {
    $('famNew').hidden = !showNew;
    menuNav.refresh(true);
  }
  if (r.ok) {
    $('familyDlg').hidden = true;
    lastSync = performance.now();
    renderAttractScores();
    buildMenuBests();
    flashToast(create ? 'Started the family leaderboard' : 'Joined the family leaderboard');
    menuNav.consumeCurrentButtons();
    menuNav.refresh(true);
  } else {
    $('famMsg').textContent = {
      'no-board': 'No family board uses that passcode. Check it, or start a new board with it.',
      offline: 'Couldn\u2019t reach the leaderboard. Check the connection and try again.',
      'not-configured': 'The family leaderboard isn\u2019t switched on yet (its database rules need publishing).',
      'no-crypto': 'This browser can\u2019t join the family board.',
    }[r.error] || `Something went wrong (${r.error}).`;
  }
}
$('famForm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  joinFamily(false);
});
$('famNew').addEventListener('click', () => joinFamily(true));
$('famPass').addEventListener('input', () => {
  if ($('famNew').hidden) return;
  $('famNew').hidden = true;
  $('famMsg').textContent = '';
  menuNav.refresh(true);
});
const fmt = (n) => n.toLocaleString();
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function showGameOver() {
  const s = game.score;
  $('finalScore').textContent = fmt(s);
  const st = game.stats;
  $('finalStats').innerHTML = [
    ['Ramps', st.ramps], ['Loops', st.loops], ['Jackpots', st.jackpots], ['Missions', st.missions], ['Best combo', st.bestCombo], ['Level ups', st.levelUps || 0],
  ].filter(([k, v]) => v || k === 'Ramps').map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  const table = game.tableId;
  const qualifies = lb.qualifies(table, s);
  $('entry').hidden = !qualifies;
  $('entryLabel').textContent = lb.connected ? 'Family top 10! Your initials' : 'High score! Your initials';
  let mine = null;
  const renderBoard = () => {
    $('boardHead').textContent = lb.connected ? 'Family top 10' : 'Top 10 on this device';
    $('board').innerHTML = scoreItems(topScores(table, 10), '—', mine);
  };
  $('saveBtn').onclick = () => {
    if (mine) return;
    mine = lb.add(table, $('initials').value, s, { ramps: game.stats.ramps, jackpots: game.stats.jackpots, levelUps: game.stats.levelUps || 0 }).id;
    $('entry').hidden = true;
    renderBoard();
    if (lb.connected) {
      lastSync = performance.now();
      lb.sync().then(() => { renderBoard(); renderAttractScores(); });
    }
  };
  renderBoard();
  if (lb.connected) lb.sync().then(renderBoard);
  $('gameOver').hidden = false;
  menuNav.consumeCurrentButtons();
  menuNav.refresh(true);
  if (qualifies) setTimeout(() => $('initials').focus(), 50);
}

// ---------------------------------------------------------------- popups
const popLayer = $('pops');
const pv = new THREE.Vector3();
function popup(e) {
  if (popLayer.childElementCount > 7) return;
  toWorld(e.x, e.y, 40, pv).project(camera);
  if (pv.z > 1) return;
  const el = document.createElement('div');
  const big = e.points >= 100000;
  el.className = `pop${big ? ' big' : ''}`;
  el.textContent = e.label ? `${e.label} ${shortNum(e.points)}` : shortNum(e.points);
  el.style.left = `${((pv.x + 1) / 2) * 100}%`;
  el.style.top = `${((1 - pv.y) / 2) * 100}%`;
  popLayer.appendChild(el);
  setTimeout(() => el.remove(), 1100);
}
function shortNum(n) {
  if (n >= 1e6) return `${+(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(n);
}

// ---------------------------------------------------------------- bonus tutorial + sneak peek
const tut = new BonusTutorial({
  root: $('tutorial'),
  camera,
  game: () => game,
  onPeek: (on) => (on ? startPeek() : stopPeek()),
  onClose: (play) => {
    director.tutorial = false;
    // seen it once: don't show it automatically again (the box can be ticked any time)
    settings.tutorial = false;
    $('tutOpt').checked = false;
    saveSettings();
    if (play) startGame();
    else showMenu();
  },
});
function openTutorial() {
  $('menu').hidden = true;
  $('gameOver').hidden = true;
  if (game.phase !== 'attract') game.phase = 'attract';
  director.tutorial = true;
  tut.open();
  menuNav.consumeCurrentButtons();
  menuNav.refresh(true);
}

// The sneak peek runs a throwaway game straight into the bonus level and renders it
// (blurred, behind a "classified" stamp) instead of the real table.
let peek = null;
function startPeek() {
  stopPeek();
  const g = new Game(game.tableId, {});
  g.startGame();
  g.startLevelUp();
  const cam = new THREE.PerspectiveCamera(40, camera.aspect, 10, 20000);
  const d = new Director(cam);
  d.resize($('stage').clientWidth, $('stage').clientHeight);
  peek = { g, cam, d, v: new TableView(renderer, g, texQuality), t: 0, acc: 0 };
  director.tutorial = false;
  canvas.classList.add('peek');
}
function stopPeek() {
  if (!peek) return;
  peek.v.dispose();
  peek = null;
  canvas.classList.remove('peek');
  if (tut.active) director.tutorial = true;
}
function framePeek(realDt) {
  const p = peek;
  p.t += realDt;
  // loop the reveal: build, a few seconds of the bonus table, then start over
  if (p.t > p.g.levelUp?.style.build + 7 || !p.g.levelUp) { startPeek(); return; }
  p.acc += realDt;
  let simDt = 0;
  while (p.acc >= PHYS.DT) {
    p.g.setInput({ left: false, right: false, plunge: false });
    p.g.step(PHYS.DT);
    p.acc -= PHYS.DT;
    simDt += PHYS.DT;
  }
  for (const e of p.g.events) {
    p.v.onEvent(e);
    p.d.onEvent(e, p.g);
    if (e.type === 'levelUp') audio.onEvent(e);
  }
  p.g.events.length = 0;
  p.g.msgs.length = 0;
  const out = p.d.update(realDt, p.g);
  p.v.update(p.g, simDt, realDt);
  post.params.flash = out.flash;
  post.params.flashColor.copy(out.flashColor);
  post.params.aberration = out.aberration;
  setLetterbox(0, null);
  post.render(p.v.scene, p.cam);
}

// ---------------------------------------------------------------- main loop
let last = performance.now();
let acc = 0;
let timeScale = 1;
let fpsT = 0, fpsN = 0, fps = 0, slowSecs = 0, fastSecs = 0, holdSecs = 0;
let autoCap = autoCeiling; // Auto never climbs past a tier it has already failed to hold
let probe = null; // after Auto climbs a tier: { secs, sum } until the new tier proves itself
// Ignore the next couple of seconds (a table build or resolution change skews them).
function holdFps(secs = 2) {
  holdSecs = Math.max(holdSecs, secs);
  fpsT = 0;
  fpsN = 0;
}
function adaptAuto(f) {
  if (probe) {
    probe.secs += 1;
    probe.sum += f;
    if (probe.secs >= 4) {
      const ok = probe.sum / probe.secs >= 55;
      probe = null;
      if (!ok) {
        autoCap = tier - 1;
        tier -= 1;
        applyTier();
        holdFps();
      }
      return;
    }
  }
  slowSecs = f < 48 ? slowSecs + 1 : 0;
  fastSecs = f >= 57 ? fastSecs + 1 : 0;
  if (slowSecs >= 2 && tier > 0) {
    tier -= 1;
    autoCap = Math.min(autoCap, tier);
    probe = null;
  } else if (fastSecs >= 8 && tier < autoCap) {
    tier += 1;
    probe = { secs: 0, sum: 0 };
  } else return;
  slowSecs = 0;
  fastSecs = 0;
  applyTier();
  holdFps();
}
const rb = [];
let frameRafId = 0;
let leaving = false;

function stopLoop() {
  leaving = true;
  clearTimeout(warmTimer);
  if (frameRafId) {
    cancelAnimationFrame(frameRafId);
    frameRafId = 0;
  }
  releaseAll();
  audio.suspend();
}

function teardownPage() {
  stopLoop();
  stopPeek();
  menuNav.destroy();
  audio.close();
  if (post) {
    try { post.dispose(); } catch { /* ignore */ }
    post = null;
  }
  for (const v of views.values()) {
    try { v.dispose(); } catch { /* ignore */ }
  }
  views.clear();
  view = null;
  if (renderer) {
    disposeWebGLRenderer(renderer);
    renderer = null;
  }
}

function frame(now) {
  if (leaving) { frameRafId = 0; return; }
  frameRafId = requestAnimationFrame(frame);
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  pollPad(now);

  if (!paused && game) {
    const inLane = game.world.balls.some((b) => ballInShooterLane(game.world, b) && b.y < 90);
    const left = keys.left || touch.left.size > 0 || pad.left;
    const right = keys.right || touch.right.size > 0 || pad.right;
    const plunge = keys.plunge || touch.plunge || pad.plunge;
    game.setInput({ left, right, plunge });
    launchBtn.classList.toggle('show', inLane && game.phase === 'play' && !game.levelUp);
    syncNudgeBtn();

    // fixed-step simulation, dilated by the director's time scale
    acc += realDt * timeScale;
    let steps = 0;
    let simDt = 0;
    while (acc >= PHYS.DT && steps < 14) {
      game.step(PHYS.DT);
      acc -= PHYS.DT;
      simDt += PHYS.DT;
      steps += 1;
    }
    if (steps >= 14) acc = 0;
    handleEvents();

    const out = director.update(realDt, game);
    timeScale = out.timeScale;
    if (view) view.update(game, simDt, realDt);
    if (post) {
      post.params.flash = out.flash;
      post.params.flashColor.copy(out.flashColor);
      post.params.aberration = out.aberration;
      post.params.letterbox = 0;
    }
    setLetterbox(out.letterbox, out.caption);
    audio.update(game.renderBalls(rb), timeScale);
    updateHud(realDt);
  }
  if (renderer && post && view) {
    if (peek) framePeek(realDt);
    else post.render(view.scene, camera);
  }
  tut.update(realDt);

  if (toastT > 0) {
    toastT -= realDt;
    if (toastT <= 0) $('toast').classList.remove('show');
  }

  // frame rate, once a second: shown next to the Graphics choice, and Auto adapts to it
  if (renderer) {
    fpsT += (now - fpsLast) / 1000;
    fpsLast = now;
    fpsN += 1;
    if (fpsT >= 1) {
      fps = fpsN / fpsT;
      fpsT = 0;
      fpsN = 0;
      if (holdSecs > 0) holdSecs -= 1;
      else if (gfx === 'auto') adaptAuto(fps);
      syncFps();
    }
  } else {
    fpsLast = now;
  }
}
let fpsLast = performance.now();

function handleEvents() {
  for (const e of game.events) {
    if (view) view.onEvent(e);
    director.onEvent(e, game);
    audio.onEvent(e);
    switch (e.type) {
      case 'score':
        if (e.points >= 5000 || e.label) popup(e);
        break;
      case 'flip':
        if (e.up) rumble(0.15, 0, 40);
        break;
      case 'bumper': rumble(0.3, 0.2, 60); break;
      case 'sling': rumble(0.25, 0.1, 45); break;
      case 'kickback': rumble(0.4, 0.8, 120); break;
      case 'jackpot': case 'superJackpot': case 'missionComplete': rumble(0.6, 1, 260); break;
      case 'levelUp':
        if (e.phase === 'build') rumble(0.7, 1, 900);
        else if (e.phase === 'done') rumble(0.6, 0.9, 350);
        else if (e.phase === 'bonus' && window.innerHeight > window.innerWidth * 1.2) flashToast('Tip: turn sideways for the big view');
        break;
      case 'tilt': rumble(0.2, 1, 500); break;
      case 'multiballStart': audio.setIntensity(e.kind === 'wizard' ? 3 : 2); break;
      case 'multiballEnd': audio.setIntensity(1); break;
      case 'missionStart': audio.setIntensity(2); break;
      case 'missionComplete': case 'missionFail': if (!game.multiball) audio.setIntensity(1); break;
      case 'gameOver': audio.setIntensity(0); setTimeout(showGameOver, 1800); break;
      default: break;
    }
  }
  game.events.length = 0;
  for (const m of game.msgs) dmd.push(m);
  game.msgs.length = 0;
}

let lbCur = 0;
function setLetterbox(k, caption) {
  if (Math.abs(k - lbCur) > 0.003) {
    lbCur = k;
    document.documentElement.style.setProperty('--lb', k.toFixed(3));
  }
  const cap = $('caption');
  if (caption && caption.title) {
    if (cap.dataset.title !== caption.title) {
      cap.dataset.title = caption.title;
      $('capTitle').textContent = caption.title;
      $('capSub').textContent = caption.sub || '';
      cap.classList.remove('show');
      void cap.offsetWidth;
      cap.className = `caption show ${caption.kind || ''}`;
    }
  } else if (cap.dataset.title) {
    cap.dataset.title = '';
    cap.classList.remove('show');
  }
}

function updateHud(dt) {
  const g = game;
  let left = '', right = '', center = '';
  if (g.phase === 'play' || g.phase === 'drained') {
    left = `BALL ${g.ball}${g.extraBalls ? '+' : ''}`;
    right = g.bonusX > 1 ? `${g.bonusX}X` : '';
    if (g.levelUp && g.levelUp.phase === 'bonus') center = `${g.theme.wizard}  ${Math.ceil(g.levelUp.dur - g.levelUp.t)}`;
    else if (g.mission) center = `${g.mission.name} ${Math.ceil(g.mission.timer)}`;
    else if (g.multiball) center = 'MULTIBALL';
    else if (g.wizardLit) center = `${g.theme.wizard} LIT`;
    else if (g.missionLit) center = 'MISSION LIT';
    else if (g.theme.levelUp) {
      const n = g.missionsDone.filter(Boolean).length;
      if (n) center = `${g.theme.wizard} ${n}/3`;
    }
  } else {
    left = 'PRESS START';
    right = g.phase === 'gameover' ? 'GAME OVER' : 'FREE PLAY';
  }
  dmd.update(dt, { score: g.score, left, right, center });

  // LEVEL UP bonus clock
  const lu = g.levelUp;
  const clock = $('luClock');
  if (lu && lu.phase === 'bonus') {
    const left = Math.max(0, lu.dur - lu.t);
    clock.hidden = false;
    clock.querySelector('b').textContent = Math.ceil(left);
    const mult = `${lu.mult}X`;
    const span = clock.querySelector('span');
    if (span.textContent !== mult) {
      span.textContent = mult;
      clock.classList.remove('bump');
      void clock.offsetWidth;
      clock.classList.add('bump');
    }
    clock.style.setProperty('--p', (left / lu.bonusDur).toFixed(3));
    clock.classList.toggle('hurry', left < 10);
  } else clock.hidden = true;
}

// ---------------------------------------------------------------- boot
newGame(THEMES[settings.table] ? settings.table : 'cyber');
buildMenu();
syncGfx();
refreshScores(true);
$('playBtn').disabled = true;
$('playBtn').textContent = 'Loading 3D table…';
if (demo === 'levelup') {
  $('menu').hidden = true;
  $('demoHint').hidden = false;
  $('demoHint').addEventListener('click', () => {
    $('demoHint').hidden = true;
    startGame();
  });
}
document.body.classList.add('ready');
frameRafId = requestAnimationFrame(frame);

registerPageCleanup(teardownPage);
window.addEventListener('pageshow', (e) => {
  if (e && e.persisted && leaving) {
    leaving = false;
    last = performance.now();
    fpsLast = last;
    if (!frameRafId) frameRafId = requestAnimationFrame(frame);
  }
});

// Build the WebGL renderer and 3D table after first paint so navigation never stalls on slow/quirky GPUs.
requestAnimationFrame(() => setTimeout(() => {
  if (leaving) return;
  try {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: device === 'low', powerPreference: 'high-performance', stencil: false });
    } catch {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false });
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (game && game.phase === 'play' && !paused) togglePause(true);
      flashToast('Graphics paused — restoring…');
    });
    canvas.addEventListener('webglcontextrestored', () => applyTier());
    post = new PostFX(renderer, device);
    view = viewFor(game);
    view?.reset();
    applyTier();
    warmTables();
    $('playBtn').disabled = false;
    $('playBtn').textContent = 'Play';
    menuNav.refresh(true);
    last = performance.now();
    fpsLast = last;
  } catch (err) {
    console.error('Pinball WebGL init failed:', err);
    renderer = null;
    post = null;
    view = null;
    $('playBtn').disabled = true;
    $('playBtn').textContent = '3D graphics unavailable';
    flashToast('3D graphics could not start here — tap ‹ Hub to go back');
    menuNav.refresh(true);
  }
}, 0));

// expose for debugging in the console / automated checks
window.pinball = { get game() { return game; }, get view() { return view; }, director, audio, startGame };
