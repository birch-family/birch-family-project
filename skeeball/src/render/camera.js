// Camera for the alley: over the bowler's shoulder while he aims, then it chases the ball down the
// lane, drops low to watch it fly off the hop, and rises over the target to see where it drops.
//
// Every move goes through one spring that keeps the camera's speed as well as its place, so a new
// shot never starts with a jerk.

import * as THREE from '../../../pinball/vendor/three.module.min.js';
import { clamp, lerp, smoothstep } from '../../../pinball/src/engine/geometry.js';
import { LIP } from '../engine/alley.js';
import { toWorld } from './scene.js';

// { pos, look } in alley coordinates, plus field of view, for a wide and a tall screen
const SHOTS = {
  aim: { wide: [[470, -1880, 980], [60, 1600, 130], 38], tall: [[130, -2420, 1480], [-50, 1300, 90], 47] },
  wind: { wide: [[760, -2020, 880], [0, 1000, 40], 42], tall: [[330, -2440, 1240], [-60, 1100, 10], 50] },
  hop: { wide: [[110, 1480, 560], [0, 3080, 430], 46], tall: [[90, 1240, 640], [0, 3080, 440], 52] },
  board: { wide: [[0, 1830, 940], [0, 3270, 390], 44], tall: [[0, 1560, 1050], [0, 3260, 400], 48] },
  pick: { wide: [[300, -2650, 420], [390, -400, 130], 42], tall: [[-230, -2950, 260], [-196, -400, -230], 50] },
  over: { wide: [[330, -2500, 880], [130, 600, 500], 44], tall: [[180, -2350, 900], [-60, 900, 330], 50] },
};

const AXES = ['x', 'y', 'z'];

export class AlleyCamera {
  constructor(camera) {
    this.camera = camera;
    this.picking = false; // the character chooser is open: stand in front of him
    this.still = false; // reduced motion: cut the chase, shake and orbit
    this.shots = {};
    for (const k of Object.keys(SHOTS)) this.shots[k] = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 };
    this.goal = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 };
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.fov = 40;
    this.vPos = new THREE.Vector3(); // how fast each is moving
    this.vLook = new THREE.Vector3();
    this.vFov = 0;
    this.high = 0; // looking a little higher while the bonus panel is up
    this.shake = 0;
    this.shakeNow = 0;
    this.t = 0;
    this.slowT = 0;
    this.hit = new THREE.Vector3();
    this.near = 0;
    this.resize(16, 9);
    this.cut();
  }

  resize(w, h) {
    const aspect = w / h;
    const u = clamp((aspect - 0.5) / 1.0, 0, 1); // 0 = phone upright, 1 = laptop
    for (const [k, s] of Object.entries(SHOTS)) {
      const o = this.shots[k];
      const mixv = (i, out) => toWorld(lerp(s.tall[i][0], s.wide[i][0], u), lerp(s.tall[i][1], s.wide[i][1], u), lerp(s.tall[i][2], s.wide[i][2], u), out);
      mixv(0, o.pos);
      mixv(1, o.look);
      o.fov = lerp(s.tall[2], s.wide[2], u);
    }
  }

  /** Jump straight to the aiming shot (new game, first frame). */
  cut() {
    const a = this.shots.aim;
    this.pos.copy(a.pos);
    this.look.copy(a.look);
    this.fov = a.fov;
    this.vPos.set(0, 0, 0);
    this.vLook.set(0, 0, 0);
    this.vFov = 0;
  }

  onEvent(e) {
    if (e.type === 'score' && e.points) {
      this.shake = Math.max(this.shake, e.points >= 50 ? 1 : 0.35);
      if (e.points === 100 || e.total >= 100) this.slowT = 0.55;
      this.near = 1;
      toWorld(e.x, e.y, e.z, this.hit);
    } else if (e.type === 'hit' && e.mat === 'ring') this.shake = Math.max(this.shake, Math.min(0.3, e.impact / 5000));
    else if (e.type === 'ballReady' || e.type === 'ballBack') this.near = 0;
  }

  /** A critically damped spring: gets to `goal` in about `time` seconds, never overshooting or jerking. */
  spring(now, goal, vel, time, dt) {
    const w = 2 / time, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    for (const k of AXES) {
      const off = now[k] - goal[k], t = (vel[k] + w * off) * dt;
      vel[k] = (vel[k] - w * t) * e;
      now[k] = goal[k] + (off + t) * e;
    }
  }

  /** `at`: where the ball is drawn (alley mm). Returns how fast time should run (big scores land in slow motion). */
  update(dt, game, at) {
    this.t += dt;
    const g = this.goal, S = this.shots;
    const set = (a, b, u) => {
      g.pos.lerpVectors(a.pos, b.pos, u);
      g.look.lerpVectors(a.look, b.look, u);
      g.fov = lerp(a.fov, b.fov, u);
    };
    let time = 0.6;
    const ball = game.alley.ball;
    switch (game.phase) {
      case 'charge': set(S.aim, S.wind, smoothstep(game.power / game.maxPower)); time = 0.4; break;
      case 'swing': set(S.aim, S.wind, 0.9); time = 0.5; break;
      case 'roll':
        if (this.still) set(S.aim, S.aim, 0);
        else {
          // down the lane behind it, low while it flies, then up over the board once it's on it
          const down = smoothstep((at.y - 150) / (LIP.y - 700));
          set(S.wind, S.hop, down);
          g.pos.x += Math.sin(Math.PI * Math.min(1, down * 1.3)) * 230; // wide of his arm on the way past
          if (ball?.landed) set(S.hop, S.board, 1);
          else g.look.x += at.x * 0.3 * down;
          time = ball?.landed ? 0.6 : 0.36;
        }
        break;
      case 'result':
        if (this.still || game.last?.back) set(S.aim, S.aim, 0);
        else if (game.phaseT < 0.62) {
          set(S.board, S.board, 0);
          if (this.near) { // lean in on the ring it dropped into
            g.pos.lerp(this.hit, 0.16);
            g.look.lerp(this.hit, 0.45);
          }
        } else { set(S.aim, S.over, game.last?.points >= 40 ? 0.9 : 0); time = 0.62; } // back to see how he took it
        break;
      case 'gameover': set(S.over, S.over, 0); time = 1.1; break;
      case 'attract': {
        if (this.picking) { set(S.pick, S.pick, 0); time = 0.8; break; }
        const a = this.still ? 0 : Math.sin(this.t * 0.16) * 0.5;
        set(S.aim, S.over, 0.3);
        g.pos.x += a * 700;
        time = 1.2;
        break;
      }
      default: set(S.aim, S.aim, 0);
        g.look.x += Math.tan(game.angle) * 500;
        time = 0.55;
    }
    this.high += ((game.alley.bonus ? 1 : 0) - this.high) * Math.min(1, dt * 2);
    g.look.y += this.high * (game.phase === 'aim' ? 70 : 45);
    this.spring(this.pos, g.pos, this.vPos, time, dt);
    this.spring(this.look, g.look, this.vLook, time, dt);
    const w = 2 / time, off = this.fov - g.fov, t = (this.vFov + w * off) * dt, e = Math.exp(-w * dt);
    this.vFov = (this.vFov - w * t) * e;
    this.fov = g.fov + (off + t) * e;

    this.shake = Math.max(0, this.shake - dt * 2.4);
    this.shakeNow += (this.shake * this.shake * 7 - this.shakeNow) * Math.min(1, dt * 14); // swells, never snaps
    const s = this.still ? 0 : this.shakeNow;
    const cam = this.camera;
    cam.position.set(this.pos.x + Math.sin(this.t * 47) * s, this.pos.y + Math.sin(this.t * 55 + 1) * s, this.pos.z);
    cam.lookAt(this.look);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    this.slowT = Math.max(0, this.slowT - dt);
    return this.slowT > 0 && !this.still ? 0.4 : 1;
  }
}

