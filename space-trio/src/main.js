// Space Trio: the page around the game. One game, one Play button. The rules are in sim.js, the
// picture in scene.js, the sound in sound.js, and playing on several devices in room.js.

import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { disposeWebGLRenderer, registerPageCleanup } from '../../shared/page-nav.js';
import { applyVersionPills } from '../../shared/version.js';
import { cleanCode, joinUrl } from './crew.js';
import { createFeel } from './feel.js';
import { createInput } from './input.js';
import { buildQrSvg } from './net/qr.js';
import { createQuality, deviceClass } from './quality.js';
import { explain, joinRoom, openRoom } from './room.js';
import { COLORS, MAX_HEARTS, STARS_FOR_TRIO } from './rules.js';
import { createStage } from './scene.js';
import { ONLINE_FIELD, PLANETS, STEP, createGame, fieldFor, isOver, resizeGame, retryPlanet, step } from './sim.js';
import { SpaceAudio } from './sound.js';

applyVersionPills();

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const hud = $('hud');
const sticks = $('sticks');
const panel = $('panel');
const goBtn = $('goBtn');
const farBtn = $('farBtn');
const leaveBtn = $('leaveBtn');
const codeInput = $('codeInput');
const joinBtn = $('joinBtn');
const muteBtn = $('muteBtn');
const banner = $('banner');
const trioBar = $('trioBar');
const trioFill = $('trioFill');
const bossRow = $('bossRow');
const bossFill = $('bossFill');
const bossName = $('bossName');
const fpsText = $('fps');
const gfxBtns = [...document.querySelectorAll('[data-gfx]')];
const seatBtns = [...document.querySelectorAll('[data-seat]')];
const cards = [0, 1, 2].map((i) => {
  const el = $(`p${i}`);
  return { el, hearts: el.querySelector('.hearts'), stars: el.querySelector('.stars'), shown: -1, button: $(`b${i}`) };
});

const STORE = 'space-trio';
const saved = { muted: false, gfx: 'auto' };
try { Object.assign(saved, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch { /* private browsing */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* private browsing */ } };

// menu: title | far (start or join) | lobby | paused | lost | won.   playing: play
let mode = 'title';
let game = null; // the game being shown; on a guest's device, the mirror of the host's
let gameNumber = 0;
let room = null; // set while playing on several devices (room.js)
let stage = null;
let quality = null;
let tier = null;
let busy = false;
let bannerT = 0;
const feel = createFeel();
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const audio = new SpaceAudio();
audio.muted = saved.muted;

const seed = () => (Math.random() * 2 ** 31) | 0;
const guest = () => room?.role === 'guest';
const playing = () => mode === 'play';
const atMenu = () => mode === 'title' || mode === 'far' || mode === 'lobby';

// ---- fitting the screen ----

let field = { w: 1000, h: 750, top: 0, bottom: 0 };

function layout() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const above = atMenu() ? 0 : hud.offsetHeight;
  const below = atMenu() ? 0 : sticks.offsetHeight;
  const view = { w, h, scale: 1, x: 0, y: 0 };
  if (room && !atMenu()) {
    // everyone sees the same square, as big as fits between the score bar and the joystick
    field = ONLINE_FIELD;
    view.scale = Math.min(w / field.w, (h - above - below) / field.h);
    view.x = (w - field.w * view.scale) / 2;
    view.y = above + (h - above - below - field.h * view.scale) / 2;
  } else {
    const fit = fieldFor(w, h);
    field = { w: fit.w, h: fit.h, top: above / fit.scale, bottom: below / fit.scale };
    view.scale = fit.scale;
  }
  if (game && !guest()) resizeGame(game, field.w, field.h, field.top, field.bottom);
  audio.width = field.w;
  input.measure();
  if (stage) { stage.resize(view, tier); holdFps(); }
}

// ---- menus: always one panel with one main button ----

const planetName = () => PLANETS[game.planet].name;
const PANELS = {
  title: () => ['Space Trio', 'Pop the worms. Rescue your friends. Beat the boss on all five planets!', 'Play'],
  far: () => ['Play on different devices', 'Start a game here, then the others join with its code.', 'Start a game'],
  lobby: () => [room.code, 'Others: scan this, or open Space Trio and type the code. Tap a ship to fly it.', 'Play'],
  paused: () => ['Paused', guest() ? 'The others are still flying!' : `${planetName()} is waiting for you.`, 'Keep flying'],
  lost: () => ['Everyone got bubbled!', `Good flying! Touch a friend’s bubble to set them free. ${planetName()} is ready when you are.`, 'Try again'],
  won: () => ['You saved the galaxy!', 'King Zorp is gone, and you did it together.', 'Play again'],
};

function setMode(next) {
  mode = next;
  document.body.dataset.mode = next;
  document.body.dataset.room = room ? room.role : '';
  input.clear();
  layout();
  panel.hidden = playing();
  if (playing()) {
    document.activeElement?.blur();
    return;
  }
  const [title, text, button] = PANELS[next]();
  $('panelTitle').textContent = title;
  tell(text);
  goBtn.textContent = button;
  if (next === 'lost' || next === 'won') {
    game.ships.forEach((ship, i) => { $(`r${i}`).textContent = `★ ${ship.stars} · ${ship.rescues} ${ship.rescues === 1 ? 'rescue' : 'rescues'}`; });
  }
  leaveBtn.textContent = room ? 'Leave this game' : 'Back';
  banner.classList.remove('on');
  goBtn.focus({ preventScroll: true });
  nav.refresh(true);
}

const tell = (text) => { $('panelText').textContent = text; };

function startGame() {
  game = createGame({ ...field, seed: seed() });
  gameNumber += 1;
}

/** The big button. Everything it can mean depends on what's on the screen. */
function go() {
  wake();
  if (!stage || busy) return;
  if (mode === 'far') { startRoom(); return; }
  if (guest() && mode !== 'paused') { room.press(); tell('Here we go…'); return; } // the host starts it for everyone
  begin();
}

function begin() {
  const from = mode;
  if (from === 'title' || from === 'lobby') setMode('play'); // sizes the field before the game is made
  if (from === 'title' || from === 'lobby' || from === 'won') { startGame(); layout(); } else if (from === 'lost') { game = retryPlanet(game); gameNumber += 1; }
  if (from !== 'paused' && from !== 'play') { feel.clear(); say(`Planet ${game.planet + 1}`, planetName()); }
  room?.setPhase?.('play');
  setMode('play');
  audio.playTune(game.planet);
}

function pause() {
  if (!playing()) return;
  setMode('paused');
  if (room && !guest()) room.send(game, { number: gameNumber, paused: true, urgent: true });
}

function toTitle(message) {
  room?.leave();
  room = null;
  if (location.search.includes('room=')) history.replaceState(null, '', location.pathname);
  setMode('title');
  startGame();
  if (message) tell(message);
}

function say(big, small, seconds = 2.4) {
  banner.firstElementChild.textContent = big;
  banner.lastElementChild.textContent = small;
  banner.classList.add('on');
  bannerT = seconds;
}

// ---- playing on different devices ----

async function connect(how, waiting) {
  if (busy) return;
  busy = true;
  tell(waiting);
  try {
    room = await how();
    showSeats();
    setMode('lobby');
    $('qr').replaceChildren(buildQrSvg(joinUrl(location.href, room.code), `Scan to join game ${room.code}`));
  } catch (err) {
    room = null;
    tell(explain(err));
  }
  busy = false;
}

const startRoom = () => connect(() => openRoom({ search: location.search, onChange: showSeats, onPress: pressedElsewhere }), 'Getting a code…');

function join(code) {
  const clean = cleanCode(code);
  if (clean.length < 4) { tell('The code has four letters and numbers.'); codeInput.focus(); return; }
  connect(() => joinRoom({
    search: location.search,
    code: clean,
    onChange: showSeats,
    onClosed(why) { room = null; toTitle(why); },
  }), 'Looking for the game…');
}

// a guest pressed Play or Try again
function pressedElsewhere() {
  if (mode === 'lobby' || mode === 'lost' || mode === 'won') begin();
}

function showSeats() {
  if (!room) return;
  room.seats.forEach((who, i) => {
    const mine = i === room.seat;
    seatBtns[i].classList.toggle('mine', mine);
    seatBtns[i].setAttribute('aria-pressed', String(mine));
    seatBtns[i].lastElementChild.textContent = mine ? 'You!' : who ? 'Friend' : 'Free';
  });
  const before = sticks.dataset.solo;
  sticks.dataset.solo = room.seat >= 0 ? COLORS[room.seat] : 'none';
  if (before !== sticks.dataset.solo && !atMenu()) layout();
}
seatBtns.forEach((b, i) => b.addEventListener('click', () => room?.choose(i)));

// ---- controls ----

const input = createInput([0, 1, 2].map((i) => $(`j${i}`)), cards.map((c) => c.button), () => (playing() ? game : null));
const nav = createGamepadMenuNav({
  autoPoll: false,
  isActive: () => !playing(),
  getItems: () => panel.querySelectorAll('button, a, input'),
  getInitialItem: () => goBtn,
  onStart: () => { if (mode !== 'far') go(); },
  onBack: () => { if (mode === 'far') toTitle(); },
});

function wake() {
  audio.unlock();
  audio.playTune(game && !atMenu() ? game.planet : 0);
}
function showMuted() {
  muteBtn.textContent = saved.muted ? '🔇' : '🔊';
  muteBtn.setAttribute('aria-label', saved.muted ? 'Turn sound on' : 'Turn sound off');
}
function toggleMute() {
  saved.muted = !saved.muted;
  save();
  audio.mute(saved.muted);
  showMuted();
}
showMuted();

goBtn.addEventListener('click', go);
farBtn.addEventListener('click', () => setMode('far'));
leaveBtn.addEventListener('click', () => toTitle());
$('joinForm').addEventListener('submit', (e) => { e.preventDefault(); wake(); if (stage) join(codeInput.value); });
$('pauseBtn').addEventListener('click', pause);
muteBtn.addEventListener('click', () => { toggleMute(); muteBtn.blur(); });
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target === codeInput) return;
  if (e.code === 'KeyP' || e.code === 'Escape') { if (mode === 'paused') go(); else pause(); }
  else if (e.code === 'KeyM') toggleMute();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (!guest()) pause();
    audio.suspend();
  } else audio.resume();
});
window.addEventListener('blur', () => { if (!room) pause(); }); // never stop everyone else's game
window.addEventListener('resize', layout);

// Screen joysticks are for touch. A computer that turns out to have a touch screen gets them too.
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || !sticks.hidden) return;
  sticks.hidden = false;
  document.body.classList.add('touch');
  layout();
}, { passive: true });
sticks.hidden = !window.matchMedia('(any-pointer: coarse)').matches;
document.body.classList.toggle('touch', !sticks.hidden); // with buttons to tap, no need to show keys

// ---- graphics ----

function showGfx() {
  for (const b of gfxBtns) b.setAttribute('aria-pressed', String(b.dataset.gfx === quality.choice));
}
gfxBtns.forEach((b) => b.addEventListener('click', () => {
  if (!quality) return;
  quality.set(b.dataset.gfx);
  saved.gfx = quality.choice;
  save();
  showGfx();
}));

// ---- score bar: the page is only touched when something on it changes ----

let shownTrio = -1;
let shownBoss = -2;
function showHud() {
  for (let i = 0; i < 3; i++) {
    const ship = game.ships[i];
    const card = cards[i];
    const key = ship.stars * 100 + (ship.bomb ? 50 : 0) + ship.hearts * 10 + (ship.human ? 1 : 0) + (ship.down ? 2 : 0);
    if (key === card.shown) continue;
    card.shown = key;
    card.hearts.textContent = ship.down ? 'HELP!' : '♥\uFE0E'.repeat(ship.hearts) + '♡\uFE0E'.repeat(MAX_HEARTS - ship.hearts);
    card.stars.textContent = `★ ${ship.stars}`;
    card.el.dataset.cpu = String(!ship.human);
    card.el.classList.toggle('armed', ship.bomb);
    card.button.classList.toggle('armed', ship.bomb);
  }
  if (game.trio !== shownTrio) {
    shownTrio = game.trio;
    trioFill.style.transform = `scaleX(${game.trio / STARS_FOR_TRIO})`;
    trioBar.classList.toggle('full', game.trio >= STARS_FOR_TRIO);
  }
  const boss = game.boss ? Math.ceil((game.boss.hp / game.boss.max) * 50) : -1;
  if (boss !== shownBoss) {
    shownBoss = boss;
    bossRow.classList.toggle('on', boss >= 0);
    if (boss >= 0) {
      bossFill.style.transform = `scaleX(${boss / 50})`;
      bossName.textContent = PLANETS[game.planet].boss;
    }
  }
}

const SAY = {
  intro: () => { say(`Planet ${game.planet + 1}`, planetName()); audio.playTune(game.planet); },
  warn: () => say('Here comes the boss!', PLANETS[game.planet].boss),
  clear: () => say('Planet saved!', 'Grab the stars!', 3),
  trioReady: () => say('Fly together!', 'Bring all three ships close for a Trio Blast', 3),
  trio: () => say('Trio Blast!', '', 1.3),
  gotBomb: (e) => {
    // the first time each player here gets one, say how to use it
    if (told[e.who] || !game.ships[e.who].human || (room && room.seat !== e.who)) return;
    told[e.who] = true;
    const way = { touch: 'Tap your bomb button', pad: 'Press A on your controller' }[input.how[e.who] || (sticks.hidden ? '' : 'touch')] || `Press ${['E', 'O', 'Enter'][e.who]} or Space`;
    say(`${COLORS[e.who][0].toUpperCase()}${COLORS[e.who].slice(1)} has a bomb!`, `${way} to shoot it`, 3);
  },
};
const told = [false, false, false];
const HEAT = { intro: 1, wave: 1, warn: 2, boss: 3, clear: 2, lost: 0, won: 2 };

function drain() {
  if (!game.events.length) return;
  const quiet = atMenu();
  if (room && !guest() && !quiet) room.noteEvents(game.events);
  for (const e of game.events) {
    stage.show(e);
    if (quiet) continue;
    feel.hit(e.type);
    audio.onEvent(e);
    SAY[e.type]?.(e);
  }
  game.events.length = 0;
}

// ---- the frame loop ----

let raf = 0;
let last = 0;
let behind = 0;
let fpsFrames = 0;
let fpsTime = 0;
let fpsHold = 0;
const holdFps = () => { fpsHold = 1.5; fpsFrames = fpsTime = 0; }; // the moment after a change says nothing

function frame(now) {
  raf = requestAnimationFrame(frame);
  const real = (now - last) / 1000;
  const dt = Math.min(0.1, real);
  last = now;
  nav.step(now);
  if (!stage) return;
  countFps(real);

  const solo = room ? room.seat : null;
  const wantsPause = playing() && input.read(game, nav.hasGamepad(), solo);
  feel.calm = calm.matches;
  const speed = feel.tick(dt);
  audio.update([], speed);

  if (guest() && !guestFrame(now, dt)) return;
  if (!guest()) {
    if (room) room.send(game, { number: gameNumber, paused: mode === 'paused' });
    if (mode === 'paused' || mode === 'lost' || mode === 'won') { idleDraw(dt); return; }
    if (room && playing()) room.readGuests(input.inputs);
    behind = Math.min(behind + dt * speed, STEP * 5);
    while (behind >= STEP) {
      step(game, playing() ? input.inputs : null);
      behind -= STEP;
    }
  }
  drain();
  stage.draw(game, dt * Math.max(0.05, speed), feel);

  if (atMenu()) {
    if (!guest() && isOver(game)) startGame(); // the computer plays behind the menu
    return;
  }
  showHud();
  audio.heat(HEAT[game.phase]);
  if (bannerT > 0 && (bannerT -= dt) <= 0) banner.classList.remove('on');
  if (isOver(game) && mode !== game.phase) {
    const phase = game.phase;
    if (room && !guest()) room.send(game, { number: gameNumber, urgent: true });
    setMode(phase);
  } else if (wantsPause) pause();
}

// Behind the pause and end panels the picture holds still; it only needs drawing again after a change.
let drawn = null;
function idleDraw() {
  const key = `${mode}${tier.id}${window.innerWidth}x${window.innerHeight}`;
  if (drawn === key) return;
  drawn = key;
  stage.draw(game, 0, feel);
}

/** A guest's turn of the loop. Returns false if there's nothing to draw yet. */
let title = null; // the game behind the lobby, until the host's arrives
let quietFor = 0;
function guestFrame(now, dt) {
  const { mirror } = room;
  const inLobby = mode === 'lobby';
  room.sendStick(playing() && room.seat >= 0 ? input.inputs[room.seat] : null);
  if (inLobby && !room.live()) {
    title = game === mirror.view ? title : game;
    behind = Math.min(behind + dt, STEP * 5);
    while (behind >= STEP && title) { step(title, null); behind -= STEP; }
    title.events.length = 0;
    if (isOver(title)) title = createGame({ ...field, seed: seed() });
    stage.draw(title, dt, feel);
    return false;
  }
  game = mirror.show(now, dt, playing() ? room.seat : -1, input.inputs[room.seat]);
  const over = isOver(game);
  if ((inLobby || mode === 'lost' || mode === 'won') && !over) {
    feel.clear();
    say(`Planet ${game.planet + 1}`, planetName());
    audio.playTune(game.planet);
    setMode('play');
  }
  // the host paused, or the link went quiet
  const silent = now - mirror.arrived > 3000;
  if (game.paused || silent) {
    quietFor += dt;
    if (playing()) say(silent ? 'Hold on…' : 'Paused', silent ? 'Looking for the other device' : 'On the other device', 0.5);
    if (silent && quietFor > 25) { toTitle('Lost the other device. Start or join again.'); return false; }
  } else quietFor = 0;
  return true;
}

function countFps(real) {
  if (document.hidden || real > 0.5) { holdFps(); return; }
  if (fpsHold > 0) { fpsHold -= real; return; }
  fpsFrames += 1;
  fpsTime += real;
  if (fpsTime < 1) return;
  const fps = fpsFrames / fpsTime;
  fpsFrames = fpsTime = 0;
  if (mode === 'paused') fpsText.textContent = `${Math.round(fps)} fps · ${tier.name}`;
  if (playing()) quality.second(fps);
}

function startLoop() {
  if (raf) return;
  last = performance.now();
  raf = requestAnimationFrame(frame);
}

registerPageCleanup(() => {
  cancelAnimationFrame(raf);
  raf = 0;
  room?.leave();
  room = null;
  audio.close();
  if (stage) {
    stage.dispose();
    disposeWebGLRenderer(stage.renderer);
    stage = null;
  }
});
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); }); // the 3D stage is gone

// ---- start ----

startGame();
setMode('title');
goBtn.disabled = true;
goBtn.textContent = 'Loading…';
startLoop();
// after the first paint, so opening the page never freezes the one before it (as pinball does)
requestAnimationFrame(() => setTimeout(() => {
  try {
    const s = createStage(canvas);
    s.portraits([0, 1, 2].map((i) => [$(`s${i}`), $(`t${i}`)]));
    s.warm();
    quality = createQuality(deviceClass(navigator), saved.gfx, (t) => { tier = t; if (stage) layout(); });
    stage = s;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); pause(); });
    canvas.addEventListener('webglcontextrestored', layout);
    showGfx();
    layout();
    goBtn.disabled = false;
    goBtn.textContent = 'Play';
    goBtn.focus({ preventScroll: true });
    const invited = new URLSearchParams(location.search).get('room');
    if (invited) join(invited);
  } catch (err) {
    console.error('Space Trio could not start its 3D graphics:', err);
    goBtn.textContent = 'Can’t draw 3D here';
    tell('This device or browser can’t show the 3D graphics.');
  }
}, 0));

// for the browser console and automated checks
window.spaceTrio = { get game() { return game; }, get mode() { return mode; }, get room() { return room; }, get tier() { return tier?.id; }, audio };
