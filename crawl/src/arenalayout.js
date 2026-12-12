// Where things stand in the fight arena (pure, no DOM): the battle map's grid laid flat in 3D,
// one world unit per grid cell, the middle of the map at the origin. Every token keeps its cell,
// so the arena and the phones' battle map always agree on who is next to whom.

/** A battle-map point (map pixels) in the arena: { x, z }. */
export function worldOf(grid, px, py) {
  return { x: (px - grid.width / 2) / grid.cell, z: (py - grid.height / 2) / grid.cell };
}

/** The map's size in the arena. */
export function floorSize(grid) {
  return { w: grid.width / grid.cell, d: grid.height / grid.cell };
}

/**
 * Where the camera looks to see everyone in the fight: the middle of the tokens, and how far
 * back it stands so all of them fit (with room for the tallest figure).
 * @param {{ x: number, z: number }[]} spots
 * @param {{ aspect?: number, fov?: number, tall?: number, min?: number }} o
 * @returns {{ x: number, z: number, dist: number, span: number }}
 */
export function frameFight(spots, { aspect = 16 / 9, fov = 38, tall = 2, min = 6 } = {}) {
  if (!spots.length) return { x: 0, z: 0, dist: min * 1.6, span: min };
  const xs = spots.map((s) => s.x);
  const zs = spots.map((s) => s.z);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const z = (Math.min(...zs) + Math.max(...zs)) / 2;
  const wide = Math.max(Math.max(...xs) - Math.min(...xs) + 3, min);
  const deep = Math.max(Math.max(...zs) - Math.min(...zs) + 2 + tall, min * 0.6);
  const t = Math.tan(((fov / 2) * Math.PI) / 180);
  // far enough back that the width fits the screen's width and the depth (seen at a slant) its height
  const dist = Math.max(wide / (2 * t * aspect), (deep * 0.75) / (2 * t), min) * 1.12;
  return { x, z, dist, span: wide };
}

/**
 * Which way a figure faces: towards the other side's middle (so foes face the party).
 * @returns {1|-1} 1 = facing +x (right on screen)
 */
export function facing(me, others) {
  if (!others.length) return 1;
  const mx = others.reduce((n, o) => n + o.x, 0) / others.length;
  return mx >= me.x ? 1 : -1;
}
