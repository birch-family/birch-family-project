// Full-game playtest bot: `node pinball/tools/playtest.mjs [table] [games]`
// Plays complete games against the real rules with a strict mock director that accepts every
// show it is offered, and asserts the core fairness invariant: while a show is running
// (time dilated / camera away), no ball is ever loose on the playfield.
import { Game } from '../src/engine/game.js';
import { PHYS, setPlunger } from '../src/engine/physics.js';
import { botFlippers, botBoard } from './sim.mjs';

function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function playGames(tableId, games = 5, seed = 1, maxMinutes = 30, opts = {}) {
  const rng = mulberry(seed);
  const out = { games: [], violations: 0, shows: 0, declined: 0, counts: {} };
  for (let gi = 0; gi < games; gi += 1) {
    const g = new Game(tableId, { rng, demo: opts.demo });
    g.startGame();
    const bot = [];
    const boardBots = [[], [], []];
    let show = null; // {id, until, ballId, kind}
    let plungeT = 0.6 + rng(), pulling = false, pullFor = 0;
    let t = 0;
    while (g.phase !== 'gameover' && t < maxMinutes * 60) {
      // director
      while (g.shows.length) {
        const s = g.shows.shift();
        if (!show && g.custodySafe()) {
          const len = Math.min(s.kind === 'ramp' ? 1.6 : 2.0, g.safeWindow() - 0.3);
          if (len > 0.5) { show = { ...s, until: t + len }; out.shows += 1; out.counts[s.kind] = (out.counts[s.kind] || 0) + 1; continue; }
        }
        out.declined += 1;
        g.resolveShow(s.id, false);
      }
      if (show) {
        if (g.safeWindow() < 0.25 && t < show.until) show.until = t; // director bails out early
        if (!g.custodySafe()) { out.violations += 1; if (!out.vdetail) out.vdetail = { kind: show.kind, balls: g.world.balls.map((b) => [b.mode, Math.round(b.x), Math.round(b.y), Math.round(b.vy)]), pending: g.pendingLaunches.length }; }
        if (t >= show.until) { g.resolveShow(show.id, true); show = null; }
      }
      // bot input
      botFlippers(g.world, bot, rng);
      let left = g.world.flippers[0].pressed, right = g.world.flippers[1].pressed;
      if (g.levelUp) {
        g.levelUp.boards.forEach((bd, i) => {
          botBoard(bd.world, boardBots[i], rng);
          for (const f of bd.world.flippers) {
            if (f.side === 'left') left ||= f.pressed;
            else right ||= f.pressed;
          }
        });
      }
      const inLane = g.world.balls.some((b) => b.mode === 'free' && b.x > 490 && b.y < 90 && Math.abs(b.vy) < 30);
      let plunge = false;
      if (inLane && !g.pendingLaunches.length) {
        plungeT -= PHYS.DT;
        if (plungeT <= 0 && !pulling) { pulling = true; pullFor = 0.3 + rng() * 0.6; }
      }
      if (pulling) { pullFor -= PHYS.DT; plunge = pullFor > 0; if (!plunge) { pulling = false; plungeT = 0.6 + rng(); } }
      g.setInput({ left, right, plunge });
      g.step(PHYS.DT);
      g.events.length = 0;
      g.msgs.length = 0;
      t += PHYS.DT;
    }
    out.games.push({ score: g.score, minutes: +(t / 60).toFixed(1), ...g.stats });
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = playGames(process.argv[2] || 'cyber', Number(process.argv[3] || 5), Number(process.argv[4] || 1));
  console.log(JSON.stringify(res, null, 1));
}
