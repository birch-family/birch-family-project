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

export function createBall(x, y, vx = 0, vy = 0, inPlayfield = false) {
  return {
    id: nextBallId++,
    x,
    y,
    vx,
    vy,
    r: BALL_RADIUS,
    inPlayfield,
    stuckTimer: 0,
    scoopHoldTimer: 0,
    scoopCooldown: 0,
    rolloverCooldowns: [0, 0, 0, 0],
    spinnerCooldowns: [0, 0],
    trail: [],
  };
}

export function createGameState(tableOrMachineId = 'starlight') {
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
  }));

  return {
    table,
    machineId: table.machine ? table.machine.id : 'starlight',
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
    starLit: [false, false, false, false],
    dropTargetsDown: [false, false, false],
    dropResetTimer: 0,
    rightTargetsLit: [false, false, false],
    multiballReady: false,
    skillShotReady: false,
    skillShotTimer: 0,
    ballSaverTimer: 0,
    bonusTimer: 0,
    lastBonusAward: 0,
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
      slings: [0, 0],
      dropTargets: [0, 0, 0],
      rightTargets: [0, 0, 0],
      scoop: 0,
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
      subtext: 'PULL PLUNGER TO LAUNCH!',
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
    subtext: 'HOLD SPACE OR PULL PLUNGER',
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

function addScore(state, basePoints, x, y, color = '#fde047', labelPrefix = '') {
  const pts = Math.round(basePoints * state.multiplier);
  state.score += pts;
  state.bonusBank += Math.round(basePoints * 0.25);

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
  for (let i = 0; i < count; i += 1) {
    const angle = rng() * Math.PI * 2;
    const speed = 70 + rng() * 220;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color,
      size: 2 + rng() * 3,
      life: 0.45 + rng() * 0.3,
      maxLife: 0.75,
    });
  }
}

export function triggerNudge(state, dirX = 0, dirY = -1, rng = Math.random) {
  if (state.phase !== 'playing' || state.nudge.tilted) return false;

  state.nudge.heat += 1.05;
  state.nudge.shakeX = (dirX !== 0 ? dirX : rng() < 0.5 ? -1 : 1) * 7;
  state.nudge.shakeY = dirY * 5;
  state.nudge.shakeTimer = 0.22;

  for (const ball of state.balls) {
    if (ball.inPlayfield && ball.scoopHoldTimer <= 0) {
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

function resolveSegmentCollision(ball, x1, y1, x2, y2, segRadius, restitution) {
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

function resolveCircleCollision(ball, cx, cy, cr, restitution, kickSpeed = 0) {
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const distSq = dx * dx + dy * dy;
  const minDist = ball.r + cr;
  if (distSq >= minDist * minDist) return null;

  const dist = distSq > 1e-8 ? Math.sqrt(distSq) : 1;
  const nx = distSq > 1e-8 ? dx / dist : 0;
  const ny = distSq > 1e-8 ? dy / dist : -1;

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

function resolveFlipperCollision(ball, flipperDef, flipperState) {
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

  ball.x = cx + nx * minDist;
  ball.y = cy + ny * minDist;

  const rx = cx - px;
  const ry = cy - py;
  const surfVx = -omega * ry;
  const surfVy = omega * rx;

  const relVx = ball.vx - surfVx;
  const relVy = ball.vy - surfVy;
  const vn = relVx * nx + relVy * ny;

  if (vn < 0) {
    const movingUp =
      (flipperDef.side === 'left' && omega < -1) ||
      (flipperDef.side === 'right' && omega > 1);
    const restitution = movingUp ? 0.62 : 0.22;
    const impulse = -(1 + restitution) * vn;
    ball.vx += impulse * nx;
    ball.vy += impulse * ny;

    if (movingUp) {
      ball.vx += surfVx * 0.18;
      ball.vy += surfVy * 0.18;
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

  if (leftPressed && !state.flippers.prevLeftInput) {
    state.starLit = rotateStarLights(state.starLit, -1);
    state.events.push({ type: 'flipper', side: 'left' });
  }
  if (rightPressed && !state.flippers.prevRightInput) {
    state.starLit = rotateStarLights(state.starLit, 1);
    state.events.push({ type: 'flipper', side: 'right' });
  }

  state.flippers.prevLeftInput = leftPressed;
  state.flippers.prevRightInput = rightPressed;

  for (let i = 0; i < state.table.flippers.length; i += 1) {
    const def = state.table.flippers[i];
    const fState = state.flipperStates[i];
    const pressed = def.side === 'left' ? leftPressed : rightPressed;
    fState.active = pressed;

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
        addScore(state, SCORES.SKILL_SHOT, ro.x, ro.y, '#38bdf8', 'SKILL SHOT ');
        setCallout(state, 'SKILL SHOT!', `+${(SCORES.SKILL_SHOT * state.multiplier).toLocaleString()}`, 2.4);
        spawnParticles(state, ro.x, ro.y, '#38bdf8', 16, rng);
        state.events.push({ type: 'skillShot' });
      } else {
        addScore(state, wasLit ? SCORES.ROLLOVER_LIT : SCORES.ROLLOVER_NEW, ro.x, ro.y, '#a7f3d0');
        state.events.push({ type: 'rollover', index: i });
      }

      if (state.starLit.every(Boolean)) {
        state.starLit = [false, false, false, false];
        if (state.multiplier === 1) state.multiplier = 2;
        else if (state.multiplier === 2) state.multiplier = 3;
        else if (state.multiplier === 3) state.multiplier = 5;
        addScore(state, SCORES.STAR_COMPLETE, 220, 140, '#fde047', `${laneName} `);
        setCallout(state, `${state.multiplier}X MULTIPLIER!`, `${laneName} LANES COMPLETE`, 2.8);
        spawnParticles(state, 220, 132, '#fde047', 22, rng);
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
    }
  }

  // Scoop (Saucer hole)
  if (ball.scoopCooldown <= 0 && ball.scoopHoldTimer <= 0) {
    const sc = table.scoop;
    const dx = ball.x - sc.x;
    const dy = ball.y - sc.y;
    const dist = Math.hypot(dx, dy);
    const speed = Math.hypot(ball.vx, ball.vy);
    if (dist < sc.r + 2 && speed < 960) {
      ball.x = sc.x;
      ball.y = sc.y;
      ball.vx = 0;
      ball.vy = 0;
      ball.scoopHoldTimer = 0.7;
      state.flashTimers.scoop = 0.8;

      if (state.skillShotReady) {
        state.skillShotReady = false;
        addScore(state, SCORES.SKILL_SHOT, sc.x, sc.y - 16, '#38bdf8', 'SKILL ');
      }

      if (state.multiballReady && state.balls.length === 1) {
        state.multiballReady = false;
        addScore(state, SCORES.SCOOP_MULTIBALL, sc.x, sc.y, '#f43f5e', 'MULTIBALL ');
        setCallout(state, 'MULTIBALL FRENZY!', '2 BALLS IN PLAY — DOUBLE CHAOS!', 3.6);
        spawnParticles(state, sc.x, sc.y, '#f43f5e', 28, rng);
        state.events.push({ type: 'multiball' });

        const extra = createBall(
          Math.min(395, sc.x + 28),
          sc.y - 36,
          (sc.x > 250 ? -220 : 240) + (rng() - 0.5) * 80,
          -620 - rng() * 120,
          true
        );
        extra.scoopCooldown = 1.6;
        state.balls.push(extra);
        state.ballSaverTimer = Math.max(state.ballSaverTimer, 8.0);
      } else {
        addScore(state, SCORES.SCOOP_HIT, sc.x, sc.y, '#fde047', `${sc.label} `);
        setCallout(state, `${sc.label} SCOOP BONUS!`, 'DROP TARGETS FOR MULTIBALL', 2.4);
        spawnParticles(state, sc.x, sc.y, '#fde047', 16, rng);
        state.events.push({ type: 'scoop' });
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

  for (const ball of state.balls) {
    if (ball.scoopHoldTimer > 0) {
      ball.scoopHoldTimer -= subDt;
      if (ball.scoopHoldTimer <= 0) {
        ball.scoopHoldTimer = 0;
        ball.scoopCooldown = 1.4;
        const kickAngle = -Math.PI / 2 + (rng() - 0.5) * 0.7;
        const kickSpeed = 620 + rng() * 140;
        ball.vx = Math.cos(kickAngle) * kickSpeed;
        ball.vy = Math.sin(kickAngle) * kickSpeed;
        state.events.push({ type: 'scoopEject' });
      }
      continue;
    }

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

    // Check flush-mounted drop & standup targets BEFORE backing walls
    for (let i = 0; i < table.dropTargets.length; i += 1) {
      if (state.dropTargetsDown[i]) continue;
      const dtgt = table.dropTargets[i];
      const hit = resolveSegmentCollision(ball, dtgt.x1, dtgt.y1, dtgt.x2, dtgt.y2, dtgt.r, 0.72);
      if (hit && !state.nudge.tilted) {
        state.dropTargetsDown[i] = true;
        state.flashTimers.dropTargets[i] = 0.3;
        state.skillShotReady = false;
        addScore(state, SCORES.DROP_TARGET, hit.cx + 12, hit.cy, '#22d3ee', 'DROP ');
        spawnParticles(state, hit.cx, hit.cy, '#22d3ee', 12, rng);
        state.events.push({ type: 'dropTarget', index: i });

        if (state.dropTargetsDown.every(Boolean)) {
          state.multiballReady = true;
          state.dropResetTimer = 1.3;
          addScore(state, SCORES.DROP_BANK_COMPLETE, 68, 388, '#f43f5e', 'BANK ');
          setCallout(state, 'MULTIBALL LIT!', `SHOOT ${table.scoop.label} SCOOP!`, 3.2);
          state.events.push({ type: 'bankComplete' });
        }
      }
    }

    for (let i = 0; i < table.rightTargets.length; i += 1) {
      const rt = table.rightTargets[i];
      const hit = resolveSegmentCollision(ball, rt.x1, rt.y1, rt.x2, rt.y2, rt.r, 0.72);
      if (hit && !state.nudge.tilted) {
        state.rightTargetsLit[i] = true;
        state.flashTimers.rightTargets[i] = 0.3;
        state.skillShotReady = false;
        addScore(state, SCORES.RIGHT_TARGET, hit.cx - 18, hit.cy, '#a855f7');
        spawnParticles(state, hit.cx, hit.cy, '#a855f7', 10, rng);
        state.events.push({ type: 'rightTarget', index: i });

        if (state.rightTargetsLit.every(Boolean)) {
          state.rightTargetsLit = [false, false, false];
          state.ballSaverTimer = Math.max(state.ballSaverTimer, saverSeconds);
          if (table.dropTargets.length === 0) {
            state.multiballReady = true;
            setCallout(state, 'MULTIBALL & SAVER LIT!', `SHOOT ${table.scoop.label} SCOOP!`, 3.0);
          } else {
            setCallout(state, 'BALL SAVER ACTIVE!', `${saverSeconds} SECONDS PROTECTION`, 2.6);
          }
          addScore(state, SCORES.RIGHT_BANK_COMPLETE, 376, 388, '#34d399', 'SAVER ');
          state.events.push({ type: 'ballSaverLit' });
        }
      }
    }

    for (const w of table.walls) {
      resolveSegmentCollision(ball, w.x1, w.y1, w.x2, w.y2, w.r, w.restitution);
    }

    for (const gate of table.oneWayGates) {
      if (ball.x < gate.x1 && ball.vx > 0) {
        resolveSegmentCollision(ball, gate.x1, gate.y1, gate.x2, gate.y2, gate.r, 0.55);
      }
    }

    for (const post of table.posts) {
      resolveCircleCollision(ball, post.x, post.y, post.r, post.restitution);
    }

    for (let i = 0; i < table.slingshots.length; i += 1) {
      const sl = table.slingshots[i];
      const hit = resolveSegmentCollision(ball, sl.x1, sl.y1, sl.x2, sl.y2, sl.r, 0.75);
      if (hit) {
        const dotFront = hit.nx * sl.normalX + hit.ny * sl.normalY;
        if (dotFront > 0.35 && !state.nudge.tilted) {
          ball.vx = sl.normalX * sl.kickSpeed + (rng() - 0.5) * 60;
          ball.vy = sl.normalY * sl.kickSpeed - 60;
          state.flashTimers.slings[i] = 0.22;
          addScore(state, SCORES.SLINGSHOT, hit.cx, hit.cy, '#fb7185');
          spawnParticles(state, hit.cx, hit.cy, '#fb7185', 8, rng);
          state.events.push({ type: 'slingshot', index: i });
        }
      }
    }

    for (let i = 0; i < table.bumpers.length; i += 1) {
      const b = table.bumpers[i];
      const kick = state.nudge.tilted ? 0 : b.kickSpeed;
      const hit = resolveCircleCollision(ball, b.x, b.y, b.r, 0.75, kick);
      if (hit && !state.nudge.tilted) {
        state.flashTimers.bumpers[i] = 0.22;
        state.skillShotReady = false;
        addScore(state, SCORES.BUMPER, b.x, b.y - b.r, b.color);
        spawnParticles(state, b.x + hit.nx * b.r, b.y + hit.ny * b.r, b.color, 10, rng);
        state.events.push({ type: 'bumper', index: i });
      }
    }

    // All flippers (2 main + optional upper mini-flipper)
    for (let i = 0; i < table.flippers.length; i += 1) {
      resolveFlipperCollision(ball, table.flippers[i], state.flipperStates[i]);
    }

    handlePlayfieldTriggers(state, ball, rng);
  }

  handleBallToBallCollisions(state.balls);
}

function handlePlunger(state, input, dt, rng) {
  const { table } = state;
  const ballInLane = state.balls.find(
    (b) => b.x > table.plunger.laneLeft && b.y > table.plunger.restY - 60
  );

  if (input.plunger && ballInLane) {
    state.plunger.pulling = true;
    state.plunger.pull = Math.min(1, state.plunger.pull + dt * 1.15);
  } else {
    if (state.plunger.pulling && state.plunger.pull > 0.04 && ballInLane) {
      const power = state.plunger.pull;
      const launchSpeed = PLUNGER_MIN_SPEED + power * (PLUNGER_MAX_SPEED - PLUNGER_MIN_SPEED);
      ballInLane.vy = -launchSpeed;
      ballInLane.vx = (rng() - 0.5) * 14;
      state.events.push({ type: 'plungerLaunch', power });
    }
    state.plunger.pulling = false;
    state.plunger.pull = Math.max(0, state.plunger.pull - dt * 12);
  }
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
    setCallout(state, `BALL ${state.ballNumber} — READY!`, 'PULL PLUNGER TO LAUNCH', 3.0);
  } else {
    state.phase = 'gameover';
    state.balls = [];
    setCallout(state, 'GAME OVER', `FINAL SCORE: ${state.score.toLocaleString()}`, 5.0);
    state.events.push({ type: 'gameOver', score: state.score });
  }
}

/**
 * Advances game state by dt seconds.
 * input = { left: boolean, right: boolean, plunger: boolean }
 */
export function stepGame(state, input, dt, rng = Math.random) {
  state.events = [];
  const clampedDt = Math.min(dt, 0.05);
  state.elapsed += clampedDt;

  for (let i = 0; i < state.flashTimers.bumpers.length; i += 1) {
    state.flashTimers.bumpers[i] = Math.max(0, state.flashTimers.bumpers[i] - clampedDt);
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

  state.popups = state.popups
    .map((p) => ({ ...p, y: p.y - 26 * clampedDt, life: p.life - clampedDt }))
    .filter((p) => p.life > 0);

  state.particles = state.particles
    .map((p) => ({
      ...p,
      x: p.x + p.vx * clampedDt,
      y: p.y + p.vy * clampedDt,
      vy: p.vy + 220 * clampedDt,
      life: p.life - clampedDt,
    }))
    .filter((p) => p.life > 0);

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

  if (state.phase === 'ready' || state.phase === 'gameover') {
    return state;
  }

  if (state.phase === 'bonus') {
    state.bonusTimer -= clampedDt;
    if (state.bonusTimer <= 0) {
      advanceAfterBonus(state);
    }
    return state;
  }

  if (state.ballSaverTimer > 0) {
    state.ballSaverTimer = Math.max(0, state.ballSaverTimer - clampedDt);
  }
  if (state.skillShotReady) {
    state.skillShotTimer -= clampedDt;
    if (state.skillShotTimer <= 0) {
      state.skillShotReady = false;
    }
  }
  if (state.dropResetTimer > 0) {
    state.dropResetTimer -= clampedDt;
    if (state.dropResetTimer <= 0) {
      state.dropTargetsDown = [false, false, false];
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
        addScore(state, SCORES.SPINNER_TICK, loc.cx, loc.cy - 14, '#38bdf8');
        state.events.push({ type: 'spinnerTick' });
      }
      sp.angularVel *= Math.pow(0.28, clampedDt);
    } else {
      sp.angularVel = 0;
    }
  }

  for (const ball of state.balls) {
    ball.scoopCooldown = Math.max(0, ball.scoopCooldown - clampedDt);
    for (let i = 0; i < 4; i += 1) {
      ball.rolloverCooldowns[i] = Math.max(0, ball.rolloverCooldowns[i] - clampedDt);
    }
    for (let i = 0; i < 2; i += 1) {
      ball.spinnerCooldowns[i] = Math.max(0, ball.spinnerCooldowns[i] - clampedDt);
    }

    const speed = Math.hypot(ball.vx, ball.vy);
    if (ball.inPlayfield && ball.scoopHoldTimer <= 0 && speed < 14 && !input.left && !input.right) {
      ball.stuckTimer += clampedDt;
      if (ball.stuckTimer > 1.5) {
        ball.stuckTimer = 0;
        ball.vx += (rng() < 0.5 ? -1 : 1) * 140;
        ball.vy -= 180;
      }
    } else {
      ball.stuckTimer = 0;
    }

    if (ball.inPlayfield && speed > 220) {
      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 8) ball.trail.shift();
    } else if (ball.trail.length > 0) {
      ball.trail.shift();
    }
  }

  handlePlunger(state, input, clampedDt, rng);

  const stepCount = Math.max(1, Math.round(clampedDt / FIXED_DT));
  const tickDt = clampedDt / stepCount;
  const subDt = tickDt / SUBSTEPS;

  for (let stepIdx = 0; stepIdx < stepCount; stepIdx += 1) {
    for (let sub = 0; sub < SUBSTEPS; sub += 1) {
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

export function saveHighScore(scores, initials, score, storage, machineName = 'Starlight') {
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
