// Subtle, slow animated meadow background featuring fluffy Golden Retriever puppies
// and playful grown Golden Retrievers trotting, sniffing flowers, chasing butterflies,
// and bounding after a tennis ball. Zero DOM/layout reads and zero per-frame array
// allocations in the animation loop.

const COATS = [
  // English cream golden
  { body: '#f4dfb7', light: '#fdf4e1', ear: '#d8b67b', outline: '#9b7b48', shadow: '#e4cb9b' },
  // Classic honey golden
  { body: '#e7b96b', light: '#f8dca3', ear: '#c58b3b', outline: '#8b5c22', shadow: '#d6a250' },
  // Warm sunset golden
  { body: '#da984d', light: '#f1c484', ear: '#b46f29', outline: '#7a4617', shadow: '#c58238' },
];

const COLLARS = ['#d96b6b', '#5fa685', '#6899c9', '#c988b8', null];

function makeInitialActors() {
  // Ordered back-to-front by yFrac so we never sort or allocate during animation frames.
  return [
    // Distant playful grown golden bounding slowly across the upper hill
    {
      id: 'hill-runner',
      kind: 'grown',
      behavior: 'run',
      coat: COATS[2],
      collar: COLLARS[1],
      xFrac: 0.82,
      yFrac: 0.34,
      dir: -1,
      speed: 36,
      phase: 1.7,
      scale: 0.78,
    },
    // Little puppy waddling across the upper meadow ridge
    {
      id: 'far-pup',
      kind: 'puppy',
      behavior: 'waddle',
      coat: COATS[0],
      collar: COLLARS[3],
      xFrac: 0.16,
      yFrac: 0.35,
      dir: 1,
      speed: 16,
      phase: 5.0,
      scale: 0.86,
    },
    // Grown playful golden chasing a gently bouncing tennis ball in the open meadow band
    {
      id: 'ball-chaser',
      kind: 'grown',
      behavior: 'fetch',
      coat: COATS[1],
      collar: COLLARS[0],
      xFrac: 0.36,
      yFrac: 0.38,
      dir: 1,
      speed: 42,
      phase: 0.3,
      scale: 0.96,
      ballOffset: 88,
    },
    // Fluffy puppy trotting slowly after a fluttering butterfly
    {
      id: 'butterfly-pup',
      kind: 'puppy',
      behavior: 'butterfly',
      coat: COATS[0],
      collar: COLLARS[2],
      xFrac: 0.68,
      yFrac: 0.4,
      dir: -1,
      speed: 19,
      phase: 0.9,
      scale: 0.95,
    },
    // Cozy sitting puppy wagging its tail happily near the left margin
    {
      id: 'sit-pup',
      kind: 'puppy',
      behavior: 'sit',
      coat: COATS[1],
      collar: COLLARS[0],
      xFrac: 0.08,
      yFrac: 0.48,
      dir: 1,
      speed: 0,
      phase: 1.1,
      scale: 0.92,
    },
    // Curious little puppy waddling & pausing to sniff flowers in mid meadow
    {
      id: 'sniff-pup',
      kind: 'puppy',
      behavior: 'sniff',
      coat: COATS[2],
      collar: COLLARS[1],
      xFrac: 0.88,
      yFrac: 0.58,
      dir: -1,
      speed: 17,
      phase: 2.4,
      scale: 0.95,
      pauseTimer: 0,
      walkTimer: 4.2,
    },
    // Playful tumbling little puppy near the lower meadow
    {
      id: 'trot-pup',
      kind: 'puppy',
      behavior: 'waddle',
      coat: COATS[0],
      collar: COLLARS[3],
      xFrac: 0.72,
      yFrac: 0.85,
      dir: -1,
      speed: 22,
      phase: 4.2,
      scale: 1.04,
    },
    // Grown playful golden romping cheerfully along the bottom lawn
    {
      id: 'lawn-romper',
      kind: 'grown',
      behavior: 'run',
      coat: COATS[1],
      collar: COLLARS[2],
      xFrac: 0.22,
      yFrac: 0.9,
      dir: 1,
      speed: 44,
      phase: 3.1,
      scale: 1.08,
    },
  ];
}

function makeDecorations() {
  const flowers = [];
  for (let i = 0; i < 24; i += 1) {
    const sx = ((i * 197 + 43) % 1000) / 1000;
    const sy = 0.16 + (((i * 313 + 71) % 800) / 1000);
    flowers.push({
      xFrac: sx,
      yFrac: sy,
      kind: i % 3, // 0 daisy, 1 buttercup, 2 grass tuft
      size: 0.75 + (i % 4) * 0.18,
      phase: i * 0.7,
    });
  }
  const motes = [];
  for (let i = 0; i < 14; i += 1) {
    motes.push({
      xFrac: ((i * 257 + 19) % 1000) / 1000,
      yFrac: ((i * 173 + 53) % 850) / 1000,
      speedX: 6 + (i % 5) * 2.5,
      driftY: 4 + (i % 4) * 2,
      size: 2.2 + (i % 3) * 1.1,
      phase: i * 1.1,
    });
  }
  return { flowers, motes };
}

function drawStaticBackdrop(ctx, w, h, dark) {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  if (dark) {
    sky.addColorStop(0, '#0f1c16');
    sky.addColorStop(0.24, '#172a21');
    sky.addColorStop(1, '#12221a');
  } else {
    sky.addColorStop(0, '#fffaf0');
    sky.addColorStop(0.22, '#f8eed9');
    sky.addColorStop(1, '#edf3dd');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Soft warm sun / moon glow
  const sunX = w * 0.87;
  const sunY = h * 0.09;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, Math.min(w, h) * 0.34);
  if (dark) {
    sunGrad.addColorStop(0, 'rgba(244, 214, 138, 0.2)');
    sunGrad.addColorStop(0.5, 'rgba(230, 190, 90, 0.06)');
    sunGrad.addColorStop(1, 'rgba(230, 190, 90, 0)');
  } else {
    sunGrad.addColorStop(0, 'rgba(255, 224, 142, 0.62)');
    sunGrad.addColorStop(0.5, 'rgba(255, 232, 175, 0.2)');
    sunGrad.addColorStop(1, 'rgba(255, 232, 175, 0)');
  }
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, w, h);

  // Layered rolling meadow hills
  const hills = dark
    ? [
        { y: 0.14, amp: 20, freq: 1.5, color: '#172d21' },
        { y: 0.25, amp: 24, freq: 1.25, color: '#1b3426' },
        { y: 0.56, amp: 20, freq: 1.4, color: '#182f23' },
      ]
    : [
        { y: 0.14, amp: 20, freq: 1.5, color: '#e5ecd1' },
        { y: 0.25, amp: 24, freq: 1.25, color: '#dae5c1' },
        { y: 0.56, amp: 20, freq: 1.4, color: '#d0ddb2' },
      ];

  for (let i = 0; i < hills.length; i += 1) {
    const hill = hills[i];
    ctx.beginPath();
    ctx.moveTo(0, h);
    const baseY = h * hill.y;
    const steps = 14;
    for (let s = 0; s <= steps; s += 1) {
      const px = (s / steps) * w;
      const py = baseY + Math.sin((s / steps) * Math.PI * hill.freq + i * 1.4) * hill.amp;
      ctx.lineTo(px, py);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = hill.color;
    ctx.fill();
  }
}

function drawFlowers(ctx, w, h, dark, t, decor) {
  // Subtle wildflowers & grass tufts
  for (let i = 0; i < decor.flowers.length; i += 1) {
    const f = decor.flowers[i];
    const fx = f.xFrac * w;
    const fy = f.yFrac * h;
    const sway = Math.sin(t * 0.9 + f.phase) * 2;
    if (f.kind === 2) {
      ctx.strokeStyle = dark ? 'rgba(116, 175, 134, 0.26)' : 'rgba(105, 140, 74, 0.32)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(fx - 3 + sway, fy - 7 * f.size, fx - 5 + sway, fy - 11 * f.size);
      ctx.moveTo(fx + 2, fy);
      ctx.quadraticCurveTo(fx + 4 + sway, fy - 8 * f.size, fx + 6 + sway, fy - 12 * f.size);
      ctx.stroke();
    } else {
      const r = 3.2 * f.size;
      ctx.fillStyle = f.kind === 0
        ? (dark ? 'rgba(246, 238, 214, 0.35)' : 'rgba(255, 255, 255, 0.78)')
        : (dark ? 'rgba(240, 200, 102, 0.35)' : 'rgba(246, 204, 88, 0.72)');
      ctx.beginPath();
      ctx.arc(fx + sway * 0.5, fy - 5 * f.size, r, 0, Math.PI * 2);
      ctx.fill();
      if (f.kind === 0) {
        ctx.fillStyle = dark ? 'rgba(235, 189, 86, 0.48)' : 'rgba(236, 184, 64, 0.85)';
        ctx.beginPath();
        ctx.arc(fx + sway * 0.5, fy - 5 * f.size, r * 0.44, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function drawFloatingMotes(ctx, w, h, dark, t, decor) {
  for (let i = 0; i < decor.motes.length; i += 1) {
    const m = decor.motes[i];
    const px = ((m.xFrac * w + t * m.speedX) % (w + 40)) - 20;
    const py = m.yFrac * h + Math.sin(t * 0.7 + m.phase) * m.driftY * 2.2;
    if (dark) {
      const glow = 0.24 + 0.34 * (0.5 + 0.5 * Math.sin(t * 1.6 + m.phase * 2));
      ctx.fillStyle = `rgba(245, 215, 118, ${glow.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, m.size * 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, 252, 240, 0.62)';
      ctx.beginPath();
      ctx.arc(px, py, m.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawButterfly(ctx, x, y, t, dark) {
  const flap = Math.abs(Math.sin(t * 9.5));
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = dark ? 'rgba(247, 214, 128, 0.82)' : 'rgba(244, 179, 76, 0.9)';
  ctx.beginPath();
  ctx.ellipse(-3.5, -2.5, 4.5, 2.5 + flap * 3.5, -0.4, 0, Math.PI * 2);
  ctx.ellipse(3.5, -2.5, 4.5, 2.5 + flap * 3.5, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dark ? 'rgba(255, 244, 210, 0.75)' : 'rgba(255, 243, 200, 0.9)';
  ctx.beginPath();
  ctx.ellipse(-2.6, 2.2, 3, 2 + flap * 2, 0.3, 0, Math.PI * 2);
  ctx.ellipse(2.6, 2.2, 3, 2 + flap * 2, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTennisBall(ctx, x, y, groundY, r, dark) {
  ctx.save();
  ctx.fillStyle = dark ? 'rgba(0, 0, 0, 0.26)' : 'rgba(70, 92, 52, 0.22)';
  ctx.beginPath();
  ctx.ellipse(x, groundY, r * 1.15, r * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = dark ? '#b8d44a' : '#cde44c';
  ctx.strokeStyle = dark ? '#7e972d' : '#96ae2d';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(x - r * 0.55, y, r * 0.65, -0.8, 0.8);
  ctx.stroke();
  ctx.restore();
}

function drawLeg(ctx, x, y, len, thick, angle, color, pawColor) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(-thick * 0.5, 0, thick, len, thick * 0.45);
  ctx.fill();
  ctx.fillStyle = pawColor;
  ctx.beginPath();
  ctx.ellipse(thick * 0.16, len, thick * 0.58, thick * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPuppy(ctx, actor, x, y, t, dark) {
  const s = actor.scale;
  const isSitting = actor.behavior === 'sit';
  const isSniffing = actor.behavior === 'sniff' && actor.pauseTimer > 0;
  const stride = (isSitting || isSniffing) ? 0 : Math.sin(t * 5.2 + actor.phase);
  const bob = (isSitting || isSniffing) ? Math.sin(t * 2.1 + actor.phase) * 0.9 : Math.abs(stride) * 2.4;
  const tailWag = Math.sin(t * (isSniffing ? 11.5 : 7.5) + actor.phase) * 0.42;
  const earBounce = (isSitting || isSniffing) ? Math.sin(t * 2.2 + actor.phase) * 0.06 : stride * 0.16;
  const blink = Math.sin(t * 0.75 + actor.phase * 2.3) > 0.975;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(actor.dir * s, s);

  ctx.fillStyle = dark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(84, 108, 60, 0.2)';
  ctx.beginPath();
  ctx.ellipse(0, 19, isSitting ? 20 : 25, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, -bob);

  // Fluffy wagging tail
  ctx.save();
  ctx.translate(isSitting ? -13 : -18, isSitting ? 6 : -1);
  ctx.rotate(-0.65 + tailWag);
  ctx.fillStyle = actor.coat.light;
  ctx.strokeStyle = actor.coat.outline;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(-6, -4, 9.5, 4.8, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  if (isSitting) {
    ctx.fillStyle = actor.coat.shadow;
    ctx.beginPath();
    ctx.ellipse(-6, 9, 13, 10, -0.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = actor.coat.body;
    ctx.strokeStyle = actor.coat.outline;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(-2, 4, 15, 14, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = actor.coat.light;
    ctx.beginPath();
    ctx.ellipse(7, 4, 8, 9, 0.2, 0, Math.PI * 2);
    ctx.fill();

    drawLeg(ctx, 7, 7, 11, 6.5, -0.06, actor.coat.body, actor.coat.light);
    drawLeg(ctx, 1, 8, 10, 6.2, 0.08, actor.coat.shadow, actor.coat.light);
  } else {
    drawLeg(ctx, -11, 6, 12, 6.2, -stride * 0.42, actor.coat.shadow, actor.coat.light);
    drawLeg(ctx, 10, 6, 12, 6.2, stride * 0.42, actor.coat.shadow, actor.coat.light);

    ctx.fillStyle = actor.coat.body;
    ctx.strokeStyle = actor.coat.outline;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(0, 2, 20, 12.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = actor.coat.light;
    ctx.beginPath();
    ctx.ellipse(5, 6, 13, 7, 0.1, 0, Math.PI * 2);
    ctx.fill();

    drawLeg(ctx, -14, 6, 12.5, 6.6, stride * 0.44, actor.coat.body, actor.coat.light);
    drawLeg(ctx, 7, 6, 12.5, 6.6, -stride * 0.44, actor.coat.body, actor.coat.light);
  }

  if (actor.collar) {
    ctx.strokeStyle = actor.collar;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(isSitting ? 1 : 9, isSitting ? -5 : -5);
    ctx.lineTo(isSitting ? 12 : 17, isSitting ? -1 : 1);
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(isSitting ? 9 : 17, isSitting ? -12 : -7);
  if (isSniffing) ctx.rotate(0.45 + Math.sin(t * 7) * 0.05);
  else ctx.rotate(Math.sin(t * 2.5 + actor.phase) * 0.05);

  ctx.fillStyle = actor.coat.body;
  ctx.strokeStyle = actor.coat.outline;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = actor.coat.light;
  ctx.beginPath();
  ctx.ellipse(10.5, 3, 7.2, 5.5, 0.06, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#3a281d';
  ctx.beginPath();
  ctx.ellipse(16.2, 1.2, 2.8, 2.1, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#5c3c28';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(12.2, 4.2, 2.8, 0.15, Math.PI * 0.78);
  ctx.stroke();
  if (!isSniffing) {
    ctx.fillStyle = '#ef8d97';
    ctx.beginPath();
    ctx.ellipse(13.2, 7.2, 2.1, 2.6, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  if (blink) {
    ctx.strokeStyle = '#362419';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(6.5, -2.5, 2.2, 0.2, Math.PI - 0.2);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#2d1e15';
    ctx.beginPath();
    ctx.arc(6.5, -2.5, 2.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(7.3, -3.3, 0.85, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(-3.5, -3.5);
  ctx.rotate(0.22 + earBounce);
  ctx.fillStyle = actor.coat.ear;
  ctx.strokeStyle = actor.coat.outline;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -3);
  ctx.bezierCurveTo(-9, 1, -10, 14, -2, 16);
  ctx.bezierCurveTo(4, 16, 6, 6, 3, -2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
  ctx.restore();
}

function drawGrownGolden(ctx, actor, x, y, t, dark) {
  const s = actor.scale;
  const gallop = Math.sin(t * 6.2 + actor.phase);
  const gallopBack = Math.sin(t * 6.2 + actor.phase - 1.15);
  const lift = Math.max(0, Math.sin(t * 6.2 + actor.phase + 0.5)) * 5.2;
  const bodyTilt = Math.cos(t * 6.2 + actor.phase) * 0.065;
  const tailWave = Math.sin(t * 7.2 + actor.phase) * 0.34;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(actor.dir * s, s);

  ctx.fillStyle = dark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(84, 108, 60, 0.2)';
  ctx.beginPath();
  ctx.ellipse(0, 26, 36 - lift * 0.7, 7.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, -lift);
  ctx.rotate(bodyTilt);

  // Feathered plumed golden tail
  ctx.save();
  ctx.translate(-27, -4);
  ctx.rotate(-0.42 + tailWave);
  ctx.fillStyle = actor.coat.body;
  ctx.strokeStyle = actor.coat.outline;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-15, -14, -26, -6);
  ctx.quadraticCurveTo(-18, 6, -4, 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = actor.coat.light;
  ctx.beginPath();
  ctx.ellipse(-13, 0, 10, 4.2, 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawLeg(ctx, -18, 8, 17, 6.2, gallopBack * 0.58 - 0.1, actor.coat.shadow, actor.coat.light);
  drawLeg(ctx, 16, 7, 17.5, 6.2, -gallop * 0.62 + 0.1, actor.coat.shadow, actor.coat.light);

  ctx.fillStyle = actor.coat.body;
  ctx.strokeStyle = actor.coat.outline;
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.ellipse(0, 0, 30, 13.5, -0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = actor.coat.light;
  ctx.beginPath();
  ctx.ellipse(17, 2, 13, 10.5, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-2, 8.5, 17, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  drawLeg(ctx, -22, 8, 18, 6.8, -gallopBack * 0.56 + 0.08, actor.coat.body, actor.coat.light);
  drawLeg(ctx, 12, 7, 18, 6.8, gallop * 0.6 - 0.08, actor.coat.body, actor.coat.light);

  ctx.fillStyle = actor.coat.body;
  ctx.beginPath();
  ctx.ellipse(22, -9, 9.5, 11, 0.35, 0, Math.PI * 2);
  ctx.fill();

  if (actor.collar) {
    ctx.strokeStyle = actor.collar;
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(17, -11);
    ctx.lineTo(28, -5);
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(29, -17);
  ctx.rotate(-bodyTilt * 0.7);

  ctx.fillStyle = actor.coat.body;
  ctx.strokeStyle = actor.coat.outline;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 12.5, 10.5, 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = actor.coat.light;
  ctx.strokeStyle = actor.coat.outline;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.ellipse(12.5, 2.2, 8.8, 5.2, 0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#2d1e15';
  ctx.beginPath();
  ctx.ellipse(20.2, 0.5, 2.9, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#5a3a26';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(10, 4.8);
  ctx.quadraticCurveTo(14.5, 6.8, 18.2, 4.4);
  ctx.stroke();

  const tongueBob = Math.sin(t * 10 + actor.phase) * 0.9;
  ctx.fillStyle = '#f08b97';
  ctx.beginPath();
  ctx.ellipse(14.5, 8.2 + tongueBob * 0.4, 2.3, 3.6, 0.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#2a1b12';
  ctx.beginPath();
  ctx.arc(5.5, -2.5, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(6.2, -3.2, 0.75, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(-3.5, -2.5);
  ctx.rotate(0.45 + Math.sin(t * 6.2 + actor.phase) * 0.16);
  ctx.fillStyle = actor.coat.ear;
  ctx.strokeStyle = actor.coat.outline;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -3);
  ctx.bezierCurveTo(-11, 2, -13, 15, -3, 16);
  ctx.bezierCurveTo(3, 15, 5, 5, 3, -2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
  ctx.restore();
}

export function createGoldenMeadow(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const bgCanvas = document.createElement('canvas');
  const bgCtx = bgCanvas.getContext('2d', { alpha: false });
  const actors = makeInitialActors();
  const decor = makeDecorations();

  let width = 800;
  let height = 600;
  let dpr = 1;
  let dark = false;
  let reducedMotion = false;
  let userPaused = false;
  let rafId = null;
  let lastNow = 0;
  let simTime = 0;
  let destroyed = false;

  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  dark = darkQuery.matches;
  reducedMotion = motionQuery.matches;

  function rebuildBackdrop() {
    if (!bgCtx) return;
    bgCanvas.width = canvas.width;
    bgCanvas.height = canvas.height;
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStaticBackdrop(bgCtx, width, height, dark);
  }

  function resize() {
    width = Math.max(320, window.innerWidth || 800);
    height = Math.max(320, window.innerHeight || 600);
    dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    rebuildBackdrop();
    draw();
  }

  function stepActors(dt) {
    simTime += dt;
    const margin = 90;
    for (let i = 0; i < actors.length; i += 1) {
      const a = actors[i];
      if (a.behavior === 'sit') continue;

      if (a.behavior === 'sniff') {
        if (a.pauseTimer > 0) {
          a.pauseTimer -= dt;
          if (a.pauseTimer <= 0) a.walkTimer = 4.5 + (a.phase % 3);
          continue;
        }
        a.walkTimer -= dt;
        if (a.walkTimer <= 0) {
          a.pauseTimer = 2.6;
          continue;
        }
      }

      const px = a.xFrac * width + a.dir * a.speed * dt;
      if (px > width + margin) {
        a.xFrac = -margin / width;
      } else if (px < -margin) {
        a.xFrac = (width + margin) / width;
      } else {
        a.xFrac = px / width;
      }

      if (a.behavior === 'fetch') {
        a.ballOffset = 74 + Math.sin(simTime * 1.4) * 24;
      }
    }
  }

  function draw() {
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bgCanvas, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    drawFlowers(ctx, width, height, dark, simTime, decor);

    for (let i = 0; i < actors.length; i += 1) {
      const actor = actors[i];
      const x = actor.xFrac * width;
      const y = actor.yFrac * height;

      if (actor.behavior === 'fetch') {
        const bx = x + actor.dir * actor.ballOffset * actor.scale;
        const bounceArc = Math.abs(Math.sin(simTime * 3.4)) * 18 * actor.scale;
        const groundY = y + 23 * actor.scale;
        const by = groundY - 5 * actor.scale - bounceArc;
        drawTennisBall(ctx, bx, by, groundY, 5.8 * actor.scale, dark);
      }

      if (actor.kind === 'puppy') {
        drawPuppy(ctx, actor, x, y, simTime, dark);
      } else {
        drawGrownGolden(ctx, actor, x, y, simTime, dark);
      }

      if (actor.behavior === 'butterfly') {
        const bfx = x + actor.dir * (38 * actor.scale + Math.sin(simTime * 1.8) * 10);
        const bfy = y - 24 * actor.scale + Math.sin(simTime * 3.1) * 9;
        drawButterfly(ctx, bfx, bfy, simTime, dark);
      }
    }

    drawFloatingMotes(ctx, width, height, dark, simTime, decor);

    // Subtle veil so foreground cards stay effortlessly readable while goldens stay charming
    ctx.fillStyle = dark ? 'rgba(13, 23, 18, 0.12)' : 'rgba(255, 252, 245, 0.06)';
    ctx.fillRect(0, 0, width, height);

    ctx.restore();
  }

  function shouldAnimate() {
    return !destroyed && !userPaused && !reducedMotion && !document.hidden;
  }

  // Pace the gentle background at ~25 fps: smooth for slow-moving puppies,
  // gentle on Fire Tablet battery/CPU, and keeps the browser compositor responsive.
  const FRAME_MS = 40;

  function tick(now) {
    rafId = null;
    if (!shouldAnimate()) return;
    if (lastNow && now - lastNow < FRAME_MS) {
      rafId = window.requestAnimationFrame(tick);
      return;
    }
    const dt = lastNow ? Math.min(0.08, Math.max(0, (now - lastNow) / 1000)) : 0.04;
    lastNow = now;
    stepActors(dt);
    draw();
    rafId = window.requestAnimationFrame(tick);
  }

  function syncLoop() {
    if (shouldAnimate()) {
      if (rafId === null) {
        lastNow = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    } else if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function onDarkChange(e) {
    dark = e.matches;
    rebuildBackdrop();
    draw();
  }
  function onMotionChange(e) {
    reducedMotion = e.matches;
    syncLoop();
    draw();
  }
  function onVisibility() {
    syncLoop();
  }

  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  darkQuery.addEventListener('change', onDarkChange);
  motionQuery.addEventListener('change', onMotionChange);

  resize();
  syncLoop();

  return {
    setPaused(paused) {
      userPaused = Boolean(paused);
      syncLoop();
      draw();
    },
    isPaused() {
      return userPaused || reducedMotion;
    },
    renderAt(seconds) {
      simTime = Number(seconds) || 0;
      draw();
    },
    destroy() {
      destroyed = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = null;
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      darkQuery.removeEventListener('change', onDarkChange);
      motionQuery.removeEventListener('change', onMotionChange);
    },
  };
}
