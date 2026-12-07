// Procedural playfield / backboard artwork painted onto canvases.
// Everything is vector-drawn at texture resolution so it stays crisp, and static soft shadows are
// baked in so objects feel grounded without paying for real-time shadow maps.

import { lampColor } from '../themes.js';
import { samplePath } from '../engine/geometry.js';

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function rand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexA(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function spacedText(ctx, text, x, y, spacing, align = 'center') {
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  chars.forEach((c, i) => {
    ctx.fillText(c, cx, y);
    cx += widths[i] + spacing;
  });
  ctx.textAlign = prev;
  return total;
}

export function lampPath(ctx, shape, size) {
  const s = size;
  ctx.beginPath();
  switch (shape) {
    case 'arrow':
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.62, s * 0.05);
      ctx.lineTo(s * 0.24, s * 0.05);
      ctx.lineTo(s * 0.24, s * 0.8);
      ctx.lineTo(-s * 0.24, s * 0.8);
      ctx.lineTo(-s * 0.24, s * 0.05);
      ctx.lineTo(-s * 0.62, s * 0.05);
      ctx.closePath();
      break;
    case 'diamond':
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.7, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.7, 0);
      ctx.closePath();
      break;
    case 'triangle':
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.9, s * 0.7);
      ctx.lineTo(-s * 0.9, s * 0.7);
      ctx.closePath();
      break;
    case 'star':
      for (let i = 0; i < 10; i += 1) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? s * 0.45 : s;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      break;
    case 'pill': {
      const w = s * 1.25, h = s * 0.62;
      ctx.moveTo(-w + h, -h);
      ctx.lineTo(w - h, -h);
      ctx.arc(w - h, 0, h, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(-w + h, h);
      ctx.arc(-w + h, 0, h, Math.PI / 2, Math.PI * 1.5);
      ctx.closePath();
      break;
    }
    case 'shield':
      ctx.moveTo(-s * 1.4, -s * 0.55);
      ctx.lineTo(s * 1.4, -s * 0.55);
      ctx.lineTo(s * 1.4, s * 0.1);
      ctx.quadraticCurveTo(s * 1.1, s * 0.75, 0, s * 0.85);
      ctx.quadraticCurveTo(-s * 1.1, s * 0.75, -s * 1.4, s * 0.1);
      ctx.closePath();
      break;
    default:
      ctx.arc(0, 0, s, 0, Math.PI * 2);
  }
}

const LAMP_LABELS = {
  'lock-1': 'LOCK',
  'lock-2': 'LOCK',
  'extra-ball': 'EXTRA BALL',
  'shoot-again': 'SHOOT AGAIN',
  wizard: null,
  kickback: 'KICKBACK',
};

export function paintPlayfield(table, theme, width = 1024) {
  const W = table.W, H = table.H;
  const s = width / W;
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = Math.round(H * s);
  const ctx = cv.getContext('2d');
  const C = theme.colors;
  const P = (x, y) => [x * s, (H - y) * s];
  const rnd = rand(theme.id.length * 977);

  // ---- base ----------------------------------------------------------
  const g = ctx.createLinearGradient(0, 0, 0, cv.height);
  g.addColorStop(0, C.fieldB);
  g.addColorStop(0.55, C.fieldA);
  g.addColorStop(1, C.fieldB);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, cv.width, cv.height);

  // ---- theme pattern ---------------------------------------------------
  ctx.save();
  if (theme.id === 'cyber') paintCyber(ctx, s, W, H, C, rnd);
  else if (theme.id === 'pirate') paintPirate(ctx, s, W, H, C, rnd);
  else paintLodge(ctx, s, W, H, C, rnd);
  ctx.restore();

  // fine film grain for a printed look
  const grain = ctx.getImageData(0, 0, cv.width, cv.height);
  const d = grain.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 9;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(grain, 0, 0);

  // ---- shooter lane + outside areas ---------------------------------------
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(...P(490, 780), 36 * s, 820 * s);
  ctx.strokeStyle = hexA(C.primary, 0.35);
  ctx.lineWidth = 2 * s;
  for (let y = 120; y < 700; y += 48) {
    const [x0, y0] = P(500, y);
    const [x1, y1] = P(508, y + 14);
    const [x2] = P(516, y);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y0); ctx.stroke();
  }

  // drain well between flippers
  const dg = ctx.createRadialGradient(...P(250, 0), 10 * s, ...P(250, 0), 120 * s);
  dg.addColorStop(0, 'rgba(0,0,0,0.95)');
  dg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = dg;
  ctx.fillRect(0, (H - 140) * s, cv.width, 140 * s);

  // ---- logo (lower centre, between the slingshots) ----------------------
  paintLogo(ctx, theme, ...P(250, 250), s);

  // ---- shot labels -----------------------------------------------------
  ctx.textBaseline = 'middle';
  const label = (txt, x, y, rot, col, size = 11) => {
    ctx.save();
    ctx.translate(...P(x, y));
    ctx.rotate(rot);
    ctx.font = `800 ${size * s}px ${FONT}`;
    ctx.fillStyle = col;
    spacedText(ctx, txt, 0, 0, 1.6 * s);
    ctx.restore();
  };
  const lc = (id) => lampColor(theme, id);
  label('LOOP', 92, 432, -0.55, hexA(lc('arrow-orbit'), 0.9), 10);
  label(theme.id === 'pirate' ? 'MAINMAST' : theme.id === 'lodge' ? 'SUMMIT' : 'SKYWAY', 164, 486, -0.34, hexA(lc('arrow-leftramp'), 0.9), 10);
  label(theme.id === 'lodge' ? 'HELIX' : theme.id === 'pirate' ? 'CROW\'S NEST' : 'HELIX', 336, 486, 0.34, hexA(lc('arrow-rightramp'), 0.9), 10);
  label(theme.vault, 250, 606 - 64, 0, hexA(C.gold, 0.95), 9.5);
  label('MISSION', 406, 486, 0.9, hexA(lc('arrow-targets'), 0.9), 9);

  // ---- lamp bezels + small labels ---------------------------------------
  for (const L of table.lamps) {
    const col = lampColor(theme, L.id);
    ctx.save();
    ctx.translate(...P(L.x, L.y));
    ctx.rotate(-(L.rot || 0));
    // soft light-spill halo printed under the insert
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, L.size * 2.6 * s);
    halo.addColorStop(0, hexA(col, 0.22));
    halo.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(-L.size * 3 * s, -L.size * 3 * s, L.size * 6 * s, L.size * 6 * s);
    ctx.scale(s, s);
    lampPath(ctx, L.shape, L.size + 2.2);
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = hexA(col, 0.7);
    ctx.stroke();
    ctx.restore();
  }
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  const small = (txt, x, y, size = 6.5, col = 'rgba(255,255,255,0.8)') => {
    ctx.font = `800 ${size * s}px ${FONT}`;
    ctx.fillStyle = col;
    spacedText(ctx, txt, ...P(x, y), 0.9 * s);
  };
  small('LOCK', 250, 548, 6.5, hexA(C.gold, 0.9));
  small('2X', 196, 352, 6); small('3X', 232, 342, 6); small('4X', 268, 342, 6); small('5X', 304, 352, 6);
  small('EXTRA BALL', 250, 296, 6.5, hexA(C.gold, 0.9));
  small('SHOOT AGAIN', 250, 22, 6.5, hexA(C.accent, 0.95));
  small(theme.wizard, 250, 398, 6.5, hexA(C.gold, 0.95));
  theme.missions.forEach((m, i) => {
    const lx = [214, 250, 286][i], ly = [458, 472, 458][i];
    ctx.save();
    ctx.translate(...P(lx, ly - 22));
    ctx.font = `800 ${5.2 * s}px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    spacedText(ctx, m.name.split(' ')[0], 0, 0, 0.5 * s);
    ctx.restore();
  });
  // kickback text along left outlane
  ctx.save();
  ctx.translate(...P(30, 255));
  ctx.rotate(-Math.PI / 2);
  ctx.font = `800 ${7 * s}px ${FONT}`;
  ctx.fillStyle = hexA(C.gold, 0.85);
  spacedText(ctx, 'KICKBACK', 0, 0, 1.4 * s);
  ctx.restore();
  ctx.save();
  ctx.translate(...P(470, 240));
  ctx.rotate(-Math.PI / 2);
  ctx.font = `800 ${7 * s}px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  spacedText(ctx, 'OUTLANE', 0, 0, 1.4 * s);
  ctx.restore();

  // top lane letters & rollover wires
  table.rollovers.forEach((r, i) => {
    ctx.font = `900 ${13 * s}px ${FONT}`;
    ctx.fillStyle = hexA(C.primary, 0.95);
    ctx.textAlign = 'center';
    ctx.fillText(theme.laneLabels[i], ...P(r.x, 962 - 4));
    const [px, py] = P(r.x, r.y);
    ctx.strokeStyle = 'rgba(220,230,255,0.55)';
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    ctx.ellipse(px, py, 4 * s, 11 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
  });

  // inlane chevrons pointing at the flippers
  for (const [x, flip] of [[75, 1], [425, -1]]) {
    for (let k = 0; k < 3; k += 1) {
      const [px, py] = P(x - flip * 4, 236 - k * 14);
      ctx.strokeStyle = hexA(C.primary, 0.25 + k * 0.15);
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(px - 8 * s, py - 4 * s);
      ctx.lineTo(px, py + 3 * s);
      ctx.lineTo(px + 8 * s, py - 4 * s);
      ctx.stroke();
    }
  }

  // ---- baked soft shadows ---------------------------------------------
  bakeShadows(ctx, table, s, H);

  return cv;
}

function bakeShadows(ctx, table, s, H) {
  const OFF = 20000;
  const P = (x, y) => [x * s - OFF, (H - y) * s];
  const shadow = (h, alpha, draw) => {
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${alpha})`;
    ctx.shadowBlur = (4 + h * 0.35) * s;
    ctx.shadowOffsetX = OFF + h * 0.22 * s;
    ctx.shadowOffsetY = h * 0.32 * s;
    ctx.fillStyle = '#000';
    ctx.strokeStyle = '#000';
    draw();
    ctx.restore();
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const w of table.walls) {
    const h = w.kind === 'outer' ? 40 : 26;
    shadow(h, 0.75, () => {
      ctx.lineWidth = (w.r * 2 + 2) * s;
      ctx.beginPath();
      w.pts.forEach((p, i) => (i ? ctx.lineTo(...P(...p)) : ctx.moveTo(...P(...p))));
      ctx.stroke();
    });
  }
  for (const p of table.posts) shadow(22, 0.7, () => { ctx.beginPath(); ctx.arc(...P(p.x, p.y), (p.r + 1) * s, 0, 7); ctx.fill(); });
  for (const b of table.bumpers) shadow(42, 0.75, () => { ctx.beginPath(); ctx.arc(...P(b.x, b.y), (b.r + 6) * s, 0, 7); ctx.fill(); });
  for (const sl of table.slings) {
    shadow(34, 0.7, () => {
      ctx.beginPath();
      sl.tri.forEach((p, i) => (i ? ctx.lineTo(...P(...p)) : ctx.moveTo(...P(...p))));
      ctx.closePath();
      ctx.fill();
    });
  }
  // elevated ramps cast long, soft shadows
  for (const r of [...table.ramps, ...table.rails]) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = 16 * s;
    ctx.shadowOffsetX = OFF;
    ctx.lineWidth = 30 * s;
    ctx.strokeStyle = '#000';
    ctx.beginPath();
    for (let d = 0; d <= r.path.length; d += 8) {
      const q = samplePath(r.path, d);
      const pt = [(q.x + q.z * 0.22) * s - OFF, (H - q.y + q.z * 0.32) * s];
      if (d === 0) ctx.moveTo(...pt); else ctx.lineTo(...pt);
    }
    ctx.stroke();
    ctx.restore();
  }
  // vault block
  if (table.ramps.length) shadow(50, 0.6, () => { ctx.beginPath(); ctx.arc(...P(250, 700), 52 * s, 0, 7); ctx.fill(); });
}

function paintLogo(ctx, theme, cx, cy, s) {
  const C = theme.colors;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const words = theme.short.split(' ');
  const top = words.length > 1 ? words.slice(0, -1).join(' ') : '';
  const main = words[words.length - 1];
  // backing plate
  const pw = 150 * s, ph = 78 * s;
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  roundRect(ctx, -pw / 2, -ph / 2, pw, ph, 14 * s);
  ctx.fill();
  ctx.lineWidth = 1.5 * s;
  ctx.strokeStyle = hexA(C.primary, 0.55);
  ctx.stroke();
  if (theme.id === 'cyber') {
    ctx.font = `italic 900 ${13 * s}px ${FONT}`;
    ctx.fillStyle = C.secondary;
    spacedText(ctx, top, 0, -18 * s, 5 * s);
    const gr = ctx.createLinearGradient(0, -6 * s, 0, 24 * s);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.5, C.primary);
    gr.addColorStop(1, '#0e7490');
    ctx.font = `italic 900 ${30 * s}px ${FONT}`;
    ctx.fillStyle = gr;
    ctx.shadowColor = C.primary;
    ctx.shadowBlur = 10 * s;
    spacedText(ctx, main, 0, 8 * s, 3 * s);
    ctx.shadowBlur = 0;
    ctx.font = `800 ${7 * s}px ${FONT}`;
    ctx.fillStyle = hexA(C.secondary, 0.9);
    spacedText(ctx, '2099', 0, 29 * s, 6 * s);
  } else if (theme.id === 'pirate') {
    ctx.font = `italic 700 ${14 * s}px Georgia, 'Times New Roman', serif`;
    ctx.fillStyle = C.secondary;
    spacedText(ctx, top, 0, -19 * s, 3 * s);
    const gr = ctx.createLinearGradient(0, -8 * s, 0, 24 * s);
    gr.addColorStop(0, '#fff7d6');
    gr.addColorStop(0.5, C.gold);
    gr.addColorStop(1, '#92400e');
    ctx.font = `900 ${30 * s}px Georgia, 'Times New Roman', serif`;
    ctx.fillStyle = gr;
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 6 * s;
    spacedText(ctx, main, 0, 8 * s, 4 * s);
    ctx.shadowBlur = 0;
    ctx.font = `italic 600 ${7 * s}px Georgia, serif`;
    ctx.fillStyle = hexA(C.primary, 0.9);
    spacedText(ctx, 'THE CURSED GALLEON', 0, 29 * s, 2 * s);
  } else {
    ctx.font = `800 ${12 * s}px ${FONT}`;
    ctx.fillStyle = C.secondary;
    spacedText(ctx, top, 0, -19 * s, 6 * s);
    const gr = ctx.createLinearGradient(0, -8 * s, 0, 24 * s);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.6, '#d9f99d');
    gr.addColorStop(1, C.primary);
    ctx.font = `900 ${28 * s}px Georgia, 'Times New Roman', serif`;
    ctx.fillStyle = gr;
    spacedText(ctx, main, 0, 8 * s, 4 * s);
    ctx.font = `800 ${7 * s}px ${FONT}`;
    ctx.fillStyle = hexA(C.accent, 0.95);
    spacedText(ctx, 'EST. 1962 · ALPINE', 0, 29 * s, 2.5 * s);
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------------------------------------------------------------- themes
function paintCyber(ctx, s, W, H, C, rnd) {
  const w = W * s, h = H * s;
  // synthwave sun behind the bumpers
  const sx = 0.62 * w, sy = 0.2 * h, sr = 120 * s;
  const sg = ctx.createLinearGradient(0, sy - sr, 0, sy + sr);
  sg.addColorStop(0, 'rgba(251,191,36,0.20)');
  sg.addColorStop(1, 'rgba(232,121,249,0.10)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.fieldB;
  for (let i = 0; i < 7; i += 1) {
    const yy = sy + i * 14 * s;
    ctx.fillRect(sx - sr, yy, sr * 2, (2 + i * 1.3) * s);
  }
  // skyline
  ctx.fillStyle = 'rgba(8,6,26,0.9)';
  let x = 0;
  const base = 0.3 * h;
  while (x < w) {
    const bw = (18 + rnd() * 30) * s;
    const bh = (40 + rnd() * 120) * s;
    ctx.fillRect(x, base - bh, bw - 2 * s, bh);
    for (let wy = base - bh + 6 * s; wy < base - 4 * s; wy += 7 * s) {
      for (let wx = x + 3 * s; wx < x + bw - 6 * s; wx += 6 * s) {
        if (rnd() < 0.18) {
          ctx.fillStyle = rnd() < 0.5 ? hexA(C.primary, 0.5) : hexA(C.secondary, 0.45);
          ctx.fillRect(wx, wy, 2.2 * s, 2.6 * s);
          ctx.fillStyle = 'rgba(8,6,26,0.9)';
        }
      }
    }
    x += bw;
  }
  // neon horizon
  ctx.strokeStyle = hexA(C.secondary, 0.7);
  ctx.lineWidth = 2 * s;
  ctx.beginPath(); ctx.moveTo(0, base); ctx.lineTo(w, base); ctx.stroke();
  // perspective grid floor
  const vx = w / 2, vy = base;
  ctx.strokeStyle = hexA(C.primary, 0.16);
  ctx.lineWidth = 1.3 * s;
  for (let i = -14; i <= 14; i += 1) {
    ctx.beginPath();
    ctx.moveTo(vx + i * 4 * s, vy);
    ctx.lineTo(vx + i * 70 * s, h);
    ctx.stroke();
  }
  for (let k = 1; k < 26; k += 1) {
    const t = Math.pow(k / 26, 1.9);
    const yy = vy + (h - vy) * t;
    ctx.globalAlpha = 0.35 + t * 0.65;
    ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(w, yy); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // circuit traces in the upper field
  ctx.lineWidth = 1.2 * s;
  for (let n = 0; n < 34; n += 1) {
    let px = rnd() * w, py = rnd() * base * 0.95;
    ctx.strokeStyle = hexA(rnd() < 0.5 ? C.primary : C.secondary, 0.18);
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let k = 0; k < 4; k += 1) {
      const len = (20 + rnd() * 50) * s;
      const dir = Math.floor(rnd() * 4);
      if (dir === 0) px += len; else if (dir === 1) px -= len;
      else if (dir === 2) { px += len * 0.7; py += len * 0.7; } else { py += len; }
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.fillStyle = hexA(C.primary, 0.35);
    ctx.beginPath(); ctx.arc(px, py, 2.2 * s, 0, 7); ctx.fill();
  }
}

function paintPirate(ctx, s, W, H, C, rnd) {
  const w = W * s, h = H * s;
  // sea swells
  for (let row = 0; row < 70; row += 1) {
    const y = row * 16 * s;
    ctx.strokeStyle = `rgba(45,212,191,${0.05 + 0.05 * Math.sin(row * 0.7)})`;
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 6 * s) {
      const yy = y + Math.sin(x / (34 * s) + row) * 4 * s;
      if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  // compass rose behind the logo
  const cx = 250 * s, cy = (H - 250) * s;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = hexA(C.gold, 0.28);
  ctx.lineWidth = 1.5 * s;
  for (const r of [118, 104, 60]) { ctx.beginPath(); ctx.arc(0, 0, r * s, 0, 7); ctx.stroke(); }
  for (let i = 0; i < 32; i += 1) {
    const a = (i / 32) * Math.PI * 2;
    const r0 = (i % 4 === 0 ? 92 : 104) * s;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * 118 * s, Math.sin(a) * 118 * s); ctx.stroke();
  }
  ctx.fillStyle = hexA(C.gold, 0.12);
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    const len = (i % 2 ? 70 : 112) * s;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a - 0.14) * 20 * s, Math.sin(a - 0.14) * 20 * s);
    ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.lineTo(Math.cos(a + 0.14) * 20 * s, Math.sin(a + 0.14) * 20 * s);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // treasure-map dotted route to the vault with an X
  ctx.setLineDash([5 * s, 7 * s]);
  ctx.strokeStyle = hexA(C.accent, 0.45);
  ctx.lineWidth = 2.2 * s;
  ctx.beginPath();
  ctx.moveTo(120 * s, (H - 330) * s);
  ctx.bezierCurveTo(60 * s, (H - 480) * s, 300 * s, (H - 520) * s, 250 * s, (H - 640) * s);
  ctx.stroke();
  ctx.setLineDash([]);
  // islands
  for (let n = 0; n < 5; n += 1) {
    const ix = (80 + rnd() * 380) * s, iy = (H - 760 - rnd() * 220) * s;
    ctx.fillStyle = 'rgba(253,230,138,0.10)';
    ctx.beginPath();
    ctx.ellipse(ix, iy, (18 + rnd() * 26) * s, (9 + rnd() * 12) * s, rnd() * 3, 0, 7);
    ctx.fill();
  }
}

function paintLodge(ctx, s, W, H, C, rnd) {
  const w = W * s, h = H * s;
  // night sky with aurora in the upper field
  const sky = ctx.createLinearGradient(0, 0, 0, 0.45 * h);
  sky.addColorStop(0, '#071224');
  sky.addColorStop(1, 'rgba(7,18,36,0)');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, 0.45 * h);
  for (let k = 0; k < 3; k += 1) {
    ctx.strokeStyle = k === 1 ? 'rgba(56,189,248,0.16)' : 'rgba(74,222,128,0.16)';
    ctx.lineWidth = (26 - k * 6) * s;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8 * s) {
      const y = (110 + k * 40) * s + Math.sin(x / (60 * s) + k) * 26 * s;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let n = 0; n < 160; n += 1) {
    ctx.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.5})`;
    ctx.fillRect(rnd() * w, rnd() * 0.32 * h, 1.4 * s, 1.4 * s);
  }
  // mountains
  const mBase = 0.36 * h;
  ctx.fillStyle = '#0b1f17';
  ctx.beginPath();
  ctx.moveTo(0, mBase);
  const peaks = [[0, 0.3], [0.15, 0.22], [0.3, 0.3], [0.5, 0.17], [0.7, 0.29], [0.85, 0.21], [1, 0.31]];
  for (const [px, py] of peaks) ctx.lineTo(px * w, py * h);
  ctx.lineTo(w, mBase);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(241,245,249,0.55)';
  for (let i = 1; i < peaks.length - 1; i += 1) {
    const [px, py] = peaks[i];
    if (py > 0.25) continue;
    ctx.beginPath();
    ctx.moveTo(px * w, py * h);
    ctx.lineTo(px * w + 22 * s, py * h + 26 * s);
    ctx.lineTo(px * w + 6 * s, py * h + 20 * s);
    ctx.lineTo(px * w - 8 * s, py * h + 28 * s);
    ctx.lineTo(px * w - 22 * s, py * h + 24 * s);
    ctx.closePath();
    ctx.fill();
  }
  // pine forest silhouettes
  for (let n = 0; n < 46; n += 1) {
    const tx = rnd() * w, ty = mBase + rnd() * 60 * s;
    const th = (26 + rnd() * 34) * s;
    ctx.fillStyle = `rgba(6,${30 + Math.floor(rnd() * 20)},20,0.95)`;
    ctx.beginPath();
    ctx.moveTo(tx, ty - th);
    ctx.lineTo(tx + th * 0.33, ty);
    ctx.lineTo(tx - th * 0.33, ty);
    ctx.closePath();
    ctx.fill();
  }
  // plank floor in the lower field
  const top = mBase + 50 * s;
  for (let x = 0; x < w; x += 34 * s) {
    ctx.fillStyle = `rgba(${40 + rnd() * 20},${24 + rnd() * 10},${12},0.16)`;
    ctx.fillRect(x, top, 33 * s, h - top);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1 * s;
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, h); ctx.stroke();
    for (let k = 0; k < 6; k += 1) {
      const gy = top + rnd() * (h - top);
      ctx.strokeStyle = 'rgba(255,220,170,0.04)';
      ctx.beginPath(); ctx.moveTo(x + 4 * s, gy); ctx.quadraticCurveTo(x + 16 * s, gy + 10 * s, x + 30 * s, gy); ctx.stroke();
    }
  }
  // snowflakes
  for (let n = 0; n < 40; n += 1) {
    const fx = rnd() * w, fy = top + rnd() * (h - top);
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1 * s;
    for (let k = 0; k < 3; k += 1) {
      const a = (k * Math.PI) / 3;
      const r = (4 + rnd() * 4) * s;
      ctx.beginPath(); ctx.moveTo(fx - Math.cos(a) * r, fy - Math.sin(a) * r); ctx.lineTo(fx + Math.cos(a) * r, fy + Math.sin(a) * r); ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- misc textures
/** Artwork for a LEVEL UP bonus wing (Cyber Grid). */
export function paintWing(table, theme, width = 512) {
  const W = table.W, H = table.H;
  const s = width / W;
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = Math.round(H * s);
  const ctx = cv.getContext('2d');
  const C = theme.colors;
  const P = (x, y) => [x * s, (H - y) * s];
  const rnd = rand(91 + table.wing * 17);
  const g = ctx.createLinearGradient(0, 0, 0, cv.height);
  g.addColorStop(0, '#1a0b3d');
  g.addColorStop(0.6, C.fieldA);
  g.addColorStop(1, '#0d0626');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.save();
  paintCyber(ctx, s, W, H, C, rnd);
  ctx.restore();
  const accent = table.wing === 0 ? C.primary : C.secondary;
  // hex "data cells" around the bumpers
  ctx.strokeStyle = hexA(accent, 0.22);
  ctx.lineWidth = 1.4 * s;
  for (let row = 0; row < 7; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const x = 30 + col * 46 + (row % 2) * 23, y = 450 + row * 40;
      ctx.beginPath();
      for (let k = 0; k < 6; k += 1) {
        const a = Math.PI / 6 + (k * Math.PI) / 3;
        const [px, py] = P(x + Math.cos(a) * 22, y + Math.sin(a) * 22);
        if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  // giant 3X mark
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${120 * s}px ${FONT}`;
  ctx.fillStyle = hexA(accent, 0.16);
  ctx.fillText('3X', ...P(190, 290));
  ctx.lineWidth = 2.2 * s;
  ctx.strokeStyle = hexA(accent, 0.75);
  ctx.strokeText('3X', ...P(190, 290));
  ctx.font = `800 ${15 * s}px ${FONT}`;
  ctx.fillStyle = hexA('#ffffff', 0.85);
  spacedText(ctx, table.wing === 0 ? 'SECTOR WEST' : 'SECTOR EAST', ...P(190, 448), 4 * s);
  ctx.font = `700 ${10 * s}px ${FONT}`;
  ctx.fillStyle = hexA(C.gold, 0.9);
  spacedText(ctx, 'GRID BANK', ...P(190, 352), 3 * s);
  // chevrons into the flippers
  ctx.fillStyle = hexA(accent, 0.55);
  for (const [x, y, d] of [[60, 180, 1], [320, 180, -1]]) {
    for (let k = 0; k < 3; k += 1) {
      ctx.beginPath();
      const [ax, ay] = P(x + d * k * 10, y - k * 10);
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + d * 8 * s, ay + 8 * s);
      ctx.lineTo(ax + d * 4 * s, ay + 8 * s);
      ctx.lineTo(ax - d * 4 * s, ay);
      ctx.closePath();
      ctx.fill();
    }
  }
  // drain well
  const dg = ctx.createLinearGradient(0, P(0, 90)[1], 0, cv.height);
  dg.addColorStop(0, 'rgba(0,0,0,0)');
  dg.addColorStop(1, 'rgba(0,0,0,0.85)');
  ctx.fillStyle = dg;
  ctx.fillRect(0, P(0, 90)[1], cv.width, cv.height);
  bakeShadows(ctx, table, s, H);
  return cv;
}

/** Plank deck of the enemy ship (Pirate's Cove BROADSIDE). Canvas covers table y in [y0, y1]. */
export function paintDeck(table, theme, width = 512, y0 = -40, y1 = 600) {
  const W = table.W, H = y1 - y0;
  const s = width / W;
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = Math.round(H * s);
  const ctx = cv.getContext('2d');
  const C = theme.colors;
  const P = (x, y) => [x * s, (y1 - y) * s];
  const rnd = rand(404);
  ctx.fillStyle = '#3a2412';
  ctx.fillRect(0, 0, cv.width, cv.height);
  // planks run up the deck, with staggered butt joints and tarred seams
  const pw = 26;
  for (let x = 0; x < W; x += pw) {
    const tone = 92 + rnd() * 34;
    ctx.fillStyle = `rgb(${tone + 36},${tone * 0.66},${tone * 0.36})`;
    ctx.fillRect(x * s, 0, pw * s, cv.height);
    for (let k = 0; k < 14; k += 1) {
      ctx.strokeStyle = `rgba(255,220,170,${0.04 + rnd() * 0.05})`;
      ctx.lineWidth = 1 * s;
      const gx = (x + 3 + rnd() * (pw - 6)) * s;
      ctx.beginPath(); ctx.moveTo(gx, rnd() * cv.height); ctx.lineTo(gx + (rnd() - 0.5) * 4 * s, rnd() * cv.height); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(10,6,2,0.85)';
    ctx.fillRect(x * s, 0, 1.6 * s, cv.height);
    for (let yy = ((x / pw) % 3) * 70; yy < H; yy += 210) {
      ctx.fillRect(x * s, yy * s, pw * s, 1.4 * s);
      ctx.fillStyle = 'rgba(20,20,20,0.7)';
      for (const dx of [5, pw - 5]) { ctx.beginPath(); ctx.arc((x + dx) * s, (yy + 5) * s, 1.3 * s, 0, 7); ctx.fill(); }
      ctx.fillStyle = 'rgba(10,6,2,0.85)';
    }
  }
  // weathering
  for (let n = 0; n < 40; n += 1) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.08})`;
    ctx.beginPath();
    ctx.ellipse(rnd() * cv.width, rnd() * cv.height, (10 + rnd() * 40) * s, (6 + rnd() * 20) * s, rnd() * 3, 0, 7);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // skull & crossbones roundel on the enemy deck
  const [cx, cy] = P(W / 2, 300);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = hexA(C.accent, 0.5);
  ctx.lineWidth = 3 * s;
  ctx.beginPath(); ctx.arc(0, 0, 62 * s, 0, 7); ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.arc(0, 0, 60 * s, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(241,245,249,0.55)';
  ctx.lineWidth = 7 * s;
  ctx.lineCap = 'round';
  for (const a of [0.7, -0.7]) {
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * -40 * s, Math.sin(a) * -40 * s); ctx.lineTo(Math.cos(a) * 40 * s, Math.sin(a) * 40 * s); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(241,245,249,0.6)';
  ctx.beginPath(); ctx.arc(0, -6 * s, 20 * s, 0, 7); ctx.fill();
  ctx.fillRect(-11 * s, 8 * s, 22 * s, 12 * s);
  ctx.fillStyle = 'rgba(30,15,5,0.9)';
  for (const dx of [-7, 7]) { ctx.beginPath(); ctx.arc(dx * s, -6 * s, 5 * s, 0, 7); ctx.fill(); }
  ctx.restore();
  ctx.font = `900 ${17 * s}px ${FONT}`;
  ctx.fillStyle = hexA(C.gold, 0.9);
  spacedText(ctx, 'SINK HER', ...P(W / 2, 220), 5 * s);
  ctx.font = `700 ${10 * s}px ${FONT}`;
  ctx.fillStyle = hexA('#ffffff', 0.7);
  spacedText(ctx, '5 HITS · PLUNDER UP', ...P(W / 2, 198), 3 * s);
  // cannon-port markings by the side targets
  ctx.fillStyle = hexA(C.secondary, 0.5);
  for (const x of [34, W - 34]) {
    ctx.beginPath(); ctx.arc(...P(x, 340), 12 * s, 0, 7); ctx.fill();
  }
  // rope coils near the flippers
  ctx.strokeStyle = 'rgba(214,180,120,0.5)';
  ctx.lineWidth = 2.2 * s;
  for (const [x, y] of [[44, 120], [W - 44, 120]]) {
    for (let r = 4; r < 22; r += 4.5) { ctx.beginPath(); ctx.arc(...P(x, y), r * s, 0, 7); ctx.stroke(); }
  }
  // drain: the deck edge falls away to the sea
  const dg = ctx.createLinearGradient(0, P(0, 70)[1], 0, cv.height);
  dg.addColorStop(0, 'rgba(0,0,0,0)');
  dg.addColorStop(1, 'rgba(0,20,24,0.9)');
  ctx.fillStyle = dg;
  ctx.fillRect(0, P(0, 70)[1], cv.width, cv.height);
  bakeShadows(ctx, table, s, y1);
  return cv;
}

/** One snowfield tier of the mountain (Evergreen Lodge SUMMIT). Canvas covers table y in [y0, y1]. */
export function paintSummitTier(table, theme, k, width = 512, y0 = 0, y1 = 490) {
  const W = table.W, H = y1 - y0;
  const s = width / W;
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = Math.round(H * s);
  const ctx = cv.getContext('2d');
  const C = theme.colors;
  const P = (x, y) => [x * s, (y1 - y) * s];
  const rnd = rand(77 + k * 13);
  // packed snow, bluer and colder the higher you climb
  const g = ctx.createLinearGradient(0, 0, 0, cv.height);
  const top = ['#8fa5be', '#8399b7', '#768db0'][k], bot = ['#687d96', '#5e7290', '#536787'][k];
  g.addColorStop(0, top);
  g.addColorStop(1, bot);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, cv.width, cv.height);
  // groomer corduroy
  for (let y = 0; y < cv.height; y += 5 * s) {
    ctx.fillStyle = `rgba(255,255,255,${0.04 + 0.03 * Math.sin(y)})`;
    ctx.fillRect(0, y, cv.width, 1.5 * s);
  }
  // ski tracks
  ctx.strokeStyle = 'rgba(70,90,120,0.22)';
  ctx.lineWidth = 1.4 * s;
  for (let n = 0; n < 6; n += 1) {
    let x = 60 + rnd() * (W - 120);
    const ph = rnd() * 6;
    for (const dx of [0, 7]) {
      ctx.beginPath();
      for (let y = y1; y >= y0; y -= 8) {
        const xx = x + dx + Math.sin(y / 46 + ph) * 34;
        const [px, py] = P(xx, y);
        if (y === y1) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    x += 1;
  }
  // rocks poking through at the edges
  for (let n = 0; n < 14; n += 1) {
    const side = n % 2 ? W - 20 - rnd() * 30 : 20 + rnd() * 30;
    ctx.fillStyle = `rgba(40,48,60,${0.35 + rnd() * 0.3})`;
    ctx.beginPath();
    ctx.ellipse(...P(side, y0 + rnd() * H), (6 + rnd() * 12) * s, (4 + rnd() * 7) * s, rnd() * 3, 0, 7);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const names = ['BASE CAMP', 'THE RIDGE', 'SUMMIT'];
  const alt = ['1,000 M', '2,000 M', '3,000 M'];
  ctx.font = `900 ${20 * s}px ${FONT}`;
  ctx.fillStyle = 'rgba(240,246,255,0.8)';
  spacedText(ctx, names[k], ...P(W / 2, y0 + 270), 6 * s);
  ctx.font = `800 ${11 * s}px ${FONT}`;
  ctx.fillStyle = hexA(C.primary, 0.9);
  spacedText(ctx, `${alt[k]}  ·  ${k + 2}X SCORING`, ...P(W / 2, y0 + 245), 3 * s);
  // trail-difficulty markers
  const mark = (x, y, kind) => {
    const [px, py] = P(x, y);
    ctx.fillStyle = kind === 0 ? '#16a34a' : kind === 1 ? '#2563eb' : '#0b0b0b';
    ctx.beginPath();
    if (kind === 0) ctx.arc(px, py, 9 * s, 0, 7);
    else if (kind === 1) ctx.rect(px - 8 * s, py - 8 * s, 16 * s, 16 * s);
    else { ctx.moveTo(px, py - 11 * s); ctx.lineTo(px + 10 * s, py); ctx.lineTo(px, py + 11 * s); ctx.lineTo(px - 10 * s, py); }
    ctx.fill();
  };
  mark(W / 2 - 92, y0 + 270, k);
  mark(W / 2 + 92, y0 + 270, k);
  // chairlift / summit label around the scoop
  const h = table.holes[0];
  if (h) {
    ctx.strokeStyle = hexA(k === 2 ? C.gold : C.accent, 0.85);
    ctx.lineWidth = 3 * s;
    ctx.setLineDash([6 * s, 5 * s]);
    ctx.beginPath(); ctx.arc(...P(h.x, h.y), 34 * s, 0, 7); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `800 ${10 * s}px ${FONT}`;
    ctx.fillStyle = 'rgba(240,246,255,0.9)';
    spacedText(ctx, k === 2 ? 'SUMMIT' : 'CHAIRLIFT', ...P(h.x, h.y - 48), 2.5 * s);
  }
  // drain shadow on the bottom tier; snow cornice under the ledges above
  if (k === 0) {
    const dg = ctx.createLinearGradient(0, P(0, 80)[1], 0, cv.height);
    dg.addColorStop(0, 'rgba(0,0,0,0)');
    dg.addColorStop(1, 'rgba(5,15,30,0.8)');
    ctx.fillStyle = dg;
    ctx.fillRect(0, P(0, 80)[1], cv.width, cv.height);
  }
  bakeShadows(ctx, table, s, y1);
  return cv;
}

export function radialTexture(size = 128, stops = [[0, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return cv;
}

export function paintBackboard(theme, width = 1024, height = 300) {
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const ctx = cv.getContext('2d');
  const C = theme.colors;
  const g = ctx.createLinearGradient(0, 0, 0, height);
  g.addColorStop(0, '#000');
  g.addColorStop(1, C.fieldB);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  const rnd = rand(31);
  for (let i = 0; i < 60; i += 1) {
    ctx.fillStyle = hexA(rnd() < 0.5 ? C.primary : C.secondary, 0.08 + rnd() * 0.12);
    const x = rnd() * width, y = rnd() * height, r = 2 + rnd() * 30;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const serif = theme.id !== 'cyber';
  let fs = height * 0.34;
  const setFont = () => { ctx.font = `${theme.id === 'cyber' ? 'italic ' : ''}900 ${fs}px ${serif ? "Georgia, 'Times New Roman', serif" : FONT}`; };
  setFont();
  // shrink long names so they sit inside the frame
  while (fs > 20 && ctx.measureText(theme.short).width + theme.short.length * height * 0.03 > width * 0.84) { fs -= 2; setFont(); }
  const gr = ctx.createLinearGradient(0, height * 0.25, 0, height * 0.75);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.5, C.primary);
  gr.addColorStop(1, C.secondary);
  ctx.fillStyle = gr;
  ctx.shadowColor = C.primary;
  ctx.shadowBlur = 24;
  spacedText(ctx, theme.short, width / 2, height * 0.5, height * 0.03);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = hexA(C.secondary, 0.9);
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, width - 20, height - 20);
  return cv;
}
