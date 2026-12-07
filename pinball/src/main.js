// App shell: wires the rules engine, renderer, camera director, audio and UI together.

import * as THREE from '../vendor/three.module.min.js';
import { Game, LEVELUP, TILT } from './engine/game.js';
import { PHYS, ballInShooterLane } from './engine/physics.js';
import { TableView, toWorld } from './render/scene.js';
import { PostFX } from './render/post.js';
import { Director } from './render/director.js';
import { AudioEngine } from './audio/audio.js';
import { DMD } from './ui/dmd.js';
import { THEMES, TABLE_ORDER } from './themes.js';
import { createLeaderboard, demoServer } from './leaderboard.js';
import { LEADERBOARD_URL } from './leaderboard-config.js';
import { createGamepadMenuNav, isDualSenseId, selectActiveGamepad } from '../../shared/gamepad-nav.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const STORE = 'birch-pinball-v2';

// ---------------------------------------------------------------- settings
const settings = Object.assign(
  { table: 'cyber', muted: false, cinema: true, quality: 'auto' },
  JSON.parse(localStorage.getItem(`${STORE}-settings`) || '{}'),
);
if (params.get('t') && THEMES[params.get('t')]) settings.table = params.get('t');
const demo = params.get('demo');
if (demo === 'levelup' && !(params.get('t') && THEMES[params.get('t')])) settings.table = 'cyber';
const saveSettings = () => localStorage.setItem(`${STORE}-settings`, JSON.stringify(settings));

// ---------------------------------------------------------------- high scores
// Saved on this device, and shared with the family once connected (see leaderboard.js).
// ?lb=demo previews the shared board against a built-in fake server (passcode: demo).
const lbDemo = params.get('lb') === 'demo';
const lb = createLeaderboard({
  game: 'pinball',
  url: lbDemo ? 'https://demo.invalid/exec' : LEADERBOARD_URL,
  storage: localStorage,
  fetchFn: lbDemo ? demoServer() : (...a) => fetch(...a),
  prefix: lbDemo ? `${STORE}-demo` : STORE,
});
const topScores = (id, n = 5) => lb.top(id, n);

function detectQuality() {
  if (params.get('q')) return params.get('q');
  if (settings.quality !== 'auto') return settings.quality;
  const ua = navigator.userAgent;
  const fire = /Silk|KF[A-Z]{2,4}\b|Kindle/.test(ua);
  const mem = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  if (fire || mem <= 2 || cores <= 2) return 'low';
  const mobile = /iPhone|iPad|Android|Mobile/.test(ua) || (navigator.maxTouchPoints > 1 && /Mac/.test(ua));
  return mobile ? 'medium' : 'high';
}

// ---------------------------------------------------------------- renderer
const canvas = $('gl');
const quality = detectQuality();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'low', powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
const maxDpr = quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1;
let dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
const camera = new THREE.PerspectiveCamera(40, 1, 10, 20000);
const director = new Director(camera);
director.setEnabled(settings.cinema);
const post = new PostFX(renderer, quality);
const audio = new AudioEngine();
const dmd = new DMD($('dmd'));

let game = null;
let view = null;

function newGame(tableId) {
  if (view) view.dispose();
  settings.table = tableId;
  saveSettings();
  game = new Game(tableId, { demo });
  view = new TableView(renderer, game, quality);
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

function resize() {
  const stage = $('stage');
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  director.resize(w, h);
  post.setSize(Math.round(w * dpr), Math.round(h * dpr));
  dmd.resize();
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
    const hudItems = Array.from(document.querySelectorAll('.hud a.hub, #fsBtn, #cinemaBtn, #muteBtn'));
    if (!$('menu').hidden) {
      return [
        ...hudItems,
        ...Array.from($('tables').querySelectorAll('.table-card')),
        ...($('lbStatus').hidden ? [] : [$('lbBtn')]),
        $('playBtn'),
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
    if (!$('menu').hidden) return $('playBtn');
    if (!$('pauseMenu').hidden) return $('resumeBtn');
    if (!$('gameOver').hidden) return $('againBtn');
    if (!$('demoHint').hidden) return $('demoHint');
    return items[0] || null;
  },
  wrapRow: true,
  wrapColumn: true,
  onBack: () => {
    if (!$('familyDlg').hidden) {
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
    } else if (!$('menu').hidden || !$('gameOver').hidden) {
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

// ---------------------------------------------------------------- UI buttons
function overlayOpen() {
  return !$('menu').hidden || !$('pauseMenu').hidden || !$('gameOver').hidden || !$('familyDlg').hidden;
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
$('playBtn').addEventListener('click', () => { audio.unlock(); startGame(); });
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
    <p><b>Missions:</b> complete the 3 targets on the right to light a mission at the ${theme.vault}.</p>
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
  menuNav.consumeCurrentButtons();
  menuNav.refresh(true);
}
function startGame() {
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
    'bad-passcode': 'Family passcode changed · reconnect',
  }[lb.status] || '';
  el.querySelector('span').textContent = msg;
  el.querySelector('button').textContent = lb.connected ? (lb.status === 'bad-passcode' ? 'Reconnect' : 'Settings') : 'Join family board';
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
$('famForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const pass = $('famPass').value.trim();
  if (!pass) return;
  $('famGo').disabled = true;
  $('famMsg').textContent = 'Checking…';
  const r = await lb.connect(pass);
  $('famGo').disabled = false;
  if (r.ok) {
    $('familyDlg').hidden = true;
    lastSync = performance.now();
    renderAttractScores();
    buildMenuBests();
    flashToast('Joined the family leaderboard');
  } else {
    $('famMsg').textContent = {
      'bad-passcode': 'That passcode didn\u2019t work.',
      offline: 'Couldn\u2019t reach the leaderboard. Check the connection and try again.',
      locked: 'Too many wrong tries. Wait 10 minutes and try again.',
      'not-configured': 'The leaderboard script isn\u2019t finished setting up yet.',
    }[r.error] || `Something went wrong (${r.error}).`;
  }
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

// ---------------------------------------------------------------- main loop
let last = performance.now();
let acc = 0;
let timeScale = 1;
let fpsT = 0, fpsN = 0, slowSecs = 0;
const rb = [];

function frame(now) {
  requestAnimationFrame(frame);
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
    view.update(game, simDt, realDt);
    post.params.flash = out.flash;
    post.params.flashColor.copy(out.flashColor);
    post.params.aberration = out.aberration;
    post.params.letterbox = 0;
    setLetterbox(out.letterbox, out.caption);
    audio.update(game.renderBalls(rb), timeScale);
    updateHud(realDt);
  }
  post.render(view.scene, camera);

  if (toastT > 0) {
    toastT -= realDt;
    if (toastT <= 0) $('toast').classList.remove('show');
  }

  // adaptive resolution: if we can't hold ~45fps, trade pixels for frames
  fpsT += realDt;
  fpsN += 1;
  if (fpsT >= 1) {
    const fps = fpsN / fpsT;
    slowSecs = fps < 45 ? slowSecs + 1 : 0;
    if (slowSecs >= 3 && dpr > 1) {
      dpr = Math.max(1, dpr - 0.25);
      resize();
      slowSecs = 0;
    }
    fpsT = 0;
    fpsN = 0;
  }
}

function handleEvents() {
  for (const e of game.events) {
    view.onEvent(e);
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
resize();
buildMenu();
refreshScores(true);
if (demo === 'levelup') {
  $('menu').hidden = true;
  $('demoHint').hidden = false;
  $('demoHint').addEventListener('click', () => {
    $('demoHint').hidden = true;
    startGame();
  });
}
document.body.classList.add('ready');
requestAnimationFrame(frame);

// expose for debugging in the console / automated checks
window.pinball = { get game() { return game; }, get view() { return view; }, director, audio, startGame };
