// Skeeball rules: aim, wind-up, release, scoring. Pure module (no DOM): the renderer, sound and
// UI only read this state and the events it emits.
//
// Phases: attract → aim ⇄ charge → swing → roll → result → aim … → gameover

import { clamp } from '../../../pinball/src/engine/geometry.js';
import { PHYS, createAlley, rollBall, stepAlley, stepTargets } from './physics.js';
import { LANE } from './alley.js';

export const RULES = {
  BALLS: 9,
  SWEEP: 1.15, // seconds for the charge to climb from empty to full (then it falls back, and so on)
  TIRED_AFTER: 2, // full up-and-down sweeps before the arm starts to shake
  PACE_AIR: 0.62, // slow motion: from the ramp until it lands…
  PACE_BOARD: 0.74, // …and while it finds its hole
  SWING: 0.3, // from letting go to the ball leaving the hand
  RESULT: 1.5,
  RESULT_BACK: 1.1,
  AIM_RATE: (7 * Math.PI) / 180, // radians per second with the keys or stick held over
  AIM_RAMP: 0.35, // seconds to reach that rate, so a tap is a fine adjustment
  SPIN_START: 0.4, // spin per second when left or right is first pressed during the wind-up…
  SPIN_GROW: 1.7, // …and how much faster it builds for every second it stays held
  STREAK_AT: 30, // a ball worth at least this (before multipliers) keeps a streak alive
  FIRE_AFTER: 3, // this many in a row sets the ball on fire
  PERFECT_AT: 50, // land every one of the first eight balls in a ring worth this or more and the bonus hole opens
  NOISE_POWER: 0.01,
  NOISE_ANGLE: (0.1 * Math.PI) / 180,
};

/** What each ball is up against. Balls not listed are calm. */
export const TWISTS = {
  4: { wind: 0.5 }, 5: { wind: 0.75 }, 6: { wind: 1 }, // a sea breeze pushes the ball while it is in the air
  7: { swayU: 26 }, 8: { swayU: 26, swayV: 22 }, // the targets slide: side to side, then in a figure of eight
  9: { gate: true }, // a gate in the lane, with the 100s behind it paying double
};

export const HOT_RINGS = ['20', '30', '40', '50', '100'];

/** '100L' and '100R' are the same ring as far as the rules go. */
export const ringOf = (hole) => hole.replace(/[LR]$/, '');

/** Charge level after holding for t seconds: up to `max`, down, up… */
export function chargeAt(t, max = 1) {
  const k = (t / RULES.SWEEP) % (2 * max);
  return k <= max ? k : 2 * max - k;
}

export function ticketsFor(score) {
  return Math.floor(score / 10);
}

export class Game {
  constructor({ rng = Math.random } = {}) {
    this.rng = rng;
    this.alley = createAlley({ rng });
    this.events = [];
    this.msgs = [];
    this.phase = 'attract';
    this.angle = 0;
    this.lastPower = null;
    this.reset();
  }

  reset() {
    this.score = 0;
    this.ballNo = 0;
    this.results = [];
    this.streak = 0;
    this.onFire = false;
    this.hot = null;
    this.power = 0;
    this.phaseT = 0;
    this.chargeT = 0;
    this.aimHeld = 0;
    this.spin = 0;
    this.spinHeld = 0;
    this.armed = false;
    this.alley.ball = null;
    this.twist({});
    this.practice = false;
    this.last = null;
    this.stats = { hundreds: 0, hots: 0, bestStreak: 0, gutters: 0 };
  }

  /** The bonus ball has bigger meters: more power and more spin than any other. */
  get over() { return this.alley.bonus !== 0; }
  get maxPower() { return this.over ? PHYS.OVER_POWER : 1; }
  get maxSpin() { return this.over ? PHYS.OVER_SPIN : 1; }
  /** Every ball so far has been good enough for the bonus hole. */
  get perfect() { return this.results.every((r) => r.points >= RULES.PERFECT_AT); }
  get ballsLeft() { return RULES.BALLS - this.results.length; }
  get tired() { return this.phase === 'charge' && this.chargeT > RULES.SWEEP * 2 * RULES.TIRED_AFTER; }
  get playing() { return this.phase !== 'attract' && this.phase !== 'gameover'; }

  emit(type, data) { this.events.push({ type, ...data }); }
  msg(text, sub = '', dur = 1.4, style = 'normal') { this.msgs.push({ text, sub, dur, style }); }
  go(phase) { this.phase = phase; this.phaseT = 0; }

  /** `from`: practise starting at that ball (its score doesn't count); `perfect`: as if every ball before it had been. */
  start({ from = 1, perfect = false } = {}) {
    this.reset();
    this.practice = from > 1;
    for (let i = 1; i < from; i += 1) this.results.push({ points: perfect ? RULES.PERFECT_AT : 0, total: 0, hot: false, fire: false });
    this.lastPower = null;
    this.emit('gameStart');
    this.msg('ROLL UP!', '9 BALLS', 1.4, 'big');
    this.nextBall();
  }

  nextBall() {
    this.ballNo = this.results.length + 1;
    const options = HOT_RINGS.filter((h) => h !== this.hot);
    this.hot = options[Math.min(options.length - 1, Math.floor(this.rng() * options.length))];
    const lastBall = this.ballNo === RULES.BALLS;
    if (lastBall) this.hot = '100';
    const t = TWISTS[this.ballNo] || {};
    const bonus = lastBall && this.perfect ? (this.rng() < 0.5 ? -1 : 1) : 0;
    this.twist({ ...t, wind: (t.wind || 0) * (this.rng() < 0.5 ? -1 : 1), bonus });
    this.ready();
    this.emit('ballReady', { ball: this.ballNo, hot: this.hot, lastBall, wind: this.alley.wind, sway: !!t.swayU, gate: !!t.gate, bonus });
    if (bonus) this.msg('BONUS HOLE!', 'SUPER POWER  SUPER SPIN', 2.6, 'jackpot');
    else if (lastBall) this.msg('LAST BALL', 'SPIN ROUND THE GATE', 2, 'big');
    else if (t.wind) this.msg(this.ballNo === 4 ? 'SEA BREEZE' : this.ballNo === 5 ? 'WINDIER' : 'BLOWING HARD', this.alley.wind > 0 ? 'PUSHING RIGHT >>>' : '<<< PUSHING LEFT', 1.8, 'big');
    else if (t.swayU) this.msg(this.ballNo === 7 ? 'MOVING TARGETS' : 'MOVING MORE', '', 1.6, 'big');
  }

  twist({ wind = 0, swayU = 0, swayV = 0, gate = false, bonus = 0 }) {
    Object.assign(this.alley, { wind: wind || 0, swayU, swayV, gate, bonus });
  }

  /** Ball in hand, squared up to the middle again. Whatever is held down now has to be let go before it counts as a wind-up. */
  ready() {
    this.angle = 0;
    this.aimHeld = 0;
    this.power = 0;
    this.spin = 0;
    this.spinHeld = 0;
    this.armed = false;
    this.alley.ball = null;
    this.go('aim');
  }

  /** A fresh press, straight from the key, finger or button: it counts even if no step has run since the ball was ready. */
  press() { if (this.phase === 'aim') this.armed = true; }

  /** input: { axis: -1..1 left/right, aim: absolute radians or null, spin: absolute -1..1 or null, hold: winding up }.
   *  Left and right turn the aim until the wind-up starts; from then on they put spin on the ball. */
  step(dt, input) {
    this.phaseT += dt;
    stepTargets(this.alley, dt);
    if (this.phase === 'aim') this.aimStep(dt, input);
    else if (this.phase === 'charge') this.spinStep(dt, input);
    switch (this.phase) {
      case 'aim':
        if (!input.hold) this.armed = true;
        else if (this.armed) {
          this.chargeT = 0;
          this.go('charge');
          this.emit('windup');
        }
        break;
      case 'charge': {
        const before = Math.floor(this.power * 12);
        this.chargeT += dt;
        this.power = chargeAt(this.chargeT, this.maxPower);
        if (Math.floor(this.power * 12) !== before) this.emit('chargeTick', { power: this.power });
        if (!input.hold) {
          this.lastPower = this.power;
          this.shaky = this.tired ? 3 : 1;
          this.go('swing');
          this.emit('swing', { power: this.power });
        }
        break;
      }
      case 'swing':
        if (this.phaseT >= RULES.SWING) this.release();
        break;
      case 'roll':
        stepAlley(this.alley, dt);
        this.rollEvents();
        break;
      case 'result':
        if (this.phaseT >= (this.last?.back ? RULES.RESULT_BACK : RULES.RESULT)) this.afterResult();
        break;
      default:
        break;
    }
  }

  aimStep(dt, input) {
    if (input.aim !== null && input.aim !== undefined) this.angle = input.aim;
    if (input.axis) {
      this.aimHeld += dt;
      const ramp = 0.18 + 0.82 * Math.min(1, this.aimHeld / RULES.AIM_RAMP);
      this.angle += input.axis * RULES.AIM_RATE * ramp * dt;
    } else this.aimHeld = 0;
    this.angle = clamp(this.angle, -PHYS.MAX_ANGLE, PHYS.MAX_ANGLE);
  }

  spinStep(dt, input) {
    const max = this.maxSpin;
    if (input.spin !== null && input.spin !== undefined) this.spin = input.spin * max;
    if (input.axis) {
      const dir = Math.sign(input.axis);
      this.spinHeld = this.spinDir === dir ? this.spinHeld + dt : 0;
      this.spinDir = dir;
      this.spin += input.axis * (RULES.SPIN_START + RULES.SPIN_GROW * this.spinHeld) * max * dt;
    } else this.spinHeld = 0;
    this.spin = clamp(this.spin, -max, max);
  }

  /** How fast the world should run right now: a touch slower from the ramp until the ball has found its hole. */
  get pace() {
    const b = this.alley.ball;
    if (this.phase !== 'roll' || !b || b.vy < 0 && !b.hopped) return 1;
    if (b.y < LANE.len - 260) return 1;
    return b.landed ? RULES.PACE_BOARD : RULES.PACE_AIR;
  }

  release() {
    const jitter = () => (this.rng() + this.rng() - 1) * this.shaky;
    // a tap stays a tap, whatever the wobble
    const power = this.power < PHYS.TAP ? this.power : clamp(this.power + jitter() * RULES.NOISE_POWER, PHYS.TAP, this.maxPower);
    rollBall(this.alley, { power, angle: this.angle + jitter() * RULES.NOISE_ANGLE, spin: this.spin });
    this.go('roll');
  }

  rollEvents() {
    const evs = this.alley.events;
    for (const e of evs) {
      this.events.push(e);
      if (e.type === 'sunk') this.settle(e.points, e.hole, e);
      else if (e.type === 'gutter') this.settle(0, null, e);
      else if (e.type === 'back') {
        this.last = { back: true };
        this.go('result');
        this.msg('TOO SOFT', 'ROLL IT AGAIN', 1.1);
      }
    }
    evs.length = 0;
  }

  settle(points, hole, at) {
    const ring = hole ? ringOf(hole) : null;
    const wasFire = this.onFire;
    const hot = ring !== null && ring === this.hot;
    const jackpot = ring === 'bonus'; // pays a flat 500, whatever else is going on
    const mult = jackpot ? 1 : (hot ? 2 : 1) * (wasFire ? 2 : 1);
    const total = points * mult;
    this.score += total;
    this.results.push({ points, total, hot, fire: wasFire && points > 0 });
    this.last = { points, total, hole, hot, mult, blocked: !!at.blocked };
    if (points >= RULES.STREAK_AT) this.streak += 1; else this.streak = 0;
    this.onFire = this.streak >= RULES.FIRE_AFTER;
    this.stats.bestStreak = Math.max(this.stats.bestStreak, this.streak);
    if (points === 100) this.stats.hundreds += 1;
    if (hot) this.stats.hots += 1;
    if (!points) this.stats.gutters += 1;
    this.go('result');
    this.emit('score', { points, total, mult, hot, hole, blocked: !!at.blocked, x: at.x, y: at.y, z: at.z });
    if (this.onFire && !wasFire && !jackpot) {
      this.emit('fireOn');
      this.msg('ON FIRE!', 'EVERYTHING DOUBLE', 1.5, 'jackpot');
    } else if (wasFire && !this.onFire) this.emit('fireOff');
    else if (jackpot) this.msg('500!', 'YOU HIT THE BONUS HOLE', 3, 'jackpot');
    else if (points === 100) this.msg(String(total), hot ? 'HOT 100!' : 'TOP SHELF!', 1.5, 'jackpot');
    else if (hot) this.msg(String(total), `HOT ${ring}!  2X`, 1.4, 'jackpot');
    else if (points) this.msg(String(total), mult > 1 ? `${mult}X` : '', 1.1, 'big');
    else this.msg(at.blocked ? 'BLOCKED' : 'GUTTER', '', 1.1);
  }

  afterResult() {
    if (this.last?.back) {
      this.ready();
      this.emit('ballBack');
    } else if (this.results.length >= RULES.BALLS) {
      this.go('gameover');
      this.hot = null;
      this.alley.ball = null;
      this.twist({});
      this.emit('gameOver', { score: this.score, tickets: ticketsFor(this.score) });
      this.msg('GAME OVER', `${ticketsFor(this.score)} TICKETS`, 3, 'big');
    } else this.nextBall();
  }
}
