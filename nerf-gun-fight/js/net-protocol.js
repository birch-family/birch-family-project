// Pure multiplayer protocol helpers: room codes, join links, roster & bot fill,
// and compact snapshot/input serialization for WebRTC DataChannels & Firebase RTDB.

import { packZones } from './zones-core.js';

export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const PLAYER_COLORS = [
  { id: 'blue', name: 'Cobalt', hex: '#0095ff' },
  { id: 'orange', name: 'Blaze', hex: '#ff6b00' },
  { id: 'lime', name: 'Neon Lime', hex: '#22c55e' },
  { id: 'magenta', name: 'Hyper Pink', hex: '#e879f9' },
  { id: 'gold', name: 'Volt Gold', hex: '#facc15' },
  { id: 'crimson', name: 'Crimson', hex: '#f43f5e' },
  { id: 'cyan', name: 'Aqua', hex: '#06b6d4' },
  { id: 'violet', name: 'Ultraviolet', hex: '#8b5cf6' },
];

export const DEFAULT_MAX_PLAYERS = 6;

export function generateRoomCode(rand = Math.random) {
  let code = '';
  for (let i = 0; i < 4; i += 1) {
    code += ROOM_ALPHABET[Math.floor(rand() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

export function sanitizePlayerName(raw, fallback = 'Nerfer') {
  if (!raw || typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 16);
  return cleaned || fallback;
}

export function generateClientId(prefix = 'p', rand = Math.random) {
  const token = Math.floor(rand() * 0xffffffff).toString(36).padStart(6, '0');
  const tail = (Date.now() % 46656).toString(36).padStart(3, '0');
  return `${prefix}_${token}${tail}`;
}

/** Build the phone join URL encoded into the TV lobby QR code. */
export function buildJoinUrl({ origin, pathname, roomCode, demo = false, dbOverride = '', version = '' }) {
  const dir = pathname.endsWith('/')
    ? pathname
    : pathname.slice(0, pathname.lastIndexOf('/') + 1);
  const url = new URL(`${dir}play.html`, origin);
  url.searchParams.set('room', normalizeRoomCode(roomCode));
  if (demo) {
    url.searchParams.set('demo', '1');
  } else if (dbOverride) {
    url.searchParams.set('db', dbOverride);
  }
  if (version) {
    url.searchParams.set('v', String(version).replace(/^v/i, ''));
  }
  return url.toString();
}

/**
 * Resolve final teams & colors for human lobby players + optional AI bot fill.
 * Pure function so team balancing is deterministic and unit-tested.
 */
export function buildMatchRoster({
  mode = 'squad',
  humans = [],
  fillBots = true,
  aiNames = ['DartVader', 'FoamNinja', 'BlitzKid', 'TriggerHappy', 'Ricochet', 'MegaMike'],
  maxSlots = DEFAULT_MAX_PLAYERS,
}) {
  const sortedHumans = [...humans]
    .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))
    .slice(0, maxSlots);

  const slots = [];
  const usedNames = new Set(sortedHumans.map((h) => h.name.toLowerCase()));
  let botCursor = 0;
  const nextBotName = () => {
    for (let tries = 0; tries < aiNames.length * 2; tries += 1) {
      const candidate = aiNames[botCursor % aiNames.length];
      botCursor += 1;
      if (!usedNames.has(candidate.toLowerCase())) {
        usedNames.add(candidate.toLowerCase());
        return candidate;
      }
    }
    return `Bot-${botCursor + 1}`;
  };

  if (mode === 'squad' || mode === 'zones') {
    let blueCount = 0;
    let orangeCount = 0;
    const assigned = [];

    // First honor explicit team preferences up to half capacity (or balanced cap)
    const teamCap = Math.max(3, Math.ceil(sortedHumans.length / 2));
    for (const h of sortedHumans) {
      let team = h.teamPref === 'blue' || h.teamPref === 'orange' ? h.teamPref : 'auto';
      if (team === 'blue' && blueCount >= teamCap) team = 'auto';
      if (team === 'orange' && orangeCount >= teamCap) team = 'auto';
      if (team === 'auto') {
        team = blueCount <= orangeCount ? 'blue' : 'orange';
      }
      if (team === 'blue') blueCount += 1;
      else orangeCount += 1;
      assigned.push({
        id: h.id,
        name: sanitizePlayerName(h.name),
        isHuman: true,
        team,
        color: team === 'blue' ? '#0095ff' : '#ff6b00',
        accentColor: h.color || (team === 'blue' ? '#38bdf8' : '#fb923c'),
      });
    }
    slots.push(...assigned);

    if (fillBots) {
      const targetPerTeam = Math.max(3, blueCount, orangeCount);
      while (blueCount < targetPerTeam) {
        slots.push({
          id: `bot-blue-${blueCount}`,
          name: nextBotName(),
          isHuman: false,
          team: 'blue',
          color: '#38bdf8',
          startSlot: blueCount % 3,
        });
        blueCount += 1;
      }
      while (orangeCount < targetPerTeam) {
        slots.push({
          id: `bot-orange-${orangeCount}`,
          name: nextBotName(),
          isHuman: false,
          team: 'orange',
          color: '#ff6b00',
          startSlot: 1 + (orangeCount % 3),
        });
        orangeCount += 1;
      }
    }
  } else if (mode === 'ffa') {
    sortedHumans.forEach((h, idx) => {
      const fallback = PLAYER_COLORS[idx % PLAYER_COLORS.length].hex;
      slots.push({
        id: h.id,
        name: sanitizePlayerName(h.name),
        isHuman: true,
        team: `ffa-${idx}`,
        color: h.color || fallback,
      });
    });

    if (fillBots) {
      const targetTotal = Math.max(6, sortedHumans.length);
      for (let i = sortedHumans.length; i < targetTotal; i += 1) {
        slots.push({
          id: `bot-ffa-${i}`,
          name: nextBotName(),
          isHuman: false,
          team: `ffa-${i}`,
          color: PLAYER_COLORS[i % PLAYER_COLORS.length].hex,
          startSlot: 1 + (i % 3),
        });
      }
    }
  } else {
    // Co-op Wave Defense: all human players on Blue team!
    sortedHumans.forEach((h, idx) => {
      slots.push({
        id: h.id,
        name: sanitizePlayerName(h.name),
        isHuman: true,
        team: 'blue',
        color: h.color || (idx === 0 ? '#0095ff' : '#38bdf8'),
      });
    });
    // If TV starts an exhibition wave with 0 humans, add 2 friendly bots to watch
    if (sortedHumans.length === 0) {
      for (let i = 0; i < 2; i += 1) {
        slots.push({
          id: `bot-coop-${i}`,
          name: nextBotName(),
          isHuman: false,
          team: 'blue',
          color: i === 0 ? '#0095ff' : '#38bdf8',
          startSlot: i,
        });
      }
    }
  }

  return slots;
}

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;

/**
 * Pack authoritative host game state into a compact JSON-friendly snapshot (about 4.5–6 KB in a
 * 4-phone match; `node nerf-gun-fight/tools/measure-net.mjs` measures it). Sent at 25 Hz over
 * WebRTC, and at about 8 Hz, deflated, through Firebase for phones without P2P (net-cloud.js).
 */
export function packWorldSnapshot(game, seq = 0) {
  const fighters = [];
  for (let i = 0; i < game.fighters.length; i += 1) {
    const f = game.fighters[i];
    const cw = f.currentWeapon;
    fighters.push({
      id: f.id,
      n: f.name,
      tm: f.team,
      c: f.color,
      h: f.isHuman ? 1 : 0,
      b: f.isBoss ? 1 : 0,
      a: f.alive ? 1 : 0,
      x: r1(f.x),
      y: r1(f.y),
      vx: Math.round(f.vx),
      vy: Math.round(f.vy),
      ang: r2(f.angle),
      hp: Math.ceil(f.hp),
      mhp: f.maxHp,
      sh: Math.ceil(f.shield),
      msh: f.maxShield,
      sl: f.activeSlot,
      mag: cw ? cw.mag : 0,
      res: cw ? cw.reserve : 0,
      rl: f.isReloading ? r2(f.reloadTimer) : 0,
      rld: f.isReloading ? r2(f.reloadDuration) : 0,
      dc: r2(f.dashCooldown),
      bc: r2(f.bombCooldown),
      ov: r1(f.overdriveTimer),
      iv: r1(f.invulnTimer),
      hf: r2(f.hitFlashTimer),
      rc: r1(f.recoilOffset),
      bs: r2(f.barrelSpin),
      wp: r2(f.walkPhase),
      rt: f.alive ? 0 : r1(f.respawnTimer),
      tg: f.tags,
      dt: f.deaths,
      dm: Math.round(f.damageDealt),
      sc: f.dartsScavenged,
      st: f.streak || 0,
    });
  }

  const darts = [];
  for (let i = 0; i < game.darts.length; i += 1) {
    const d = game.darts[i];
    darts.push([
      r1(d.x),
      r1(d.y),
      Math.round(d.vx),
      Math.round(d.vy),
      r2(d.angle),
      d.radius,
      d.length,
      d.color,
      d.tipColor,
    ]);
  }

  const bombs = [];
  for (let i = 0; i < game.bombs.length; i += 1) {
    const b = game.bombs[i];
    bombs.push([r1(b.x), r1(b.y), r2(b.progress)]);
  }

  const pickups = [];
  for (let i = 0; i < game.pickups.length; i += 1) {
    const p = game.pickups[i];
    pickups.push([Math.round(p.x), Math.round(p.y), p.type, p.label, p.color]);
  }

  // Only sync destructible box states (hp + alive) since static walls never move
  const boxes = [];
  for (let i = 0; i < game.obstacles.length; i += 1) {
    const ob = game.obstacles[i];
    if (ob.type === 'box') {
      boxes.push([Math.round(ob.x), Math.round(ob.y), Math.round(ob.hp), ob.maxHp]);
    }
  }

  // Cap floor darts synced over network for bandwidth
  const floorDarts = [];
  const startFd = Math.max(0, game.floorDarts.length - 48);
  for (let i = startFd; i < game.floorDarts.length; i += 1) {
    const fd = game.floorDarts[i];
    floorDarts.push([Math.round(fd.x), Math.round(fd.y), r2(fd.angle), fd.color, fd.tipColor]);
  }

  return {
    seq,
    t: r2(game.time),
    st: game.state,
    md: game.selectedMode,
    mp: game.selectedMap,
    mt: r1(game.matchTimer),
    bs: Math.floor(game.blueScore),
    os: Math.floor(game.orangeScore),
    sl: game.scoreLimit,
    wn: game.waveNumber,
    f: fighters,
    d: darts,
    b: bombs,
    p: pickups,
    bx: boxes,
    fd: floorDarts,
    z: game.zones && game.zones.length ? packZones(game.zones) : [],
  };
}

/** Validate and clamp a phone player's input packet. */
export function sanitizeInputPacket(raw) {
  if (!raw || typeof raw !== 'object') {
    return { mx: 0, my: 0, ang: 0, fire: false, tap: 0, dash: 0, bomb: 0, reload: 0, swap: -1, seq: 0 };
  }
  const clamp = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);
  let mx = clamp(Number(raw.mx), -1, 1);
  let my = clamp(Number(raw.my), -1, 1);
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  const ang = Number.isFinite(Number(raw.ang)) ? Number(raw.ang) : 0;
  return {
    mx,
    my,
    ang,
    fire: Boolean(raw.fire),
    tap: Number.isInteger(raw.tap) ? raw.tap : 0,
    dash: Number.isInteger(raw.dash) ? raw.dash : 0,
    bomb: Number.isInteger(raw.bomb) ? raw.bomb : 0,
    reload: Number.isInteger(raw.reload) ? raw.reload : 0,
    swap: Number.isInteger(raw.swap) ? raw.swap : -1,
    bombX: Number.isFinite(Number(raw.bombX)) ? Number(raw.bombX) : null,
    bombY: Number.isFinite(Number(raw.bombY)) ? Number(raw.bombY) : null,
    seq: Number.isInteger(raw.seq) ? raw.seq : 0,
  };
}
