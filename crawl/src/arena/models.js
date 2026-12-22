// A 3D shape for everything on the parts list (kit/parts.js), built from simple shapes.
//
// Held things: the grip is at 0,0,0 and the business end points along +z. A model returns where its mounts
// are, so a scope finds the top of whatever gun it's put on. Worn things are in wear.js.
import { Sculpt, ball, block, pill, tube, cone, ringG, turned, CLOTH, METAL, RUST, GLOW } from './clay.js';
import { BASES, ELEMENTS, PARTS } from '../kit/parts.js';

const Q = Math.PI / 2;
export const WOOD = { rough: 0.8, grain: 0.7 };
export const LEATHER = { rough: 0.7, grain: 0.6 };
const SHINY = { rough: 0.25, metal: 0.95, grain: 0.2 };
/** What a thing is made of: [colour, darker colour, surface]. */
export const STUFF = {
  steel: ['#b9c4d0', '#6d7886', METAL], rust: ['#a5613a', '#5e3524', RUST], wood: ['#9a6536', '#5d3a20', WOOD], bone: ['#eadfbe', '#b39c6c', { rough: 0.6, grain: 0.35 }],
  gold: ['#f2b632', '#9c6a14', SHINY], silver: ['#d9e2ec', '#7d8a99', SHINY], leather: ['#6b4e3a', '#3d2c22', LEATHER], crystal: ['#8fe9ff', '#3f9fd0', { rough: 0.08, metal: 0.2, glow: 0.35 }],
  cloth: ['#8e3f52', '#552433', CLOTH], plastic: ['#ff8a2a', '#b5521a', { rough: 0.35, grain: 0.08 }], dark: ['#3a3f4a', '#1e2129', METAL],
};
const NAMED = [[/\b(red|crimson)\b/i, '#c9302c'], [/\borange\b/i, '#f07a1c'], [/\b(yellow)\b/i, '#f0c92e'], [/\bgreen\b/i, '#4a9a3c'], [/\b(blue|navy)\b/i, '#3465c4'], [/\b(purple|violet)\b/i, '#8242c0'], [/\bpink\b/i, '#ef7ab4'], [/\bblack\b/i, '#2b2a33'], [/\bwhite\b/i, '#efeae0'], [/\bbrown\b/i, '#7a5233']];
export const colourIn = (text) => NAMED.find(([re]) => re.test(String(text || '')))?.[1] || null;
/** The colours an item is drawn in. */
export function palette(build, fallback) {
  const [main, dark, surf] = STUFF[build.material] || STUFF[fallback] || STUFF.steel;
  const c = build.color || colourIn(build.name);
  return { main: c || main, dark, surf: c && !build.material ? (STUFF[fallback]?.[2] || CLOTH) : surf };
}

// ---- small pieces used again and again
const grip = (s, len = 0.16, r = 0.02, col = '#4a2c1a') => { s.add(tube(r, r * 1.1, len, 12), col, LEATHER, [0, 0, 0], [Q, 0, 0]); for (let i = -1; i <= 1; i += 1) s.add(ringG(r * 1.12, 0.005, Math.PI * 2, 14), '#2a170d', LEATHER, [0, 0, i * len * 0.3]); return s; };
const pommel = (s, z, c) => s.add(ball(0.03, 12), c.main, c.surf, [0, 0, z]);
const shaft = (s, len, back, r = 0.018, col = '#8a5a30', surf = WOOD) => s.add(tube(r * 0.9, r, len, 12), col, surf, [0, 0, len / 2 - back], [Q, 0, 0]);
/** A flat blade along +z that narrows to a point. */
const blade = (s, z, len, w, c, thick = 0.018) => s.add(block(thick, w, len, 0.006), c.main, c.surf, [0, 0, z + len / 2]).add(cone(w * 0.72, len * 0.26, 4), c.main, c.surf, [0, 0, z + len * 1.12], [Q, Q / 2 * 0, 0], [0.3, 1, 0.98]).add(block(thick * 1.25, w * 0.22, len * 0.86, 0.004), c.dark, c.surf, [0, 0, z + len * 0.46]);
const guard = (s, z, w, c) => s.add(block(0.032, w, 0.028, 0.01), c.dark, c.surf, [0, 0, z]);
const at = (z, o = {}) => ({ tip: [0, 0, z], head: [0, 0, z - 0.06], edge: [0, 0.03, z * 0.55], grip: [0, 0, 0], charm: [0, -0.03, -0.07], lash: [0, 0.05, z * 0.45], ...o });

const gun = (s, c, { len, stock = false, bore = 0.02, twin = false, y = 0.05 }) => {
  s.add(block(0.046, 0.075, len * 0.42, 0.012), c.main, c.surf, [0, y, len * 0.16]).add(block(0.04, 0.13, 0.055, 0.014), '#54331d', WOOD, [0, -0.03, -0.015], [0.28, 0, 0]);
  for (const x of twin ? [-0.019, 0.019] : [0]) s.add(tube(bore, bore, len * 0.72, 14), c.dark, c.surf, [x, y + 0.012, len * 0.62], [Q, 0, 0]).add(tube(bore * 1.25, bore * 1.25, 0.025, 14), c.main, c.surf, [x, y + 0.012, len * 0.97], [Q, 0, 0]).add(tube(bore * 0.62, bore * 0.62, 0.027, 10), '#08080a', CLOTH, [x, y + 0.012, len * 0.972], [Q, 0, 0]);
  s.add(ringG(0.026, 0.006, Math.PI * 2, 14), c.dark, c.surf, [0, 0.0, 0.05], [0, Q, 0]);
  if (stock) s.add(block(0.042, 0.1, 0.26, 0.018), '#6e4323', WOOD, [0, 0.01, -0.17], [-0.16, 0, 0]).add(block(0.052, 0.055, len * 0.3, 0.016), '#6e4323', WOOD, [0, y - 0.022, len * 0.5]);
  return at(len, { tip: [0, y + 0.012, len], sight: [0, y + 0.05, len * 0.14], muzzle: [0, y + 0.012, len * 0.97], charm: [0.03, y - 0.03, len * 0.2], lash: [0, y - 0.05, len * 0.5] });
};
const bow = (s, c, k = 1) => {
  for (const d of [1, -1]) s.add(ringG(0.42 * k, 0.018, 1.15, 16), c.main, c.surf, [0, 0, -0.36 * k], [0, -Q, d > 0 ? 0 : 0], [1, d, 1]).add(ball(0.024, 10), c.dark, c.surf, [0, d * 0.385 * k, -0.19 * k]);
  s.add(tube(0.004, 0.004, 0.77 * k, 6), '#efe6cf', CLOTH, [0, 0, -0.19 * k]).add(tube(0.006, 0.006, 0.5, 8), '#c99b58', WOOD, [0, 0.01, 0.05], [Q, 0, 0]).add(cone(0.018, 0.05, 8), '#c4ccd6', METAL, [0, 0.01, 0.32], [Q, 0, 0]).add(tube(0.024, 0.026, 0.12, 12), '#4a2c1a', LEATHER, [0, 0, 0.055]);
  return at(0.34, { sight: [0, 0.1, 0.06], lash: [0, -0.12, 0.06], tip: [0, 0.01, 0.34] });
};

/** base id: [what it's made of unless its name says, how to build it] */
const HELD = {
  knife: ['steel', (s, c) => { grip(s, 0.12, 0.017); guard(s, 0.07, 0.07, c); blade(s, 0.08, 0.19, 0.045, c); pommel(s, -0.07, c); return at(0.3); }],
  sword: ['steel', (s, c) => { grip(s, 0.17); guard(s, 0.1, 0.2, c); blade(s, 0.11, 0.62, 0.062, c); pommel(s, -0.1, c); return at(0.86); }],
  greatsword: ['steel', (s, c) => { grip(s, 0.3, 0.022); guard(s, 0.17, 0.3, c); blade(s, 0.18, 0.88, 0.1, c, 0.024); pommel(s, -0.18, c); return at(1.22); }],
  machete: ['steel', (s, c) => { grip(s, 0.14); s.add(block(0.016, 0.1, 0.36, 0.008), c.main, c.surf, [0, 0.015, 0.27]).add(block(0.007, 0.03, 0.36, 0.003), '#eef4fa', METAL, [0, -0.045, 0.27]).add(tube(0.014, 0.014, 0.02, 10), '#17120f', CLOTH, [0, 0.03, 0.4], [0, 0, Q]); return at(0.46); }],
  axe: ['steel', (s, c) => { shaft(s, 0.5, 0.12); grip(s, 0.12, 0.022); s.add(block(0.045, 0.075, 0.07, 0.012), c.dark, c.surf, [0, 0, 0.34]).add(tube(0.13, 0.13, 0.022, 20), c.main, c.surf, [0, -0.07, 0.34], [0, 0, Q], [1, 1, 0.9]).add(tube(0.135, 0.135, 0.008, 20), '#eef4fa', METAL, [0, -0.075, 0.34], [0, 0, Q], [1, 1, 0.9]); return at(0.42, { head: [0, 0, 0.38] }); }],
  greataxe: ['steel', (s, c) => { shaft(s, 0.98, 0.3, 0.023); grip(s, 0.2, 0.027); for (const d of [1, -1]) s.add(tube(0.19, 0.19, 0.026, 24), c.main, c.surf, [0, d * 0.1, 0.58], [0, 0, Q], [0.75, 1, 1]).add(tube(0.197, 0.197, 0.009, 24), '#eef4fa', METAL, [0, d * 0.105, 0.58], [0, 0, Q], [0.75, 1, 1]); s.add(cone(0.03, 0.12, 10), c.main, c.surf, [0, 0, 0.75], [Q, 0, 0]); return at(0.8, { head: [0, 0, 0.62] }); }],
  hammer: ['steel', (s, c) => { shaft(s, 0.42, 0.1); grip(s, 0.12, 0.022); s.add(block(0.075, 0.2, 0.08, 0.016), c.main, c.surf, [0, 0, 0.3]).add(tube(0.044, 0.044, 0.03, 16), c.dark, c.surf, [0, -0.11, 0.3]); return at(0.36, { head: [0, -0.1, 0.3] }); }],
  maul: ['steel', (s, c) => { shaft(s, 0.98, 0.3, 0.024); grip(s, 0.24, 0.028); s.add(block(0.15, 0.34, 0.16, 0.026), c.main, c.surf, [0, 0, 0.64]).add(block(0.165, 0.05, 0.175, 0.014), c.dark, c.surf, [0, 0.12, 0.64]).add(block(0.165, 0.05, 0.175, 0.014), c.dark, c.surf, [0, -0.12, 0.64]); return at(0.74, { head: [0, -0.17, 0.64] }); }],
  bat: ['wood', (s, c) => { s.add(turned([[0, -0.1], [0.03, -0.1], [0.022, -0.07], [0.02, 0.1], [0.032, 0.3], [0.047, 0.5], [0.044, 0.6], [0.02, 0.63], [0, 0.63]]), c.main, c.surf, [0, 0, 0], [Q, 0, 0]).add(tube(0.0245, 0.0235, 0.17, 12), '#2a2530', CLOTH, [0, 0, 0], [Q, 0, 0]); return at(0.63, { head: [0, 0, 0.5] }); }],
  club: ['wood', (s, c) => { s.add(turned([[0, -0.08], [0.024, -0.08], [0.024, 0.08], [0.05, 0.3], [0.058, 0.4], [0.035, 0.46], [0, 0.46]]), c.main, c.surf, [0, 0, 0], [Q, 0, 0]).add(ball(0.022, 8), c.dark, c.surf, [0.045, 0.02, 0.32]).add(ball(0.018, 8), c.dark, c.surf, [-0.03, 0.035, 0.25]); grip(s, 0.12, 0.026); return at(0.46, { head: [0, 0, 0.36] }); }],
  pipe: ['rust', (s, c) => { s.add(tube(0.02, 0.02, 0.58, 14), c.main, c.surf, [0, 0, 0.18], [Q, 0, 0]).add(tube(0.02, 0.02, 0.12, 12), c.main, c.surf, [0, -0.05, 0.46]).add(tube(0.031, 0.031, 0.05, 12), c.dark, c.surf, [0, -0.11, 0.46]).add(ball(0.03, 12), c.dark, c.surf, [0, 0, 0.46]); return at(0.48, { head: [0, -0.08, 0.46] }); }],
  golfclub: ['silver', (s, c) => { shaft(s, 0.8, 0.14, 0.011, '#d9e2ec', METAL); grip(s, 0.22, 0.017, '#23222b'); s.add(block(0.05, 0.14, 0.045, 0.016), c.main, c.surf, [0, -0.05, 0.66]); return at(0.68, { head: [0, -0.06, 0.66] }); }],
  pan: ['dark', (s, c) => { grip(s, 0.18, 0.018, '#2a2530'); s.add(turned([[0, 0], [0.13, 0], [0.155, 0.045], [0.145, 0.045], [0.122, 0.012], [0, 0.012]], 26), c.main, c.surf, [0, -0.02, 0.25], [0, 0, 0]); return at(0.41, { head: [0, -0.02, 0.25] }); }],
  spear: ['steel', (s, c) => { shaft(s, 1.6, 0.6, 0.017); grip(s, 0.14, 0.021); s.add(cone(0.05, 0.24, 4), c.main, c.surf, [0, 0, 1.12], [Q, 0, 0], [0.4, 1, 1]).add(tube(0.025, 0.02, 0.07, 12), c.dark, c.surf, [0, 0, 0.98], [Q, 0, 0]); return at(1.24, { head: [0, 0, 1.0] }); }],
  staff: ['wood', (s, c) => { shaft(s, 1.7, 0.7, 0.022, c.main, c.surf); grip(s, 0.16, 0.026); for (const z of [-0.64, 0.94]) s.add(tube(0.027, 0.027, 0.09, 12), c.dark, c.surf, [0, 0, z], [Q, 0, 0]); return at(1.0, { head: [0, 0, 0.94] }); }],
  javelin: ['steel', (s, c) => { shaft(s, 1.1, 0.45, 0.013); s.add(cone(0.026, 0.17, 8), c.main, c.surf, [0, 0, 0.73], [Q, 0, 0]).add(tube(0.02, 0.02, 0.12, 10), '#b03a2e', CLOTH, [0, 0, 0], [Q, 0, 0]); return at(0.82, { head: [0, 0, 0.62] }); }],
  handle: ['wood', (s, c) => { shaft(s, 0.8, 0.12, 0.017, c.main, c.surf); return at(0.68); }],
  wand: ['wood', (s, c) => { s.add(tube(0.008, 0.016, 0.34, 10), c.main, c.surf, [0, 0, 0.1], [Q, 0, 0]).add(ball(0.028, 12), '#c58cff', GLOW(1.6), [0, 0, 0.29]).add(ringG(0.018, 0.005, Math.PI * 2, 12), '#f2b632', SHINY, [0, 0, 0.06]); return at(0.31); }],
  handgun: ['dark', (s, c) => gun(s, c, { len: 0.26, bore: 0.015 })],
  rifle: ['dark', (s, c) => gun(s, c, { len: 0.74, stock: true, bore: 0.015 })],
  shotgun: ['dark', (s, c) => gun(s, c, { len: 0.62, stock: true, bore: 0.019, twin: true })],
  crossbow: ['wood', (s, c) => { s.add(block(0.045, 0.05, 0.6, 0.014), c.main, c.surf, [0, 0.045, 0.12]).add(block(0.04, 0.1, 0.18, 0.018), c.main, c.surf, [0, 0.0, -0.2], [-0.15, 0, 0]).add(ringG(0.3, 0.014, 1.7, 18), '#56606e', METAL, [0, 0.055, 0.12], [Q, 0, Math.PI / 2 - 0.85]).add(tube(0.004, 0.004, 0.45, 6), '#efe6cf', CLOTH, [0, 0.075, 0.3], [0, 0, Q]).add(tube(0.007, 0.007, 0.34, 8), '#c99b58', WOOD, [0, 0.08, 0.34], [Q, 0, 0]).add(cone(0.016, 0.045, 8), '#c4ccd6', METAL, [0, 0.08, 0.53], [Q, 0, 0]); return at(0.55, { tip: [0, 0.08, 0.55], sight: [0, 0.1, 0], muzzle: [0, 0.03, 0.42] }); }],
  handcrossbow: ['wood', (s, c) => { s.add(block(0.035, 0.04, 0.26, 0.012), c.main, c.surf, [0, 0.045, 0.08]).add(block(0.035, 0.11, 0.045, 0.014), '#54331d', WOOD, [0, -0.02, -0.02], [0.28, 0, 0]).add(ringG(0.15, 0.01, 1.7, 16), '#56606e', METAL, [0, 0.055, 0.04], [Q, 0, Math.PI / 2 - 0.85]).add(cone(0.012, 0.04, 8), '#c4ccd6', METAL, [0, 0.07, 0.24], [Q, 0, 0]); return at(0.26, { tip: [0, 0.07, 0.26], sight: [0, 0.08, 0], muzzle: [0, 0.03, 0.19] }); }],
  bow: ['wood', (s, c) => bow(s, c)],
  slingshot: ['wood', (s, c) => { s.add(tube(0.017, 0.02, 0.16, 12), c.main, c.surf, [0, 0, 0]).add(ringG(0.06, 0.014, Math.PI, 14), c.main, c.surf, [0, 0.14, 0], [0, 0, Math.PI]).pair(tube(0.013, 0.014, 0.07, 10), c.main, c.surf, [0.06, 0.17, 0]).pair(tube(0.004, 0.004, 0.16, 6), '#b04a3a', CLOTH, [0.034, 0.18, -0.07], [Q, 0.45, 0]).add(ball(0.022, 10), '#8f8a80', RUST, [0, 0.18, -0.14]); return at(0.12, { sight: [0, 0.2, 0.01], tip: [0, 0.18, 0.05] }); }],
  shuriken: ['steel', (s, c) => { for (let i = 0; i < 4; i += 1) s.add(cone(0.028, 0.12, 4), c.main, c.surf, [Math.cos(i * Q) * 0.06, 0, 0.06 + Math.sin(i * Q) * 0.06], [Q, 0, -i * Q + Q * -1], [1, 1, 0.25]); s.add(ringG(0.026, 0.01, Math.PI * 2, 14), c.dark, c.surf, [0, 0, 0.06], [Q, 0, 0]); return at(0.18, { edge: [0, 0, 0.12] }); }],
  whip: ['leather', (s, c) => { grip(s, 0.18, 0.022); for (let i = 0; i < 9; i += 1) s.add(ringG(0.03, 0.011, Math.PI * 2, 12), c.main, c.surf, [0, -0.01 - Math.sin(i * 0.5) * 0.09, 0.13 + i * 0.052], [i % 2 ? 0 : Q, Q, 0]); return at(0.6); }],
  knuckles: ['steel', (s, c) => { s.add(block(0.13, 0.045, 0.045, 0.014), c.main, c.surf, [0, 0, 0.055]); for (let i = 0; i < 4; i += 1) s.add(cone(0.017, 0.055, 6), c.main, c.surf, [-0.048 + i * 0.032, 0, 0.1], [Q, 0, 0]); return at(0.13, { edge: [0, 0, 0.1], plate: [0, 0.03, 0.03] }); }],
  chainsaw: ['plastic', (s, c) => { s.add(block(0.13, 0.17, 0.26, 0.035), c.main, c.surf, [0, 0, 0.06]).add(ringG(0.07, 0.013, Math.PI, 14), '#23222b', CLOTH, [0, 0.09, 0.05], [0, Q, 0]).add(block(0.028, 0.095, 0.5, 0.012), '#aab4c0', METAL, [0, 0, 0.42]).add(tube(0.047, 0.047, 0.028, 18), '#aab4c0', METAL, [0, 0, 0.67], [0, 0, Q]); for (let i = 0; i < 11; i += 1) for (const y of [0.053, -0.053]) s.add(cone(0.012, 0.024, 4), '#3a3f4a', METAL, [0, y, 0.2 + i * 0.045], [y > 0 ? 0 : Math.PI, 0, 0]); return at(0.72, { edge: [0, 0.05, 0.45] }); }],
  shield: ['steel', (s, c) => { s.add(turned([[0, 0.05], [0.1, 0.045], [0.2, 0.02], [0.245, -0.01], [0.245, -0.03], [0.2, -0.005], [0, 0.02]], 30), c.main, c.surf, [0, 0, 0.08], [Q, 0, 0]).add(ringG(0.24, 0.018, Math.PI * 2, 32), c.dark, METAL, [0, 0, 0.065]).add(ball(0.06, 16), '#f2b632', SHINY, [0, 0, 0.12], [0, 0, 0], [1, 1, 0.6]); for (let i = 0; i < 8; i += 1) s.add(ball(0.012, 8), '#f2b632', SHINY, [Math.cos(i * 0.785) * 0.195, Math.sin(i * 0.785) * 0.195, 0.105]); s.add(block(0.05, 0.2, 0.02, 0.008), '#4a2c1a', LEATHER, [0, 0, 0.045]); return at(0.16, { face: [0, 0, 0.13], lash: [0, 0.14, 0.11], charm: [0, -0.15, 0.11] }); }],
  lantern: ['gold', (s, c) => { s.add(ringG(0.035, 0.006, Math.PI, 12), c.main, c.surf, [0, -0.02, 0]).add(tube(0.055, 0.06, 0.02, 14), c.main, c.surf, [0, -0.06, 0]).add(tube(0.045, 0.045, 0.12, 14), '#7dffb8', GLOW(2.4), [0, -0.13, 0]).add(tube(0.06, 0.055, 0.025, 14), c.main, c.surf, [0, -0.2, 0]); for (let i = 0; i < 4; i += 1) s.add(tube(0.005, 0.005, 0.13, 6), c.dark, c.surf, [Math.cos(i * Q) * 0.05, -0.13, Math.sin(i * Q) * 0.05]); return at(0.08, { tip: [0, -0.13, 0] }); }],
};

/** Things that are only carried still have a shape: they can be thrown, dropped or strapped to something. */
const LOOSE = {
  bottle: (s) => s.add(turned([[0, 0], [0.05, 0], [0.055, 0.08], [0.02, 0.12], [0.02, 0.16], [0, 0.16]], 16), '#e0405a', { rough: 0.1, glow: 0.35 }, [0, -0.06, 0]).add(tube(0.018, 0.018, 0.03, 10), '#9a6536', WOOD, [0, 0.115, 0]),
  food: (s) => s.add(block(0.13, 0.07, 0.1, 0.03), '#d49a4e', WOOD).add(block(0.135, 0.016, 0.105, 0.006), '#7ab648', CLOTH),
  ammo: (s) => { for (let i = 0; i < 3; i += 1) s.add(tube(0.014, 0.014, 0.08, 10), '#c9302c', CLOTH, [-0.03 + i * 0.03, 0, 0]).add(tube(0.015, 0.015, 0.02, 10), '#f2b632', SHINY, [-0.03 + i * 0.03, -0.04, 0]); return s; },
  bomb: (s) => { for (let i = 0; i < 3; i += 1) s.add(tube(0.022, 0.022, 0.17, 12), '#d0342a', CLOTH, [Math.cos(i * 2.09) * 0.025, 0, Math.sin(i * 2.09) * 0.025]); return s.add(ringG(0.05, 0.01, Math.PI * 2, 16), '#2b2a33', CLOTH, [0, 0, 0], [Q, 0, 0]).add(ball(0.016, 8), '#ffb030', GLOW(4), [0, 0.12, 0]); },
  paper: (s) => s.add(tube(0.03, 0.03, 0.18, 12), '#efe0b4', CLOTH, [0, 0, 0], [0, 0, Q]).add(tube(0.032, 0.032, 0.025, 12), '#b03a2e', CLOTH, [0, 0, 0], [0, 0, Q]),
  pile: (s) => s.add(ball(1, 14), '#a37b48', CLOTH, [0, 0, 0], [0, 0, 0], [0.075, 0.07, 0.065]).add(ringG(0.028, 0.01, Math.PI * 2, 12), '#5d3a20', LEATHER, [0, 0.062, 0], [Q, 0, 0]).add(cone(0.04, 0.05, 10), '#a37b48', CLOTH, [0, 0.085, 0], [Math.PI, 0, 0]),
  gadget: (s) => s.add(block(0.11, 0.13, 0.09, 0.02), '#d8dde4', { rough: 0.3, metal: 0.5, grain: 0.2 }).add(ball(0.013, 8), '#ff4a3a', GLOW(2.5), [0.03, 0.03, 0.047]).add(block(0.05, 0.02, 0.01, 0.003), '#2b2a33', CLOTH, [-0.015, -0.02, 0.046]),
  oddment: (s) => s.add(block(0.12, 0.1, 0.1, 0.025), '#b98c5a', WOOD, [0, 0, 0], [0.2, 0.4, 0]).add(ringG(0.04, 0.012, Math.PI * 2, 14), '#8f9aa8', METAL, [0, 0.03, 0.06]),
};

const RED = '#d8362c'; const steel = '#c9d3de';
const spikesOn = (s, R, n, len, col = steel) => { for (let i = 0; i < n; i += 1) { const a = (i / n) * Math.PI * 2; for (const z of [-0.04, 0.04]) s.add(cone(0.014, len, 6), col, METAL, [Math.cos(a) * (R + len / 2), Math.sin(a) * (R + len / 2), z], [0, 0, a - Q]); } };
/** Parts, drawn at their mount. `b` is the base, for the few that care how big it is. */
const PART = {
  scope: (s) => s.add(tube(0.02, 0.02, 0.17, 14), '#23252d', METAL, [0, 0.035, 0], [Q, 0, 0]).add(tube(0.027, 0.022, 0.04, 14), '#23252d', METAL, [0, 0.035, 0.09], [Q, 0, 0]).add(tube(0.021, 0.021, 0.006, 12), '#59d8ff', GLOW(1.6), [0, 0.035, 0.112], [Q, 0, 0]).add(block(0.02, 0.03, 0.05, 0.005), '#3a3f4a', METAL, [0, 0.008, 0]),
  laser: (s) => s.add(block(0.028, 0.026, 0.09, 0.008), '#23252d', METAL, [0, 0.014, 0]).add(ball(0.01, 8), '#ff2a2a', GLOW(5), [0, 0.014, 0.048]).add(tube(0.0025, 0.0025, 0.7, 5), '#ff2a2a', GLOW(1.4), [0, 0.014, 0.4], [Q, 0, 0]),
  lamp: (s) => s.add(tube(0.02, 0.016, 0.1, 12), '#e0a21c', METAL, [0, 0.022, 0], [Q, 0, 0]).add(tube(0.018, 0.018, 0.008, 12), '#fff2c8', GLOW(4.5), [0, 0.022, 0.053], [Q, 0, 0]),
  bayonet: (s) => s.add(block(0.012, 0.034, 0.22, 0.005), steel, METAL, [0, -0.035, 0.1]).add(cone(0.024, 0.07, 4), steel, METAL, [0, -0.035, 0.24], [Q, 0, 0], [0.3, 1, 1]).add(ringG(0.026, 0.008, Math.PI * 2, 12), '#3a3f4a', METAL, [0, -0.01, 0.0]),
  suppressor: (s) => s.add(tube(0.03, 0.03, 0.2, 16), '#1d1f26', METAL, [0, 0, 0.1], [Q, 0, 0]).add(tube(0.012, 0.012, 0.203, 10), '#000000', CLOTH, [0, 0, 0.1], [Q, 0, 0]),
  longbarrel: (s) => s.add(tube(0.017, 0.017, 0.3, 14), '#56606e', METAL, [0, 0, 0.14], [Q, 0, 0]).add(tube(0.023, 0.023, 0.03, 14), '#2a2d36', METAL, [0, 0, 0.29], [Q, 0, 0]),
  spikes: (s, b) => spikesOn(s, b.family === 'haft' ? 0.06 : 0.035, 6, 0.07),
  nails: (s) => { for (let i = 0; i < 12; i += 1) { const a = i * 2.4; s.add(tube(0.004, 0.004, 0.09, 6), '#b7a08c', RUST, [Math.cos(a) * 0.06, Math.sin(a) * 0.06, -0.09 + i * 0.014], [0, 0, a - Q]).add(tube(0.009, 0.009, 0.005, 8), '#d9c4b0', RUST, [Math.cos(a) * 0.103, Math.sin(a) * 0.103, -0.09 + i * 0.014], [0, 0, a - Q]); } },
  blades: (s) => { for (const d of [1, -1]) s.add(tube(0.09, 0.09, 0.012, 16), steel, METAL, [0, d * 0.05, 0], [0, 0, Q], [0.7, 1, 1]); },
  weight: (s) => s.add(tube(0.075, 0.075, 0.07, 18), '#4a505c', METAL, [0, 0, 0], [Q, 0, 0]).add(ringG(0.076, 0.012, Math.PI * 2, 20), RED, CLOTH, [0, 0, 0]),
  serration: (s) => { for (let i = 0; i < 7; i += 1) s.add(cone(0.012, 0.03, 4), '#eef4fa', METAL, [0, 0.012, -0.12 + i * 0.04], [0, 0, 0]); },
  barbs: (s) => { for (let i = 0; i < 4; i += 1) s.add(cone(0.011, 0.06, 5), steel, METAL, [0, 0.015, -0.08 + i * 0.05], [-0.9, 0, 0]); },
  griptape: (s) => { for (let i = 0; i < 6; i += 1) s.add(ringG(0.025, 0.008, Math.PI * 2, 12), '#9aa4ae', { rough: 0.5, metal: 0.3 }, [0, 0, -0.05 + i * 0.02], [0.2, 0, 0]); },
  chain: (s) => { for (let i = 0; i < 7; i += 1) s.add(ringG(0.018, 0.006, Math.PI * 2, 10), '#8f9aa8', METAL, [0, -0.03 - i * 0.026, -0.07], [0, i % 2 ? Q : 0, 0]); },
  pole: (s) => s.add(tube(0.018, 0.018, 0.7, 12), '#8a5a30', WOOD, [0, 0, -0.4], [Q, 0, 0]).add(ringG(0.03, 0.01, Math.PI * 2, 12), '#9aa4ae', METAL, [0, 0, -0.06]),
  bossspike: (s) => s.add(cone(0.045, 0.2, 10), steel, METAL, [0, 0, 0.09], [Q, 0, 0]).add(ringG(0.05, 0.012, Math.PI * 2, 18), '#6d7886', METAL),
  mirror: (s) => s.add(tube(0.15, 0.15, 0.012, 28), '#e8f6ff', { rough: 0.03, metal: 1 }, [0, 0, 0.02], [Q, 0, 0]),
  plating: (s) => s.add(block(0.15, 0.13, 0.03, 0.012), '#aeb9c6', METAL, [0, 0, 0]).pair(ball(0.011, 8), '#5d6774', METAL, [0.055, 0.045, 0.017]).pair(ball(0.011, 8), '#5d6774', METAL, [0.055, -0.045, 0.017]),
  studs: (s) => { for (let i = 0; i < 9; i += 1) s.add(cone(0.013, 0.03, 6), steel, METAL, [-0.05 + (i % 3) * 0.05, -0.05 + Math.floor(i / 3) * 0.05, 0.012], [Q, 0, 0]); },
  padding: (s) => { for (let i = 0; i < 3; i += 1) s.add(block(0.16, 0.045, 0.035, 0.016), '#cbb58a', CLOTH, [0, -0.05 + i * 0.05, 0]); },
  camo: (s) => { for (let i = 0; i < 9; i += 1) s.add(cone(0.022, 0.09, 4), i % 2 ? '#4f7a34' : '#7a8a3c', CLOTH, [Math.cos(i * 2.4) * 0.07, Math.sin(i * 2.4) * 0.06, 0.01], [0.5, 0, i], [1, 1, 0.3]); },
  googlyeyes: (s) => s.pair(ball(0.026, 14), '#ffffff', { rough: 0.15 }, [0.028, 0, 0.012], [0, 0, 0], [1, 1, 0.55]).add(ball(0.012, 10), '#111016', { rough: 0.1 }, [0.033, -0.008, 0.026]).add(ball(0.012, 10), '#111016', { rough: 0.1 }, [-0.021, 0.006, 0.026]),
  ribbon: (s) => s.pair(ball(1, 10), RED, CLOTH, [0.03, 0, 0], [0, 0, 0.4], [0.034, 0.02, 0.01]).add(ball(0.012, 8), '#a81f1a', CLOTH).pair(block(0.016, 0.09, 0.005, 0.002), RED, CLOTH, [0.015, -0.05, 0], [0, 0, 0.25]),
  skull: (s) => s.add(ball(1, 14), '#efe4c4', WOOD, [0, 0, 0], [0, 0, 0], [0.036, 0.034, 0.038]).add(block(0.032, 0.022, 0.026, 0.006), '#e2d5b0', WOOD, [0, -0.032, 0.012]).pair(ball(0.01, 8), '#15101a', CLOTH, [0.013, 0, 0.032]),
  feathers: (s) => { for (let i = 0; i < 3; i += 1) s.add(ball(1, 10), ['#e2572b', '#f0c92e', '#3b9ec4'][i], CLOTH, [-0.02 + i * 0.02, -0.06, 0], [0, 0, -0.3 + i * 0.3], [0.013, 0.06, 0.004]); },
  bells: (s) => { for (let i = 0; i < 3; i += 1) s.add(ball(0.018, 12), '#f2b632', SHINY, [-0.03 + i * 0.03, -0.02 - (i % 2) * 0.015, 0]); },
};

/** What an element looks like on whatever it's on: glowing shards, drips or arcs along the business end. */
export function elementMarks(s, element, from, to) {
  const e = ELEMENTS[element]; if (!e) return;
  for (let i = 0; i < 9; i += 1) {
    const k = i / 8; const p = from.map((v, q) => v + (to[q] - v) * k); const a = i * 2.4; const r = 0.03;
    const [x, y] = [p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r];
    if (element === 'cold') s.add(cone(0.014, 0.07, 5), e.color, { rough: 0.05, glow: 0.8 }, [x, y, p[2]], [0, 0, a - Q]);
    else if (element === 'lightning') s.add(block(0.008, 0.05, 0.008, 0.002), e.color, GLOW(3), [x, y, p[2]], [a, 0, a]);
    else if (element === 'fire') s.add(cone(0.02, 0.085, 6), i % 2 ? '#ffd23c' : e.color, GLOW(2.6), [x, y + 0.03, p[2]]);
    else s.add(ball(1, 8), e.color, GLOW(1.7), [x, y - 0.012, p[2]], [0, 0, 0], [0.013, 0.022, 0.013]);
  }
}

const put = (s, geoFn, p, r = [0, 0, 0], k = 1) => { // build a piece on its own, then set it in place
  const t = new Sculpt(); geoFn(t); s.graft(t, p, r, k); return s;
};
/** Fix parts at the mounts that `m` knows about. */
export function addParts(s, build, m) {
  const b = BASES[build.base];
  for (const p of build.parts || []) if (PART[p]) put(s, (t) => PART[p](t, b), m[PARTS[p].mount] || m.charm || [0, 0, 0]);
}

/** A held item, ready to go in a hand. Returns { sculpt, tip }: the tip is where bolts and flashes come from. */
export function heldItem(build) {
  const s = new Sculpt(); const spec = HELD[build.base];
  if (!spec) { looseItem(build, s); return { sculpt: s, tip: [0, 0, 0.1] }; }
  const m = spec[1](s, palette(build, spec[0]));
  addParts(s, build, m);
  if (build.strapped) { // tape, and the other thing, whatever it is
    const l = m.lash; const o = { base: build.strapped.base, name: build.strapped.name, parts: [] };
    put(s, (t) => (HELD[o.base] ? HELD[o.base][1](t, palette(o, HELD[o.base][0])) : looseItem(o, t)), [l[0], l[1] + 0.03, l[2]], [0, 0, 0], 0.8);
    for (const z of [-0.03, 0.04]) s.add(ringG(0.055, 0.012, Math.PI * 2, 16), '#a9b2bc', { rough: 0.5, metal: 0.4 }, [l[0], l[1] - 0.012, l[2] + z]);
  }
  if (build.element) elementMarks(s, build.element, m.lash, m.tip);
  return { sculpt: s, tip: m.tip };
}
export function looseItem(build, s = new Sculpt()) { (LOOSE[build.base] || LOOSE.oddment)(s); return s; }
export const HELD_MODELS = Object.keys(HELD);
export const PART_MODELS = Object.keys(PART);
