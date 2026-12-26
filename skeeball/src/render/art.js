// Canvas artwork: lane, target board, sky, signs and the bowler's shirt. Drawn once, used as textures.

import { BOARD, CUPS, FENCES, HOLES, GUARDS, fencePoints } from '../engine/alley.js';
import { spacedText } from '../../../pinball/src/render/art.js';

export const SIGN_FONT = 'Rockwell, "Rockwell Nova", "Roboto Slab", "Bookman Old Style", Georgia, serif';

function rand(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

/** Maple planks with bowling-style arrows. The top of the picture is the far end. */
export function paintLane(theme, w = 512, h = 2048) {
  const [c, g] = canvas(w, h);
  const r = rand(77);
  const planks = 12, pw = w / planks;
  for (let i = 0; i < planks; i += 1) {
    let y = -r() * 600;
    while (y < h) {
      const len = 500 + r() * 500;
      const l = 48 + r() * 11;
      g.fillStyle = `hsl(${27 + r() * 6} ${54 + r() * 10}% ${l}%)`;
      g.fillRect(i * pw, y, pw, len);
      g.globalAlpha = 0.16;
      for (let k = 0; k < 9; k += 1) { // grain
        g.strokeStyle = r() > 0.5 ? '#5a2c0c' : '#ffdca0';
        g.lineWidth = 0.6 + r() * 1.4;
        const x = i * pw + r() * pw;
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(x + (r() - 0.5) * 12, y + len * 0.3, x + (r() - 0.5) * 12, y + len * 0.7, x + (r() - 0.5) * 6, y + len);
        g.stroke();
      }
      g.globalAlpha = 0.5;
      g.fillStyle = '#4a240c';
      g.fillRect(i * pw, y + len - 2, pw, 2);
      g.globalAlpha = 1;
      y += len;
    }
    g.fillStyle = 'rgba(60, 26, 8, 0.5)';
    g.fillRect(i * pw - 0.8, 0, 1.6, h);
  }
  // inlaid arrows and foul line
  const arrow = (x, y, s, color) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x, y - s);
    g.lineTo(x + s * 0.55, y + s * 0.7);
    g.lineTo(x, y + s * 0.3);
    g.lineTo(x - s * 0.55, y + s * 0.7);
    g.closePath();
    g.fill();
  };
  for (let i = -2; i <= 2; i += 1) arrow(w / 2 + i * w * 0.17, h * 0.42 + Math.abs(i) * 70, 34, i ? theme.colors.secondary : theme.colors.accent);
  g.fillStyle = theme.colors.accent;
  g.fillRect(0, h * 0.915, w, 9);
  for (let i = -3; i <= 3; i += 1) {
    g.beginPath();
    g.arc(w / 2 + i * w * 0.12, h * 0.86, 5, 0, Math.PI * 2);
    g.fill();
  }
  // darker toward the edges, where the rails shade it
  const e = g.createLinearGradient(0, 0, w, 0);
  e.addColorStop(0, 'rgba(40, 12, 10, 0.55)');
  e.addColorStop(0.12, 'rgba(40, 12, 10, 0)');
  e.addColorStop(0.88, 'rgba(40, 12, 10, 0)');
  e.addColorStop(1, 'rgba(40, 12, 10, 0.55)');
  g.fillStyle = e;
  g.fillRect(0, 0, w, h);
  return c;
}

/** The target board, in board coordinates (u across, v up). */
export function paintBoard(theme, w = 1024) {
  const s = w / (BOARD.half * 2), h = Math.round(BOARD.top * s);
  const [c, g] = canvas(w, h);
  const X = (u) => (u + BOARD.half) * s, Y = (v) => h - v * s;
  const C = theme.colors;

  const bg = g.createLinearGradient(0, h, 0, 0);
  bg.addColorStop(0, '#5a2350');
  bg.addColorStop(0.55, '#7e2c55');
  bg.addColorStop(1, '#3a1c52');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // sun rays from the 50
  g.save();
  g.translate(X(0), Y(CUPS[2].v));
  for (let i = 0; i < 28; i += 2) {
    const a = (i / 28) * Math.PI * 2;
    g.fillStyle = 'rgba(255, 190, 110, 0.13)';
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, w, a, a + Math.PI / 14);
    g.closePath();
    g.fill();
  }
  g.restore();
  // the troughs between the fences
  const trough = (f, color) => {
    g.beginPath();
    fencePoints(f).forEach(([u, v], i) => (i ? g.lineTo(X(u), Y(v)) : g.moveTo(X(u), Y(v))));
    g.closePath();
    g.fillStyle = color;
    g.fill();
  };
  trough(FENCES[1], '#e8d2a6');
  trough(FENCES[0], '#2a9d92');
  // shadows where the walls meet the board
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(30, 8, 30, 0.38)';
  g.lineWidth = 26 * s;
  for (const f of FENCES) {
    g.beginPath();
    fencePoints(f).forEach(([u, v], i) => (i ? g.lineTo(X(u) + 5 * s, Y(v) + 8 * s) : g.moveTo(X(u) + 5 * s, Y(v) + 8 * s)));
    g.stroke();
  }
  for (const k of CUPS) {
    g.beginPath();
    g.arc(X(k.u) + 5 * s, Y(k.v) + 9 * s, k.r * s, 0, Math.PI * 2);
    g.stroke();
  }
  for (const [a, b] of GUARDS) {
    g.beginPath();
    g.moveTo(X(a[0]), Y(a[1]) + 8 * s);
    g.lineTo(X(b[0]), Y(b[1]) + 8 * s);
    g.stroke();
  }
  // holes, each with its value glowing down inside
  for (const k of HOLES) {
    const x = X(k.u), y = Y(k.v), r = k.r * s;
    const d = g.createRadialGradient(x, y, r * 0.1, x, y, r);
    d.addColorStop(0, '#1d0f26');
    d.addColorStop(0.8, '#0d0612');
    d.addColorStop(1, '#000');
    g.fillStyle = d;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // value lettering beside the two drains, where a ball never hides it
  const label = (text, u, v, size, color, rot = 0) => {
    g.save();
    g.translate(X(u), Y(v));
    g.rotate(rot);
    g.font = `900 ${size * s}px ${SIGN_FONT}`;
    g.lineWidth = size * s * 0.16;
    g.strokeStyle = 'rgba(30, 8, 30, 0.75)';
    g.strokeText(text, 0, 0);
    g.fillStyle = color;
    g.fillText(text, 0, 0);
    g.restore();
  };
  for (const side of [-1, 1]) {
    const r20 = (FENCES[0].r + CUPS[0].r) / 2 + 2, r10 = (FENCES[1].r + FENCES[0].r) / 2;
    const a = 0.98; // how far round from the bottom the numbers sit
    label('20', side * Math.sin(a) * r20, 400 - Math.cos(a) * r20, 50, '#e9fffb', -side * a * 0.8);
    label('10', side * Math.sin(a) * r10, 400 - Math.cos(a) * r10, 54, '#8a3a2a', -side * a * 0.8);
  }
  // stars in the empty top corners
  g.fillStyle = C.gold;
  for (const [u, v, r] of [[-140, 760, 15], [140, 760, 15], [-105, 850, 10], [105, 850, 10], [0, 845, 19], [-300, 610, 13], [300, 610, 13], [-296, 230, 11], [296, 230, 11]]) {
    g.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const a = (i * Math.PI) / 5 - Math.PI / 2, q = (i % 2 ? 0.45 : 1) * r * s;
      g.lineTo(X(u) + Math.cos(a) * q, Y(v) + Math.sin(a) * q);
    }
    g.fill();
  }
  return c;
}

/** The number inside a hole: a lit sign at the bottom of the cup. */
export function paintNumber(text, color, size = 128) {
  const [c, g] = canvas(size, size);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${size * (text.length > 2 ? 0.46 : 0.62)}px ${SIGN_FONT}`;
  g.fillStyle = color;
  g.fillText(text, size / 2, size * 0.54);
  return c;
}

export function paintPlanks(size = 512) {
  const [c, g] = canvas(size, size);
  const r = rand(311);
  const n = 8, ph = size / n;
  for (let i = 0; i < n; i += 1) {
    g.fillStyle = `hsl(${18 + r() * 8} ${20 + r() * 8}% ${23 + r() * 7}%)`;
    g.fillRect(0, i * ph, size, ph);
    g.globalAlpha = 0.18;
    for (let k = 0; k < 10; k += 1) {
      g.strokeStyle = r() > 0.6 ? '#c79a78' : '#140a0c';
      g.lineWidth = 0.7 + r();
      const y = i * ph + r() * ph;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(size * 0.3, y + (r() - 0.5) * 8, size * 0.7, y + (r() - 0.5) * 8, size, y);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.fillStyle = '#0c0509';
    g.fillRect(0, i * ph, size, 3);
    g.fillStyle = 'rgba(0, 0, 0, 0.6)';
    for (const x of [size * 0.06, size * 0.56]) { g.beginPath(); g.arc(x, (i + 0.3) * ph, 2.4, 0, 7); g.arc(x, (i + 0.75) * ph, 2.4, 0, 7); g.fill(); }
  }
  return c;
}

/** Sunset over the sea, with the far end of the pier in silhouette. */
export function paintSky(w = 1024, h = 512) {
  const [c, g] = canvas(w, h);
  const r = rand(9001);
  const horizon = h * 0.8;
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#170f33');
  sky.addColorStop(0.35, '#3b1d56');
  sky.addColorStop(0.62, '#8a2f62');
  sky.addColorStop(0.84, '#e2624f');
  sky.addColorStop(1, '#ffb267');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, horizon);
  for (let i = 0; i < 130; i += 1) {
    g.fillStyle = `rgba(255, 240, 220, ${0.2 + r() * 0.6})`;
    const q = 0.5 + r() * 1;
    g.fillRect(r() * w, Math.pow(r(), 1.8) * horizon * 0.6, q, q);
  }
  const sx = w * 0.62;
  const sun = g.createRadialGradient(sx, horizon, 0, sx, horizon, h * 0.42);
  sun.addColorStop(0, 'rgba(255, 240, 190, 1)');
  sun.addColorStop(0.16, 'rgba(255, 200, 120, 0.85)');
  sun.addColorStop(1, 'rgba(255, 140, 90, 0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, w, horizon);
  g.globalAlpha = 0.4; // long thin clouds
  for (let i = 0; i < 16; i += 1) {
    g.fillStyle = i % 2 ? '#5d2459' : '#ff9a6b';
    g.beginPath();
    g.ellipse(r() * w, horizon * (0.45 + r() * 0.45), 60 + r() * 130, 2 + r() * 4, 0, 0, 7);
    g.fill();
  }
  g.globalAlpha = 1;
  const sea = g.createLinearGradient(0, horizon, 0, h);
  sea.addColorStop(0, '#b8506a');
  sea.addColorStop(0.3, '#5a2a63');
  sea.addColorStop(1, '#1c1238');
  g.fillStyle = sea;
  g.fillRect(0, horizon, w, h - horizon);
  for (let i = 0; i < 90; i += 1) { // glitter path under the sun
    const y = horizon + Math.pow(r(), 1.4) * (h - horizon);
    const spread = 14 + (y - horizon) * 1.2;
    g.fillStyle = `rgba(255, 205, 140, ${0.15 + r() * 0.5})`;
    g.fillRect(sx + (r() - 0.5) * 2 * spread, y, 5 + r() * 18, 1.2);
  }
  // roller coaster and tents on the far pier
  g.strokeStyle = '#24123c';
  g.fillStyle = '#24123c';
  g.lineWidth = 2;
  const coaster = (x) => horizon - 14 - 34 * Math.max(0, Math.sin(x * 0.021)) - 15 * Math.max(0, Math.sin(x * 0.047 + 1));
  g.beginPath();
  for (let x = 0; x <= w * 0.44; x += 4) (x ? g.lineTo(x, coaster(x)) : g.moveTo(x, coaster(x)));
  g.stroke();
  g.lineWidth = 0.8;
  for (let x = 0; x <= w * 0.44; x += 9) { g.beginPath(); g.moveTo(x, coaster(x)); g.lineTo(x, horizon); g.lineTo(x + 9, coaster(x + 9)); g.stroke(); }
  for (const [x, q] of [[0.8, 1], [0.86, 0.7], [0.93, 1.15]]) {
    const bx = x * w, tw = 30 * q, th = 34 * q;
    g.beginPath();
    g.moveTo(bx - tw, horizon);
    g.lineTo(bx - tw * 0.8, horizon - th * 0.45);
    g.lineTo(bx, horizon - th);
    g.lineTo(bx + tw * 0.8, horizon - th * 0.45);
    g.lineTo(bx + tw, horizon);
    g.fill();
  }
  g.fillRect(0, horizon - 3, w, 4);
  for (let i = 0; i < 60; i += 1) {
    g.fillStyle = ['#ffd27a', '#ff8f6b', '#7fe0d6'][i % 3];
    g.fillRect(r() * w, horizon - 5 - r() * 6, 1.6, 1.6);
  }
  return c;
}

export function paintSign(theme, w = 1024, h = 208) {
  const [c, g] = canvas(w, h);
  const C = theme.colors;
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#c8364f');
  bg.addColorStop(1, '#8c1f45');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i += 1) {
    g.fillStyle = 'rgba(255, 255, 255, 0.05)';
    g.beginPath();
    g.moveTo(w / 2, h * 1.6);
    const a = Math.PI + (Math.PI * i) / 40;
    if (i % 2) { g.lineTo(w / 2 + Math.cos(a) * w, h * 1.6 + Math.sin(a) * w); g.lineTo(w / 2 + Math.cos(a + 0.08) * w, h * 1.6 + Math.sin(a + 0.08) * w); g.fill(); }
  }
  g.textBaseline = 'middle';
  g.font = `900 ${h * 0.6}px ${SIGN_FONT}`;
  g.fillStyle = '#4a0f2c';
  spacedText(g, 'SKEEBALL', w / 2 + 5, h * 0.56 + 7, 12);
  g.fillStyle = C.cream;
  spacedText(g, 'SKEEBALL', w / 2, h * 0.56, 12);
  return c;
}

/** Red-and-cream awning stripes with a scalloped lower edge, for the front of the machine. */
export function paintFront(theme, w = 1024, h = 512) {
  const [c, g] = canvas(w, h);
  g.fillStyle = '#4d1a3c';
  g.fillRect(0, 0, w, h);
  const n = 10, sw = w / n;
  for (let i = 0; i < n; i += 1) {
    g.fillStyle = i % 2 ? theme.colors.cream : '#c8364f';
    g.fillRect(i * sw, 0, sw, h * 0.34);
    g.beginPath();
    g.arc((i + 0.5) * sw, h * 0.34, sw / 2, 0, Math.PI);
    g.fill();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = theme.colors.gold;
  g.font = `900 ${h * 0.2}px ${SIGN_FONT}`;
  g.fillText('9 BALLS', w / 2, h * 0.72);
  return c;
}

/** The back of his bowling shirt. */
export function paintShirt(theme, w = 512, h = 384) {
  const [c, g] = canvas(w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const arc = (text, cy, radius, size, spread, color) => {
    g.font = `900 ${size}px ${SIGN_FONT}`;
    [...text].forEach((ch, i) => {
      const a = (i - (text.length - 1) / 2) * spread;
      g.save();
      g.translate(w / 2 + Math.sin(a) * radius, cy + radius - Math.cos(a) * radius);
      g.rotate(a);
      g.fillStyle = 'rgba(20, 50, 60, 0.55)';
      g.fillText(ch, 3, 5);
      g.fillStyle = color;
      g.fillText(ch, 0, 0);
      g.restore();
    });
  };
  arc('BIRCH', 104, 460, 108, 0.17, theme.colors.cream);
  // a ball with speed lines
  g.fillStyle = theme.colors.accent;
  g.beginPath();
  g.arc(w / 2 + 44, h * 0.68, 46, 0, 7);
  g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.55)';
  g.beginPath();
  g.arc(w / 2 + 28, h * 0.63, 12, 0, 7);
  g.fill();
  g.fillStyle = theme.colors.cream;
  for (const [y, len] of [[-24, 96], [0, 138], [24, 88]]) g.fillRect(w / 2 - 14 - len, h * 0.68 + y - 6, len, 12);
  return c;
}

/** "2×" badge that floats over the hot ring. */
export function paintBadge(theme, size = 256) {
  const [c, g] = canvas(size, size);
  const m = size / 2;
  g.fillStyle = theme.colors.gold;
  g.beginPath();
  for (let i = 0; i < 32; i += 1) {
    const a = (i / 32) * Math.PI * 2, q = m * (i % 2 ? 0.76 : 0.94);
    g.lineTo(m + Math.cos(a) * q, m + Math.sin(a) * q);
  }
  g.fill();
  g.fillStyle = '#c8364f';
  g.beginPath();
  g.arc(m, m, m * 0.66, 0, 7);
  g.fill();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${size * 0.4}px ${SIGN_FONT}`;
  g.fillStyle = '#fff';
  g.fillText('2×', m, m * 1.05);
  return c;
}

/** Safety-net mesh for the cage. */
export function paintNet(size = 64) {
  const [c, g] = canvas(size, size);
  g.strokeStyle = 'rgba(255, 236, 210, 0.6)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(size, size);
  g.moveTo(size, 0); g.lineTo(0, size);
  g.stroke();
  return c;
}
