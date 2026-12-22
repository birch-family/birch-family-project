// Somewhere to spend what the monsters drop: Duty Free on Floor Two, and the pawnshop on Floor Three. The
// shelves change every eight hours, and are worked out from the clock, so every device shows the same ones. Pure.
import { FLOOR_TWO_POOLS } from './items2.js';
import { FLOOR_THREE_POOLS } from './items3.js';
import { skyAt } from './map.js';

export const SHOP_ROOM = 'duty-free';
/** Each shop: what it stocks, what it charges, and whether it's cheaper after dark. */
export const SHOPS = {
  [SHOP_ROOM]: { pools: FLOOR_TWO_POOLS, price: { bronze: 45, silver: 130, gold: 360 }, thanks: 'The till says THANK YOU in eleven languages.' },
  'the-pawnshop': { pools: FLOOR_THREE_POOLS, price: { bronze: 80, silver: 210, gold: 520 }, night: 0.75, thanks: 'Vesper crosses somebody’s name out of the ledger.' },
};
export const isShop = (roomId) => Object.hasOwn(SHOPS, roomId);
const SHELF_MS = 8 * 3600 * 1000;
const ALWAYS = [['healing-potion', 15], ['mana-potion', 15]];
const hashOf = (s) => { let n = 2166136261; for (const ch of String(s)) n = Math.imul(n ^ ch.charCodeAt(0), 16777619); n ^= n >>> 15; n = Math.imul(n, 2246822507); return (n ^ (n >>> 13)) >>> 0; };

/** What's for sale now: [{ itemId, price }], when it changes, and whether it's marked down for the night. `cut` is a crawler's own discount. */
export function shopStock(world, now, roomId = SHOP_ROOM, cut = 0) {
  const shop = SHOPS[roomId] || SHOPS[SHOP_ROOM];
  const shift = Math.floor(now / SHELF_MS); const taken = new Set(ALWAYS.map(([id]) => id));
  const dark = !!shop.night && skyAt(now).night;
  const cost = (n) => Math.max(1, Math.round(n * (dark ? shop.night : 1) * (1 - cut)));
  const pick = (tier, k) => {
    const pool = shop.pools[tier].filter((id) => !taken.has(id));
    const itemId = pool[hashOf(`${world?.id}|${shift}|${tier}|${k}${roomId === SHOP_ROOM ? '' : roomId}`) % pool.length]; taken.add(itemId);
    return { itemId, price: cost(shop.price[tier]) };
  };
  return { items: [...ALWAYS.map(([itemId, price]) => ({ itemId, price: cost(price) })), pick('bronze', 1), pick('silver', 1), pick('silver', 2), pick('gold', 1)], changesAt: (shift + 1) * SHELF_MS, dark, nightly: !!shop.night };
}
