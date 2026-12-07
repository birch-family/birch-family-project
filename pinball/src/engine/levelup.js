// LEVEL UP: each table's "next level" mode. Shared skeleton:
//   build    – the table freezes (no ball can move) while the expansion transforms into place
//   bonus    – timed bonus window on the expanded machine; nothing can drain for good
//   collapse – everything freezes again, the expansion folds away, every ball in play is flown
//              back and relaunched from the centre of the reset main table
// Each style is a different *kind* of mode, not a re-skin:
//   wings     (Cyber Grid)     – two extra tables unfold sideways: chaos and score-racking
//   broadside (Pirate's Cove)  – an enemy deck rises beyond the table: ramps fire balls across,
//                                sink her ship to raise your plunder multiplier; she fires back
//   summit    (Evergreen Lodge)– the table sinks and a 3-tier mountain rises: ride chairlift
//                                scoops up, scoring grows with altitude, the summit pays a jackpot

import {
  buildWing, WING_OFFSETS, WING_DROP, buildDeck, DECK_OFFSET, DECK_LAND, buildSummit, SUMMIT_OFFSET, SUMMIT_DROP, SUMMIT_TIER,
} from './tables.js';
import { createWorld, addBall, resetDrops } from './physics.js';

export const LU_SCORE = {
  levelUp: 2000000,
  wingBumper: 2500,
  wingDrop: 5000,
  wingBank: 75000,
  wingStar: 15000,
  shipHit: 50000,
  shipSunk: 500000,
  broadside: 50000,
  keg: 5000,
  port: 25000,
  lift: 50000,
  summit: 250000,
  summitStep: 50000,
  flag: 25000,
  board: 2500,
};

const SHIP_HITS = 5;

function board(game, id, def, off, offY, i) {
  const world = createWorld(def);
  world.rng = game.rng;
  world.nextBallId = 1000 * (i + 1);
  return { id, i, world, off, offY, redrop: [] };
}

function stuckSearch(game, bd) {
  for (const b of bd.world.balls) {
    if (b.mode === 'free' && b.still > 3.5 && !bd.world.flippers.some((f) => f.pressed)) {
      b.vx += (game.rng() - 0.5) * 500;
      b.vy += 400;
      b.still = 0;
    }
  }
}

function processRedrops(game, lu, bd, drop) {
  while (bd.redrop.length && game.time >= bd.redrop[0]) {
    bd.redrop.shift();
    drop(bd);
  }
}

// ---------------------------------------------------------------- wings (Cyber Grid)
const wings = {
  id: 'wings',
  build: 4.8,
  bonus: 50,
  collapse: 3.4,
  maxBalls: 6,
  tagline: 'THE GRID IS EXPANDING',
  bonusSub: (lu) => `${lu.mult}X SCORING  ·  ${lu.bonusDur} SECONDS`,
  boards: (game) => [0, 1].map((i) => board(game, `wing-${i}`, buildWing(i), WING_OFFSETS[i], 0, i)),
  init(lu) { lu.mult = 3; lu.wave2 = false; },
  drop(game, bd) {
    const vx = (game.rng() - 0.5) * 360;
    addBall(bd.world, WING_DROP.x + (game.rng() - 0.5) * 40, WING_DROP.y, vx, -150);
    game.emit({ type: 'wingDrop', wing: bd.i, x: WING_DROP.x + bd.off, y: WING_DROP.y });
  },
  beginBonus(game, lu) {
    for (const bd of lu.boards) this.drop(game, bd);
    game.pendingLaunches.push({ at: game.time + 0.5, ball: null });
  },
  onBoardEvent(game, lu, bd, e) {
    switch (e.type) {
      case 'bumper':
        game.stats.bumpers += 1;
        game.add(LU_SCORE.wingBumper, e.x, e.y + 20);
        break;
      case 'sling': game.add(1100); break;
      case 'standup': game.add(LU_SCORE.wingStar, e.x, e.y, 'STAR'); break;
      case 'drop':
        game.add(LU_SCORE.wingDrop, e.x, e.y);
        if (bd.world.drops.every((d) => !d.up)) {
          bd.banks = (bd.banks || 0) + 1;
          const bank = LU_SCORE.wingBank + 25000 * Math.min(4, bd.banks - 1);
          game.add(bank, 190 + bd.off, 400, 'GRID BANK');
          game.msg('GRID BANK', (bank * lu.mult).toLocaleString(), 1.4, 'big');
          game.emit({ type: 'wingBank', wing: bd.i, x: 190 + bd.off, y: 400 });
          game.emit({ type: 'hitstop', dur: 0.05 });
          resetDrops(bd.world);
        }
        break;
      case 'drain': bd.redrop.push(game.time + 0.6); break;
      default: break;
    }
  },
  tick(game, lu) {
    if (!lu.wave2 && lu.t >= 20) {
      lu.wave2 = true;
      for (const bd of lu.boards) this.drop(game, bd);
      game.msg('OVERCLOCK', 'MORE BALLS!', 1.8, 'big');
      game.emit({ type: 'wingWave' });
    }
    for (const bd of lu.boards) processRedrops(game, lu, bd, (b) => this.drop(game, b));
  },
  pending(lu) {
    const out = [];
    for (const bd of lu.boards) for (let k = 0; k < bd.redrop.length; k += 1) out.push({ x: WING_DROP.x + bd.off, y: WING_DROP.y, z: 60 });
    return out;
  },
};

// ---------------------------------------------------------------- broadside (Pirate's Cove)
const DECK_GLOBAL = { x: DECK_OFFSET.x + DECK_LAND.x, y: DECK_OFFSET.y + DECK_LAND.y };
const broadside = {
  id: 'broadside',
  build: 5.0,
  bonus: 45,
  collapse: 3.4,
  maxBalls: 6,
  tagline: 'ENEMY SHIP OFF THE BOW',
  bonusSub: () => 'RAMPS FIRE THE CANNONS · SINK HER!',
  boards: (game) => [board(game, 'deck', buildDeck(), DECK_OFFSET.x, DECK_OFFSET.y, 0)],
  init(lu) {
    lu.mult = 2;
    lu.ship = { hits: 0, sunk: 0, respawnAt: 0 };
    lu.nextCannon = 9;
  },
  /** Fire a ball from global (x, y, z) onto the enemy deck. */
  fire(game, lu, from, dur = 0.9) {
    const deck = lu.boards[0];
    game.addFlight({
      from, to: DECK_GLOBAL, dur, h: 240,
      land: () => {
        addBall(deck.world, DECK_LAND.x + (game.rng() - 0.5) * 60, DECK_LAND.y, (game.rng() - 0.5) * 500, 900 + game.rng() * 300);
        game.emit({ type: 'cannonLand', x: DECK_GLOBAL.x, y: DECK_GLOBAL.y });
      },
    });
    game.emit({ type: 'cannon', x: from.x, y: from.y });
  },
  beginBonus(game, lu) {
    // opening salvo: a fresh ball is fired straight from the vault onto the deck
    this.fire(game, lu, { x: 250, y: 700, z: 40 }, 1.0);
  },
  onMainEvent(game, lu, e) {
    if (e.type !== 'rampMade') return;
    const w = game.world;
    const b = w.balls.find((x) => x.id === e.ballId);
    if (!b) return;
    w.balls = w.balls.filter((x) => x !== b);
    game.add(LU_SCORE.broadside, b.x, b.y, 'BROADSIDE');
    game.msg('FIRE!', 'BROADSIDE', 1.0, 'big');
    this.fire(game, lu, { x: b.x, y: b.y, z: b.z + 13 });
  },
  onBoardEvent(game, lu, bd, e) {
    const ship = lu.ship;
    switch (e.type) {
      case 'mover': {
        const m = bd.world.movers[0];
        if (m.down) break;
        ship.hits += 1;
        game.add(LU_SCORE.shipHit, e.x, e.y, 'HIT');
        if (ship.hits >= SHIP_HITS) {
          ship.sunk += 1;
          ship.hits = 0;
          m.down = true;
          ship.respawnAt = game.time + 3.5;
          const v = LU_SCORE.shipSunk * ship.sunk;
          game.add(v, e.x, e.y + 40, 'SHIP SUNK');
          lu.mult = Math.min(5, 2 + ship.sunk);
          game.msg('SHIP SUNK', `PLUNDER ${lu.mult}X`, 2.2, 'jackpot');
          game.emit({ type: 'shipSunk', x: e.x, y: e.y, n: ship.sunk });
          game.emit({ type: 'hitstop', dur: 0.1 });
        } else game.msg(`HIT ${ship.hits}/${SHIP_HITS}`, '', 0.8);
        break;
      }
      case 'bumper': game.add(LU_SCORE.keg, e.x, e.y + 20); break;
      case 'sling': game.add(1100); break;
      case 'standup': game.add(LU_SCORE.port, e.x, e.y, 'CANNON PORT'); break;
      case 'drain': {
        // fall off the deck and drop back onto your own table through the top lanes
        const lanes = [210, 260, 310];
        const lx = lanes.reduce((a, c) => (Math.abs(c - e.x) < Math.abs(a - e.x) ? c : a), 260);
        game.addFlight({
          from: { x: e.x, y: bd.offY - 30, z: 0 }, to: { x: lx, y: 990 }, dur: 0.6, h: 90,
          land: () => addBall(game.world, lx, 990, 0, -250),
        });
        break;
      }
      default: break;
    }
  },
  tick(game, lu) {
    const ship = lu.ship;
    const m = lu.boards[0].world.movers[0];
    if (m.down && game.time >= ship.respawnAt) {
      m.down = false;
      m.speed *= 1.18;
      game.msg('ANOTHER SHIP', 'SHE’S FASTER', 1.4, 'big');
      game.emit({ type: 'shipArrive' });
    }
    if (lu.t >= lu.nextCannon) {
      lu.nextCannon += 9;
      if (game.levelUpBallCount() < this.maxBalls && !m.down) {
        // she fires back: a cannonball lands on your table as an extra ball
        const from = { x: DECK_OFFSET.x + m.x, y: DECK_OFFSET.y + m.y, z: 30 };
        game.addFlight({
          from, to: { x: 250 + (game.rng() - 0.5) * 120, y: 960 }, dur: 1.0, h: 260,
          land: (to) => addBall(game.world, to.x, to.y, (game.rng() - 0.5) * 300, -200),
        });
        game.msg('INCOMING!', 'EXTRA BALL ABOARD', 1.4, 'alert');
        game.emit({ type: 'enemyCannon', x: from.x, y: from.y });
      }
    }
  },
  pending() { return []; },
};

// ---------------------------------------------------------------- summit (Evergreen Lodge)
const SUMMIT_G = (p) => ({ x: SUMMIT_OFFSET.x + p.x, y: SUMMIT_OFFSET.y + p.y });
const summit = {
  id: 'summit',
  build: 5.2,
  bonus: 50,
  collapse: 3.6,
  maxBalls: 6,
  hideMain: true,
  tagline: 'THE MOUNTAIN IS RISING',
  bonusSub: () => 'RIDE THE LIFTS TO THE SUMMIT',
  boards: (game) => [board(game, 'summit', buildSummit(), SUMMIT_OFFSET.x, SUMMIT_OFFSET.y, 0)],
  init(lu) {
    lu.mult = 2;
    lu.summits = 0;
    lu.rope = false;
  },
  tierOf(y) {
    return Math.max(0, Math.min(2, Math.floor((y + 20) / SUMMIT_TIER)));
  },
  toTier(game, lu, k, from, dur, h) {
    const bd = lu.boards[0];
    const d = SUMMIT_DROP(k);
    game.addFlight({
      from, to: SUMMIT_G(d), dur, h,
      land: () => addBall(bd.world, d.x + (game.rng() - 0.5) * 30, d.y, (game.rng() - 0.5) * 260, -120),
    });
  },
  beginBonus(game, lu) {
    // the whole party heads for the mountain: every ball on the main table, plus a guide
    const w = game.world;
    const src = w.balls.map((b) => ({ x: b.x, y: b.y, z: b.mode === 'held' ? 0 : b.z }));
    for (let k = 0; k < game.pendingLaunches.length; k += 1) src.push({ x: 508, y: 60, z: 0 });
    w.balls.length = 0;
    game.pendingLaunches.length = 0;
    game.vaultQueue.length = 0;
    src.push({ x: 250, y: 700, z: 40 });
    src.forEach((s, k) => this.toTier(game, lu, 0, s, 0.9 + k * 0.18, 160));
  },
  onBoardEvent(game, lu, bd, e) {
    const ball = e.type === 'capture' ? bd.world.balls.find((x) => x.id === e.ballId) : null;
    if (e.type === 'capture' && !ball) return;
    const tier = this.tierOf(ball ? ball.y : e.y ?? 0);
    lu.multNow = 2 + tier; // altitude scoring: 2x / 3x / 4x
    switch (e.type) {
      case 'bumper': game.add(LU_SCORE.board, e.x, e.y + 20); break;
      case 'sling': game.add(1100); break;
      case 'standup': game.add(LU_SCORE.flag, e.x, e.y, 'FLAG'); break;
      case 'capture': {
        const b = ball;
        bd.world.balls = bd.world.balls.filter((x) => x !== b);
        const from = { x: b.x + bd.off, y: b.y + bd.offY, z: 0 };
        if (e.holeId === 'summit') {
          lu.summits += 1;
          const v = LU_SCORE.summit + LU_SCORE.summitStep * Math.min(6, lu.summits - 1);
          game.add(v, from.x, from.y, 'SUMMIT');
          game.msg('SUMMIT!', (v * lu.multNow).toLocaleString(), 2.2, 'jackpot');
          game.emit({ type: 'summit', x: from.x, y: from.y, n: lu.summits });
          game.emit({ type: 'hitstop', dur: 0.1 });
          // ski run back down to base camp, and the summit recruits another climber
          this.toTier(game, lu, 0, from, 1.4, 60);
          if (game.levelUpBallCount() < 5) {
            this.toTier(game, lu, 0, { x: from.x, y: from.y, z: 120 }, 1.8, 220);
            game.msg('SUMMIT!', 'A NEW CLIMBER JOINS', 1.6, 'jackpot');
          }
        } else {
          const k = Number(e.holeId.split('-')[1]);
          game.add(LU_SCORE.lift * (k + 1), from.x, from.y, 'CHAIRLIFT');
          game.msg(`ALTITUDE ${['2,000', '3,000'][k]}M`, k === 1 ? 'SUMMIT IS LIT' : 'SCORING UP', 1.4, 'big');
          game.emit({ type: 'lift', x: from.x, y: from.y, tier: k + 1 });
          this.toTier(game, lu, k + 1, from, 1.1, 120);
        }
        break;
      }
      case 'drain': bd.redrop.push(game.time + 0.6); break;
      default: break;
    }
    lu.multNow = null;
  },
  tick(game, lu) {
    const bd = lu.boards[0];
    if (!lu.rope && lu.t >= 22) {
      lu.rope = true;
      this.toTier(game, lu, 0, { x: 250, y: -60, z: 120 }, 1.0, 200);
      game.msg('ROPE TEAM', 'ANOTHER CLIMBER JOINS', 1.6, 'big');
      game.emit({ type: 'wingWave' });
    }
    processRedrops(game, lu, bd, () => {
      const d = SUMMIT_DROP(0);
      addBall(bd.world, d.x, d.y, (game.rng() - 0.5) * 260, -120);
    });
    // the multiplier shown is the highest altitude anyone has reached right now
    let top = 0;
    for (const b of bd.world.balls) top = Math.max(top, this.tierOf(b.y));
    lu.mult = 2 + top;
  },
  pending(lu) {
    const d = SUMMIT_G(SUMMIT_DROP(0));
    return lu.boards[0].redrop.map(() => ({ x: d.x, y: d.y, z: 60 }));
  },
};

export const LU_STYLES = { wings, broadside, summit };
