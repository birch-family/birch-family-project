// Which look each block is drawn with. Pure (no three.js), so it is covered by node tests;
// render.js turns each style into one instanced mesh with its own facade texture.

// Textured box styles (one face of a block = one 3.5 m storey) and the untextured shapes.
export const FACADES = ['glass', 'brick', 'concrete', 'shop', 'house', 'metal', 'plank'];
export const STYLES = [...FACADES, 'box', 'cyl', 'blob', 'roof'];

/** Building ids that have a pitched roof: the suburban houses. */
export function houseIds(world) {
  const ids = new Set();
  for (const b of world.blocks) if (b.shape === 'roof' && b.building >= 0) ids.add(b.building);
  return ids;
}

/**
 * @param b      a block from world.blocks
 * @param houses houseIds(world)
 */
export function styleOf(b, houses) {
  if (b.shape === 'cyl' || b.shape === 'blob' || b.shape === 'roof') return b.shape;
  if (b.shape === 'win') {
    if (houses.has(b.building)) return 'house';
    if (b.floor === 0) return 'shop'; // shopfronts and lobbies along the street
    if (b.mat === 'glass') return 'glass';
    if (b.mat === 'brick') return 'brick';
    if (b.mat === 'wood') return 'house'; // small timber buildings downtown: flats above the shop
    return 'concrete';
  }
  if (b.mat === 'metal') return 'metal'; // warehouses and shipping containers: corrugated
  if (b.mat === 'wood' || b.mat === 'crate') return 'plank'; // barns and crates
  return 'box';
}
