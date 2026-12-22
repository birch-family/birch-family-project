// Bodies: crawlers of any sort, and the things that want to eat them. Everyone faces +z, feet at 0, and
// is about as tall in metres as they'd really be. A body is a set of joints; gear is drawn onto the joints.
import * as THREE from '../../vendor/three.module.min.js';
import { Sculpt, clay, inked, ball, block, pill, tube, cone, ringG, turned, SKIN, CLOTH, METAL, GLOW } from './clay.js';
import { heldItem, LEATHER } from './models.js';
import { wear } from './wear.js';

const Q = Math.PI / 2;
const FUR = { rough: 1, grain: 0.75 };
// limbs, spun in one piece so there are no doll joints
const UPPER = turned([[0, -0.3], [0.045, -0.29], [0.05, -0.24], [0.062, -0.14], [0.066, -0.06], [0.06, 0.03], [0.03, 0.06], [0, 0.065]], 16);
const FORE = turned([[0, -0.235], [0.031, -0.23], [0.036, -0.18], [0.05, -0.07], [0.047, 0], [0.03, 0.035], [0, 0.04]], 16);
const THIGH = turned([[0, -0.47], [0.05, -0.46], [0.059, -0.42], [0.078, -0.26], [0.094, -0.08], [0.09, 0], [0, 0.02]], 18);
const CALF = turned([[0, -0.41], [0.037, -0.4], [0.037, -0.34], [0.058, -0.17], [0.063, -0.1], [0.057, 0], [0.035, 0.04], [0, 0.045]], 16);
const HORN = { rough: 0.5, grain: 0.45 };

/** Build a figure. `build(joint, on)` makes the joints and sculpts the body; gear goes on after. */
function figure({ rim, height, kind, gear = [], animal = false, headFit = null, ink = true }, build) {
  const mat = clay({ rim, paint: true });
  const root = new THREE.Group(); const lean = new THREE.Group(); root.add(lean);
  const j = {}; const S = {};
  const joint = (name, p, parent = null) => { const g = new THREE.Group(); g.position.set(...p); (parent ? j[parent] : lean).add(g); j[name] = g; S[name] = new Sculpt(); return S[name]; };
  const on = (name) => S[name] || S.body;
  build(joint, on);
  const tips = {};
  for (const g of gear) {
    if (g.joint === 'worn') wear(g.build, on, { animal, headFit });
    else if (S[g.joint]) { const { sculpt, tip } = heldItem(g.build); S[g.joint].graft(sculpt, [0, 0, 0], [0, 0, 0], g.scale || 1); tips[g.joint] = tip; }
  }
  for (const [name, s] of Object.entries(S)) if (s.parts.length) { const m = s.mesh(mat); j[name].add(ink ? inked(m) : m); }
  const base = Object.fromEntries(Object.entries(j).map(([k, g]) => [k, g.position.clone()]));
  root.userData = { j, lean, u: mat.userData.u, mat, base, tips, kind, height, animal, phase: Math.random() * 6, robed: gear.some((g) => g.build.base === 'robe'), both: gear.some((g) => g.both), shield: gear.some((g) => g.build.base === 'shield') };
  return root;
}

// ------------------------------------------------------------------ crawlers
const HAIR = {
  short: (s, c) => s.add(ball(1, 20), c, FUR, [0, 0.19, -0.022], [0, 0, 0], [0.133, 0.115, 0.135]).add(ball(1, 14), c, FUR, [0.03, 0.262, 0.055], [0.35, 0, -0.3], [0.09, 0.034, 0.066]),
  long: (s, c) => { HAIR.short(s, c); s.add(ball(1, 18), c, FUR, [0, 0.09, -0.07], [0, 0, 0], [0.125, 0.18, 0.08]).pair(ball(1, 12), c, FUR, [0.112, 0.08, 0.0], [0, 0, 0], [0.036, 0.13, 0.055]); },
  curly: (s, c) => { for (let i = 0; i < 34; i += 1) { const a = i * 2.4; const y = (i / 34) * 1.25 - 0.1; const r = Math.sqrt(Math.max(0, 1 - (y - 0.32) ** 2)); s.add(ball(0.05, 10), c, FUR, [Math.cos(a) * r * 0.135, 0.13 + y * 0.145, Math.sin(a) * r * 0.125 - 0.035 - (Math.sin(a) > 0.4 && y < 0.5 ? 0.09 : 0)]); } },
  bun: (s, c) => { HAIR.short(s, c); s.add(ball(0.062, 14), c, FUR, [0, 0.29, -0.09]); },
  mohawk: (s, c) => { for (let i = 0; i < 9; i += 1) { const a = 0.95 - i * 0.31; s.add(cone(0.05, 0.17, 10), c, FUR, [0, 0.165 + Math.cos(a) * 0.17, Math.sin(a) * 0.165], [a, 0, 0], [0.55, 1, 1]); } },
  bald: () => {},
};
const SKINS = ['#f1c5a0', '#e2a67c', '#c98556', '#9c6238', '#70432a', '#4f2f20'];
const HAIRS = ['#2a1a14', '#4a2c1a', '#7d4a24', '#c98a3c', '#8d2f1c', '#d9d2c4', '#17131c'];

function face(s, skin, dark) {
  s.add(tube(0.05, 0.056, 0.1, 14), skin, SKIN, [0, 0.0, 0]).add(ball(1, 24), skin, SKIN, [0, 0.165, 0], [0, 0, 0], [0.118, 0.137, 0.128]).add(block(0.15, 0.085, 0.13, 0.036), skin, SKIN, [0, 0.082, 0.026])
    .add(ball(1, 12), skin, SKIN, [0, 0.143, 0.128], [0.2, 0, 0], [0.018, 0.034, 0.024]).pair(ball(1, 12), skin, SKIN, [0.118, 0.15, -0.005], [0, 0, 0], [0.016, 0.034, 0.024])
    .pair(ball(1, 12), '#f6f1e6', { rough: 0.2 }, [0.045, 0.172, 0.108], [0, 0, 0], [0.021, 0.013, 0.014]).pair(ball(0.0095, 10), '#2a1a12', { rough: 0.1 }, [0.044, 0.171, 0.12])
    .pair(block(0.052, 0.013, 0.018, 0.005), dark, FUR, [0.047, 0.2, 0.116], [0, 0, 0.2]).add(block(0.062, 0.011, 0.012, 0.004), '#7e3330', SKIN, [0, 0.075, 0.09], [0, 0, 0.05]);
}

/** A person. `look`: { skin, hair, style, broad }. Anything not covered by gear is a dungeon-issue undershirt and shorts. */
function human(look, gear) {
  const { skin, hair, style, broad = 1, beard, shirt, bones } = look;
  // whatever clothes hide isn't sculpted, so skin can never poke through them
  const has = (...bases) => gear.some((g) => g.joint === 'worn' && bases.includes(g.build.base));
  const chest = has('shirt', 'jacket', 'vest', 'robe', 'outfit'); const arms = has('jacket', 'robe'); const robed = has('robe'); const thighs = robed || has('pants', 'greaves', 'outfit'); const feet = has('boots', 'sandals', 'outfit');
  const hat = gear.some((g) => ['helmet', 'hat'].includes(g.build.base));
  return figure({ rim: 0x9d5cff, height: 1.8, kind: 'human', gear }, (joint) => {
    const b = joint('body', [0, 0.92, 0]);
    if (!chest) b.add(turned([[0, 0], [0.145, 0], [0.142, 0.09], [0.178, 0.27], [0.2, 0.39], [0.155, 0.48], [0.065, 0.525], [0, 0.525]], 26), shirt || '#8f8a94', CLOTH, [0, 0, 0], [0, 0, 0], [broad, 1, 0.68]).pair(ball(1, 14), shirt || '#8f8a94', CLOTH, [0.075, 0.355, 0.075], [0.1, 0, 0], [0.088, 0.062, 0.062]).pair(ball(1, 14), skin, SKIN, [0.11, 0.475, -0.01], [0, 0, -0.5], [0.1, 0.05, 0.065]);
    b.add(tube(0.15, 0.152, 0.12, 22), '#4a4a58', CLOTH, [0, 0.015, 0], [0, 0, 0], [1, 1, 0.72]);
    joint('cape', [0, 0.47, -0.05], 'body');
    const hd = joint('head', [0, 0.55, 0.012], 'body'); face(hd, skin, hair); if (beard === 'full') hd.add(ball(1, 16), hair, FUR, [0, 0.052, 0.045], [0, 0, 0], [0.09, 0.07, 0.085]).add(block(0.085, 0.017, 0.022, 0.007), hair, FUR, [0, 0.102, 0.128]); if (beard === 'stubble') hd.add(block(0.153, 0.05, 0.133, 0.024), hair, { rough: 1, grain: 0.9 }, [0, 0.058, 0.025]); if (bones) hd.pair(ball(1, 12), '#0d0a12', CLOTH, [0.046, 0.17, 0.103], [0, 0, 0], [0.034, 0.03, 0.026]).pair(ball(0.011, 8), '#7dff9a', GLOW(3), [0.046, 0.17, 0.13]); if (!hat) (HAIR[style] || HAIR.short)(hd, hair); else hd.add(ball(1, 16), hair, FUR, [0, 0.14, -0.05], [0, 0, 0], [0.118, 0.095, 0.09]);
    for (const [a, e, h2, d] of [['armR', 'elbR', 'hold', -1], ['armL', 'elbL', 'hold2', 1]]) {
      const up = joint(a, [d * 0.222 * broad, 0.435, 0], 'body'); if (!arms) up.add(UPPER, skin, SKIN);
      const low = joint(e, [0, -0.28, 0], a); if (!arms) low.add(FORE, skin, SKIN); low.add(ball(1, 14), skin, SKIN, [0, -0.255, 0.008], [0, 0, 0], [0.041, 0.05, 0.046]).add(pill(0.014, 0.03, 8), skin, SKIN, [-d * 0.036, -0.245, 0.03], [0.5, 0, 0]);
      joint(h2, [0, -0.26, 0.015], e);
    }
    for (const [l, k, d] of [['legR', 'kneR', -1], ['legL', 'kneL', 1]]) {
      const th = joint(l, [d * 0.092, 0.9, 0]); if (!thighs) th.add(THIGH, skin, SKIN).add(tube(0.099, 0.096, 0.2, 16), '#4a4a58', CLOTH, [0, -0.08, 0]);
      const shin = joint(k, [0, -0.44, 0], l); if (!thighs) shin.add(CALF, skin, SKIN, [0, 0, 0]); if (!feet) shin.add(tube(0.045, 0.045, 0.08, 12), skin, SKIN, [0, -0.36, 0]).add(block(0.092, 0.062, 0.21, 0.028), skin, SKIN, [0, -0.422, 0.045]);
    }
  });
}

const BEASTS = {
  cat: { fur: '#d98a3c', light: '#f3d3a0', dark: '#8a4a1c', eye: '#ffcf2e', ear: 'point', snout: 0.05, fluff: 1, tail: 'plume', k: 0.82 },
  dog: { fur: '#a8703c', light: '#ead2a8', dark: '#5f3a1e', eye: '#5a3216', ear: 'flop', snout: 0.12, fluff: 0.3, tail: 'curl', k: 1.1 },
  goat: { fur: '#9c4a24', light: '#f1ead9', dark: '#5b2a16', eye: '#ffb52e', ear: 'droop', snout: 0.13, fluff: 0.25, tail: 'stub', horns: true, beard: true, k: 1.25 },
  rat: { fur: '#6d5a63', light: '#a08c90', dark: '#3b2f3a', eye: '#ff2f2f', ear: 'round', snout: 0.13, fluff: 0.45, tail: 'whip', k: 1.05, teeth: true },
  bear: { fur: '#6b4326', light: '#b78a58', dark: '#3a2214', eye: '#2a1a12', ear: 'round', snout: 0.1, fluff: 0.8, tail: 'stub', k: 1.7 },
  bird: { fur: '#5f7fae', light: '#e6e0cf', dark: '#33466a', eye: '#ffcf2e', ear: 'none', snout: 0.02, beak: true, fluff: 0.5, tail: 'fan', k: 0.75 },
  horse: { fur: '#8a5a30', light: '#f1ead9', dark: '#3a2214', eye: '#2a1a12', ear: 'point', snout: 0.19, fluff: 0, tail: 'plume', mane: true, k: 1.5 },
  turtle: { fur: '#5b8f4a', light: '#cbd98a', dark: '#4a3a22', eye: '#ffcf2e', ear: 'none', snout: 0.07, fluff: 0, tail: 'stub', shell: true, k: 1.15 },
  lizard: { fur: '#5b8f4a', light: '#cbd98a', dark: '#2f5a30', eye: '#ffcf2e', ear: 'none', snout: 0.13, fluff: 0, tail: 'whip', k: 1.05, scales: true },
};
function beastHead(s, B) {
  const { fur, light, dark, eye } = B;
  s.add(ball(1, 22), fur, FUR, [0, 0.12, 0], [0, 0, 0], [0.132, 0.122, 0.122]).pair(ball(1, 14), light, FUR, [0.045, 0.07, 0.095], [0, 0, 0], [0.058, 0.045, 0.05]);
  if (B.fluff) for (let i = 0; i < 16; i += 1) { const a = i * 0.393; s.add(cone(0.055, 0.07 + B.fluff * 0.05, 7), i % 2 ? fur : light, FUR, [Math.cos(a) * 0.115, 0.1 + Math.sin(a) * 0.1, -0.045], [-0.55 * Math.sin(a) - 0.3, 0, a - Q]); }
  if (B.beak) s.add(cone(0.045, 0.15, 10), '#f0a32a', HORN, [0, 0.09, 0.18], [Q + 0.15, 0, 0], [1, 1, 0.8]);
  else {
    s.add(ball(1, 16), light, FUR, [0, 0.075, 0.09 + B.snout * 0.5], [0, 0, 0], [0.062, 0.05, 0.05 + B.snout * 0.65]).add(ball(1, 12), '#3a1c1c', SKIN, [0, 0.1, 0.135 + B.snout * 1.08], [0, 0, 0], [0.022, 0.016, 0.016]).add(block(0.055, 0.008, 0.05, 0.003), '#5a1f1f', SKIN, [0, 0.045, 0.125 + B.snout * 0.7]);
    if (B.teeth) s.pair(cone(0.011, 0.06, 6), '#f3e8c8', HORN, [0.013, 0.02, 0.12 + B.snout], [Math.PI, 0, 0]);
  }
  s.pair(ball(1, 14), eye, GLOW(B.teeth ? 2.4 : 0.55), [0.06, 0.145, 0.098], [0, 0.3, 0], [0.028, 0.026, 0.016]).pair(ball(1, 10), '#0b0709', { rough: 0.05 }, [0.063, 0.145, 0.113], [0, 0.3, 0], [0.008, 0.021, 0.006]).pair(block(0.062, 0.014, 0.02, 0.006), dark, FUR, [0.06, 0.175, 0.1], [0, 0, 0.32]);
  if (B.ear === 'point') s.pair(cone(0.052, 0.13, 8), fur, FUR, [0.08, 0.25, -0.01], [0, 0, -0.32], [1, 1, 0.55]).pair(cone(0.033, 0.09, 8), '#e79a8a', SKIN, [0.08, 0.243, 0.012], [0, 0, -0.32], [1, 1, 0.4]);
  if (B.ear === 'round') s.pair(ball(1, 14), fur, FUR, [0.105, 0.22, -0.02], [0, 0, 0], [0.055, 0.058, 0.02]).pair(ball(1, 12), '#d18f8f', SKIN, [0.105, 0.22, -0.004], [0, 0, 0], [0.038, 0.04, 0.012]);
  if (B.ear === 'flop' || B.ear === 'droop') s.pair(ball(1, 12), dark, FUR, [0.142, B.ear === 'flop' ? 0.11 : 0.13, 0], [0, 0, B.ear === 'flop' ? 0.15 : 0.75], [0.026, 0.095, 0.05]);
  if (B.horns) for (let i = 0; i < 8; i += 1) s.pair(ball(1, 12), i % 2 ? '#d99a3a' : '#b0721f', HORN, [0.05 + i * 0.013, 0.235 + Math.sin(i * 0.42) * 0.1, -0.01 - i * 0.033], [0, 0, 0], [0.034 - i * 0.003, 0.034 - i * 0.003, 0.034 - i * 0.003]);
  if (B.mane) for (let i = 0; i < 9; i += 1) s.add(ball(1, 10), i % 2 ? light : dark, FUR, [0, 0.25 - i * 0.035, -0.03 - i * 0.022], [0.4, 0, 0], [0.035, 0.05, 0.05]);
  if (B.beard) s.add(cone(0.04, 0.17, 8), light, FUR, [0, -0.045, 0.13], [Math.PI - 0.15, 0, 0]);
}
/** Four legs. Things in the "hand" are held in the mouth, a shield is strapped to a foreleg. */
function quadruped(sort, gear, { rim = 0xff9a5c, look = {} } = {}) {
  const B = { ...BEASTS[sort], ...look }; const { fur, light, dark } = B; const k = B.k;
  const fig = figure({ rim, height: 0.62 * k + 0.12, kind: sort, gear: gear.map((g) => (g.joint === 'worn' ? g : { ...g, scale: 0.62 })), animal: true, headFit: { p: [0, 0.0, -0.01], k: 1.0 } }, (joint) => {
    const b = joint('body', [0, 0.36, 0]);
    b.add(pill(0.142, 0.27, 18), fur, FUR, [0, 0.02, 0], [Q, 0, 0]).add(ball(1, 18), fur, FUR, [0, 0.02, -0.16], [0, 0, 0], [0.152, 0.16, 0.155]).add(ball(1, 18), light, FUR, [0, 0.02, 0.19], [0, 0, 0], [0.135, 0.15, 0.12]);
    if (B.fluff) for (let i = 0; i < 20; i += 1) { const a = i * 2.4; b.add(cone(0.055, 0.07 + 0.06 * B.fluff, 7), i % 3 ? light : fur, FUR, [Math.cos(a) * 0.085, 0.02 + Math.sin(a) * 0.1, 0.24 + (i % 4) * 0.015], [Q + 0.9 + Math.sin(a) * -0.35, 0, -Math.cos(a) * 0.5]); }
    if (B.scales) for (let i = 0; i < 8; i += 1) b.add(cone(0.026, 0.07, 5), dark, HORN, [0, 0.17, 0.2 - i * 0.06]);
    if (B.shell) { b.add(ball(1, 22), dark, HORN, [0, 0.08, -0.02], [0, 0, 0], [0.25, 0.2, 0.31]).add(ringG(0.25, 0.03, Math.PI * 2, 26), light, HORN, [0, 0.05, -0.02], [Q, 0, 0], [1, 1.24, 1]); for (let i = 0; i < 9; i += 1) { const a = i * 0.785; const r = i ? 0.15 : 0; b.add(ball(1, 7), light, HORN, [Math.cos(a) * r, i ? 0.215 : 0.265, -0.02 + Math.sin(a) * r * 1.2], [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6], [0.06, 0.022, 0.07]); } }
    if (B.mane) { b.add(pill(0.085, 0.2, 14), fur, FUR, [0, 0.17, 0.25], [0.45, 0, 0]); for (let i = 0; i < 7; i += 1) b.add(ball(1, 10), i % 2 ? light : dark, FUR, [0, 0.36 - i * 0.045, 0.23 - i * 0.03], [0.5, 0, 0], [0.032, 0.05, 0.05]); }
    beastHead(joint('head', B.mane ? [0, 0.27, 0.33] : [0, 0.12, 0.27], 'body'), B);
    joint('hold', [0.02, 0.05, 0.13 + B.snout], 'head'); // in the mouth, sticking out to one side
    const t = joint('tail', [0, 0.1, -0.29], 'body');
    if (B.mane) for (let i = 0; i < 8; i += 1) t.add(ball(1, 10), i % 2 ? light : dark, FUR, [0, 0.02 - i * 0.045, -0.03 - Math.sin(i * 0.45) * 0.06], [0.2, 0, 0], [0.034, 0.05, 0.036]);
    else if (B.tail === 'plume') for (let i = 0; i < 8; i += 1) t.add(ball(1, 12), i % 2 ? fur : light, FUR, [0, i * 0.05, -0.03 - Math.sin(i * 0.4) * 0.09], [0.4, 0, 0], [0.045 + Math.sin(i * 0.42) * 0.045, 0.055, 0.05 + Math.sin(i * 0.42) * 0.045]);
    else if (B.tail === 'whip') for (let i = 0; i < 9; i += 1) t.add(ball(1, 10), '#d18f8f', SKIN, [Math.sin(i * 0.6) * 0.03, -0.06 + Math.sin(i * 0.5) * 0.03, -i * 0.05], [0, 0, 0], [0.027 - i * 0.0023, 0.027 - i * 0.0023, 0.04]);
    else if (B.tail === 'curl') t.add(ringG(0.07, 0.028, 4.2, 18), fur, FUR, [0, 0.07, 0], [0, Q, 0]);
    else t.add(ball(1, 10), fur, FUR, [0, 0.02, -0.02], [0.5, 0, 0], [0.035, 0.03, 0.065]);
    for (const [n, x, z] of [['armR', -0.085, 0.17], ['armL', 0.085, 0.17], ['legR', -0.09, -0.18], ['legL', 0.09, -0.18]]) {
      const back = n.startsWith('leg');
      joint(n, [x, 0.33, z]).add(pill(back ? 0.062 : 0.05, 0.11, 14), fur, FUR, [0, -0.05, 0]).add(pill(0.036, 0.12, 12), sort === 'cat' ? light : dark, FUR, [0, -0.19, 0]).add(ball(1, 12), sort === 'cat' ? light : dark, FUR, [0, -0.297, 0.018], [0, 0, 0], [0.043, 0.03, 0.058]);
    }
    joint('hold2', [0.05, -0.12, 0.05], 'armL');
  });
  fig.userData.lean.scale.setScalar(k); fig.userData.grow = k;
  return fig;
}

/** Walks upright, looks like an animal: a goat in a bathrobe, a bear in armour. */
function upright(sort, gear, look = {}) {
  const B = { ...BEASTS[sort], ...look };
  return figure({ rim: 0xff9a5c, height: 1.85, kind: `${sort}-folk`, gear, headFit: { p: [0, 0.03, 0], k: 1.08 } }, (joint, on) => {
    const { fur, dark } = B;
    joint('body', [0, 0.92, 0]).add(turned([[0, 0], [0.15, 0], [0.155, 0.12], [0.185, 0.3], [0.195, 0.4], [0.14, 0.49], [0.07, 0.54], [0, 0.54]], 24), fur, FUR, [0, 0, 0], [0, 0, 0], [1, 1, 0.75]).add(tube(0.158, 0.162, 0.15, 22), '#4a4a58', CLOTH, [0, 0.0, 0], [0, 0, 0], [1, 1, 0.8]); if (!gear.some((g) => g.joint === 'worn' && g.slot === 'torso')) wear({ base: 'shirt', parts: [], name: '', color: look.shirt || '#8f8a94' }, on);
    joint('cape', [0, 0.47, -0.05], 'body'); beastHead(joint('head', [0, 0.54, 0.02], 'body'), B);
    for (const [a, e, h2, d] of [['armR', 'elbR', 'hold', -1], ['armL', 'elbL', 'hold2', 1]]) { joint(a, [d * 0.235, 0.435, 0], 'body').add(pill(0.064, 0.18, 14), fur, FUR, [0, -0.12, 0]); joint(e, [0, -0.28, 0], a).add(pill(0.052, 0.16, 14), fur, FUR, [0, -0.1, 0]).add(ball(1, 12), dark, SKIN, [0, -0.255, 0.008], [0, 0, 0], [0.045, 0.052, 0.05]); joint(h2, [0, -0.26, 0.015], e); }
    for (const [l, k2, d] of [['legR', 'kneR', -1], ['legL', 'kneL', 1]]) { const th = joint(l, [d * 0.095, 0.9, 0]); if (!gear.some((g) => g.build.base === 'robe')) th.add(THIGH, fur, FUR).add(tube(0.104, 0.1, 0.22, 16), '#4a4a58', CLOTH, [0, -0.08, 0]); joint(k2, [0, -0.44, 0], l).add(pill(0.05, 0.26, 14), fur, FUR, [0, -0.19, 0]).add(cone(0.07, 0.11, 8), dark, HORN, [0, -0.41, 0.015]); }
  });
}

// ------------------------------------------------------------------ monsters
/** Hunched, big-eared, wiry. */
function goblin(look, gear) {
  const S1 = look.skin || '#6fa03c'; const dark = look.fur && look.fur !== '#5b4a3a' ? look.fur : '#3f6424'; const cloth = look.cloth || '#8e2f22'; const big = look.big ? 1 : 0;
  return figure({ rim: 0x4dffb4, height: 1.22, kind: 'goblin', gear, headFit: { p: [0, -0.04, 0], k: 1.22 } }, (joint) => {
    joint('body', [0, 0.46, 0]).add(ball(1, 20), S1, SKIN, [0, 0.14, 0.02], [0.2, 0, 0], [0.19 + big * 0.04, 0.23, 0.165 + big * 0.03]).add(ball(1, 18), S1, SKIN, [0, 0.32, -0.02], [0.4, 0, 0], [0.205 + big * 0.05, 0.14, 0.15])
      .add(turned([[0, 0], [0.19, 0], [0.215, 0.05], [0.2, 0.1], [0, 0.1]], 22), '#4a2c1a', LEATHER, [0, -0.02, 0.01], [0, 0, 0], [1 + big * 0.12, 1, 0.9]).add(block(0.09, 0.08, 0.03, 0.012), '#f2b632', METAL, [0, 0.03, 0.195 + big * 0.02]).add(block(0.2, 0.22, 0.025, 0.01), cloth, CLOTH, [0, -0.11, 0.165], [-0.15, 0, 0.04]).add(block(0.22, 0.2, 0.025, 0.01), cloth, CLOTH, [0, -0.1, -0.155], [0.15, 0, -0.03])
      .add(block(0.055, 0.56, 0.028, 0.012), '#5b3a22', LEATHER, [0, 0.19, 0.155 + big * 0.02], [-0.25, 0, 0.72]).add(ball(1, 14), '#8f9aa8', METAL, [0.22 + big * 0.04, 0.37, -0.01], [0, 0, 0.35], [0.105, 0.06, 0.1]).add(cone(0.022, 0.11, 8), '#dfe6ee', METAL, [0.25 + big * 0.04, 0.46, -0.01], [0, 0, -0.3]);
    joint('head', [0, 0.42, 0.08], 'body').add(ball(1, 24), S1, SKIN, [0, 0.13, 0], [0, 0, 0], [0.175, 0.155, 0.165]).add(ball(1, 18), S1, SKIN, [0, 0.04, 0.06], [0, 0, 0], [0.145, 0.08, 0.13]).add(ball(1, 16), S1, SKIN, [0, 0.182, 0.115], [0.3, 0, 0], [0.145, 0.036, 0.055]).add(cone(0.042, 0.19, 10), dark, SKIN, [0, 0.09, 0.215], [1.95, 0, 0])
      .add(ball(1, 14), '#1a0a0c', SKIN, [0, 0.025, 0.165], [0.1, 0, 0], [0.095, 0.03, 0.032]).pair(cone(0.013, 0.05, 6), '#f3e8c8', HORN, [0.05, 0.03, 0.19]).pair(cone(0.011, 0.04, 6), '#f3e8c8', HORN, [0.024, 0.043, 0.193], [Math.PI, 0, 0]).pair(ball(1, 14), look.eyes || '#ffd23c', GLOW(2.4), [0.068, 0.132, 0.142], [0, 0, 0], [0.034, 0.022, 0.018]).pair(ball(0.008, 8), '#1a0a00', SKIN, [0.066, 0.132, 0.159])
      .pair(cone(0.075, 0.36, 10), S1, SKIN, [0.28, 0.18, -0.03], [-0.25, 0.25, -1.28], [1, 1, 0.3]).pair(cone(0.045, 0.25, 10), '#d9786a', SKIN, [0.27, 0.176, -0.008], [-0.25, 0.25, -1.28], [1, 1, 0.26]);
    if (look.big) joint('hat', [0, 0.52, 0.06], 'body').add(ball(1, 14), '#efe4c4', HORN, [0, 0.13, 0.0], [0, 0, 0], [0.15, 0.1, 0.15]).pair(cone(0.03, 0.2, 8), '#d9c08c', HORN, [0.13, 0.2, 0], [0, 0, -0.7]);
    for (const [a, h2, d] of [['armR', 'hold', -1], ['armL', 'hold2', 1]]) { joint(a, [d * (0.2 + big * 0.04), 0.34, 0], 'body').add(pill(0.05 + big * 0.014, 0.14, 12), S1, SKIN, [d * 0.02, -0.1, 0], [0, 0, d * 0.12]).add(pill(0.044 + big * 0.012, 0.13, 12), S1, SKIN, [d * 0.04, -0.27, 0.05], [-0.55, 0, 0]).add(tube(0.058, 0.062, 0.07, 14), '#4a2c1a', LEATHER, [d * 0.04, -0.29, 0.065], [-0.55, 0, 0]).add(ball(1, 12), dark, SKIN, [d * 0.04, -0.37, 0.11], [0, 0, 0], [0.056, 0.06, 0.056]); joint(h2, [d * 0.04, -0.37, 0.12], a); }
    for (const [n, x] of [['legR', -0.1], ['legL', 0.1]]) joint(n, [x, 0.44, 0]).add(pill(0.062, 0.13, 12), S1, SKIN, [0, -0.12, 0.01], [0.15, 0, 0]).add(pill(0.046, 0.12, 12), S1, SKIN, [0, -0.28, 0]).add(ball(1, 12), dark, SKIN, [0, -0.405, 0.045], [0, 0, 0], [0.064, 0.036, 0.115]).add(tube(0.055, 0.06, 0.1, 12), '#7a6a55', CLOTH, [0, -0.31, 0]);
  });
}
/** Huge shoulders, knuckles on the floor, bright face. */
function ape(look, gear) {
  const F = look.fur || '#5d4a4a'; const F2 = '#a07a58'; const skin = look.skin === '#c98f6b' || !look.skin ? '#d23a34' : look.skin;
  return figure({ rim: 0xff7a3c, height: 1.62, kind: 'ape', gear, headFit: { p: [0, -0.03, 0], k: 1.45 } }, (joint) => {
    const b = joint('body', [0, 0.52, -0.05]).add(ball(1, 20), F, FUR, [0, 0.1, -0.08], [0, 0, 0], [0.26, 0.27, 0.25]).add(ball(1, 22), F, FUR, [0, 0.38, 0.04], [0.5, 0, 0], [0.39, 0.31, 0.28]);
    for (let i = 0; i < 40; i += 1) { const a = i * 2.4; const y = (i % 5) / 5; b.add(cone(0.065, 0.24, 7), i % 3 ? F2 : '#d8bb90', FUR, [Math.cos(a) * (0.4 - y * 0.16), 0.36 + y * 0.32, Math.sin(a) * (0.31 - y * 0.1) - 0.02], [Math.sin(a) * 1.9, 0, -Math.cos(a) * 1.9]); }
    joint('head', [0, 0.6, 0.3], 'body').add(ball(1, 20), F2, FUR, [0, 0.07, -0.02], [0, 0, 0], [0.19, 0.18, 0.18]).add(ball(1, 18), skin, SKIN, [0, -0.02, 0.19], [0.25, 0, 0], [0.095, 0.08, 0.18]).pair(ball(1, 14), '#3f73e0', SKIN, [0.068, 0.005, 0.19], [0.25, 0.1, 0], [0.042, 0.05, 0.14]).add(ball(1, 12), '#2a0f12', SKIN, [0, -0.005, 0.365], [0, 0, 0], [0.055, 0.036, 0.028])
      .add(ball(1, 14), '#160709', SKIN, [0, -0.1, 0.23], [0.2, 0, 0], [0.085, 0.04, 0.13]).pair(cone(0.022, 0.13, 8), '#f8efd2', HORN, [0.055, -0.08, 0.32], [Math.PI, 0, 0.1]).pair(cone(0.016, 0.07, 8), '#f8efd2', HORN, [0.05, -0.11, 0.3]).add(ball(1, 14), F, FUR, [0, 0.1, 0.14], [0, 0, 0], [0.145, 0.034, 0.06]).pair(ball(1, 12), look.eyes === '#ffd23f' || !look.eyes ? '#ff3b1c' : look.eyes, GLOW(3), [0.062, 0.062, 0.155], [0, 0, 0], [0.028, 0.02, 0.018]).pair(ball(1, 12), skin, SKIN, [0.2, 0.06, -0.02], [0, 0, 0], [0.028, 0.062, 0.045]);
    for (const [a, h2, d] of [['armR', 'hold', -1], ['armL', 'hold2', 1]]) { joint(a, [d * 0.36, 0.48, 0.06], 'body').add(pill(0.112, 0.26, 16), F, FUR, [d * 0.05, -0.2, 0.02], [0, 0, d * 0.12]).add(pill(0.098, 0.26, 16), F2, FUR, [d * 0.08, -0.52, 0.09], [-0.3, 0, 0]).add(ball(1, 14), '#4a2a2a', SKIN, [d * 0.08, -0.76, 0.17], [0, 0, 0], [0.105, 0.1, 0.12]); joint(h2, [d * 0.08, -0.76, 0.2], a); }
    for (const [n, x] of [['legR', -0.16], ['legL', 0.16]]) joint(n, [x, 0.5, -0.1]).add(pill(0.105, 0.16, 14), F, FUR, [0, -0.14, 0.02], [0.3, 0, 0]).add(pill(0.075, 0.14, 12), F, FUR, [0, -0.33, 0.02], [-0.2, 0, 0]).add(ball(1, 12), '#4a2a2a', SKIN, [0, -0.45, 0.08], [0, 0, 0], [0.092, 0.05, 0.16]);
  });
}
function blob(look, gear) {
  const c = look.skin || '#62c46a';
  return figure({ rim: 0xb6ff9c, height: 0.95, kind: 'blob', gear, headFit: { p: [0, 0.12, 0], k: 1.5 } }, (joint) => {
    const s = joint('body', [0, 0, 0]).add(turned([[0, 0], [0.46, 0], [0.5, 0.06], [0.42, 0.28], [0.34, 0.55], [0.2, 0.74], [0, 0.8]], 30), c, { rough: 0.08, glow: 0.18 });
    for (let i = 0; i < 12; i += 1) s.add(ball(1, 12), c, { rough: 0.05, glow: 0.4 }, [Math.cos(i * 2.4) * 0.4, 0.06 + (i % 4) * 0.12, Math.sin(i * 2.4) * 0.38], [0, 0, 0], 0.05 + (i % 3) * 0.02);
    s.add(tube(0.02, 0.02, 0.3, 8), '#efe4c4', HORN, [0.18, 0.42, 0.2], [0.6, 0, 0.8]).add(ball(0.035, 10), '#efe4c4', HORN, [0.08, 0.5, 0.29]);
    joint('head', [0, 0.42, 0.18], 'body').pair(ball(0.075, 16), '#ffffff', { rough: 0.1 }, [0.11, 0.07, 0.14]).pair(ball(0.036, 12), look.eyes || '#15121c', { rough: 0.05 }, [0.11, 0.065, 0.195]).add(ball(1, 16), '#12240f', SKIN, [0, -0.1, 0.19], [0, 0, 0], [0.16, 0.05, 0.05]);
    joint('armR', [-0.4, 0.27, 0.14], 'body').add(ball(1, 14), c, { rough: 0.08, glow: 0.2 }, [0, 0, 0.05], [0, 0, 0], [0.1, 0.08, 0.16]); joint('hold', [0, 0, 0.2], 'armR'); joint('armL', [0.4, 0.27, 0.14], 'body').add(ball(1, 14), c, { rough: 0.08, glow: 0.2 }, [0, 0, 0.05], [0, 0, 0], [0.1, 0.08, 0.16]); joint('hold2', [0, 0, 0.2], 'armL');
    joint('legR', [0, 0, 0]); joint('legL', [0, 0, 0]);
  });
}
function flyer(look, gear) {
  const F = look.fur || '#4a3a66';
  return figure({ rim: 0xff6ad5, height: 1.5, kind: 'flyer', gear, headFit: { p: [0, 0, 0], k: 1 } }, (joint) => {
    joint('body', [0, 0.95, 0]).add(ball(1, 18), F, FUR, [0, 0.05, 0], [0, 0, 0], [0.16, 0.2, 0.14]);
    beastHead(joint('head', [0, 0.2, 0.06], 'body'), { ...BEASTS.rat, fur: F, light: '#7a688f', ear: 'point', snout: 0.05, eye: look.eyes || '#ff3b2f' });
    for (const [a, d, h2] of [['armR', -1, 'hold'], ['armL', 1, 'hold2']]) { const s = joint(a, [d * 0.12, 0.13, 0], 'body'); s.add(tube(0.018, 0.014, 0.6, 8), F, SKIN, [d * 0.29, 0.1, 0], [0, 0, d * -1.25]); for (let i = 0; i < 4; i += 1) s.add(cone(0.12, 0.42 - i * 0.05, 4), look.cloth || '#8a3a5a', SKIN, [d * (0.13 + i * 0.13), -0.08 + i * 0.04, 0], [Math.PI, 0, d * 0.15], [1, 1, 0.08]); joint(h2, [d * 0.05, -0.25, 0.1], a); }
    for (const [n, x] of [['legR', -0.06], ['legL', 0.06]]) joint(n, [x, 0.82, 0]).add(pill(0.02, 0.1, 8), F, SKIN, [0, -0.06, 0]).add(cone(0.03, 0.07, 6), '#2a1a22', HORN, [0, -0.14, 0.02], [Math.PI, 0, 0]);
  });
}

/** Two feet, one long neck, no fear. */
function goose(look, gear) {
  const F = look.dyed || !look.foe ? look.fur || '#f1ede2' : '#f1ede2'; const F2 = '#c9c2b4'; const O = '#f08a24';
  const fig = figure({ rim: 0xff9a5c, height: 1.18, kind: 'goose', gear, animal: true, headFit: { p: [0, 0.4, 0.06], k: 0.66 } }, (joint) => {
    joint('body', [0, 0.48, 0]).add(ball(1, 24), F, FUR, [0, 0, -0.03], [-0.12, 0, 0], [0.2, 0.19, 0.29]).add(ball(1, 20), F, FUR, [0, 0.03, 0.15], [0, 0, 0], [0.155, 0.17, 0.15]);
    const hd = joint('head', [0, 0.1, 0.2], 'body');
    for (let i = 0; i < 9; i += 1) hd.add(ball(1, 14), F, FUR, [0, i * 0.052, Math.sin(i * 0.5) * 0.045], [0, 0, 0], [0.075 - i * 0.0025, 0.055, 0.075 - i * 0.0025]);
    hd.add(ball(1, 18), F, FUR, [0, 0.49, 0.03], [0, 0, 0], [0.085, 0.08, 0.1]).add(cone(0.05, 0.16, 10), O, HORN, [0, 0.475, 0.18], [Q + 0.12, 0, 0], [1, 1, 0.62]).add(block(0.05, 0.008, 0.11, 0.003), '#5a1f1f', SKIN, [0, 0.462, 0.16], [0.12, 0, 0]).add(ball(1, 10), O, HORN, [0, 0.525, 0.11], [0, 0, 0], [0.03, 0.03, 0.03])
      .pair(ball(1, 12), look.foe ? '#ff3b2f' : '#ffcf2e', GLOW(look.foe ? 1.8 : 0.5), [0.062, 0.51, 0.075], [0, 0.4, 0], [0.018, 0.02, 0.014]).pair(block(0.05, 0.013, 0.02, 0.005), '#4a3a34', FUR, [0.052, 0.537, 0.085], [0, 0, 0.42]);
    joint('hold', [0.02, 0.465, 0.24], 'head');
    const t = joint('tail', [0, 0.05, -0.28], 'body'); for (let i = -2; i <= 2; i += 1) t.add(cone(0.05, 0.17, 6), i % 2 ? F2 : F, FUR, [i * 0.035, 0.04, -0.03], [-1.0, 0, i * 0.22], [1, 1, 0.5]);
    for (const [a, d, h2] of [['armR', -1, null], ['armL', 1, 'hold2']]) { const s = joint(a, [d * 0.17, 0.08, 0.06], 'body').add(ball(1, 16), F, FUR, [d * 0.03, -0.03, -0.08], [0.25, 0, d * 0.12], [0.05, 0.13, 0.2]); for (let i = 0; i < 4; i += 1) s.add(ball(1, 10), i % 2 ? F2 : F, FUR, [d * 0.045, -0.06 - i * 0.022, -0.2 - i * 0.025], [0.3, 0, 0], [0.02, 0.035, 0.09]); if (h2) joint(h2, [d * 0.06, -0.05, 0.1], a); }
    for (const [n, x] of [['legR', -0.085], ['legL', 0.085]]) joint(n, [x, 0.33, 0]).add(pill(0.05, 0.06, 12), F, FUR, [0, -0.03, 0]).add(tube(0.02, 0.018, 0.22, 10), O, SKIN, [0, -0.18, 0]).add(cone(0.09, 0.17, 3), O, SKIN, [0, -0.305, 0.05], [-Q, 0, 0], [1, 1, 0.22]);
  });
  return fig;
}

/** Six legs and too many eyes. */
function bug(look, gear) {
  const F = look.fur && look.fur !== '#6e5238' ? look.fur : '#5a3340'; const F2 = '#a2503c';
  return figure({ rim: 0xff5a4a, height: 0.8, kind: 'bug', gear, animal: true, headFit: { p: [0, -0.06, 0], k: 1 } }, (joint) => {
    const b = joint('body', [0, 0.4, 0]).add(ball(1, 20), F, HORN, [0, 0.08, -0.32], [0.2, 0, 0], [0.3, 0.26, 0.38]).add(ball(1, 18), F2, HORN, [0, 0.02, 0.08], [0, 0, 0], [0.2, 0.16, 0.22]); for (let i = 0; i < 4; i += 1) b.add(ringG(0.27 - i * 0.03, 0.018, Math.PI, 16), F2, HORN, [0, 0.09, -0.18 - i * 0.12], [0.1, 0, 0]);
    joint('head', [0, 0.04, 0.3], 'body').add(ball(1, 16), F, HORN, [0, 0.03, 0.02], [0, 0, 0], [0.14, 0.12, 0.13]).pair(ball(0.035, 10), '#ff3b2f', GLOW(2.6), [0.06, 0.07, 0.12]).pair(ball(0.022, 10), '#ff3b2f', GLOW(2.6), [0.1, 0.1, 0.08]).pair(ball(0.018, 10), '#ff3b2f', GLOW(2.6), [0.03, 0.11, 0.11]).pair(cone(0.03, 0.17, 8), '#e6d9b4', HORN, [0.06, -0.06, 0.16], [2.3, 0, 0.35]).pair(tube(0.006, 0.01, 0.34, 6), F, HORN, [0.07, 0.24, 0.08], [0.5, 0, -0.4]);
    joint('hold', [0, 0, 0.2], 'head'); joint('tail', [0, 0.1, -0.6], 'body');
    for (const [n, d, zs] of [['armR', -1, [0.18, -0.1]], ['armL', 1, [0.02]], ['legR', -1, [0.03]], ['legL', 1, [0.18, -0.1]]]) { const s = joint(n, [d * 0.14, 0.42, 0]); for (const z of zs) s.add(pill(0.026, 0.34, 8), F, HORN, [d * 0.17, 0.08, z], [0, 0, d * -1.0]).add(pill(0.02, 0.46, 8), F2, HORN, [d * 0.42, -0.12, z], [0, 0, d * 0.42]); }
    joint('hold2', [0, 0, 0.1], 'armL');
  });
}
/** Make whoever a plan (plan.js) describes. */
export function makeFigure({ body, look = {}, gear = [], seed = 0 }) {
  if (body === 'human') return human({ ...look, skin: look.bones ? '#e2d9bd' : look.skin || SKINS[seed % SKINS.length], hair: look.hair || HAIRS[(seed >> 3) % HAIRS.length], style: look.bones ? 'bald' : look.style || Object.keys(HAIR)[(seed >> 6) % 5], broad: look.broad || 1 }, gear);
  if (body === 'goblin') return goblin(look, gear);
  if (body === 'ape') return ape(look, gear);
  if (body === 'blob') return blob(look, gear);
  if (body === 'flyer') return flyer(look, gear);
  if (body === 'bug') return bug(look, gear);
  if (body.startsWith('goose')) return goose(look, gear);
  const [sort, stance] = body.split('-');
  if (stance === 'folk') return upright(BEASTS[sort] ? sort : 'dog', gear, { ...(look.fur && !look.foe ? { fur: look.fur } : {}), ...(look.light ? { light: look.light } : {}), shirt: look.shirt });
  return quadruped(BEASTS[sort] ? sort : 'rat', gear, { rim: look.foe ? 0xff5a4a : 0xff9a5c, look: { ...(look.fur && (!look.foe || look.dyed) ? { fur: look.fur } : {}), ...(look.light ? { light: look.light } : {}), ...(look.foe ? { eye: '#ff3b2f' } : {}) } });
}

// ------------------------------------------------------------------ posing
export const REST = () => ({ walk: 0, step: 0, swing: 0, wind: 0, aim: 0, cast: 0, hurt: 0, guard: 0, fall: 0, hop: 0, daze: 0, prone: 0, shiver: 0 });
/** Put a figure in its pose for this moment. `a` holds how much of each action it is in, 0 to 1. */
export function pose(fig, t, a) {
  const toward = fig.userData.side || 1; // which way to open the stance, so a foe's chest faces the camera too
  const { j, lean, phase, base, animal, both, shield, kind, robed } = fig.userData;
  const sw = Math.sin(a.step * Math.PI * 2); const w = a.walk; const br = Math.sin(t * 2.1 + phase); const cold = a.shiver * Math.sin(t * 46) * 0.02;
  j.head.rotation.set(-a.hurt * 0.4 + a.daze * 0.3 + br * 0.02, Math.sin(t * 0.7 + phase * 3) * 0.2 * (1 - w) * (1 - a.wind) * (1 - a.aim), Math.sin(t * 5 + 1) * 0.28 * a.daze);
  if (animal) {
    j.body.position.y = base.body.y + br * 0.005 - a.guard * 0.04; j.body.rotation.set(a.wind * -0.32 + a.swing * 0.22 - a.hurt * 0.2, cold * 3, 0);
    for (const [n, d] of [['armR', 1], ['legL', 1], ['armL', -1], ['legR', -1]]) j[n].rotation.set(sw * 0.7 * w * d + (n.startsWith('arm') ? -a.wind * 0.8 - a.swing * 0.9 : a.wind * 0.3), 0, 0);
    if (j.tail) j.tail.rotation.set(0, Math.sin(t * 2.6 + phase) * 0.35, 0);
    j.head.rotation.x += a.swing * 0.35 - a.wind * 0.25; j.hold.rotation.set(0.05, -1.15 + a.swing * 1.5, 0.1); j.hold2.rotation.set(0.1, 0.5, 0);
  } else {
    const goblin = kind === 'goblin'; const heavy = kind === 'ape'; const ready = heavy ? 0 : robed ? 0.35 : 1;
    j.body.position.y = base.body.y + br * 0.007 + Math.abs(Math.cos(a.step * Math.PI * 2)) * 0.035 * w - 0.035 * ready - a.guard * 0.07;
    j.body.rotation.set(0.1 * ready + w * 0.1 + a.guard * 0.18 - a.hurt * 0.4, -0.42 * ready * toward + sw * 0.1 * w - a.wind * 0.55 + a.swing * 0.85 + a.aim * 0.25 + cold * 3, Math.sin(t * 5) * 0.12 * a.daze);
    j.head.rotation.y += 0.2 * ready * toward + a.wind * 0.5 - a.swing * 0.7 - a.aim * 0.2;
    // legs in a fighting stance, one forward
    j.legR.rotation.set(sw * 0.65 * w + 0.32 * ready * (1 - w), 0, -0.13 * ready); j.legL.rotation.set(-sw * 0.65 * w - 0.38 * ready * (1 - w) - a.swing * 0.25, 0, 0.13 * ready);
    if (j.kneR) { j.kneR.rotation.x = 0.3 + Math.max(0, -sw) * 0.7 * w; j.kneL.rotation.x = 0.28 + Math.max(0, sw) * 0.7 * w; }
    if (heavy) { j.armR.rotation.set(-sw * 0.5 * w - a.wind * 2.5 + a.swing * 1.0, 0, -0.1); j.armL.rotation.set(sw * 0.5 * w - a.wind * 2.5 + a.swing * 1.0, 0, 0.1); }
    else {
      const up = goblin ? 0.5 : 0.35;
      j.armR.rotation.set(-up - sw * 0.35 * w - a.wind * 2.1 + a.swing * 0.55 - a.aim * 1.12 - a.cast * 1.25 + a.hurt * 0.5, a.swing * 0.3, -0.16 - a.wind * 0.25 - a.hurt * 0.5);
      j.armL.rotation.set(-(shield || both ? 0.75 : up) + sw * 0.35 * w - a.guard * 0.75 - (both ? a.wind * 1.7 - a.swing * 0.5 : 0) - a.aim * (both ? 0.75 : 0.35) - a.cast * 1.25 + a.hurt * 0.4, both ? -0.55 : 0, 0.16 + a.hurt * 0.5 - (both ? 0.3 : 0));
      if (j.elbR) { j.elbR.rotation.set(-1.05 + a.swing * 0.9 + a.aim * 0.95 + a.cast * 0.8 - a.wind * 0.35, 0, 0); j.elbL.rotation.set(-1.15 - a.guard * 0.35 + a.aim * (both ? 0.55 : 0) + a.cast * 0.9 + (both ? a.swing * 0.5 : 0), 0, both ? 0.35 : 0); }
    }
    // keep a weapon pointing forward and up whatever the arm is doing, and a shield's face to the front
    if (j.elbR) { j.hold.rotation.set(1.05 + a.swing * 0.35 - a.wind * 0.3 + a.aim * 0.62 - 0.0, 0.42 * (1 - a.aim), 0); j.hold2.rotation.set(1.75 + a.guard * 0.95, 0.4, 0); } else { j.hold.rotation.set(-0.25 + a.swing * 0.5, heavy ? 0 : 0.4, 0); j.hold2.rotation.set(0.3, 0.3, 0); }
    if (j.cape) j.cape.rotation.set(0.12 + w * 0.5 + Math.sin(t * 1.9 + phase) * 0.05 + a.swing * 0.3, 0, Math.sin(t * 1.3 + phase) * 0.03);
    if (kind === 'flyer') { const f = Math.sin(t * 11 + phase); j.armR.rotation.set(0, 0, f * 0.6); j.armL.rotation.set(0, 0, -f * 0.6); j.body.position.y = base.body.y + Math.sin(t * 2.2) * 0.07; j.legR.rotation.set(0, 0, 0); j.legL.rotation.set(0, 0, 0); }
    if (kind === 'blob') { j.body.rotation.set(0, 0, 0); j.body.position.y = 0; j.body.scale.set(1 + br * 0.025 + a.swing * 0.12, 1 - br * 0.03 - a.wind * 0.2 + a.swing * 0.12, 1 + br * 0.025 + a.swing * 0.2); j.head.rotation.set(0, 0, 0); }
  }
  const down = Math.max(a.fall, a.prone * 0.86);
  lean.rotation.x = down * -1.45; lean.position.y = down * 0.1 + a.hop * 0.35; lean.position.x = cold;
}
