// Backdrops for the neighborhoods of Floor Two. Same form as the ones in scene.js: a set of colors, and a
// function that dresses the back wall. Everything stands at about z = -2.6, behind the fighters.
import { ball, block, cone, pill, ringG, tube, CLOTH, GLOW, METAL } from './clay.js';
import { WOOD } from './models.js';

const Q = Math.PI / 2;
const GLASSY = { rough: 0.05, glow: 0.35 };
const SHINY = { rough: 0.25 };

/** [stone, dark, floor, glow, key light, fill light, fog] */
export const LOOK_TWO = {
  terminal: ['#7d7f88', '#4a4c58', '#8a8f96', '#ffb347', '#ffe6c0', '#3c9cff', '#15161f'],
  suburb: ['#6f8e60', '#4a6a44', '#5c9a40', '#7a6a34', '#d8c49c', '#5f9cc4', '#142016'],
  pier: ['#5f7f8c', '#38525e', '#a88a5c', '#5af0e0', '#ffe0b0', '#3aa0ff', '#0b1a22'],
  bakery: ['#b06c86', '#7a3f5a', '#c8a394', '#8a3f64', '#dcb8a4', '#7a50c8', '#241019'],
  school: ['#8c8064', '#574e3c', '#b0804a', '#ffd86a', '#fff0c8', '#6ab0ff', '#1b1710'],
  ward: ['#7f9f98', '#56746e', '#a4bab4', '#4a9a84', '#d4e4de', '#5ac0ff', '#0f1d1b'],
  slopes: ['#86a4bc', '#5a7a94', '#a9bfd0', '#7a4c24', '#c4d2de', '#4484c8', '#16283a'],
  showtime: ['#5a2a6a', '#34183f', '#2a1a4a', '#ffd23c', '#fff0d0', '#ff3c8a', '#160a22'],
  studio: ['#4a4468', '#2a2644', '#3a3656', '#ff5ad8', '#e8dcff', '#5a7cff', '#100c20'],
};

export const DRESS_TWO = {
  /** A baggage carousel going round with nobody's bags, under a departures board. */
  terminal(s, L, R) {
    const bags = ['#d8362c', '#2f7fd0', '#f2b632', '#4a8a4a', '#7a3f9c', '#e07ab0'];
    s.add(block(11.6, 0.5, 0.9, 0.08), '#8f9aa8', METAL, [0, 0.25, -2.3]).add(block(11.2, 0.08, 0.72, 0.02), '#23222b', CLOTH, [0, 0.54, -2.3]);
    for (let i = -10; i <= 10; i += 1) s.add(block(0.04, 0.03, 0.7, 0.01), '#4a505c', METAL, [i * 0.53, 0.6, -2.3]);
    for (let i = 0; i < 7; i += 1) {
      const x = -5 + i * 1.65 + R() * 0.3; const h = 0.5 + R() * 0.35; const c = bags[i % bags.length];
      s.add(block(0.72, h, 0.34, 0.08), c, i % 2 ? SHINY : CLOTH, [x, 0.6 + h / 2, -2.32], [0, (R() - 0.5) * 0.7, 0]).add(ringG(0.1, 0.022, Math.PI, 12), '#23222b', METAL, [x, 0.6 + h, -2.32]);
    }
    s.add(block(6.4, 1.15, 0.14, 0.04), '#15161f', METAL, [0, 2.75, -2.62]);
    for (let r = 0; r < 4; r += 1) for (let i = 0; i < 26; i += 1) if (R() < 0.78) s.add(block(0.16, 0.13, 0.04, 0.01), i > 19 ? '#ff5a3c' : '#ffb347', GLOW(1.9), [-2.9 + i * 0.232, 3.14 - r * 0.26, -2.54]);
    for (const x of [-4.7, 4.7]) s.add(block(1.3, 0.62, 0.12, 0.04), '#f2c22e', SHINY, [x, 2.75, -2.62]).add(cone(0.17, 0.34, 3), '#15161f', CLOTH, [x, 2.75, -2.54], [0, 0, x < 0 ? Q : -Q], [1, 1, 0.2]);
  },
  /** Painted sky, picket fence, three houses that are exactly the same. */
  suburb(s, L, R) {
    s.add(block(13, 3.9, 0.05, 0.01), '#8fd0f0', { rough: 0.9, glow: 0.25 }, [0, 1.95, -2.86]);
    for (const x of [-4.2, 0, 4.2]) {
      s.add(block(2.5, 1.7, 0.3, 0.02), '#f2e6d0', WOOD, [x, 0.95, -2.7]).add(cone(1.9, 1.05, 4), '#b8483a', WOOD, [x, 2.3, -2.72], [0, Math.PI / 4, 0], [1, 1, 0.18]);
      s.add(block(0.5, 1.0, 0.08, 0.02), '#d8362c', WOOD, [x, 0.6, -2.52]).add(ball(0.04, 8), '#f2b632', METAL, [x + 0.16, 0.6, -2.46]);
      for (const d of [-0.78, 0.78]) s.add(block(0.52, 0.56, 0.06, 0.02), '#ffffff', WOOD, [x + d, 1.2, -2.52]).add(block(0.42, 0.46, 0.06, 0.01), '#ffe9a0', GLOW(0.9), [x + d, 1.2, -2.5]).add(block(0.03, 0.46, 0.08, 0.005), '#ffffff', WOOD, [x + d, 1.2, -2.48]);
    }
    for (let i = -20; i <= 20; i += 1) if (Math.abs(i % 14) > 1 || i === 0) s.add(block(0.15, 0.62, 0.05, 0.015), '#fbf7ee', WOOD, [i * 0.3, 0.33, -2.2]).add(cone(0.1, 0.14, 4), '#fbf7ee', WOOD, [i * 0.3, 0.7, -2.2], [0, Math.PI / 4, 0], [1, 1, 0.4]);
    s.add(block(12.2, 0.07, 0.05, 0.01), '#fbf7ee', WOOD, [0, 0.24, -2.24]).add(block(12.2, 0.07, 0.05, 0.01), '#fbf7ee', WOOD, [0, 0.5, -2.24]);
    for (const x of [-2.1, 2.1]) { s.add(ball(0.42, 14), '#4f9a3c', CLOTH, [x, 0.95, -2.55]).add(ball(0.32, 14), '#5fb84a', CLOTH, [x + 0.12, 1.45, -2.55]).add(tube(0.06, 0.08, 0.7, 8), '#6e4323', WOOD, [x, 0.35, -2.55]); }
    for (let i = 0; i < 4; i += 1) s.add(ball(1, 14), '#ffffff', CLOTH, [-5 + i * 3.4 + R(), 3.35 + R() * 0.2, -2.78], [0, 0, 0], [0.6, 0.2, 0.05]);
  },
  /** The rail of a seaside pier: bulbs, lifebelts, a telescope, and a painted sea. */
  pier(s, L, R) {
    for (let i = 0; i < 5; i += 1) s.add(block(13, 0.34, 0.05, 0.01), i % 2 ? '#2f8fa8' : '#3aa8bc', SHINY, [0, 0.3 + i * 0.32, -2.84]);
    s.add(block(13, 2.3, 0.04, 0.01), '#f7c98a', { rough: 0.9, glow: 0.3 }, [0, 2.9, -2.88]).add(ball(1, 22), '#ffe9b0', GLOW(1.1), [2.7, 2.15, -2.84], [0, 0, 0], [0.62, 0.62, 0.03]);
    for (let i = -6; i <= 6; i += 1) s.add(tube(0.07, 0.09, 1.0, 10), '#7d5a3a', WOOD, [i, 0.5, -2.3]).add(ball(0.11, 10), '#c9a87a', WOOD, [i, 1.05, -2.3]);
    for (const y of [0.35, 0.72]) for (let i = -6; i < 6; i += 1) s.add(tube(0.03, 0.03, 1.02, 6), '#d9c79a', CLOTH, [i + 0.5, y - 0.05, -2.3], [0, 0, Q]);
    for (const x of [-3.5, 0.5]) { s.add(ringG(0.3, 0.09, Math.PI * 2, 26), '#f4efe6', SHINY, [x, 0.62, -2.16]); for (let k = 0; k < 4; k += 1) s.add(block(0.13, 0.22, 0.2, 0.02), '#d8362c', CLOTH, [x + Math.cos(k * Q) * 0.3, 0.62 + Math.sin(k * Q) * 0.3, -2.16], [0, 0, k * Q]); }
    for (const x of [-5.2, -1.7, 1.7, 5.2]) s.add(tube(0.06, 0.08, 3.4, 10), '#2f6a78', METAL, [x, 1.7, -2.45]).add(ringG(0.3, 0.035, Math.PI, 14), '#2f6a78', METAL, [x, 3.35, -2.45]);
    for (let i = 0; i < 34; i += 1) { const x = -5.6 + i * 0.34; s.add(ball(0.065, 8), ['#ff5a7a', '#ffd23c', '#5af0e0', '#ffffff'][i % 4], GLOW(2.4), [x, 3.25 - Math.abs(Math.sin((x + 5.2) * 0.9)) * 0.38, -2.4]); }
    s.add(tube(0.05, 0.12, 1.1, 10), '#4a505c', METAL, [4.1, 0.55, -2.0]).add(tube(0.1, 0.14, 0.7, 14), '#f2b632', METAL, [4.1, 1.2, -2.0], [Q - 0.25, 0, 0.5]);
  },
  /** A wedding cake the size of a house, shelves of buns, icing coming down the walls. */
  bakery(s, L, R) {
    const icing = ['#ffb8d4', '#fff4ec', '#c4f0e0', '#ffe08a'];
    for (let i = 0; i < 30; i += 1) { const h = 0.25 + R() * 0.75; s.add(pill(0.14, h, 8), icing[i % 2], SHINY, [-6 + i * 0.41, 3.85 - h / 2, -2.68]); }
    [[1.55, 0.85], [1.15, 0.75], [0.75, 0.65]].reduce((y, [r, h], k) => {
      s.add(tube(r, r, h, 30), icing[(k + 1) % 2], SHINY, [0, y + h / 2, -2.75], [0, 0, 0], [1, 1, 0.42]);
      for (let i = 0; i < 15; i += 1) { const a = (i / 14) * Math.PI; s.add(ball(0.09, 9), k % 2 ? '#fff4ec' : '#ff7ab0', SHINY, [Math.cos(a) * r, y + h, -2.75 + Math.sin(a) * r * 0.42]).add(ball(0.055, 8), '#ffd23c', SHINY, [Math.cos(a) * r, y + 0.1, -2.75 + Math.sin(a) * r * 0.43]); }
      return y + h;
    }, 0);
    for (const x of [-0.13, 0.13]) s.add(pill(0.07, 0.26, 10), x < 0 ? '#23222b' : '#ffffff', CLOTH, [x, 2.45, -2.6]).add(ball(0.08, 10), '#e8b48a', CLOTH, [x, 2.68, -2.6]);
    for (const x of [-4.1, 4.1]) {
      for (let r = 0; r < 3; r += 1) {
        s.add(block(2.7, 0.08, 0.5, 0.02), '#c98a5a', WOOD, [x, 0.55 + r * 0.78, -2.5]);
        for (let i = 0; i < 6; i += 1) { const bx = x - 1.05 + i * 0.42; const y = 0.68 + r * 0.78; if ((i + r) % 3) s.add(tube(0.13, 0.09, 0.17, 12), '#e8c49a', CLOTH, [bx, y, -2.45]).add(ball(1, 12), icing[(i + r) % 4], SHINY, [bx, y + 0.12, -2.45], [0, 0, 0], [0.16, 0.12, 0.16]).add(ball(0.04, 8), '#d8203c', SHINY, [bx, y + 0.25, -2.45]); else s.add(ringG(0.11, 0.065, Math.PI * 2, 18), icing[(i + r + 1) % 4], SHINY, [bx, y + 0.1, -2.42]); }
      }
      for (const d of [-1.3, 1.3]) s.add(tube(0.07, 0.07, 2.5, 12), '#ff7ab0', SHINY, [x + d, 1.25, -2.4]);
    }
  },
  /** Lockers, a chalkboard full of lines, and a clock that's stopped at five to. */
  school(s, L, R) {
    for (const side of [-1, 1]) for (let i = 0; i < 6; i += 1) {
      const x = side * (2.5 + i * 0.64);
      s.add(block(0.6, 2.1, 0.4, 0.03), i % 2 ? '#3f78a8' : '#4a88b8', METAL, [x, 1.05, -2.6]).add(block(0.07, 0.18, 0.05, 0.01), '#d9dde4', METAL, [x + 0.18, 1.05, -2.38]);
      for (let k = 0; k < 3; k += 1) s.add(block(0.34, 0.03, 0.04, 0.005), '#23384a', CLOTH, [x, 1.72 + k * 0.08, -2.39]);
      if (R() < 0.35) s.add(block(0.2, 0.2, 0.02, 0.004), ['#ffd23c', '#ff7ab0', '#8dff9c'][i % 3], CLOTH, [x - 0.05, 1.35, -2.38], [0, 0, (R() - 0.5) * 0.4]);
    }
    s.add(block(3.9, 1.75, 0.1, 0.02), '#8a5a30', WOOD, [0, 1.75, -2.66]).add(block(3.66, 1.52, 0.1, 0.01), '#1f4a38', CLOTH, [0, 1.75, -2.63]);
    for (let r = 0; r < 6; r += 1) { let x = -1.68; while (x < 1.5 - (r === 5 ? 1.6 : 0)) { const w = 0.1 + R() * 0.26; s.add(block(w, 0.045, 0.02, 0.004), '#e8f0e8', { rough: 1 }, [x + w / 2, 2.34 - r * 0.23 + (R() - 0.5) * 0.03, -2.57]); x += w + 0.07; } }
    s.add(block(3.9, 0.07, 0.2, 0.02), '#8a5a30', WOOD, [0, 0.88, -2.55]);
    s.add(tube(0.33, 0.33, 0.1, 28), '#f7f3e8', SHINY, [0, 3.2, -2.62], [Q, 0, 0]).add(ringG(0.33, 0.045, Math.PI * 2, 28), '#23222b', METAL, [0, 3.2, -2.56]).add(block(0.035, 0.24, 0.03, 0.005), '#23222b', METAL, [-0.055, 3.29, -2.54], [0, 0, 0.5]).add(block(0.03, 0.18, 0.03, 0.005), '#d8362c', METAL, [-0.02, 3.27, -2.53], [0, 0, 0.1]);
    for (const x of [-3.1, 3.1]) s.add(block(0.9, 0.05, 0.5, 0.02), '#c9a05a', WOOD, [x, 0.62, -1.95], [0, x * 0.1, 0]).add(tube(0.03, 0.03, 0.6, 8), '#6d7886', METAL, [x - 0.35, 0.3, -1.95]).add(tube(0.03, 0.03, 0.6, 8), '#6d7886', METAL, [x + 0.35, 0.3, -1.95]);
  },
  /** Curtains round the beds, drip stands, and a very long row of plastic chairs. */
  ward(s, L, R) {
    s.add(block(12.6, 1.1, 0.1, 0.02), '#c4e0d8', SHINY, [0, 0.55, -2.74]).add(block(12.6, 0.09, 0.14, 0.02), '#4aa890', SHINY, [0, 1.12, -2.72]);
    for (const x of [-4.3, 0, 4.3]) {
      s.add(tube(0.035, 0.035, 2.7, 8), '#b9c6c0', METAL, [x, 3.0, -2.2], [0, 0, Q]);
      for (let i = 0; i < 9; i += 1) { const d = i < 4 ? -1.25 + i * 0.16 : 0.6 + (i - 4) * 0.16; s.add(tube(0.085, 0.1, 2.35, 8), i % 2 ? '#8fd8c8' : '#a8e8d8', CLOTH, [x + d, 1.78, -2.22 + (i % 2) * 0.05]); }
      s.add(block(1.5, 0.22, 0.75, 0.05), '#f4faf8', CLOTH, [x - 0.05, 0.68, -2.35]).add(block(1.55, 0.08, 0.8, 0.02), '#8f9aa8', METAL, [x - 0.05, 0.52, -2.35]).add(block(0.08, 0.9, 0.8, 0.02), '#b9c6c0', METAL, [x - 0.82, 0.72, -2.35]).add(block(0.34, 0.14, 0.55, 0.06), '#ffffff', CLOTH, [x - 0.55, 0.85, -2.35]);
      for (const d of [-0.75, 0.65]) s.add(tube(0.03, 0.03, 0.5, 8), '#8f9aa8', METAL, [x + d, 0.25, -2.05]);
    }
    for (const x of [-2.15, 2.15]) s.add(tube(0.025, 0.025, 2.1, 8), '#d9dde4', METAL, [x, 1.05, -2.0]).add(tube(0.24, 0.26, 0.05, 14), '#6d7886', METAL, [x, 0.05, -2.0]).add(pill(0.11, 0.2, 10), '#8affd8', GLASSY, [x + 0.12, 1.95, -2.0]).add(tube(0.012, 0.012, 0.9, 6), '#8affd8', GLASSY, [x + 0.12, 1.4, -2.0]);
    s.add(block(0.95, 0.7, 0.08, 0.03), '#23222b', METAL, [0, 2.6, -2.6]).add(block(0.5, 0.42, 0.05, 0.01), '#ff5a4a', GLOW(2.2), [0.14, 2.6, -2.54]).add(block(0.16, 0.42, 0.05, 0.01), '#ff5a4a', GLOW(2.2), [-0.28, 2.6, -2.54]);
    for (const x of [-4.3, 4.3]) s.add(block(0.5, 0.5, 0.05, 0.02), '#ffffff', SHINY, [x, 2.55, -2.66]).add(block(0.36, 0.11, 0.05, 0.01), '#e03a4a', CLOTH, [x, 2.55, -2.62]).add(block(0.11, 0.36, 0.05, 0.01), '#e03a4a', CLOTH, [x, 2.55, -2.62]);
  },
  /** Indoor winter: snow banks, plastic pines, slalom flags and a chairlift going nowhere. */
  slopes(s, L, R) {
    s.add(block(13, 3.9, 0.05, 0.01), '#7fb4dc', { rough: 0.9, glow: 0.2 }, [0, 1.95, -2.88]);
    for (const [x, h, w] of [[-4.4, 2.9, 2.5], [-0.6, 3.5, 3.0], [3.7, 3.1, 2.7]]) s.add(cone(w, h, 5), '#8aa4bc', CLOTH, [x, h / 2 - 0.1, -2.84], [0, 0.4, 0], [1, 1, 0.06]).add(cone(w * 0.42, h * 0.42, 5), '#ffffff', CLOTH, [x, h * 0.79 - 0.1, -2.8], [0, 0.4, 0], [1, 1, 0.08]);
    for (let i = 0; i < 13; i += 1) s.add(ball(1, 16), i % 3 ? '#ffffff' : '#dcecf8', CLOTH, [-6 + i, 0.05, -2.35 + R() * 0.2], [0, 0, 0], [0.75 + R() * 0.3, 0.3 + R() * 0.28, 0.4]);
    for (const x of [-5.2, -2.9, 2.6, 5.4]) { const k = 0.85 + R() * 0.4; s.add(tube(0.07, 0.09, 0.6, 8), '#6e4323', WOOD, [x, 0.4, -2.5]); for (let t = 0; t < 4; t += 1) s.add(cone((0.68 - t * 0.13) * k, 0.7 * k, 9), t % 2 ? '#2f7a4a' : '#3a8f58', CLOTH, [x, 0.75 + t * 0.42 * k, -2.5]).add(cone((0.44 - t * 0.09) * k, 0.26 * k, 9), '#ffffff', CLOTH, [x, 0.99 + t * 0.42 * k, -2.48]); }
    for (let i = 0; i < 4; i += 1) { const x = -1.6 + i * 1.15; s.add(tube(0.025, 0.025, 1.3, 6), '#23222b', METAL, [x, 0.75, -2.0], [0, 0, 0.08]).add(block(0.42, 0.28, 0.025, 0.01), i % 2 ? '#2f7fd0' : '#e0283c', CLOTH, [x + 0.18, 1.22, -2.0], [0, 0, 0.08]); }
    s.add(tube(0.03, 0.03, 13, 8), '#23222b', METAL, [0, 3.6, -2.35], [0, 0, Q - 0.04]);
    for (const x of [-3.9, 0.2, 4.2]) { const y = 3.6 + x * 0.04; s.add(tube(0.03, 0.03, 0.95, 8), '#4a505c', METAL, [x, y - 0.47, -2.35]).add(block(0.95, 0.08, 0.36, 0.03), '#ffb02e', SHINY, [x, y - 1.0, -2.3]).add(block(0.95, 0.42, 0.06, 0.03), '#ffb02e', SHINY, [x, y - 0.76, -2.48]).add(tube(0.025, 0.025, 0.95, 8), '#4a505c', METAL, [x, y - 0.7, -2.1], [0, 0, Q]); }
  },
  /** The big one: an arch of bulbs, a wheel of prizes, spotlights, and rows of heads in the dark. */
  showtime(s, L, R) {
    const C = ['#ff3c8a', '#ffd23c', '#3cd8ff', '#8dff5a', '#a86cff'];
    s.add(block(13, 3.9, 0.05, 0.01), '#24123a', CLOTH, [0, 1.95, -2.88]);
    for (let r = 0; r < 3; r += 1) { const rad = 2.75 - r * 0.42; s.add(ringG(rad, 0.13, Math.PI, 40), ['#ff3c8a', '#ffd23c', '#a86cff'][r], SHINY, [0, 0.75, -2.72 + r * 0.05]); for (let i = 0; i <= 18; i += 1) { const a = (i / 18) * Math.PI; s.add(ball(0.055, 8), '#fff4c8', GLOW(i % 2 ? 3.4 : 1.6), [Math.cos(a) * rad, 0.75 + Math.sin(a) * rad, -2.55 + r * 0.05]); } }
    for (let i = 0; i < 10; i += 1) { const a = (i / 10) * Math.PI * 2; s.add(cone(0.36, 1.12, 3), C[i % 5], SHINY, [Math.cos(a) * 0.56, 1.75 + Math.sin(a) * 0.56, -2.5], [0, 0, a + Q], [1, 1, 0.1]); }
    s.add(ringG(1.14, 0.08, Math.PI * 2, 36), '#f2b632', METAL, [0, 1.75, -2.46]).add(ball(0.2, 16), '#f2b632', METAL, [0, 1.75, -2.42]).add(cone(0.12, 0.34, 4), '#ffffff', SHINY, [0, 2.95, -2.4], [Math.PI, 0, 0]);
    for (const side of [-1, 1]) {
      for (let r = 0; r < 3; r += 1) for (let i = 0; i < 5; i += 1) { const x = side * (3.2 + i * 0.62 + (r % 2) * 0.3); const y = 0.55 + r * 0.5; s.add(ball(0.19, 12), r % 2 ? '#3a2450' : '#2e1c42', CLOTH, [x, y + 0.18, -2.35 - r * 0.14]).add(ball(1, 12), r % 2 ? '#3a2450' : '#2e1c42', CLOTH, [x, y - 0.14, -2.35 - r * 0.14], [0, 0, 0], [0.29, 0.22, 0.18]); if (R() < 0.45) s.add(ball(0.03, 6), C[(i + r) % 5], GLOW(3), [x + 0.07, y + 0.2, -2.16 - r * 0.14]).add(ball(0.03, 6), C[(i + r) % 5], GLOW(3), [x - 0.07, y + 0.2, -2.16 - r * 0.14]); }
      s.add(block(3.3, 0.34, 0.3, 0.04), '#a01c5a', SHINY, [side * 4.6, 0.17, -2.0]);
      for (let i = 0; i < 9; i += 1) s.add(ball(0.05, 8), '#ffd23c', GLOW(2.4), [side * 4.6 - 1.45 + i * 0.36, 0.2, -1.83]);
      for (const d of [0, 1.7]) s.add(tube(0.17, 0.23, 0.42, 14), '#23222b', METAL, [side * (3.4 + d), 3.5, -2.2], [0.5, 0, side * 0.5]).add(ball(0.15, 12), '#fff4d8', GLOW(3.6), [side * (3.3 + d), 3.3, -2.05]);
    }
  },
  /** Television sets stacked to the ceiling, a camera on wheels, and ON AIR in lights. */
  studio(s, L, R) {
    const screens = ['#5af0ff', '#ff5ad8', '#ffe25a', '#8dff9c', '#a88aff'];
    for (const side of [-1, 1]) for (let r = 0; r < 4; r += 1) for (let i = 0; i < 3; i += 1) {
      const x = side * (2.45 + i * 1.2) + (R() - 0.5) * 0.12; const y = 0.46 + r * 0.9;
      s.add(block(1.1, 0.84, 0.5, 0.07), r % 2 ? '#3a3548' : '#6e4a34', r % 2 ? METAL : WOOD, [x, y, -2.62], [0, (R() - 0.5) * 0.12, 0]).add(block(0.78, 0.58, 0.05, 0.06), R() < 0.2 ? '#15161f' : screens[(i + r * 2 + (side > 0 ? 1 : 0)) % 5], GLOW(R() < 0.5 ? 0.8 : 1.3), [x - 0.1, y, -2.35]);
      for (const d of [0.16, -0.06]) s.add(tube(0.045, 0.045, 0.05, 10), '#f2b632', METAL, [x + 0.42, y + d, -2.35], [Q, 0, 0]);
    }
    s.add(block(2.1, 0.78, 0.22, 0.07), '#23222b', METAL, [0, 3.1, -2.6]).add(block(1.9, 0.58, 0.1, 0.03), '#a01020', GLOW(0.7), [0, 3.1, -2.5]);
    // ON AIR, in strokes: [x, y, w, h]
    for (const [x, y, w, h] of [[-0.78, 0.13, 0.22, 0.05], [-0.78, -0.13, 0.22, 0.05], [-0.88, 0, 0.05, 0.3], [-0.68, 0, 0.05, 0.3], [-0.52, 0, 0.05, 0.3], [-0.32, 0, 0.05, 0.3], [-0.42, 0, 0.05, 0.3], [0.02, 0.13, 0.22, 0.05], [0.02, -0.01, 0.22, 0.05], [-0.08, 0, 0.05, 0.3], [0.12, 0, 0.05, 0.3], [0.32, 0, 0.05, 0.3], [0.5, 0, 0.05, 0.3], [0.6, 0.13, 0.22, 0.05], [0.6, 0, 0.22, 0.05], [0.7, 0.06, 0.05, 0.16], [0.66, -0.08, 0.05, 0.16]]) s.add(block(w, h, 0.05, 0.01), '#fff4e8', GLOW(3), [x, 3.1 + y, -2.43]);
    s.add(tube(0.05, 0.05, 1.3, 10), '#4a505c', METAL, [0, 0.75, -2.3]).add(tube(0.42, 0.48, 0.1, 18), '#4a505c', METAL, [0, 0.1, -2.3]).add(block(0.55, 0.42, 0.8, 0.05), '#6d7886', METAL, [0, 1.55, -2.3]).add(tube(0.16, 0.13, 0.35, 16), '#23222b', METAL, [0, 1.55, -1.8], [Q, 0, 0]).add(ball(0.125, 14), '#5af0ff', GLASSY, [0, 1.55, -1.64]).add(ball(0.045, 8), '#ff2a3a', GLOW(4), [0.18, 1.85, -1.95]);
    for (const x of [-0.16, 0.2]) s.add(tube(0.24, 0.24, 0.12, 20), '#3a3548', METAL, [0, 1.98, -2.3 + x * 1.3], [0, 0, Q]);
  },
};
