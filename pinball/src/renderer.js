import { TABLE_HEIGHT, TABLE_WIDTH } from './constants.js';

const STARFIELD = Array.from({ length: 46 }, (_, i) => ({
  x: ((i * 97) % 404) + 20,
  y: ((i * 151) % 720) + 40,
  r: (i % 3) * 0.55 + 0.8,
  phase: i * 0.7,
}));

function drawCapsuleSegment(ctx, x1, y1, x2, y2, radius, strokeStyle) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = radius * 2;
  ctx.strokeStyle = strokeStyle;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawThemePattern(ctx, theme, elapsed) {
  ctx.save();
  if (theme.pattern === 'grid') {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 40; x <= 400; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 60);
      ctx.lineTo(x, 760);
      ctx.stroke();
    }
    for (let y = 80; y <= 760; y += 45) {
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(420, y);
      ctx.stroke();
    }
  } else if (theme.pattern === 'pine') {
    ctx.strokeStyle = 'rgba(116, 198, 157, 0.10)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i += 1) {
      const y = 470 + i * 36;
      ctx.beginPath();
      ctx.moveTo(155, y + 24);
      ctx.lineTo(220, y);
      ctx.lineTo(285, y + 24);
      ctx.stroke();
    }
  } else if (theme.pattern === 'volcano') {
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(145, 620);
    ctx.lineTo(195, 480);
    ctx.lineTo(245, 480);
    ctx.lineTo(295, 620);
    ctx.stroke();
  } else if (theme.pattern === 'compass') {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(220, 460);
    ctx.lineTo(220, 590);
    ctx.moveTo(155, 525);
    ctx.lineTo(285, 525);
    ctx.stroke();
  } else if (theme.pattern === 'rings') {
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.12)';
    ctx.lineWidth = 2;
    for (let r = 80; r <= 140; r += 30) {
      ctx.beginPath();
      ctx.arc(220, 525, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else {
    for (const s of STARFIELD) {
      const alpha = 0.25 + 0.35 * Math.sin(elapsed * 2.2 + s.phase);
      ctx.fillStyle = `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawPlayfieldArt(ctx, state) {
  const { elapsed, multiballReady, ballSaverTimer, multiplier, table } = state;
  const theme = table.machine.theme;

  // Deep radial glow behind bumper cluster
  const glow = ctx.createRadialGradient(220, 270, 20, 220, 270, 230);
  glow.addColorStop(0, theme.glowA);
  glow.addColorStop(0.55, theme.glowB);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(16, 40, 408, 440);

  drawThemePattern(ctx, theme, elapsed);

  // Center emblem medallion
  ctx.save();
  ctx.translate(220, 525);
  ctx.strokeStyle = theme.gold;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 46, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.35;
  ctx.fillStyle = theme.gold;
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(theme.emblemTitle, 0, -6);
  ctx.fillStyle = theme.accent;
  ctx.font = '900 19px system-ui, sans-serif';
  ctx.fillText(`${multiplier}X`, 0, 17);
  ctx.restore();

  // Animated directional guide arrows
  const pulse = 0.55 + 0.45 * Math.sin(elapsed * 6);
  const drawArrow = (x, y, angle, color, lit) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = lit ? color : 'rgba(148, 163, 184, 0.22)';
    if (lit) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 7);
    ctx.lineTo(0, 3);
    ctx.lineTo(-8, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  if (table.dropTargets.length > 0) {
    drawArrow(82, 412, -1.15, `rgba(34, 211, 238, ${pulse})`, !state.multiballReady);
  }
  drawArrow(
    table.scoop.x,
    table.scoop.y + 48,
    0,
    multiballReady ? `rgba(244, 63, 94, ${pulse})` : theme.gold,
    multiballReady || Math.sin(elapsed * 3) > 0
  );
  if (table.rightTargets.length > 0) {
    drawArrow(358, 412, 1.15, `rgba(168, 85, 247, ${pulse})`, true);
  }

  // Drain Ball-Saver shield light
  const saverActive = ballSaverTimer > 0;
  const saverBlink = saverActive && (ballSaverTimer > 3 || Math.sin(elapsed * 16) > 0);
  ctx.save();
  ctx.translate(220, 772);
  ctx.beginPath();
  ctx.arc(0, 0, 20, 0, Math.PI * 2);
  ctx.fillStyle = saverBlink ? 'rgba(52, 211, 153, 0.28)' : 'rgba(30, 41, 59, 0.85)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = saverBlink ? '#34d399' : '#475569';
  if (saverBlink) {
    ctx.shadowColor = '#34d399';
    ctx.shadowBlur = 12;
  }
  ctx.stroke();
  ctx.fillStyle = saverBlink ? '#ecfdf5' : '#64748b';
  ctx.font = '800 8px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BALL', 0, -2);
  ctx.fillText('SAVED', 0, 8);
  ctx.restore();
}

function drawFlippers(ctx, state) {
  const theme = state.table.machine.theme;
  for (let i = 0; i < state.table.flippers.length; i += 1) {
    const def = state.table.flippers[i];
    const fState = state.flipperStates[i];
    const tx = def.x + def.length * Math.cos(fState.angle);
    const ty = def.y + def.length * Math.sin(fState.angle);

    ctx.save();
    const nx = -Math.sin(fState.angle);
    const ny = Math.cos(fState.angle);
    ctx.beginPath();
    ctx.moveTo(def.x + nx * def.baseRadius, def.y + ny * def.baseRadius);
    ctx.lineTo(tx + nx * def.tipRadius, ty + ny * def.tipRadius);
    ctx.arc(tx, ty, def.tipRadius, fState.angle + Math.PI / 2, fState.angle - Math.PI / 2, true);
    ctx.lineTo(def.x - nx * def.baseRadius, def.y - ny * def.baseRadius);
    ctx.arc(def.x, def.y, def.baseRadius, fState.angle - Math.PI / 2, fState.angle + Math.PI / 2, true);
    ctx.closePath();

    const grad = ctx.createLinearGradient(def.x, def.y, tx, ty);
    grad.addColorStop(0, '#f8fafc');
    grad.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = grad;
    ctx.shadowColor = fState.active ? theme.flipperActive : 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = fState.active ? 14 : 6;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = state.nudge.tilted
      ? '#ef4444'
      : fState.active
        ? theme.flipperActive
        : theme.flipperAccent;
    ctx.lineWidth = def.baseRadius < 10 ? 3.5 : 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(def.x, def.y);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(def.x, def.y, def.baseRadius < 10 ? 3.5 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawPlunger(ctx, state) {
  const { plunger } = state.table;
  const currentY = plunger.restY + state.plunger.pull * (plunger.maxPullY - plunger.restY);
  const bottomY = 785;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(plunger.laneLeft, 195, plunger.laneRight - plunger.laneLeft, bottomY - 195);

  ctx.save();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  const coils = 8;
  const springTop = currentY + 8;
  const springHeight = Math.max(8, bottomY - springTop);
  for (let i = 0; i <= coils; i += 1) {
    const y = springTop + (springHeight * i) / coils;
    const x = plunger.x + (i % 2 === 0 ? -9 : 9);
    if (i === 0) ctx.moveTo(plunger.x, springTop);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tipGrad = ctx.createLinearGradient(plunger.x - 12, 0, plunger.x + 12, 0);
  tipGrad.addColorStop(0, '#dc2626');
  tipGrad.addColorStop(0.5, '#f87171');
  tipGrad.addColorStop(1, '#991b1b');
  ctx.fillStyle = tipGrad;
  ctx.fillRect(plunger.x - 12, currentY, 24, 9);

  if (state.plunger.pull > 0.01) {
    const pct = state.plunger.pull;
    ctx.fillStyle = pct > 0.8 ? '#f43f5e' : pct > 0.45 ? '#facc15' : '#34d399';
    ctx.fillRect(plunger.x + 15, bottomY - pct * 62, 4, pct * 62);
  }
  ctx.restore();
}

function drawBalls(ctx, state) {
  const accent = state.table.machine.theme.accent;
  for (const ball of state.balls) {
    for (let i = 0; i < ball.trail.length; i += 1) {
      const pt = ball.trail[i];
      const alpha = ((i + 1) / ball.trail.length) * 0.28;
      const r = ball.r * (0.45 + 0.5 * ((i + 1) / ball.trail.length));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 3;

    const grad = ctx.createRadialGradient(
      ball.x - ball.r * 0.35,
      ball.y - ball.r * 0.35,
      ball.r * 0.12,
      ball.x,
      ball.y,
      ball.r
    );
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.35, '#e2e8f0');
    grad.addColorStop(0.75, '#94a3b8');
    grad.addColorStop(1, '#334155');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function renderPinballTable(ctx, state) {
  const { table, nudge, elapsed } = state;
  const theme = table.machine.theme;

  ctx.save();
  ctx.clearRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);

  const bg = ctx.createLinearGradient(0, 0, 0, TABLE_HEIGHT);
  bg.addColorStop(0, theme.bgTop);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgBot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);

  ctx.translate(nudge.shakeX, nudge.shakeY);

  drawPlayfieldArt(ctx, state);

  // Top 4 Rollovers
  for (let i = 0; i < table.rollovers.length; i += 1) {
    const ro = table.rollovers[i];
    const lit = state.starLit[i];
    const flash = state.flashTimers.rollovers[i] > 0;
    ctx.save();
    ctx.beginPath();
    ctx.arc(ro.x, ro.y, ro.r, 0, Math.PI * 2);
    ctx.fillStyle = flash ? '#fef08a' : lit ? 'rgba(250, 204, 21, 0.28)' : 'rgba(15, 23, 42, 0.78)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = lit || flash ? theme.gold : '#475569';
    if (lit || flash) {
      ctx.shadowColor = theme.gold;
      ctx.shadowBlur = 12;
    }
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = lit || flash ? '#fef9c3' : '#94a3b8';
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ro.label, ro.x, ro.y + 1);
    ctx.restore();
  }

  // Scoop
  {
    const sc = table.scoop;
    const flash = state.flashTimers.scoop > 0;
    const ready = state.multiballReady;
    const ringPulse = ready ? 4 + Math.sin(elapsed * 10) * 2.5 : 0;
    ctx.save();
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, sc.r + ringPulse, 0, Math.PI * 2);
    ctx.strokeStyle = ready ? '#f43f5e' : flash ? '#fde047' : theme.gold;
    ctx.lineWidth = ready ? 3.5 : 2.5;
    if (ready || flash) {
      ctx.shadowColor = ready ? '#f43f5e' : theme.gold;
      ctx.shadowBlur = 16;
    }
    ctx.stroke();

    const holeGrad = ctx.createRadialGradient(sc.x, sc.y, 2, sc.x, sc.y, sc.r);
    holeGrad.addColorStop(0, '#020617');
    holeGrad.addColorStop(0.75, '#0f172a');
    holeGrad.addColorStop(1, ready ? '#881337' : '#78350f');
    ctx.shadowBlur = 0;
    ctx.fillStyle = holeGrad;
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, sc.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = ready ? '#fda4af' : '#fde68a';
    ctx.font = '800 7.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ready ? 'MULTI' : sc.label, sc.x, sc.y + 3);
    ctx.restore();
  }

  // Orbit Spinners
  for (let i = 0; i < table.spinners.length; i += 1) {
    const sp = table.spinners[i];
    const spState = state.spinners[i];
    const cosScale = Math.max(0.18, Math.abs(Math.cos(spState.angle)));
    ctx.save();
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sp.x1, sp.cy);
    ctx.lineTo(sp.x2, sp.cy);
    ctx.stroke();

    ctx.fillStyle = spState.angularVel > 1 ? '#ffffff' : theme.accent;
    ctx.fillRect(sp.cx - 16, sp.cy - 5 * cosScale, 32, 10 * cosScale);
    ctx.restore();
  }

  // Walls
  for (const w of table.walls) {
    drawCapsuleSegment(ctx, w.x1, w.y1, w.x2, w.y2, w.r, theme.wallOuter);
    drawCapsuleSegment(ctx, w.x1, w.y1, w.x2, w.y2, Math.max(1.5, w.r - 2.2), theme.wallInner);
  }

  // One-way plunger exit gate
  for (const g of table.oneWayGates) {
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = theme.accent;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(g.x1, g.y1);
    ctx.lineTo(g.x2, g.y2);
    ctx.stroke();
    ctx.restore();
  }

  // Slingshot active faces
  for (let i = 0; i < table.slingshots.length; i += 1) {
    const sl = table.slingshots[i];
    const lit = state.flashTimers.slings[i] > 0;
    drawCapsuleSegment(ctx, sl.x1, sl.y1, sl.x2, sl.y2, sl.r, lit ? '#fda4af' : '#f43f5e');
  }

  // Left Drop Targets
  for (let i = 0; i < table.dropTargets.length; i += 1) {
    const dt = table.dropTargets[i];
    const down = state.dropTargetsDown[i];
    const flash = state.flashTimers.dropTargets[i] > 0;
    drawCapsuleSegment(
      ctx,
      dt.x1,
      dt.y1,
      dt.x2,
      dt.y2,
      dt.r,
      down ? 'rgba(34, 211, 238, 0.22)' : flash ? '#ecfeff' : '#22d3ee'
    );
  }

  // Right Standup Targets
  for (let i = 0; i < table.rightTargets.length; i += 1) {
    const rt = table.rightTargets[i];
    const lit = state.rightTargetsLit[i];
    const flash = state.flashTimers.rightTargets[i] > 0;
    drawCapsuleSegment(
      ctx,
      rt.x1,
      rt.y1,
      rt.x2,
      rt.y2,
      rt.r,
      flash ? '#faf5ff' : lit ? '#c084fc' : '#7e22ce'
    );
  }

  // Rubber Posts
  for (const post of table.posts) {
    ctx.save();
    ctx.fillStyle = post.color;
    ctx.beginPath();
    ctx.arc(post.x, post.y, post.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(post.x, post.y, post.r * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Pop Bumpers
  for (let i = 0; i < table.bumpers.length; i += 1) {
    const b = table.bumpers[i];
    const flash = state.flashTimers.bumpers[i] > 0;
    const drawRadius = flash ? b.r + 3 : b.r;
    ctx.save();
    ctx.shadowColor = b.color;
    ctx.shadowBlur = flash ? 22 : 10;

    ctx.fillStyle = flash ? '#ffffff' : b.color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, drawRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(b.x, b.y, drawRadius * 0.64, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, drawRadius * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawPlunger(ctx, state);
  drawFlippers(ctx, state);
  drawBalls(ctx, state);

  for (const p of state.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const pop of state.popups) {
    const alpha = Math.max(0, pop.life / pop.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.9)';
    ctx.lineWidth = 3;
    ctx.strokeText(pop.text, pop.x, pop.y);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x, pop.y);
    ctx.restore();
  }

  if (state.nudge.tilted) {
    ctx.save();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
    ctx.fillRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);
    ctx.fillStyle = '#fca5a5';
    ctx.font = '900 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TILT', 220, 480);
    ctx.restore();
  }

  ctx.restore();
}
