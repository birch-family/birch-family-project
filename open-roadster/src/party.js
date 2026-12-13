// Online party: the pure part (no DOM, no network), covered by node tests.
//
// How a party plays: every device runs its own copy of the city and drives its own Roadster.
// Devices share only what the others need to see:
//  - each car's pose (where it is, how it's leaning, its flames) about 20 times a second;
//  - "first-hand" breaks: the blocks a device's own car (or a wreck it caused) knocked out, as
//    block index + speed. Everyone applies them, and what falls because of them (columns, whole
//    buildings) follows on each device by itself, so the city ends up the same everywhere;
//  - scores, and "feats" (big moments: a building down, a medal, a star) for the scoreboard.
// The host relays: players send it their pose, new breaks and feats; it sends everyone the poses
// of all players plus the breaks they haven't confirmed yet. Breaks are numbered and confirmed
// (acked) both ways, so a lost message is simply sent again in the next one.

export const MAX_PARTY = 6;
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Roadster paint colours to pick from in the lobby (hex numbers for three.js, css for the page). */
export const CAR_COLORS = [
  { id: 'red', name: 'Racing red', hex: 0xc8141e },
  { id: 'blue', name: 'Cobalt', hex: 0x1f6fe0 },
  { id: 'lime', name: 'Lime', hex: 0x5cc428 },
  { id: 'orange', name: 'Tangerine', hex: 0xf27a12 },
  { id: 'purple', name: 'Grape', hex: 0x7b3fe4 },
  { id: 'yellow', name: 'Taxi yellow', hex: 0xf2c418 },
  { id: 'teal', name: 'Teal', hex: 0x10a3a3 },
  { id: 'pink', name: 'Bubblegum', hex: 0xe8569b },
  { id: 'white', name: 'Pearl', hex: 0xeef0f2 },
  { id: 'black', name: 'Midnight', hex: 0x22262e },
];
export const colorById = (id) => CAR_COLORS.find((c) => c.id === id) || CAR_COLORS[0];
export const cssColor = (hex) => `#${hex.toString(16).padStart(6, '0')}`;

/** A score jump at least this big flashes the player's row on the scoreboard. */
export const BIG_POINTS = 100;

// ---------------------------------------------------------------- rooms, names, colours, slots
export function generateRoomCode(rand = Math.random) {
  let code = '';
  for (let i = 0; i < 4; i++) code += ROOM_ALPHABET[Math.floor(rand() * ROOM_ALPHABET.length)];
  return code;
}

export function normalizeRoomCode(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

export function sanitizeName(raw, fallback = 'Driver') {
  if (!raw || typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 16);
  return cleaned || fallback;
}

export function generateClientId(prefix = 'r', rand = Math.random) {
  const token = Math.floor(rand() * 0xffffffff).toString(36).padStart(6, '0');
  const tail = (Date.now() % 46656).toString(36).padStart(3, '0');
  return `${prefix}_${token}${tail}`;
}

/** The link the lobby's QR code opens: this game, with the room code (and demo / database flags). */
export function buildJoinUrl({ origin, pathname, roomCode, demo = false }) {
  const dir = pathname.endsWith('/') ? pathname : pathname.slice(0, pathname.lastIndexOf('/') + 1);
  const url = new URL(dir, origin);
  url.searchParams.set('room', normalizeRoomCode(roomCode));
  if (demo) url.searchParams.set('demo', '1');
  return url.toString();
}

/**
 * Everyone in the lobby, host first, then in the order they joined.
 * host: { id, name, color, ready }; roster: [{ id, name, color, ready, joinedAt }].
 */
export function lobbyList(host, roster) {
  const others = (roster || []).filter((p) => p && p.id && p.id !== host.id).slice().sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  return [{ ...host, host: true }, ...others].slice(0, MAX_PARTY);
}

/** The host can start once somebody has joined and everybody (host included) is ready. */
export function canStart(list) {
  return list.length >= 2 && list.every((p) => p.ready);
}

/** A colour nobody else has: the one asked for if it's free, otherwise the first free one. */
export function freeColor(wanted, takenIds) {
  const taken = new Set(takenIds);
  if (wanted && !taken.has(wanted) && CAR_COLORS.some((c) => c.id === wanted)) return wanted;
  const free = CAR_COLORS.find((c) => !taken.has(c.id));
  return free ? free.id : CAR_COLORS[0].id;
}

/** Order of play, as the host publishes it when the party starts: "id,id,id" -> slot per id. */
export function slotsFromOrder(order) {
  const ids = String(order || '').split(',').filter(Boolean).slice(0, MAX_PARTY);
  return new Map(ids.map((id, i) => [id, i]));
}

// ---------------------------------------------------------------- car poses
// [x, y, z, yaw, pitch, roll, vx, vy, vz, flags, boost, jet]; flags: 1 = on the ground
export function packPose(c) {
  return [
    r2(c.x), r2(c.y), r2(c.z), r3(c.yaw), r3(c.pitch), r3(c.roll),
    r2(c.vx), r2(c.vy), r2(c.vz), c.grounded ? 1 : 0, r2(c.boost), r2(c.jet),
  ];
}

export function unpackPose(a, into = {}) {
  if (!Array.isArray(a) || a.length < 12 || !a.every(Number.isFinite)) return null;
  [into.x, into.y, into.z, into.yaw, into.pitch, into.roll, into.vx, into.vy, into.vz] = a;
  into.grounded = a[9] === 1;
  into.boost = a[10];
  into.jet = a[11];
  return into;
}

/**
 * Move another player's car towards its last known pose, carried forward by its speed for the
 * time since it arrived (so it doesn't stutter between updates). Far off (a respawn): jump there.
 * target: unpacked pose plus `age` (seconds since it arrived).
 */
export function followPose(car, target, dt) {
  const lead = Math.min(target.age, 0.25);
  const tx = target.x + target.vx * lead;
  const ty = target.y + target.vy * lead;
  const tz = target.z + target.vz * lead;
  const k = 1 - Math.exp(-dt * 12);
  if (Math.hypot(tx - car.x, tz - car.z) > 25 || Math.abs(ty - car.y) > 25) {
    car.x = tx; car.y = ty; car.z = tz;
  } else {
    car.x += (tx - car.x) * k; car.y += (ty - car.y) * k; car.z += (tz - car.z) * k;
  }
  car.yaw += angleDiff(target.yaw, car.yaw) * k;
  car.pitch += (target.pitch - car.pitch) * k;
  car.roll += angleDiff(target.roll, car.roll) * k;
  car.vx = target.vx; car.vy = target.vy; car.vz = target.vz;
  car.speed = Math.hypot(target.vx, target.vz);
  car.grounded = target.grounded;
  car.boost = target.boost;
  car.jet = target.jet;
  car.wheelSpin = (car.wheelSpin || 0) + car.speed * dt / 0.36;
}

function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ---------------------------------------------------------------- breaks, numbered and acked
/**
 * A device's own breaks, numbered 1, 2, 3 … and kept until the host confirms them.
 * add(flat): flat list [index, vx, vy, vz, ...] from sim.breakLog.
 */
export function createOutbox(max = 400) {
  return {
    seq: 0,
    items: [], // [seq, index, vx, vy, vz]
    add(flat) {
      for (let i = 0; i + 3 < flat.length; i += 4) {
        this.seq += 1;
        this.items.push([this.seq, flat[i], flat[i + 1], flat[i + 2], flat[i + 3]]);
      }
      if (this.items.length > max) this.items.splice(0, this.items.length - max);
    },
    /** The ones not confirmed yet (oldest first, at most `limit`), flat: seq, index, vx, vy, vz … */
    unacked(limit = 40) {
      const out = [];
      for (let i = 0; i < this.items.length && i < limit; i++) out.push(...this.items[i]);
      return out;
    },
    ack(seq) {
      if (!Number.isFinite(seq)) return;
      let n = 0;
      while (n < this.items.length && this.items[n][0] <= seq) n++;
      if (n) this.items.splice(0, n);
    },
  };
}

/**
 * The host's side: every break from every player, in one numbered list (g = 1, 2, 3 …), plus how
 * far each player's own numbering has got (so repeats are dropped) and how far each player has
 * confirmed the list (so only what they lack is sent).
 */
export function createRelay(max = 3000) {
  return {
    g: 0,
    log: [], // [g, index, vx, vy, vz, slot]
    gotFrom: new Map(), // playerId -> last own-seq received
    seenBy: new Map(), // playerId -> last g they confirmed
    /** Add a player's breaks (flat: seq, index, vx, vy, vz …). Returns the new entries. */
    receive(playerId, slot, flat) {
      const added = [];
      let last = this.gotFrom.get(playerId) || 0;
      for (let i = 0; i + 4 < flat.length; i += 5) {
        const seq = flat[i];
        if (!(seq > last)) continue; // already have it
        last = seq;
        added.push(this.push(flat[i + 1], flat[i + 2], flat[i + 3], flat[i + 4], slot));
      }
      this.gotFrom.set(playerId, last);
      return added;
    },
    push(index, vx, vy, vz, slot) {
      this.g += 1;
      const e = [this.g, index, vx, vy, vz, slot];
      this.log.push(e);
      if (this.log.length > max) this.log.splice(0, this.log.length - max);
      return e;
    },
    confirm(playerId, g) {
      if (Number.isFinite(g) && g > (this.seenBy.get(playerId) || 0)) this.seenBy.set(playerId, g);
    },
    forget(playerId) { this.gotFrom.delete(playerId); this.seenBy.delete(playerId); },
    /** Entries the slowest player hasn't confirmed (at most `limit`, oldest first), flat. */
    pending(playerIds, limit = 60) {
      let from = this.g;
      for (const id of playerIds) from = Math.min(from, this.seenBy.get(id) || 0);
      const out = [];
      for (const e of this.log) {
        if (e[0] <= from) continue;
        out.push(...e);
        if (out.length >= limit * 6) break;
      }
      return out;
    },
  };
}

/** A joined device applying the host's list: calls apply(index, vx, vy, vz) for each new one not its own. */
export function applyRelayed(flat, lastG, mySlot, apply) {
  let g = lastG;
  for (let i = 0; i + 5 < flat.length; i += 6) {
    const eg = flat[i];
    if (!(eg > g)) continue;
    // a gap means the host already dropped some (we were away too long): take what there is
    g = eg;
    if (flat[i + 5] !== mySlot) apply(flat[i + 1], flat[i + 2], flat[i + 3], flat[i + 4]);
  }
  return g;
}

// ---------------------------------------------------------------- feats (scoreboard flashes)
/** A device's latest big moments: [n, text, points], newest last, numbered so each shows once. */
export function createFeats(keep = 4) {
  return {
    n: 0,
    list: [],
    add(text, points = 0) {
      this.n += 1;
      this.list.push([this.n, String(text).slice(0, 40), Math.round(points) || 0]);
      if (this.list.length > keep) this.list.shift();
    },
  };
}

/** Feats in `list` newer than `seen` (returns the new ones and the newest number). */
export function newFeats(list, seen) {
  const out = [];
  let top = seen;
  for (const f of Array.isArray(list) ? list : []) {
    if (!Array.isArray(f) || !(f[0] > seen)) continue;
    out.push(f);
    top = Math.max(top, f[0]);
  }
  return { feats: out, seen: top };
}

const r2 = (v) => Math.round((v || 0) * 100) / 100;
const r3 = (v) => Math.round((v || 0) * 1000) / 1000;
