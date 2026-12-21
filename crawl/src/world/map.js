// Floor One Persistent World Map graph, fog-of-war helpers, and real-world collapse clock math.
// Pure: no DOM. Shared by the 24/7 World Host and every player's Dungeon Map view.

export const FLOOR_ONE_COLLAPSE_DAYS = 6;
export const DAY_MS = 24 * 3600 * 1000;
export const ONLINE_WINDOW_MS = 150 * 1000; // considered online if heartbeated within 2.5 min (pairs with 60s visible-tab heartbeat)
export const SAFEROOM_HP_INTERVAL_MS = 15 * 60 * 1000; // +1 health slot every 15 real min in a saferoom
export const SAFEROOM_MANA_INTERVAL_MS = 10 * 60 * 1000; // +1 mana every 10 real min in a saferoom

/**
 * Interconnected Floor One persistent dungeon graph.
 * Coordinates (x, y) are in 0..1000 x 0..640 SVG map space so every screen scales cleanly.
 */
export const WORLD_ROOMS = [
  {
    id: 'staircase',
    title: 'The Entry Stairwell',
    subtitle: 'Where the world above ended',
    kind: 'entry',
    x: 95,
    y: 320,
    exits: ['hallway'],
    saferoom: false,
    description: 'Concrete steps descend from a glowing doorway into damp dungeon air. The System’s welcome chimes echo off the stone.',
    pois: [
      { id: 'entry-sign', label: 'Flickering System Kiosk', icon: '📺', check: null, text: '“FLOOR ONE ACTIVE. Reach a Stairwell before collapse or be recycled. Entertainment value is mandatory.”' },
    ],
    mobs: [],
  },
  {
    id: 'hallway',
    title: 'The Lichen-Lit Hallway',
    subtitle: 'Pale green glow & distant shouting',
    kind: 'corridor',
    x: 275,
    y: 320,
    exits: ['staircase', 'tutorial-guild', 'bookstore', 'food-stall'],
    saferoom: false,
    description: 'A long brick indoor street lit by eerie greenish lichen. Neon arrows blink toward a Tutorial Guild while side doors vanish into rubble.',
    pois: [
      { id: 'dropped-pack', label: 'Dropped Crawler Backpack', icon: '🎒', check: { stat: 'int', difficulty: 11, label: 'Rummage through the backpack' }, rewardItem: 'healing-potion', text: 'Someone bolted in a hurry—tucked beneath a torn hoodie is a fresh Healing Potion!' },
    ],
    mobs: [
      { id: 'goblin-scout', name: 'Goblin Scavenger', hp: 8, maxHp: 8, evade: 11, damage: '1d4+1', attackName: 'Rusty Shiv', xp: 15 },
    ],
  },
  {
    id: 'tutorial-guild',
    title: 'The Tutorial Guild',
    subtitle: 'Safe refuge · Unlocks Crawler Interface',
    kind: 'guild',
    x: 465,
    y: 125,
    exits: ['hallway', 'bounty-alcove', 'maintenance'],
    saferoom: true,
    unlocksHud: true,
    description: 'A warm, brightly lit reception room buzzing with glowing terminals. Stepping inside brings your full Crawler Interface online and offers safe rest.',
    npcs: ['Mordecai', 'Madame Tousant', 'Shaellian'],
    pois: [
      { id: 'guild-locker', label: 'Starter Supply Locker', icon: '🧰', check: null, rewardItem: 'f1-knife', text: 'The Guild attendant slides a standard-issue Knife (Dagger) across the counter. “Try not to poke your own eye out.”' },
    ],
    mobs: [],
  },
  {
    id: 'bookstore',
    title: 'The Ruined Bookstore',
    subtitle: 'Collapsed shelves & hollow tomes',
    kind: 'loot',
    x: 465,
    y: 320,
    exits: ['hallway', 'saferoom-14', 'baboon-den'],
    saferoom: false,
    description: 'An earth bookstore punched straight into the dungeon crust—tilted mahogany bookcases, scattered paperbacks, and dust motes dancing in green light.',
    pois: [
      { id: 'hollow-bookcase', label: 'Suspicious Mahogany Bookcase', icon: '📚', check: { skill: 'Perception', stat: 'int', difficulty: 12, label: 'Search the bookcase' }, rewardItem: 'f1-knife', text: 'A hollow cookbook clicks open on brass hinges—revealing a balanced dagger stashed inside!' },
    ],
    mobs: [
      { id: 'book-rat', name: 'Blighted Sewer Rat', hp: 6, maxHp: 6, evade: 10, damage: '1d4', attackName: 'Gnawing Bite', xp: 12 },
    ],
  },
  {
    id: 'food-stall',
    title: 'Collapsed Food Stall',
    subtitle: 'Warm pretzel smell & cracked glass',
    kind: 'loot',
    x: 465,
    y: 515,
    exits: ['hallway', 'baboon-den'],
    saferoom: false,
    description: 'A half-crushed mall pretzel counter wedged into dungeon masonry. The warmer still hums mysteriously.',
    pois: [
      { id: 'pretzel-warmer', label: 'Humming Warmer Cabinet', icon: '🥨', check: { stat: 'dex', difficulty: 11, label: 'Reach past the sparking door' }, rewardItem: 'mana-potion', text: 'Behind stale pretzels sits an untouched shimmering blue Mana Potion!' },
    ],
    mobs: [],
  },
  {
    id: 'bounty-alcove',
    title: 'Syndicate Bounty Alcove',
    subtitle: 'Rumors, sponsor drops & trade post',
    kind: 'hub',
    x: 685,
    y: 90,
    exits: ['tutorial-guild', 'saferoom-14'],
    saferoom: true,
    description: 'Holographic viewer-ratings boards flicker above a bronze trading kiosk. Crawlers leave chalk notes here for whoever comes next.',
    pois: [
      { id: 'bounty-board', label: 'Glowing Bounty Board', icon: '📋', check: null, text: 'BOUNTY ACTIVE: Clear the Screaming Baboons in the Commons or locate the Floor 1 Collapse Stairwell before Day 6!', leadsTo: 'baboon-den', leadText: 'The bounty is on the baboons in the Commons.' },
    ],
    mobs: [],
  },
  {
    id: 'maintenance',
    title: 'Goblin Maintenance Tunnel',
    subtitle: 'Clanging pipes & ambush shadows',
    kind: 'danger',
    x: 685,
    y: 240,
    exits: ['tutorial-guild', 'saferoom-14', 'floor1-stairs'],
    saferoom: false,
    description: 'Low steam pipes hiss overhead while crude goblin warning totems rattle in the draft. A heavy iron hatch leads east toward deeper stonework.',
    pois: [
      { id: 'pipe-stash', label: 'Grease-Stained Tool Chest', icon: '🔧', check: { stat: 'dex', difficulty: 13, label: 'Pick the rusted latch' }, rewardItem: 'leather-jacket', text: 'Inside the tool chest is a reinforced Leather Jacket (DR 1)!' },
    ],
    mobs: [
      { id: 'goblin-bruiser', name: 'Goblin Chopper', hp: 12, maxHp: 12, evade: 12, damage: '1d6+1', attackName: 'Cleaver Swing', xp: 25 },
    ],
  },
  {
    id: 'saferoom-14',
    title: 'Safe Room #14',
    subtitle: 'Blast door · Passive HP/Mana recovery',
    kind: 'saferoom',
    x: 685,
    y: 395,
    exits: ['bookstore', 'bounty-alcove', 'maintenance', 'baboon-den'],
    saferoom: true,
    description: 'A sturdy steel Safe Room with cots, a glowing water dispenser, and a loot-box scanner. Logging off here heals HP and Mana over real-world minutes.',
    pois: [
      { id: 'saferoom-cot', label: 'Recovery Cots & Scanner', icon: '🛏️', check: null, text: 'Safe Room active: Loot boxes can be opened here, and resting recovers HP & Mana automatically over real time.' },
    ],
    mobs: [],
  },
  {
    id: 'baboon-den',
    title: 'The Baboon Commons',
    subtitle: 'Screaming dungeon baboons & guarded loot',
    kind: 'danger',
    x: 685,
    y: 545,
    exits: ['bookstore', 'food-stall', 'saferoom-14', 'floor1-stairs'],
    saferoom: false,
    description: 'Broken fountain tile and snarling silhouettes—red-eyed Dungeon Baboons prowl around a gleaming bronze crate.',
    pois: [
      { id: 'baboon-crate', label: 'Dented Bronze Supply Crate', icon: '🎁', check: { stat: 'str', difficulty: 13, label: 'Pry open the bronze crate' }, rewardItem: 'longsword', text: 'The lid snaps off with a metallic screech, revealing a keen Longsword!' },
    ],
    mobs: [
      { id: 'dungeon-baboon', name: 'Dungeon Baboon', hp: 14, maxHp: 14, evade: 12, damage: '1d6+2', attackName: 'Frenzied Mauling', xp: 35 },
    ],
  },
  {
    id: 'floor1-stairs',
    title: 'Floor 1 Collapse Stairwell',
    subtitle: 'Objective · Descend before Day 6 Collapse',
    kind: 'stairwell',
    x: 895,
    y: 320,
    exits: ['maintenance', 'baboon-den'],
    saferoom: true,
    description: 'A towering obsidian archway ringed with countdown runes. Crawlers who reach this stairwell before the 6-day Floor Collapse timer hits zero survive to Floor Two!',
    pois: [
      { id: 'stairwell-gate', label: 'Floor Two Descent Gate', icon: '⬇️', check: null, text: 'STAIRWELL LOCKED UNTIL FLOOR COLLAPSE CHECK-IN — your crawler is logged as safe at the Floor 1 Stairwell!' },
    ],
    mobs: [],
  },
];

export const ROOM_BY_ID = new Map(WORLD_ROOMS.map((r) => [r.id, r]));

export const getRoom = (id) => ROOM_BY_ID.get(id) || null;

export function adjacentRooms(roomId) {
  const r = getRoom(roomId);
  if (!r) return [];
  return (r.exits || []).map((id) => getRoom(id)).filter(Boolean);
}

/** Compass direction label from `fromRoom` to `toRoom` on the 1000x640 map. */
export function directionLabel(fromRoom, toRoom) {
  if (!fromRoom || !toRoom) return '';
  const dx = (toRoom.x || 0) - (fromRoom.x || 0);
  const dy = (toRoom.y || 0) - (fromRoom.y || 0);
  if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return '';
  const ang = Math.atan2(dy, dx) * (180 / Math.PI); // 0 = East, 90 = South, -90 = North
  if (ang >= -22.5 && ang < 22.5) return 'East';
  if (ang >= 22.5 && ang < 67.5) return 'Southeast';
  if (ang >= 67.5 && ang < 112.5) return 'South';
  if (ang >= 112.5 && ang < 157.5) return 'Southwest';
  if (ang >= 157.5 || ang < -157.5) return 'West';
  if (ang >= -157.5 && ang < -112.5) return 'Northwest';
  if (ang >= -112.5 && ang < -67.5) return 'North';
  return 'Northeast';
}

/** Shortest-path next hop from `fromId` toward `toId` (or null if same/unreachable). */
export function shortestNextStep(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return null;
  if (!ROOM_BY_ID.has(fromId) || !ROOM_BY_ID.has(toId)) return null;
  const visited = new Set([fromId]);
  const queue = [[fromId, null]];
  while (queue.length) {
    const [cur, firstHop] = queue.shift();
    const r = ROOM_BY_ID.get(cur);
    for (const ex of r?.exits || []) {
      if (visited.has(ex)) continue;
      const hop = firstHop || ex;
      if (ex === toId) return getRoom(hop);
      visited.add(ex);
      queue.push([ex, hop]);
    }
  }
  return null;
}

/** True when a crawler's last heartbeat is within ONLINE_WINDOW_MS. */
export function isCrawlerOnline(crawler, now = Date.now()) {
  return !!crawler && Number.isFinite(crawler.lastSeen) && (now - crawler.lastSeen) <= ONLINE_WINDOW_MS;
}

/**
 * Compute a crawler's effective Fog-of-War map:
 *  - `discovered`: Map<roomId, { by: crawlerId, byName: string, shared: boolean }>
 *    Includes the crawler's own discovered rooms PLUS every room discovered by anyone in their Party!
 *  - `peekable`: Set<roomId> of undiscovered rooms directly adjacent to any discovered room
 *    (shown as mysterious "???" fog silhouettes so players know where exits lead).
 */
export function effectiveFog(world, playerId) {
  const me = world?.crawlers?.[playerId];
  const discovered = new Map();
  if (!me) return { discovered, peekable: new Set() };

  for (const rid of me.discovered || []) {
    if (ROOM_BY_ID.has(rid)) discovered.set(rid, { by: playerId, byName: me.name, shared: false });
  }

  // Merge party teammates' discovered rooms as shared map intel!
  const party = me.partyId ? world.parties?.[me.partyId] : null;
  if (party && Array.isArray(party.members)) {
    for (const mateId of party.members) {
      if (mateId === playerId) continue;
      const mate = world.crawlers?.[mateId];
      if (!mate) continue;
      for (const rid of mate.discovered || []) {
        if (ROOM_BY_ID.has(rid) && !discovered.has(rid)) {
          discovered.set(rid, { by: mateId, byName: mate.name, shared: true });
        }
      }
    }
  }

  const peekable = new Set();
  for (const rid of discovered.keys()) {
    const room = ROOM_BY_ID.get(rid);
    for (const ex of room?.exits || []) {
      if (!discovered.has(ex) && ROOM_BY_ID.has(ex)) peekable.add(ex);
    }
  }

  return { discovered, peekable };
}

/** Format real-world countdown until Floor Collapse (never altered by in-game actions). */
export function formatCollapseCountdown(collapseAt, now = Date.now()) {
  const rem = Math.max(0, Number(collapseAt) - now);
  if (rem <= 0) return { collapsed: true, remainingMs: 0, text: 'FLOOR COLLAPSED', short: '0d 0h' };
  const totalSec = Math.floor(rem / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const text = days > 0 ? `${days}d ${hours}h ${mins}m` : hours > 0 ? `${hours}h ${mins}m ${secs}s` : `${mins}m ${secs}s`;
  return { collapsed: false, remainingMs: rem, days, hours, mins, text, short: `${days}d ${hours}h` };
}
