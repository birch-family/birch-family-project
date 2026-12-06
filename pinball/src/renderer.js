import { TABLE_HEIGHT, TABLE_WIDTH } from './constants.js';

const STARFIELD = Array.from({ length: 42 }, (_, i) => ({
  x: ((i * 97) % 396) + 22,
  y: ((i * 151) % 700) + 45,
  r: (i % 3) * 0.55 + 0.8,
  phase: i * 0.7,
}));

function drawChromeRail(ctx, x1, y1, x2, y2, radius, outerColor, highlightColor) {
  ctx.save();
  ctx.lineCap = 'round';

  // Playfield cast shadow
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.lineWidth = radius * 2 + 1;
  ctx.beginPath();
  ctx.moveTo(x1 + 3, y1 + 4.5);
  ctx.lineTo(x2 + 3, y2 + 4.5);
  ctx.stroke();

  // Metallic rail base
  ctx.strokeStyle = outerColor;
  ctx.lineWidth = radius * 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Mid brushed steel body
  ctx.strokeStyle = highlightColor;
  ctx.lineWidth = Math.max(2, radius * 1.15);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Top cylindrical specular sheen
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

  // Dark recessed bezel in wood playfield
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

  // Translucent backlit acrylic insert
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

  // Printed black legend on insert
  ctx.shadowBlur = 0;
  ctx.globalAlpha = lit ? 0.92 : 0.45;
  ctx.fillStyle = lit ? '#020617' : '#e2e8f0';
  ctx.font = '900 8px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 0.5);
  ctx.restore();
}

function drawPlayfieldSurface(ctx, state) {
  const { table, elapsed } = state;
  const theme = table.machine.theme;

  // Base varnished playfield gradient
  const bg = ctx.createLinearGradient(0, 0, 0, TABLE_HEIGHT);
  bg.addColorStop(0, theme.bgTop);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgBot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);

  // Subtle woodgrain planks for realistic lacquered maple playfield feel
  ctx.save();
  ctx.globalAlpha = theme.pattern === 'rings' || theme.pattern === 'pine' ? 0.08 : 0.04;
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 1;
  for (let x = 26; x < 420; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, 30);
    ctx.bezierCurveTo(x + 4, 260, x - 4, 520, x, 790);
    ctx.stroke();
  }
  ctx.restore();

  // Ambient under-glass light pool
  const glow = ctx.createRadialGradient(220, 270, 20, 220, 270, 235);
  glow.addColorStop(0, theme.glowA);
  glow.addColorStop(0.55, theme.glowB);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(16, 40, 408, 460);

  // Theme pattern graphics
  ctx.save();
  if (theme.pattern === 'grid') {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.09)';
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
    ctx.strokeStyle = 'rgba(116, 198, 157, 0.12)';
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
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(145, 620);
    ctx.lineTo(195, 480);
    ctx.lineTo(245, 480);
    ctx.lineTo(295, 620);
    ctx.stroke();
  } else if (theme.pattern === 'compass') {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.15)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(220, 460);
    ctx.lineTo(220, 590);
    ctx.moveTo(155, 525);
    ctx.lineTo(285, 525);
    ctx.stroke();
  } else if (theme.pattern === 'rings') {
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.14)';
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

function drawPlayfieldInserts(ctx, state) {
  const { elapsed, multiballReady, ballSaverTimer, multiplier, table } = state;
  const theme = table.machine.theme;

  // Center emblem painted ring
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
  ctx.font = '900 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(theme.emblemTitle, 0, -14);
  ctx.restore();

  // Recessed Multiplier Lamp Inserts (2X, 3X, 5X)
  drawInsertLamp(ctx, 186, 545, 13, '2X', multiplier >= 2, '#38bdf8', 'circle');
  drawInsertLamp(ctx, 220, 558, 14, '3X', multiplier >= 3, '#facc15', 'circle');
  drawInsertLamp(ctx, 254, 545, 13, '5X', multiplier >= 5, '#f43f5e', 'circle');

  // Multiball Diamond Insert ahead of Scoop
  const pulse = Math.sin(elapsed * 8) > 0;
  drawInsertLamp(
    ctx,
    table.scoop.x,
    table.scoop.y + 44,
    16,
    multiballReady ? 'MULTI' : 'BONUS',
    multiballReady ? pulse : false,
    multiballReady ? '#f43f5e' : theme.gold,
    'diamond'
  );

  // Left & Right Target Bank Arrows
  const drawArrowInsert = (x, y, angle, color, lit) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.lineTo(11, 8);
    ctx.lineTo(0, 3);
    ctx.lineTo(-11, 8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = lit ? color : 'rgba(148, 163, 184, 0.22)';
    if (lit) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(8.5, 6);
    ctx.lineTo(0, 2);
    ctx.lineTo(-8.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  if (table.dropTargets.length > 0) {
    drawArrowInsert(78, 405, -1.15, '#22d3ee', !multiballReady && Math.sin(elapsed * 5) > 0);
  }
  if (table.rightTargets.length > 0) {
    drawArrowInsert(362, 405, 1.15, '#c084fc', Math.sin(elapsed * 5 + 1.5) > 0);
  }

  // Shoot Again / Ball Saved Recessed Insert between flippers
  const saverActive = ballSaverTimer > 0;
  const saverBlink = saverActive && (ballSaverTimer > 3 || Math.sin(elapsed * 16) > 0);
  drawInsertLamp(ctx, 220, 772, 19, 'SAVER', saverBlink, '#34d399', 'circle');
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

    // 1. Soft shadow beneath raised acrylic plastic
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.moveTo(p1[0] + 4, p1[1] + 6);
    ctx.lineTo(p2[0] + 4, p2[1] + 6);
    ctx.lineTo(p3[0] + 4, p3[1] + 6);
    ctx.closePath();
    ctx.fill();

    // 2. Stretched rubber ring around the 3 posts
    ctx.lineJoin = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = sl.flash ? '#fda4af' : '#e11d48';
    ctx.beginPath();
    ctx.moveTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    ctx.stroke();

    // 3. Raised printed acrylic plastic cap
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

    // Glossy acrylic top edge highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Star decal inside plastic
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.font = '900 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★', sl.labelX, sl.labelY);
    ctx.restore();

    // 3 Chrome mounting hex nuts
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
    const capY = b.y - 3; // 3D vertical lift above playfield

    ctx.save();
    // 1. Cast shadow on playfield
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.arc(b.x + 4, b.y + 6, b.r + 2, 0, Math.PI * 2);
    ctx.fill();

    // 2. Glowing under-cap LED ring & chrome skirt
    if (flash) {
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 24;
    } else {
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 10;
    }
    const skirtGrad = ctx.createRadialGradient(b.x, b.y, b.r * 0.4, b.x, b.y, skirtR);
    skirtGrad.addColorStop(0.55, '#1e293b');
    skirtGrad.addColorStop(0.8, flash ? '#ffffff' : b.color);
    skirtGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = skirtGrad;
    ctx.beginPath();
    ctx.arc(b.x, b.y, skirtR, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // 3. 3D Mushroom Dome Cap (lifted slightly upward)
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

    // Chrome rim around cap
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Printed concentric ring + value on top of cap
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

  // Left & Right 3D Metal Apron Plates covering bottom corners
  const drawApronWing = (pts, cardCenter, textLine1, textLine2, angle) => {
    ctx.save();
    // Apron shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x + 2, y - 3) : ctx.lineTo(x + 2, y - 3)));
    ctx.closePath();
    ctx.fill();

    // Painted steel apron gradient
    const grad = ctx.createLinearGradient(0, 680, 0, 820);
    grad.addColorStop(0, theme.wallOuter);
    grad.addColorStop(0.5, '#0f172a');
    grad.addColorStop(1, '#020617');
    ctx.fillStyle = grad;
    ctx.beginPath();
    pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();

    // Metallic bevel highlight along inner apron edge
    ctx.strokeStyle = theme.wallInner;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Bolted Cream Instruction Card
    ctx.translate(cardCenter[0], cardCenter[1]);
    ctx.rotate(angle);
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1;
    ctx.fillRect(-34, -14, 68, 28);
    ctx.strokeRect(-34, -14, 68, 28);

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 6.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(textLine1, 0, -3);
    ctx.fillStyle = '#475569';
    ctx.font = '700 5.5px system-ui, sans-serif';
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
    '3 BALLS · 50K EXTRA',
    'CLEAR TARGETS → MULTI',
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
    'COMPLETE TOP → 5X',
    -0.66
  );

  // Recessed Wooden/Brushed Metal Inner Cabinet Side Walls (left x=0..14, right x=470..480)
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

  // Top & Side Recessed Cabinet Shadows cast onto playfield
  const topShadow = ctx.createLinearGradient(0, 0, 0, 42);
  topShadow.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  topShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(13, 0, 456, 42);

  // Brushed Chrome Lockdown Bar across bottom edge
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
    // 1. Soft drop shadow on playfield
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    drawFlipperShape(3, 5, 0.5);
    ctx.fill();

    // 2. Colored outer rubber ring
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

    // 3. Raised 3D ivory molded plastic bat
    const batGrad = ctx.createLinearGradient(def.x, def.y - 6, tx, ty + 6);
    batGrad.addColorStop(0, '#ffffff');
    batGrad.addColorStop(0.55, '#e2e8f0');
    batGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = batGrad;
    drawFlipperShape(0, -1.5, -2.5);
    ctx.fill();

    // Molded center spine groove
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = def.baseRadius < 10 ? 2.2 : 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(def.x, def.y - 1.5);
    ctx.lineTo(tx, ty - 1.5);
    ctx.stroke();

    // Chrome pivot cap
    drawHexBolt(ctx, def.x, def.y - 1.5, def.baseRadius < 10 ? 3.2 : 4.2);
    ctx.restore();
  }
}

function draw3DPlunger(ctx, state) {
  const { plunger } = state.table;
  const currentY = plunger.restY + state.plunger.pull * (plunger.maxPullY - plunger.restY);
  const bottomY = 805;

  // Dark recessed shooter lane trough
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.fillRect(plunger.laneLeft, 195, plunger.laneRight - plunger.laneLeft, 785 - 195);

  ctx.save();
  // Chrome shooter shaft rod extending down through cabinet front
  const rodGrad = ctx.createLinearGradient(plunger.x - 4, 0, plunger.x + 4, 0);
  rodGrad.addColorStop(0, '#475569');
  rodGrad.addColorStop(0.45, '#f8fafc');
  rodGrad.addColorStop(1, '#334155');
  ctx.fillStyle = rodGrad;
  ctx.fillRect(plunger.x - 3.5, currentY + 6, 7, bottomY - currentY);

  // Coiled steel spring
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

  // Rubber plunger tip
  const tipGrad = ctx.createLinearGradient(plunger.x - 12, 0, plunger.x + 12, 0);
  tipGrad.addColorStop(0, '#991b1b');
  tipGrad.addColorStop(0.4, '#f87171');
  tipGrad.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = tipGrad;
  ctx.fillRect(plunger.x - 12, currentY, 24, 9);

  // Shooter knob plate at bottom rail
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(plunger.x - 13, 800, 26, 18);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(plunger.x - 10, 802, 20, 4);

  // Power gauge strip
  if (state.plunger.pull > 0.01) {
    const pct = state.plunger.pull;
    ctx.fillStyle = pct > 0.8 ? '#f43f5e' : pct > 0.45 ? '#facc15' : '#34d399';
    ctx.fillRect(plunger.x + 15, 784 - pct * 62, 4, pct * 62);
  }
  ctx.restore();
}

function draw3DBalls(ctx, state) {
  const accent = state.table.machine.theme.accent;
  for (const ball of state.balls) {
    for (let i = 0; i < ball.trail.length; i += 1) {
      const pt = ball.trail[i];
      const alpha = ((i + 1) / ball.trail.length) * 0.24;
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
    // Playfield shadow under steel ball
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.arc(ball.x + 3.5, ball.y + 5.5, ball.r, 0, Math.PI * 2);
    ctx.fill();

    // Realistic chrome pinball reflection sphere
    const grad = ctx.createRadialGradient(
      ball.x - ball.r * 0.38,
      ball.y - ball.r * 0.4,
      ball.r * 0.08,
      ball.x,
      ball.y,
      ball.r
    );
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.24, '#f1f5f9');
    grad.addColorStop(0.55, '#64748b');
    grad.addColorStop(0.82, '#1e293b');
    grad.addColorStop(1, '#94a3b8');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
    ctx.fill();

    // Crisp overhead studio specular pinpoint
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.arc(ball.x - ball.r * 0.34, ball.y - ball.r * 0.34, ball.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function renderPinballTable(ctx, state) {
  const { table, nudge } = state;
  const theme = table.machine.theme;

  ctx.save();
  ctx.clearRect(0, 0, TABLE_WIDTH, TABLE_HEIGHT);
  ctx.translate(nudge.shakeX, nudge.shakeY);

  drawPlayfieldSurface(ctx, state);
  drawPlayfieldInserts(ctx, state);

  // Top 4 Rollovers (recessed lamp lenses + 3D divider fins)
  for (let i = 0; i < table.rollovers.length; i += 1) {
    const ro = table.rollovers[i];
    const lit = state.starLit[i];
    const flash = state.flashTimers.rollovers[i] > 0;
    drawInsertLamp(ctx, ro.x, ro.y, ro.r, ro.label, lit || flash, theme.gold, 'circle');
  }

  // 3D Recessed Saucer Scoop
  {
    const sc = table.scoop;
    const flash = state.flashTimers.scoop > 0;
    const ready = state.multiballReady;
    ctx.save();

    // Outer glowing collar
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, sc.r + 3, 0, Math.PI * 2);
    ctx.fillStyle = ready ? 'rgba(244, 63, 94, 0.35)' : flash ? 'rgba(250, 204, 21, 0.35)' : 'rgba(15, 23, 42, 0.8)';
    ctx.fill();

    // Deep recessed hole shadow
    const holeGrad = ctx.createRadialGradient(sc.x, sc.y + 3, 2, sc.x, sc.y, sc.r);
    holeGrad.addColorStop(0, '#000000');
    holeGrad.addColorStop(0.7, '#0f172a');
    holeGrad.addColorStop(1, '#475569');
    ctx.fillStyle = holeGrad;
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, sc.r, 0, Math.PI * 2);
    ctx.fill();

    // Curved steel kicker lip at top arch of saucer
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

  // 3D Orbit Spinners with metal wire posts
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

    // 3D spinning flag plate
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

  // 3D Chrome Steel Guide Walls
  for (const w of table.walls) {
    drawChromeRail(ctx, w.x1, w.y1, w.x2, w.y2, w.r, theme.wallOuter, theme.wallInner);
  }

  // One-way spring wire gate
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

  // 3D Slingshot Acrylic Plastics + Rubber Rings
  draw3DSlingshotPlastics(ctx, state);

  // 3D Left Drop Targets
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

  // 3D Right Standup Targets
  for (let i = 0; i < table.rightTargets.length; i += 1) {
    const rt = table.rightTargets[i];
    const lit = state.rightTargetsLit[i];
    const flash = state.flashTimers.rightTargets[i] > 0;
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

  // 3D Rubber-Wrapped Metal Posts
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

  // 3D Mushroom Pop Bumpers
  draw3DBumpers(ctx, state);

  // 3D Apron Wings, Cabinet Side Rails & Lockdown Bar
  draw3DApronsAndCabinet(ctx, state);

  draw3DPlunger(ctx, state);
  draw3DFlippers(ctx, state);
  draw3DBalls(ctx, state);

  // Particles
  for (const p of state.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Floating Score Popups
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

  // Subtle diagonal tempered Playfield Glass reflections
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
