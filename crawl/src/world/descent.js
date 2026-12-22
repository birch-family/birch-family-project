// Going down: taking the stairs, falling when a floor closes, and the highlight reel that decides who's
// watching when you land. Pure: changes the world it's given.
import { CLOCKS, DAY_MS, FLOORS, FLOOR_DAYS, LAST_FLOOR, ROAMERS, ROOM_BY_ID, floorClosesAt, floorOf, isCrawlerOnline, isStairwell } from './map.js';
import { nextId, pushFeed, pushPartyChat, pushTicker } from './journal.js';
import { STYLES, crowd, newFame, FAME_FROM_FLOOR } from './fame.js';

const n = (v) => Math.max(0, Number(v) || 0);
const BOSS_NAMES = new Map([...Object.values(FLOORS).flatMap((f) => f.rooms).flatMap((r) => r.mobs.filter((m) => m.boss)), ...ROAMERS.map((r) => r.mob)].map((m) => [m.id, m.name]));
export const bossName = (id) => BOSS_NAMES.get(id) || id;
/** Bosses in a list of things somebody has beaten, by id, once each. For saves from before bosses were counted. */
export const bossesIn = (killLog) => [...new Set((killLog || []).map((k) => [...BOSS_NAMES].find(([, name]) => name === k?.name)?.[0]).filter(Boolean))];

/** What of Floor One was worth filming, and the crowd it draws. Under a thousand followers: the first fan box has to be earned downstairs. */
export function highlightReel(c) {
  const bosses = c.bossLog || []; const places = (c.discovered || []).length; const deeds = Object.entries(c.deeds || {}).sort((a, b) => b[1] - a[1]);
  const clips = [
    ...bosses.slice(-3).map((id) => ({ icon: '👑', text: `Beating ${bossName(id)}` })),
    n(c.kills) >= 5 && { icon: '💥', text: `${c.kills} monsters, set to music` },
    deeds[0]?.[1] >= 5 && { icon: STYLES[deeds[0][0]]?.[0] || '🎬', text: `A montage called “${STYLES[deeds[0][0]]?.[1] || 'Doing Things'}”` },
    places >= 15 && { icon: '🗺️', text: `${places} places, sped up` },
    n(c.rescues) > 0 && { icon: '🚑', text: `Being carried out by the collar${c.rescues > 1 ? `, ${c.rescues} times` : ''}` },
  ].filter(Boolean).slice(0, 5);
  if (!clips.length) clips.push({ icon: '🥾', text: 'Eleven seconds of you looking for the stairs' });
  const views = Math.min(16000, 1500 + n(c.kills) * 90 + bosses.length * 1400 + places * 40 + n(c.level) * 300 + (c.achievements || []).length * 120);
  return { clips, views, followers: Math.min(950, Math.round(views * 0.06)) };
}

/** Take a crawler to the next floor. `fell`: the floor closed under them, which costs health, gold and the reel. */
export function goDown(world, c, now, { fell = false } = {}) {
  const to = FLOORS[Math.min(LAST_FLOOR, floorOf(c.roomId) + 1)];
  c.descents = [...(c.descents || []), { floor: to.n, at: now, ...(fell ? { fell: true } : {}) }].slice(-6);
  Object.assign(c, { roomId: to.start, survived: false, hudUnlocked: true, pendingRoll: null, nextRolls: [], hints: {}, combatActions: 2, combatRound: 1, combatGuard: false, firstStrikeUsed: false, quickItemUsedThisRound: false, favorUsedThisRound: false, lastHealAt: now, lastManaAt: now });
  delete c.trip; delete c.lastHurt;
  if (!(c.discovered || []).includes(to.start)) c.discovered = [...(c.discovered || []), to.start];
  const lost = fell ? Math.floor(n(c.gold) / 2) : 0;
  if (fell) { c.gold = n(c.gold) - lost; c.hp = Math.max(1, Math.min(n(c.hp) || 1, Math.ceil(c.maxHp / 2))); } else { c.hp = c.maxHp; c.mana = c.maxMana; }
  if (to.n >= FAME_FROM_FLOOR && !c.fame) {
    c.fame = newFame();
    const reel = fell ? { clips: [], views: 0, followers: 0 } : highlightReel(c);
    Object.assign(c.fame, { views: reel.views, followers: reel.followers, hot: Math.round(reel.views * 0.2), hotAt: now });
    c.arrival = { at: now, floor: to.n, ...reel, ...(fell ? { fell: true, lost } : {}) };
  }
  pushFeed(c, {
    id: nextId(world, 'f'), at: now, kind: 'milestone',
    text: fell ? `🕳️ ${FLOORS[to.n - 1].name} collapsed under you. You land in ${to.name}, winded and lighter in the pocket.`
      : `⬇️ You take the stairs down to ${to.name}. Your health and Mana are full again.${c.arrival?.at === now ? ` Your highlight reel is already playing: ${crowd(c.fame.views)} views.` : ''}`,
    ...(lost ? { gains: [{ k: 'gold', text: `−${lost} Gold`, bad: true }] } : {}),
  });
  pushTicker(world, { id: nextId(world, 't'), at: now, kind: 'milestone', text: fell ? `🕳️ ${c.name} fell through to ${to.name}.` : `⬇️ ${c.name} has gone down to ${to.name}!` });
  const party = c.partyId ? world.parties?.[c.partyId] : null;
  if (party) pushPartyChat(party, { id: nextId(world, 'c'), at: now, kind: 'system', fromId: null, fromName: 'System', text: `${c.name} is on ${to.name} now.` });
}

const here = (world) => Object.values(world.crawlers || {}).filter((c) => c && ROOM_BY_ID.has(c.roomId));
const wordFor = (f) => FLOORS[f].name;

/**
 * Floors whose time is up: everybody still on one goes down, by the stairs if they were at them, or the hard
 * way. Nobody is moved once the last floor has closed too. Returns true if anything changed.
 */
export function closeFloors(world, now) {
  if (now >= floorClosesAt(world, LAST_FLOOR)) return false;
  let changed = false; const dropped = new Set();
  for (let f = 1; f < LAST_FLOOR && now >= floorClosesAt(world, f); f += 1) {
    const shut = Number(world.shut) || (world.floorOneShut ? 1 : 0); // how many floors have been announced as gone
    if (shut < f) { world.shut = f; changed = true; pushTicker(world, { id: nextId(world, 't'), at: now, kind: 'system', text: `💥 ${wordFor(f).toUpperCase()} HAS COLLAPSED. ${wordFor(f + 1)} is ${f === 1 ? 'open to viewers' : 'next'}.` }); }
    for (const c of here(world).filter((x) => floorOf(x.roomId) === f)) {
      // Nobody falls twice in one go, or falls from a floor that had already gone when they joined, or was
      // left behind by a vote they never saw.
      const spared = dropped.has(c.id) || c.excused || (Number(world.freeStairs === true ? 1 : world.freeStairs) || 0) >= f || (Number(c.joinedAt) || 0) >= floorClosesAt(world, f);
      const fell = !spared && !isStairwell(c.roomId);
      goDown(world, c, now, { fell }); dropped.add(c.id); changed = true;
    }
  }
  return changed;
}

/** How long everyone has to change their mind once the last of them reaches the stairs. */
export const MUSTER_MS = 60 * 1000;

/**
 * Who's at the stairs. The floor in question is the highest one anybody is still on, and a crawler who has
 * already gone down counts as having been. Null when there's nowhere further to go.
 */
export function musterFor(world) {
  const all = here(world); if (!all.length) return null;
  const waited = all.filter((c) => !c.excused); const count = waited.length ? waited : all;
  const floor = Math.min(...count.map((c) => floorOf(c.roomId)));
  if (floor >= LAST_FLOOR) return null;
  const ready = count.filter((c) => floorOf(c.roomId) > floor || isStairwell(c.roomId)); const missing = count.filter((c) => !ready.includes(c));
  return { floor, ready, missing, total: count.length, closesAt: world.muster?.floor === floor ? Number(world.muster.at) || 0 : 0 };
}

/** Close this floor, and any above it, right now. The ones below get their full time from here. */
function closeEarly(world, floor, now) {
  for (let f = 1; f <= floor; f += 1) if (floorClosesAt(world, f) > now) world[CLOCKS[f]] = now;
  for (let f = floor + 1; f <= LAST_FLOOR; f += 1) world[CLOCKS[f]] = now + (f - floor) * FLOOR_DAYS * DAY_MS;
}

/**
 * When every crawler in the world has made it to the stairs there's nothing left to wait for: the floor
 * closes a minute later and everyone starts the next one together. Anybody stepping away stops it. A floor
 * that everyone has already left closes at once. Returns true if anything changed.
 */
export function gather(world, now) {
  for (const c of here(world)) if (c.excused && isCrawlerOnline(c, now) && Number(c.lastSeen) > Number(c.excused)) delete c.excused; // they're back
  const all = here(world); if (!all.length) return false;
  const top = Math.min(...all.filter((c) => !c.excused || all.every((x) => x.excused)).map((c) => floorOf(c.roomId)));
  let changed = false;
  if (top > 1 && now < floorClosesAt(world, top - 1)) { closeEarly(world, top - 1, now); changed = true; }
  const m = musterFor(world);
  if (!m || m.missing.length || now >= floorClosesAt(world, m.floor)) { if (world.muster) { delete world.muster; changed = true; } return changed; }
  if (!m.closesAt) {
    world.muster = { floor: m.floor, at: now + MUSTER_MS };
    pushTicker(world, { id: nextId(world, 't'), at: now, kind: 'system', text: `🚨 ${m.total > 1 ? 'EVERY CRAWLER IS' : 'THE ONLY CRAWLER IN THE DUNGEON IS'} AT THE STAIRS. ${wordFor(m.floor)} closes in one minute, and ${wordFor(m.floor + 1)} begins. Step away to stop it.` });
    return true;
  }
  if (now < m.closesAt) return changed;
  delete world.muster; closeEarly(world, m.floor, now);
  return true;
}
