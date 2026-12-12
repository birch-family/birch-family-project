// A monster as a 2D paper puppet for the fight arena: its legs, body, arms and head are each
// painted once on a small canvas and hung on joints, so the arena can make it breathe, swing,
// flinch and fall (pose()).
// The painting aims at a dark-fantasy book illustration rather than a cartoon: forms lit from the
// upper left and falling into shadow, a cool rim light on the far edge, brushed fur with a shaggy
// silhouette, cloth folds, glowing eyes, and a thin warm outline. Every part is painted once when
// the fight starts (seeded, so a monster always looks the same), never per frame.
// What it looks like comes from look.js (the pack's `look`, else its description). A monster
// with a portrait wears it as its face.

import * as THREE from '../vendor/three.module.min.js';

const PPU = 340; // canvas pixels per figure-height unit
const INK = '#1b120e';
const RIM = '#a89bff'; // the dungeon's cool back light
const KEY = '#fff0d2'; // the warm key light
const LW = 0.0075 * PPU; // outline width
const PAD = 0.05; // figure units of margin round each part's canvas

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

function shade(hex, k) {
  const c = new THREE.Color(hex);
  if (k > 0) c.lerp(new THREE.Color('#fff4e0'), k);
  else c.lerp(new THREE.Color('#120a1a'), -k);
  return `#${c.getHexString()}`;
}

/** A small seeded random source, so a monster is painted the same every time. */
function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * A smooth closed outline through points given as fractions of the canvas, with its edge
 * (points and outward normals) for fur, rim light and highlights.
 */
function shape(W, H, pts, steps = 8) {
  const P = pts.map(([x, y]) => [x * W, y * H]);
  const n = P.length;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = P[(i - 1 + n) % n];
    const p1 = P[i];
    const p2 = P[(i + 1) % n];
    const p3 = P[(i + 2) % n];
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  let area = 0;
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  out.forEach(([x, y], i) => {
    const [bx, by] = out[(i + 1) % out.length];
    area += x * by - bx * y;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  });
  const sg = area > 0 ? 1 : -1;
  const edge = out.map(([x, y], i) => {
    const [ax, ay] = out[(i - 1 + out.length) % out.length];
    const [bx, by] = out[(i + 1) % out.length];
    const nx = (by - ay) * sg;
    const ny = -(bx - ax) * sg;
    const l = Math.hypot(nx, ny) || 1;
    return [x, y, nx / l, ny / l];
  });
  return {
    edge, x0, x1, y0, y1, w: x1 - x0, h: y1 - y0,
    path(c) { c.moveTo(out[0][0], out[0][1]); for (let i = 1; i < out.length; i += 1) c.lineTo(out[i][0], out[i][1]); c.closePath(); },
  };
}
/** Points round an ellipse, as fractions. */
function oval(cx, cy, rx, ry, n = 14, wob = 0, r = null) {
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + (r ? (r() - 0.5) * wob : 0);
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return pts;
}

/** Shaggy strands sticking out of a furry outline (painted before the body, so they sit behind it). */
function tufts(ctx, sh, color, r, amount = 1) {
  const len = LW * 4 * amount;
  for (let i = 0; i < sh.edge.length; i += 1) {
    const [x, y, nx, ny] = sh.edge[i];
    if (ny > 0.75 || r() < 0.15) continue;
    for (const pass of [0, 1]) {
      const l = len * (0.5 + r() * 0.8);
      const bend = (r() - 0.5) * 0.9;
      const ex = x + (nx + bend * ny) * l;
      const ey = y + (ny - bend * nx) * l + l * 0.6; // fur hangs down
      ctx.beginPath();
      ctx.moveTo(x - nx * LW * 3, y - ny * LW * 3);
      ctx.quadraticCurveTo(x + nx * l * 0.5, y + ny * l * 0.5, ex, ey);
      if (pass === 0) { ctx.strokeStyle = INK; ctx.lineWidth = LW * 1.2; ctx.globalAlpha = 0.4; } else {
        ctx.strokeStyle = shade(color, (nx < 0 && ny < 0 ? 0.1 : -0.3) + (r() - 0.5) * 0.25);
        ctx.lineWidth = LW * (0.6 + r() * 0.5);
        ctx.globalAlpha = 1;
      }
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

/** Brushed fur inside a shape: short strands, lighter toward the light. */
function furStrands(ctx, sh, color, r, { density = 1, len = 1 } = {}) {
  const n = Math.min(2400, Math.round(((sh.w * sh.h) / (LW * LW * 5)) * density));
  for (let i = 0; i < n; i += 1) {
    const x = sh.x0 + r() * sh.w;
    const y = sh.y0 + r() * sh.h;
    const fx = (x - sh.x0) / sh.w;
    const fy = (y - sh.y0) / sh.h;
    const l = LW * (2.5 + r() * 4) * len;
    const dx = (fx - 0.5) * 0.8 + (r() - 0.5) * 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dx * l * 0.3, y + l * 0.5, x + dx * l, y + l);
    ctx.strokeStyle = shade(color, 0.3 - fx * 0.3 - fy * 0.35 + (r() - 0.5) * 0.45);
    ctx.globalAlpha = 0.45 + r() * 0.4;
    ctx.lineWidth = LW * (0.35 + r() * 0.45);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Strands combed outward from a centre, for a mane round a face. */
function radialFur(ctx, cx, cy, rx, ry, color, r, n) {
  for (let i = 0; i < n; i += 1) {
    const a = r() * Math.PI * 2;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const k0 = 0.3 + r() * 0.4;
    const k1 = 0.85 + r() * 0.35;
    ctx.beginPath();
    ctx.moveTo(cx + c * rx * k0, cy + sn * ry * k0);
    const sw = (r() - 0.5) * 0.3;
    ctx.quadraticCurveTo(cx + (c - sn * sw) * rx * (k0 + k1) * 0.5, cy + (sn + c * sw) * ry * (k0 + k1) * 0.5 + ry * 0.06, cx + c * rx * k1, cy + sn * ry * k1 + ry * 0.12);
    ctx.strokeStyle = shade(color, 0.1 - (c + sn) * 0.15 + (r() - 0.5) * 0.4);
    ctx.globalAlpha = 0.4 + r() * 0.45;
    ctx.lineWidth = LW * (0.5 + r() * 0.7);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Cloth: a weave of faint noise and a few long folds with a light edge. */
function clothFolds(ctx, sh, color, r, folds = 4) {
  for (let i = 0; i < Math.min(500, (sh.w * sh.h) / (LW * LW * 14)); i += 1) {
    ctx.fillStyle = shade(color, (r() - 0.5) * 0.35);
    ctx.globalAlpha = 0.18;
    ctx.fillRect(sh.x0 + r() * sh.w, sh.y0 + r() * sh.h, LW * (0.6 + r()), LW * (0.6 + r()));
  }
  for (let i = 0; i < folds; i += 1) {
    const x = sh.x0 + sh.w * (0.15 + r() * 0.7);
    const y = sh.y0 + sh.h * (0.15 + r() * 0.3);
    const ex = x + (r() - 0.5) * sh.w * 0.35;
    const ey = y + sh.h * (0.3 + r() * 0.4);
    for (const [k, off, a] of [[-0.55, 0, 0.45], [0.3, LW * 1.6, 0.22]]) {
      ctx.beginPath();
      ctx.moveTo(x + off, y);
      ctx.quadraticCurveTo((x + ex) / 2 + (r() - 0.5) * sh.w * 0.2 + off, (y + ey) / 2, ex + off, ey);
      ctx.strokeStyle = shade(color, k);
      ctx.globalAlpha = a;
      ctx.lineWidth = LW * (1.2 + r() * 1.2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

/** Skin: soft blotches so it doesn't look like plastic. */
function skinTone(ctx, sh, color, r) {
  for (let i = 0; i < 14; i += 1) {
    const x = sh.x0 + r() * sh.w;
    const y = sh.y0 + r() * sh.h;
    const rad = Math.max(sh.w, sh.h) * (0.08 + r() * 0.18);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, shade(color, r() < 0.5 ? -0.3 : 0.2));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.globalAlpha = 0.25;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  ctx.globalAlpha = 1;
}

/**
 * Paint a form: body colour lit from the upper left, its texture, shadow at the bottom, the cool
 * rim light on the far edge and the warm light on the near one, then a thin warm outline.
 * @param {{ fur?: boolean|string, tuft?: number, tex?: 'fur'|'cloth'|'skin'|'none', folds?: number, dim?: number, r?: () => number, line?: number, gloss?: boolean }} o
 */
function sculpt(ctx, sh, base, o = {}) {
  const r = o.r || rng(7);
  const color = o.dim ? shade(base, -o.dim) : base;
  if (o.fur) tufts(ctx, sh, color, r, o.tuft ?? 1);
  const cx = sh.x0 + sh.w * 0.3;
  const cy = sh.y0 + sh.h * 0.2;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(sh.w, sh.h) * 1.1);
  g.addColorStop(0, shade(color, 0.25));
  g.addColorStop(0.45, color);
  g.addColorStop(0.85, shade(color, -0.32));
  g.addColorStop(1, shade(color, -0.48));
  ctx.beginPath();
  sh.path(ctx);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  sh.path(ctx);
  ctx.clip();
  const tex = o.tex || (o.fur ? 'fur' : 'none');
  if (tex === 'fur') furStrands(ctx, sh, color, r);
  else if (tex === 'cloth') clothFolds(ctx, sh, color, r, o.folds ?? 4);
  else if (tex === 'skin') skinTone(ctx, sh, color, r);
  if (o.gloss) {
    ctx.globalAlpha = 0.5;
    const hg = ctx.createRadialGradient(cx, cy, 0, cx, cy, sh.w * 0.35);
    hg.addColorStop(0, '#ffffff');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(sh.x0, sh.y0, sh.w, sh.h);
    ctx.globalAlpha = 1;
  }
  // the bottom of every form sinks into shadow
  const ao = ctx.createLinearGradient(0, sh.y0 + sh.h * 0.55, 0, sh.y1);
  ao.addColorStop(0, 'rgba(12,6,18,0)');
  ao.addColorStop(1, 'rgba(12,6,18,0.5)');
  ctx.fillStyle = ao;
  ctx.fillRect(sh.x0, sh.y0, sh.w, sh.h);
  // edge lights
  for (let i = 0; i < sh.edge.length; i += 1) {
    const [x, y, nx, ny] = sh.edge[i];
    const [bx, by] = sh.edge[(i + 1) % sh.edge.length];
    const rim = nx * 0.85 - ny * 0.15;
    const key = -nx * 0.6 - ny * 0.6;
    if (rim > 0.45) { ctx.strokeStyle = RIM; ctx.globalAlpha = Math.min(0.38, (rim - 0.45) * 1); ctx.lineWidth = LW * 2.4; } else if (key > 0.45) { ctx.strokeStyle = KEY; ctx.globalAlpha = Math.min(0.22, (key - 0.45) * 0.6); ctx.lineWidth = LW * 2; } else continue;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  sh.path(ctx);
  ctx.strokeStyle = INK;
  ctx.lineWidth = o.line ?? LW;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** A curved stroke for creases, muscles and lips. */
function crease(ctx, pts, color, w, alpha = 0.6) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 3) ctx.quadraticCurveTo(pts[1][0], pts[1][1], pts[2][0], pts[2][1]);
  else for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.globalAlpha = alpha;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** A glowing eye set in a shadowed socket, with an angry lid. */
function eye(ctx, x, y, rad, color, { angry = true, socket = null } = {}) {
  if (socket) {
    const sg = ctx.createRadialGradient(x, y, 0, x, y, rad * 2.2);
    sg.addColorStop(0, shade(socket, -0.7));
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(x - rad * 2.2, y - rad * 2.2, rad * 4.4, rad * 4.4);
  }
  const bright = color === '#15121c' ? '#f4efe6' : color;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, rad * 3);
  glow.addColorStop(0, bright);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = glow;
  ctx.fillRect(x - rad * 3, y - rad * 3, rad * 6, rad * 6);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.ellipse(x, y, rad, rad * 0.72, 0, 0, Math.PI * 2);
  const ig = ctx.createRadialGradient(x - rad * 0.2, y - rad * 0.2, 0, x, y, rad);
  ig.addColorStop(0, shade(bright, 0.6));
  ig.addColorStop(0.6, bright);
  ig.addColorStop(1, shade(bright, -0.5));
  ctx.fillStyle = ig;
  ctx.fill();
  ctx.lineWidth = LW * 0.8;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x + rad * 0.08, y, rad * 0.22, rad * 0.55, 0, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - rad * 0.32, y - rad * 0.28, rad * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  if (angry) {
    // the lid slants down toward the nose
    const s = x > ctx.partW / 2 ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(x - rad * 1.3 * s, y - rad * 1.05);
    ctx.lineTo(x + rad * 1.25 * s, y - rad * 0.2);
    ctx.lineTo(x + rad * 1.3 * s, y - rad * 1.3);
    ctx.closePath();
    ctx.fillStyle = INK;
    ctx.globalAlpha = 0.9;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function fangs(ctx, cx, y, w, h, n = 4) {
  ctx.fillStyle = '#f1e8d2';
  ctx.strokeStyle = INK;
  ctx.lineWidth = LW * 0.6;
  for (let i = 0; i < n; i += 1) {
    const big = i === 0 || i === n - 1;
    const x = cx - w / 2 + (w * (i + 0.5)) / n;
    const hh = h * (big ? 1 : 0.45);
    ctx.beginPath();
    ctx.moveTo(x - (w / n) * 0.32, y);
    ctx.lineTo(x, y + hh);
    ctx.lineTo(x + (w / n) * 0.32, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/** A snarling open mouth: a dark gap with fangs top and bottom. */
function snarl(ctx, cx, y, w, h, lip) {
  const sh = shape(1, 1, [[cx - w / 2, y], [cx, y - h * 0.25], [cx + w / 2, y], [cx, y + h]], 6);
  ctx.beginPath();
  sh.path(ctx);
  const g = ctx.createLinearGradient(0, y - h * 0.3, 0, y + h);
  g.addColorStop(0, '#3a0c12');
  g.addColorStop(1, '#120407');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  fangs(ctx, cx, y - h * 0.3, w * 0.9, h * 0.7);
  ctx.save();
  ctx.translate(0, 2 * (y + h) - h * 0.25);
  ctx.scale(1, -1);
  fangs(ctx, cx, y + h * 0.05, w * 0.7, h * 0.45, 3);
  ctx.restore();
  ctx.restore();
  ctx.beginPath();
  sh.path(ctx);
  ctx.strokeStyle = shade(lip, -0.55);
  ctx.lineWidth = LW * 1.2;
  ctx.stroke();
}

// ------------------------------------------------------------------ the parts
// Each part: [w, h] in figure units and a draw(ctx, W, H, look) in its canvas's pixels.

const seedOf = (L, part) => hashStr(`${L.body}|${L.fur}|${L.cloth}|${L.skin}|${part}`);

function drawLeg(furry, back = false) {
  return (ctx, W, H, L) => {
    const r = rng(seedOf(L, back ? 'legB' : 'legF'));
    const dim = back ? 0.28 : 0;
    if (L.body === 'ape') {
      sculpt(ctx, shape(W, H, [[0.22, 0.03], [0.78, 0.03], [0.93, 0.25], [0.86, 0.5], [0.8, 0.76], [0.2, 0.76], [0.12, 0.52], [0.06, 0.26]]), L.fur, { fur: true, tuft: 0.8, r, dim });
      sculpt(ctx, shape(W, H, [[0.12, 0.76], [0.6, 0.74], [0.92, 0.86], [0.92, 0.96], [0.1, 0.97]]), shade(L.skin, -0.55), { tex: 'skin', r, dim });
      for (const x of [0.4, 0.6, 0.8]) crease(ctx, [[W * x, H * 0.86], [W * x, H * 0.96]], INK, LW * 0.8, 0.6);
      return;
    }
    if (furry) {
      sculpt(ctx, shape(W, H, [[0.2, 0.03], [0.8, 0.03], [0.92, 0.35], [0.78, 0.8], [0.22, 0.8], [0.1, 0.35]]), L.fur, { fur: true, tuft: 0.7, r, dim });
      sculpt(ctx, shape(W, H, oval(0.5, 0.86, 0.4, 0.12, 10)), shade(L.fur, -0.45), { tex: 'none', r, dim });
      return;
    }
    // trousers and a boot
    const pants = shade(L.cloth, -0.35);
    sculpt(ctx, shape(W, H, [[0.14, 0.02], [0.86, 0.02], [0.9, 0.4], [0.82, 0.74], [0.2, 0.74], [0.12, 0.4]]), pants, { tex: 'cloth', folds: 2, r, dim });
    sculpt(ctx, shape(W, H, [[0.14, 0.7], [0.84, 0.7], [0.9, 0.86], [0.98, 0.97], [0.06, 0.97], [0.1, 0.84]]), '#2b201b', { tex: 'none', gloss: true, r, dim });
  };
}

function drawArm(furry, front) {
  return (ctx, W, H, L) => {
    const r = rng(seedOf(L, front ? 'armF' : 'armB'));
    const dim = front ? 0 : 0.3;
    const sleeve = L.extras.includes('shirt');
    if (L.body === 'ape') {
      // a long heavy arm: deltoid, biceps, a thick forearm, a knuckled fist
      sculpt(ctx, shape(W, H, [[0.2, 0.03], [0.06, 0.16], [0.1, 0.32], [0.24, 0.46], [0.08, 0.6], [0.18, 0.8], [0.82, 0.8], [0.94, 0.6], [0.78, 0.46], [0.92, 0.3], [0.96, 0.15], [0.8, 0.03]]), L.fur, { fur: true, tuft: 0.9, r, dim });
      crease(ctx, [[W * 0.3, H * 0.2], [W * 0.5, H * 0.3], [W * 0.38, H * 0.42]], shade(L.fur, -0.6), LW * 1.2, 0.5);
      crease(ctx, [[W * 0.62, H * 0.52], [W * 0.5, H * 0.64], [W * 0.6, H * 0.76]], shade(L.fur, -0.6), LW * 1.2, 0.5);
      if (sleeve) sculpt(ctx, shape(W, H, [[0.5, 0.0], [0.86, 0.04], [0.98, 0.16], [0.9, 0.27], [0.5, 0.3], [0.1, 0.27], [0.03, 0.16], [0.14, 0.04]]), L.cloth, { tex: 'cloth', folds: 2, r, dim });
      const fist = shape(W, H, [[0.12, 0.79], [0.88, 0.79], [0.98, 0.9], [0.84, 0.99], [0.16, 0.99], [0.02, 0.9]]);
      sculpt(ctx, fist, shade(L.skin, -0.5), { tex: 'skin', r, dim });
      for (const x of [0.3, 0.5, 0.7]) crease(ctx, [[W * x, H * 0.84], [W * x, H * 0.97]], INK, LW * 0.8, 0.55);
      return;
    }
    if (furry) {
      sculpt(ctx, shape(W, H, [[0.2, 0.02], [0.8, 0.02], [0.95, 0.3], [0.8, 0.8], [0.2, 0.8], [0.05, 0.3]]), L.fur, { fur: true, tuft: 0.6, r, dim });
      sculpt(ctx, shape(W, H, oval(0.5, 0.86, 0.42, 0.12, 10)), shade(L.fur, -0.4), { r, dim });
      return;
    }
    const goblin = L.body === 'goblin';
    const bare = goblin ? L.skin : L.cloth;
    sculpt(ctx, shape(W, H, [[0.16, 0.02], [0.84, 0.02], [0.96, 0.22], [0.86, 0.5], [0.84, 0.78], [0.16, 0.78], [0.12, 0.5], [0.04, 0.22]]), bare, { tex: goblin ? 'skin' : 'cloth', folds: 2, r, dim });
    if (goblin) sculpt(ctx, shape(W, H, [[0.1, 0.0], [0.9, 0.0], [1, 0.2], [0.06, 0.24]]), L.cloth, { tex: 'cloth', folds: 1, r, dim });
    else crease(ctx, [[W * 0.2, H * 0.46], [W * 0.5, H * 0.52], [W * 0.8, H * 0.46]], shade(L.cloth, -0.6), LW, 0.5);
    sculpt(ctx, shape(W, H, oval(0.5, 0.87, 0.4, 0.11, 10)), L.skin, { tex: 'skin', r, dim });
  };
}

function medals(ctx, W, H, L, r) {
  if (!L.extras.includes('medals')) return;
  for (let i = 0; i < 4; i += 1) {
    const x = W * (0.26 + i * 0.075);
    const ribbon = ['#b3242a', '#24479a', '#2e7a33', '#c9a227'][i];
    sculpt(ctx, shape(W, H, [[x / W - 0.025, 0.33], [x / W + 0.025, 0.33], [x / W + 0.025, 0.42], [x / W - 0.025, 0.42]], 2), ribbon, { tex: 'none', r, line: LW * 0.6 });
    sculpt(ctx, shape(W, H, oval(x / W, 0.47, 0.028, 0.035, 10)), '#d9b440', { tex: 'none', gloss: true, r, line: LW * 0.6 });
  }
}

function shirtOn(ctx, W, H, L, r, pts) {
  sculpt(ctx, shape(W, H, pts), L.cloth, { tex: 'cloth', folds: 5, r });
  // a collar, the placket and its buttons
  const col = shade(L.cloth, 0.15);
  for (const s of [-1, 1]) sculpt(ctx, shape(W, H, [[0.5, 0.2], [0.5 + s * 0.16, 0.13], [0.5 + s * 0.13, 0.27]], 3), col, { tex: 'none', r, line: LW * 0.8 });
  crease(ctx, [[W * 0.5, H * 0.22], [W * 0.5, H * 0.45]], shade(L.cloth, -0.5), LW * 1.1, 0.6);
  for (const y of [0.3, 0.38]) {
    ctx.beginPath(); ctx.arc(W * 0.52, H * y, LW * 1.3, 0, Math.PI * 2); ctx.fillStyle = shade(L.cloth, 0.5); ctx.fill();
  }
}

function drawTorso(body) {
  return (ctx, W, H, L) => {
    const r = rng(seedOf(L, 'torso'));
    if (body === 'ape') {
      // hunched: a hump of shoulders much wider than the waist
      const torso = shape(W, H, [[0.5, 0.04], [0.74, 0.06], [0.92, 0.15], [0.99, 0.3], [0.94, 0.48], [0.84, 0.64], [0.78, 0.82], [0.74, 0.98], [0.26, 0.98], [0.22, 0.82], [0.16, 0.64], [0.06, 0.48], [0.01, 0.3], [0.08, 0.15], [0.26, 0.06]]);
      sculpt(ctx, torso, L.fur, { fur: true, tuft: 1.2, r });
      if (L.extras.includes('shirt')) {
        shirtOn(ctx, W, H, L, r, [[0.12, 0.2], [0.32, 0.14], [0.5, 0.2], [0.68, 0.14], [0.88, 0.2], [0.95, 0.42], [0.85, 0.64], [0.8, 0.97], [0.2, 0.97], [0.15, 0.64], [0.05, 0.42]]);
        // the mane spills over the collar
        sculpt(ctx, shape(W, H, oval(0.5, 0.1, 0.3, 0.1, 14, 0.25, r)), L.fur, { fur: true, tuft: 0.9, r });
        medals(ctx, W, H, L, r);
        return;
      }
      // a chest with weight to it
      for (const s of [-1, 1]) crease(ctx, [[W * (0.5 + s * 0.05), H * 0.3], [W * (0.5 + s * 0.3), H * 0.44], [W * (0.5 + s * 0.08), H * 0.52]], shade(L.fur, -0.6), LW * 1.4, 0.5);
      sculpt(ctx, shape(W, H, oval(0.5, 0.68, 0.16, 0.2, 12)), shade(L.skin, -0.15), { tex: 'skin', r, line: LW * 0.6 });
      return;
    }
    if (body === 'beast') {
      sculpt(ctx, shape(W, H, [[0.08, 0.5], [0.16, 0.2], [0.42, 0.06], [0.72, 0.08], [0.94, 0.3], [0.96, 0.6], [0.8, 0.92], [0.3, 0.94], [0.1, 0.8]]), L.fur, { fur: true, tuft: 1.3, r });
      for (let i = 0; i < 3; i += 1) crease(ctx, [[W * (0.3 + i * 0.12), H * 0.35], [W * (0.34 + i * 0.12), H * 0.55], [W * (0.3 + i * 0.12), H * 0.75]], shade(L.fur, -0.6), LW * 1.2, 0.4);
      return;
    }
    if (body === 'flyer') {
      sculpt(ctx, shape(W, H, oval(0.5, 0.52, 0.44, 0.45, 14, 0.12, r)), L.fur, { fur: true, tuft: 0.6, r });
      sculpt(ctx, shape(W, H, oval(0.5, 0.62, 0.26, 0.28, 12)), shade(L.fur, 0.3), { tex: 'fur', r, line: 0 });
      return;
    }
    // a shirt or tunic over a body; a goblin's is ragged at the hem
    const pts = body === 'goblin'
      ? [[0.5, 0.04], [0.8, 0.08], [0.92, 0.24], [0.86, 0.6], [0.84, 0.9], [0.72, 0.97], [0.6, 0.9], [0.48, 0.98], [0.36, 0.9], [0.24, 0.97], [0.16, 0.9], [0.14, 0.6], [0.08, 0.24], [0.2, 0.08]]
      : [[0.5, 0.03], [0.78, 0.05], [0.95, 0.15], [0.92, 0.42], [0.84, 0.7], [0.82, 0.98], [0.18, 0.98], [0.16, 0.7], [0.08, 0.42], [0.05, 0.15], [0.22, 0.05]];
    sculpt(ctx, shape(W, H, pts), L.cloth, { tex: 'cloth', folds: 5, r });
    // the neck opening shows skin
    sculpt(ctx, shape(W, H, [[0.38, 0.04], [0.62, 0.04], [0.5, 0.22]], 4), L.skin, { tex: 'skin', r, line: LW * 0.7 });
    medals(ctx, W, H, L, r);
    const belt = shape(W, H, [[0.15, 0.7], [0.85, 0.7], [0.85, 0.79], [0.15, 0.79]], 2);
    sculpt(ctx, belt, '#2a1d16', { tex: 'none', r, line: LW * 0.7 });
    sculpt(ctx, shape(W, H, [[0.45, 0.69], [0.55, 0.69], [0.55, 0.8], [0.45, 0.8]], 2), '#c9a227', { tex: 'none', gloss: true, r, line: LW * 0.6 });
  };
}

function drawHead(body, portrait) {
  return (ctx, W, H, L) => {
    const r = rng(seedOf(L, 'head'));
    const fx = (x) => x * W;
    const fy = (y) => y * H;
    if (portrait) {
      const cx = W / 2;
      const cy = H * 0.55;
      const rad = Math.min(W, H) * 0.42;
      sculpt(ctx, shape(W, H, oval(0.5, 0.55, 0.42 * Math.min(W, H) / W, 0.42 * Math.min(W, H) / H, 16)), L.skin, { r });
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad * 0.86, rad * 0.82, 0, 0, Math.PI * 2);
      ctx.clip();
      const s = Math.max((rad * 1.8) / portrait.width, (rad * 1.8) / portrait.height);
      ctx.drawImage(portrait, cx - (portrait.width * s) / 2, cy - (portrait.height * s) / 2, portrait.width * s, portrait.height * s);
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad * 0.86, rad * 0.82, 0, 0, Math.PI * 2);
      ctx.lineWidth = LW * 1.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      return;
    }
    if (body === 'ape') {
      // a mane around a long, dog-like muzzle; deep-set glowing eyes under a heavy brow
      sculpt(ctx, shape(W, H, oval(0.5, 0.5, 0.4, 0.42, 18, 0.22, r)), L.fur, { fur: true, tuft: 1.6, r });
      // the mane radiates out from the face
      radialFur(ctx, fx(0.5), fy(0.55), W * 0.4, H * 0.42, L.fur, r, 340);
      const face = shape(W, H, [[0.37, 0.26], [0.63, 0.26], [0.7, 0.38], [0.65, 0.52], [0.62, 0.7], [0.6, 0.84], [0.5, 0.88], [0.4, 0.84], [0.38, 0.7], [0.35, 0.52], [0.3, 0.38]]);
      sculpt(ctx, face, L.skin, { tex: 'skin', r });
      // ridges down the muzzle
      for (const s of [-1, 1]) crease(ctx, [[fx(0.5 + s * 0.06), fy(0.48)], [fx(0.5 + s * 0.08), fy(0.64)], [fx(0.5 + s * 0.06), fy(0.78)]], shade(L.skin, -0.55), LW * 1.3, 0.55);
      crease(ctx, [[fx(0.5), fy(0.5)], [fx(0.5), fy(0.66)], [fx(0.5), fy(0.78)]], shade(L.skin, 0.4), LW * 1.6, 0.4);
      // nose pad and nostrils at the end of the muzzle
      sculpt(ctx, shape(W, H, oval(0.5, 0.8, 0.075, 0.04, 10)), shade(L.skin, -0.45), { r, line: LW * 0.6, gloss: true });
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(fx(0.5 + s * 0.028), fy(0.805), W * 0.016, H * 0.011, s * 0.4, 0, Math.PI * 2); ctx.fillStyle = INK; ctx.fill(); }
      snarl(ctx, fx(0.5), fy(0.87), W * 0.2, H * 0.08, L.skin);
      // heavy brow, eyes in its shadow
      const brow = shape(W, H, [[0.28, 0.36], [0.4, 0.27], [0.5, 0.33], [0.6, 0.27], [0.72, 0.36], [0.6, 0.34], [0.5, 0.38], [0.4, 0.34]], 6);
      sculpt(ctx, brow, shade(L.fur, -0.25), { fur: true, tuft: 0.35, r, line: LW * 0.8 });
      for (const s of [-1, 1]) eye(ctx, fx(0.5 + s * 0.1), fy(0.42), W * 0.035, L.eyes, { socket: L.skin });
      return;
    }
    if (body === 'beast') {
      for (const s of [-1, 1]) sculpt(ctx, shape(W, H, [[0.5 + s * 0.18, 0.3], [0.5 + s * 0.34, 0.04], [0.5 + s * 0.4, 0.36]], 4), shade(L.fur, -0.15), { fur: true, tuft: 0.4, r });
      sculpt(ctx, shape(W, H, oval(0.5, 0.5, 0.36, 0.34, 16, 0.2, r)), L.fur, { fur: true, tuft: 1.2, r });
      sculpt(ctx, shape(W, H, [[0.34, 0.58], [0.66, 0.58], [0.68, 0.78], [0.5, 0.9], [0.32, 0.78]]), shade(L.fur, 0.2), { fur: true, tuft: 0.3, r, line: LW * 0.7 });
      sculpt(ctx, shape(W, H, oval(0.5, 0.64, 0.07, 0.045, 10)), '#1a1414', { r, gloss: true, line: LW * 0.5 });
      snarl(ctx, fx(0.5), fy(0.78), W * 0.24, H * 0.08, L.fur);
      for (const s of [-1, 1]) eye(ctx, fx(0.5 + s * 0.15), fy(0.46), W * 0.05, L.eyes, { socket: L.fur });
      return;
    }
    if (body === 'flyer') {
      sculpt(ctx, shape(W, H, oval(0.5, 0.55, 0.36, 0.36, 14, 0.15, r)), L.fur, { fur: true, tuft: 0.6, r });
      sculpt(ctx, shape(W, H, [[0.42, 0.6], [0.58, 0.6], [0.5, 0.86]], 5), '#d89a36', { r, gloss: true });
      for (const s of [-1, 1]) eye(ctx, fx(0.5 + s * 0.15), fy(0.5), W * 0.06, L.eyes, { socket: L.fur });
      return;
    }
    const goblin = body === 'goblin';
    if (goblin) {
      // big pointed ears behind the head
      for (const s of [-1, 1]) sculpt(ctx, shape(W, H, [[0.5 + s * 0.22, 0.46], [0.5 + s * 0.48, 0.22], [0.5 + s * 0.3, 0.64]], 5), L.skin, { tex: 'skin', r });
    } else {
      for (const s of [-1, 1]) sculpt(ctx, shape(W, H, oval(0.5 + s * 0.255, 0.5, 0.035, 0.07, 8)), shade(L.skin, -0.25), { tex: 'skin', r, line: LW * 0.7 });
    }
    // a skull with a jaw
    const head = goblin
      ? [[0.5, 0.2], [0.7, 0.26], [0.74, 0.48], [0.68, 0.72], [0.5, 0.86], [0.32, 0.72], [0.26, 0.48], [0.3, 0.26]]
      : [[0.5, 0.18], [0.69, 0.24], [0.73, 0.46], [0.69, 0.68], [0.6, 0.8], [0.5, 0.84], [0.4, 0.8], [0.31, 0.68], [0.27, 0.46], [0.31, 0.24]];
    sculpt(ctx, shape(W, H, head), L.skin, { tex: 'skin', r });
    if (!goblin) {
      // hair, heavier at the top and pushed to one side
      sculpt(ctx, shape(W, H, [[0.27, 0.46], [0.26, 0.28], [0.38, 0.16], [0.56, 0.14], [0.72, 0.22], [0.75, 0.42], [0.68, 0.32], [0.5, 0.3], [0.36, 0.34]]), L.fur, { fur: true, tuft: 0.35, r });
      // cheekbones and jaw shadow
      for (const s of [-1, 1]) crease(ctx, [[fx(0.5 + s * 0.17), fy(0.56)], [fx(0.5 + s * 0.14), fy(0.68)], [fx(0.5 + s * 0.06), fy(0.76)]], shade(L.skin, -0.45), LW * 1.2, 0.45);
    }
    const ey = goblin ? 0.46 : 0.47;
    for (const s of [-1, 1]) eye(ctx, fx(0.5 + s * (goblin ? 0.11 : 0.09)), fy(ey), W * (goblin ? 0.05 : 0.033), L.eyes === '#ffd23f' && body === 'humanoid' ? '#e8e2d6' : L.eyes, { angry: true, socket: L.skin });
    // brows
    for (const s of [-1, 1]) crease(ctx, [[fx(0.5 + s * 0.17), fy(ey - 0.07)], [fx(0.5 + s * 0.1), fy(ey - 0.06)], [fx(0.5 + s * 0.03), fy(ey - 0.03)]], shade(goblin ? L.skin : L.fur, -0.6), LW * 2, 0.9);
    if (goblin) {
      sculpt(ctx, shape(W, H, [[0.47, 0.48], [0.56, 0.5], [0.7, 0.64], [0.5, 0.62]], 5), shade(L.skin, -0.1), { tex: 'skin', r, line: LW * 0.8 });
      snarl(ctx, fx(0.5), fy(0.72), W * 0.28, H * 0.07, L.skin);
    } else {
      crease(ctx, [[fx(0.5), fy(0.5)], [fx(0.47), fy(0.6)], [fx(0.51), fy(0.62)]], shade(L.skin, -0.5), LW * 1.2, 0.6);
      if (L.boss) snarl(ctx, fx(0.5), fy(0.7), W * 0.14, H * 0.04, L.skin);
      else crease(ctx, [[fx(0.43), fy(0.71)], [fx(0.5), fy(0.69)], [fx(0.57), fy(0.71)]], shade(L.skin, -0.65), LW * 1.3, 0.8);
    }
  };
}

function drawBlob(ctx, W, H, L) {
  const r = rng(seedOf(L, 'blob'));
  const body = shape(W, H, [[0.06, 0.96], [0.03, 0.6], [0.14, 0.26], [0.34, 0.06], [0.62, 0.05], [0.86, 0.22], [0.97, 0.58], [0.94, 0.96], [0.7, 0.9], [0.5, 0.97], [0.3, 0.9]]);
  sculpt(ctx, body, L.skin, { tex: 'skin', gloss: true, r });
  // bubbles and bits suspended in the jelly
  for (let i = 0; i < 16; i += 1) {
    ctx.beginPath();
    ctx.arc(W * (0.15 + r() * 0.7), H * (0.25 + r() * 0.65), W * (0.008 + r() * 0.03), 0, Math.PI * 2);
    ctx.fillStyle = shade(L.skin, r() < 0.5 ? 0.45 : -0.45);
    ctx.globalAlpha = 0.5;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const s of [-1, 1]) eye(ctx, W * (0.5 + s * 0.14), H * 0.4, W * 0.06, L.eyes === '#15121c' ? '#f4efe6' : L.eyes, { angry: L.boss });
  snarl(ctx, W / 2, H * 0.6, W * 0.32, H * 0.1, L.skin);
}

function drawWing(ctx, W, H, L) {
  const r = rng(seedOf(L, 'wing'));
  const wing = shape(W, H, [[0.02, 0.32], [0.4, 0.06], [0.98, 0.06], [0.86, 0.52], [0.66, 0.42], [0.52, 0.8], [0.34, 0.56], [0.14, 0.72]], 6);
  sculpt(ctx, wing, shade(L.fur, 0.08), { tex: 'fur', r });
  for (let i = 0; i < 6; i += 1) crease(ctx, [[W * 0.1, H * 0.3], [W * (0.3 + i * 0.1), H * 0.25], [W * (0.25 + i * 0.12), H * (0.5 + (i % 2) * 0.15)]], shade(L.fur, -0.55), LW, 0.5);
}

function drawTail(ctx, W, H, L) {
  const r = rng(seedOf(L, 'tail'));
  const tail = shape(W, H, [[0.92, 0.82], [0.55, 0.9], [0.2, 0.7], [0.12, 0.35], [0.28, 0.06], [0.4, 0.1], [0.3, 0.38], [0.36, 0.64], [0.6, 0.74], [0.94, 0.7]], 6);
  sculpt(ctx, tail, shade(L.fur, -0.1), { fur: true, tuft: 0.5, r });
}

const PROPS = {
  club(ctx, W, H) {
    const r = rng(11);
    const club = shape(W, H, [[0.44, 0.97], [0.38, 0.6], [0.24, 0.26], [0.26, 0.06], [0.5, 0.0], [0.74, 0.08], [0.7, 0.3], [0.6, 0.6], [0.56, 0.97]]);
    sculpt(ctx, club, '#6b4024', { tex: 'cloth', folds: 3, r });
    for (let i = 0; i < 4; i += 1) crease(ctx, [[W * (0.32 + i * 0.1), H * 0.06], [W * (0.36 + i * 0.07), H * 0.3], [W * (0.44 + i * 0.03), H * 0.6]], '#2e180b', LW * 0.7, 0.55);
    // a leather grip
    sculpt(ctx, shape(W, H, [[0.4, 0.74], [0.6, 0.74], [0.6, 0.95], [0.4, 0.95]], 2), '#2e211b', { tex: 'cloth', folds: 2, r, line: LW * 0.7 });
  },
  sword(ctx, W, H) {
    const r = rng(12);
    sculpt(ctx, shape(W, H, [[0.5, 0.01], [0.66, 0.12], [0.64, 0.7], [0.36, 0.7], [0.34, 0.12]], 3), '#c3cbd6', { gloss: true, r });
    crease(ctx, [[W * 0.5, H * 0.05], [W * 0.5, H * 0.68]], '#f4f8ff', LW * 1.2, 0.7);
    sculpt(ctx, shape(W, H, [[0.1, 0.68], [0.9, 0.68], [0.9, 0.75], [0.1, 0.75]], 2), '#b08a2a', { gloss: true, r });
    sculpt(ctx, shape(W, H, [[0.4, 0.75], [0.6, 0.75], [0.6, 0.96], [0.4, 0.96]], 2), '#4a2e1c', { tex: 'cloth', folds: 1, r });
  },
  staff(ctx, W, H) {
    const r = rng(13);
    sculpt(ctx, shape(W, H, [[0.42, 0.16], [0.58, 0.16], [0.6, 0.98], [0.4, 0.98]], 3), '#5d3d22', { tex: 'cloth', folds: 2, r });
    eye(ctx, W / 2, H * 0.12, W * 0.22, '#7fd8ff', { angry: false });
  },
  bow(ctx, W, H) {
    const r = rng(14);
    sculpt(ctx, shape(W, H, [[0.3, 0.01], [0.72, 0.3], [0.86, 0.5], [0.72, 0.7], [0.3, 0.99], [0.58, 0.68], [0.68, 0.5], [0.58, 0.32]], 5), '#7a4b28', { tex: 'cloth', folds: 2, r });
    crease(ctx, [[W * 0.32, H * 0.02], [W * 0.32, H * 0.98]], '#ddd6c4', LW * 0.6, 0.9);
  },
};
const HATS = {
  hat(ctx, W, H, L) {
    // a cap: a domed crown and a brim toward us
    const r = rng(seedOf(L, 'hat'));
    sculpt(ctx, shape(W, H, [[0.14, 0.7], [0.18, 0.36], [0.36, 0.12], [0.64, 0.12], [0.82, 0.36], [0.86, 0.7]]), shade(L.cloth, -0.08), { tex: 'cloth', folds: 2, r });
    crease(ctx, [[W * 0.5, H * 0.14], [W * 0.5, H * 0.68]], shade(L.cloth, -0.6), LW, 0.5);
    sculpt(ctx, shape(W, H, [[0.06, 0.72], [0.5, 0.64], [0.94, 0.72], [0.84, 0.92], [0.5, 0.98], [0.16, 0.92]]), shade(L.cloth, -0.25), { tex: 'cloth', folds: 1, r });
    sculpt(ctx, shape(W, H, oval(0.5, 0.13, 0.05, 0.04, 8)), shade(L.cloth, 0.2), { r, line: LW * 0.5 });
  },
  crown(ctx, W, H) {
    const r = rng(15);
    sculpt(ctx, shape(W, H, [[0.1, 0.92], [0.08, 0.3], [0.3, 0.58], [0.5, 0.06], [0.7, 0.58], [0.92, 0.3], [0.9, 0.92]], 3), '#d4a72c', { gloss: true, r });
    for (const x of [0.3, 0.5, 0.7]) eye(ctx, W * x, H * 0.76, W * 0.045, '#d6262b', { angry: false });
  },
  horns(ctx, W, H) {
    const r = rng(16);
    for (const s of [-1, 1]) sculpt(ctx, shape(W, H, [[0.5 + s * 0.22, 0.96], [0.5 + s * 0.46, 0.62], [0.5 + s * 0.42, 0.04], [0.5 + s * 0.3, 0.56], [0.5 + s * 0.06, 0.96]], 5), '#ddd0b0', { tex: 'cloth', folds: 3, r });
  },
  visor(ctx, W, H) {
    const r = rng(17);
    sculpt(ctx, shape(W, H, [[0.08, 0.5], [0.16, 0.26], [0.84, 0.26], [0.92, 0.5], [0.84, 0.74], [0.16, 0.74]]), '#1f2a3a', { gloss: true, r });
    crease(ctx, [[W * 0.2, H * 0.4], [W * 0.5, H * 0.34], [W * 0.8, H * 0.4]], '#9fe8ff', LW * 1.5, 0.6);
  },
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
      ['legBB', null, -0.26, 0.34, -0.03, 0.13, 0.36, 0.5, 1, drawLeg(true, true)],
      ['legFB', null, 0.22, 0.34, -0.03, 0.13, 0.36, 0.5, 1, drawLeg(true, true)],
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
  const armH = ape ? 0.6 : gob ? 0.3 : 0.34;
  const legH = hip + 0.02;
  const parts = [];
  if (L.extras.includes('tail') || ape) parts.push(['tail', null, -tw * 0.35, hip * 0.9, -0.05, 0.22, 0.32, 1, 0, drawTail]);
  parts.push(
    ['armB', null, -tw * 0.42, shoulderY, -0.03, ape ? 0.15 : 0.11, armH, 0.5, 1, drawArm(furry, false)],
    ['legB', null, -0.075 * (ape ? 1.6 : 1), hip, -0.02, ape ? 0.17 : 0.14, legH, 0.5, 1, drawLeg(furry, true)],
    ['legF', null, 0.075 * (ape ? 1.6 : 1), hip, -0.01, ape ? 0.17 : 0.14, legH, 0.5, 1, drawLeg(furry)],
    ['torso', null, 0, hip - 0.03, 0, tw, th, 0.5, 0, drawTorso(b)],
    ['head', 'torso', ape ? 0.04 : 0, th * (ape ? 0.62 : 0.92), 0.02, head * 1.25, head * 1.15, 0.5, ape ? 0.12 : 0.08, drawHead(b, portrait)],
  );
  const prop = L.extras.find((x) => PROPS[x]);
  if (prop) parts.push(['prop', 'armF', 0, -armH * 0.82, 0.02, 0.16, 0.42, 0.5, 0.12, PROPS[prop]]);
  parts.push(['armF', null, tw * 0.42, shoulderY, 0.03, ape ? 0.15 : 0.11, armH, 0.5, 1, drawArm(furry, true)]);
  const hat = L.extras.find((x) => HATS[x]);
  if (hat) parts.push(['hat', 'head', 0, head * (hat === 'visor' ? 0.42 : 0.88), 0.01, head * (hat === 'visor' ? 0.95 : 0.8), head * (hat === 'visor' ? 0.32 : 0.45), 0.5, hat === 'visor' ? 0.5 : 0.1, HATS[hat]]);
  return parts;
}

const painted = new Map();
function paintPart(w, h, draw, L) {
  // painted with a margin all round, so fur and glows can spill past the part's box
  const { cv, ctx } = canvasFor(w + 2 * PAD, h + 2 * PAD);
  const W = Math.round(w * PPU);
  const H = Math.round(h * PPU);
  ctx.translate((cv.width - W) / 2, (cv.height - H) / 2);
  ctx.partW = W;
  ctx.partH = H;
  draw(ctx, W, H, L);
  return { cv };
}

/**
 * Build a monster's puppet. Its feet are at the group's origin; it stands L.height units tall.
 * @param {ReturnType<import('./look.js').monsterLook>} L
 * @param {HTMLImageElement|null} portrait a loaded picture to use as its face
 * @returns {{ group: THREE.Group, parts: Map<string, THREE.Object3D>, materials: THREE.MeshBasicMaterial[], dispose: () => void }}
 */
export function buildPuppet(L, portrait = null) {
  // a fight's identical monsters share their paintings (the canvas; each gets its own texture)
  const lookKey = `${JSON.stringify(L)}|${portrait ? portrait.src || portrait.width : ''}`;
  const group = new THREE.Group();
  const parts = new Map();
  const materials = [];
  const geos = [];
  const pending = [];
  for (const [name, parent, x, y, z, w, h, px, py, draw] of rigFor(L, portrait)) {
    const key = `${lookKey}|${name}|${w}|${h}`;
    let cv = painted.get(key);
    if (!cv) {
      ({ cv } = paintPart(w, h, draw, L));
      if (painted.size > 120) painted.clear();
      painted.set(key, cv);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
    const geo = new THREE.PlaneGeometry(w + 2 * PAD, h + 2 * PAD);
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
 * A still picture of a monster's puppet on one flat canvas: the same painted parts as the arena,
 * laid out at rest. For a boss intro when the pack has no portrait. Painted once per call.
 * @param {ReturnType<import('./look.js').monsterLook>} L
 * @param {number} size the square canvas's width and height in pixels
 * @returns {HTMLCanvasElement}
 */
export function puppetPicture(L, size = 512) {
  const rig = rigFor(L, null);
  const byName = new Map(rig.map((p) => [p[0], p]));
  // where each joint sits, adding up its parents' offsets (only the prop turns, about its own joint)
  const at = (p) => {
    const parent = p[1] && byName.get(p[1]);
    const up = parent ? at(parent) : { x: 0, y: 0, z: 0 };
    return { x: up.x + p[2], y: up.y + p[3], z: up.z + p[4] };
  };
  const parts = rig.map((p) => {
    const [name, , , , , w, h, px, py, draw] = p;
    const j = at(p);
    const turn = name === 'prop' ? -0.95 : 0;
    // the part's middle, relative to its joint, before the joint turns
    const mx = (0.5 - px) * w;
    const my = (0.5 - py) * h;
    const cx = j.x + mx * Math.cos(turn) - my * Math.sin(turn);
    const cy = j.y + mx * Math.sin(turn) + my * Math.cos(turn);
    return { name, w, h, draw, z: j.z, cx, cy, turn };
  });
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (const p of parts) {
    const r = Math.hypot(p.w, p.h) / 2;
    const rx = p.turn ? r : p.w / 2;
    const ry = p.turn ? r : p.h / 2;
    x0 = Math.min(x0, p.cx - rx); x1 = Math.max(x1, p.cx + rx);
    y0 = Math.min(y0, p.cy - ry); y1 = Math.max(y1, p.cy + ry);
  }
  const span = Math.max(x1 - x0, y1 - y0) * 1.12;
  const k = size / (span * PPU); // part canvases are PPU pixels a unit; this fits the figure
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  const bg = ctx.createRadialGradient(size / 2, size * 0.45, size * 0.05, size / 2, size / 2, size * 0.7);
  bg.addColorStop(0, '#3a2430');
  bg.addColorStop(1, '#0c0709');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  const ox = size / 2 - ((x0 + x1) / 2) * PPU * k;
  const oy = size / 2 + ((y0 + y1) / 2) * PPU * k;
  for (const p of parts.slice().sort((a, b) => a.z - b.z)) {
    const { cv: part } = paintPart(p.w, p.h, p.draw, L);
    ctx.save();
    ctx.translate(ox + p.cx * PPU * k, oy - p.cy * PPU * k);
    ctx.rotate(-p.turn);
    ctx.drawImage(part, (-part.width / 2) * k, (-part.height / 2) * k, part.width * k, part.height * k);
    ctx.restore();
  }
  return cv;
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
