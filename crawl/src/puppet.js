// A monster as a 2D paper puppet for the fight arena: its legs, body, arms and head are each
// drawn once on a small canvas (cartoon style: flat colours, a soft shade, a thick dark outline)
// and hung on joints, so the arena can make it breathe, swing, flinch and fall (pose()).
// What it looks like comes from look.js (the pack's `look`, else its description). A monster
// with a portrait wears it as its face.

import * as THREE from '../vendor/three.module.min.js';

const PPU = 220; // canvas pixels per figure-height unit
const INK = '#15111c';

// ------------------------------------------------------------------ drawing helpers
function canvasFor(w, h) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(8, Math.round(w * PPU));
  cv.height = Math.max(8, Math.round(h * PPU));
  const ctx = cv.getContext('2d');
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return { cv, ctx, W: cv.width, H: cv.height };
}
const OUT = 0.018 * PPU; // outline width

function shade(hex, k) {
  const c = new THREE.Color(hex);
  if (k > 0) c.lerp(new THREE.Color('#ffffff'), k);
  else c.multiplyScalar(1 + k);
  return `#${c.getHexString()}`;
}

/** Fill a path with a top-lit gradient and ink its edge. */
function paint(ctx, path, color, { y0 = 0, y1 = ctx.canvas.height, line = OUT } = {}) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, shade(color, 0.18));
  g.addColorStop(0.55, color);
  g.addColorStop(1, shade(color, -0.3));
  ctx.beginPath();
  path(ctx);
  ctx.fillStyle = g;
  ctx.fill();
  if (line) { ctx.lineWidth = line; ctx.strokeStyle = INK; ctx.stroke(); }
}
function rrect(x, y, w, h, r) {
  return (c) => { c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); };
}
function ellipse(cx, cy, rx, ry) {
  return (c) => { c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); };
}
function eye(ctx, x, y, r, color, angry = false) {
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.85, 0, 0, Math.PI * 2);
  ctx.fillStyle = color === '#15121c' ? '#ffffff' : color;
  ctx.fill();
  ctx.lineWidth = OUT * 0.6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + r * 0.15, y + r * 0.1, r * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - r * 0.1, y - r * 0.25, r * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  if (angry) {
    ctx.beginPath();
    ctx.moveTo(x - r * 1.3, y - r * 1.25);
    ctx.lineTo(x + r * 1.1, y - r * 0.55);
    ctx.lineWidth = OUT * 1.1;
    ctx.stroke();
  }
}

// ------------------------------------------------------------------ the parts
// Each part: [w, h] in figure units and a draw(ctx, W, H, look) in its canvas's pixels.

function drawLeg(furry) {
  return (ctx, W, H, L) => {
    const col = furry ? L.fur : shade(L.cloth, -0.25);
    paint(ctx, rrect(OUT, OUT, W - 2 * OUT, H * 0.82, W * 0.35), col);
    paint(ctx, rrect(OUT * 0.5, H * 0.74, W - OUT, H * 0.24, W * 0.3), furry ? shade(L.skin, -0.35) : '#2a2430');
  };
}
function drawArm(furry, front) {
  return (ctx, W, H, L) => {
    const col = furry ? L.fur : L.cloth;
    paint(ctx, rrect(OUT, OUT, W - 2 * OUT, H * 0.8, W * 0.45), front ? col : shade(col, -0.25));
    paint(ctx, ellipse(W / 2, H * 0.84, W * 0.42, H * 0.12), front ? L.skin : shade(L.skin, -0.25));
  };
}
function drawTorso(body) {
  return (ctx, W, H, L) => {
    if (body === 'ape' || body === 'beast') {
      paint(ctx, ellipse(W / 2, H / 2, W / 2 - OUT, H / 2 - OUT), L.fur);
      paint(ctx, ellipse(W / 2, H * 0.58, W * 0.24, H * 0.3), shade(L.skin, 0.05), { line: OUT * 0.5 });
      if (L.extras.includes('shirt')) {
        // clothes stretched over the fur: a shirt from the shoulders down
        paint(ctx, (c) => { c.moveTo(W * 0.1, H * 0.32); c.quadraticCurveTo(W * 0.5, H * 0.12, W * 0.9, H * 0.32); c.quadraticCurveTo(W * 0.98, H * 0.7, W * 0.78, H * 0.95); c.lineTo(W * 0.22, H * 0.95); c.quadraticCurveTo(W * 0.02, H * 0.7, W * 0.1, H * 0.32); c.closePath(); }, L.cloth);
        paint(ctx, (c) => { c.moveTo(W * 0.4, H * 0.2); c.lineTo(W * 0.5, H * 0.42); c.lineTo(W * 0.6, H * 0.2); }, shade(L.cloth, 0.3), { line: OUT * 0.6 });
        medals(ctx, W, H, L);
        return;
      }
      // a few strokes of fur
      ctx.strokeStyle = shade(L.fur, -0.35);
      ctx.lineWidth = OUT * 0.5;
      for (let i = 0; i < 7; i += 1) {
        const x = W * (0.15 + 0.7 * ((i * 37) % 10) / 10);
        const y = H * (0.2 + 0.6 * ((i * 53) % 10) / 10);
        if (Math.abs(x - W / 2) < W * 0.2 && y > H * 0.35) continue;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + W * 0.04, y + H * 0.08); ctx.stroke();
      }
      return;
    }
    if (body === 'flyer') {
      paint(ctx, ellipse(W / 2, H / 2, W / 2 - OUT, H / 2 - OUT), L.fur);
      paint(ctx, ellipse(W / 2, H * 0.6, W * 0.25, H * 0.28), shade(L.fur, 0.25), { line: 0 });
      return;
    }
    // a shirt or tunic: shoulders, a belt; a goblin's is ragged at the hem
    const path = (c) => {
      c.moveTo(W * 0.12, H * 0.18);
      c.quadraticCurveTo(W * 0.5, -H * 0.02, W * 0.88, H * 0.18);
      c.lineTo(W * 0.82, H * 0.96);
      if (body === 'goblin') for (let i = 5; i >= 0; i -= 1) c.lineTo(W * (0.18 + (0.64 * i) / 5), H * (i % 2 ? 0.98 : 0.88));
      else c.lineTo(W * 0.18, H * 0.96);
      c.closePath();
    };
    paint(ctx, path, L.cloth);
    medals(ctx, W, H, L);
    ctx.fillStyle = shade(L.cloth, -0.45);
    ctx.fillRect(W * 0.17, H * 0.72, W * 0.66, H * 0.09);
    ctx.fillStyle = '#d4a017';
    ctx.fillRect(W * 0.45, H * 0.72, W * 0.1, H * 0.09);
  };
}

function medals(ctx, W, H, L) {
  if (!L.extras.includes('medals')) return;
  for (let i = 0; i < 3; i += 1) {
    const x = W * (0.26 + i * 0.08);
    ctx.fillStyle = ['#d6262b', '#2f5fbf', '#3f8f3a'][i];
    ctx.fillRect(x - W * 0.025, H * 0.36, W * 0.05, H * 0.08);
    paint(ctx, ellipse(x, H * 0.48, W * 0.03, W * 0.03), '#f2c94c', { line: OUT * 0.4 });
  }
}

function drawHead(body, portrait) {
  return (ctx, W, H, L) => {
    const r = Math.min(W, H) * 0.42;
    const cx = W / 2;
    const cy = H * 0.55;
    if (body === 'goblin') {
      // big pointy ears behind the head
      for (const s of [-1, 1]) paint(ctx, (c) => { c.moveTo(cx + s * r * 0.6, cy - r * 0.2); c.lineTo(cx + s * r * 1.15, cy - r * 0.75); c.lineTo(cx + s * r * 0.75, cy + r * 0.25); c.closePath(); }, L.skin);
    }
    if (body === 'flyer') for (const s of [-1, 1]) paint(ctx, (c) => { c.moveTo(cx + s * r * 0.3, cy - r * 0.6); c.lineTo(cx + s * r * 0.75, cy - r * 1.15); c.lineTo(cx + s * r * 0.8, cy - r * 0.2); c.closePath(); }, L.fur);
    if (body === 'beast') for (const s of [-1, 1]) paint(ctx, ellipse(cx + s * r * 0.7, cy - r * 0.75, r * 0.28, r * 0.38), L.fur);
    const furry = body === 'ape' || body === 'beast' || body === 'flyer';
    paint(ctx, ellipse(cx, cy, r, r * 0.95), furry ? L.fur : L.skin);
    if (portrait) {
      // the monster's own picture as its face
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 0.86, r * 0.82, 0, 0, Math.PI * 2);
      ctx.clip();
      const s = Math.max((r * 1.8) / portrait.width, (r * 1.8) / portrait.height);
      ctx.drawImage(portrait, cx - (portrait.width * s) / 2, cy - (portrait.height * s) / 2, portrait.width * s, portrait.height * s);
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 0.86, r * 0.82, 0, 0, Math.PI * 2);
      ctx.lineWidth = OUT;
      ctx.strokeStyle = INK;
      ctx.stroke();
      return;
    }
    if (body === 'ape') {
      // face and long muzzle
      paint(ctx, ellipse(cx, cy + r * 0.05, r * 0.62, r * 0.55), L.skin, { line: OUT * 0.6 });
      paint(ctx, ellipse(cx, cy + r * 0.42, r * 0.38, r * 0.34), shade(L.skin, -0.12), { line: OUT * 0.6 });
      ctx.fillStyle = INK;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + s * r * 0.12, cy + r * 0.32, r * 0.06, r * 0.04, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.beginPath(); ctx.moveTo(cx - r * 0.2, cy + r * 0.58); ctx.quadraticCurveTo(cx, cy + r * 0.5, cx + r * 0.2, cy + r * 0.58); ctx.lineWidth = OUT * 0.6; ctx.stroke();
      // heavy brow
      paint(ctx, (c) => { c.moveTo(cx - r * 0.62, cy - r * 0.2); c.quadraticCurveTo(cx, cy - r * 0.48, cx + r * 0.62, cy - r * 0.2); c.quadraticCurveTo(cx, cy - r * 0.28, cx - r * 0.62, cy - r * 0.2); }, shade(L.fur, -0.2), { line: OUT * 0.6 });
      for (const s of [-1, 1]) eye(ctx, cx + s * r * 0.26, cy - r * 0.08, r * 0.12, L.eyes);
      return;
    }
    if (body === 'beast') {
      paint(ctx, ellipse(cx, cy + r * 0.38, r * 0.48, r * 0.36), shade(L.fur, 0.25), { line: OUT * 0.6 });
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.22, r * 0.14, r * 0.09, 0, 0, Math.PI * 2); ctx.fill();
      for (const s of [-1, 1]) eye(ctx, cx + s * r * 0.36, cy - r * 0.12, r * 0.15, L.eyes, true);
      teeth(ctx, cx, cy + r * 0.55, r * 0.5);
      return;
    }
    if (body === 'flyer') {
      for (const s of [-1, 1]) eye(ctx, cx + s * r * 0.35, cy - r * 0.05, r * 0.2, L.eyes, true);
      paint(ctx, (c) => { c.moveTo(cx - r * 0.18, cy + r * 0.3); c.lineTo(cx + r * 0.18, cy + r * 0.3); c.lineTo(cx, cy + r * 0.62); c.closePath(); }, '#e8a33a', { line: OUT * 0.6 });
      return;
    }
    // humanoid and goblin faces; humanoids get hair
    if (body === 'humanoid') paint(ctx, (c) => { c.ellipse(cx, cy - r * 0.35, r * 1.02, r * 0.68, 0, Math.PI, 0); c.closePath(); }, L.fur, { line: OUT * 0.8 });
    for (const s of [-1, 1]) eye(ctx, cx + s * r * 0.36, cy + r * 0.02, r * (body === 'goblin' ? 0.22 : 0.16), L.eyes === '#ffd23f' && body === 'humanoid' ? '#ffffff' : L.eyes, body === 'goblin' || L.boss);
    if (body === 'goblin') {
      paint(ctx, (c) => { c.moveTo(cx - r * 0.1, cy + r * 0.05); c.lineTo(cx + r * 0.5, cy + r * 0.35); c.lineTo(cx - r * 0.05, cy + r * 0.38); c.closePath(); }, shade(L.skin, -0.15), { line: OUT * 0.6 });
      teeth(ctx, cx, cy + r * 0.62, r * 0.75);
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.3, cy + r * 0.52);
      ctx.quadraticCurveTo(cx, cy + r * (L.boss ? 0.42 : 0.66), cx + r * 0.3, cy + r * 0.52);
      ctx.lineWidth = OUT * 0.7;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
  };
}
function teeth(ctx, cx, y, w) {
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, y);
  const n = 5;
  for (let i = 0; i <= n; i += 1) ctx.lineTo(cx - w / 2 + (w * i) / n, i % 2 ? y + w * 0.16 : y);
  ctx.closePath();
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.lineWidth = OUT * 0.5;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function drawBlob(ctx, W, H, L) {
  paint(ctx, (c) => {
    c.moveTo(W * 0.06, H * 0.95);
    c.bezierCurveTo(W * 0.0, H * 0.45, W * 0.22, H * 0.04, W * 0.5, H * 0.04);
    c.bezierCurveTo(W * 0.8, H * 0.04, W * 1.0, H * 0.45, W * 0.94, H * 0.95);
    c.closePath();
  }, L.skin);
  ctx.globalAlpha = 0.35;
  paint(ctx, ellipse(W * 0.32, H * 0.28, W * 0.1, H * 0.07), '#ffffff', { line: 0 });
  ctx.globalAlpha = 1;
  for (const s of [-1, 1]) eye(ctx, W * (0.5 + s * 0.16), H * 0.42, W * 0.08, L.eyes, L.boss);
  teeth(ctx, W / 2, H * 0.62, W * 0.3);
}

function drawWing(ctx, W, H, L) {
  paint(ctx, (c) => {
    c.moveTo(0, H * 0.3);
    c.quadraticCurveTo(W * 0.5, -H * 0.1, W, H * 0.05);
    c.lineTo(W * 0.85, H * 0.55);
    c.lineTo(W * 0.62, H * 0.42);
    c.lineTo(W * 0.48, H * 0.8);
    c.lineTo(W * 0.3, H * 0.55);
    c.lineTo(W * 0.1, H * 0.7);
    c.closePath();
  }, shade(L.fur, 0.1));
}

function drawTail(ctx, W, H, L) {
  ctx.beginPath();
  ctx.moveTo(W * 0.9, H * 0.85);
  ctx.bezierCurveTo(W * 0.3, H * 0.9, W * 0.1, H * 0.5, W * 0.3, H * 0.1);
  ctx.lineWidth = W * 0.18;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = W * 0.11;
  ctx.strokeStyle = L.fur;
  ctx.stroke();
}

const PROPS = {
  club(ctx, W, H) { paint(ctx, (c) => { c.moveTo(W * 0.4, H * 0.95); c.lineTo(W * 0.25, H * 0.15); c.quadraticCurveTo(W * 0.5, 0, W * 0.75, H * 0.15); c.lineTo(W * 0.6, H * 0.95); c.closePath(); }, '#8a5a32'); },
  sword(ctx, W, H) { paint(ctx, (c) => { c.moveTo(W * 0.5, OUT); c.lineTo(W * 0.68, H * 0.7); c.lineTo(W * 0.32, H * 0.7); c.closePath(); }, '#cfd6de'); paint(ctx, rrect(W * 0.12, H * 0.68, W * 0.76, H * 0.07, 4), '#d4a017'); paint(ctx, rrect(W * 0.4, H * 0.74, W * 0.2, H * 0.22, 4), '#5a3a22'); },
  staff(ctx, W, H) { paint(ctx, rrect(W * 0.4, H * 0.12, W * 0.2, H * 0.86, 6), '#6b4a2a'); paint(ctx, ellipse(W / 2, H * 0.12, W * 0.32, W * 0.32), '#7fd8ff'); },
  bow(ctx, W, H) { ctx.beginPath(); ctx.moveTo(W * 0.3, OUT); ctx.quadraticCurveTo(W * 1.05, H / 2, W * 0.3, H - OUT); ctx.lineWidth = W * 0.14; ctx.strokeStyle = INK; ctx.stroke(); ctx.lineWidth = W * 0.08; ctx.strokeStyle = '#8a5a32'; ctx.stroke(); ctx.beginPath(); ctx.moveTo(W * 0.3, OUT); ctx.lineTo(W * 0.3, H - OUT); ctx.lineWidth = 2; ctx.strokeStyle = '#eee'; ctx.stroke(); },
};
const HATS = {
  hat(ctx, W, H, L) { paint(ctx, rrect(W * 0.05, H * 0.62, W * 0.9, H * 0.2, 8), shade(L.cloth, -0.2)); paint(ctx, rrect(W * 0.22, H * 0.1, W * 0.56, H * 0.6, 14), shade(L.cloth, -0.1)); },
  crown(ctx, W, H) { paint(ctx, (c) => { c.moveTo(W * 0.1, H * 0.9); c.lineTo(W * 0.1, H * 0.3); c.lineTo(W * 0.3, H * 0.6); c.lineTo(W * 0.5, H * 0.1); c.lineTo(W * 0.7, H * 0.6); c.lineTo(W * 0.9, H * 0.3); c.lineTo(W * 0.9, H * 0.9); c.closePath(); }, '#f2c94c'); for (const x of [0.3, 0.5, 0.7]) paint(ctx, ellipse(W * x, H * 0.74, W * 0.05, W * 0.05), '#d6262b', { line: OUT * 0.4 }); },
  horns(ctx, W, H) { for (const s of [-1, 1]) paint(ctx, (c) => { c.moveTo(W * (0.5 + s * 0.2), H * 0.95); c.quadraticCurveTo(W * (0.5 + s * 0.48), H * 0.6, W * (0.5 + s * 0.42), H * 0.05); c.quadraticCurveTo(W * (0.5 + s * 0.3), H * 0.6, W * (0.5 + s * 0.05), H * 0.95); c.closePath(); }, '#e8dcc0'); },
  visor(ctx, W, H) { paint(ctx, rrect(W * 0.08, H * 0.25, W * 0.84, H * 0.5, H * 0.25), '#1f2a3a'); ctx.globalAlpha = 0.5; paint(ctx, rrect(W * 0.18, H * 0.32, W * 0.3, H * 0.12, 4), '#9fe8ff', { line: 0 }); ctx.globalAlpha = 1; },
};

// ------------------------------------------------------------------ the rigs
// Joint positions in figure units (feet at y 0, middle at x 0); each part hangs from its pivot.
// part: [name, parent, x, y, z, w, h, pivotX, pivotY (0 bottom … 1 top), draw]
function rigFor(L, portrait) {
  const b = L.body;
  const furry = b === 'ape' || b === 'beast' || b === 'flyer';
  if (b === 'blob') return [['torso', null, 0, 0, 0, 1, 0.85, 0.5, 0, drawBlob]];
  if (b === 'flyer') {
    return [
      ['wingB', null, -0.08, 0.78, -0.03, 0.6, 0.45, 1, 0.75, (c, W, H, l) => { c.translate(W, 0); c.scale(-1, 1); drawWing(c, W, H, l); }],
      ['torso', null, 0, 0.42, 0, 0.42, 0.46, 0.5, 0, drawTorso(b)],
      ['head', 'torso', 0, 0.38, 0.01, 0.36, 0.36, 0.5, 0, drawHead(b, portrait)],
      ['wingF', null, 0.08, 0.78, 0.03, 0.6, 0.45, 0, 0.75, drawWing],
    ];
  }
  if (b === 'beast') {
    return [
      ['tail', null, -0.4, 0.42, -0.04, 0.3, 0.4, 1, 0, drawTail],
      ['legBB', null, -0.26, 0.34, -0.03, 0.13, 0.36, 0.5, 1, drawLeg(true)],
      ['legFB', null, 0.22, 0.34, -0.03, 0.13, 0.36, 0.5, 1, drawLeg(true)],
      ['torso', null, 0, 0.22, 0, 0.86, 0.42, 0.5, 0, drawTorso(b)],
      ['legBF', null, -0.3, 0.32, 0.02, 0.14, 0.34, 0.5, 1, drawLeg(true)],
      ['legFF', null, 0.26, 0.32, 0.02, 0.14, 0.34, 0.5, 1, drawLeg(true)],
      ['head', 'torso', 0.36, 0.22, 0.03, 0.42, 0.42, 0.5, 0, drawHead(b, portrait)],
    ];
  }
  const ape = b === 'ape';
  const gob = b === 'goblin';
  const hip = ape ? 0.34 : gob ? 0.32 : 0.45;
  const tw = ape ? 0.6 : gob ? 0.32 : 0.36;
  const th = ape ? 0.44 : gob ? 0.3 : 0.32;
  const head = ape ? 0.36 : gob ? 0.42 : 0.3;
  const shoulderY = hip + th * (ape ? 0.72 : 0.86) - (ape ? 0.04 : 0);
  const armH = ape ? 0.56 : gob ? 0.3 : 0.34;
  const legH = hip + 0.02;
  const parts = [];
  if (L.extras.includes('tail') || ape) parts.push(['tail', null, -tw * 0.35, hip * 0.9, -0.05, 0.22, 0.32, 1, 0, drawTail]);
  parts.push(
    ['armB', null, -tw * 0.42, shoulderY, -0.03, ape ? 0.15 : 0.11, armH, 0.5, 1, drawArm(furry, false)],
    ['legB', null, -0.075 * (ape ? 1.6 : 1), hip, -0.02, ape ? 0.17 : 0.14, legH, 0.5, 1, drawLeg(furry)],
    ['legF', null, 0.075 * (ape ? 1.6 : 1), hip, -0.01, ape ? 0.17 : 0.14, legH, 0.5, 1, drawLeg(furry)],
    ['torso', null, 0, hip - 0.03, 0, tw, th, 0.5, 0, drawTorso(b)],
    ['head', 'torso', ape ? 0.06 : 0, th * (ape ? 0.72 : 0.92), 0.02, head * 1.25, head * 1.15, 0.5, 0.08, drawHead(b, portrait)],
  );
  const prop = L.extras.find((x) => PROPS[x]);
  if (prop) parts.push(['prop', 'armF', 0, -armH * 0.82, 0.02, 0.16, 0.42, 0.5, 0.12, PROPS[prop]]);
  parts.push(['armF', null, tw * 0.42, shoulderY, 0.03, ape ? 0.15 : 0.11, armH, 0.5, 1, drawArm(furry, true)]);
  const hat = L.extras.find((x) => HATS[x]);
  if (hat) parts.push(['hat', 'head', 0, head * (hat === 'visor' ? 0.42 : 0.88), 0.01, head * (hat === 'visor' ? 0.95 : 0.8), head * (hat === 'visor' ? 0.32 : 0.45), 0.5, hat === 'visor' ? 0.5 : 0.1, HATS[hat]]);
  return parts;
}

/**
 * Build a monster's puppet. Its feet are at the group's origin; it stands L.height units tall.
 * @param {ReturnType<import('./look.js').monsterLook>} L
 * @param {HTMLImageElement|null} portrait a loaded picture to use as its face
 * @returns {{ group: THREE.Group, parts: Map<string, THREE.Object3D>, materials: THREE.MeshBasicMaterial[], dispose: () => void }}
 */
export function buildPuppet(L, portrait = null) {
  const group = new THREE.Group();
  const parts = new Map();
  const materials = [];
  const geos = [];
  const pending = [];
  for (const [name, parent, x, y, z, w, h, px, py, draw] of rigFor(L, portrait)) {
    const { cv, ctx, W, H } = canvasFor(w, h);
    draw(ctx, W, H, L);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
    const geo = new THREE.PlaneGeometry(w, h);
    geo.translate((0.5 - px) * w, (0.5 - py) * h, 0);
    const mesh = new THREE.Mesh(geo, mat);
    const joint = new THREE.Group();
    joint.position.set(x, y, z);
    joint.add(mesh);
    joint.userData.base = { x, y, z };
    parts.set(name, joint);
    pending.push([joint, parent]);
    materials.push(mat);
    geos.push(geo);
  }
  for (const [joint, parent] of pending) (parent && parts.get(parent) ? parts.get(parent) : group).add(joint);
  // a weapon is held out and up, away from the body
  if (parts.get('prop')) parts.get('prop').rotation.z = -0.95;
  const scaleBox = new THREE.Group();
  scaleBox.add(group);
  scaleBox.scale.setScalar(L.height * (L.body === 'beast' ? 1.45 : 1));
  return {
    group: scaleBox,
    parts,
    materials,
    dispose() { for (const m of materials) { m.map.dispose(); m.dispose(); } for (const g of geos) g.dispose(); },
  };
}

/**
 * Move a puppet's joints for this moment.
 * @param {ReturnType<typeof buildPuppet>} p
 * @param {number} t seconds
 * @param {{ attack?: number, hurt?: number, walk?: number, seed?: number, body?: string }} s
 *   attack 0…1 through a swing; hurt 0…1 just after a hit; walk 0…1 while walking
 */
export function pose(p, t, { attack = 0, hurt = 0, walk = 0, seed = 0, body = 'humanoid' } = {}) {
  const P = p.parts;
  const tt = t + seed;
  const breathe = Math.sin(tt * 2.1);
  const torso = P.get('torso');
  if (body === 'blob') {
    const w = Math.sin(tt * 3.1) * 0.06 + walk * Math.sin(tt * 12) * 0.1;
    torso.scale.set(1 + w + attack * 0.15, 1 - w - attack * 0.12 + hurt * 0.1, 1);
    torso.rotation.z = -attack * 0.2;
    return;
  }
  // a wind-up then a strike: the arm goes back, then swings through
  const wind = attack < 0.45 ? attack / 0.45 : 1 - (attack - 0.45) / 0.55;
  const strike = attack < 0.45 ? 0 : Math.sin(((attack - 0.45) / 0.55) * Math.PI);
  torso.scale.y = 1 + breathe * 0.025;
  torso.rotation.z = -0.18 * strike + 0.1 * wind + hurt * 0.25 + (body === 'ape' ? -0.08 : 0);
  const head = P.get('head');
  if (head) head.rotation.z = Math.sin(tt * 1.3) * 0.06 + hurt * 0.3 - strike * 0.1;
  const step = walk ? Math.sin(tt * 11) * 0.45 * walk : 0;
  for (const [name, k] of [['legF', 1], ['legB', -1], ['legFF', 1], ['legBB', 1], ['legFB', -1], ['legBF', -1]]) {
    const leg = P.get(name);
    if (leg) leg.rotation.z = step * k;
  }
  const armF = P.get('armF');
  if (armF) armF.rotation.z = Math.sin(tt * 1.7) * 0.08 + wind * 2.0 - strike * 1.1 + hurt * 0.4 - step * 0.6;
  const armB = P.get('armB');
  if (armB) armB.rotation.z = -Math.sin(tt * 1.7 + 1) * 0.08 + step * 0.6 - hurt * 0.3;
  const tail = P.get('tail');
  if (tail) tail.rotation.z = Math.sin(tt * 2.6) * 0.18;
  const flap = Math.sin(tt * (8 + attack * 8));
  const wf = P.get('wingF');
  const wb = P.get('wingB');
  if (wf) wf.rotation.z = flap * 0.55;
  if (wb) wb.rotation.z = -flap * 0.55;
}
