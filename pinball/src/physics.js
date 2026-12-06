import {
  AIR_DRAG,
  BALL_RADIUS,
  BALL_SAVER_DURATION,
  DEFAULT_HIGH_SCORES,
  FIXED_DT,
  FLIPPER_SPEED_DOWN,
  FLIPPER_SPEED_UP,
  GRAVITY,
  HIGH_SCORE_STORAGE_KEY,
  MAX_BALL_SPEED,
  NUDGE_DECAY,
  NUDGE_IMPULSE_X,
  NUDGE_IMPULSE_Y,
  PLUNGER_MAX_SPEED,
  PLUNGER_MIN_SPEED,
  SCORES,
  SUBSTEPS,
  TABLE_HEIGHT,
  TILT_LOCK_THRESHOLD,
  TILT_WARNING_THRESHOLD,
} from './constants.js';
import { createTableDefinition } from './table.js';

let nextBallId = 1;

// Pre-allocated collision-normal scratch buffer to avoid GC churn inside 960Hz substeps
const MAX_SCRATCH_CONTACTS = 16;
const _contactPool = Array.from({ length: MAX_SCRATCH_CONTACTS }, () => ({ nx: 0, ny: 0 }));
let _contactCount = 0;

function resetContacts() {
  _contactCount = 0;
}

function pushContact(nx, ny) {
  if (_contactCount < MAX_SCRATCH_CONTACTS) {
    const slot = _contactPool[_contactCount];
    slot.nx = nx;
    slot.ny = ny;
    _contactCount += 1;
  }
}

export function createBall(x, y, vx = 0, vy = 0, inPlayfield = false) {
  return {
    id: nextBallId++,
    x,
    y,
    z: 0,
    prevX: x,
    prevY: y,
    prevZ: 0,
    vx,
    vy,
    r: BALL_RADIUS,
    inPlayfield,
    layer: 'ground', // 'ground' | 'ramp'
    rampId: null,
    rampDist: 0,
    rampCooldown: 0,
    stuckTimer: 0,
    scoopHoldTimer: 0,
    scoopCooldown: 0,
    movingTargetCooldown: 0,
    bashCooldown: 0,
    discCooldown: 0,
    kickbackCooldown: 0,
    wallSoundCooldown: 0,
    pinchFrames: 0,
    rolloverCooldowns: [0, 0, 0, 0],
    spinnerCooldowns: [0, 0],
    trail: [],
  };
}

export function getMovingTargetSegment(movingTarget, elapsed) {
  if (!movingTarget) return null;
  const cx = movingTarget.baseX + Math.sin(elapsed * movingTarget.speed) * movingTarget.ampX;
  return {
    cx,
    cy: movingTarget.y,
    x1: cx - movingTarget.halfWidth,
    y1: movingTarget.y,
    x2: cx + movingTarget.halfWidth,
    y2: movingTarget.y,
    r: movingTarget.r,
  };
}

export function createGameState(tableOrMachineId = 'cybergrid') {
  const table =
    typeof tableOrMachineId === 'string'
      ? createTableDefinition(tableOrMachineId)
      : tableOrMachineId;

  const ball = createBall(table.plunger.x, table.plunger.restY - BALL_RADIUS, 0, 0, false);
  const flipperStates = table.flippers.map((f) => ({
    id: f.id,
    side: f.side,
    angle: f.restAngle,
    omega: 0,
    active: false,
    powerTimer: 0,
  }));

  const mg = table.machine.minigame;
  const maxHp = table.bashToy ? table.bashToy.maxHp : 3;

  return {
    table,
    machineId: table.machine ? table.machine.id : 'cybergrid',
    phase: 'ready', // 'ready' | 'playing' | 'bonus' | 'gameover'
    score: 0,
    bonusBank: 0,
    ballNumber: 1,
    totalBalls: 3,
    extraBallsEarned: 0,
    extraBallsRemaining: 0,
    multiplier: 1,
    balls: [ball],
    flipperStates,
    flippers: {
      left: flipperStates[0],
      right: flipperStates[1],
      prevLeftInput: false,
      prevRightInput: false,
    },
    plunger: {
      pull: 0,
      pulling: false,
      wasPulling: false,
    },
    launch: {
      phase: 'idle', // 'idle' | 'pullback' | 'aiming' | 'launched'
      pullbackElapsed: 0,
      pullbackDuration: 0.52,
      aimElapsed: 0,
      meterPos: 0.12,
      meterDir: 1,
      meterSpeed: 1.55,
      lastGrade: null,
      celebrationTimer: 0,
      prevTriggerInput: false,
    },
    starLit: [false, false, false, false],
    dropTargetsDown: [false, false, false],
    dropResetTimer: 0,
    rightTargetsLit: [false, false, false],
    rightResetTimer: 0,
    wheelWedges: [false, false, false, false, false, false, false, false],
    bashToy: {
      hp: maxHp,
      maxHp,
      openTimer: 0,
      recoil: 0,
      brokenCount: 0,
    },
    spinnerDisc: {
      angle: 0,
      angularVel: 1.2,
    },
    kickbackLit: true,
    multiballReady: false,
    skillShotReady: false,
    skillShotTimer: 0,
    ballSaverTimer: 0,
    centerPostTimer: 0,
    bonusTimer: 0,
    lastBonusAward: 0,
    rampCharge: 0,
    rampComboTimer: 0,
    rampStreak: 0,
    mode: {
      active: false,
      id: mg.id,
      name: mg.name,
      progress: 0,
      goal: mg.goal,
      unit: mg.unit,
      timeLeft: 0,
      duration: mg.duration,
      reward: mg.reward,
      completedCount: 0,
      nodesLit: [false, false, false, false],
    },
    stats: {
      ramps: 0,
      targets: 0,
      bumpers: 0,
      toyHits: 0,
      upperDeckHits: 0,
      perfectLaunches: 0,
      modesWon: 0,
      maxCombo: 0,
      pointsBySource: {
        bumpers: 0,
        ramps: 0,
        targets: 0,
        modes: 0,
        skill: 0,
      },
    },
    nudge: {
      heat: 0,
      warned: false,
      tilted: false,
      shakeX: 0,
      shakeY: 0,
      shakeTimer: 0,
    },
    flashTimers: {
      bumpers: table.bumpers.map(() => 0),
      upperBumpers: table.upperDeck ? table.upperDeck.bumpers.map(() => 0) : [],
      slings: [0, 0],
      dropTargets: [0, 0, 0],
      rightTargets: [0, 0, 0],
      scoop: 0,
      movingTarget: 0,
      bashToy: 0,
      kickback: 0,
      rollovers: [0, 0, 0, 0],
    },
    spinners: [
      { angle: 0, angularVel: 0, accum: 0 },
      { angle: 0, angularVel: 0, accum: 0 },
    ],
    popups: [],
    particles: [],
    callout: {
      text: `${(table.machine ? table.machine.name : 'PINBALL').toUpperCase()}`,
      subtext: mg.triggerDesc,
      timer: 4,
    },
    events: [],
    elapsed: 0,
  };
}

export function startNewGame(stateOrMachineId) {
  const table =
    typeof stateOrMachineId === 'string'
      ? createTableDefinition(stateOrMachineId)
      : stateOrMachineId.table;
  const fresh = createGameState(table);
  fresh.phase = 'playing';
  fresh.callout = {
    text: `${table.machine.name.toUpperCase()} — BALL 1`,
    subtext: table.machine.minigame.triggerDesc,
    timer: 3.5,
  };
  return fresh;
}

export function rotateStarLights(starLit, direction) {
  const next = [...starLit];
  if (direction > 0) {
    const last = next[next.length - 1];
    for (let i = next.length - 1; i > 0; i -= 1) {
      next[i] = next[i - 1];
    }
    next[0] = last;
  } else {
    const first = next[0];
    for (let i = 0; i < next.length - 1; i += 1) {
      next[i] = next[i + 1];
    }
    next[next.length - 1] = first;
  }
  return next;
}

function setCallout(state, text, subtext = '', duration = 2.6) {
  state.callout = { text, subtext, timer: duration };
}

function addScore(state, basePoints, x, y, color = '#fde047', labelPrefix = '', source = 'targets') {
  const pts = Math.round(basePoints * state.multiplier);
  state.score += pts;
  state.bonusBank += Math.round(basePoints * 0.25);
  if (state.stats.pointsBySource[source] !== undefined) {
    state.stats.pointsBySource[source] += pts;
  }

  const threshold = (state.extraBallsEarned + 1) * SCORES.EXTRA_BALL_SCORE;
  if (state.score >= threshold) {
    state.extraBallsEarned += 1;
    state.extraBallsRemaining += 1;
    setCallout(state, 'EXTRA BALL EARNED!', `${threshold.toLocaleString()} PTS MILESTONE`, 3.2);
    state.events.push({ type: 'extraBall' });
  }

  if (x != null && y != null) {
    state.popups.push({
      x,
      y,
      text: `${labelPrefix}+${pts.toLocaleString()}`,
      color,
      life: 0.9,
      maxLife: 0.9,
    });
  }
  return pts;
}

function spawnParticles(state, x, y, color, count = 10, rng = Math.random) {
  const maxParticles = 56;
  const budget = Math.max(0, maxParticles - state.particles.length);
  const actualCount = Math.min(count, budget);
  for (let i = 0; i < actualCount; i += 1) {
    const angle = rng() * Math.PI * 2;
    const speed = 80 + rng() * 260;
    state.particles.push({
      x,
      y,
      z: 10 + rng() * 14,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      vz: 90 + rng() * 160,
      color,
      size: 2.2 + rng() * 3.2,
      life: 0.45 + rng() * 0.35,
      maxLife: 0.8,
    });
  }
}

export function lightWheelWedge(state, wedgeIndex, rng = Math.random) {
  if (wedgeIndex < 0 || wedgeIndex >= 8) return false;
  if (state.wheelWedges[wedgeIndex]) return false;
  state.wheelWedges[wedgeIndex] = true;

  if (state.wheelWedges.every(Boolean)) {
    state.wheelWedges = [false, false, false, false, false, false, false, false];
    state.centerPostTimer = Math.max(state.centerPostTimer, 25);
    state.ballSaverTimer = Math.max(state.ballSaverTimer, 14);
    const pts = addScore(state, SCORES.WIZARD_MODE, 295, 520, '#fde047', 'WIZARD ', 'modes');
    setCallout(state, 'WIZARD MODE UNLEASHED!', `+${pts.toLocaleString()} · 3-BALL FRENZY!`, 4.2);
    spawnParticles(state, 295, 520, '#fde047', 40, rng);

    const sc = state.table.scoop;
    while (state.balls.length < 3) {
      const extra = createBall(
        sc.x + (state.balls.length % 2 === 0 ? -36 : 36),
        sc.y + 42,
        (state.balls.length % 2 === 0 ? -240 : 240) + (rng() - 0.5) * 80,
        -520 - rng() * 120,
        true
      );
      extra.scoopCooldown = 1.8;
      state.balls.push(extra);
    }

    state.events.push({ type: 'wizardMode' });
    state.events.push({
      type: 'cinematic',
      kind: 'wizard_mode',
      x: 295,
      y: 520,
      z: 36,
      title: 'WIZARD MODE!',
      subtext: 'ALL 8 WHEEL WEDGES LIT — 3-BALL FRENZY!',
    });
    return true;
  }
  return false;
}

export function startMinigame(state, rng = Math.random) {
  if (state.mode.active) return false;
  state.mode.active = true;
  state.mode.progress = 0;
  state.mode.timeLeft = state.mode.duration;
  state.mode.nodesLit = [false, false, false, false];
  state.rampCharge = 0;
  state.centerPostTimer = Math.max(state.centerPostTimer, 16);

  setCallout(state, `${state.mode.name} STARTED!`, 'CENTER SAVE POST UP!', 3.4);
  spawnParticles(state, 295, 420, state.table.machine.theme.gold, 28, rng);
  state.events.push({ type: 'modeStart', id: state.mode.id });
  state.events.push({
    type: 'cinematic',
    kind: 'mode_start',
    x: state.table.scoop.x,
    y: state.table.scoop.y,
    z: 30,
    title: state.mode.name,
    subtext: state.table.machine.minigame.triggerDesc,
  });
  return true;
}

function advanceMinigame(state, eventKind, amount = 1, x = 295, y = 360, rng = Math.random) {
  if (!state.mode.active) return;

  if (state.mode.id === 'virus_purge') {
    let nodeIdx = -1;
    if (eventKind === 'rollover') nodeIdx = 0;
    else if (eventKind === 'ramp_0') nodeIdx = 1;
    else if (eventKind === 'ramp_1') nodeIdx = 2;
    else if (eventKind === 'bumper' || eventKind === 'toy' || eventKind === 'target') nodeIdx = 3;

    if (nodeIdx >= 0 && !state.mode.nodesLit[nodeIdx]) {
      state.mode.nodesLit[nodeIdx] = true;
      state.mode.progress = state.mode.nodesLit.filter(Boolean).length;
      addScore(state, 1500, x, y - 16, '#22d3ee', 'NODE ', 'modes');
    }
  } else if (state.mode.id === 'cannon_frenzy') {
    if (
      eventKind === 'toy' ||
      eventKind === 'bumper' ||
      eventKind === 'ramp_0' ||
      eventKind === 'ramp_1' ||
      eventKind === 'target'
    ) {
      state.mode.progress = Math.min(state.mode.goal, state.mode.progress + amount);
      addScore(state, 1200, x, y - 16, '#f59e0b', 'CANNON ', 'modes');
    }
  } else if (state.mode.id === 'summit_rush') {
    state.mode.progress = Math.min(state.mode.goal, state.mode.progress + amount);
    addScore(state, Math.round(amount * 0.4), x, y - 16, '#e6be5a', 'CLIMB ', 'modes');
  }

  if (state.mode.progress >= state.mode.goal) {
    state.mode.active = false;
    state.mode.completedCount += 1;
    state.stats.modesWon += 1;
    const rewardPts = addScore(state, state.mode.reward, 295, 360, '#fde047', 'JACKPOT ', 'modes');
    setCallout(state, `${state.mode.name} CLEARED!`, `+${rewardPts.toLocaleString()} JACKPOT!`, 3.6);
    spawnParticles(state, 295, 360, '#fde047', 32, rng);
    state.events.push({ type: 'modeComplete', id: state.mode.id });
  }
}

export function triggerNudge(state, dirX = 0, dirY = -1, rng = Math.random) {
  if (state.phase !== 'playing' || state.nudge.tilted) return false;

  state.nudge.heat += 1.05;
  state.nudge.shakeX = (dirX !== 0 ? dirX : rng() < 0.5 ? -1 : 1) * 7;
  state.nudge.shakeY = dirY * 5;
  state.nudge.shakeTimer = 0.22;

  for (const ball of state.balls) {
    if (ball.inPlayfield && ball.scoopHoldTimer <= 0 && ball.layer === 'ground') {
      ball.vx += dirX * NUDGE_IMPULSE_X + (rng() - 0.5) * 30;
      ball.vy += dirY * NUDGE_IMPULSE_Y;
    }
  }

  if (state.nudge.heat >= TILT_LOCK_THRESHOLD) {
    state.nudge.tilted = true;
    for (const fs of state.flipperStates) fs.active = false;
    setCallout(state, 'TILT!', 'FLIPPERS LOCKED UNTIL DRAIN', 3.5);
    state.events.push({ type: 'tilt' });
  } else if (state.nudge.heat >= TILT_WARNING_THRESHOLD) {
    state.nudge.warned = true;
    setCallout(state, 'DANGER — WARNING!', 'EASY ON THE TABLE!', 1.8);
    state.events.push({ type: 'nudgeWarn' });
  } else {
    state.events.push({ type: 'nudge' });
  }
  return true;
}

function clampSpeed(ball) {
  const speedSq = ball.vx * ball.vx + ball.vy * ball.vy;
  if (speedSq > MAX_BALL_SPEED * MAX_BALL_SPEED) {
    const scale = MAX_BALL_SPEED / Math.sqrt(speedSq);
    ball.vx *= scale;
    ball.vy *= scale;
  }
}

function resolveSegmentCollision(ball, x1, y1, x2, y2, segRadius, restitution, recordContacts = false) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0) {
    t = Math.max(0, Math.min(1, ((ball.x - x1) * dx + (ball.y - y1) * dy) / lenSq));
  }
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  const nxRaw = ball.x - cx;
  const nyRaw = ball.y - cy;
  const distSq = nxRaw * nxRaw + nyRaw * nyRaw;
  const minDist = ball.r + segRadius;

  if (distSq >= minDist * minDist || distSq === 0) return null;

  const dist = Math.sqrt(distSq);
  const nx = nxRaw / dist;
  const ny = nyRaw / dist;

  if (recordContacts && minDist - dist > 0.12) {
    pushContact(nx, ny);
  }

  ball.x = cx + nx * minDist;
  ball.y = cy + ny * minDist;

  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    const impulse = -(1 + restitution) * vn;
    ball.vx += impulse * nx;
    ball.vy += impulse * ny;
    clampSpeed(ball);
    return { nx, ny, impact: -vn, cx, cy };
  }
  return null;
}

function resolveCircleCollision(ball, cx, cy, cr, restitution, kickSpeed = 0, recordContacts = false) {
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const distSq = dx * dx + dy * dy;
  const minDist = ball.r + cr;
  if (distSq >= minDist * minDist) return null;

  const dist = distSq > 1e-8 ? Math.sqrt(distSq) : 1;
  const nx = distSq > 1e-8 ? dx / dist : 0;
  const ny = distSq > 1e-8 ? dy / dist : -1;

  if (recordContacts && kickSpeed === 0 && minDist - dist > 0.12) {
    pushContact(nx, ny);
  }

  ball.x = cx + nx * minDist;
  ball.y = cy + ny * minDist;

  const vn = ball.vx * nx + ball.vy * ny;
  if (kickSpeed > 0) {
    const outSpeed = Math.max(kickSpeed, Math.abs(vn) * 0.9);
    const tx = -ny;
    const ty = nx;
    const vt = ball.vx * tx + ball.vy * ty;
    ball.vx = nx * outSpeed + tx * vt * 0.45;
    ball.vy = ny * outSpeed + ty * vt * 0.45;
    clampSpeed(ball);
    return { hit: true, impact: outSpeed, nx, ny };
  }

  if (vn < 0) {
    const impulse = -(1 + restitution) * vn;
    ball.vx += impulse * nx;
    ball.vy += impulse * ny;
    clampSpeed(ball);
    return { hit: true, impact: -vn, nx, ny };
  }
  return null;
}

function resolveBoxCollision(ball, boxX, boxY, halfW, halfH, restitution = 0.85) {
  const closestX = Math.max(boxX - halfW, Math.min(boxX + halfW, ball.x));
  const closestY = Math.max(boxY - halfH, Math.min(boxY + halfH, ball.y));
  const dx = ball.x - closestX;
  const dy = ball.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= ball.r * ball.r) return null;

  let nx = 0;
  let ny = 1;
  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    nx = dx / dist;
    ny = dy / dist;
    ball.x = closestX + nx * ball.r;
    ball.y = closestY + ny * ball.r;
  } else {
    // Ball center inside box — push out nearest face
    const ox = halfW + ball.r - Math.abs(ball.x - boxX);
    const oy = halfH + ball.r - Math.abs(ball.y - boxY);
    if (ox < oy) {
      nx = ball.x < boxX ? -1 : 1;
      ny = 0;
      ball.x = boxX + nx * (halfW + ball.r);
    } else {
      nx = 0;
      ny = ball.y < boxY ? -1 : 1;
      ball.y = boxY + ny * (halfH + ball.r);
    }
  }

  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    const impulse = -(1 + restitution) * vn;
    ball.vx += impulse * nx;
    ball.vy += impulse * ny;
    clampSpeed(ball);
    return { hit: true, nx, ny, cx: closestX, cy: closestY };
  }
  return null;
}

function resolveFlipperCollision(ball, flipperDef, flipperState, recordContacts = false) {
  const { x: px, y: py, length, baseRadius, tipRadius } = flipperDef;
  const { angle, omega } = flipperState;

  const tx = px + length * Math.cos(angle);
  const ty = py + length * Math.sin(angle);

  const dx = tx - px;
  const dy = ty - py;
  const lenSq = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((ball.x - px) * dx + (ball.y - py) * dy) / lenSq));

  const cx = px + t * dx;
  const cy = py + t * dy;
  const rFlip = baseRadius + t * (tipRadius - baseRadius);

  const nxRaw = ball.x - cx;
  const nyRaw = ball.y - cy;
  const distSq = nxRaw * nxRaw + nyRaw * nyRaw;
  const minDist = ball.r + rFlip;

  if (distSq >= minDist * minDist || distSq < 1e-10) return false;

  const dist = Math.sqrt(distSq);
  const nx = nxRaw / dist;
  const ny = nyRaw / dist;

  if (recordContacts && minDist - dist > 0.12) {
    pushContact(nx, ny);
  }

  ball.x = cx + nx * minDist;
  ball.y = cy + ny * minDist;

  // Preserve crisp solenoid snap across the full 42ms stroke window so balls meeting the
  // bat right at top-of-stroke still fire cleanly instead of dying limp, while scaling
  // impulse transfer by realistic bat-to-ball mass ratio across base -> mid -> tip.
  const upSign = flipperDef.side === 'left' ? -1 : 1;
  const inSolenoidWindow =
    flipperState.active && (flipperState.powerTimer || 0) > 0 && ny < 0.25;
  const effectiveOmega =
    inSolenoidWindow && Math.abs(omega) < FLIPPER_SPEED_UP * 0.7
      ? upSign * FLIPPER_SPEED_UP * 0.85
      : omega;
  const transferOmega = effectiveOmega * 0.64;

  const rx = cx - px;
  const ry = cy - py;
  const surfVx = -transferOmega * ry;
  const surfVy = transferOmega * rx;

  const relVx = ball.vx - surfVx;
  const relVy = ball.vy - surfVy;
  const vn = relVx * nx + relVy * ny;

  if (vn < 0) {
    const movingUp =
      (flipperDef.side === 'left' && transferOmega < -1) ||
      (flipperDef.side === 'right' && transferOmega > 1);
    const restitution = movingUp ? 0.64 : 0.2;
    const impulse = -(1 + restitution) * vn;
    ball.vx += impulse * nx;
    ball.vy += impulse * ny;

    if (movingUp) {
      ball.vx += surfVx * 0.2;
      ball.vy += surfVy * 0.2;
    }

    clampSpeed(ball);
    return true;
  }
  return false;
}

function updateFlippers(state, input, subDt) {
  const tilted = state.nudge.tilted;
  const leftPressed = !tilted && Boolean(input.left);
  const rightPressed = !tilted && Boolean(input.right);

  const leftJustPressed = leftPressed && !state.flippers.prevLeftInput;
  const rightJustPressed = rightPressed && !state.flippers.prevRightInput;

  if (leftJustPressed) {
    state.starLit = rotateStarLights(state.starLit, -1);
    state.events.push({ type: 'flipper', side: 'left' });
  } else if (!leftPressed && state.flippers.prevLeftInput) {
    state.events.push({ type: 'flipperRelease', side: 'left' });
  }

  if (rightJustPressed) {
    state.starLit = rotateStarLights(state.starLit, 1);
    state.events.push({ type: 'flipper', side: 'right' });
  } else if (!rightPressed && state.flippers.prevRightInput) {
    state.events.push({ type: 'flipperRelease', side: 'right' });
  }

  state.flippers.prevLeftInput = leftPressed;
  state.flippers.prevRightInput = rightPressed;

  for (let i = 0; i < state.table.flippers.length; i += 1) {
    const def = state.table.flippers[i];
    const fState = state.flipperStates[i];
    const pressed = def.side === 'left' ? leftPressed : rightPressed;
    const justPressed = def.side === 'left' ? leftJustPressed : rightJustPressed;
    fState.active = pressed;

    if (justPressed) {
      fState.powerTimer = 0.042;
    } else if (!pressed) {
      fState.powerTimer = 0;
    } else {
      fState.powerTimer = Math.max(0, (fState.powerTimer || 0) - subDt);
    }

    const target = pressed ? def.activeAngle : def.restAngle;
    const diff = target - fState.angle;
    const speed = pressed ? FLIPPER_SPEED_UP : FLIPPER_SPEED_DOWN;
    const maxStep = speed * subDt;

    if (Math.abs(diff) <= maxStep) {
      fState.omega = diff / subDt;
      fState.angle = target;
    } else {
      const step = Math.sign(diff) * maxStep;
      fState.angle += step;
      fState.omega = step / subDt;
    }
  }
}

export function sampleRampPoint(ramp, dist) {
  const pts = ramp.samples || ramp.path;
  let remaining = Math.max(0, Math.min(ramp.totalLength, dist));
  for (let i = 0; i < ramp.segLengths.length; i += 1) {
    const segLen = ramp.segLengths[i];
    if (remaining <= segLen || i === ramp.segLengths.length - 1) {
      const t = segLen > 0 ? remaining / segLen : 0;
      const a = pts[i];
      const b = pts[i + 1];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: (a.z || 0) + ((b.z || 0) - (a.z || 0)) * t,
      };
    }
    remaining -= segLen;
  }
  const last = pts[pts.length - 1];
  return { x: last.x, y: last.y, z: last.z || 0 };
}

function stepRampBall(state, ball, subDt, rng) {
  const ramp =
    ball.rampId === 'upper-return' && state.table.upperDeck
      ? state.table.upperDeck.returnRamp
      : state.table.ramps.find((r) => r.id === ball.rampId);
  if (!ramp) {
    ball.layer = 'ground';
    ball.z = 0;
    return;
  }

  // Slope-aware wireform speed: slightly decelerate on steep climbs, accelerate on drops
  const curPt = sampleRampPoint(ramp, ball.rampDist);
  const aheadDist = Math.min(ramp.totalLength, ball.rampDist + 18);
  const aheadPt = sampleRampPoint(ramp, aheadDist);
  const span = Math.max(1, aheadDist - ball.rampDist);
  const slopeZ = (aheadPt.z - curPt.z) / span; // + climbing, - descending
  const slopeFactor = Math.max(0.82, Math.min(1.28, 1.0 - slopeZ * 0.45));

  ball.rampDist += ramp.speed * slopeFactor * subDt;
  if (ball.rampDist >= ramp.totalLength) {
    const pts = ramp.samples || ramp.path;
    const endPt = pts[pts.length - 1];
    ball.x = endPt.x;
    ball.y = endPt.y;
    ball.rampId = null;
    ball.rampDist = 0;

    if (ramp.dropsToUpperDeck && state.table.upperDeck) {
      const deck = state.table.upperDeck;
      ball.layer = 'upper_deck';
      ball.z = deck.z;
      ball.vx = ramp.exitVx;
      ball.vy = ramp.exitVy;
      ball.upperDeckTimer = 0;
      setCallout(state, `${deck.name}!`, '2ND LEVEL MINI-PLAYFIELD!', 2.2);
      spawnParticles(state, ball.x, ball.y, deck.color, 14, rng);
      state.events.push({
        type: 'cinematic',
        kind: 'upper_deck_drop',
        ballId: ball.id,
        x: ball.x,
        y: ball.y,
        z: deck.z,
      });
      return;
    }

    ball.z = 0;
    ball.vx = ramp.exitVx;
    ball.vy = ramp.exitVy;
    ball.layer = 'ground';
    ball.rampCooldown = 0.6;
    return;
  }

  const pos = sampleRampPoint(ramp, ball.rampDist);
  ball.x = pos.x;
  ball.y = pos.y;
  ball.z = pos.z;
  ball.vx = 0;
  ball.vy = 0;
}

function stepUpperDeckBall(state, ball, subDt, rng) {
  const deck = state.table.upperDeck;
  if (!deck) {
    ball.layer = 'ground';
    ball.z = 0;
    return;
  }

  ball.z = deck.z;
  ball.upperDeckTimer = (ball.upperDeckTimer || 0) + subDt;
  ball.vy += GRAVITY * 0.8 * subDt;
  ball.vx *= AIR_DRAG;
  ball.vy *= AIR_DRAG;
  ball.x += ball.vx * subDt;
  ball.y += ball.vy * subDt;

  const { left, right, top } = deck.bounds;
  const ex = deck.exitHole;
  // Upper deck perimeter + angled bottom funnel walls straight into exitHole
  const deckWalls = [
    { x1: left, y1: top, x2: right, y2: top },
    { x1: left, y1: top, x2: left, y2: 214 },
    { x1: right, y1: top, x2: right, y2: 214 },
    { x1: left, y1: 214, x2: ex.x - 14, y2: ex.y + 12 },
    { x1: right, y1: 214, x2: ex.x + 14, y2: ex.y + 12 },
  ];
  for (const w of deckWalls) {
    resolveSegmentCollision(ball, w.x1, w.y1, w.x2, w.y2, 3, 0.55);
  }

  // 2 Rooftop Mini-Bumpers
  for (let i = 0; i < deck.bumpers.length; i += 1) {
    const b = deck.bumpers[i];
    const hit = resolveCircleCollision(ball, b.x, b.y, b.r, 0.75, b.kickSpeed);
    if (hit && !state.nudge.tilted) {
      state.flashTimers.upperBumpers[i] = 0.22;
      state.stats.upperDeckHits += 1;
      addScore(state, SCORES.UPPER_DECK_BUMPER, b.x, b.y - b.r, b.color, 'DECK ', 'ramps');
      spawnParticles(state, b.x, b.y, b.color, 10, rng);
      state.events.push({ type: 'bumper', index: i });
      advanceMinigame(state, 'bumper', state.mode.id === 'summit_rush' ? 800 : 1, b.x, b.y, rng);
    }
  }

  // Exit Drop-Chute (or 6.5s failsafe) -> glide down upper-return wireform to Left Inlane
  const distToExit = Math.hypot(ball.x - ex.x, ball.y - ex.y);
  if (distToExit <= ex.r || ball.upperDeckTimer >= 6.5) {
    addScore(state, SCORES.UPPER_DECK_EXIT, ex.x, ex.y, deck.color, 'EXIT ', 'ramps');
    ball.layer = 'ramp';
    ball.rampId = 'upper-return';
    ball.rampDist = 0;
    ball.upperDeckTimer = 0;
    state.events.push({ type: 'ramp', index: 0 });
  }
}

function handlePlayfieldTriggers(state, ball, rng) {
  const { table } = state;
  const saverSeconds = table.machine ? table.machine.ballSaverSeconds : BALL_SAVER_DURATION;
  const laneName = table.machine ? table.machine.laneLabels.join('-') : 'S-T-A-R';

  if (!ball.inPlayfield && ball.x < table.plunger.laneLeft - 4) {
    ball.inPlayfield = true;
    if (state.ballSaverTimer <= 0 && state.balls.length === 1) {
      state.ballSaverTimer = saverSeconds;
    }
    if (state.balls.length === 1) {
      state.skillShotReady = true;
      state.skillShotTimer = 4.5;
    }
  }

  // Left Outlane Solenoid Kickback
  if (state.kickbackLit && ball.kickbackCooldown <= 0 && table.kickback) {
    const kb = table.kickback;
    const dist = Math.hypot(ball.x - kb.x, ball.y - kb.y);
    if (dist <= kb.r && ball.vy > 0 && !state.nudge.tilted) {
      ball.kickbackCooldown = 1.0;
      ball.vy = -1080;
      ball.vx = 18;
      state.kickbackLit = false;
      state.flashTimers.kickback = 0.5;
      addScore(state, SCORES.KICKBACK_SAVE, kb.x + 20, kb.y - 20, '#34d399', 'KICKBACK ', 'skill');
      setCallout(state, 'KICKBACK SAVED!', 'COMPLETE RIGHT TARGETS TO RELIGHT', 2.4);
      spawnParticles(state, kb.x, kb.y, '#34d399', 16, rng);
      state.events.push({ type: 'kickback' });
      state.events.push({
        type: 'cinematic',
        kind: 'kickback_save',
        x: kb.x,
        y: kb.y,
        z: 16,
      });
    }
  }

  // Spinning Medallion Disc (imparts chaotic swirl + points)
  if (table.spinnerDisc && ball.discCooldown <= 0) {
    const disc = table.spinnerDisc;
    const dist = Math.hypot(ball.x - disc.x, ball.y - disc.y);
    if (dist <= disc.r + ball.r * 0.4) {
      ball.discCooldown = 0.45;
      const spinDir = state.spinnerDisc.angularVel >= 0 ? 1 : -1;
      ball.vx += spinDir * 145;
      ball.vy -= 110;
      state.spinnerDisc.angularVel = Math.min(18, Math.abs(state.spinnerDisc.angularVel) + 7.5);
      addScore(state, SCORES.DISC_SPIN, disc.x, disc.y - 20, disc.accent, `${disc.label} `, 'targets');
      lightWheelWedge(state, 6, rng);
      state.events.push({ type: 'spinner' });
    }
  }

  // Elevated 3D Wireform Ramp Entry Gates
  if (ball.rampCooldown <= 0 && !state.nudge.tilted) {
    for (let rIdx = 0; rIdx < table.ramps.length; rIdx += 1) {
      const ramp = table.ramps[rIdx];
      const dist = Math.hypot(ball.x - ramp.entry.x, ball.y - ramp.entry.y);
      if (dist <= ramp.entry.r && ball.vy <= ramp.entry.minVy) {
        ball.layer = 'ramp';
        ball.rampId = ramp.id;
        ball.rampDist = 0;
        ball.z = 4;
        state.stats.ramps += 1;

        if (state.rampComboTimer > 0) {
          state.rampStreak += 1;
        } else {
          state.rampStreak = 1;
        }
        state.rampComboTimer = 6.5;
        state.stats.maxCombo = Math.max(state.stats.maxCombo, state.rampStreak);

        const basePts = state.rampStreak > 1 ? SCORES.RAMP_COMBO : SCORES.RAMP_BASE;
        addScore(
          state,
          basePts,
          ramp.entry.x,
          ramp.entry.y - 16,
          ramp.color,
          state.rampStreak > 1 ? `${state.rampStreak}X COMBO ` : `${ramp.name} `,
          'ramps'
        );
        spawnParticles(state, ramp.entry.x, ramp.entry.y, ramp.color, 18, rng);
        state.events.push({ type: 'ramp', index: rIdx });

        lightWheelWedge(state, rIdx === 0 ? 0 : 1, rng);

        if (state.rampStreak >= 2) {
          state.events.push({
            type: 'cinematic',
            kind: 'ramp_hero',
            ballId: ball.id,
            x: ramp.entry.x,
            y: ramp.entry.y,
            z: 45,
            title: `${state.rampStreak}X RAMP COMBO!`,
            subtext: `${ramp.name} SKYWAY`,
          });
        }

        if (!state.mode.active) {
          state.rampCharge += 1;
          if (state.rampCharge >= 2) {
            startMinigame(state, rng);
          } else {
            setCallout(state, `${ramp.name}!`, `1 MORE RAMP FOR ${state.mode.name}!`, 2.2);
          }
        } else {
          advanceMinigame(
            state,
            `ramp_${rIdx}`,
            state.mode.id === 'summit_rush' ? 2500 : 1,
            ramp.entry.x,
            ramp.entry.y,
            rng
          );
        }
        return;
      }
    }
  }

  // Top 4 Rollovers
  for (let i = 0; i < table.rollovers.length; i += 1) {
    if (ball.rolloverCooldowns[i] > 0) continue;
    const ro = table.rollovers[i];
    const distSq = (ball.x - ro.x) ** 2 + (ball.y - ro.y) ** 2;
    if (distSq <= (ro.r + ball.r * 0.5) ** 2) {
      ball.rolloverCooldowns[i] = 0.45;
      state.flashTimers.rollovers[i] = 0.35;
      const wasLit = state.starLit[i];
      state.starLit[i] = true;

      if (state.skillShotReady) {
        state.skillShotReady = false;
        addScore(state, SCORES.SKILL_SHOT, ro.x, ro.y, '#38bdf8', 'SKILL SHOT ', 'skill');
        setCallout(state, 'SKILL SHOT!', `+${(SCORES.SKILL_SHOT * state.multiplier).toLocaleString()}`, 2.4);
        spawnParticles(state, ro.x, ro.y, '#38bdf8', 16, rng);
        state.events.push({ type: 'skillShot' });
      } else {
        addScore(state, wasLit ? SCORES.ROLLOVER_LIT : SCORES.ROLLOVER_NEW, ro.x, ro.y, '#a7f3d0', '', 'targets');
        state.events.push({ type: 'rollover', index: i });
      }

      advanceMinigame(state, 'rollover', 500, ro.x, ro.y, rng);

      if (state.starLit.every(Boolean)) {
        state.starLit = [false, false, false, false];
        if (state.multiplier === 1) state.multiplier = 2;
        else if (state.multiplier === 2) state.multiplier = 3;
        else if (state.multiplier === 3) state.multiplier = 5;
        addScore(state, SCORES.STAR_COMPLETE, 295, 160, '#fde047', `${laneName} `, 'targets');
        setCallout(state, `${state.multiplier}X MULTIPLIER!`, `${laneName} LANES COMPLETE`, 2.8);
        spawnParticles(state, 295, 148, '#fde047', 22, rng);
        lightWheelWedge(state, 5, rng);
        state.events.push({ type: 'multiplierUp', multiplier: state.multiplier });
      }
    }
  }

  // Orbit Spinners
  for (let i = 0; i < table.spinners.length; i += 1) {
    if (ball.spinnerCooldowns[i] > 0) continue;
    const sp = table.spinners[i];
    if (
      ball.x >= sp.x1 &&
      ball.x <= sp.x2 &&
      Math.abs(ball.y - sp.cy) <= ball.r + 4 &&
      Math.abs(ball.vy) > 90
    ) {
      ball.spinnerCooldowns[i] = 0.25;
      const spinPower = Math.min(48, Math.abs(ball.vy) * 0.055);
      state.spinners[i].angularVel = Math.max(state.spinners[i].angularVel, spinPower);
      state.events.push({ type: 'spinner' });
      if (spinPower >= 30) {
        state.events.push({
          type: 'cinematic',
          kind: 'spinner_rip',
          x: sp.cx,
          y: sp.cy,
          z: 22,
        });
      }
    }
  }

  // Scoop (Saucer hole)
  if (ball.scoopCooldown <= 0 && ball.scoopHoldTimer <= 0) {
    const sc = table.scoop;
    const dx = ball.x - sc.x;
    const dy = ball.y - sc.y;
    const dist = Math.hypot(dx, dy);
    const speed = Math.hypot(ball.vx, ball.vy);
    if (dist < sc.r + 2 && speed < 1020) {
      ball.x = sc.x;
      ball.y = sc.y;
      ball.vx = 0;
      ball.vy = 0;
      ball.scoopHoldTimer = 0.7;
      state.flashTimers.scoop = 0.8;
      lightWheelWedge(state, 3, rng);

      if (state.skillShotReady) {
        state.skillShotReady = false;
        addScore(state, SCORES.SKILL_SHOT, sc.x, sc.y - 16, '#38bdf8', 'SKILL ', 'skill');
      }

      if (state.multiballReady && state.balls.length === 1) {
        state.multiballReady = false;
        state.centerPostTimer = Math.max(state.centerPostTimer, 18);
        addScore(state, SCORES.SCOOP_MULTIBALL, sc.x, sc.y, '#f43f5e', 'MULTIBALL ', 'modes');
        setCallout(state, 'MULTIBALL FRENZY!', '2 BALLS + CENTER SAVE POST UP!', 3.6);
        spawnParticles(state, sc.x, sc.y, '#f43f5e', 30, rng);
        state.events.push({ type: 'multiball' });
        state.events.push({
          type: 'cinematic',
          kind: 'multiball_launch',
          x: sc.x,
          y: sc.y,
          z: 24,
          title: 'MULTIBALL FRENZY!',
          subtext: `${sc.label} LOCK RELEASED`,
        });

        const extra = createBall(
          Math.min(520, sc.x + 34),
          sc.y + 42,
          (sc.x > 300 ? -240 : 240) + (rng() - 0.5) * 80,
          -620 - rng() * 120,
          true
        );
        extra.scoopCooldown = 1.6;
        state.balls.push(extra);
        state.ballSaverTimer = Math.max(state.ballSaverTimer, 8.0);
      } else {
        addScore(state, SCORES.SCOOP_HIT, sc.x, sc.y, '#fde047', `${sc.label} `, 'modes');
        if (!state.mode.active && state.rampCharge >= 1) {
          startMinigame(state, rng);
        } else {
          setCallout(state, `${sc.label} SCOOP BONUS!`, 'SHOOT RAMPS & BASH TOY!', 2.4);
          state.events.push({ type: 'scoop' });
        }
        spawnParticles(state, sc.x, sc.y, '#fde047', 16, rng);
      }
    }
  }
}

function handleBallToBallCollisions(balls) {
  for (let i = 0; i < balls.length; i += 1) {
    for (let j = i + 1; j < balls.length; j += 1) {
      const a = balls[i];
      const b = balls[j];
      if (a.scoopHoldTimer > 0 || b.scoopHoldTimer > 0) continue;
      if (a.layer !== 'ground' || b.layer !== 'ground') continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;
      const minDist = a.r + b.r;
      if (distSq >= minDist * minDist || distSq < 1e-8) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) * 0.5;

      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const jImp = -0.92 * vn;
        a.vx -= jImp * nx;
        a.vy -= jImp * ny;
        b.vx += jImp * nx;
        b.vy += jImp * ny;
      }
    }
  }
}

function stepPhysicsSubstep(state, input, subDt, rng) {
  const { table } = state;
  const gravity = GRAVITY * (table.machine ? table.machine.gravityScale : 1.0);
  const saverSeconds = table.machine ? table.machine.ballSaverSeconds : BALL_SAVER_DURATION;

  updateFlippers(state, input, subDt);

  const plungerY =
    table.plunger.restY +
    state.plunger.pull * (table.plunger.maxPullY - table.plunger.restY);

  const movingSeg = getMovingTargetSegment(table.movingTarget, state.elapsed);

  for (const ball of state.balls) {
    if (ball.scoopHoldTimer > 0) {
      ball.scoopHoldTimer -= subDt;
      if (ball.scoopHoldTimer <= 0) {
        ball.scoopHoldTimer = 0;
        ball.scoopCooldown = 1.4;
        const kickAngle = Math.PI / 2 + (rng() - 0.5) * 0.7; // eject toward playfield/flippers cleanly
        const kickSpeed = 520 + rng() * 120;
        ball.vx = Math.cos(kickAngle) * kickSpeed;
        ball.vy = Math.sin(kickAngle) * kickSpeed;
        state.events.push({ type: 'scoopEject' });
      }
      continue;
    }

    if (ball.layer === 'ramp') {
      stepRampBall(state, ball, subDt, rng);
      continue;
    }

    if (ball.layer === 'upper_deck') {
      stepUpperDeckBall(state, ball, subDt, rng);
      continue;
    }

    ball.z = 0;
    ball.vy += gravity * subDt;
    ball.vx *= AIR_DRAG;
    ball.vy *= AIR_DRAG;

    ball.x += ball.vx * subDt;
    ball.y += ball.vy * subDt;

    if (ball.x > table.plunger.laneLeft && ball.y + ball.r > plungerY) {
      ball.y = plungerY - ball.r;
      if (ball.vy > 0) ball.vy = -ball.vy * 0.2;
      ball.vx *= 0.92;
    }

    // Destructible 3D Bash Toy (Crate / Vault)
    if (table.bashToy) {
      const bt = table.bashToy;
      const hit = resolveBoxCollision(ball, bt.x, bt.y, bt.halfW, bt.halfH, 0.88);
      if (hit && ball.bashCooldown <= 0 && !state.nudge.tilted) {
        ball.bashCooldown = 0.22;
        state.flashTimers.bashToy = 0.3;
        state.bashToy.recoil = 1.0;
        state.stats.toyHits += 1;

        if (state.bashToy.openTimer <= 0) {
          state.bashToy.hp = Math.max(0, state.bashToy.hp - 1);
          if (state.bashToy.hp === 0) {
            state.bashToy.openTimer = 8.0;
            state.bashToy.brokenCount += 1;
            state.multiballReady = true;
            addScore(state, SCORES.BASH_TOY_BREAK, bt.x, bt.y - 26, bt.coreColor, `${bt.label} BREACHED `, 'modes');
            setCallout(state, `${bt.label} BREACHED!`, `MULTIBALL LIT AT ${table.scoop.label} SCOOP!`, 3.4);
            spawnParticles(state, bt.x, bt.y, bt.coreColor, 28, rng);
            lightWheelWedge(state, 2, rng);
            state.events.push({ type: 'bashToyBreak' });
            state.events.push({
              type: 'cinematic',
              kind: 'crate_break',
              x: bt.x,
              y: bt.y,
              z: 24,
              title: `${bt.label} BREACHED!`,
              subtext: `MULTIBALL LIT AT ${table.scoop.label}!`,
            });
            if (!state.mode.active && state.machineId === 'pirate') {
              startMinigame(state, rng);
            }
          } else {
            addScore(state, SCORES.BASH_TOY_HIT, bt.x, bt.y - 20, bt.color, `${bt.label} `, 'targets');
            setCallout(state, `${bt.label} HIT!`, `${state.bashToy.hp} MORE TO BREACH`, 1.8);
            spawnParticles(state, hit.cx, hit.cy, bt.color, 12, rng);
            state.events.push({ type: 'bashToyHit' });
          }
        } else {
          // Bonus hit inside open crate core!
          addScore(state, SCORES.BASH_TOY_HIT * 2, bt.x, bt.y - 24, bt.coreColor, 'CORE ', 'modes');
          spawnParticles(state, bt.x, bt.y, bt.coreColor, 14, rng);
          state.events.push({ type: 'bashToyHit' });
        }
      }
    }

    // Moving Dynamic Toy Target
    if (movingSeg && ball.movingTargetCooldown <= 0) {
      const hit = resolveSegmentCollision(
        ball,
        movingSeg.x1,
        movingSeg.y1,
        movingSeg.x2,
        movingSeg.y2,
        movingSeg.r,
        0.9
      );
      if (hit && !state.nudge.tilted) {
        ball.movingTargetCooldown = 0.18;
        state.flashTimers.movingTarget = 0.28;
        state.stats.toyHits += 1;
        addScore(
          state,
          SCORES.MOVING_TARGET,
          hit.cx,
          hit.cy - 10,
          table.movingTarget.color,
          `${table.movingTarget.label} `,
          'targets'
        );
        spawnParticles(state, hit.cx, hit.cy, table.movingTarget.color, 14, rng);
        lightWheelWedge(state, 4, rng);
        state.events.push({ type: 'dropTarget', index: 0 });
        state.events.push({
          type: 'cinematic',
          kind: 'toy_smash',
          x: hit.cx,
          y: hit.cy,
          z: 22,
        });
        advanceMinigame(state, 'toy', state.mode.id === 'summit_rush' ? 1500 : 1, hit.cx, hit.cy, rng);
      }
    }

    // Flush-mounted drop & standup targets BEFORE backing walls
    for (let i = 0; i < table.dropTargets.length; i += 1) {
      if (state.dropTargetsDown[i]) continue;
      const dtgt = table.dropTargets[i];
      const hit = resolveSegmentCollision(ball, dtgt.x1, dtgt.y1, dtgt.x2, dtgt.y2, dtgt.r, 0.72);
      if (hit && !state.nudge.tilted) {
        state.dropTargetsDown[i] = true;
        state.flashTimers.dropTargets[i] = 0.3;
        state.skillShotReady = false;
        state.stats.targets += 1;
        addScore(state, SCORES.DROP_TARGET, hit.cx + 12, hit.cy, '#22d3ee', 'DROP ', 'targets');
        spawnParticles(state, hit.cx, hit.cy, '#22d3ee', 12, rng);
        state.events.push({ type: 'dropTarget', index: i });
        advanceMinigame(state, 'target', state.mode.id === 'summit_rush' ? 1200 : 1, hit.cx, hit.cy, rng);

        if (state.dropTargetsDown.every(Boolean)) {
          state.multiballReady = true;
          state.dropResetTimer = 1.3;
          addScore(state, SCORES.DROP_BANK_COMPLETE, 72, 500, '#f43f5e', 'BANK ', 'targets');
          setCallout(state, 'MULTIBALL LIT!', `SHOOT ${table.scoop.label} SCOOP!`, 3.2);
          lightWheelWedge(state, 7, rng);
          state.events.push({ type: 'bankComplete' });
          if (state.machineId === 'cybergrid' && !state.mode.active) {
            startMinigame(state, rng);
          }
        }
      }
    }

    for (let i = 0; i < table.rightTargets.length; i += 1) {
      if (table.machine.rightBankIsDrop && state.rightTargetsLit[i]) continue;
      const rt = table.rightTargets[i];
      const hit = resolveSegmentCollision(ball, rt.x1, rt.y1, rt.x2, rt.y2, rt.r, 0.72);
      if (hit && !state.nudge.tilted) {
        state.rightTargetsLit[i] = true;
        state.flashTimers.rightTargets[i] = 0.3;
        state.skillShotReady = false;
        state.stats.targets += 1;
        addScore(state, SCORES.RIGHT_TARGET, hit.cx - 18, hit.cy, '#a855f7', '', 'targets');
        spawnParticles(state, hit.cx, hit.cy, '#a855f7', 10, rng);
        state.events.push({ type: 'rightTarget', index: i });
        advanceMinigame(state, 'target', state.mode.id === 'summit_rush' ? 1200 : 1, hit.cx, hit.cy, rng);

        if (state.rightTargetsLit.every(Boolean)) {
          state.rightResetTimer = 1.2;
          state.ballSaverTimer = Math.max(state.ballSaverTimer, saverSeconds);
          state.kickbackLit = true;
          lightWheelWedge(state, 7, rng);
          if (table.dropTargets.length === 0) {
            state.multiballReady = true;
            setCallout(state, 'MULTIBALL + KICKBACK LIT!', `SHOOT ${table.scoop.label} SCOOP!`, 3.0);
          } else {
            setCallout(state, 'BALL SAVER + KICKBACK!', `${saverSeconds}S PROTECTION ACTIVE`, 2.6);
          }
          addScore(state, SCORES.RIGHT_BANK_COMPLETE, 500, 500, '#34d399', 'SAVER ', 'targets');
          state.events.push({ type: 'ballSaverLit' });
        }
      }
    }

    resetContacts();
    let maxStaticImpact = 0;
    const pad = ball.r + 1.5;

    for (let wi = 0; wi < table.walls.length; wi += 1) {
      const w = table.walls[wi];
      if (
        w.minX !== undefined &&
        (ball.x + pad < w.minX || ball.x - pad > w.maxX || ball.y + pad < w.minY || ball.y - pad > w.maxY)
      ) {
        continue;
      }
      const hit = resolveSegmentCollision(ball, w.x1, w.y1, w.x2, w.y2, w.r, w.restitution, true);
      if (hit && hit.impact > maxStaticImpact) maxStaticImpact = hit.impact;
    }

    for (const gate of table.oneWayGates) {
      if (ball.x < gate.x1 && ball.vx > 0) {
        resolveSegmentCollision(ball, gate.x1, gate.y1, gate.x2, gate.y2, gate.r, 0.55, true);
      }
    }

    for (let pi = 0; pi < table.posts.length; pi += 1) {
      const post = table.posts[pi];
      const maxD = ball.r + post.r;
      if (Math.abs(ball.x - post.x) >= maxD || Math.abs(ball.y - post.y) >= maxD) continue;
      const hit = resolveCircleCollision(ball, post.x, post.y, post.r, post.restitution, 0, true);
      if (hit && hit.impact > maxStaticImpact) maxStaticImpact = hit.impact;
    }

    if (state.centerPostTimer > 0 && table.centerPost) {
      const hit = resolveCircleCollision(
        ball,
        table.centerPost.x,
        table.centerPost.y,
        table.centerPost.r,
        table.centerPost.restitution,
        0,
        true
      );
      if (hit && hit.impact > maxStaticImpact) maxStaticImpact = hit.impact;
    }

    for (let i = 0; i < table.slingshots.length; i += 1) {
      const sl = table.slingshots[i];
      const hit = resolveSegmentCollision(ball, sl.x1, sl.y1, sl.x2, sl.y2, sl.r, 0.75, true);
      if (hit) {
        const dotFront = hit.nx * sl.normalX + hit.ny * sl.normalY;
        if (dotFront > 0.35 && !state.nudge.tilted) {
          ball.vx = sl.normalX * sl.kickSpeed + (rng() - 0.5) * 60;
          ball.vy = sl.normalY * sl.kickSpeed - 60;
          state.flashTimers.slings[i] = 0.22;
          addScore(state, SCORES.SLINGSHOT, hit.cx, hit.cy, '#fb7185', '', 'targets');
          spawnParticles(state, hit.cx, hit.cy, '#fb7185', 8, rng);
          state.events.push({ type: 'slingshot', index: i });
        }
      }
    }

    for (let i = 0; i < table.bumpers.length; i += 1) {
      const b = table.bumpers[i];
      const maxD = ball.r + b.r;
      if (Math.abs(ball.x - b.x) >= maxD || Math.abs(ball.y - b.y) >= maxD) continue;
      const kick = state.nudge.tilted ? 0 : b.kickSpeed;
      const hit = resolveCircleCollision(ball, b.x, b.y, b.r, 0.75, kick);
      if (hit && !state.nudge.tilted) {
        state.flashTimers.bumpers[i] = 0.22;
        state.skillShotReady = false;
        state.stats.bumpers += 1;
        addScore(state, SCORES.BUMPER, b.x, b.y - b.r, b.color, '', 'bumpers');
        spawnParticles(state, b.x + hit.nx * b.r, b.y + hit.ny * b.r, b.color, 10, rng);
        state.events.push({ type: 'bumper', index: i });
        advanceMinigame(state, 'bumper', state.mode.id === 'summit_rush' ? 600 : 1, b.x, b.y, rng);
      }
    }

    let touchedFlipper = false;
    for (let i = 0; i < table.flippers.length; i += 1) {
      const prevX = ball.x;
      const prevY = ball.y;
      if (resolveFlipperCollision(ball, table.flippers[i], state.flipperStates[i], true)) {
        touchedFlipper = true;
      } else if (ball.x !== prevX || ball.y !== prevY) {
        touchedFlipper = true;
      }
    }

    // Post-flipper static wall & post re-projection so a swinging paddle can NEVER push a ball
    // through a guide rail, ramp post, or housing wall.
    if (touchedFlipper) {
      for (let wi = 0; wi < table.walls.length; wi += 1) {
        const w = table.walls[wi];
        if (
          w.minX !== undefined &&
          (ball.x + pad < w.minX || ball.x - pad > w.maxX || ball.y + pad < w.minY || ball.y - pad > w.maxY)
        ) {
          continue;
        }
        resolveSegmentCollision(ball, w.x1, w.y1, w.x2, w.y2, w.r, w.restitution, true);
      }
      for (let pi = 0; pi < table.posts.length; pi += 1) {
        const post = table.posts[pi];
        const maxD = ball.r + post.r;
        if (Math.abs(ball.x - post.x) >= maxD || Math.abs(ball.y - post.y) >= maxD) continue;
        resolveCircleCollision(ball, post.x, post.y, post.r, post.restitution, 0, true);
      }
    }

    // Tactile metallic rail/post clink event on crisp collisions
    if (maxStaticImpact > 250 && (ball.wallSoundCooldown || 0) <= 0) {
      ball.wallSoundCooldown = 0.065;
      state.events.push({ type: 'wallHit', impact: maxStaticImpact });
    }

    // Anti-Pinch Wedge Solver: if squeezed between two opposing surfaces (<47 deg acute trap
    // or paddle-against-rail pinch), eject cleanly along the open bisector.
    const inMainCradle =
      (input.left || input.right) &&
      ball.y > 925 &&
      ball.y < 996 &&
      ball.x > 175 &&
      ball.x < 415;

    let pinchC1 = null;
    let pinchC2 = null;
    if (!inMainCradle && _contactCount >= 2) {
      for (let a = 0; a < _contactCount && !pinchC1; a += 1) {
        const c1 = _contactPool[a];
        for (let b = a + 1; b < _contactCount; b += 1) {
          const c2 = _contactPool[b];
          if (c1.nx * c2.nx + c1.ny * c2.ny < -0.68) {
            pinchC1 = c1;
            pinchC2 = c2;
            break;
          }
        }
      }
    }

    if (pinchC1) {
      ball.pinchFrames = (ball.pinchFrames || 0) + 1;
      if (ball.pinchFrames >= 4) {
        ball.pinchFrames = 0;
        let ex = pinchC1.nx + pinchC2.nx;
        let ey = pinchC1.ny + pinchC2.ny;
        const eLen = Math.hypot(ex, ey);
        if (eLen > 0.06) {
          ex /= eLen;
          ey /= eLen;
        } else {
          // 180-degree parallel squeeze: escape perpendicular toward playfield interior
          ex = -pinchC1.ny;
          ey = pinchC1.nx;
          const toCenter = ex * (295 - ball.x) + ey * (560 - ball.y);
          if (toCenter < 0) {
            ex = -ex;
            ey = -ey;
          }
        }
        ball.x += ex * 3.5;
        ball.y += ey * 3.5;
        const vAlong = ball.vx * ex + ball.vy * ey;
        if (vAlong < 240) {
          ball.vx += ex * (240 - vAlong);
          ball.vy += ey * (240 - vAlong);
        }
        clampSpeed(ball);
      }
    } else {
      ball.pinchFrames = 0;
    }

    // Outer cabinet safety clamp (preserve drain opening y > 1055)
    if (ball.x < 8 + ball.r) {
      ball.x = 8 + ball.r;
      if (ball.vx < 0) ball.vx = -ball.vx * 0.4;
    } else if (ball.x > 628 - ball.r) {
      ball.x = 628 - ball.r;
      if (ball.vx > 0) ball.vx = -ball.vx * 0.4;
    }
    if (ball.y < 30 + ball.r) {
      ball.y = 30 + ball.r;
      if (ball.vy < 0) ball.vy = -ball.vy * 0.4;
    }

    handlePlayfieldTriggers(state, ball, rng);
  }

  handleBallToBallCollisions(state.balls);
}

export function evaluateLaunchZone(pos) {
  const dist = Math.abs(pos - 0.5);
  if (dist <= 0.085) return 'perfect';
  if (dist <= 0.24) return 'great';
  return 'wild';
}

function smoothstep01(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

/**
 * Runs the interactive Red-Yellow-Green timing-bar launch minigame in real unscaled time.
 * Returns an array of audio/cinematic events emitted during this real-time step.
 */
export function stepLaunchMinigame(state, input, realDt, rng = Math.random) {
  const events = [];
  const dt = Math.min(realDt, 0.05);
  const { table, launch } = state;

  if (launch.celebrationTimer > 0) {
    launch.celebrationTimer = Math.max(0, launch.celebrationTimer - dt);
  }

  const triggerDown = Boolean(input && input.plunger);
  const triggerJustPressed = triggerDown && !launch.prevTriggerInput;
  launch.prevTriggerInput = triggerDown;

  if (state.phase !== 'playing') {
    return events;
  }

  const ballInLane = state.balls.find(
    (b) =>
      b.layer === 'ground' &&
      b.x > table.plunger.laneLeft &&
      b.y > table.plunger.restY - 60 &&
      Math.abs(b.vy) < 60
  );

  // Reset launch minigame cleanly whenever a fresh ball rests on the plunger
  if (launch.phase === 'launched' && ballInLane) {
    launch.phase = 'idle';
    state.plunger.pull = 0;
  }

  if (!ballInLane) {
    if (launch.phase === 'pullback' || launch.phase === 'aiming') {
      launch.phase = 'launched';
      state.plunger.pull = 0;
    }
    return events;
  }

  if (launch.phase === 'idle') {
    state.plunger.pull = 0;
    if (triggerJustPressed) {
      launch.phase = 'pullback';
      launch.pullbackElapsed = 0;
      launch.lastGrade = null;
      events.push({ type: 'launchPullStart' });
    }
  } else if (launch.phase === 'pullback') {
    launch.pullbackElapsed += dt;
    const u = launch.pullbackElapsed / launch.pullbackDuration;
    state.plunger.pull = smoothstep01(u);
    if (launch.pullbackElapsed >= launch.pullbackDuration) {
      state.plunger.pull = 1;
      launch.phase = 'aiming';
      launch.aimElapsed = 0;
      launch.meterPos = 0.08;
      launch.meterDir = 1;
    }
  } else if (launch.phase === 'aiming') {
    state.plunger.pull = 1;
    launch.aimElapsed = (launch.aimElapsed || 0) + dt;
    const prevMeterPos = launch.meterPos;
    launch.meterPos += launch.meterDir * launch.meterSpeed * dt;
    if (launch.meterPos >= 1) {
      launch.meterPos = 1;
      launch.meterDir = -1;
    } else if (launch.meterPos <= 0) {
      launch.meterPos = 0;
      launch.meterDir = 1;
    }
    if ((prevMeterPos - 0.5) * (launch.meterPos - 0.5) <= 0 && prevMeterPos !== launch.meterPos) {
      events.push({ type: 'meterTick' });
    }

    if (triggerJustPressed && launch.aimElapsed >= 0.14) {
      const grade = evaluateLaunchZone(launch.meterPos);
      launch.phase = 'launched';
      launch.lastGrade = grade;
      state.plunger.pull = 0;

      if (grade === 'perfect') {
        ballInLane.vy = -1580;
        ballInLane.vx = 0;
        launch.celebrationTimer = 2.6;
        state.stats.perfectLaunches += 1;
        state.ballSaverTimer = Math.max(state.ballSaverTimer, 14);
        addScore(state, SCORES.PERFECT_LAUNCH, ballInLane.x - 40, ballInLane.y - 30, '#fde047', 'PERFECT ', 'skill');
        const firstUnlit = state.wheelWedges.findIndex((w) => !w);
        if (firstUnlit >= 0) {
          lightWheelWedge(state, firstUnlit, rng);
        }
        setCallout(state, 'PERFECT LAUNCH! +5,000', 'FREE WHEEL WEDGE · 14S SAVER!', 3.2);
        spawnParticles(state, ballInLane.x, ballInLane.y, '#fde047', 36, rng);
        events.push({ type: 'perfectLaunch' });
        events.push({
          type: 'cinematic',
          kind: 'perfect_launch',
          ballId: ballInLane.id,
          x: ballInLane.x,
          y: ballInLane.y,
          z: 18,
          title: 'PERFECT LAUNCH!',
          subtext: '+5,000 · FREE WHEEL WEDGE!',
        });
      } else if (grade === 'great') {
        ballInLane.vy = -1390;
        ballInLane.vx = (rng() - 0.5) * 16;
        addScore(state, SCORES.GREAT_LAUNCH, ballInLane.x - 40, ballInLane.y - 30, '#38bdf8', 'GREAT ', 'skill');
        setCallout(state, 'GREAT LAUNCH! +2,000', 'AIM FOR GREEN NEXT BALL!', 2.2);
        spawnParticles(state, ballInLane.x, ballInLane.y, '#38bdf8', 16, rng);
        events.push({ type: 'greatLaunch' });
      } else {
        ballInLane.vy = launch.meterPos < 0.5 ? -1090 : -1680;
        ballInLane.vx = (rng() - 0.5) * 55;
        setCallout(state, 'WILD LAUNCH!', 'TAP GREEN FOR +5,000 BONUS!', 2.0);
        events.push({ type: 'wildLaunch' });
      }
      events.push({ type: 'plungerLaunch', grade });
    }
  }

  return events;
}

function handleDrains(state) {
  const { table } = state;
  const remaining = [];
  let drainedCount = 0;

  for (const ball of state.balls) {
    if (ball.y - ball.r > TABLE_HEIGHT + 8) {
      drainedCount += 1;
    } else {
      remaining.push(ball);
    }
  }

  if (drainedCount === 0) return;

  state.balls = remaining;

  if (state.balls.length > 0) {
    state.events.push({ type: 'ballLostMultiball' });
    return;
  }

  if (state.ballSaverTimer > 0 && !state.nudge.tilted) {
    state.ballSaverTimer = 0;
    const saved = createBall(table.plunger.x, table.plunger.restY - BALL_RADIUS, 0, -PLUNGER_MAX_SPEED * 0.92, false);
    state.balls.push(saved);
    setCallout(state, 'BALL SAVED!', 'AUTO-LAUNCHING SHOOT AGAIN!', 2.5);
    state.events.push({ type: 'ballSaved' });
    return;
  }

  const bonusAward = Math.round(state.bonusBank * state.multiplier);
  state.score += bonusAward;
  state.lastBonusAward = bonusAward;
  state.bonusBank = 0;
  state.phase = 'bonus';
  state.bonusTimer = 2.0;
  setCallout(
    state,
    `BALL ${state.ballNumber} BONUS`,
    `+${bonusAward.toLocaleString()} PTS (${state.multiplier}X)`,
    2.2
  );
  state.events.push({ type: 'drain', bonusAward });
}

function advanceAfterBonus(state) {
  state.nudge = { heat: 0, warned: false, tilted: false, shakeX: 0, shakeY: 0, shakeTimer: 0 };
  state.multiplier = 1;
  state.starLit = [false, false, false, false];
  state.dropTargetsDown = [false, false, false];
  state.rightTargetsLit = [false, false, false];
  state.multiballReady = false;
  state.skillShotReady = false;
  state.centerPostTimer = 0;
  state.kickbackLit = true;
  state.mode.active = false;
  state.mode.timeLeft = 0;
  state.rampCharge = 0;
  state.rampStreak = 0;
  state.rampComboTimer = 0;
  if (state.table.bashToy) {
    state.bashToy.hp = state.table.bashToy.maxHp;
    state.bashToy.openTimer = 0;
    state.bashToy.recoil = 0;
  }

  if (state.extraBallsRemaining > 0) {
    state.extraBallsRemaining -= 1;
    const nextBall = createBall(state.table.plunger.x, state.table.plunger.restY - BALL_RADIUS, 0, 0, false);
    state.balls = [nextBall];
    state.phase = 'playing';
    setCallout(state, 'SHOOT EXTRA BALL!', 'PULL PLUNGER TO LAUNCH', 3.0);
    return;
  }

  if (state.ballNumber < state.totalBalls) {
    state.ballNumber += 1;
    const nextBall = createBall(state.table.plunger.x, state.table.plunger.restY - BALL_RADIUS, 0, 0, false);
    state.balls = [nextBall];
    state.phase = 'playing';
    setCallout(state, `BALL ${state.ballNumber} — READY!`, state.table.machine.minigame.triggerDesc, 3.0);
  } else {
    state.phase = 'gameover';
    state.balls = [];
    setCallout(state, 'GAME OVER', `FINAL SCORE: ${state.score.toLocaleString()}`, 5.0);
    state.events.push({ type: 'gameOver', score: state.score });
  }
}

export function stepGame(state, input, dt, rng = Math.random, options = null) {
  state.events = [];
  const clampedDt = Math.min(dt, 0.05);
  state.elapsed += clampedDt;

  for (let i = 0; i < state.flashTimers.bumpers.length; i += 1) {
    state.flashTimers.bumpers[i] = Math.max(0, state.flashTimers.bumpers[i] - clampedDt);
  }
  for (let i = 0; i < state.flashTimers.upperBumpers.length; i += 1) {
    state.flashTimers.upperBumpers[i] = Math.max(0, state.flashTimers.upperBumpers[i] - clampedDt);
  }
  for (let i = 0; i < state.flashTimers.slings.length; i += 1) {
    state.flashTimers.slings[i] = Math.max(0, state.flashTimers.slings[i] - clampedDt);
  }
  for (let i = 0; i < state.flashTimers.dropTargets.length; i += 1) {
    state.flashTimers.dropTargets[i] = Math.max(0, state.flashTimers.dropTargets[i] - clampedDt);
  }
  for (let i = 0; i < state.flashTimers.rightTargets.length; i += 1) {
    state.flashTimers.rightTargets[i] = Math.max(0, state.flashTimers.rightTargets[i] - clampedDt);
  }
  for (let i = 0; i < state.flashTimers.rollovers.length; i += 1) {
    state.flashTimers.rollovers[i] = Math.max(0, state.flashTimers.rollovers[i] - clampedDt);
  }
  state.flashTimers.scoop = Math.max(0, state.flashTimers.scoop - clampedDt);
  state.flashTimers.movingTarget = Math.max(0, state.flashTimers.movingTarget - clampedDt);
  state.flashTimers.bashToy = Math.max(0, state.flashTimers.bashToy - clampedDt);
  state.flashTimers.kickback = Math.max(0, state.flashTimers.kickback - clampedDt);

  // In-place compaction avoids per-frame array/object allocation GC stutter on tablets
  for (let i = state.popups.length - 1; i >= 0; i -= 1) {
    const p = state.popups[i];
    p.y -= 28 * clampedDt;
    p.life -= clampedDt;
    if (p.life <= 0) {
      state.popups.splice(i, 1);
    }
  }

  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const p = state.particles[i];
    p.x += p.vx * clampedDt;
    p.y += p.vy * clampedDt;
    p.z = Math.max(0, (p.z || 0) + (p.vz || 0) * clampedDt);
    p.vz = (p.vz || 0) - 420 * clampedDt;
    p.vy += 220 * clampedDt;
    p.life -= clampedDt;
    if (p.life <= 0) {
      state.particles.splice(i, 1);
    }
  }

  if (state.callout.timer > 0) {
    state.callout.timer = Math.max(0, state.callout.timer - clampedDt);
  }

  if (state.nudge.shakeTimer > 0) {
    state.nudge.shakeTimer = Math.max(0, state.nudge.shakeTimer - clampedDt);
    if (state.nudge.shakeTimer === 0) {
      state.nudge.shakeX = 0;
      state.nudge.shakeY = 0;
    }
  }
  state.nudge.heat = Math.max(0, state.nudge.heat - NUDGE_DECAY * clampedDt);

  // Spin medallion disc smoothly even in attract mode
  state.spinnerDisc.angle += state.spinnerDisc.angularVel * clampedDt;
  state.spinnerDisc.angularVel = Math.max(1.2, state.spinnerDisc.angularVel * Math.pow(0.45, clampedDt));

  if (state.phase === 'ready' || state.phase === 'gameover') {
    return state;
  }

  if (state.phase === 'bonus') {
    const fastSkip =
      state.bonusTimer < 1.75 &&
      Boolean(input && (input.left || input.right || input.plunger));
    state.bonusTimer -= clampedDt * (fastSkip ? 4.0 : 1.0);
    if (state.bonusTimer <= 0) {
      advanceAfterBonus(state);
    }
    return state;
  }

  if (state.ballSaverTimer > 0) state.ballSaverTimer = Math.max(0, state.ballSaverTimer - clampedDt);
  if (state.centerPostTimer > 0) state.centerPostTimer = Math.max(0, state.centerPostTimer - clampedDt);
  if (state.bashToy.recoil > 0) state.bashToy.recoil = Math.max(0, state.bashToy.recoil - clampedDt * 5);
  if (state.bashToy.openTimer > 0) {
    state.bashToy.openTimer = Math.max(0, state.bashToy.openTimer - clampedDt);
    if (state.bashToy.openTimer === 0 && state.table.bashToy) {
      state.bashToy.hp = state.table.bashToy.maxHp;
    }
  }

  if (state.rampComboTimer > 0) {
    state.rampComboTimer = Math.max(0, state.rampComboTimer - clampedDt);
    if (state.rampComboTimer === 0) state.rampStreak = 0;
  }
  if (state.skillShotReady) {
    state.skillShotTimer -= clampedDt;
    if (state.skillShotTimer <= 0) state.skillShotReady = false;
  }
  if (state.dropResetTimer > 0) {
    state.dropResetTimer -= clampedDt;
    if (state.dropResetTimer <= 0) state.dropTargetsDown = [false, false, false];
  }
  if (state.rightResetTimer > 0) {
    state.rightResetTimer -= clampedDt;
    if (state.rightResetTimer <= 0) state.rightTargetsLit = [false, false, false];
  }

  if (state.mode.active) {
    state.mode.timeLeft = Math.max(0, state.mode.timeLeft - clampedDt);
    if (state.mode.timeLeft === 0) {
      state.mode.active = false;
      setCallout(state, `${state.mode.name} ENDED`, 'SHOOT RAMPS TO TRY AGAIN!', 2.4);
      state.events.push({ type: 'modeTimeout' });
    }
  }

  for (let i = 0; i < state.spinners.length; i += 1) {
    const sp = state.spinners[i];
    if (sp.angularVel > 0.2) {
      const dAngle = sp.angularVel * clampedDt;
      sp.angle += dAngle;
      sp.accum += dAngle;
      while (sp.accum >= Math.PI) {
        sp.accum -= Math.PI;
        const loc = state.table.spinners[i];
        addScore(state, SCORES.SPINNER_TICK, loc.cx, loc.cy - 14, '#38bdf8', '', 'targets');
        if (state.mode.active && state.mode.id === 'summit_rush') {
          advanceMinigame(state, 'spinner', 300, loc.cx, loc.cy, rng);
        }
        state.events.push({ type: 'spinnerTick' });
      }
      sp.angularVel *= Math.pow(0.28, clampedDt);
    } else {
      sp.angularVel = 0;
    }
  }

  const substeps = options && options.substeps ? Math.max(3, Math.min(SUBSTEPS, options.substeps)) : SUBSTEPS;
  const maxTrailLen = options && options.trailLen !== undefined ? options.trailLen : 10;

  for (const ball of state.balls) {
    ball.prevX = ball.x;
    ball.prevY = ball.y;
    ball.prevZ = ball.z || 0;
    ball.scoopCooldown = Math.max(0, ball.scoopCooldown - clampedDt);
    ball.rampCooldown = Math.max(0, ball.rampCooldown - clampedDt);
    ball.movingTargetCooldown = Math.max(0, ball.movingTargetCooldown - clampedDt);
    ball.bashCooldown = Math.max(0, ball.bashCooldown - clampedDt);
    ball.discCooldown = Math.max(0, ball.discCooldown - clampedDt);
    ball.kickbackCooldown = Math.max(0, ball.kickbackCooldown - clampedDt);
    ball.wallSoundCooldown = Math.max(0, (ball.wallSoundCooldown || 0) - clampedDt);
    for (let i = 0; i < 4; i += 1) {
      ball.rolloverCooldowns[i] = Math.max(0, ball.rolloverCooldowns[i] - clampedDt);
    }
    for (let i = 0; i < 2; i += 1) {
      ball.spinnerCooldowns[i] = Math.max(0, ball.spinnerCooldowns[i] - clampedDt);
    }

    const speed = Math.hypot(ball.vx, ball.vy);
    const intentionallyCradled =
      (input.left || input.right) &&
      ball.y > 925 &&
      ball.y < 996 &&
      ball.x > 175 &&
      ball.x < 415;

    if (
      ball.inPlayfield &&
      ball.layer === 'ground' &&
      ball.scoopHoldTimer <= 0 &&
      speed < 14 &&
      !intentionallyCradled
    ) {
      ball.stuckTimer += clampedDt;
      if (ball.stuckTimer > 1.15) {
        ball.stuckTimer = 0;
        const dirToCenter = ball.x < 295 ? 1 : -1;
        ball.vx += (dirToCenter * 0.65 + (rng() - 0.5) * 0.7) * 185;
        ball.vy -= 210;
      }
    } else {
      ball.stuckTimer = 0;
    }

    if (
      maxTrailLen > 0 &&
      (ball.inPlayfield || state.launch.celebrationTimer > 0) &&
      (speed > 220 || ball.layer !== 'ground')
    ) {
      ball.trail.push({ x: ball.x, y: ball.y, z: ball.z || 0 });
      while (ball.trail.length > maxTrailLen) ball.trail.shift();
    } else if (ball.trail.length > 0) {
      ball.trail.shift();
    }
  }

  const stepCount = Math.max(1, Math.round(clampedDt / FIXED_DT));
  const tickDt = clampedDt / stepCount;
  const subDt = tickDt / substeps;

  for (let stepIdx = 0; stepIdx < stepCount; stepIdx += 1) {
    for (let sub = 0; sub < substeps; sub += 1) {
      stepPhysicsSubstep(state, input, subDt, rng);
    }
  }

  handleDrains(state);
  return state;
}

export function loadHighScores(storage) {
  try {
    if (!storage) return [...DEFAULT_HIGH_SCORES];
    const raw = storage.getItem(HIGH_SCORE_STORAGE_KEY);
    if (!raw) return [...DEFAULT_HIGH_SCORES];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [...DEFAULT_HIGH_SCORES];
    return parsed
      .filter((entry) => entry && typeof entry.score === 'number' && typeof entry.initials === 'string')
      .slice(0, 5);
  } catch {
    return [...DEFAULT_HIGH_SCORES];
  }
}

export function saveHighScore(scores, initials, score, storage, machineName = 'Cyber Grid 2099') {
  const cleanInitials = (initials || 'STR')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3)
    .padEnd(3, 'X');
  const next = [...scores, { initials: cleanInitials, score, machine: machineName }]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  try {
    if (storage) {
      storage.setItem(HIGH_SCORE_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota / private mode failures gracefully
  }
  return next;
}
