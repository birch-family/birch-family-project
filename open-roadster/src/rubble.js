// What a block turns into when it breaks, and what flies off it. Pure (no three.js), so it is
// covered by node tests; render.js and fx.js do the drawing.
//
// Physics still treats every broken block as one box (sim.js), but chunky boxes are never *drawn*
// as boxes once they break: they become a clump of rubble (stone chunks, a heap of planks or
// crumpled metal sheets) in the block's own colour, with chips, glass shards and dust flying off.

/** Rubble look for a block once it breaks: 'stone' | 'wood' | 'metal', or null (drawn as before). */
export function rubbleKind(b, style) {
  // thin things (fence boards) and small round things (lamp posts, hay bales, trunks, tree tops)
  // already look like what they are when they fly
  if (style === 'roof') return 'stone'; // a pile of roof tiles
  if (style === 'cyl') return b.mat === 'metal' && b.hx > 1.5 ? 'metal' : null; // tanks and silos
  if (style === 'blob') return null;
  if (Math.min(b.hx, b.hy, b.hz) < 0.3) return null;
  if (b.mat === 'metal') return 'metal';
  if (b.mat === 'wood' || b.mat === 'crate') {
    // timber houses downtown and in the suburbs are drawn with siding but are framed buildings:
    // they come down as beams and boards, like barns and crates
    return 'wood';
  }
  return 'stone';
}

const DUSTY = 0x9c968c; // rubble picks up a coat of dust and loses some of its paint colour

/** Colour (hex) of a block's rubble: its own colour, dulled towards dust. */
export function rubbleColor(b, kind) {
  let base = b.color;
  if (b.mat === 'glass') base = 0x8f969c; // glass towers are concrete frames behind the glass
  const dust = kind === 'metal' ? 0.15 : kind === 'wood' ? 0.25 : 0.4;
  return mixHex(base, DUSTY, dust);
}

/**
 * What flies off a block as it breaks, before the per-device effects level is applied.
 * chips: small pieces of the material; shards: glass or sheet metal; dust: soft clouds;
 * leaves: green flakes; straw: hay.
 */
export function smashEffect(b, style) {
  const big = b.hx * b.hy * b.hz > 2; // a whole storey of a building, not a crate
  const windows = style === 'glass' || style === 'shop' || style === 'concrete' || style === 'brick' || style === 'house';
  switch (b.mat) {
    case 'glass': return { chips: 4, chipColor: 0x8f969c, shards: 6, shardColor: 0xbfe3f5, dust: 2, dustColor: 0xc9c6c0 };
    case 'brick': return { chips: big ? 6 : 3, chipColor: b.color, shards: windows ? 2 : 0, shardColor: 0xbfe3f5, dust: big ? 2 : 1, dustColor: 0xc4a596 };
    case 'concrete': return { chips: big ? 6 : 3, chipColor: 0xb8b4aa, shards: windows ? 2 : 0, shardColor: 0xbfe3f5, dust: big ? 2 : 1, dustColor: 0xd2cec6 };
    case 'wood': return { chips: big ? 6 : 3, chipColor: mixHex(b.color, 0x9a7b55, 0.5), shards: windows ? 2 : 0, shardColor: 0xbfe3f5, dust: 1, dustColor: 0xc8b79a };
    case 'crate': return { chips: 4, chipColor: 0xb98447, shards: 0, dust: 1, dustColor: 0xc8b79a };
    case 'metal': return { chips: 2, chipColor: 0x7d858c, shards: 4, shardColor: mixHex(b.color, 0xd0d4d8, 0.3), dust: 1, dustColor: 0xb0b2b4, sparks: 6 };
    case 'hay': return { chips: 0, shards: 0, dust: 1, dustColor: 0xe8d590, straw: 10 };
    case 'leaves': return { chips: 0, shards: 0, dust: 0, leaves: 12, leafColor: b.color };
    case 'trunk': return { chips: 3, chipColor: 0x6b4a2b, shards: 0, dust: 0 };
    case 'fence': return { chips: 2, chipColor: 0xf1ede4, shards: 0, dust: 0 };
    case 'lamp': return { chips: 0, shards: 2, shardColor: 0xfff3c0, dust: 0, sparks: 4 };
    default: return { chips: 2, chipColor: b.color, shards: 0, dust: 1, dustColor: 0xc8c8c8 };
  }
}

/** Scale an effect count by the effects level (0..1), keeping at least one of anything asked for. */
export function scaled(count, level) {
  if (!count || level <= 0) return 0;
  return Math.max(1, Math.round(count * level));
}

export function mixHex(a, b, t) {
  const ch = (h, s) => (h >> s) & 255;
  const m = (s) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}
