// Small tiling textures drawn on canvases at start-up (no image files): grass, asphalt, pavement,
// plaza paving, the surface of rubble, and the soft puff used for dust clouds. Seeded, so every
// device draws the same ones.

import * as THREE from '../vendor/three.module.min.js';
import { mulberry32 } from './world.js';

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function finish(c, { srgb = true, repeat = true, anisotropy = 4 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// Speckle a canvas with small marks, wrapping round the edges so the texture tiles.
function speckle(g, size, rnd, n, colorFn, wMax = 3, hMax = 3) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * size, y = rnd() * size;
    const w = 1 + rnd() * wMax, h = 1 + rnd() * hMax;
    g.fillStyle = colorFn(rnd);
    for (const dx of [0, -size]) for (const dy of [0, -size]) g.fillRect(x + dx, y + dy, w, h);
  }
}

// Soft blotches (large, faint) for low-frequency variation.
function blotch(g, size, rnd, n, colorFn, rMin, rMax) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * size, y = rnd() * size, r = rMin + rnd() * (rMax - rMin);
    for (const dx of [0, -size, size]) {
      for (const dy of [0, -size, size]) {
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        const col = colorFn(rnd);
        gr.addColorStop(0, col);
        gr.addColorStop(1, col.replace(/[\d.]+\)$/, '0)'));
        g.fillStyle = gr;
        g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
  }
}

export function grassTexture(anisotropy) {
  const S = 256, rnd = mulberry32(101);
  const [c, g] = canvas(S);
  g.fillStyle = '#6aa84f';
  g.fillRect(0, 0, S, S);
  blotch(g, S, rnd, 14, (r) => (r() < 0.5 ? `rgba(80,140,55,0.5)` : `rgba(130,175,85,0.45)`), 20, 60);
  // blades
  speckle(g, S, rnd, 2600, (r) => {
    const v = r();
    return v < 0.4 ? 'rgba(78,130,52,0.7)' : v < 0.75 ? 'rgba(126,182,90,0.6)' : 'rgba(160,196,110,0.5)';
  }, 1, 4);
  return finish(c, { anisotropy });
}

export function asphaltTexture(anisotropy) {
  const S = 256, rnd = mulberry32(202);
  const [c, g] = canvas(S);
  g.fillStyle = '#3d4147';
  g.fillRect(0, 0, S, S);
  blotch(g, S, rnd, 10, (r) => (r() < 0.5 ? 'rgba(30,33,37,0.45)' : 'rgba(80,84,90,0.3)'), 20, 70);
  speckle(g, S, rnd, 5000, (r) => {
    const v = 40 + Math.floor(r() * 70);
    return `rgba(${v},${v + 2},${v + 6},0.55)`;
  }, 1.5, 1.5);
  return finish(c, { anisotropy });
}

export function pavementTexture(anisotropy) {
  // 4 x 4 square slabs per tile
  const S = 256, rnd = mulberry32(303);
  const [c, g] = canvas(S);
  const slab = S / 4;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      const v = 160 + Math.floor(rnd() * 18);
      g.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      g.fillRect(i * slab, j * slab, slab, slab);
    }
  }
  speckle(g, S, rnd, 2500, (r) => {
    const v = 130 + Math.floor(r() * 80);
    return `rgba(${v},${v},${v + 3},0.5)`;
  }, 1.5, 1.5);
  g.fillStyle = 'rgba(90,92,96,0.8)';
  for (let k = 0; k <= 4; k++) { g.fillRect(k * slab - 1, 0, 2, S); g.fillRect(0, k * slab - 1, S, 2); }
  return finish(c, { anisotropy });
}

export function plazaTexture(anisotropy) {
  // warm stone setts in a running bond
  const S = 256, rnd = mulberry32(404);
  const [c, g] = canvas(S);
  g.fillStyle = '#b9ae98';
  g.fillRect(0, 0, S, S);
  const h = 16, w = 32;
  for (let row = 0; row < S / h; row++) {
    for (let x = row % 2 ? -w / 2 : 0; x < S; x += w) {
      const v = 205 + Math.floor(rnd() * 24);
      g.fillStyle = `rgb(${v},${v - 8},${v - 26})`;
      g.fillRect(x + 1, row * h + 1, w - 2, h - 2);
    }
  }
  speckle(g, S, rnd, 1500, () => 'rgba(150,140,120,0.35)', 1.5, 1.5);
  return finish(c, { anisotropy });
}

/** Rubble surface: light and neutral, so the rubble's own colour tints it. */
export function rubbleTexture(kind, anisotropy) {
  const S = 128, rnd = mulberry32(kind === 'wood' ? 505 : kind === 'metal' ? 606 : 707);
  const [c, g] = canvas(S);
  if (kind === 'wood') {
    g.fillStyle = '#e8ddd0';
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 2) {
      const v = 200 + Math.floor(rnd() * 40);
      g.fillStyle = `rgba(${v},${v - 14},${v - 30},0.6)`;
      g.fillRect(0, y, S, 1 + Math.floor(rnd() * 2));
    }
    g.fillStyle = 'rgba(120,90,60,0.25)';
    for (let i = 0; i < 6; i++) g.fillRect(0, rnd() * S, S, 1);
  } else if (kind === 'metal') {
    g.fillStyle = '#e4e7ea';
    g.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 8) { g.fillStyle = 'rgba(150,158,165,0.5)'; g.fillRect(x, 0, 3, S); }
    blotch(g, S, rnd, 6, () => 'rgba(150,95,60,0.35)', 6, 20); // rust and scuffs
  } else {
    g.fillStyle = '#e6e3de';
    g.fillRect(0, 0, S, S);
    blotch(g, S, rnd, 8, (r) => (r() < 0.5 ? 'rgba(190,186,178,0.45)' : 'rgba(250,248,244,0.5)'), 8, 26);
    speckle(g, S, rnd, 1600, (r) => {
      const v = 175 + Math.floor(r() * 75);
      return `rgba(${v},${v - 2},${v - 6},0.5)`;
    }, 1, 1);
    // a few hairline cracks
    g.strokeStyle = 'rgba(110,104,96,0.35)';
    g.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      let x = rnd() * S, y = rnd() * S;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 22; y += (rnd() - 0.5) * 22; g.lineTo(x, y); }
      g.stroke();
    }
  }
  return finish(c, { anisotropy });
}

/** A soft, lumpy white puff with alpha, for dust and smoke. */
export function puffTexture() {
  const S = 64, rnd = mulberry32(808);
  const [c, g] = canvas(S);
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2, d = i === 0 ? 0 : 6 + rnd() * 10;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, r = i === 0 ? 26 : 10 + rnd() * 10;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
  }
  return finish(c, { repeat: false, anisotropy: 1 });
}
