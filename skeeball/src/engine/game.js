// Skeeball rules: aim, wind-up, release, scoring. Pure module (no DOM): the renderer, sound and
// UI only read this state and the events it emits.
//
// Phases: attract → aim ⇄ charge → swing → roll → result → aim … → gameover

import { clamp } from '../../../pinball/src/engine/geometry.js';
import { PHYS, createAlley, rollBall, stepAlley } from './physics.js';

export const RULES = {
  BALLS: 9,
  SWEEP: 1.15, // seconds for the charge to climb from empty to full (then it falls back, and so on)
  TIRED_AFTER: 2, // full up-and-down sweeps before the arm starts to shake
  SWING: 0.3, // from letting go to the ball leaving the hand
  RESULT: 1.5,
  RESULT_BACK: 1.1,
  AIM_RATE: (7 * Math.PI) / 180, // radians per second with the keys or stick held over
  AIM_RAMP: 0.35, // seconds to reach that rate, so a tap is a fine adjustment
  STREAK_AT: 30, // a ball worth at least this (before multipliers) keeps a streak alive
  FIRE_AFTER: 3, // this many in a row sets the ball on fire
  NOISE_POWER: 0.01,
  NOISE_ANGLE: (0.1 * Math.PI) / 180,
};

export const HOT_RINGS = ['20', '30', '40', '50', '100'];

/** '100L' and '100R' are the same ring as far as the rules go. */
export const ringOf = (hole) => hole.replace(/[LR]$/, '');

/** Charge level after holding for t seconds: up, down, up… */
export function chargeAt(t) {
  const k = (t / RULES.SWEEP) % 2;
  return k <= 1 ? k : 2 - k;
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
    this.armed = false;
    this.alley.ball = null;
    this.last = null;
    this.stats = { hundreds: 0, hots: 0, bestStreak: 0, gutters: 0 };
  }

  get ballsLeft() { return RULES.BALLS - this.results.length; }
  get tired() { return this.phase === 'charge' && this.chargeT > RULES.SWEEP * 2 * RULES.TIRED_AFTER; }
  get playing() { return this.phase !== 'attract' && this.phase !== 'gameover'; }

  emit(type, data) { this.events.push({ type, ...data }); }
  msg(text, sub = '', dur = 1.4, style = 'normal') { this.msgs.push({ text, sub, dur, style }); }
  go(phase) { this.phase = phase; this.phaseT = 0; }

  start() {
    this.reset();
    this.angle = 0;
    this.lastPower = null;
    this.emit('gameStart');
    this.msg('ROLL UP!', '9 BALLS', 1.4, 'big');
    this.nextBall();
  }

  nextBall() {
    this.ballNo = this.results.length + 1;
    const options = HOT_RINGS.filter((h) => h !== this.hot);
    this.hot = options[Math.min(options.length - 1, Math.floor(this.rng() * options.length))];
    this.ready();
    this.emit('ballReady', { ball: this.ballNo, hot: this.hot, lastBall: this.ballNo === RULES.BALLS });
    if (this.ballNo === RULES.BALLS) this.msg('LAST BALL', `${this.hot} PAYS DOUBLE`, 1.4, 'big');
  }

  /** Ball in hand. Whatever is held down now has to be let go before it counts as a wind-up. */
  ready() {
    this.power = 0;
    this.armed = false;
    this.alley.ball = null;
    this.go('aim');
  }

  /** A fresh press, straight from the key, finger or button: it counts even if no step has run since the ball was ready. */
  press() { if (this.phase === 'aim') this.armed = true; }

  /** input: { axis: -1..1 turn rate, aim: absolute radians or null, hold: winding up } */
  step(dt, input) {
    this.phaseT += dt;
    if (this.phase === 'aim' || this.phase === 'charge') this.aimStep(dt, input);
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
        this.power = chargeAt(this.chargeT);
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

  release() {
    const jitter = () => (this.rng() + this.rng() - 1) * this.shaky;
    // a tap stays a tap, whatever the wobble
    const power = this.power < PHYS.TAP ? this.power : clamp(this.power + jitter() * RULES.NOISE_POWER, PHYS.TAP, 1);
    rollBall(this.alley, { power, angle: this.angle + jitter() * RULES.NOISE_ANGLE });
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
    const mult = (hot ? 2 : 1) * (wasFire ? 2 : 1);
    const total = points * mult;
    this.score += total;
    this.results.push({ points, total, hot, fire: wasFire && points > 0 });
    this.last = { points, total, hole, hot, mult };
    if (points >= RULES.STREAK_AT) this.streak += 1; else this.streak = 0;
    this.onFire = this.streak >= RULES.FIRE_AFTER;
    this.stats.bestStreak = Math.max(this.stats.bestStreak, this.streak);
    if (points === 100) this.stats.hundreds += 1;
    if (hot) this.stats.hots += 1;
    if (!points) this.stats.gutters += 1;
    this.go('result');
    this.emit('score', { points, total, mult, hot, hole, x: at.x, y: at.y, z: at.z });
    if (this.onFire && !wasFire) {
      this.emit('fireOn');
      this.msg('ON FIRE!', 'EVERYTHING DOUBLE', 1.5, 'jackpot');
    } else if (wasFire && !this.onFire) this.emit('fireOff');
    else if (points === 100) this.msg(String(total), hot ? 'HOT 100!' : 'TOP SHELF!', 1.5, 'jackpot');
    else if (hot) this.msg(String(total), `HOT ${ring}!  2X`, 1.4, 'jackpot');
    else if (points) this.msg(String(total), mult > 1 ? `${mult}X` : '', 1.1, 'big');
    else this.msg('GUTTER', '', 1.1);
  }

  afterResult() {
    if (this.last?.back) {
      this.ready();
      this.emit('ballBack');
    } else if (this.results.length >= RULES.BALLS) {
      this.go('gameover');
      this.hot = null;
      this.alley.ball = null;
      this.emit('gameOver', { score: this.score, tickets: ticketsFor(this.score) });
      this.msg('GAME OVER', `${ticketsFor(this.score)} TICKETS`, 3, 'big');
    } else this.nextBall();
  }
}
