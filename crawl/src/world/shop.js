// Duty Free: somewhere to spend Floor Two's gold. The shelves change every eight hours, and are worked out
// from the clock, so every device shows the same ones. Pure.
import { FLOOR_TWO_POOLS } from './items2.js';

export const SHOP_ROOM = 'duty-free';
const SHELF_MS = 8 * 3600 * 1000;
const PRICE = { bronze: 45, silver: 130, gold: 360 };
const ALWAYS = [['healing-potion', 15], ['mana-potion', 15]];
const hashOf = (s) => { let n = 2166136261; for (const ch of String(s)) n = Math.imul(n ^ ch.charCodeAt(0), 16777619); n ^= n >>> 15; n = Math.imul(n, 2246822507); return (n ^ (n >>> 13)) >>> 0; };

/** What's for sale now: [{ itemId, price }], and when it changes. */
export function shopStock(world, now) {
  const shift = Math.floor(now / SHELF_MS); const taken = new Set(ALWAYS.map(([id]) => id));
  const pick = (tier, k) => {
    const pool = FLOOR_TWO_POOLS[tier].filter((id) => !taken.has(id));
    const itemId = pool[hashOf(`${world?.id}|${shift}|${tier}|${k}`) % pool.length]; taken.add(itemId);
    return { itemId, price: PRICE[tier] };
  };
  return { items: [...ALWAYS.map(([itemId, price]) => ({ itemId, price })), pick('bronze', 1), pick('silver', 1), pick('silver', 2), pick('gold', 1)], changesAt: (shift + 1) * SHELF_MS };
}
