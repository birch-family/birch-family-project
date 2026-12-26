// Canvas artwork: lane, target board, sky, signs and the bowler's shirt. Drawn once, used as textures.

import { BOARD, BONUS, CUPS, FENCES, HOLES, GUARDS, fencePoints } from '../engine/alley.js';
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

function bowlingShirt(g, w, h, who) {
  const cream = who.trim, teal = who.main, deep = '#0d6263';
  g.fillStyle = teal;
  g.fillRect(0, 0, w, h);
  // a fine weave
  g.fillStyle = 'rgba(255, 255, 255, 0.035)';
  for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.5);
  // cream panels down the front, either side of the buttons
  for (const s of [-1, 1]) {
    g.fillStyle = cream;
    g.fillRect(w * (0.25 + s * 0.085) - w * 0.02, 0, w * 0.04, h);
    g.fillStyle = '#d8434f';
    g.fillRect(w * (0.25 + s * 0.114) - 4, 0, 8, h);
  }
  g.fillStyle = deep;
  g.fillRect(w * 0.25 - 2, 0, 4, h);
  g.fillStyle = cream;
  for (let i = 0; i < 6; i += 1) { g.beginPath(); g.arc(w * 0.25 + 14, h * (0.22 + i * 0.135), 7, 0, Math.PI * 2); g.fill(); }
  // back yoke seam and pleats, side seams, hem stitching
  g.strokeStyle = deep;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(w * 0.52, h * 0.27);
  g.quadraticCurveTo(w * 0.75, h * 0.225, w * 0.98, h * 0.27);
  for (const u of [0.63, 0.87]) { g.moveTo(w * u, h * 0.25); g.lineTo(w * (u + (u < 0.75 ? 0.006 : -0.006)), h * 0.95); }
  for (const u of [0.003, 0.5]) { g.moveTo(w * u, h * 0.2); g.lineTo(w * u, h); }
  g.stroke();
  g.lineWidth = 2.5;
  g.setLineDash([9, 6]);
  g.beginPath(); g.moveTo(0, h * 0.965); g.lineTo(w, h * 0.965); g.stroke();
  g.setLineDash([]);
  // soft folds where it hangs from the shoulders and gathers at the waist
  const r = rand(53);
  for (let i = 0; i < 26; i += 1) {
    const x = r() * w, y = h * (0.45 + r() * 0.4), len = h * (0.16 + r() * 0.26), bw = 14 + r() * 24;
    const f = g.createLinearGradient(x - bw, 0, x + bw, 0);
    const dark = i % 2;
    f.addColorStop(0, 'rgba(0, 0, 0, 0)');
    f.addColorStop(0.5, dark ? 'rgba(4, 40, 44, 0.2)' : 'rgba(190, 255, 245, 0.09)');
    f.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = f;
    g.beginPath();
    g.ellipse(x, y, bw, len, (r() - 0.5) * 0.3, 0, Math.PI * 2);
    g.fill();
  }
  // the team name arched across his back, over a rolling ball
  const cx = w * 0.75, R = 470, size = 118, cy = h * 0.42 + R;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.font = `900 ${size}px ${SIGN_FONT}`;
  const text = 'BIRCH', widths = [...text].map((ch) => g.measureText(ch).width + 9);
  let run = -widths.reduce((a, v) => a + v, 0) / 2;
  [...text].forEach((ch, i) => {
    const a = (run + widths[i] / 2) / R;
    run += widths[i];
    g.save();
    g.translate(cx + Math.sin(a) * R, cy - Math.cos(a) * R);
    g.rotate(a);
    g.strokeStyle = '#8c1f45';
    g.lineWidth = 15;
    g.strokeText(ch, 0, 0);
    g.fillStyle = cream;
    g.fillText(ch, 0, 0);
    g.restore();
  });
  const by = h * 0.585;
  g.fillStyle = cream;
  for (const [y, x0, len] of [[-26, -168, 92], [0, -196, 126], [26, -156, 84]]) g.fillRect(cx + x0, by + y - 6, len, 11);
  g.fillStyle = '#ffc94a';
  g.beginPath(); g.arc(cx, by, 54, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#d8434f';
  g.beginPath(); g.arc(cx, by, 45, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.55)';
  g.beginPath(); g.ellipse(cx - 15, by - 17, 12, 8, -0.6, 0, Math.PI * 2); g.fill();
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

/** Barber stripes for the gate, tiling left to right. */
export function paintStripes(theme, size = 128) {
  const [c, g] = canvas(size, size);
  g.fillStyle = '#c62f45';
  g.fillRect(0, 0, size, size);
  g.fillStyle = theme.colors.cream;
  g.fillRect(size / 4, 0, size / 2, size);
  const e = g.createLinearGradient(0, 0, 0, size);
  e.addColorStop(0, 'rgba(255, 255, 255, 0.1)');
  e.addColorStop(0.25, 'rgba(60, 10, 30, 0)');
  e.addColorStop(1, 'rgba(60, 10, 30, 0.55)');
  g.fillStyle = e;
  g.fillRect(0, 0, size, size);
  return c;
}

/** The bonus panel: night sky over the top of the board. */
export function paintBonus(theme) {
  const w = 1024, h = Math.round((w * (BONUS.top - BOARD.top)) / (BOARD.half * 2));
  const [c, g] = canvas(w, h);
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#24104a');
  bg.addColorStop(1, '#5b2a86');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const r = rand(91);
  for (let i = 0; i < 70; i += 1) {
    g.fillStyle = i % 3 ? 'rgba(255, 241, 214, 0.75)' : theme.colors.gold;
    g.beginPath();
    g.arc(r() * w, r() * h, 1.2 + r() * 3.4, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = theme.colors.gold;
  g.lineWidth = 12;
  g.strokeRect(8, 8, w - 16, h - 16);
  return c;
}

export function paintBonusText(theme) {
  const [c, g] = canvas(640, 240);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.font = `900 150px ${SIGN_FONT}`;
  g.lineWidth = 22;
  g.strokeStyle = '#8c1f45';
  g.strokeText('BONUS', 320, 126, 590);
  g.fillStyle = theme.colors.gold;
  g.fillText('BONUS', 320, 126, 590);
  return c;
}

/** Soft folds where cloth hangs from the shoulders and gathers at the waist. */
function folds(g, w, h, seed = 53) {
  const r = rand(seed);
  for (let i = 0; i < 26; i += 1) {
    const x = r() * w, y = h * (0.45 + r() * 0.4), len = h * (0.16 + r() * 0.26), bw = 14 + r() * 24;
    const f = g.createLinearGradient(x - bw, 0, x + bw, 0);
    f.addColorStop(0, 'rgba(0, 0, 0, 0)');
    f.addColorStop(0.5, i % 2 ? 'rgba(10, 8, 30, 0.17)' : 'rgba(255, 255, 255, 0.09)');
    f.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = f;
    g.beginPath();
    g.ellipse(x, y, bw, len, (r() - 0.5) * 0.3, 0, Math.PI * 2);
    g.fill();
  }
}
/** A jacket crossed over at the front: collar bands from each shoulder down to the sash. */
function crossover(g, w, h, color) {
  g.strokeStyle = color;
  g.lineWidth = w * 0.028;
  g.beginPath();
  g.moveTo(w * 0.325, h * 0.02); g.quadraticCurveTo(w * 0.29, h * 0.32, w * 0.248, h * 0.42);
  g.stroke();
  g.beginPath();
  g.moveTo(w * 0.175, h * 0.02); g.quadraticCurveTo(w * 0.21, h * 0.34, w * 0.32, h * 0.66);
  g.stroke();
}
function star(g, x, y, r, points = 5, inner = 0.46) {
  g.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const a = (i * Math.PI) / points - Math.PI / 2, q = (i % 2 ? inner : 1) * r;
    g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  g.closePath();
}

/** Draw a badge on the back a little wide, because it is seen wrapped round a curve. */
function onBack(g, x, y, draw) {
  g.save();
  g.translate(x, y);
  g.scale(1.24, 1);
  g.translate(-x, -y);
  draw();
  g.restore();
}

const TOPS = {
  bowling: bowlingShirt,
  hoodie(g, w, h, who) {
    folds(g, w, h, 19);
    // ribbed hem
    g.fillStyle = '#3f9a50';
    g.fillRect(0, h * 0.89, w, h * 0.11);
    g.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let x = 0; x < w; x += 12) g.fillRect(x, h * 0.89, 5, h * 0.11);
    // the big front pocket, its slanted openings in shadow
    const px = w * 0.25, t = h * 0.6, b = h * 0.87, wide = w * 0.1, slim = w * 0.062;
    g.beginPath();
    g.moveTo(px - slim, t); g.lineTo(px + slim, t); g.lineTo(px + wide, b - h * 0.09); g.lineTo(px + wide, b); g.lineTo(px - wide, b); g.lineTo(px - wide, b - h * 0.09);
    g.closePath();
    g.fillStyle = 'rgba(255, 255, 255, 0.13)';
    g.fill();
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(20, 70, 35, 0.55)';
    g.lineWidth = 6;
    g.stroke();
    g.strokeStyle = 'rgba(10, 50, 25, 0.75)';
    g.lineWidth = 14;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(px + s * slim, t + 4); g.lineTo(px + s * wide, b - h * 0.09); g.stroke(); }
    // a big star across the back, over two stripes
    const x = w * 0.75, y = h * 0.62;
    g.fillStyle = who.accent;
    g.fillRect(w * 0.55, y - 12, w * 0.4, 13);
    g.fillStyle = who.trim;
    g.fillRect(w * 0.55, y + 12, w * 0.4, 13);
    onBack(g, x, y, () => {
      star(g, x, y + 4, 132);
      g.fillStyle = who.main;
      g.fill();
      star(g, x, y + 4, 108);
      g.lineJoin = 'round';
      g.lineWidth = 20;
      g.strokeStyle = who.trim;
      g.stroke();
      g.fillStyle = who.accent;
      g.fill();
    });
  },
  waves(g, w, h, who) {
    // rows of overlapping waves climbing from the hem, a sun over them on the back
    const x = w * 0.75, y = h * 0.44;
    onBack(g, x, y, () => {
      g.fillStyle = who.trim;
      g.beginPath(); g.arc(x, y, 104, 0, Math.PI * 2); g.fill();
      g.fillStyle = who.accent;
      g.beginPath(); g.arc(x, y, 82, 0, Math.PI * 2); g.fill();
    });
    const n = 16, rw = w / n;
    for (let row = 0; row < 5; row += 1) for (let i = -1; i <= n; i += 1) {
      const cx = (i + (row % 2) / 2 + 0.5) * rw, cy = h * 0.66 + row * rw * 0.42;
      if (row === 0 && i % 3 === 1) continue;
      [who.main, who.trim, who.main, '#5f7fd0', who.main].forEach((c, k) => {
        g.fillStyle = c;
        g.beginPath(); g.arc(cx, cy + rw * 0.4, rw * (0.56 - k * 0.1), 0, Math.PI * 2); g.fill();
      });
    }
    folds(g, w, h, 23);
    crossover(g, w, h, who.trim);
  },
  bolt(g, w, h, who) {
    g.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    g.lineWidth = 6;
    for (let y = 20; y < h; y += 44) { g.beginPath(); for (let i = 0; i <= 48; i += 1) g.lineTo((i / 48) * w, y + (i % 2 ? 16 : 0)); g.stroke(); }
    folds(g, w, h, 41);
    crossover(g, w, h, who.trim);
    const x = w * 0.75, y = h * 0.44;
    onBack(g, x, y, () => {
      g.fillStyle = who.accent;
      g.beginPath(); g.arc(x, y, 138, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#23264a';
      g.beginPath(); g.arc(x, y, 124, 0, Math.PI * 2); g.fill();
      g.beginPath();
      for (const [a, b] of [[26, -150], [-62, 18], [-8, 18], [-34, 150], [66, -28], [10, -28]]) g.lineTo(x + a, y + b);
      g.closePath();
      g.lineJoin = 'round';
      g.lineWidth = 16;
      g.strokeStyle = '#fff6cf';
      g.stroke();
      g.fillStyle = who.trim;
      g.fill();
    });
  },
  explorer(g, w, h, who) {
    // a leather waistcoat over a pale shirt, with a strap across
    g.fillStyle = who.trim;
    g.fillRect(w * 0.36, 0, w * 0.64, h);
    g.fillRect(0, 0, w * 0.14, h);
    folds(g, w, h, 67);
    g.strokeStyle = '#e8b27a';
    g.lineWidth = 3;
    g.setLineDash([10, 7]);
    for (const u of [0.15, 0.35]) { g.beginPath(); g.moveTo(w * (u + (u < 0.25 ? -0.02 : 0.02)), 0); g.lineTo(w * (u + (u < 0.25 ? -0.02 : 0.02)), h); g.stroke(); }
    g.setLineDash([]);
    g.fillStyle = '#6b4a34';
    for (let i = 0; i < 4; i += 1) { g.beginPath(); g.arc(w * 0.25, h * (0.24 + i * 0.13), 8, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#5a2f1a';
    g.lineWidth = 34;
    g.beginPath(); g.moveTo(w * 0.13, h * 0.1); g.lineTo(w * 0.37, h * 0.8); g.stroke();
    g.fillStyle = '#d9a13b';
    g.fillRect(w * 0.235, h * 0.38, 46, 46);
  },
};

/** A character's top, wrapped right round: the back is three quarters of the way across, the front a quarter. */
export function paintTop(who, w = 1536, h = 768) {
  const [c, g] = canvas(w, h);
  g.fillStyle = who.main;
  g.fillRect(0, 0, w, h);
  TOPS[who.top](g, w, h, who);
  return c;
}

/** The cape. It wraps like the tops do, hung upside down: outside at three quarters, lining at a quarter. */
export function paintCape(who, w = 1024, h = 512) {
  const [c, g] = canvas(w, h);
  g.fillStyle = who.cape;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(60, 5, 20, 0.35)';
  g.fillRect(0, 0, w / 2, h);
  folds(g, w, h, 29);
  g.fillStyle = who.goggles;
  g.fillRect(0, 22, w, 14);
  return c;
}
