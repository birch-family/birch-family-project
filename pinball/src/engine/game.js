// Game rules. Pure module: drives the physics world, keeps score, decides awards and requests
// "shows" (camera cinematics) from the director. Shows are only requested while every ball is in
// custody (on a rail, held in the vault, or waiting in the shooter lane), and a held ball is not
// released until its show has finished — so a cinematic can never cost the player a ball.

import { buildTable, BALL_R } from './tables.js';
import {
  PHYS, createWorld, stepWorld, addBallToShooter, setPlunger, autoLaunch, nudge as physNudge,
  resetDrops, releaseHeld, predictRailExit, freeBallCount, ballInShooterLane,
} from './physics.js';
import { THEMES } from '../themes.js';

export const SCORE = {
  sling: 110,
  bumper: 1000,
  rollover: 2000,
  lanesComplete: 25000,
  spin: 300,
  standup: 5000,
  drop: 7500,
  mover: 10000,
  vaultOpen: 25000,
  ramp: 25000,
  orbit: 20000,
  combo: 25000,
  vaultBonus: 50000,
  lock: 75000,
  multiball: 100000,
  jackpot: 250000,
  superJackpot: 1000000,
  missionShot: 100000,
  missionComplete: 500000,
  wizard: 2000000,
  skill: 150000,
  kickback: 5000,
  inlane: 1000,
};

const BALL_SAVE = 12;
const GRACE_SAVE = 5;
const MB_SAVE = 15;
const MISSION_TIME = 35;
const COMBO_WINDOW = 4;
const VAULT_MIN_HOLD = 0.9;

export class Game {
  constructor(tableId = 'cyber', opts = {}) {
    this.tableId = tableId;
    this.theme = THEMES[tableId] || THEMES.cyber;
    this.table = buildTable(tableId);
    this.rng = opts.rng || Math.random;
    this.ballsPerGame = opts.balls || 3;
    this.world = createWorld(this.table);
    this.world.rng = this.rng;
    this.phase = 'attract';
    this.time = 0;
    this.events = [];
    this.shows = [];
    this.msgs = [];
    this.input = { left: false, right: false, plunge: false };
    this.score = 0;
    this.ball = 0;
    this.nextShowId = 1;
    this.resetGameState();
  }

  resetGameState() {
    this.score = 0;
    this.ball = 1;
    this.extraBalls = 0;
    this.extraAwarded = false;
    this.lanes = [false, false, false];
    this.bonusX = 1;
    this.combo = { n: 0, timer: 0 };
    this.comboTotal = 0;
    this.rampsForLock = 0;
    this.lockLit = false;
    this.locks = 0;
    this.vaultOpen = false;
    this.moverHits = 0;
    this.standups = [false, false, false];
    this.missionLit = false;
    this.missionsDone = [false, false, false];
    this.mission = null;
    this.nextMission = 0;
    this.wizardLit = false;
    this.multiball = null;
    this.ballSave = 0;
    this.saveArmed = true;
    this.grace = 0;
    this.tilt = { meter: 0, tilted: false };
    this.pendingLaunches = [];
    this.vaultQueue = [];
    this.skill = { lane: 0, cycle: 0, active: false, window: 0 };
    this.lastOrbitUp = -10;
    this.lightShow = null;
    this.bonusSeq = null;
    this.stats = { ramps: 0, loops: 0, targets: 0, jackpots: 0, missions: 0, bestCombo: 0, bumpers: 0 };
    this.ballStats = { ramps: 0, loops: 0, targets: 0, missions: 0 };
    this.firstRampShown = false;
  }

  // ---------------------------------------------------------------- lifecycle
  startGame() {
    this.world = createWorld(this.table);
    this.world.rng = this.rng;
    this.resetGameState();
    this.phase = 'play';
    this.msgs.length = 0;
    this.emit({ type: 'gameStart' });
    this.startBall();
  }

  startBall() {
    const w = this.world;
    w.kickbackLit = true;
    w.tilted = false;
    this.tilt = { meter: 0, tilted: false };
    this.bonusX = 1;
    this.ballStats = { ramps: 0, loops: 0, targets: 0, missions: 0 };
    this.ballSave = 0;
    this.saveArmed = true;
    this.combo = { n: 0, timer: 0 };
    this.skill = { lane: Math.floor(this.rng() * 3), cycle: 0, active: true, window: 0 };
    this.mission = null;
    addBallToShooter(w);
    this.emit({ type: 'ballStart', ball: this.ball });
    this.msg(`BALL ${this.ball}`, 'PULL & RELEASE THE PLUNGER', 2.4, 'big');
  }

  emit(ev) {
    this.events.push(ev);
  }

  msg(text, sub = '', dur = 2, style = 'normal') {
    this.msgs.push({ text, sub, dur, style });
  }

  add(points, x, y, label = '') {
    if (this.tilt.tilted || this.phase !== 'play') return 0;
    this.score += points;
    if (x !== undefined) this.emit({ type: 'score', points, x, y, label });
    return points;
  }

  freeBalls() {
    return freeBallCount(this.world);
  }

  ballsAlive() {
    return this.world.balls.length + this.pendingLaunches.length;
  }

  // ---------------------------------------------------------------- input
  setInput(inp) {
    const prev = this.input;
    const playing = this.phase === 'play' || this.phase === 'drained';
    if (playing) {
      if (inp.left && !prev.left) this.flipEdge(-1);
      if (inp.right && !prev.right) this.flipEdge(1);
      for (const f of this.world.flippers) {
        const p = f.side === 'left' ? inp.left : inp.right;
        if (p && !f.pressed) this.emit({ type: 'flip', side: f.side, up: true });
        if (!p && f.pressed) this.emit({ type: 'flip', side: f.side, up: false });
        f.pressed = p;
      }
      if (this.phase === 'play') {
        const inLane = this.world.balls.some((b) => ballInShooterLane(this.world, b) && b.y < 90);
        if (inp.plunge && inLane) setPlunger(this.world, true);
        else if (!inp.plunge && this.world.plunger.pulling) setPlunger(this.world, false);
        else if (!inLane && this.world.plunger.pulling) setPlunger(this.world, false);
      }
    } else {
      for (const f of this.world.flippers) f.pressed = false;
    }
    this.input = { left: !!inp.left, right: !!inp.right, plunge: !!inp.plunge };
  }

  flipEdge(dir) {
    // lane change: rotate lit top lanes
    if (this.phase !== 'play') return;
    const l = this.lanes;
    if (l.some(Boolean) && !l.every(Boolean)) {
      this.lanes = dir < 0 ? [l[1], l[2], l[0]] : [l[2], l[0], l[1]];
    }
    if (this.skill.active && this.skill.window === 0) {
      this.skill.lane = (this.skill.lane + (dir < 0 ? 2 : 1)) % 3;
    }
  }

  nudge(dir) {
    if (this.phase !== 'play' || this.tilt.tilted) return;
    physNudge(this.world, dir);
    this.tilt.meter += 1;
    if (this.tilt.meter > 3.2) {
      this.tilt.tilted = true;
      this.world.tilted = true;
      this.ballSave = 0;
      this.grace = 0;
      this.msg('TILT', 'FLIPPERS DISABLED', 3, 'alert');
      this.emit({ type: 'tilt' });
    } else if (this.tilt.meter > 2.1) {
      this.msg('DANGER', 'EASY ON THE NUDGE', 1.4, 'alert');
      this.emit({ type: 'tiltWarn' });
    }
  }

  // ---------------------------------------------------------------- director handshake
  requestShow(show) {
    const s = { id: this.nextShowId++, ...show, at: this.time };
    this.shows.push(s);
    return s.id;
  }

  /** Director reports a show finished (played = true) or was declined (played = false). */
  resolveShow(id, played) {
    for (const vh of this.vaultQueue) {
      if (vh.showId === id) {
        vh.resolved = true;
        vh.played = played;
      }
    }
    if (played) this.grace = Math.max(this.grace, GRACE_SAVE);
  }

  // ---------------------------------------------------------------- main step
  step(dt = PHYS.DT) {
    this.time += dt;
    const w = this.world;
    stepWorld(w, dt);
    const evs = w.events;
    w.events = [];
    for (const e of evs) {
      this.events.push(e);
      this.handle(e);
    }
    this.tick(dt);
  }

  tick(dt) {
    const w = this.world;
    this.tilt.meter = Math.max(0, this.tilt.meter - dt * 0.45);
    if (this.combo.timer > 0) {
      this.combo.timer -= dt;
      if (this.combo.timer <= 0) this.combo.n = 0;
    }
    if (this.lightShow) {
      this.lightShow.t += dt;
      if (this.lightShow.t > this.lightShow.dur) this.lightShow = null;
    }
    const anyFree = w.balls.some((b) => b.mode === 'free' && !ballInShooterLane(w, b));
    if (anyFree) {
      this.ballSave = Math.max(0, this.ballSave - dt);
      this.grace = Math.max(0, this.grace - dt);
    }
    if (this.skill.active) {
      if (this.skill.window > 0) {
        this.skill.window -= dt;
        if (this.skill.window <= 0) this.skill.active = false;
      } else {
        this.skill.cycle += dt;
      }
    }
    if (this.mission) {
      this.mission.timer -= dt;
      if (this.mission.timer <= 0) {
        this.msg(`${this.mission.name}`, 'TIME UP', 2, 'normal');
        this.emit({ type: 'missionFail' });
        this.mission = null;
      }
    }

    // vault hold & release
    const vh = this.vaultQueue[0];
    if (vh) {
      vh.t += dt;
      const ball = w.balls.find((b) => b.id === vh.ballId);
      const ready = vh.t >= VAULT_MIN_HOLD && (vh.resolved || vh.t > 8);
      if (ball && ready) {
        releaseHeld(w, ball, 'vault-return', 520);
        this.vaultQueue.shift();
        if (this.vaultQueue[0]) this.vaultQueue[0].t = Math.min(this.vaultQueue[0].t, 0.2);
        if (vh.after) vh.after();
      } else if (!ball) this.vaultQueue.shift();
    }

    // multiball / ball-save auto launches
    if (this.pendingLaunches.length) {
      const p = this.pendingLaunches[0];
      if (this.time >= p.at) {
        const laneBall = w.balls.find((b) => ballInShooterLane(w, b) && b.y < 120);
        if (!p.ball && !laneBall) {
          p.ball = addBallToShooter(w);
          p.at = this.time + 0.45;
        } else if (p.ball && this.time >= p.at) {
          autoLaunch(w, 0.62 + this.rng() * 0.25);
          this.pendingLaunches.shift();
        }
      }
    }

    // bonus counting
    if (this.phase === 'drained') this.tickBonus(dt);

    // stuck ball search
    for (const b of w.balls) {
      if (b.mode === 'free' && b.still > 3.5 && !ballInShooterLane(w, b) && !w.flippers.some((f) => f.pressed)) {
        b.vx += (this.rng() - 0.5) * 500;
        b.vy += 400;
        b.still = 0;
        this.emit({ type: 'ballSearch' });
      }
    }
  }

  // ---------------------------------------------------------------- events
  handle(e) {
    const w = this.world;
    const T = this.theme;
    switch (e.type) {
      case 'sling':
        this.add(SCORE.sling);
        break;
      case 'bumper':
        this.stats.bumpers += 1;
        this.add(SCORE.bumper * (this.mission?.type === 'bumpers' ? 3 : 1), e.x, e.y + 20);
        this.progressMission('bumpers', e.x, e.y);
        break;
      case 'rollover': {
        const i = Number(e.id.split('-')[1]);
        if (this.skill.active && this.skill.window > 0) {
          if (i === this.skill.lane) {
            this.add(SCORE.skill, e.x, e.y, 'SKILL SHOT');
            this.msg('SKILL SHOT', `${(SCORE.skill).toLocaleString()}`, 2.2, 'big');
            this.emit({ type: 'skillShot', x: e.x, y: e.y });
            this.flash('sweep', 1.2);
          }
          this.skill.active = false;
        }
        this.add(SCORE.rollover, e.x, e.y);
        this.lanes[i] = true;
        if (this.lanes.every(Boolean)) {
          this.lanes = [false, false, false];
          this.bonusX = Math.min(5, this.bonusX + 1);
          this.add(SCORE.lanesComplete, 260, 935);
          const kb = !w.kickbackLit;
          w.kickbackLit = true;
          this.msg(`BONUS ${this.bonusX}X`, kb ? 'KICKBACK RELIT' : 'LANES COMPLETE', 1.8);
          this.emit({ type: 'lanesComplete', x: 260, y: 935 });
        }
        break;
      }
      case 'spin':
        this.add(SCORE.spin);
        break;
      case 'standup': {
        const i = Number(e.id.split('-')[1]);
        this.standups[i] = true;
        this.stats.targets += 1;
        this.ballStats.targets += 1;
        this.add(SCORE.standup, e.x, e.y);
        if (this.standups.every(Boolean)) {
          this.standups = [false, false, false];
          if (!this.mission && !this.missionLit && this.nextMission < 3 && !this.multiball) {
            this.missionLit = true;
            this.msg('MISSION LIT', `SHOOT THE ${T.vault}`, 2.2, 'big');
            this.emit({ type: 'missionLit', x: 446, y: 588 });
          } else {
            this.add(25000, 446, 588);
            if (!w.kickbackLit) {
              w.kickbackLit = true;
              this.msg('KICKBACK LIT', '', 1.5);
            }
          }
          this.emit({ type: 'hitstop', dur: 0.06 });
        }
        break;
      }
      case 'drop':
        this.add(SCORE.drop, e.x, e.y);
        if (w.drops.every((d) => !d.up)) this.openVault(250, 640);
        break;
      case 'mover': {
        this.add(SCORE.mover, e.x, e.y);
        if (!this.vaultOpen) {
          this.moverHits += 1;
          if (this.moverHits >= 3) {
            const m = w.movers[0];
            m.down = true;
            this.openVault(250, 640);
          } else this.msg(`GALLEON HIT ${this.moverHits}/3`, '', 1.2);
        }
        break;
      }
      case 'rampEnter':
        this.add(1000);
        break;
      case 'rampMade':
        this.shot(e.rampId, e.ballId);
        break;
      case 'line':
        this.lineEvent(e);
        break;
      case 'kickback':
        this.add(SCORE.kickback, e.x, e.y + 40, 'KICKBACK');
        this.msg('KICKBACK', '', 1.2);
        break;
      case 'capture':
        this.vaultCapture(e.ballId);
        break;
      case 'launch':
        if (this.skill.active && this.skill.window === 0) this.skill.window = 4.5;
        break;
      case 'drain':
        this.drain(e);
        break;
      default:
        break;
    }
  }

  flash(kind, dur = 1.2) {
    this.lightShow = { kind, t: 0, dur };
  }

  openVault(x, y) {
    if (this.vaultOpen) return;
    this.vaultOpen = true;
    this.add(SCORE.vaultOpen, x, y);
    const lit = this.wizardLit ? this.theme.wizard : this.lockLit ? 'LOCK IS LIT' : this.missionLit ? 'MISSION IS LIT' : 'SHOOT IT!';
    this.msg(`${this.theme.vault} OPEN`, lit, 2, 'big');
    this.emit({ type: 'vaultOpen', x, y });
    this.emit({ type: 'hitstop', dur: 0.07 });
  }

  closeVault() {
    this.vaultOpen = false;
    this.moverHits = 0;
    resetDrops(this.world);
    for (const m of this.world.movers) m.down = false;
  }

  lineEvent(e) {
    switch (e.id) {
      case 'orbit-left-up':
        this.lastOrbitUp = this.time;
        break;
      case 'return-right-down':
        if (this.time - this.lastOrbitUp < 3) {
          this.lastOrbitUp = -10;
          this.shot('orbit', e.ballId);
        }
        break;
      case 'shooter-exit':
        if (this.saveArmed) {
          this.ballSave = BALL_SAVE;
          this.saveArmed = false;
        }
        break;
      case 'inlane-left':
      case 'inlane-right':
        this.add(SCORE.inlane);
        break;
      default:
        break;
    }
  }

  // A major shot was made: a ramp (on the rail, past its crest) or the orbit loop.
  shot(shotId, ballId) {
    const isRamp = shotId.startsWith('ramp');
    const w = this.world;
    const ball = w.balls.find((b) => b.id === ballId);
    const pos = isRamp ? { x: shotId === 'ramp-left' ? 92 : 408, y: 860 } : { x: 30, y: 720 };
    let significant = false;
    let title = '', sub = '';

    if (isRamp) {
      this.stats.ramps += 1;
      this.ballStats.ramps += 1;
      this.add(SCORE.ramp + 5000 * Math.min(10, this.stats.ramps - 1), pos.x, pos.y, 'RAMP');
    } else {
      this.stats.loops += 1;
      this.ballStats.loops += 1;
      this.add(SCORE.orbit, pos.x, pos.y, 'LOOP');
    }

    // combos
    if (this.combo.timer > 0) this.combo.n += 1;
    else this.combo.n = 1;
    this.combo.timer = COMBO_WINDOW;
    if (this.combo.n >= 2) {
      const pts = SCORE.combo * this.combo.n;
      this.add(pts, pos.x, pos.y - 40, `${this.combo.n}-WAY COMBO`);
      this.comboTotal += 1;
      this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo.n);
      this.emit({ type: 'combo', n: this.combo.n, x: pos.x, y: pos.y });
      title = `${this.combo.n}-WAY COMBO`;
      sub = (pts).toLocaleString();
      this.msg(title, sub, 1.6, 'big');
      if (this.combo.n >= 3) significant = true;
      if (this.comboTotal === 5 && !this.extraAwarded) this.awardExtraBall();
    } else {
      this.emit({ type: isRamp ? 'rampShot' : 'loopShot', x: pos.x, y: pos.y });
      this.msg(isRamp ? (shotId === 'ramp-left' ? 'LEFT RAMP' : 'RIGHT RAMP') : 'LOOP', '', 1.0);
    }

    // multiball jackpots
    const mb = this.multiball;
    if (mb && mb.lit[shotId]) {
      mb.lit[shotId] = false;
      mb.jackpots += 1;
      this.stats.jackpots += 1;
      const value = SCORE.jackpot * (mb.kind === 'wizard' ? 2 : 1) * Math.min(4, 1 + Math.floor((mb.jackpots - 1) / 3));
      this.add(value, pos.x, pos.y - 70, this.theme.jackpot);
      this.msg(this.theme.jackpot, value.toLocaleString(), 2, 'jackpot');
      this.emit({ type: 'jackpot', x: pos.x, y: pos.y, value });
      this.emit({ type: 'hitstop', dur: 0.09 });
      this.flash('jackpot', 1.4);
      if (Object.values(mb.lit).every((v) => !v)) {
        mb.lit = { 'ramp-left': true, 'ramp-right': true, orbit: true };
        if (!mb.superLit) {
          mb.superLit = true;
          this.msg('SUPER JACKPOT LIT', `SHOOT THE ${this.theme.vault}`, 2.2, 'big');
        }
      }
    }

    // missions
    if (this.mission && ((this.mission.type === 'ramps' && isRamp) || (this.mission.type === 'orbits' && !isRamp))) {
      if (this.progressMission(this.mission.type, pos.x, pos.y)) significant = true;
    }

    // lock progress
    if (isRamp && !mb && !this.lockLit && this.locks < 3) {
      this.rampsForLock += 1;
      if (this.rampsForLock >= 2) {
        this.rampsForLock = 0;
        this.lockLit = true;
        significant = true;
        title = this.locks >= 2 ? 'MULTIBALL IS LIT' : 'LOCK IS LIT';
        sub = this.vaultOpen ? `SHOOT THE ${this.theme.vault}` : 'OPEN THE VAULT';
        this.msg(title, sub, 2.2, 'big');
        this.emit({ type: 'lockLit' });
      }
    }

    if (isRamp && !this.firstRampShown) {
      this.firstRampShown = true;
      significant = true;
    }

    // Cinematic: only on a ramp (ball in custody on the rail) when no other ball is free.
    if (isRamp && significant && ball && ball.mode === 'rail' && this.freeBalls() === 0 && !mb) {
      const deadline = predictRailExit(ball);
      this.requestShow({
        kind: 'ramp',
        rampId: shotId,
        ballId,
        deadline,
        title: title || (shotId === 'ramp-left' ? 'LEFT RAMP' : 'RIGHT RAMP'),
        sub,
      });
    }
  }

  progressMission(type, x, y) {
    const m = this.mission;
    if (!m || m.type !== type) return false;
    m.progress += 1;
    if (type !== 'bumpers') this.add(SCORE.missionShot, x, y - 30, m.name);
    if (m.progress >= m.goal) {
      const idx = m.idx;
      this.missionsDone[idx] = true;
      this.stats.missions += 1;
      this.ballStats.missions += 1;
      this.add(SCORE.missionComplete, x, y - 60, 'MISSION COMPLETE');
      this.msg(`${m.name} COMPLETE`, SCORE.missionComplete.toLocaleString(), 2.6, 'jackpot');
      this.emit({ type: 'missionComplete', x, y });
      this.emit({ type: 'hitstop', dur: 0.1 });
      this.flash('sweep', 1.8);
      this.world.kickbackLit = true;
      this.mission = null;
      if (this.missionsDone.every(Boolean)) {
        this.wizardLit = true;
        this.msg(`${this.theme.wizard} LIT`, `SHOOT THE ${this.theme.vault}`, 3, 'big');
      }
      if (this.stats.missions === 2 && !this.extraAwarded) this.awardExtraBall();
      return true;
    }
    if (type === 'bumpers') return false;
    this.msg(m.name, `${m.goal - m.progress} MORE`, 1.4);
    return true;
  }

  awardExtraBall() {
    this.extraAwarded = true;
    this.extraBalls += 1;
    this.msg('EXTRA BALL', '', 2.5, 'jackpot');
    this.emit({ type: 'extraBall' });
  }

  vaultCapture(ballId) {
    const T = this.theme;
    const w = this.world;
    let kind = 'vault';
    let title = T.vault;
    let sub = '';
    let after = null;
    let major = false;

    if (this.multiball) {
      const mb = this.multiball;
      if (mb.superLit) {
        mb.superLit = false;
        const v = SCORE.superJackpot * (mb.kind === 'wizard' ? 2 : 1);
        this.add(v, 250, 700, `SUPER ${T.jackpot}`);
        this.stats.jackpots += 1;
        kind = 'super';
        title = `SUPER ${T.jackpot}`;
        sub = v.toLocaleString();
        major = true;
        this.emit({ type: 'superJackpot', x: 250, y: 700, value: v });
      } else {
        this.add(SCORE.vaultBonus, 250, 700);
        title = T.vault;
        sub = SCORE.vaultBonus.toLocaleString();
      }
    } else if (this.wizardLit) {
      this.wizardLit = false;
      this.missionsDone = [false, false, false];
      this.nextMission = 0;
      kind = 'wizard';
      title = T.wizard;
      sub = '4-BALL WIZARD MULTIBALL';
      major = true;
      this.add(SCORE.wizard, 250, 700, T.wizard);
      after = () => this.startMultiball('wizard');
    } else if (this.lockLit) {
      this.lockLit = false;
      this.locks += 1;
      if (this.locks >= 3) {
        this.locks = 0;
        kind = 'multiball';
        title = T.multiball;
        sub = 'SHOOT THE RAMPS FOR JACKPOTS';
        major = true;
        this.add(SCORE.multiball, 250, 700);
        after = () => this.startMultiball('mb');
      } else {
        kind = 'lock';
        title = `BALL ${this.locks} LOCKED`;
        sub = this.locks === 2 ? 'ONE MORE FOR MULTIBALL' : 'LIGHT LOCK WITH 2 RAMPS';
        major = true;
        this.add(SCORE.lock, 250, 700, 'LOCK');
      }
    } else if (this.missionLit && !this.mission) {
      this.missionLit = false;
      const idx = this.missionsDone.findIndex((d) => !d);
      const def = T.missions[idx];
      this.mission = { idx, ...def, progress: 0, timer: MISSION_TIME };
      this.nextMission = idx + 1;
      kind = 'mission';
      title = def.name;
      sub = def.desc.toUpperCase();
      major = true;
      this.emit({ type: 'missionStart', idx });
    } else {
      this.add(SCORE.vaultBonus, 250, 700, T.vault);
      sub = SCORE.vaultBonus.toLocaleString();
    }

    if (!this.multiball || kind === 'super') this.closeVault();
    this.emit({ type: 'vault', kind, x: 250, y: 688 });
    if (major) this.flash(kind === 'multiball' || kind === 'wizard' ? 'multiball' : 'sweep', 2.2);

    // A show can only be granted if no other ball is free; otherwise the director declines
    // and the vault just kicks the ball back after a short hold.
    const showId = this.requestShow({ kind, title, sub, ballId, major, anchor: { x: 250, y: 688 } });
    this.vaultQueue.push({ ballId, showId, t: 0, resolved: false, after });
    this.msg(title, sub, major ? 2.8 : 1.4, major ? 'big' : 'normal');
  }

  startMultiball(kind) {
    const extra = kind === 'wizard' ? 3 : 2;
    this.multiball = { kind, jackpots: 0, superLit: false, lit: { 'ramp-left': true, 'ramp-right': true, orbit: true } };
    this.ballSave = Math.max(this.ballSave, MB_SAVE);
    for (let i = 0; i < extra; i += 1) this.pendingLaunches.push({ at: this.time + 0.4 + i * 1.0, ball: null });
    this.mission = null;
    this.emit({ type: 'multiballStart', kind });
    // keep the vault open for super jackpots
    for (const d of this.world.drops) d.up = false;
    for (const m of this.world.movers) m.down = true;
    this.vaultOpen = true;
  }

  endMultiball() {
    this.multiball = null;
    this.closeVault();
    this.msg('MULTIBALL OVER', `${this.stats.jackpots} JACKPOTS`, 2);
    this.emit({ type: 'multiballEnd' });
  }

  drain(e) {
    const w = this.world;
    if (this.phase !== 'play') return;
    const saving = (this.ballSave > 0 || this.grace > 0) && !this.tilt.tilted;
    if (saving) {
      this.pendingLaunches.push({ at: this.time + 0.7, ball: null });
      this.msg('BALL SAVED', '', 1.8, 'big');
      this.emit({ type: 'ballSaved' });
      return;
    }
    const alive = this.ballsAlive();
    if (this.multiball && alive <= 1) this.endMultiball();
    if (alive === 0) this.endBall();
    this.emit({ type: 'drainLost', remaining: alive });
  }

  endBall() {
    this.phase = 'drained';
    this.multiball = null;
    this.mission = null;
    this.combo = { n: 0, timer: 0 };
    this.world.plunger.pulling = false;
    const s = this.ballStats;
    const tilted = this.tilt.tilted;
    const lines = tilted
      ? []
      : [
          ['RAMPS', s.ramps, 10000],
          ['LOOPS', s.loops, 8000],
          ['TARGETS', s.targets, 2000],
          ['MISSIONS', s.missions, 100000],
        ].filter((l) => l[1] > 0);
    const base = lines.reduce((a, l) => a + l[1] * l[2], 0);
    this.bonusSeq = { lines, idx: -1, t: 0.6, base, total: base * this.bonusX, done: false, tilted };
    this.emit({ type: 'ballLost' });
    this.msg(tilted ? 'TILT' : 'BONUS', '', 1, 'normal');
  }

  tickBonus(dt) {
    const b = this.bonusSeq;
    if (!b) return;
    b.t -= dt;
    if (b.t > 0) return;
    b.idx += 1;
    if (b.idx < b.lines.length) {
      const [name, n, v] = b.lines[b.idx];
      this.msg(`${name} ${n}`, (n * v).toLocaleString(), 0.75, 'bonus');
      this.emit({ type: 'bonusStep', idx: b.idx });
      b.t = 0.75;
    } else if (b.idx === b.lines.length) {
      if (b.total > 0) {
        this.score += b.total;
        this.msg('TOTAL BONUS', `${b.total.toLocaleString()}${this.bonusX > 1 ? `  (${this.bonusX}X)` : ''}`, 1.4, 'big');
        this.emit({ type: 'bonusTotal', total: b.total });
        b.t = 1.5;
      } else b.t = 0.3;
    } else {
      this.bonusSeq = null;
      this.nextBall();
    }
  }

  nextBall() {
    if (this.extraBalls > 0) {
      this.extraBalls -= 1;
      this.phase = 'play';
      this.msg('SHOOT AGAIN', '', 2, 'big');
      this.startBall();
      return;
    }
    if (this.ball >= this.ballsPerGame) {
      this.phase = 'gameover';
      this.emit({ type: 'gameOver', score: this.score });
      this.msg('GAME OVER', this.score.toLocaleString(), 6, 'big');
      return;
    }
    this.ball += 1;
    this.phase = 'play';
    this.startBall();
  }

  // ---------------------------------------------------------------- lamps
  lamps(t) {
    const L = {};
    const blink = (hz) => (Math.sin(t * Math.PI * 2 * hz) > 0 ? 1 : 0.08);
    const on = (v) => (v ? 1 : 0);
    const mb = this.multiball;
    const comboOn = this.combo.timer > 0 ? blink(4) : 0;

    L['arrow-leftramp'] = mb?.lit['ramp-left'] ? blink(5) : this.mission?.type === 'ramps' ? blink(3) : comboOn || (this.lockLit ? 0 : 0.85 * on(this.rampsForLock > 0));
    L['arrow-rightramp'] = mb?.lit['ramp-right'] ? blink(5) : this.mission?.type === 'ramps' ? blink(3) : comboOn || (this.lockLit ? 0 : 0.85 * on(this.rampsForLock > 0));
    L['arrow-orbit'] = mb?.lit.orbit ? blink(5) : this.mission?.type === 'orbits' ? blink(3) : comboOn;
    const vaultHot = this.wizardLit || this.lockLit || this.missionLit || mb?.superLit;
    L['arrow-vault'] = this.vaultOpen ? (vaultHot ? blink(4) : 1) : vaultHot ? blink(1.2) * 0.5 : 0;
    L['arrow-targets'] = !this.mission && !this.missionLit && !mb && this.nextMission < 3 ? blink(1.5) * 0.9 : 0;
    L['lock-1'] = this.locks >= 1 ? 1 : this.lockLit && this.locks === 0 ? blink(3) : 0;
    L['lock-2'] = this.locks >= 2 ? 1 : this.lockLit && this.locks === 1 ? blink(3) : 0;
    for (let i = 0; i < 3; i += 1) {
      L[`mission-${i}`] = this.missionsDone[i] ? 1 : this.mission?.idx === i ? blink(4) : this.missionLit && this.missionsDone.findIndex((d) => !d) === i ? blink(1.5) : 0;
    }
    L.wizard = this.wizardLit ? blink(3) : mb?.kind === 'wizard' ? blink(8) : 0;
    for (let n = 2; n <= 5; n += 1) L[`bonus-${n}`] = on(this.bonusX >= n);
    L['extra-ball'] = on(this.extraBalls > 0);
    L['shoot-again'] = this.ballSave > 0 || this.grace > 0 ? blink(this.ballSave < 3 && this.grace <= 0 ? 6 : 2) : 0;
    L.kickback = on(this.world.kickbackLit);
    for (let i = 0; i < 3; i += 1) {
      L[`lane-${i}`] = this.skill.active && this.skill.lane === i ? blink(6) : on(this.lanes[i]);
    }
    L['inlane-left'] = comboOn;
    L['inlane-right'] = comboOn;

    if (this.phase === 'attract' || this.phase === 'gameover') {
      // attract chase
      let k = 0;
      for (const id of Object.keys(L)) {
        L[id] = Math.max(0, Math.sin(t * 3 - k * 0.55)) ** 3;
        k += 1;
      }
    }
    const ls = this.lightShow;
    if (ls) {
      const u = ls.t / ls.dur;
      const ids = Object.keys(L);
      ids.forEach((id, i) => {
        let v;
        if (ls.kind === 'jackpot') v = Math.sin(ls.t * 30) > 0 ? 1 : 0;
        else if (ls.kind === 'multiball') v = Math.sin(ls.t * 14 + i) > 0.2 ? 1 : 0;
        else v = Math.max(0, 1 - Math.abs(((i / ids.length) - u * 1.4) * 5));
        L[id] = Math.max(L[id] * (1 - Math.min(1, (1 - u) * 1.5)), v);
      });
    }
    return L;
  }

  /**
   * Sim-seconds until some ball could become free (Infinity if every ball is held / parked).
   * The director must return the camera and normal time before this window runs out.
   */
  safeWindow() {
    if (!this.custodySafe()) return 0;
    let win = Infinity;
    for (const b of this.world.balls) {
      if (b.mode === 'rail') win = Math.min(win, predictRailExit(b));
    }
    const vh = this.vaultQueue[0];
    if (vh && vh.resolved) win = Math.min(win, Math.max(0, VAULT_MIN_HOLD - vh.t) + 0.5);
    return win;
  }

  /** Is it safe for the director to take the camera and dilate time? */
  custodySafe() {
    return (
      this.world.balls.every((b) => b.mode !== 'free' || (ballInShooterLane(this.world, b) && Math.abs(b.vy) < 60 && b.y < 120)) &&
      this.pendingLaunches.length === 0
    );
  }
}

export { BALL_R };
