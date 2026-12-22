// The place a fight happens in: a patch of dungeon with a back wall, dressed to suit the room, and a model
// for everything a stunt can leave lying about (kit/parts.js PROPS).
import * as THREE from '../../vendor/three.module.min.js';
import { Sculpt, clay, inked, ball, block, pill, tube, cone, ringG, turned, STONE, METAL, RUST, CLOTH, GLOW } from './clay.js';
import { WOOD } from './models.js';
import { DRESS_TWO, LOOK_TWO } from './scene-two.js';
import { DRESS_THREE, LOOK_THREE } from './scene-three.js';

const Q = Math.PI / 2; const SLAB = { rough: 0.9, grain: 0.3 };
const rnd = (seed) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

/** theme: [stone, dark stone, floor, lichen or lamp glow, key light, fill light, fog] */
export const LOOK = {
  hall: ['#5d6472', '#3b4152', '#4a4f60', '#3dffb0', '#ffc98a', '#36e0a8', '#0d1a22'],
  books: ['#5b4a52', '#38303f', '#6a4a35', '#ffb14a', '#ffc27a', '#a45cff', '#1a1020'],
  kitchen: ['#6b5348', '#40303a', '#5c5258', '#ff7a3c', '#ffb878', '#ff4fa0', '#1f1018'],
  pipes: ['#4b5a63', '#2c3742', '#3f4852', '#ff9d2e', '#ffc070', '#28c8ff', '#0b1820'],
  den: ['#6a4a4a', '#3d2834', '#57434a', '#ff4a7a', '#ffab70', '#c04cff', '#220d1c'],
  grand: ['#5a4f7c', '#352c52', '#4a4068', '#c77dff', '#ffd08a', '#5c8cff', '#150e2a'],
  ice: ['#5f7f92', '#34505f', '#6d8c9c', '#7fe3ff', '#dff4ff', '#4aa8ff', '#0b1c28'],
  office: ['#6a6a78', '#444454', '#54586a', '#9ad0ff', '#fff0d0', '#8a6cff', '#14141f'],
  station: ['#4f6470', '#2c3b46', '#4a525c', '#ffd23c', '#ffe0a8', '#3c9cff', '#0c151d'],
  fair: ['#7a4a5c', '#472a40', '#7a5a44', '#ff5a9a', '#ffc27a', '#4ad8ff', '#1f0f1e'],
  laundry: ['#6a7f9c', '#405070', '#7f93a8', '#6ad0ff', '#ffe6c0', '#6a7cff', '#101a2a'],
  garden: ['#5a6a4a', '#33422e', '#5c4a34', '#a6ff5a', '#ffe2a0', '#3ce0a0', '#10200f'],
  stage: ['#6e3a3a', '#40202a', '#7a5236', '#ffb14a', '#ffe0a8', '#ff4a6a', '#1c0b10'],
  ...LOOK_TWO,
  ...LOOK_THREE,
};

function wall(s, L, R) { // three arches of rough blocks, lichen in the joints
  const [stone, dark] = L; const lichen = ['#2fe39a', '#25c8a8', '#7dffb0'];
  for (let row = 0; row < 9; row += 1) for (let i = -8; i <= 8; i += 1) {
    const x = i * 0.92 + (row % 2) * 0.46 + (R() - 0.5) * 0.05; const y = row * 0.47 + 0.23;
    const inArch = [-3.6, 0, 3.6].some((ax) => Math.abs(x - ax) < 1.0 && y < 2.15 + Math.sqrt(Math.max(0, 1 - ((x - ax) / 1.0) ** 2)) * 0.75);
    if (!inArch) s.add(block(0.88, 0.43, 0.5, 0.05), R() < 0.25 ? dark : stone, SLAB, [x, y, -3.1 + R() * 0.1], [0, (R() - 0.5) * 0.05, 0]);
  }
  for (const ax of [-3.6, 0, 3.6]) {
    for (let i = 0; i <= 10; i += 1) { const a = (i / 10) * Math.PI; s.add(block(0.36, 0.3, 0.72, 0.05), i % 2 ? stone : dark, STONE, [ax + Math.cos(a) * 1.12, 2.0 + Math.sin(a) * 0.95, -2.98], [0, 0, a]); }
    for (const d of [1, -1]) { for (let i = 0; i < 4; i += 1) s.add(block(0.42, 0.48, 0.74, 0.06), i % 2 ? dark : stone, STONE, [ax + d * 1.16, 0.25 + i * 0.5, -2.98]); s.add(block(0.56, 0.18, 0.86, 0.05), stone, STONE, [ax + d * 1.16, 0.08, -2.95]); }
    s.add(block(4.2, 4.6, 0.1, 0.02), '#050409', CLOTH, [ax, 1.5, -5.2]);
  }
  // lichen grows in patches, thick at the middle
  for (let c = 0; c < 13; c += 1) { const cx = (R() - 0.5) * 12; const cy = R() * 3.2; for (let i = 0; i < 12; i += 1) { const a = R() * 6.28; const d = R() * 0.42; const r = 0.05 * (1.15 - d * 1.8) + 0.008; s.add(ball(1, 7), lichen[i % 3], GLOW(0.35 + (0.42 - d) * 1.6), [cx + Math.cos(a) * d * 1.4, cy + Math.sin(a) * d, -2.78], [0, 0, a], [r * 1.5, r, 0.025]); } }
}
function floor(s, L, R) {
  const [, dark, fl] = L;
  s.add(block(16, 0.3, 9, 0.05), dark, STONE, [0, -0.2, 0.4]);
  for (let x = -7; x <= 7; x += 1) for (let z = -2; z <= 3; z += 1) s.add(block(1.0 + (R() - 0.5) * 0.04, 0.1, 1.0, 0.035), R() < 0.3 ? dark : fl, SLAB, [x * 1.03 + (z % 2) * 0.3, -0.055 + (R() - 0.5) * 0.02, z * 1.03], [0, (R() - 0.5) * 0.05, 0]);
}
const DRESS = {
  ...DRESS_TWO,
  ...DRESS_THREE,
  hall(s, L, R) { for (const x of [-1.8, 1.8, 5.4, -5.4]) { s.add(block(0.09, 0.5, 0.09, 0.02), '#3a3f4a', METAL, [x, 2.25, -2.66]).add(turned([[0, 0], [0.09, 0.02], [0.15, 0.16], [0.13, 0.16], [0, 0.05]], 14), '#6b5a3a', METAL, [x, 2.45, -2.55]).add(cone(0.1, 0.34, 8), '#ffb030', GLOW(3.2), [x, 2.75, -2.55]); } for (let i = 0; i < 9; i += 1) s.add(block(0.22 + R() * 0.2, 0.16, 0.24, 0.05), L[1], STONE, [(R() - 0.5) * 11, 0.07, -2.3 - R() * 0.2], [0, R() * 3, R() * 0.4]); },
  books(s, L, R) { const C = ['#b03a2e', '#2e6aa8', '#e0a83a', '#4a8a4a', '#7a3f9c', '#d9cdb4', '#2f8f8a']; for (const x of [-5.1, -1.8, 1.8, 5.1]) { s.add(block(1.5, 2.9, 0.34, 0.03), '#5a3620', WOOD, [x, 1.45, -2.6]); for (let r = 0; r < 5; r += 1) { s.add(block(1.36, 0.45, 0.1, 0.01), '#1d1218', CLOTH, [x, 0.42 + r * 0.55, -2.46]); let at = x - 0.62; while (at < x + 0.58) { const w = 0.06 + R() * 0.07; const h = 0.28 + R() * 0.13; s.add(block(w, h, 0.16, 0.012), C[Math.floor(R() * 7)], CLOTH, [at + w / 2, 0.22 + r * 0.55 + h / 2, -2.4], [0, 0, R() < 0.12 ? 0.22 : 0]); at += w + 0.006; } } } for (let i = 0; i < 12; i += 1) s.add(block(0.26, 0.06, 0.2, 0.012), C[i % 7], CLOTH, [(R() - 0.5) * 10, 0.03 + (i % 3) * 0.055, -1.9 - R() * 0.4], [0, R() * 3, 0]); },
  kitchen(s, L, R) { s.add(block(4.4, 0.95, 0.7, 0.05), '#8a5230', WOOD, [0, 0.47, -2.35]).add(block(4.7, 0.09, 0.9, 0.03), '#d9a45a', WOOD, [0, 0.98, -2.35]); for (let i = 0; i < 9; i += 1) s.add(block(0.52, 0.06, 1.0, 0.02), i % 2 ? '#f4efe6' : '#d8362c', CLOTH, [-2.08 + i * 0.52, 2.55, -2.3], [0.5, 0, 0]); for (const x of [-2.3, 2.3]) s.add(tube(0.05, 0.05, 2.6, 10), '#6d7886', METAL, [x, 1.3, -2.05]); for (let i = 0; i < 4; i += 1) s.add(tube(0.2, 0.17, 0.26, 16), '#9aa4ae', METAL, [-1.5 + i, 1.15, -2.35]).add(ball(1, 10), ['#ff7a3c', '#ffd23c', '#7dff6a', '#ff5a9a'][i], GLOW(0.8), [-1.5 + i, 1.27, -2.35], [0, 0, 0], [0.17, 0.05, 0.17]); void L; void R; },
  pipes(s, L, R) { for (const [y, r, c] of [[2.95, 0.17, '#a5613a'], [2.5, 0.1, '#6d7886'], [0.45, 0.13, '#7d5a3a']]) { s.add(tube(r, r, 14, 16), c, RUST, [0, y, -2.55], [0, 0, Q]); for (let i = -4; i <= 4; i += 1) s.add(tube(r * 1.28, r * 1.28, 0.12, 16), '#4a505c', METAL, [i * 1.6 + 0.4, y, -2.55], [0, 0, Q]); } for (const x of [-1.8, 1.9, 5.2]) s.add(tube(0.11, 0.11, 2.4, 14), '#a5613a', RUST, [x, 1.6, -2.5]).add(ringG(0.22, 0.032, Math.PI * 2, 22), '#d8362c', METAL, [x, 1.5, -2.32]).add(block(0.4, 0.035, 0.03, 0.01), '#d8362c', METAL, [x, 1.5, -2.32], [0, 0, 0.4]); s.add(block(0.5, 0.7, 0.24, 0.04), '#e0a21c', METAL, [-3.6, 1.4, -2.6]).add(ball(0.05, 10), '#ff3a2a', GLOW(4), [-3.6, 1.62, -2.45]); void L; void R; },
  den(s, L, R) { for (let i = 0; i < 12; i += 1) s.add(cone(0.16 + R() * 0.18, 0.7 + R() * 1.1, 8), L[1], STONE, [(R() - 0.5) * 12, 0.3, -2.45 + R() * 0.2], [R() * 0.2, R() * 3, (R() - 0.5) * 0.3]); for (let i = 0; i < 12; i += 1) s.add(cone(0.14 + R() * 0.16, 0.7 + R() * 0.8, 8), L[1], STONE, [(R() - 0.5) * 12, 3.9, -2.4 + R() * 0.3], [Math.PI, 0, 0]); for (let i = 0; i < 16; i += 1) s.add(pill(0.028, 0.24, 8), '#e6d9b4', WOOD, [(R() - 0.5) * 10, 0.04, -1.8 - R() * 0.6], [Q, 0, R() * 3]); for (const x of [-1.7, 1.9]) s.add(ball(1, 12), '#d9c79a', CLOTH, [x, 0.12, -2.2], [0, 0, 0], [0.75, 0.2, 0.45]); },
  ice(s, L, R) { for (const x of [-5.1, -1.8, 1.8, 5.1]) { s.add(block(2.1, 2.9, 0.5, 0.05), '#c4d3da', METAL, [x, 1.45, -2.6]).add(block(1.86, 2.4, 0.06, 0.02), '#9fe8ff', { rough: 0.05, glow: 0.5 }, [x, 1.5, -2.33]).add(block(0.05, 2.4, 0.09, 0.02), '#6d7886', METAL, [x, 1.5, -2.3]).add(block(2.1, 0.3, 0.52, 0.04), '#2f7fd0', CLOTH, [x, 2.95, -2.58]); for (let r = 0; r < 3; r += 1) for (let i = 0; i < 4; i += 1) s.add(block(0.26, 0.3 + R() * 0.16, 0.05, 0.02), ['#ff7a3c', '#ffd23c', '#e9e6df', '#d8362c', '#4a9a4a'][Math.floor(R() * 5)], CLOTH, [x - 0.68 + i * 0.45, 0.72 + r * 0.72, -2.31]); } for (let i = 0; i < 26; i += 1) s.add(cone(0.05 + R() * 0.05, 0.25 + R() * 0.5, 6), '#c4f6ff', { rough: 0.05, glow: 0.45 }, [(R() - 0.5) * 12, 3.45, -2.4 + R() * 0.2], [Math.PI, 0, 0]); for (let i = 0; i < 9; i += 1) s.add(ball(1, 14), '#eefaff', CLOTH, [(R() - 0.5) * 11, 0.02, -2.0 - R() * 0.4], [0, 0, 0], [0.5 + R() * 0.4, 0.1, 0.3]); void L; },
  office(s, L, R) { for (const x of [-4.8, -1.6, 1.6, 4.8]) { s.add(block(2.5, 1.5, 0.12, 0.03), '#7f8798', CLOTH, [x, 0.75, -2.7]).add(block(2.56, 0.07, 0.18, 0.02), '#b9bec7', METAL, [x, 1.53, -2.7]).add(block(1.9, 0.07, 0.7, 0.02), '#c9a87a', WOOD, [x, 0.78, -2.3]); for (const d of [-0.8, 0.8]) s.add(block(0.07, 0.75, 0.6, 0.02), '#6d7886', METAL, [x + d, 0.38, -2.3]); s.add(block(0.62, 0.44, 0.1, 0.03), '#2b2a33', CLOTH, [x - 0.2, 1.13, -2.4]).add(block(0.54, 0.35, 0.02, 0.01), R() < 0.5 ? '#6ad0ff' : '#8dffb0', GLOW(1.1), [x - 0.2, 1.13, -2.34]); for (let i = 0; i < 5; i += 1) s.add(block(0.3, 0.025, 0.22, 0.005), '#efe9dc', CLOTH, [x + 0.55, 0.83 + i * 0.03, -2.3], [0, (R() - 0.5) * 0.5, 0]); for (let i = 0; i < 4; i += 1) s.add(block(0.16, 0.16, 0.015, 0.005), ['#ffe14a', '#ff8ab0', '#8dff9a'][i % 3], CLOTH, [x - 0.9 + i * 0.22 + 0.7, 1.32 - (i % 2) * 0.2, -2.63], [0, 0, (R() - 0.5) * 0.3]); } for (const x of [-3.2, 0, 3.2]) s.add(block(1.7, 0.08, 0.35, 0.02), '#f4fbff', GLOW(1.8), [x, 3.55, -2.4]); for (let i = 0; i < 16; i += 1) s.add(block(0.28, 0.01, 0.2, 0.004), '#efe9dc', CLOTH, [(R() - 0.5) * 10, 0.012, -1.7 - R() * 0.5], [0, R() * 3, 0]); void L; },
  station(s, L, R) { for (let i = -7; i <= 7; i += 1) for (let r = 0; r < 3; r += 1) s.add(block(0.76, 0.36, 0.08, 0.025), (i + r) % 5 ? '#d9e2dc' : '#b9c6c0', { rough: 0.25 }, [i * 0.8, 0.95 + r * 0.4, -2.68]); s.add(block(12.4, 0.16, 0.1, 0.02), '#2f6aa8', { rough: 0.25 }, [0, 0.66, -2.67]).add(block(12.4, 0.16, 0.1, 0.02), '#2f6aa8', { rough: 0.25 }, [0, 2.12, -2.67]); for (const x of [-3.7, 3.7]) s.add(ringG(0.55, 0.12, Math.PI * 2, 32), '#d8362c', { rough: 0.3 }, [x, 1.45, -2.56]).add(block(1.5, 0.28, 0.08, 0.02), '#24407a', { rough: 0.3 }, [x, 1.45, -2.5]); s.add(block(2.6, 0.62, 0.16, 0.03), '#1a1a20', METAL, [0, 2.75, -2.5]); for (let i = 0; i < 11; i += 1) s.add(block(0.12, 0.2 + (i % 2) * 0.1, 0.03, 0.01), '#ffb02a', GLOW(2.4), [-1.0 + i * 0.2, 2.75, -2.41]); s.add(block(12, 0.03, 0.34, 0.01), '#ffd23c', { rough: 0.6 }, [0, 0.012, -1.75]); for (const x of [-1.6, 1.4]) s.add(block(1.5, 0.08, 0.45, 0.03), '#a06a38', WOOD, [x, 0.46, -2.25]).add(block(0.08, 0.44, 0.4, 0.02), '#3a3f4a', METAL, [x - 0.6, 0.22, -2.25]).add(block(0.08, 0.44, 0.4, 0.02), '#3a3f4a', METAL, [x + 0.6, 0.22, -2.25]); void L; void R; },
  fair(s, L, R) { const C = ['#ff4a7a', '#ffd23c', '#4ad8ff', '#8dff3c', '#ff8a3c']; for (const x of [-3.8, 0, 3.8]) { s.add(block(2.7, 0.95, 0.5, 0.04), x ? '#2f6aa8' : '#a3243c', WOOD, [x, 0.47, -2.45]); for (let i = 0; i < 9; i += 1) s.add(block(0.32, 0.07, 1.0, 0.02), i % 2 ? '#f4efe6' : '#d8362c', CLOTH, [x - 1.28 + i * 0.32, 2.5, -2.35], [0.5, 0, 0]); for (const d of [-1.3, 1.3]) s.add(tube(0.05, 0.05, 2.6, 10), '#e0a83a', METAL, [x + d, 1.3, -2.1]); for (let i = 0; i < 5; i += 1) s.add(ball(0.15, 12), C[(i + 2) % 5], CLOTH, [x - 0.9 + i * 0.45, 1.13, -2.45]).add(ball(0.09, 10), C[i], CLOTH, [x - 0.9 + i * 0.45, 1.34, -2.45]); } for (let i = 0; i < 34; i += 1) { const x = -6 + i * 0.36; s.add(ball(0.06, 8), C[i % 5], GLOW(3), [x, 3.35 - Math.sin(((i % 11) / 11) * Math.PI) * 0.4, -2.2]); } for (let i = 0; i < 30; i += 1) s.add(block(0.06, 0.01, 0.04, 0.002), C[i % 5], CLOTH, [(R() - 0.5) * 10, 0.012, -1.4 - R() * 0.8], [0, R() * 3, 0]); void L; },
  laundry(s, L, R) { const C = ['#ff8ab0', '#ffd23c', '#6ad0ff', '#e9e6df', '#8d6aff']; for (const [y, k] of [[0.62, 0], [1.86, 1]]) for (let i = -4; i <= 4; i += 1) { const x = i * 1.28; s.add(block(1.2, 1.18, 0.6, 0.06), '#e4eaf0', { rough: 0.3 }, [x, y, -2.6]).add(ringG(0.36, 0.06, Math.PI * 2, 28), '#8f9aa8', METAL, [x, y - 0.06, -2.28]).add(ball(1, 18), '#5fb8e8', { rough: 0.05, glow: 0.35 }, [x, y - 0.06, -2.31], [0, 0, 0], [0.33, 0.33, 0.05]).add(block(0.5, 0.09, 0.03, 0.01), '#2b3a52', CLOTH, [x - 0.2, y + 0.45, -2.29]).add(ball(0.04, 8), (i + k) % 3 ? '#8dff3c' : '#ff4a3a', GLOW(2.6), [x + 0.38, y + 0.45, -2.28]); for (let q = 0; q < 3; q += 1) s.add(ball(1, 10), C[Math.floor(R() * 5)], CLOTH, [x + (R() - 0.5) * 0.3, y - 0.12 + (R() - 0.5) * 0.24, -2.27], [0, 0, R() * 3], [0.13, 0.07, 0.03]); } for (let i = 0; i < 26; i += 1) { const r = 0.05 + R() * 0.14; s.add(ball(r, 12), '#eefaff', { rough: 0.05, glow: 0.25 }, [(R() - 0.5) * 11, r * 0.7, -1.9 - R() * 0.3]); } void L; },
  garden(s, L, R) { const G = ['#3f8f3a', '#2c6a34', '#6cc04a', '#8fd84a']; for (let i = 0; i < 90; i += 1) { const x = (R() - 0.5) * 12.4; const y = 0.2 + R() * 3.2; s.add(ball(1, 7), G[i % 4], CLOTH, [x, y, -2.62 + R() * 0.24], [R() * 3, R() * 3, 0], [0.26 + R() * 0.18, 0.08, 0.17]); } for (let i = 0; i < 16; i += 1) { const x = (R() - 0.5) * 12; const y = 0.7 + R() * 2.4; const f = ['#ff5a9a', '#ffd23c', '#c77dff', '#ff8a3c'][i % 4]; for (let q = 0; q < 5; q += 1) s.add(ball(1, 7), f, CLOTH, [x + Math.cos(q * 1.257) * 0.09, y + Math.sin(q * 1.257) * 0.09, -2.3], [0, 0, 0], [0.065, 0.065, 0.025]); s.add(ball(0.045, 8), '#fff2a0', GLOW(1), [x, y, -2.27]); } for (const x of [-4.4, -1.5, 1.5, 4.4]) { s.add(block(2.4, 0.42, 0.55, 0.04), '#8a5a30', WOOD, [x, 0.21, -2.2]).add(block(2.2, 0.1, 0.42, 0.03), '#3a2a1c', CLOTH, [x, 0.42, -2.2]); for (let i = 0; i < 6; i += 1) s.add(cone(0.09, 0.34 + R() * 0.3, 6), G[i % 4], CLOTH, [x - 0.95 + i * 0.38, 0.62, -2.2], [0, 0, (R() - 0.5) * 0.4]); } void L; },
  stage(s, L, R) { for (let i = -13; i <= 13; i += 1) s.add(tube(0.24, 0.27, 3.7, 10), i % 2 ? '#a01c2c' : '#7d1422', CLOTH, [i * 0.46, 1.85, -2.62 + (i % 2) * 0.1]); for (let i = -6; i <= 6; i += 1) s.add(ball(1, 14), '#b8283a', CLOTH, [i * 1.0, 3.45, -2.3], [0, 0, 0], [0.56, 0.42, 0.14]).add(ball(0.07, 8), '#f2b632', METAL, [i * 1.0 + 0.5, 3.2, -2.18]); s.add(block(12.6, 0.12, 0.2, 0.03), '#f2b632', METAL, [0, 3.86, -2.25]); for (let i = -5; i <= 5; i += 1) s.add(block(0.3, 0.14, 0.2, 0.03), '#2b2a33', METAL, [i * 1.05, 0.07, -1.95]).add(ball(0.07, 8), '#ffe6a0', GLOW(3.4), [i * 1.05, 0.15, -2.02]); for (const x of [-3.4, 3.4]) { s.add(ball(1, 16), '#efe4c4', { rough: 0.4 }, [x, 2.2, -2.28], [0, 0, x > 0 ? 0.2 : -0.2], [0.3, 0.38, 0.1]); s.add(ringG(0.13, 0.03, 3.1, 14), '#2b2a33', CLOTH, [x, 2.06, -2.17], [0, 0, x > 0 ? Math.PI : 0]); for (const d of [-0.1, 0.1]) s.add(ball(0.04, 8), '#2b2a33', CLOTH, [x + d, 2.3, -2.17]); } void L; void R; },
  grand(s, L, R) { for (const x of [-1.8, 1.8, -5.4, 5.4]) { s.add(tube(0.26, 0.3, 3.6, 18), '#8a7ab8', STONE, [x, 1.8, -2.35]).add(tube(0.4, 0.3, 0.24, 18), '#f2b632', METAL, [x, 3.5, -2.35]).add(tube(0.36, 0.42, 0.24, 18), '#f2b632', METAL, [x, 0.12, -2.35]).add(block(0.55, 1.5, 0.04, 0.015), '#7d2fb8', CLOTH, [x, 2.4, -2.02]).add(ball(1, 10), '#f2b632', METAL, [x, 2.55, -1.98], [0, 0, 0], [0.13, 0.13, 0.03]); } s.add(block(3.0, 0.018, 7, 0.006), '#a3243c', CLOTH, [0, 0.004, 0.6]); void L; void R; },
};

/** prop id: how it's drawn. A second value of `true` means arena.js adds something moving: flames, smoke. */
const PROP = {
  fire: (s) => { for (let i = 0; i < 5; i += 1) s.add(tube(0.045, 0.05, 0.55, 8), '#3a2218', WOOD, [0, 0.09, 0], [0, i * 1.26, Q - 0.25]); for (let i = 0; i < 7; i += 1) s.add(cone(0.08, 0.3 + (i % 3) * 0.12, 7), i % 2 ? '#ffd23c' : '#ff6a1a', GLOW(2.6), [Math.cos(i * 2.4) * 0.11, 0.24, Math.sin(i * 2.4) * 0.11]); },
  smoke: (s) => s.add(ball(0.1, 10), '#3a3440', RUST, [0, 0.08, 0]),
  ice: (s) => { s.add(ball(1, 22), '#a8f0ff', { rough: 0.05, glow: 0.35 }, [0, 0.005, 0], [0, 0, 0], [0.85, 0.02, 0.5]); for (let i = 0; i < 7; i += 1) s.add(cone(0.07, 0.24 + (i % 3) * 0.17, 5), '#c4f6ff', { rough: 0.05, glow: 0.55 }, [Math.cos(i * 0.9) * 0.5, 0.12, Math.sin(i * 0.9) * 0.28], [Math.sin(i) * 0.3, i, Math.cos(i) * 0.3]); },
  goo: (s) => { for (let i = 0; i < 6; i += 1) s.add(ball(1, 16), '#8dff3c', { rough: 0.05, glow: 0.6 }, [Math.cos(i * 2.4) * 0.32, 0.01, Math.sin(i * 2.4) * 0.2], [0, 0, 0], [0.32 - i * 0.025, 0.035 + (i % 2) * 0.03, 0.22]); },
  water: (s) => { for (let i = 0; i < 4; i += 1) s.add(ball(1, 20), '#3f9fd8', { rough: 0.03, glow: 0.15 }, [Math.cos(i * 1.9) * 0.3, 0.006, Math.sin(i * 1.9) * 0.18], [0, 0, 0], [0.55, 0.014, 0.33]); },
  rubble: (s, L) => { for (let i = 0; i < 11; i += 1) s.add(block(0.18 + (i % 4) * 0.06, 0.15 + (i % 3) * 0.05, 0.2, 0.045), i % 2 ? L[0] : L[1], STONE, [Math.cos(i * 2.4) * (0.12 + i * 0.035), 0.07 + (i < 4 ? 0.13 : 0), Math.sin(i * 2.4) * (0.08 + i * 0.022)], [i, i * 2, i * 0.7]); },
  hole: (s, L) => { s.add(tube(0.62, 0.62, 0.012, 28), '#030206', CLOTH, [0, 0.004, 0], [0, 0, 0], [1, 1, 0.62]); for (let i = 0; i < 14; i += 1) { const a = i * 0.449; s.add(block(0.2, 0.1, 0.13, 0.03), i % 2 ? L[0] : L[1], STONE, [Math.cos(a) * 0.68, 0.035, Math.sin(a) * 0.43], [0, -a, (i % 3) * 0.2]); } },
  barrel: (s) => { s.add(turned([[0, 0], [0.24, 0], [0.3, 0.32], [0.24, 0.66], [0, 0.66]], 20), '#a06a38', WOOD); for (const y of [0.1, 0.56]) s.add(ringG(0.262, 0.02, Math.PI * 2, 24), '#4a505c', METAL, [0, y, 0], [Q, 0, 0]); },
  crates: (s) => { for (const [x, y, z, r, k] of [[0, 0.24, 0, 0.1, 0.48], [0.5, 0.2, 0.06, -0.3, 0.4], [0.18, 0.66, 0, 0.4, 0.36]]) { s.add(block(k, k, k, 0.025), '#b07c44', WOOD, [x, y, z], [0, r, 0]).add(block(k * 1.04, k * 0.13, k * 1.04, 0.012), '#7d5228', WOOD, [x, y + k * 0.36, z], [0, r, 0]).add(block(k * 1.04, k * 0.13, k * 1.04, 0.012), '#7d5228', WOOD, [x, y - k * 0.36, z], [0, r, 0]); } },
  net: (s) => { for (let i = -3; i <= 3; i += 1) s.add(tube(0.011, 0.011, 1.1, 6), '#d9c79a', CLOTH, [i * 0.15, 0.03 + Math.cos(i) * 0.02, 0], [Q, 0, 0]).add(tube(0.011, 0.011, 1.0, 6), '#d9c79a', CLOTH, [0, 0.035, i * 0.16], [0, 0, Q]); for (let i = 0; i < 6; i += 1) s.add(ball(0.05, 8), '#6d7886', METAL, [Math.cos(i * 1.05) * 0.52, 0.05, Math.sin(i * 1.05) * 0.55]); },
  chain: (s) => { for (let i = 0; i < 18; i += 1) s.add(ringG(0.045, 0.014, Math.PI * 2, 12), '#8f9aa8', METAL, [-0.7 + i * 0.082, 0.05, Math.sin(i * 0.55) * 0.2], [i % 2 ? 0 : Q, i % 2 ? 0 : 0, 0]); },
  sparks: (s) => s.add(tube(0.03, 0.03, 0.5, 8), '#23222b', CLOTH, [0, 0.03, 0], [0, 0.4, Q]).add(ball(0.045, 8), '#8fd8ff', GLOW(4), [0.24, 0.05, -0.1]),
  vines: (s) => { for (let i = 0; i < 16; i += 1) s.add(ringG(0.12 + (i % 3) * 0.05, 0.022, 2.6, 12), i % 2 ? '#3f8f3a' : '#2c6a34', CLOTH, [Math.cos(i * 2.4) * 0.45, 0.0, Math.sin(i * 2.4) * 0.26], [0, i, 0]).add(ball(1, 8), '#6cc04a', CLOTH, [Math.cos(i * 2.4) * 0.45, 0.16, Math.sin(i * 2.4) * 0.26], [i, i, 0], [0.07, 0.015, 0.045]); },
  bones: (s) => { for (let i = 0; i < 9; i += 1) s.add(pill(0.026, 0.24, 8), '#e6d9b4', WOOD, [Math.cos(i * 2.4) * 0.26, 0.035 + (i % 3) * 0.045, Math.sin(i * 2.4) * 0.18], [Q, 0, i * 1.3]); s.add(ball(1, 16), '#efe4c4', WOOD, [0.05, 0.2, 0.03], [0, 0, 0], [0.115, 0.11, 0.125]).pair(ball(0.03, 8), '#15101a', CLOTH, [0.042, 0.2, 0.142]); },
  table: (s) => { s.add(block(1.05, 0.07, 0.6, 0.02), '#8a5a30', WOOD, [0, 0.36, 0], [0, 0, 1.25]); for (const [x, z] of [[-0.12, 0.24], [-0.12, -0.24]]) s.add(tube(0.03, 0.025, 0.5, 8), '#6e4323', WOOD, [x + 0.35, 0.2, z], [0, 0, 1.25]); },
  cart: (s) => { s.add(block(0.95, 0.4, 0.55, 0.04), '#c0392b', RUST, [0, 0.45, 0]).add(block(0.85, 0.12, 0.45, 0.02), '#1d1218', CLOTH, [0, 0.62, 0]).add(tube(0.02, 0.02, 0.55, 8), '#8f9aa8', METAL, [-0.56, 0.75, 0], [Q, 0, 0]); for (const x of [-0.33, 0.33]) s.pair(tube(0.12, 0.12, 0.05, 16), '#23222b', CLOTH, [0, 0, 0]).add(tube(0.12, 0.12, 0.05, 16), '#23222b', CLOTH, [x, 0.13, 0.28], [Q, 0, 0]).add(tube(0.12, 0.12, 0.05, 16), '#23222b', CLOTH, [x, 0.13, -0.28], [Q, 0, 0]); },
  sign: (s) => s.add(tube(0.03, 0.03, 0.9, 8), '#6e4323', WOOD, [0, 0.45, 0]).add(block(0.75, 0.38, 0.05, 0.02), '#e0a21c', WOOD, [0, 0.88, 0.03], [0, 0, -0.08]).add(cone(0.1, 0.18, 3), '#2b2a33', CLOTH, [0, 0.88, 0.065], [0, 0, -0.08], [1, 1, 0.2]),
  candles: (s) => { for (let i = 0; i < 6; i += 1) { const h = 0.12 + (i % 3) * 0.08; const [x, z] = [Math.cos(i * 1.05) * 0.26, Math.sin(i * 1.05) * 0.18]; s.add(tube(0.035, 0.04, h, 10), '#efe6cf', CLOTH, [x, h / 2, z]).add(cone(0.018, 0.07, 6), '#ffb030', GLOW(4), [x, h + 0.04, z]); } },
  statue: (s, L) => s.add(block(0.55, 0.3, 0.55, 0.04), L[1], STONE, [0, 0.15, 0]).add(turned([[0, 0], [0.2, 0], [0.15, 0.3], [0.21, 0.6], [0.1, 0.72], [0, 0.72]], 16), L[0], STONE, [0, 0.3, 0]).add(ball(0.13, 14), L[0], STONE, [0, 1.13, 0]).pair(pill(0.055, 0.3, 10), L[0], STONE, [0.22, 0.75, 0.05], [-0.4, 0, 0.2]),
  confetti: (s) => { const C = ['#ff4a7a', '#ffd23c', '#4ad8ff', '#8dff3c', '#c77dff']; for (let i = 0; i < 46; i += 1) s.add(block(0.05, 0.008, 0.03, 0.002), C[i % 5], CLOTH, [Math.cos(i * 2.4) * (0.1 + i * 0.018), 0.01, Math.sin(i * 2.4) * (0.06 + i * 0.011)], [0, i, (i % 4) * 0.2]); },
};
export const PROP_MODELS = Object.keys(PROP);
const PROP_SPOTS = [[-0.2, -1.0], [0.35, -1.95], [0.05, 1.45], [-2.5, -1.9], [2.6, -1.9]];

export function propSculpt(id, theme = 'hall') { const s = new Sculpt(); (PROP[id] || PROP.rubble)(s, LOOK[theme]); return s; }

/** Builds the backdrop into a group and swaps it when the theme changes. */
export function createSet(scene) {
  const group = new THREE.Group(); scene.add(group);
  const mat = clay({ rim: 0x2b3f6a, paint: true }); const hemi = new THREE.HemisphereLight(0x8f86d8, 0x2a1828, 1.05);
  const key = new THREE.DirectionalLight(0xffffff, 3.4); key.position.set(-3.2, 6.2, 5.0); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -5.5, right: 5.5, top: 4.5, bottom: -3.5, near: 1, far: 16 }); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03;
  const fill = new THREE.DirectionalLight(0xffffff, 1.7); fill.position.set(5, 2.5, -2.5); const glow = new THREE.PointLight(0xffffff, 16, 9, 1.6); glow.position.set(0, 1.9, -1.7);
  scene.add(hemi, key, fill, glow); scene.fog = new THREE.Fog(0x000000, 9, 19);
  let theme = null; let laid = ''; const props = [];
  const drop = (m) => { group.remove(m); m.geometry.dispose(); };
  let room = null;
  return {
    key, glow, live: props,
    show(next, ids) {
      const L = LOOK[next] || LOOK.hall;
      if (next !== theme) {
        theme = next; if (room) drop(room);
        const s = new Sculpt(); const R = rnd(7919); wall(s, L, R); floor(s, L, R); (DRESS[next] || DRESS.hall)(s, L, R);
        room = s.mesh(mat, { cast: false }); group.add(room);
        key.color.set(L[4]); fill.color.set(L[5]); glow.color.set(L[3]); scene.fog.color.set(L[6]); scene.background = new THREE.Color(L[6]);
        laid = '';
      }
      if (ids.join() !== laid) {
        laid = ids.join(); for (const p of props) drop(p.mesh); props.length = 0;
        ids.slice(-5).forEach((id, i) => { const mesh = inked(propSculpt(id, theme).mesh(mat)); const [x, z] = PROP_SPOTS[i]; mesh.position.set(x, 0, z); mesh.rotation.y = ((i * 37) % 10) / 14 - 0.35; group.add(mesh); props.push({ id, mesh, at: new THREE.Vector3(x, 0, z), t: 0 }); });
      }
    },
    dispose() { if (room) drop(room); for (const p of props) drop(p.mesh); mat.dispose(); key.dispose(); },
  };
}
