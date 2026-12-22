// Backdrops for the neighborhoods of Floor Three: a ruined city under a real sky. Same form as scene-two.js:
// a set of colors, and a function that dresses the back wall at about z = -2.6, behind the fighters.
import { ball, block, cone, pill, ringG, tube, turned, CLOTH, GLOW, METAL, STONE } from './clay.js';
import { WOOD } from './models.js';

const Q = Math.PI / 2;
const GLASSY = { rough: 0.05, glow: 0.3 };
const SHINY = { rough: 0.25 };
const FLAT = { rough: 0.9, glow: 0.2 };

/** [stone, dark, floor, glow, key light, fill light, fog] */
export const LOOK_THREE = {
  registry: ['#8a7a58', '#54462f', '#7a6040', '#ffcf6a', '#ffe8bc', '#5a8cd8', '#1a150c'],
  oldtown: ['#6e5a50', '#43343a', '#6a5a54', '#ff9a3c', '#ffc88a', '#4a5cd0', '#130f1e'],
  atelier: ['#8a6a80', '#553c52', '#a08478', '#7a3a5c', '#e0c0b4', '#9a6cff', '#1e1220'],
  gymhall: ['#5a5e6a', '#34363f', '#7c4438', '#ff5a3c', '#fff0d8', '#3c8cff', '#121319'],
  museum: ['#7c8e8c', '#4c5e60', '#9a9284', '#5ae0d0', '#f4ecd8', '#3ca0b8', '#101a1c'],
  bazaar: ['#54406e', '#2f2346', '#5a4660', '#ffb03c', '#ffd0a0', '#8a4cff', '#120b20'],
  college: ['#66705a', '#3d4636', '#7a5a3c', '#a8e05a', '#ffe8b8', '#4ab890', '#10170f'],
  rooftops: ['#6a7486', '#414a5e', '#8a5444', '#7a5a30', '#ffdcb0', '#4a7cd8', '#141b2c'],
  cityhall: ['#8a5a5e', '#54303a', '#a08a78', '#a07c28', '#f4e2c0', '#d84a6a', '#1e0e14'],
};

/** A sky: three bands of color, a sun or moon, and a city cut out of the dark in front of it. */
function skyline(s, R, [high, mid, low, ink], { moon = '', at = 3, tall = 1 } = {}) {
  s.add(block(13.4, 1.5, 0.05, 0.01), high, FLAT, [0, 3.3, -2.92]).add(block(13.4, 1.1, 0.05, 0.01), mid, FLAT, [0, 2.1, -2.91]).add(block(13.4, 1.6, 0.05, 0.01), low, FLAT, [0, 0.8, -2.9]);
  if (moon) s.add(ball(1, 24), moon, GLOW(1.2), [at, 3.0, -2.86], [0, 0, 0], [0.4, 0.4, 0.03]);
  for (let x = -6.4; x < 6.4;) {
    const w = 0.5 + R() * 0.7; const h = (0.7 + R() * 1.3) * tall;
    s.add(block(w, h, 0.05, 0.01), ink, CLOTH, [x + w / 2, h / 2, -2.84]);
    if (R() < 0.45) s.add(cone(w * 0.6, 0.45, 4), ink, CLOTH, [x + w / 2, h + 0.2, -2.84], [0, Math.PI / 4, 0], [1, 1, 0.08]);
    for (let k = 0; k < 3; k += 1) if (R() < 0.5) s.add(block(0.07, 0.1, 0.03, 0.004), '#ffd890', GLOW(1.4), [x + 0.14 + R() * (w - 0.28), 0.3 + R() * (h - 0.4), -2.81]);
    x += w + 0.04;
  }
}
/** A paper lantern on a string. */
const lantern = (s, x, y, z, color, k = 1) => s.add(ball(1, 16), color, GLOW(1.5), [x, y, z], [0, 0, 0], [0.17 * k, 0.2 * k, 0.17 * k]).add(tube(0.07 * k, 0.07 * k, 0.05, 10), '#2b2018', WOOD, [x, y + 0.2 * k, z]).add(tube(0.07 * k, 0.07 * k, 0.05, 10), '#2b2018', WOOD, [x, y - 0.2 * k, z]).add(tube(0.01, 0.01, 0.3, 5), '#2b2018', CLOTH, [x, y + 0.36 * k, z]);

export const DRESS_THREE = {
  /** Pigeonholes to the ceiling, brass grilles, a queue rope, and the biggest rubber stamp in the world. */
  registry(s, L, R) {
    const paper = ['#f4ecd4', '#e6d8b4', '#fbf7ee', '#d8c494'];
    for (const side of [-1, 1]) {
      s.add(block(4.3, 3.3, 0.3, 0.03), '#6e4526', WOOD, [side * 4.2, 1.7, -2.72]);
      for (let r = 0; r < 6; r += 1) for (let i = 0; i < 8; i += 1) {
        const x = side * 4.2 - 1.82 + i * 0.52; const y = 0.42 + r * 0.5;
        s.add(block(0.44, 0.42, 0.06, 0.01), '#2e1b10', CLOTH, [x, y, -2.56]);
        if (R() < 0.8) for (let k = 0; k < 3; k += 1) s.add(block(0.32, 0.05 + R() * 0.04, 0.12, 0.004), paper[(i + r + k) % 4], CLOTH, [x + (R() - 0.5) * 0.04, y - 0.15 + k * 0.08, -2.5], [0, (R() - 0.5) * 0.2, (R() - 0.5) * 0.16]);
      }
    }
    s.add(block(3.5, 1.05, 0.6, 0.04), '#7e5230', WOOD, [0, 0.52, -2.4]).add(block(3.8, 0.1, 0.8, 0.03), '#b98548', WOOD, [0, 1.08, -2.35]);
    for (let i = -7; i <= 7; i += 1) s.add(tube(0.02, 0.02, 1.1, 8), '#e0b04a', METAL, [i * 0.22, 1.68, -2.45]);
    for (const y of [1.18, 2.24]) s.add(tube(0.035, 0.035, 3.4, 8), '#e0b04a', METAL, [0, y, -2.45], [0, 0, Q]);
    s.add(turned([[0, 0], [0.4, 0], [0.4, 0.12], [0.14, 0.2], [0.1, 0.5], [0.2, 0.66], [0.16, 0.84], [0, 0.9]], 22), '#a03828', SHINY, [0, 2.3, -2.4]).add(tube(0.42, 0.42, 0.06, 22), '#2a2230', CLOTH, [0, 2.29, -2.4]);
    for (const x of [-1.3, 1.25]) for (let k = 0; k < 7; k += 1) s.add(block(0.42, 0.045, 0.32, 0.004), paper[k % 4], CLOTH, [x + (R() - 0.5) * 0.06, 1.16 + k * 0.047, -2.12], [0, (R() - 0.5) * 0.4, 0]);
    for (const x of [-2.9, -1.0, 1.0, 2.9]) s.add(tube(0.035, 0.035, 0.85, 8), '#e0b04a', METAL, [x, 0.43, -1.75]).add(ball(0.07, 10), '#e0b04a', METAL, [x, 0.9, -1.75]).add(tube(0.17, 0.19, 0.04, 14), '#e0b04a', METAL, [x, 0.02, -1.75]);
    for (const x of [-1.95, 1.95]) for (let i = 0; i < 8; i += 1) { const t = i / 7 - 0.5; s.add(ball(0.045, 8), '#a02438', CLOTH, [x + t * 1.8, 0.62 + t * t * 0.8, -1.75]); }
  },
  /** Crooked timber houses leaning on each other, with lanterns strung between them. */
  oldtown(s, L, R) {
    skyline(s, R, ['#1c1c40', '#3c2c58', '#8a4a50', '#1a1428'], { moon: '#fff0c8', at: -1.7, tall: 0.8 });
    for (const [x, w, h, lean, c] of [[-5.1, 2.1, 2.5, 0.04, '#d8bc90'], [-2.7, 1.8, 2.1, -0.05, '#c89a78'], [2.6, 1.9, 2.3, 0.05, '#e0c8a0'], [5.0, 2.1, 2.6, -0.04, '#b89880']]) {
      s.add(block(w, h, 0.4, 0.03), c, STONE, [x, h / 2, -2.62], [0, 0, lean]);
      for (const d of [-w / 2 + 0.07, 0, w / 2 - 0.07]) s.add(block(0.12, h, 0.46, 0.02), '#4a3022', WOOD, [x + d, h / 2, -2.61], [0, 0, lean]);
      for (const y of [0.1, h * 0.52, h - 0.08]) s.add(block(w, 0.12, 0.46, 0.02), '#4a3022', WOOD, [x - lean * (y - h / 2), y, -2.6], [0, 0, lean]);
      s.add(cone(w * 0.86, 1.0, 4), '#6a3a34', CLOTH, [x - lean * h * 0.6, h + 0.46, -2.66], [0, Math.PI / 4, 0], [1, 1, 0.3]);
      for (const [d, y] of [[-w / 4, h * 0.76], [w / 4, h * 0.76], [w / 4, h * 0.3]]) if (R() < 0.85) s.add(block(0.4, 0.42, 0.06, 0.02), '#ffc05a', GLOW(1.1), [x + d, y, -2.39]).add(block(0.04, 0.42, 0.08, 0.004), '#4a3022', WOOD, [x + d, y, -2.37]).add(block(0.4, 0.04, 0.08, 0.004), '#4a3022', WOOD, [x + d, y, -2.37]);
      s.add(block(0.46, 0.85, 0.06, 0.03), '#5a3a4a', WOOD, [x - w / 4, 0.44, -2.38]);
    }
    for (let i = 0; i < 9; i += 1) { const t = i / 8; const x = -4.6 + t * 9.2; lantern(s, x, 2.75 - Math.sin(t * Math.PI) * 0.5, -2.0, ['#ff8a2c', '#ffb84a', '#ff5a3c'][i % 3]); }
    s.add(tube(0.5, 0.56, 0.62, 18), '#7a6a64', STONE, [0, 0.31, -2.2]).add(tube(0.4, 0.4, 0.03, 18), '#0a0812', CLOTH, [0, 0.62, -2.2]);
    for (const d of [-0.44, 0.44]) s.add(tube(0.04, 0.04, 1.1, 8), '#4a3022', WOOD, [d, 1.1, -2.2]);
    s.add(cone(0.74, 0.46, 4), '#6a3a34', WOOD, [0, 1.85, -2.2], [0, Math.PI / 4, 0]).add(tube(0.06, 0.06, 0.9, 8), '#8a5a34', WOOD, [0, 1.45, -2.2], [0, 0, Q]);
  },
  /** A department store: dress forms, bolts of cloth, a rail of hats, and mirrors that show nobody. */
  atelier(s, L, R) {
    const C = ['#e0507a', '#4a8ad0', '#f2c04a', '#6ab87a', '#9a5ac8', '#f0e4d8', '#2f8f8a'];
    s.add(block(13, 3.7, 0.08, 0.01), '#d8b4c0', CLOTH, [0, 1.85, -2.86]);
    for (let i = -10; i <= 10; i += 1) s.add(block(0.14, 3.7, 0.04, 0.01), '#c89aac', CLOTH, [i * 0.62, 1.85, -2.8]);
    for (const side of [-1, 1]) {
      for (let r = 0; r < 4; r += 1) { s.add(block(2.4, 0.07, 0.5, 0.02), '#a87848', WOOD, [side * 5, 0.42 + r * 0.72, -2.5]); for (let i = 0; i < 6; i += 1) s.add(tube(0.14, 0.14, 0.44, 12), C[(i + r * 2) % 7], CLOTH, [side * 5 - 0.98 + i * 0.39, 0.6 + r * 0.72, -2.46], [Q, 0, 0]).add(tube(0.04, 0.04, 0.46, 8), '#e8dcc8', WOOD, [side * 5 - 0.98 + i * 0.39, 0.6 + r * 0.72, -2.45], [Q, 0, 0]); }
      const m = side * 2.9;
      s.add(block(1.15, 2.7, 0.1, 0.05), '#d8a84a', METAL, [m, 1.5, -2.62]).add(block(0.95, 2.48, 0.08, 0.03), '#b8d8e8', GLASSY, [m, 1.5, -2.58]).add(ball(0.13, 12), '#d8a84a', METAL, [m, 2.95, -2.6]);
      for (const [x, y] of [[-0.2, 2.2], [0.15, 1.6]]) s.add(block(0.05, 0.9, 0.02, 0.004), '#ffffff', GLASSY, [m + x, y, -2.53], [0, 0, -0.5]);
    }
    for (const [x, c] of [[-1.3, '#e0507a'], [0, '#3f9a8a'], [1.3, '#4a5ab8']]) {
      s.add(turned([[0, 0], [0.24, 0.02], [0.3, 0.16], [0.17, 0.42], [0.25, 0.66], [0.22, 0.86], [0.08, 0.94], [0.07, 1.04], [0, 1.05]], 20), c, CLOTH, [x, 0.95, -2.2], [0, 0, 0], [1, 1, 0.72]).add(tube(0.035, 0.035, 0.9, 8), '#6a4630', WOOD, [x, 0.5, -2.2]).add(tube(0.24, 0.28, 0.06, 14), '#6a4630', WOOD, [x, 0.03, -2.2]).add(ball(0.08, 10), '#6a4630', WOOD, [x, 2.05, -2.2]);
      s.add(tube(0.012, 0.012, 0.5, 6), '#f2d04a', CLOTH, [x + 0.12, 1.55, -2.02], [0, 0, 0.35]);
    }
    s.add(tube(0.03, 0.03, 4.2, 8), '#d8a84a', METAL, [0, 3.0, -2.45], [0, 0, Q]);
    for (let i = 0; i < 6; i += 1) { const x = -1.75 + i * 0.7; s.add(tube(0.25, 0.25, 0.03, 18), C[(i * 3) % 7], CLOTH, [x, 2.68, -2.4], [0.5, 0, 0]).add(tube(0.13, 0.15, 0.2, 16), C[(i * 3) % 7], CLOTH, [x, 2.78, -2.4], [0.5, 0, 0]).add(tube(0.155, 0.155, 0.05, 16), '#23222b', CLOTH, [x, 2.72, -2.38], [0.5, 0, 0]); }
  },
  /** Racks of iron, a heavy bag, ropes, and posters of people shouting. */
  gymhall(s, L, R) {
    const plate = ['#d8362c', '#2f6fd0', '#f2b632', '#3a9a4a'];
    for (let r = 0; r < 8; r += 1) for (let i = -8; i <= 8; i += 1) s.add(block(0.76, 0.36, 0.1, 0.02), R() < 0.2 ? '#6a4038' : '#7e4c40', STONE, [i * 0.8 + (r % 2) * 0.4, 0.2 + r * 0.42, -2.84]);
    for (const x of [-4.4, 4.4]) {
      for (let r = 0; r < 3; r += 1) { s.add(block(2.6, 0.08, 0.5, 0.02), '#2b2e38', METAL, [x, 0.4 + r * 0.62, -2.35], [0.12, 0, 0]); for (let i = 0; i < 5; i += 1) { const px = x - 1.02 + i * 0.51; const k = 0.11 + (2 - r) * 0.025; for (const d of [-0.14, 0.14]) s.add(tube(k, k, 0.1, 12), '#23252e', METAL, [px, 0.56 + r * 0.62, -2.3 + d], [Q, 0, 0]); s.add(tube(0.03, 0.03, 0.3, 8), '#b9bec7', METAL, [px, 0.56 + r * 0.62, -2.3], [Q, 0, 0]); } }
      for (const d of [-1.3, 1.3]) s.add(block(0.09, 1.9, 0.5, 0.02), '#d8362c', METAL, [x + d, 0.95, -2.35]);
      s.add(block(1.1, 1.0, 0.05, 0.01), x < 0 ? '#f2c22e' : '#4ad0ff', CLOTH, [x, 2.65, -2.74]).add(ball(0.2, 14), '#c88a64', CLOTH, [x, 2.78, -2.7], [0, 0, 0], [1, 1.1, 0.2]).add(ball(0.09, 10), '#2a0a10', CLOTH, [x, 2.7, -2.66], [0, 0, 0], [1, 1.1, 0.3]).add(block(0.8, 0.1, 0.03, 0.005), '#23222b', CLOTH, [x, 2.3, -2.7]);
    }
    // a bar bent by what's on it
    for (const d of [-1, 1]) { s.add(block(0.1, 1.8, 0.14, 0.02), '#d9dde4', METAL, [d * 1.0, 0.9, -2.3]); plate.forEach((c, i) => s.add(tube(0.46 - i * 0.06, 0.46 - i * 0.06, 0.09, 24), c, SHINY, [d * (1.35 + i * 0.12), 1.5 - i * 0.02, -2.2], [0, 0, Q - d * 0.08])); }
    s.add(tube(0.035, 0.035, 2.9, 10), '#d9dde4', METAL, [0, 1.56, -2.2], [0, 0, Q]);
    for (const x of [-2.5, 2.5]) { for (let i = 0; i < 4; i += 1) s.add(ringG(0.04, 0.014, Math.PI * 2, 10), '#b9bec7', METAL, [x, 3.5 - i * 0.12, -2.1], [0, i % 2 ? Q : 0, 0]); s.add(pill(0.25, 0.95, 16), x < 0 ? '#a02828' : '#2a3a5a', { rough: 0.5, grain: 0.3 }, [x, 2.35, -2.1]); for (const y of [2.0, 2.7]) s.add(tube(0.262, 0.262, 0.07, 18), '#f0ece0', CLOTH, [x, y, -2.1]); }
    s.add(block(2.4, 0.34, 0.06, 0.02), '#15161f', METAL, [0, 3.0, -2.72]); for (let i = 0; i < 11; i += 1) s.add(block(0.12, 0.2, 0.04, 0.01), '#ff5a3c', GLOW(1.8), [-1 + i * 0.2, 3.0, -2.67]);
  },
  /** A long gallery: something enormous in bones, labelled cases, and frames with nobody in them. */
  museum(s, L, R) {
    s.add(block(13, 3.8, 0.08, 0.01), '#3f6a6a', CLOTH, [0, 1.9, -2.86]).add(block(13, 0.7, 0.14, 0.02), '#d8d0bc', STONE, [0, 0.35, -2.8]).add(block(13, 0.08, 0.2, 0.02), '#c9a24a', METAL, [0, 0.74, -2.78]);
    // the skeleton: neck, ribs, tail, and a smile
    const bone = '#efe4c8'; const spine = (t) => [-3.2 + t * 6.4, 1.75 + Math.sin(t * Math.PI) * 0.65 + (t < 0.2 ? (0.2 - t) * 3.4 : 0)];
    for (let i = 0; i <= 30; i += 1) { const [x, y] = spine(i / 30); s.add(ball(0.1 - Math.max(0, i - 20) * 0.006, 9), bone, STONE, [x, y, -2.3]); if (i > 8 && i < 21 && i % 2) s.add(ringG(0.42, 0.035, Math.PI * 1.2, 16), bone, STONE, [x, y - 0.42, -2.3], [0, Q, Q * 0.55]); }
    for (const [x, h] of [[-1.35, 1.65], [0.95, 1.65]]) for (const d of [-0.12, 0.2]) s.add(tube(0.07, 0.055, h, 9), bone, STONE, [x + d, h / 2 + 0.24, -2.3 + d * 0.6], [0, 0, d * 0.4]).add(ball(0.11, 9), bone, STONE, [x + d - d * 0.3, 1.0, -2.3 + d * 0.6]);
    const [hx, hy] = spine(0);
    s.add(ball(1, 16), bone, STONE, [hx - 0.24, hy + 0.08, -2.28], [0, 0, -0.15], [0.42, 0.2, 0.2]).add(ball(0.07, 10), '#1a2426', CLOTH, [hx - 0.12, hy + 0.13, -2.1]).add(block(0.52, 0.07, 0.24, 0.02), bone, STONE, [hx - 0.3, hy - 0.17, -2.28], [0, 0, 0.14]);
    for (let i = 0; i < 7; i += 1) s.add(cone(0.028, 0.1, 5), '#ffffff', SHINY, [hx - 0.54 + i * 0.075, hy - 0.08, -2.14], [Math.PI, 0, 0]);
    s.add(block(5.2, 0.24, 0.8, 0.03), '#8a7a60', STONE, [0, 0.12, -2.25]).add(block(1.1, 0.24, 0.05, 0.01), '#e8c86a', METAL, [0, 0.14, -1.82]);
    for (const x of [-5.1, 5.1]) {
      s.add(block(1.5, 0.8, 0.6, 0.03), '#5a3a28', WOOD, [x, 0.4, -2.35]).add(block(1.4, 1.35, 0.52, 0.02), '#9fe0dc', { rough: 0.05, glow: 0.18 }, [x, 1.48, -2.42]).add(block(1.5, 0.08, 0.6, 0.02), '#c9a24a', METAL, [x, 2.18, -2.4]);
      s.add(turned([[0, 0], [0.16, 0.02], [0.28, 0.3], [0.12, 0.56], [0.17, 0.7], [0, 0.7]], 18), x < 0 ? '#c8683c' : '#5a7ac8', SHINY, [x, 0.86, -2.08]);
    }
    for (const x of [-3.7, 3.7]) s.add(block(1.0, 1.25, 0.08, 0.03), '#d8a84a', METAL, [x, 2.85, -2.76]).add(block(0.78, 1.02, 0.08, 0.01), '#e4dcc8', CLOTH, [x, 2.85, -2.73]).add(block(0.32, 0.05, 0.03, 0.004), '#4a4438', CLOTH, [x, 2.85, -2.67]);
  },
  /** Awnings, crates, a wall of keys, and more lamps than the law allows. */
  bazaar(s, L, R) {
    skyline(s, R, ['#140e2c', '#241a48', '#4a2a68', '#0e0a1c'], { moon: '#e8dcff', at: 3.9 });
    const C = [['#a83cc8', '#f4e4ff'], ['#e08a2c', '#fff0d8'], ['#2f9a9a', '#e0fff8']]; const goods = ['#ffd23c', '#ff5a7a', '#5ad8ff', '#8dff7a', '#c88aff', '#f4ead8'];
    [-4.2, 0, 4.2].forEach((x, k) => {
      for (const d of [-1.5, 1.5]) s.add(tube(0.05, 0.05, 2.5, 8), '#5a3a28', WOOD, [x + d, 1.25, -2.0]);
      for (let i = 0; i < 9; i += 1) s.add(block(0.37, 0.05, 1.0, 0.01), C[k][i % 2], CLOTH, [x - 1.48 + i * 0.37, 2.5, -2.2], [0.42, 0, 0]).add(ball(1, 10), C[k][i % 2], CLOTH, [x - 1.48 + i * 0.37, 2.28, -1.76], [0, 0, 0], [0.18, 0.13, 0.04]);
      s.add(block(3.0, 0.85, 0.6, 0.03), '#4a3030', WOOD, [x, 0.42, -2.2]).add(block(3.2, 0.08, 0.75, 0.02), '#8a5c3a', WOOD, [x, 0.88, -2.15]);
      for (let i = 0; i < 9; i += 1) {
        const gx = x - 1.3 + i * 0.325; const c = goods[(i * 5 + k) % 6];
        if ((i + k) % 3 === 0) s.add(turned([[0, 0], [0.1, 0.01], [0.12, 0.14], [0.04, 0.24], [0.05, 0.34], [0, 0.34]], 14), c, GLASSY, [gx, 0.92, -2.0]);
        else if ((i + k) % 3 === 1) s.add(ball(0.11, 12), c, SHINY, [gx, 1.03, -2.0]).add(ball(0.1, 12), c, SHINY, [gx + 0.05, 1.18, -2.1]);
        else s.add(block(0.22, 0.28, 0.2, 0.02), c, CLOTH, [gx, 1.06, -2.05], [0, R(), 0]);
      }
      for (const d of [-0.9, 0, 0.9]) lantern(s, x + d, 1.95 - (d ? 0 : 0.18), -1.85, ['#ffb03c', '#ff6a9a', '#7ac8ff'][(k + (d > 0 ? 1 : 0)) % 3], 0.8);
    });
    for (const x of [-2.1, 2.1]) for (let i = 0; i < 3; i += 1) s.add(block(0.55, 0.42, 0.5, 0.03), i % 2 ? '#7a5232' : '#93643c', WOOD, [x + (i === 2 ? 0.04 : (i - 0.5) * 0.12), 0.21 + i * 0.43, -2.35], [0, (R() - 0.5) * 0.4, 0]);
  },
  /** Tall windows, ivy, a wall of portraits who are not impressed, and a stack of overdue books. */
  college(s, L, R) {
    for (let r = 0; r < 9; r += 1) for (let i = -8; i <= 8; i += 1) s.add(block(0.8, 0.4, 0.14, 0.03), R() < 0.25 ? L[1] : L[0], STONE, [i * 0.82 + (r % 2) * 0.41, 0.2 + r * 0.43, -2.86]);
    for (const x of [-2.5, 2.5]) {
      s.add(block(1.5, 2.1, 0.1, 0.02), '#ffe6a0', GLOW(0.75), [x, 1.75, -2.76]).add(ball(1, 22), '#ffe6a0', GLOW(0.75), [x, 2.8, -2.76], [0, 0, 0], [0.75, 0.62, 0.05]);
      for (const d of [-0.75, -0.25, 0.25, 0.75]) s.add(block(0.08, 2.1 + (Math.abs(d) < 0.5 ? 0.9 : 0.1), 0.14, 0.02), '#4a4238', STONE, [x + d, 1.8 + (Math.abs(d) < 0.5 ? 0.35 : 0), -2.7]);
      for (const y of [0.72, 1.45, 2.18, 2.8]) s.add(block(1.55, 0.07, 0.14, 0.02), '#4a4238', STONE, [x, y, -2.7]);
      s.add(ringG(0.78, 0.09, Math.PI, 24), '#6e6452', STONE, [x, 2.8, -2.7], [0, 0, 0], [1, 0.84, 1]);
      ['#c83a4a', '#3a7ac8', '#4aa860', '#d8a03a'].forEach((c, i) => s.add(block(0.4, 0.62, 0.04, 0.01), c, GLOW(0.6), [x - 0.5 + (i % 2) * 1.0, 1.08 + Math.floor(i / 2) * 0.73, -2.72]));
    }
    const G = ['#4a8a3a', '#356a30', '#6aa84a']; for (let i = 0; i < 120; i += 1) { const side = i % 2 ? 1 : -1; const y = R() * 3.7; const x = side * (6.3 - R() * (0.5 + y * 0.55)); s.add(ball(1, 7), G[i % 3], CLOTH, [x, y, -2.7 + R() * 0.12], [0, 0, R() * 3], [0.13, 0.09, 0.05]); }
    for (const x of [-4.6, 0, 4.6]) { s.add(block(0.95, 1.2, 0.08, 0.03), '#b8893a', METAL, [x, 2.45, -2.72]).add(block(0.75, 1.0, 0.08, 0.01), '#2f3a2c', CLOTH, [x, 2.45, -2.69]).add(ball(1, 14), '#d8b090', CLOTH, [x, 2.58, -2.62], [0, 0, 0], [0.16, 0.2, 0.05]).add(ball(1, 12), '#e8e4dc', CLOTH, [x, 2.46, -2.6], [0, 0, 0], [0.13, 0.12, 0.04]).add(ball(1, 14), '#1e1a24', CLOTH, [x, 2.14, -2.63], [0, 0, 0], [0.3, 0.2, 0.05]); for (const d of [-0.06, 0.06]) s.add(block(0.07, 0.016, 0.02, 0.002), '#1a1418', CLOTH, [x + d, 2.66, -2.56], [0, 0, d * 5]); }
    const B = ['#8a2f2a', '#2e5a8a', '#c8963a', '#3f7a4a', '#6a3f8c']; for (const x of [-0.75, 0.15, 0.9]) for (let i = 0; i < 6 + (x > 0.5 ? 3 : 0); i += 1) s.add(block(0.56 + R() * 0.12, 0.11, 0.42, 0.015), B[(i + (x > 0 ? 2 : 0)) % 5], CLOTH, [x + (R() - 0.5) * 0.08, 0.06 + i * 0.115, -2.2], [0, (R() - 0.5) * 0.5, 0]);
  },
  /** Up among the chimneys: slates, washing lines, planks, and the whole city below. */
  rooftops(s, L, R) {
    skyline(s, R, ['#3a5a94', '#8a86b0', '#f0b088', '#2c3450'], { moon: '#fff0c8', at: -2.9, tall: 0.75 });
    for (const [x, w] of [[-4.6, 3.6], [4.5, 3.9]]) for (let r = 0; r < 5; r += 1) for (let i = 0; i < 9 - r; i += 1) s.add(block(w / 9 - 0.02, 0.05, 0.36, 0.02), ['#7a4a40', '#8c5848', '#6a4240'][(i + r) % 3], STONE, [x - w / 2 + (i + 0.5 + r / 2) * (w / 9), 0.18 + r * 0.25, -2.3 - r * 0.08], [0.9, 0, 0]);
    for (const [x, h, k] of [[-5.3, 2.7, 3], [-3.2, 1.9, 2], [2.9, 2.2, 2], [5.0, 3.0, 3]]) {
      s.add(block(0.32 * k, h, 0.42, 0.03), '#9a5a48', STONE, [x, h / 2, -2.55]).add(block(0.32 * k + 0.16, 0.13, 0.55, 0.03), '#6a4038', STONE, [x, h, -2.55]);
      for (let i = 0; i < Math.round(h / 0.2); i += 1) s.add(block(0.32 * k + 0.01, 0.015, 0.43, 0.002), '#5a342c', CLOTH, [x, 0.1 + i * 0.2, -2.54]);
      for (let i = 0; i < k; i += 1) s.add(turned([[0.08, 0], [0.12, 0.04], [0.09, 0.3], [0.12, 0.36], [0.07, 0.36]], 12), '#c8784a', STONE, [x + (i - (k - 1) / 2) * 0.3, h + 0.05, -2.55]);
      if (k > 2) for (let i = 0; i < 4; i += 1) s.add(ball(1, 12), '#c8c4d0', FLAT, [x + 0.15 * i, h + 0.6 + i * 0.22, -2.6], [0, 0, 0], [0.16 + i * 0.05, 0.12 + i * 0.03, 0.05]);
    }
    s.add(tube(0.012, 0.012, 6.0, 6), '#e8e4dc', CLOTH, [-0.15, 2.0, -2.2], [0, 0, Q - 0.03]);
    ['#f4f0e8', '#d8506a', '#4a8ad0', '#f2c04a', '#f4f0e8', '#6ab87a'].forEach((c, i) => { const x = -2.3 + i * 0.82; s.add(block(i % 2 ? 0.36 : 0.52, i % 3 ? 0.6 : 0.46, 0.03, 0.01), c, CLOTH, [x, 1.72 + i * 0.01 - (i % 3 ? 0.06 : 0), -2.2], [0.12, 0, (R() - 0.5) * 0.14]).add(block(0.03, 0.09, 0.04, 0.004), '#c89a5a', WOOD, [x, 2.02, -2.18]); });
    s.add(block(3.4, 0.08, 0.4, 0.02), '#a87848', WOOD, [0, 0.62, -2.35], [0, 0, 0.05]); for (const x of [-1.5, 1.5]) s.add(block(0.5, 0.6, 0.5, 0.03), '#7a5048', STONE, [x, 0.28, -2.35]);
    s.add(tube(0.025, 0.025, 1.0, 8), '#2b2e38', METAL, [0.3, 2.95, -2.6]).add(cone(0.16, 0.36, 3), '#d8a84a', METAL, [0.72, 3.25, -2.6], [0, 0, -Q], [1, 1, 0.2]).add(block(0.75, 0.05, 0.05, 0.01), '#d8a84a', METAL, [0.3, 3.25, -2.6]).add(ball(1, 12), '#d8a84a', METAL, [0.3, 3.5, -2.6], [0, 0, 0], [0.2, 0.15, 0.05]).add(ball(0.07, 10), '#d8a84a', METAL, [0.48, 3.64, -2.6]).add(cone(0.12, 0.3, 4), '#d8a84a', METAL, [0.08, 3.62, -2.6], [0, 0, 0.9], [1, 1, 0.3]);
  },
  /** Columns, red banners with the same face on every one, and a chair that's more of a throne. */
  cityhall(s, L, R) {
    s.add(block(13, 3.9, 0.08, 0.01), '#6a3a42', CLOTH, [0, 1.95, -2.88]);
    for (const x of [-5.7, -3.3, 3.3, 5.7]) { s.add(tube(0.27, 0.31, 3.2, 20), '#e8dcc8', STONE, [x, 1.75, -2.45]); for (let i = 0; i < 8; i += 1) { const a = (i / 7) * Math.PI; s.add(tube(0.025, 0.025, 3.1, 6), '#c8b8a0', STONE, [x + Math.cos(a) * 0.29, 1.75, -2.45 + Math.sin(a) * 0.29]); } s.add(block(0.86, 0.2, 0.7, 0.03), '#e8dcc8', STONE, [x, 3.42, -2.45]).add(block(0.86, 0.22, 0.7, 0.03), '#e8dcc8', STONE, [x, 0.11, -2.45]); for (const d of [-0.32, 0.32]) s.add(ringG(0.1, 0.05, Math.PI * 2, 14), '#ffd23c', METAL, [x + d, 3.24, -2.12]); }
    s.add(block(13, 0.36, 0.6, 0.03), '#d8c8b0', STONE, [0, 3.7, -2.5]);
    for (const x of [-4.5, 4.5, -2.2, 2.2]) {
      s.add(block(1.05, 2.3, 0.06, 0.01), '#a81c30', CLOTH, [x, 2.2, -2.7]).add(cone(0.53, 0.45, 4), '#a81c30', CLOTH, [x, 0.86, -2.7], [Math.PI, Math.PI / 4, 0], [1.38, 1, 0.08]).add(block(1.12, 0.09, 0.1, 0.02), '#ffd23c', METAL, [x, 3.34, -2.68]);
      s.add(tube(0.36, 0.36, 0.03, 26), '#ffd23c', SHINY, [x, 2.4, -2.66], [Q, 0, 0]).add(ball(1, 18), '#e8b48a', CLOTH, [x, 2.4, -2.63], [0, 0, 0], [0.24, 0.28, 0.04]).add(ringG(0.13, 0.035, Math.PI, 16), '#ffffff', SHINY, [x, 2.36, -2.58], [0, 0, Math.PI]);
      for (const d of [-0.09, 0.09]) s.add(ball(0.032, 8), '#23222b', CLOTH, [x + d, 2.46, -2.58]);
    }
    for (let i = 0; i < 3; i += 1) s.add(block(3.4 - i * 0.6, 0.16, 1.0 - i * 0.2, 0.02), i % 2 ? '#c8b8a0' : '#e8dcc8', STONE, [0, 0.08 + i * 0.16, -2.4]);
    s.add(block(1.0, 2.0, 0.16, 0.05), '#ffd23c', METAL, [0, 1.5, -2.6]).add(block(0.8, 1.7, 0.12, 0.05), '#a81c30', CLOTH, [0, 1.45, -2.52]).add(block(1.0, 0.18, 0.6, 0.05), '#a81c30', CLOTH, [0, 0.92, -2.3]).add(block(1.04, 0.42, 0.6, 0.03), '#ffd23c', METAL, [0, 0.66, -2.32]);
    for (const d of [-0.52, 0.52]) s.add(block(0.12, 0.5, 0.6, 0.03), '#ffd23c', METAL, [d, 1.08, -2.3]).add(ball(0.12, 12), '#ffd23c', METAL, [d, 2.55, -2.58]); s.add(cone(0.2, 0.4, 5), '#ffd23c', METAL, [0, 2.72, -2.58]).add(ball(0.08, 10), '#e0283c', GLASSY, [0, 2.45, -2.48]);
    for (let i = 0; i < 26; i += 1) s.add(block(0.09, 0.06, 0.01, 0.002), ['#ffd23c', '#e0283c', '#4a8ad0', '#ffffff'][i % 4], CLOTH, [(R() - 0.5) * 11, 0.03, -1.9 + R() * 0.4], [Q, 0, R() * 3]);
  },
};
