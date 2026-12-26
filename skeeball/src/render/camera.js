// Camera for the alley: over the bowler's shoulder while he aims, then it chases the ball down the
// lane and hangs over the target to see where it drops.

import * as THREE from '../../../pinball/vendor/three.module.min.js';
import { clamp, lerp, smoothstep } from '../../../pinball/src/engine/geometry.js';
import { LANE, LIP } from '../engine/alley.js';
import { toWorld } from './scene.js';

// { pos, look } in alley coordinates, plus field of view, for a wide and a tall screen
const SHOTS = {
  aim: { wide: [[430, -1480, 960], [70, 1750, 190], 40], tall: [[120, -2140, 1500], [-40, 1500, 150], 48] },
  wind: { wide: [[540, -1430, 820], [60, 1650, 110], 45], tall: [[150, -1960, 1320], [-40, 1500, 140], 50] },
  board: { wide: [[0, 1830, 940], [0, 3270, 390], 44], tall: [[0, 1560, 1050], [0, 3260, 400], 48] },
  over: { wide: [[330, -2500, 880], [130, 600, 500], 44], tall: [[180, -2350, 900], [-60, 900, 330], 50] },
};

export class AlleyCamera {
  constructor(camera) {
    this.camera = camera;
    this.still = false; // reduced motion: cut the chase, shake and orbit
    this.shots = {};
    for (const k of Object.keys(SHOTS)) this.shots[k] = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 };
    this.goal = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 };
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.fov = 40;
    this.shake = 0;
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

  /** Returns how fast time should run (big scores land in slow motion). */
  update(dt, game) {
    this.t += dt;
    const g = this.goal, S = this.shots;
    const set = (a, b, u) => {
      g.pos.lerpVectors(a.pos, b.pos, u);
      g.look.lerpVectors(a.look, b.look, u);
      g.fov = lerp(a.fov, b.fov, u);
    };
    let rate = 3.2;
    const ball = game.alley.ball;
    switch (game.phase) {
      case 'charge': set(S.aim, S.wind, smoothstep(game.power)); rate = 5; break;
      case 'swing': set(S.aim, S.wind, 0.9); rate = 4; break;
      case 'roll':
        if (this.still) set(S.aim, S.aim, 0);
        else {
          const u = ball ? smoothstep((ball.y - 150) / (LIP.y - 450)) : 0;
          set(S.wind, S.board, u);
          if (ball && ball.y < LANE.len) g.look.x += ball.x * 0.25;
          rate = 5.5;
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
        } else { set(S.aim, S.over, game.last?.points >= 40 ? 0.9 : 0); rate = 4.6; } // back to see how he took it
        break;
      case 'gameover': set(S.over, S.over, 0); rate = 1.8; break;
      case 'attract': {
        const a = this.still ? 0 : Math.sin(this.t * 0.16) * 0.5;
        set(S.aim, S.over, 0.3);
        g.pos.x += a * 700;
        rate = 1.6;
        break;
      }
      default: set(S.aim, S.aim, 0);
        g.look.x += Math.tan(game.angle) * 500;
        rate = 3.4;
    }
    const k = 1 - Math.exp(-rate * dt);
    this.pos.lerp(g.pos, k);
    this.look.lerp(g.look, k);
    this.fov += (g.fov - this.fov) * k;

    this.shake = Math.max(0, this.shake - dt * 2.4);
    const s = this.still ? 0 : this.shake * this.shake * 14;
    const cam = this.camera;
    cam.position.set(this.pos.x + Math.sin(this.t * 71) * s, this.pos.y + Math.sin(this.t * 83 + 1) * s, this.pos.z);
    cam.lookAt(this.look);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    this.slowT = Math.max(0, this.slowT - dt);
    return this.slowT > 0 && !this.still ? 0.4 : 1;
  }
}

