import { MAX_HEARTS, STARS_FOR_TRIO } from './rules.js';

// The computer pilot: flies any ship nobody is playing. It dodges, rescues friends, comes to the
// player for the Trio Blast, picks up things nearby, and otherwise lines up with something to hit.
// It only sets ship.ix / ship.iy (which way to go), so it plays by the same rules as a person.

const LOOK_AHEAD = 0.12; // seconds; kept short so the computer helps without playing perfectly
const FEAR = 62;

let pushX = 0;
let pushY = 0;
function avoid(ship, o, r, vx, vy) {
  const dx = ship.x - (o.x + vx * LOOK_AHEAD);
  const dy = ship.y - (o.y + vy * LOOK_AHEAD);
  const d = Math.hypot(dx, dy) || 1;
  const gap = d - r;
  if (gap >= FEAR) return;
  const k = (2.6 * (1 - Math.max(0, gap) / FEAR)) / d;
  pushX += dx * k;
  pushY += dy * k;
}

export function steer(s, ship) {
  const lane = ship.id - 1;
  let gx = s.w * (0.5 + 0.28 * lane);
  let gy = s.h - s.bottom - 75;
  let keen = 1;

  const friend = s.ships.find((o) => o.down);
  const leader = s.ships.find((o) => o.human && !o.down) || s.ships[0];
  if (friend) {
    gx = friend.x;
    gy = friend.y;
    keen = 1.6;
  } else if (s.trio >= STARS_FOR_TRIO && (s.phase === 'wave' || s.phase === 'boss')) {
    // side by side with the player, on its own side
    if (leader !== ship) { gx = leader.x + (ship.id > leader.id ? 1 : -1) * 72; gy = leader.y + 24; }
    if (gx < 40 || gx > s.w - 40) gx = leader.x;
    keen = 1.5;
  } else {
    let bestD = 230;
    let found = false;
    for (const p of s.pickups) {
      if (p.kind === 'bomb' || p.y > s.h - s.bottom - 30 || (p.kind === 'heart' && ship.hearts === MAX_HEARTS)) continue;
      const d = Math.hypot(p.x - ship.x, p.y - ship.y);
      if (d < bestD) { bestD = d; gx = p.x; gy = p.y; found = true; }
    }
    if (!found) {
      if (s.boss) gx = s.boss.x + lane * 60;
      else {
        let best = s.w * 0.34;
        for (const f of s.foes) {
          if (f.y > ship.y - 120 || f.y < s.top - 20) continue;
          const d = Math.abs(f.x - ship.x);
          if (d < best) { best = d; gx = f.x; }
        }
      }
    }
  }

  if (ship.bomb && !s.bombs.length && !s.booms.length && (s.phase === 'boss' || s.foes.length > 5)) {
    // worth it when it would catch a crowd, or the boss
    const up = ship.y - 330;
    let caught = s.boss && Math.abs(s.boss.x - ship.x) < 90 ? 5 : 0;
    for (const f of s.foes) if (Math.hypot(f.x - ship.x, f.y - up) < 190) caught += 1;
    ship.wantBomb = caught >= 5;
  }

  const dx = gx - ship.x;
  const dy = gy - ship.y;
  const d = Math.hypot(dx, dy) || 1;
  const go = keen * Math.min(1, d / 70);
  pushX = 0;
  pushY = 0;
  for (const f of s.foes) avoid(ship, f, f.r + 17, f.vx, f.vy);
  for (const b of s.shots) avoid(ship, b, 26, b.vx, b.vy);
  if (s.boss) avoid(ship, s.boss, s.boss.r + 20, 0, 0);
  ship.ix = (dx / d) * go + pushX;
  ship.iy = (dy / d) * go + pushY;
}
