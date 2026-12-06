import { TABLE_HEIGHT, TABLE_WIDTH } from './constants.js';
import { getMovingTargetSegment } from './physics.js';

const STARFIELD = Array.from({ length: 42 }, (_, i) => ({
  x: ((i * 97) % 396) + 22,
  y: ((i * 151) % 700) + 45,
  r: (i % 3) * 0.55 + 0.8,
  phase: i * 0.7,
}));

function drawChromeRail(ctx, x1, y1, x2, y2, radius, outerColor, highlightColor) {
  ctx.save();
  ctx.lineCap = 'round';

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.lineWidth = radius * 2 + 1;
  ctx.beginPath();
  ctx.moveTo(x1 + 3, y1 + 4.5);
  ctx.lineTo(x2 + 3, y2 + 4.5);
  ctx.stroke();

  ctx.strokeStyle = outerColor;
  ctx.lineWidth = radius * 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.strokeStyle = highlightColor;
  ctx.lineWidth = Math.max(2, radius * 1.15);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = Math.max(1, radius * 0.42);
  ctx.beginPath();
  ctx.moveTo(x1 - 0.6, y1 - 0.8);
  ctx.lineTo(x2 - 0.6, y2 - 0.8);
  ctx.stroke();
  ctx.restore();
}

function drawHexBolt(ctx, x, y, r = 3.2) {
  ctx.save();
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(x - r * 0.22, y - r * 0.22, r * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.45, y);
  ctx.lineTo(x + r * 0.45, y);
  ctx.stroke();
  ctx.restore();
}

function drawInsertLamp(ctx, x, y, radius, label, lit, color, shape = 'circle') {
  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
  ctx.lineWidth = 2;

  ctx.beginPath();
  if (shape === 'diamond') {
    ctx.moveTo(0, -radius);
    ctx.lineTo(radius * 0.85, 0);
    ctx.lineTo(0, radius);
    ctx.lineTo(-radius * 0.85, 0);
    ctx.closePath();
  } else {
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();

  const grad = ctx.createRadialGradient(0, -radius * 0.2, 1, 0, 0, radius);
  if (lit) {
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, color);
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.7)');
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
  } else {
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    grad.addColorStop(0.55, color);
    grad.addColorStop(1, 'rgba(2, 6, 23, 0.85)');
    ctx.globalAlpha = 0.28;
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  if (shape === 'diamond') {
    ctx.moveTo(0, -(radius - 2));
    ctx.lineTo((radius - 2) * 0.85, 0);
    ctx.lineTo(0, radius - 2);
    ctx.lineTo(-(radius - 2) * 0.85, 0);
    ctx.closePath();
  } else {
    ctx.arc(0, 0, radius - 2, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.globalAlpha = lit ? 0.92 : 0.45;
  ctx.fillStyle = lit ? '#020617' : '#e2e8f0';
  ctx.font = '900 7.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 0.5);
  ctx.restore();
}

function drawPlayfieldSurface(ctx, state) {
  const { table, elapsed } = state;
  const theme = table.machine.theme;

  const bg = ctx.createLinearGradient(0, 0, 0, TABLE_HEIGHT);
  bg.addColorStop(0, theme.bgTop);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgBot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);

  // Lacquered maple woodgrain
  ctx.save();
  ctx.globalAlpha = theme.pattern === 'pine' ? 0.08 : 0.04;
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 1;
  for (let x = 26; x < TABLE_WIDTH - 60; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, 30);
    ctx.bezierCurveTo(x + 4, 340, x - 4, 720, x, TABLE_HEIGHT - 30);
    ctx.stroke();
  }
  ctx.restore();

  const glow = ctx.createRadialGradient(295, 340, 20, 295, 340, 290);
  glow.addColorStop(0, theme.glowA);
  glow.addColorStop(0.55, theme.glowB);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(10, 40, 570, 560);

  ctx.save();
  if (theme.pattern === 'grid') {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.10)';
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
    ctx.strokeStyle = 'rgba(116, 198, 157, 0.14)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i += 1) {
      const y = 470 + i * 36;
      ctx.beginPath();
      ctx.moveTo(155, y + 24);
      ctx.lineTo(220, y);
      ctx.lineTo(285, y + 24);
      ctx.stroke();
    }
  } else if (theme.pattern === 'compass') {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(220, 536, 72, 0, Math.PI * 2);
    ctx.moveTo(220, 456);
    ctx.lineTo(220, 616);
    ctx.moveTo(140, 536);
    ctx.lineTo(300, 536);
    ctx.stroke();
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

function drawPlayfieldInserts(ctx, state) {
  const { elapsed, multiballReady, ballSaverTimer, multiplier, table, mode } = state;
  const theme = table.machine.theme;

  ctx.save();
  ctx.translate(220, 536);
  ctx.strokeStyle = theme.gold;
  ctx.globalAlpha = 0.3;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 45, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.45;
  ctx.fillStyle = theme.gold;
  ctx.font = '900 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(theme.emblemTitle, 0, -16);
  ctx.restore();

  drawInsertLamp(ctx, 186, 546, 13, '2X', multiplier >= 2, '#38bdf8', 'circle');
  drawInsertLamp(ctx, 220, 558, 14, '3X', multiplier >= 3, '#facc15', 'circle');
  drawInsertLamp(ctx, 254, 546, 13, '5X', multiplier >= 5, '#f43f5e', 'circle');

  const pulse = Math.sin(elapsed * 8) > 0;
  drawInsertLamp(
    ctx,
    table.scoop.x,
    table.scoop.y + 42,
    16,
    multiballReady ? 'MULTI' : mode.active ? 'MODE' : 'BONUS',
    multiballReady ? pulse : mode.active,
    multiballReady ? '#f43f5e' : theme.gold,
    'diamond'
  );

  // Minigame progress badge painted on lower-center playfield
  if (mode.active) {
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
    ctx.strokeStyle = theme.gold;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(142, 602, 156, 26, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.font = '900 9.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${mode.name} · ${mode.progress}/${mode.goal} ${mode.unit}`, 220, 619);
    ctx.restore();
  }

  // Shoot Again / Ball Saved Insert
  const saverActive = ballSaverTimer > 0;
  const saverBlink = saverActive && (ballSaverTimer > 3 || Math.sin(elapsed * 16) > 0);
  drawInsertLamp(ctx, 220, 772, 18, 'SAVER', saverBlink, '#34d399', 'circle');
}

function drawRampEntries(ctx, state) {
  const { table, elapsed, mode } = state;
  for (const ramp of table.ramps) {
    const { x, y } = ramp.entry;
    const pulse = 0.65 + 0.35 * Math.sin(elapsed * 6);
    ctx.save();
    ctx.translate(x, y);

    // Glowing entrance gate chevron
    ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ramp.color;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = mode.active ? 1 : pulse;
    ctx.shadowColor = ramp.color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(-10, 6);
    ctx.lineTo(0, -9);
    ctx.lineTo(10, 6);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 7px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RAMP', 0, 15);
    ctx.restore();
  }
}

function drawElevatedWireformRamps(ctx, state) {
  const { table } = state;
  for (const ramp of table.ramps) {
    const pts = ramp.path;
    if (pts.length < 2) continue;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Elevated drop shadow far down-right on playfield below
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.lineWidth = 18;
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x + 8, p.y + 12) : ctx.lineTo(p.x + 8, p.y + 12)));
    ctx.stroke();

    // Translucent colored acrylic ramp bed
    ctx.strokeStyle = ramp.color;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 20;
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    // Twin chrome steel wireform rails along the ramp edges
    ctx.globalAlpha = 0.92;
    for (const offset of [-8, 8]) {
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      pts.forEach((p, idx) =>
        idx === 0 ? ctx.moveTo(p.x + offset, p.y) : ctx.lineTo(p.x + offset, p.y)
      );
      ctx.stroke();

      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      pts.forEach((p, idx) =>
        idx === 0 ? ctx.moveTo(p.x + offset - 0.5, p.y - 0.5) : ctx.lineTo(p.x + offset - 0.5, p.y - 0.5)
      );
      ctx.stroke();
    }

    // Periodic wireform cross-rungs
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5;
      const my = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.beginPath();
      ctx.moveTo(mx - 8, my);
      ctx.lineTo(mx + 8, my);
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawMovingToy(ctx, state) {
  const mt = state.table.movingTarget;
  if (!mt) return;
  const seg = getMovingTargetSegment(mt, state.elapsed);
  const flash = state.flashTimers.movingTarget > 0;

  ctx.save();
  // Drop shadow on playfield
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.beginPath();
  ctx.roundRect(seg.x1 + 3, seg.y1 - 8 + 5, mt.halfWidth * 2, 16, 7);
  ctx.fill();

  if (mt.id === 'ghost-galleon') {
    // 3D Pirate Ship hull + glowing sail!
    const hullGrad = ctx.createLinearGradient(seg.x1, seg.y1 - 10, seg.x2, seg.y1 + 10);
    hullGrad.addColorStop(0, flash ? '#ffffff' : '#92400e');
    hullGrad.addColorStop(0.5, flash ? '#fef08a' : '#d97706');
    hullGrad.addColorStop(1, '#78350f');
    ctx.fillStyle = hullGrad;
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(seg.x1 - 3, seg.y1 - 4);
    ctx.lineTo(seg.x2 + 3, seg.y1 - 4);
    ctx.lineTo(seg.x2 - 4, seg.y1 + 8);
    ctx.lineTo(seg.x1 + 4, seg.y1 + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing ghost sail
    ctx.fillStyle = flash ? '#ffffff' : 'rgba(45, 212, 191, 0.9)';
    ctx.beginPath();
    ctx.moveTo(seg.cx - 8, seg.y1 - 5);
    ctx.lineTo(seg.cx, seg.y1 - 20);
    ctx.lineTo(seg.cx + 9, seg.y1 - 5);
    ctx.closePath();
    ctx.fill();
  } else if (mt.id === 'firewall-shield') {
    // Glowing Neon Cyber Firewall Gate
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = flash ? 20 : 10;
    ctx.fillStyle = flash ? '#ffffff' : '#0891b2';
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(seg.x1, seg.y1 - 7, mt.halfWidth * 2, 14, 6);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ecfeff';
    ctx.font = '900 7px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('FIREWALL', seg.cx, seg.y1 + 2.5);
  } else {
    // Alpine Ski-Lift Gondola Car
    ctx.fillStyle = flash ? '#ffffff' : '#1b4332';
    ctx.strokeStyle = '#e6be5a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(seg.x1, seg.y1 - 8, mt.halfWidth * 2, 16, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef3c7';
    ctx.font = '900 7px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GONDOLA', seg.cx, seg.y1 + 2.5);
  }
  ctx.restore();
}

function draw3DSlingshotPlastics(ctx, state) {
  const { table, flashTimers } = state;
  const theme = table.machine.theme;

  const slings = [
    {
      pts: [
        [98, 540],
        [98, 634],
        [150, 658],
      ],
      flash: flashTimers.slings[0] > 0,
      labelX: 115,
      labelY: 615,
    },
    {
      pts: [
        [342, 540],
        [342, 634],
        [290, 658],
      ],
      flash: flashTimers.slings[1] > 0,
      labelX: 325,
      labelY: 615,
    },
  ];

  for (const sl of slings) {
    const [p1, p2, p3] = sl.pts;

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.moveTo(p1[0] + 4, p1[1] + 6);
    ctx.lineTo(p2[0] + 4, p2[1] + 6);
    ctx.lineTo(p3[0] + 4, p3[1] + 6);
    ctx.closePath();
    ctx.fill();

    ctx.lineJoin = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = sl.flash ? '#fda4af' : '#e11d48';
    ctx.beginPath();
    ctx.moveTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    ctx.stroke();

    const grad = ctx.createLinearGradient(p1[0], p1[1], p3[0], p3[1]);
    grad.addColorStop(0, sl.flash ? '#ffffff' : theme.accent);
    grad.addColorStop(0.5, theme.wallOuter);
    grad.addColorStop(1, theme.gold);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.font = '900 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★', sl.labelX, sl.labelY);
    ctx.restore();

    drawHexBolt(ctx, p1[0], p1[1], 3.4);
    drawHexBolt(ctx, p2[0], p2[1], 3.4);
    drawHexBolt(ctx, p3[0], p3[1], 3.4);
  }
}

function draw3DBumpers(ctx, state) {
  const { table, flashTimers } = state;

  for (let i = 0; i < table.bumpers.length; i += 1) {
    const b = table.bumpers[i];
    const flash = flashTimers.bumpers[i] > 0;
    const skirtR = flash ? b.r + 5 : b.r + 1.5;
    const capR = b.r * 0.86;
    const capY = b.y - 3;

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.arc(b.x + 4, b.y + 6, b.r + 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = b.color;
    ctx.shadowBlur = flash ? 24 : 10;
    const skirtGrad = ctx.createRadialGradient(b.x, b.y, b.r * 0.4, b.x, b.y, skirtR);
    skirtGrad.addColorStop(0.55, '#1e293b');
    skirtGrad.addColorStop(0.8, flash ? '#ffffff' : b.color);
    skirtGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = skirtGrad;
    ctx.beginPath();
    ctx.arc(b.x, b.y, skirtR, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    const capGrad = ctx.createRadialGradient(
      b.x - capR * 0.3,
      capY - capR * 0.35,
      capR * 0.1,
      b.x,
      capY,
      capR
    );
    capGrad.addColorStop(0, '#ffffff');
    capGrad.addColorStop(0.32, flash ? '#fef08a' : b.color);
    capGrad.addColorStop(0.82, '#0f172a');
    capGrad.addColorStop(1, '#020617');
    ctx.fillStyle = capGrad;
    ctx.beginPath();
    ctx.arc(b.x, capY, capR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(b.x, capY, capR * 0.52, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('250', b.x, capY + 0.5);
    ctx.restore();
  }
}

function draw3DApronsAndCabinet(ctx, state) {
  const theme = state.table.machine.theme;

  const drawApronWing = (pts, cardCenter, textLine1, textLine2, angle) => {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x + 2, y - 3) : ctx.lineTo(x + 2, y - 3)));
    ctx.closePath();
    ctx.fill();

    const grad = ctx.createLinearGradient(0, 680, 0, 820);
    grad.addColorStop(0, theme.wallOuter);
    grad.addColorStop(0.5, '#0f172a');
    grad.addColorStop(1, '#020617');
    ctx.fillStyle = grad;
    ctx.beginPath();
    pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = theme.wallInner;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.translate(cardCenter[0], cardCenter[1]);
    ctx.rotate(angle);
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1;
    ctx.fillRect(-34, -14, 68, 28);
    ctx.strokeRect(-34, -14, 68, 28);

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 6.2px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(textLine1, 0, -3);
    ctx.fillStyle = '#475569';
    ctx.font = '700 5.3px system-ui, sans-serif';
    ctx.fillText(textLine2, 0, 7);
    ctx.restore();
  };

  drawApronWing(
    [
      [16, 678],
      [130, 776],
      [162, 816],
      [16, 816],
    ],
    [68, 764],
    'RAMPS → MINIGAME',
    'TARGETS → MULTIBALL',
    0.66
  );

  drawApronWing(
    [
      [424, 678],
      [310, 776],
      [278, 816],
      [424, 816],
    ],
    [372, 764],
    theme.emblemTitle,
    '3 BALLS · 50K EXTRA',
    -0.66
  );

  const leftCabinet = ctx.createLinearGradient(0, 0, 14, 0);
  leftCabinet.addColorStop(0, '#090d16');
  leftCabinet.addColorStop(0.65, '#1e293b');
  leftCabinet.addColorStop(1, '#475569');
  ctx.fillStyle = leftCabinet;
  ctx.fillRect(0, 0, 13, TABLE_HEIGHT);

  const rightCabinet = ctx.createLinearGradient(469, 0, 480, 0);
  rightCabinet.addColorStop(0, '#475569');
  rightCabinet.addColorStop(0.4, '#1e293b');
  rightCabinet.addColorStop(1, '#090d16');
  ctx.fillStyle = rightCabinet;
  ctx.fillRect(469, 0, 11, TABLE_HEIGHT);

  const topShadow = ctx.createLinearGradient(0, 0, 0, 42);
  topShadow.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  topShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(13, 0, 456, 42);

  const lockGrad = ctx.createLinearGradient(0, 804, 0, 820);
  lockGrad.addColorStop(0, '#94a3b8');
  lockGrad.addColorStop(0.2, '#e2e8f0');
  lockGrad.addColorStop(0.55, '#475569');
  lockGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = lockGrad;
  ctx.fillRect(0, 805, TABLE_WIDTH, 15);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillRect(0, 805, TABLE_WIDTH, 1.5);
}

function draw3DFlippers(ctx, state) {
  const theme = state.table.machine.theme;

  for (let i = 0; i < state.table.flippers.length; i += 1) {
    const def = state.table.flippers[i];
    const fState = state.flipperStates[i];
    const tx = def.x + def.length * Math.cos(fState.angle);
    const ty = def.y + def.length * Math.sin(fState.angle);
    const nx = -Math.sin(fState.angle);
    const ny = Math.cos(fState.angle);

    const drawFlipperShape = (ox, oy, expand = 0) => {
      const rB = def.baseRadius + expand;
      const rT = def.tipRadius + expand;
      ctx.beginPath();
      ctx.moveTo(def.x + ox + nx * rB, def.y + oy + ny * rB);
      ctx.lineTo(tx + ox + nx * rT, ty + oy + ny * rT);
      ctx.arc(tx + ox, ty + oy, rT, fState.angle + Math.PI / 2, fState.angle - Math.PI / 2, true);
      ctx.lineTo(def.x + ox - nx * rB, def.y + oy - ny * rB);
      ctx.arc(def.x + ox, def.y + oy, rB, fState.angle - Math.PI / 2, fState.angle + Math.PI / 2, true);
      ctx.closePath();
    };

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    drawFlipperShape(3, 5, 0.5);
    ctx.fill();

    ctx.fillStyle = state.nudge.tilted
      ? '#ef4444'
      : fState.active
        ? theme.flipperActive
        : theme.flipperAccent;
    if (fState.active && !state.nudge.tilted) {
      ctx.shadowColor = theme.flipperActive;
      ctx.shadowBlur = 14;
    }
    drawFlipperShape(0, 0, 0);
    ctx.fill();
    ctx.shadowBlur = 0;

    const batGrad = ctx.createLinearGradient(def.x, def.y - 6, tx, ty + 6);
    batGrad.addColorStop(0, '#ffffff');
    batGrad.addColorStop(0.55, '#e2e8f0');
    batGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = batGrad;
    drawFlipperShape(0, -1.5, -2.5);
    ctx.fill();

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = def.baseRadius < 10 ? 2.2 : 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(def.x, def.y - 1.5);
    ctx.lineTo(tx, ty - 1.5);
    ctx.stroke();

    drawHexBolt(ctx, def.x, def.y - 1.5, def.baseRadius < 10 ? 3.2 : 4.2);
    ctx.restore();
  }
}

function draw3DPlunger(ctx, state) {
  const { plunger } = state.table;
  const currentY = plunger.restY + state.plunger.pull * (plunger.maxPullY - plunger.restY);
  const bottomY = 805;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.fillRect(plunger.laneLeft, 195, plunger.laneRight - plunger.laneLeft, 785 - 195);

  ctx.save();
  const rodGrad = ctx.createLinearGradient(plunger.x - 4, 0, plunger.x + 4, 0);
  rodGrad.addColorStop(0, '#475569');
  rodGrad.addColorStop(0.45, '#f8fafc');
  rodGrad.addColorStop(1, '#334155');
  ctx.fillStyle = rodGrad;
  ctx.fillRect(plunger.x - 3.5, currentY + 6, 7, bottomY - currentY);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  const coils = 8;
  const springTop = currentY + 9;
  const springHeight = Math.max(8, 785 - springTop);
  for (let i = 0; i <= coils; i += 1) {
    const y = springTop + (springHeight * i) / coils;
    const x = plunger.x + (i % 2 === 0 ? -9 : 9);
    if (i === 0) ctx.moveTo(plunger.x, springTop);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tipGrad = ctx.createLinearGradient(plunger.x - 12, 0, plunger.x + 12, 0);
  tipGrad.addColorStop(0, '#991b1b');
  tipGrad.addColorStop(0.4, '#f87171');
  tipGrad.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = tipGrad;
  ctx.fillRect(plunger.x - 12, currentY, 24, 9);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(plunger.x - 13, 800, 26, 18);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(plunger.x - 10, 802, 20, 4);

  if (state.plunger.pull > 0.01) {
    const pct = state.plunger.pull;
    ctx.fillStyle = pct > 0.8 ? '#f43f5e' : pct > 0.45 ? '#facc15' : '#34d399';
    ctx.fillRect(plunger.x + 15, 784 - pct * 62, 4, pct * 62);
  }
  ctx.restore();
}

function drawBallSingle(ctx, ball, accent, onRamp) {
  const drawR = onRamp ? ball.r * 1.15 : ball.r;
  const shadowOffX = onRamp ? 8 : 3.5;
  const shadowOffY = onRamp ? 12 : 5.5;

  for (let i = 0; i < ball.trail.length; i += 1) {
    const pt = ball.trail[i];
    const alpha = ((i + 1) / ball.trail.length) * (onRamp ? 0.34 : 0.24);
    const r = drawR * (0.45 + 0.5 * ((i + 1) / ball.trail.length));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.fillStyle = onRamp ? 'rgba(0, 0, 0, 0.38)' : 'rgba(0, 0, 0, 0.55)';
  ctx.beginPath();
  ctx.arc(ball.x + shadowOffX, ball.y + shadowOffY, drawR, 0, Math.PI * 2);
  ctx.fill();

  const grad = ctx.createRadialGradient(
    ball.x - drawR * 0.38,
    ball.y - drawR * 0.4,
    drawR * 0.08,
    ball.x,
    ball.y,
    drawR
  );
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.24, '#f1f5f9');
  grad.addColorStop(0.55, '#64748b');
  grad.addColorStop(0.82, '#1e293b');
  grad.addColorStop(1, '#94a3b8');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, drawR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.beginPath();
  ctx.arc(ball.x - drawR * 0.34, ball.y - drawR * 0.34, drawR * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function renderPinballTable(ctx, state) {
  const { table, nudge } = state;
  const theme = table.machine.theme;

  ctx.save();
  ctx.clearRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);
  ctx.translate(nudge.shakeX, nudge.shakeY);

  drawPlayfieldSurface(ctx, state);
  drawPlayfieldInserts(ctx, state);
  drawRampEntries(ctx, state);

  for (let i = 0; i < table.rollovers.length; i += 1) {
    const ro = table.rollovers[i];
    const lit = state.starLit[i];
    const flash = state.flashTimers.rollovers[i] > 0;
    drawInsertLamp(ctx, ro.x, ro.y, ro.r, ro.label, lit || flash, theme.gold, 'circle');
  }

  // Scoop
  {
    const sc = table.scoop;
    const flash = state.flashTimers.scoop > 0;
    const ready = state.multiballReady;
    ctx.save();
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, sc.r + 3, 0, Math.PI * 2);
    ctx.fillStyle = ready ? 'rgba(244, 63, 94, 0.35)' : flash ? 'rgba(250, 204, 21, 0.35)' : 'rgba(15, 23, 42, 0.8)';
    ctx.fill();

    const holeGrad = ctx.createRadialGradient(sc.x, sc.y + 3, 2, sc.x, sc.y, sc.r);
    holeGrad.addColorStop(0, '#000000');
    holeGrad.addColorStop(0.7, '#0f172a');
    holeGrad.addColorStop(1, '#475569');
    ctx.fillStyle = holeGrad;
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, sc.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ready ? '#fb7185' : '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, sc.r - 1, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();

    ctx.fillStyle = ready ? '#fda4af' : '#fde68a';
    ctx.font = '900 7.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ready ? 'MULTI' : sc.label, sc.x, sc.y + 3);
    ctx.restore();
  }

  // Orbit Spinners
  for (let i = 0; i < table.spinners.length; i += 1) {
    const sp = table.spinners[i];
    const spState = state.spinners[i];
    const cosScale = Math.max(0.16, Math.abs(Math.cos(spState.angle)));
    ctx.save();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sp.x1, sp.cy);
    ctx.lineTo(sp.x2, sp.cy);
    ctx.stroke();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(sp.cx - 15, sp.cy - 4 * cosScale + 4, 30, 8 * cosScale);
    const flagGrad = ctx.createLinearGradient(sp.cx - 16, sp.cy - 6, sp.cx + 16, sp.cy + 6);
    flagGrad.addColorStop(0, '#ffffff');
    flagGrad.addColorStop(0.5, theme.accent);
    flagGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = flagGrad;
    ctx.fillRect(sp.cx - 16, sp.cy - 5 * cosScale, 32, 10 * cosScale);
    ctx.restore();
  }

  for (const w of table.walls) {
    drawChromeRail(ctx, w.x1, w.y1, w.x2, w.y2, w.r, theme.wallOuter, theme.wallInner);
  }

  for (const g of table.oneWayGates) {
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = '#cbd5e1';
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(g.x1, g.y1);
    ctx.lineTo(g.x2, g.y2);
    ctx.stroke();
    ctx.restore();
  }

  draw3DSlingshotPlastics(ctx, state);

  for (let i = 0; i < table.dropTargets.length; i += 1) {
    const dt = table.dropTargets[i];
    const down = state.dropTargetsDown[i];
    const flash = state.flashTimers.dropTargets[i] > 0;
    if (down) {
      drawChromeRail(ctx, dt.x1, dt.y1, dt.x2, dt.y2, 3, '#020617', '#1e293b');
    } else {
      drawChromeRail(ctx, dt.x1, dt.y1, dt.x2, dt.y2, dt.r + 0.5, '#0891b2', flash ? '#ffffff' : '#22d3ee');
    }
  }

  for (let i = 0; i < table.rightTargets.length; i += 1) {
    const rt = table.rightTargets[i];
    const lit = state.rightTargetsLit[i];
    const flash = state.flashTimers.rightTargets[i] > 0;
    if (table.machine.rightBankIsDrop && lit) {
      drawChromeRail(ctx, rt.x1, rt.y1, rt.x2, rt.y2, 3, '#020617', '#1e293b');
    } else {
      drawChromeRail(
        ctx,
        rt.x1,
        rt.y1,
        rt.x2,
        rt.y2,
        rt.r + 0.5,
        '#581c87',
        flash ? '#ffffff' : lit ? '#d8b4fe' : '#a855f7'
      );
    }
  }

  for (const post of table.posts) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.arc(post.x + 2.5, post.y + 4, post.r + 1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = post.color;
    ctx.beginPath();
    ctx.arc(post.x, post.y, post.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawHexBolt(ctx, post.x, post.y, post.r * 0.55);
  }

  // Pop-up Center Save Post (rises between flippers during modes & multiball!)
  if (state.centerPostTimer > 0 && table.centerPost) {
    const cp = table.centerPost;
    ctx.save();
    ctx.shadowColor = '#34d399';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(cp.x, cp.y, cp.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore();
    drawHexBolt(ctx, cp.x, cp.y, 4.5);
  }

  drawMovingToy(ctx, state);
  draw3DBumpers(ctx, state);
  draw3DApronsAndCabinet(ctx, state);
  draw3DPlunger(ctx, state);
  draw3DFlippers(ctx, state);

  // Ground balls render UNDER the elevated wireform ramps
  for (const ball of state.balls) {
    if (ball.layer !== 'ramp') drawBallSingle(ctx, ball, theme.accent, false);
  }

  // Elevated Wireform Ramps render OVER the playfield
  drawElevatedWireformRamps(ctx, state);

  // Ramp-layer balls render ON TOP of the elevated wireform ramps!
  for (const ball of state.balls) {
    if (ball.layer === 'ramp') drawBallSingle(ctx, ball, theme.gold, true);
  }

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
    ctx.font = '900 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
    ctx.lineWidth = 3.5;
    ctx.strokeText(pop.text, pop.x, pop.y);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x, pop.y);
    ctx.restore();
  }

  ctx.save();
  const glass = ctx.createLinearGradient(0, 0, TABLE_WIDTH, TABLE_HEIGHT * 0.75);
  glass.addColorStop(0, 'rgba(255, 255, 255, 0.045)');
  glass.addColorStop(0.28, 'rgba(255, 255, 255, 0)');
  glass.addColorStop(0.42, 'rgba(255, 255, 255, 0.03)');
  glass.addColorStop(0.65, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glass;
  ctx.fillRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);
  ctx.restore();

  if (state.nudge.tilted) {
    ctx.save();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
    ctx.fillRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);
    ctx.fillStyle = '#fca5a5';
    ctx.font = '900 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TILT', 220, 480);
    ctx.restore();
  }

  ctx.restore();
}
