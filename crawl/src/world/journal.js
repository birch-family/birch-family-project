// The three places the engine writes things down: a crawler's own feed, the ticker everyone sees, and a
// party's chat. Each keeps only its newest entries, because the whole world is sent on every change.

/** Compact id that is unique within a world: its prefix and the world's running number. */
export function nextId(world, prefix) {
  world.seq = (Number(world.seq) || 0) + 1;
  return `${prefix}-${world.seq}`;
}

const keep = (list, entry, max) => [...(Array.isArray(list) ? list : []), entry].slice(-max);
export function pushFeed(crawler, entry) { if (crawler) crawler.feed = keep(crawler.feed, entry, 45); }
export function pushTicker(world, entry) { world.ticker = keep(world.ticker, entry, 40); }
export function pushPartyChat(party, entry) { if (party) party.chat = keep(party.chat, entry, 80); }
