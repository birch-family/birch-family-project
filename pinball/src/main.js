import { FIXED_DT, TABLE_HEIGHT, TABLE_WIDTH } from './constants.js';
import { MACHINES, getMachineById } from './machines.js';
import {
  createGameState,
  loadHighScores,
  saveHighScore,
  startNewGame,
  stepGame,
  stepLaunchMinigame,
  triggerNudge,
} from './physics.js';
import { renderPinballTable } from './renderer.js';
import { PinballRenderer3D, isLowPowerDevice } from './renderer3d.js';
import { CinematicDirector } from './cinematics.js';
import { PinballAudio } from './audio.js';
import { PinballGamepad } from './gamepad.js';

const MACHINE_PREF_KEY = 'starlight_pinball_machine_v3';
const QUALITY_PREF_KEY = 'starlight_pinball_quality_v1';
const QUALITY_ORDER = ['auto', 'high', 'balanced', 'fast'];

const appShell = document.getElementById('appShell');
const canvas = document.getElementById('pinballCanvas');
const popupLayer = document.getElementById('popupLayer');
const popupPool = [];

const scoreVal = document.getElementById('scoreVal');
const modePill = document.getElementById('modePill');
const ballVal = document.getElementById('ballVal');
const multVal = document.getElementById('multVal');
const calloutText = document.getElementById('calloutText');
const machineTitleBadge = document.getElementById('machineTitleBadge');

const startOverlay = document.getElementById('startOverlay');
const pauseOverlay = document.getElementById('pauseOverlay');
const gameOverOverlay = document.getElementById('gameOverOverlay');
const machineGrid = document.getElementById('machineGrid');
const pauseMachineDesc = document.getElementById('pauseMachineDesc');

const cinemaOverlay = document.getElementById('cinemaOverlay');
const cinemaBarTop = document.getElementById('cinemaBarTop');
const cinemaBarBot = document.getElementById('cinemaBarBot');
const cinemaCaption = document.getElementById('cinemaCaption');
const cinemaTitle = document.getElementById('cinemaTitle');
const cinemaSubtext = document.getElementById('cinemaSubtext');

const launchMeterOverlay = document.getElementById('launchMeterOverlay');
const launchMeterLabel = document.getElementById('launchMeterLabel');
const launchNeedle = document.getElementById('launchNeedle');

const sideMachineName = document.getElementById('sideMachineName');
const sideMachineTagline = document.getElementById('sideMachineTagline');
const sideModeTitle = document.getElementById('sideModeTitle');
const sideModeTimer = document.getElementById('sideModeTimer');
const sideModeBar = document.getElementById('sideModeBar');
const sideModeSub = document.getElementById('sideModeSub');
const statWheel = document.getElementById('statWheel');
const statCrate = document.getElementById('statCrate');
const statKickback = document.getElementById('statKickback');
const statUpper = document.getElementById('statUpper');
const statRamps = document.getElementById('statRamps');
const statPerfect = document.getElementById('statPerfect');
const sourceBreakdown = document.getElementById('sourceBreakdown');

const finalScoreText = document.getElementById('finalScoreText');
const finalStatsBox = document.getElementById('finalStatsBox');
const newHighScoreBox = document.getElementById('newHighScoreBox');
const initialsInput = document.getElementById('initialsInput');
const saveScoreBtn = document.getElementById('saveScoreBtn');
const leaderboardList = document.getElementById('leaderboardList');
const sideLeaderboardList = document.getElementById('sideLeaderboardList');

const startBtn = document.getElementById('startBtn');
const tablesBtn = document.getElementById('tablesBtn');
const sideTablesBtn = document.getElementById('sideTablesBtn');
const switchTableBtn = document.getElementById('switchTableBtn');
const changeTableEndBtn = document.getElementById('changeTableEndBtn');
const resumeBtn = document.getElementById('resumeBtn');
const qualityBtn = document.getElementById('qualityBtn');
const restartBtn = document.getElementById('restartBtn');
const playAgainBtn = document.getElementById('playAgainBtn');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const cinemaBtn = document.getElementById('cinemaBtn');
const muteBtn = document.getElementById('muteBtn');
const pauseBtn = document.getElementById('pauseBtn');
const padBadge = document.getElementById('padBadge');

const leftFlipBtn = document.getElementById('leftFlipBtn');
const rightFlipBtn = document.getElementById('rightFlipBtn');
const launchBtn = document.getElementById('launchBtn');
const nudgeBtn = document.getElementById('nudgeBtn');

const audio = new PinballAudio();
const gamepad = new PinballGamepad();
const cinematics = new CinematicDirector();

let qualityPref = 'auto';
try {
  const savedQuality = window.localStorage.getItem(QUALITY_PREF_KEY);
  if (savedQuality && QUALITY_ORDER.includes(savedQuality)) {
    qualityPref = savedQuality;
  }
} catch {
  // Ignore storage errors
}

let renderer3d = null;
let ctx2d = null;
try {
  renderer3d = new PinballRenderer3D(canvas, qualityPref);
} catch {
  ctx2d = canvas.getContext('2d');
}

let selectedMachineId = 'cybergrid';
try {
  const savedId = window.localStorage.getItem(MACHINE_PREF_KEY);
  if (savedId) selectedMachineId = getMachineById(savedId).id;
} catch {
  // Ignore storage errors
}

let state = createGameState(selectedMachineId);
let highScores = loadHighScores(window.localStorage);
let paused = false;
let gameOverHandled = false;
let lastFrameTime = 0;
let physicsAccum = 0;
let expandedView = false;

// Rolling frame-time telemetry for Auto quality step-down on slower tablets
const perfMonitor = {
  avgMs: 16.6,
  slowFrames: 0,
  autoDowngraded: false,
};

function updateQualityButton() {
  if (!qualityBtn) return;
  const activeLabel = renderer3d ? renderer3d.qualityProfile.label : '2D';
  qualityBtn.textContent =
    qualityPref === 'auto' ? `Graphics: Auto (${activeLabel})` : `Graphics: ${activeLabel}`;
}

function setQualityPreference(pref) {
  qualityPref = QUALITY_ORDER.includes(pref) ? pref : 'auto';
  try {
    window.localStorage.setItem(QUALITY_PREF_KEY, qualityPref);
  } catch {
    // Ignore storage errors
  }
  perfMonitor.slowFrames = 0;
  perfMonitor.autoDowngraded = false;
  if (renderer3d) {
    renderer3d.setQualityMode(qualityPref);
  }
  updateQualityButton();
}

const hudCache = {
  score: '',
  ball: '',
  mult: '',
  modeActive: null,
  modePill: '',
  sideModeTitle: '',
  sideModeTimer: '',
  sideModeBar: '',
  sideModeSub: '',
  wheel: '',
  crate: '',
  kickback: '',
  upper: '',
  ramps: '',
  perfect: '',
  breakdown: '',
  callout: '',
  launchLabel: '',
};

const inputSources = {
  kbLeft: false,
  kbRight: false,
  kbPlunger: false,
  btnLeft: false,
  btnRight: false,
  btnPlunger: false,
  latchLeftTimer: 0,
  latchRightTimer: 0,
  latchPlungerFrames: 0,
  canvasLeftPointers: new Set(),
  canvasRightPointers: new Set(),
};

function getCombinedInput(padState) {
  const left =
    inputSources.kbLeft ||
    inputSources.btnLeft ||
    inputSources.latchLeftTimer > 0 ||
    inputSources.canvasLeftPointers.size > 0 ||
    Boolean(padState && padState.left);
  const right =
    inputSources.kbRight ||
    inputSources.btnRight ||
    inputSources.latchRightTimer > 0 ||
    inputSources.canvasRightPointers.size > 0 ||
    Boolean(padState && padState.right);
  const plunger =
    inputSources.kbPlunger ||
    inputSources.btnPlunger ||
    inputSources.latchPlungerFrames > 0 ||
    Boolean(padState && padState.plunger);
  return { left, right, plunger };
}

function handleResize() {
  if (renderer3d) {
    renderer3d.resize();
  } else if (ctx2d) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = TABLE_WIDTH * dpr;
    canvas.height = TABLE_HEIGHT * dpr;
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}

function updateMachineUI() {
  const machine = getMachineById(selectedMachineId);
  machineTitleBadge.textContent = machine.name.toUpperCase();
  sideMachineName.textContent = machine.name;
  sideMachineTagline.textContent = machine.tagline;
  pauseMachineDesc.textContent = `${machine.name} (${machine.subtitle}) — ${machine.tagline}`;
  startBtn.textContent = `Play ${machine.name}`;

  const cards = machineGrid.querySelectorAll('.machine-card');
  for (const card of cards) {
    const active = card.dataset.machineId === selectedMachineId;
    card.classList.toggle('is-selected', active);
    card.setAttribute('aria-selected', active ? 'true' : 'false');
  }
}

function selectMachine(machineId) {
  selectedMachineId = getMachineById(machineId).id;
  try {
    window.localStorage.setItem(MACHINE_PREF_KEY, selectedMachineId);
  } catch {
    // Ignore storage errors
  }
  cinematics.reset();
  physicsAccum = 0;
  state = createGameState(selectedMachineId);
  updateMachineUI();
}

function buildMachineSelector() {
  machineGrid.innerHTML = '';
  for (const m of MACHINES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'machine-card';
    btn.dataset.machineId = m.id;
    btn.setAttribute('role', 'option');

    const top = document.createElement('div');
    top.className = 'machine-card-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'machine-card-title';

    const swatch = document.createElement('span');
    swatch.className = 'machine-swatch';
    swatch.style.background = m.theme.accent;
    swatch.style.boxShadow = `0 0 8px ${m.theme.accent}`;

    const nameEl = document.createElement('span');
    nameEl.className = 'machine-name';
    nameEl.textContent = `${m.name}: ${m.subtitle}`;

    titleWrap.appendChild(swatch);
    titleWrap.appendChild(nameEl);

    const badge = document.createElement('span');
    badge.className = 'machine-badge';
    badge.textContent = m.badge;

    top.appendChild(titleWrap);
    top.appendChild(badge);

    const desc = document.createElement('div');
    desc.className = 'machine-desc';
    desc.textContent = m.tagline;

    const mg = document.createElement('div');
    mg.className = 'machine-minigame';
    mg.textContent = `Minigame: ${m.minigame.name} (${m.minigame.triggerDesc})`;

    btn.appendChild(top);
    btn.appendChild(desc);
    btn.appendChild(mg);

    btn.addEventListener('click', () => {
      audio.unlock();
      selectMachine(m.id);
    });

    machineGrid.appendChild(btn);
  }
  updateMachineUI();
}

function renderLeaderboards() {
  const renderList = (el) => {
    if (!el) return;
    el.innerHTML = '';
    highScores.forEach((entry, i) => {
      const li = document.createElement('li');
      const nameSpan = document.createElement('span');
      const machineTag = entry.machine ? ` (${entry.machine.split(' ')[0]})` : '';
      nameSpan.textContent = `${i + 1}. ${entry.initials}${machineTag}`;
      const scoreSpan = document.createElement('span');
      scoreSpan.textContent = entry.score.toLocaleString();
      li.appendChild(nameSpan);
      li.appendChild(scoreSpan);
      el.appendChild(li);
    });
  };
  renderList(leaderboardList);
  renderList(sideLeaderboardList);
}

function showMachinePicker() {
  paused = false;
  cinematics.reset();
  physicsAccum = 0;
  pauseOverlay.classList.add('hidden');
  gameOverOverlay.classList.add('hidden');
  startOverlay.classList.remove('hidden');
  state = createGameState(selectedMachineId);
  updateMachineUI();
}

function beginGame() {
  audio.unlock();
  paused = false;
  gameOverHandled = false;
  cinematics.reset();
  physicsAccum = 0;
  perfMonitor.slowFrames = 0;
  state = startNewGame(selectedMachineId);
  startOverlay.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  gameOverOverlay.classList.add('hidden');
  newHighScoreBox.classList.add('hidden');
  handleResize();
  canvas.focus({ preventScroll: true });
}

function togglePause(force) {
  if (state.phase === 'ready' || state.phase === 'gameover') return;
  paused = typeof force === 'boolean' ? force : !paused;
  pauseOverlay.classList.toggle('hidden', !paused);
}

function updateCinemaOverlay(cinemaFrame) {
  if (!cinemaFrame || !cinemaFrame.active || !cinemaFrame.showCaption) {
    cinemaOverlay.classList.add('hidden');
    return;
  }
  cinemaOverlay.classList.remove('hidden');
  const barH = Math.round(cinemaFrame.letterbox * 30);
  cinemaBarTop.style.height = `${barH}px`;
  cinemaBarBot.style.height = `${barH}px`;
  cinemaTitle.textContent = cinemaFrame.title;
  cinemaSubtext.textContent = cinemaFrame.subtext;
  cinemaCaption.style.opacity = String(Math.min(1, cinemaFrame.blend * 1.4));
  cinemaCaption.style.transform = `scale(${0.92 + cinemaFrame.blend * 0.08})`;
}

function updateLaunchMeterOverlay() {
  const show = state.phase === 'playing' && (state.launch.phase === 'pullback' || state.launch.phase === 'aiming');
  launchMeterOverlay.classList.toggle('hidden', !show);
  if (!show) return;

  if (state.launch.phase === 'pullback') {
    launchMeterLabel.textContent = 'PULLING SPRING BACK... GET READY!';
    launchNeedle.style.left = '8%';
  } else {
    launchMeterLabel.textContent = 'TAP SPACE / PULL ON GREEN FOR PERFECT!';
    launchNeedle.style.left = `${(state.launch.meterPos * 100).toFixed(1)}%`;
  }
}

function setTextCached(key, el, val) {
  if (hudCache[key] !== val) {
    hudCache[key] = val;
    el.textContent = val;
  }
}

function updateHud(combined, cinemaFrame) {
  setTextCached('score', scoreVal, state.score.toLocaleString());
  const ballStr =
    state.balls.length > 1
      ? `MULTIBALL (${state.balls.length})`
      : `BALL ${state.ballNumber}/${state.totalBalls}`;
  setTextCached('ball', ballVal, ballStr);
  setTextCached('mult', multVal, `${state.multiplier}X`);

  if (hudCache.modeActive !== state.mode.active) {
    hudCache.modeActive = state.mode.active;
    modePill.classList.toggle('is-active', state.mode.active);
  }
  const modePillStr = state.mode.active
    ? `${state.mode.progress}/${state.mode.goal} · ${Math.ceil(state.mode.timeLeft)}S`
    : `RAMP ${Math.min(2, state.rampCharge)}/2`;
  setTextCached('modePill', modePill, modePillStr);

  const mg = state.table.machine.minigame;
  setTextCached('sideModeTitle', sideModeTitle, mg.name);
  if (state.mode.active) {
    setTextCached('sideModeTimer', sideModeTimer, `${Math.ceil(state.mode.timeLeft)}S`);
    const pctStr = `${Math.min(100, Math.round((state.mode.progress / state.mode.goal) * 100))}%`;
    if (hudCache.sideModeBar !== pctStr) {
      hudCache.sideModeBar = pctStr;
      sideModeBar.style.width = pctStr;
    }
    setTextCached(
      'sideModeSub',
      sideModeSub,
      `Progress: ${state.mode.progress.toLocaleString()} / ${state.mode.goal.toLocaleString()} ${state.mode.unit}`
    );
  } else {
    setTextCached('sideModeTimer', sideModeTimer, `RAMP ${Math.min(2, state.rampCharge)}/2`);
    const pctStr = `${Math.min(100, state.rampCharge * 50)}%`;
    if (hudCache.sideModeBar !== pctStr) {
      hudCache.sideModeBar = pctStr;
      sideModeBar.style.width = pctStr;
    }
    setTextCached('sideModeSub', sideModeSub, mg.triggerDesc);
  }

  let litWedges = 0;
  for (let i = 0; i < state.wheelWedges.length; i += 1) {
    if (state.wheelWedges[i]) litWedges += 1;
  }
  setTextCached('wheel', statWheel, `${litWedges}/8`);
  setTextCached('crate', statCrate, state.bashToy.openTimer > 0 ? 'OPEN!' : `${state.bashToy.hp} HP`);
  setTextCached('kickback', statKickback, state.kickbackLit ? 'LIT' : 'USED');
  setTextCached('upper', statUpper, String(state.stats.upperDeckHits));
  setTextCached('ramps', statRamps, String(state.stats.ramps));
  setTextCached('perfect', statPerfect, String(state.stats.perfectLaunches));

  const pts = state.stats.pointsBySource;
  const breakdownKey = `${pts.ramps}|${pts.modes}|${pts.targets}|${pts.bumpers + pts.skill}`;
  if (hudCache.breakdown !== breakdownKey) {
    hudCache.breakdown = breakdownKey;
    sourceBreakdown.innerHTML =
      `<div class="source-row"><span>Ramps</span><span>${pts.ramps.toLocaleString()}</span></div>` +
      `<div class="source-row"><span>Minigames/Vault</span><span>${pts.modes.toLocaleString()}</span></div>` +
      `<div class="source-row"><span>Targets &amp; Toys</span><span>${pts.targets.toLocaleString()}</span></div>` +
      `<div class="source-row"><span>Bumpers &amp; Skill</span><span>${(pts.bumpers + pts.skill).toLocaleString()}</span></div>`;
  }

  const laneName = state.table.machine.laneLabels.join('-');
  let calloutStr = '';
  if (state.callout.timer > 0) {
    calloutStr = state.callout.subtext
      ? `${state.callout.text} · ${state.callout.subtext}`
      : state.callout.text;
  } else if (state.mode.active) {
    calloutStr = `${state.mode.name}: ${state.mode.progress}/${state.mode.goal} ${state.mode.unit} · ${Math.ceil(state.mode.timeLeft)}S LEFT!`;
  } else if (state.multiballReady) {
    calloutStr = `MULTIBALL LIT! SHOOT ${state.table.scoop.label} SCOOP!`;
  } else if (state.ballSaverTimer > 0) {
    calloutStr = `BALL SAVER ACTIVE (${Math.ceil(state.ballSaverTimer)}S)`;
  } else {
    calloutStr = `${laneName} FOR 5X · ${mg.triggerDesc.toUpperCase()}`;
  }
  setTextCached('callout', calloutText, calloutStr);

  leftFlipBtn.classList.toggle('is-down', combined.left);
  rightFlipBtn.classList.toggle('is-down', combined.right);
  launchBtn.classList.toggle('is-down', combined.plunger);

  const ballWaiting = state.balls.some(
    (b) => b.layer === 'ground' && b.x > state.table.plunger.laneLeft && b.y > state.table.plunger.restY - 60 && Math.abs(b.vy) < 60
  );
  const isAiming = state.launch.phase === 'aiming';
  const isPullback = state.launch.phase === 'pullback';
  launchBtn.classList.toggle('is-idle', !ballWaiting && !isAiming && !isPullback);
  launchBtn.classList.toggle('is-aiming', isAiming);
  const launchStr = isAiming
    ? 'TAP GREEN!'
    : isPullback
      ? 'PULLING...'
      : ballWaiting
        ? 'START PULL'
        : 'PLUNGER';
  setTextCached('launchLabel', launchBtn, launchStr);

  updateCinemaOverlay(cinemaFrame);
  updateLaunchMeterOverlay();
  syncScorePopups();

  if (state.phase === 'gameover' && !gameOverHandled) {
    gameOverHandled = true;
    finalScoreText.textContent = `${state.score.toLocaleString()} PTS`;
    finalStatsBox.innerHTML =
      `<div class="tracker-stat"><span>Ramps</span><strong>${state.stats.ramps}</strong></div>` +
      `<div class="tracker-stat"><span>Targets/Toys</span><strong>${state.stats.targets + state.stats.toyHits}</strong></div>` +
      `<div class="tracker-stat"><span>Modes Won</span><strong>${state.stats.modesWon}</strong></div>` +
      `<div class="tracker-stat"><span>Max Combo</span><strong>${state.stats.maxCombo}X</strong></div>`;
    const qualifies =
      state.score > 0 &&
      (highScores.length < 5 || state.score > highScores[highScores.length - 1].score);
    newHighScoreBox.classList.toggle('hidden', !qualifies);
    renderLeaderboards();
    gameOverOverlay.classList.remove('hidden');
  }
}

function syncScorePopups() {
  if (!popupLayer) return;
  const popups = state.phase === 'playing' || state.phase === 'bonus' ? state.popups : [];
  while (popupPool.length < popups.length && popupPool.length < 24) {
    const el = document.createElement('div');
    el.className = 'score-popup';
    popupLayer.appendChild(el);
    popupPool.push(el);
  }
  const count = Math.min(popups.length, popupPool.length);
  for (let i = 0; i < popupPool.length; i += 1) {
    const el = popupPool[i];
    if (i < count) {
      const pop = popups[i];
      const proj = renderer3d
        ? renderer3d.projectToNormalized(pop.x, pop.y, 26)
        : { u: pop.x / TABLE_WIDTH, v: pop.y / TABLE_HEIGHT, visible: true };
      if (!proj.visible || proj.u < -0.05 || proj.u > 1.05 || proj.v < -0.05 || proj.v > 1.05) {
        el.style.display = 'none';
        continue;
      }
      const alpha = Math.max(0, Math.min(1, (pop.life / pop.maxLife) * 1.25));
      const popScale = 0.88 + Math.sin((1 - pop.life / pop.maxLife) * Math.PI) * 0.22;
      el.style.display = 'block';
      el.textContent = pop.text;
      el.style.color = pop.color || '#fde047';
      el.style.opacity = alpha.toFixed(2);
      el.style.left = `${(proj.u * 100).toFixed(2)}%`;
      el.style.top = `${(proj.v * 100).toFixed(2)}%`;
      el.style.transform = `translate(-50%, -50%) scale(${popScale.toFixed(2)})`;
    } else {
      el.style.display = 'none';
    }
  }
}

window.addEventListener('keydown', (e) => {
  if (document.activeElement === initialsInput) return;
  audio.unlock();

  if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'KeyZ' || e.code === 'ShiftLeft') {
    if (!e.repeat) inputSources.latchLeftTimer = 0.036;
    inputSources.kbLeft = true;
    e.preventDefault();
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Slash' || e.code === 'ShiftRight') {
    if (!e.repeat) inputSources.latchRightTimer = 0.036;
    inputSources.kbRight = true;
    e.preventDefault();
  } else if (e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'KeyS') {
    if (state.phase === 'ready') {
      beginGame();
    } else {
      if (!e.repeat) inputSources.latchPlungerFrames = 2;
      inputSources.kbPlunger = true;
    }
    e.preventDefault();
  } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
    if (!e.repeat) {
      triggerNudge(state, 0, -1);
      audio.handleEvents(state.events);
    }
    e.preventDefault();
  } else if (e.code === 'Escape' && expandedView && !getFullscreenElement()) {
    exitAnyFullscreen();
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    togglePause();
  } else if (e.code === 'KeyM') {
    const muted = audio.setMuted(!audio.muted);
    muteBtn.textContent = muted ? '🔇' : '🔊';
  } else if (e.code === 'KeyC') {
    const enabled = cinematics.setEnabled(!cinematics.enabled);
    cinemaBtn.classList.toggle('is-off', !enabled);
  } else if (e.code === 'KeyF') {
    toggleFullscreen();
  } else if (e.code === 'KeyQ') {
    const nextIdx = (QUALITY_ORDER.indexOf(qualityPref) + 1) % QUALITY_ORDER.length;
    setQualityPreference(QUALITY_ORDER[nextIdx]);
  } else if (e.code === 'KeyR' && (paused || state.phase === 'gameover')) {
    beginGame();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'KeyZ' || e.code === 'ShiftLeft') {
    inputSources.kbLeft = false;
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Slash' || e.code === 'ShiftRight') {
    inputSources.kbRight = false;
  } else if (e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'KeyS') {
    inputSources.kbPlunger = false;
  }
});

canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (state.phase !== 'playing' || paused) return;
  const rect = canvas.getBoundingClientRect();
  const relX = e.clientX - rect.left;
  if (relX < rect.width * 0.5) {
    inputSources.latchLeftTimer = 0.036;
    inputSources.canvasLeftPointers.add(e.pointerId);
  } else {
    inputSources.latchRightTimer = 0.036;
    inputSources.canvasRightPointers.add(e.pointerId);
  }
  canvas.setPointerCapture(e.pointerId);
});

function releaseCanvasPointer(e) {
  inputSources.canvasLeftPointers.delete(e.pointerId);
  inputSources.canvasRightPointers.delete(e.pointerId);
}
canvas.addEventListener('pointerup', releaseCanvasPointer);
canvas.addEventListener('pointercancel', releaseCanvasPointer);

function bindHoldButton(btn, key) {
  btn.addEventListener('pointerdown', (e) => {
    audio.unlock();
    e.preventDefault();
    inputSources[key] = true;
    if (key === 'btnLeft') inputSources.latchLeftTimer = 0.036;
    else if (key === 'btnRight') inputSources.latchRightTimer = 0.036;
    else if (key === 'btnPlunger') inputSources.latchPlungerFrames = 2;
    btn.setPointerCapture(e.pointerId);
  });
  const release = () => {
    inputSources[key] = false;
  };
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('lostpointercapture', release);
}

bindHoldButton(leftFlipBtn, 'btnLeft');
bindHoldButton(rightFlipBtn, 'btnRight');
bindHoldButton(launchBtn, 'btnPlunger');

nudgeBtn.addEventListener('click', () => {
  audio.unlock();
  triggerNudge(state, 0, -1);
  audio.handleEvents(state.events);
});

startBtn.addEventListener('click', beginGame);
tablesBtn.addEventListener('click', showMachinePicker);
sideTablesBtn.addEventListener('click', showMachinePicker);
switchTableBtn.addEventListener('click', showMachinePicker);
changeTableEndBtn.addEventListener('click', showMachinePicker);

resumeBtn.addEventListener('click', () => togglePause(false));
if (qualityBtn) {
  qualityBtn.addEventListener('click', () => {
    const nextIdx = (QUALITY_ORDER.indexOf(qualityPref) + 1) % QUALITY_ORDER.length;
    setQualityPreference(QUALITY_ORDER[nextIdx]);
  });
}
restartBtn.addEventListener('click', beginGame);
playAgainBtn.addEventListener('click', beginGame);
pauseBtn.addEventListener('click', () => togglePause());

cinemaBtn.addEventListener('click', () => {
  const enabled = cinematics.setEnabled(!cinematics.enabled);
  cinemaBtn.classList.toggle('is-off', !enabled);
});

function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function updateFullscreenButton() {
  if (!fullscreenBtn) return;
  const nativeActive = Boolean(getFullscreenElement());
  const active = nativeActive || expandedView;
  if (appShell) {
    appShell.classList.toggle('is-expanded', expandedView && !nativeActive);
  }
  fullscreenBtn.classList.toggle('is-active', active);
  fullscreenBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
  fullscreenBtn.title = active ? 'Exit Fullscreen (F)' : 'Toggle Fullscreen (F)';
}

async function racePromise(maybePromise, timeoutMs = 200) {
  if (!maybePromise || typeof maybePromise.then !== 'function') return;
  await Promise.race([
    maybePromise.catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

async function exitAnyFullscreen() {
  expandedView = false;
  try {
    if (document.fullscreenElement && document.exitFullscreen) {
      await racePromise(document.exitFullscreen(), 200);
    } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
      await racePromise(document.webkitExitFullscreen(), 200);
    }
  } catch {
    // Ignore exit errors cleanly
  }
  updateFullscreenButton();
  handleResize();
  setTimeout(handleResize, 80);
}

async function toggleFullscreen() {
  if (getFullscreenElement() || expandedView) {
    await exitAnyFullscreen();
    return;
  }

  // Invoke native requestFullscreen synchronously inside user gesture on container (.app-shell)
  // like streaming video players, racing the Promise so hanging webviews still fall through cleanly.
  const target = appShell || document.documentElement;
  let fsPromise = null;
  try {
    if (target.requestFullscreen) {
      fsPromise = target.requestFullscreen({ navigationUI: 'hide' });
    } else if (target.webkitRequestFullscreen) {
      fsPromise = target.webkitRequestFullscreen();
    } else if (document.documentElement.requestFullscreen) {
      fsPromise = document.documentElement.requestFullscreen();
    } else if (document.documentElement.webkitRequestFullscreen) {
      fsPromise = document.documentElement.webkitRequestFullscreen();
    }
  } catch {
    try {
      if (target.requestFullscreen) fsPromise = target.requestFullscreen();
    } catch {
      // Fall through cleanly to expanded view
    }
  }

  await racePromise(fsPromise, 220);

  // If browser or embedded host blocked native Fullscreen API, engage CSS Expanded View
  // and display a helpful tip so the button always gives immediate full-bleed feedback!
  if (!getFullscreenElement()) {
    expandedView = true;
    state.callout = {
      text: 'EXPANDED VIEW ACTIVE',
      subtext: isLowPowerDevice()
        ? 'TIP: MENU → ADD TO HOME SCREEN HIDES BROWSER BAR'
        : 'FULL-WIDTH CABINET MODE (ESC TO EXIT)',
      timer: 4.0,
    };
  }

  updateFullscreenButton();
  handleResize();
  setTimeout(handleResize, 80);
}

if (fullscreenBtn) {
  fullscreenBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', () => {
    if (!getFullscreenElement()) expandedView = false;
    updateFullscreenButton();
    handleResize();
    setTimeout(handleResize, 80);
  });
  document.addEventListener('webkitfullscreenchange', () => {
    if (!getFullscreenElement()) expandedView = false;
    updateFullscreenButton();
    handleResize();
    setTimeout(handleResize, 80);
  });
}

muteBtn.addEventListener('click', () => {
  const muted = audio.setMuted(!audio.muted);
  muteBtn.textContent = muted ? '🔇' : '🔊';
  if (!muted) audio.unlock();
});

saveScoreBtn.addEventListener('click', () => {
  const machineName = getMachineById(selectedMachineId).name;
  highScores = saveHighScore(highScores, initialsInput.value, state.score, window.localStorage, machineName);
  newHighScoreBox.classList.add('hidden');
  renderLeaderboards();
});

window.addEventListener('resize', handleResize);

function gameLoop(timestamp) {
  if (!lastFrameTime) lastFrameTime = timestamp;
  const rawMs = timestamp - lastFrameTime;
  const realDt = Math.min(0.05, Math.max(0, rawMs / 1000));
  lastFrameTime = timestamp;

  // Auto-governor: if a Fire Tablet or low-power device averages >26ms/frame in Auto mode,
  // step down graphics tier automatically so physics stays buttery!
  if (
    qualityPref === 'auto' &&
    renderer3d &&
    !paused &&
    state.phase === 'playing' &&
    rawMs > 0 &&
    rawMs < 150
  ) {
    perfMonitor.avgMs = perfMonitor.avgMs * 0.92 + rawMs * 0.08;
    if (perfMonitor.avgMs > 30 && renderer3d.qualityProfile.id !== 'fast') {
      perfMonitor.slowFrames += 1;
      if (perfMonitor.slowFrames >= 60) {
        perfMonitor.slowFrames = 0;
        const stepTo = renderer3d.qualityProfile.id === 'high' ? 'balanced' : 'fast';
        renderer3d.setQualityMode(stepTo);
        perfMonitor.autoDowngraded = true;
        updateQualityButton();
      }
    } else {
      perfMonitor.slowFrames = Math.max(0, perfMonitor.slowFrames - 1);
    }
  }

  const padState = gamepad.poll();
  padBadge.classList.toggle('hidden', !padState.connected);
  if (padState.connected) {
    padBadge.textContent = padState.isDualSense ? '🎮 PS5' : '🎮 PAD';
    if (state.phase === 'ready') {
      if (padState.prevTableJustPressed || padState.nextTableJustPressed) {
        const idx = MACHINES.findIndex((m) => m.id === selectedMachineId);
        const delta = padState.nextTableJustPressed ? 1 : -1;
        const nextIdx = (idx + delta + MACHINES.length) % MACHINES.length;
        selectMachine(MACHINES[nextIdx].id);
      } else if (padState.startJustPressed) {
        beginGame();
      }
    } else if (state.phase === 'gameover' && padState.startJustPressed) {
      beginGame();
    } else {
      if (padState.pauseJustPressed) {
        togglePause();
      }
      if (padState.nudgeJustPressed && !paused) {
        audio.unlock();
        triggerNudge(state, padState.nudgeDirX, -1);
        audio.handleEvents(state.events);
      }
    }
  }

  const combined = getCombinedInput(padState);
  inputSources.latchLeftTimer = Math.max(0, inputSources.latchLeftTimer - realDt);
  inputSources.latchRightTimer = Math.max(0, inputSources.latchRightTimer - realDt);
  if (inputSources.latchPlungerFrames > 0) {
    inputSources.latchPlungerFrames -= 1;
  }

  if (!paused) {
    const launchEvents = stepLaunchMinigame(state, combined, realDt);
    audio.handleEvents(launchEvents);
    for (const ev of launchEvents) {
      if (ev.type === 'cinematic' && cinematics.trigger(ev)) {
        audio.handleEvents([{ type: 'cinematic' }]);
      }
    }
  }

  const cinemaFrame = paused ? null : cinematics.update(realDt, state);
  const timeScale = cinemaFrame ? cinemaFrame.timeScale : 1.0;

  let renderAlpha = 1;
  if (!paused && timeScale > 0) {
    const profile = renderer3d ? renderer3d.qualityProfile : { substeps: 6, trailLen: 8 };
    const stepOpts = { substeps: profile.substeps, trailLen: profile.trailLen };

    physicsAccum = Math.min(FIXED_DT * 4, physicsAccum + realDt * timeScale);
    while (physicsAccum >= FIXED_DT) {
      stepGame(state, combined, FIXED_DT, Math.random, stepOpts);
      physicsAccum -= FIXED_DT;
      if (state.events.length > 0) {
        audio.handleEvents(state.events);
        for (const ev of state.events) {
          if (ev.type === 'cinematic' && cinematics.trigger(ev)) {
            if (
              ev.kind !== 'kickback_save' &&
              ev.kind !== 'spinner_rip' &&
              ev.kind !== 'toy_smash' &&
              ev.kind !== 'upper_deck_drop'
            ) {
              audio.handleEvents([{ type: 'cinematic' }]);
            }
          }
        }
      }
    }
    renderAlpha = Math.max(0, Math.min(1, physicsAccum / FIXED_DT));
  }

  if (renderer3d) {
    renderer3d.render(state, cinemaFrame, renderAlpha);
  } else if (ctx2d) {
    renderPinballTable(ctx2d, state);
  }

  updateHud(combined, cinemaFrame);
  requestAnimationFrame(gameLoop);
}

handleResize();
updateQualityButton();
buildMachineSelector();
renderLeaderboards();
requestAnimationFrame(gameLoop);
