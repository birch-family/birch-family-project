// Camera director: framing for any screen shape, follow-zoom for small screens, and the
// "shows" (slow-motion cinematics). A show is only accepted while every ball is in custody and is
// budgeted against game.safeWindow() so control is always handed back before any ball is loose.

import * as THREE from '../../vendor/three.module.min.js';
import { toWorld } from './scene.js';
import { clamp, easeInOutCubic, easeOutCubic, lerp, smoothstep } from '../engine/geometry.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const SHOWS = {
  ramp: { inDur: 0.3, outDur: 0.5, ts: 0.24, maxHold: 1.6 },
  lock: { inDur: 0.45, outDur: 0.6, ts: 0.12, hold: 1.5 },
  mission: { inDur: 0.45, outDur: 0.6, ts: 0.12, hold: 1.6 },
  multiball: { inDur: 0.5, outDur: 0.7, ts: 0.1, hold: 2.3 },
  wizard: { inDur: 0.5, outDur: 0.7, ts: 0.08, hold: 2.7 },
  super: { inDur: 0.45, outDur: 0.6, ts: 0.1, hold: 1.8 },
};

export class Director {
  constructor(camera) {
    this.camera = camera;
    this.enabled = true;
    this.show = null;
    this.hitstop = 0;
    this.trauma = 0;
    this.flash = 0;
    this.flashColor = new THREE.Color(1, 1, 1);
    this.aberration = 0;
    this.follow = 0.0;
    this.followV = 0;
    this.mode = 'attract';
    this.attractT = 0;
    this.pos = V(0, 900, 900);
    this.look = V(0, 0, 0);
    this.fov = 40;
    this.full = null;
    this.zoom = null;
    this.caption = null;
    this.blendOut = 0;
    this.lastSafe = true;
  }

  setEnabled(on) {
    this.enabled = !!on;
  }

  resize(w, h) {
    this.aspect = w / h;
    this.cssW = w;
    this.cssH = h;
    const pitchDeg = lerp(66, 50, clamp((this.aspect - 0.55) / 1.1, 0, 1));
    this.fovBase = this.aspect < 1 ? 42 : 36;
    const full = this.fit(pitchDeg, -95, 1080, 175);
    this.full = full;
    // LEVEL UP: the whole three-board grid, pitched a little flatter for depth
    // (portrait screens look nearly straight down and crop the backboard to keep the boards big)
    this.wide = this.aspect < 0.9
      ? this.fit(82, -60, 990, 40, 0.0, -404, 940)
      : this.fit(pitchDeg - 6, -95, 1080, 175, 0.02, -400, 936);
    // BROADSIDE: main table plus the enemy deck beyond it; THE SUMMIT: the three-tier mountain
    const portrait = this.aspect < 0.9;
    this.wides = {
      wings: this.wide,
      broadside: portrait ? this.fit(72, -60, 1720, 60, 0.0, -12, 542) : this.fit(Math.max(64, pitchDeg + 12), -95, 1720, 160, 0.02, -12, 542),
      summit: portrait ? this.fit(72, -60, 1600, 60, 0.0, 0, 536) : this.fit(Math.max(62, pitchDeg + 10), -80, 1640, 200, 0.02, -20, 556),
    };
    this.needZoom = h < 560 || (w < 600 && this.aspect < 0.8);
    if (this.needZoom) {
      const span = this.aspect < 1 ? 700 : 560;
      this.zoomLow = this.fit(pitchDeg - 4, -95, span, 30, 0.04);
      this.zoomHigh = this.fit(pitchDeg - 4, 1060 - span + 60, 1080, 175, 0.04);
    }
  }

  /** Solve camera distance/target so the table slice [y0..y1] fits the viewport. */
  fit(pitchDeg, y0, y1, topHeight, margin = 0.03, x0 = -12, x1 = 542) {
    const cam = new THREE.PerspectiveCamera(this.fovBase, this.aspect, 10, 20000);
    const pitch = (pitchDeg * Math.PI) / 180;
    const dir = V(0, Math.sin(pitch), Math.cos(pitch));
    const pts = [];
    for (const y of [y0, (y0 + y1) / 2, y1]) {
      for (const x of [x0, x1]) pts.push(toWorld(x, y, y === y1 ? topHeight : 40));
    }
    let target = toWorld((x0 + x1) / 2, (y0 + y1) / 2, 0);
    let dist = 1600;
    const p = V();
    for (let it = 0; it < 40; it += 1) {
      cam.position.copy(target).addScaledVector(dir, dist);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (const q of pts) {
        p.copy(q).project(cam);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      }
      const ext = Math.max((maxX - minX) / 2, (maxY - minY) / 2) / (1 - margin);
      dist *= lerp(1, ext, 0.6);
      // centre vertically by sliding the target along z
      const cy = (minY + maxY) / 2;
      target.z -= cy * dist * 0.25;
    }
    cam.position.copy(target).addScaledVector(dir, dist);
    return { pos: cam.position.clone(), look: target.clone(), fov: this.fovBase };
  }

  mainPose(game, dt) {
    if (!this.needZoom) return this.full;
    // follow the lowest free ball (most urgent), keeping flippers visible when it's low
    let y = 0;
    const balls = game.world.balls;
    if (balls.length) {
      y = Math.min(...balls.map((b) => (b.mode === 'held' ? 700 : b.y)));
    }
    const target = clamp((y - 330) / 450, 0, 1);
    // critically-damped spring
    const k = 7;
    const a = k * k * (target - this.follow) - 2 * k * this.followV;
    this.followV += a * dt;
    this.follow = clamp(this.follow + this.followV * dt, 0, 1);
    const u = smoothstep(this.follow);
    return {
      pos: this.zoomLow.pos.clone().lerp(this.zoomHigh.pos, u),
      look: this.zoomLow.look.clone().lerp(this.zoomHigh.look, u),
      fov: this.fovBase,
    };
  }

  attractPose(dt) {
    this.attractT += dt;
    const t = this.attractT;
    const ang = Math.sin(t * 0.13) * 0.65;
    const r = 1250, h = 560 + Math.sin(t * 0.21) * 120;
    return { pos: V(Math.sin(ang) * r, h, Math.cos(ang) * r * 0.8 + 120), look: V(0, 20, -40), fov: this.fovBase + 2 };
  }

  addTrauma(k) {
    this.trauma = Math.min(1, this.trauma + k);
  }

  onEvent(e, game) {
    switch (e.type) {
      case 'hitstop':
        this.hitstop = Math.max(this.hitstop, e.dur);
        this.flash = Math.max(this.flash, 0.18);
        this.aberration = Math.max(this.aberration, 0.012);
        this.addTrauma(0.25);
        break;
      case 'bumper':
        this.addTrauma(0.06);
        break;
      case 'sling':
        this.addTrauma(0.04);
        break;
      case 'nudge':
        this.addTrauma(0.35);
        break;
      case 'tilt':
        this.addTrauma(0.8);
        this.flash = 0.4;
        this.flashColor.set(1, 0.2, 0.2);
        break;
      case 'kickback':
        this.addTrauma(0.3);
        break;
      case 'jackpot':
      case 'superJackpot':
      case 'missionComplete':
        this.addTrauma(0.35);
        this.flash = Math.max(this.flash, 0.35);
        this.flashColor.set(1, 0.95, 0.8);
        break;
      case 'drainLost':
        if (e.remaining === 0) this.addTrauma(0.2);
        break;
      case 'ballSaved':
        if (!e.quiet) this.flash = Math.max(this.flash, 0.15);
        break;
      case 'levelUp':
        if (e.phase === 'build') {
          this.show = null;
          this.hitstop = 0.18;
          this.flash = 0.8;
          this.flashColor.set(0.7, 0.95, 1);
          this.aberration = 0.03;
          this.addTrauma(0.6);
          this.lu = { startPos: this.pos.clone(), startLook: this.look.clone(), startFov: this.fov, landed: false, orbit: Math.random() < 0.5 ? -1 : 1 };
        } else if (e.phase === 'collapse') {
          this.lu = { ...(this.lu || {}), fromPos: this.pos.clone(), fromLook: this.look.clone(), fromFov: this.fov };
          this.flash = 0.4;
          this.addTrauma(0.3);
        } else if (e.phase === 'done') {
          this.lu = null;
          this.flash = 0.5;
          this.flashColor.set(1, 0.95, 0.85);
          this.addTrauma(0.45);
        }
        break;
      case 'wingBank':
        this.addTrauma(0.2);
        break;
      case 'cannon':
      case 'enemyCannon':
        this.addTrauma(0.22);
        break;
      case 'shipSunk':
      case 'summit':
        this.addTrauma(0.4);
        this.flash = Math.max(this.flash, 0.25);
        this.flashColor.set(1, 0.9, 0.6);
        break;
      default:
        break;
    }
    void game;
  }

  /** Pull pending show requests from the game and accept/decline them. */
  pollShows(game) {
    while (game.shows.length) {
      const s = game.shows.shift();
      const spec = SHOWS[s.kind];
      const win = game.safeWindow();
      let ok = this.enabled && spec && !this.show && !game.levelUp && game.custodySafe();
      if (ok && s.kind === 'ramp') ok = win > 0.42;
      else if (ok) ok = win > 1.2;
      if (!ok) {
        game.resolveShow(s.id, false);
        if (s.major) {
          // still give big moments some punch without taking the camera
          this.hitstop = Math.max(this.hitstop, 0.08);
          this.flash = Math.max(this.flash, 0.3);
          this.addTrauma(0.3);
        }
        continue;
      }
      this.show = { ...s, spec, phase: 'in', t: 0, holdT: 0, startPos: this.pos.clone(), startLook: this.look.clone(), startFov: this.fov, orbit: Math.random() < 0.5 ? -1 : 1 };
      if (s.kind !== 'ramp') {
        this.hitstop = Math.max(this.hitstop, 0.14);
        this.flash = 0.55;
        this.flashColor.set(1, 0.95, 0.85);
        this.aberration = 0.02;
        this.addTrauma(0.45);
      }
      this.caption = { title: s.title, sub: s.sub, kind: s.kind, t: 0 };
    }
  }

  showPose(game, show, dt) {
    const w = game.world;
    if (show.kind === 'ramp') {
      const b = w.balls.find((x) => x.id === show.ballId);
      if (!b) return null;
      const bp = toWorld(b.x, b.y, b.z + 13.5);
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const fwd = V(b.vx / sp, 0, -b.vy / sp);
      const side = V(-fwd.z, 0, fwd.x).multiplyScalar(show.orbit);
      const pos = bp.clone().addScaledVector(fwd, -150).addScaledVector(side, 95).add(V(0, 85, 0));
      const look = bp.clone().addScaledVector(fwd, 70);
      if (!show.smoothPos) { show.smoothPos = pos.clone(); show.smoothLook = look.clone(); }
      const k = 1 - Math.exp(-dt * 9);
      show.smoothPos.lerp(pos, k);
      show.smoothLook.lerp(look, k);
      return { pos: show.smoothPos.clone(), look: show.smoothLook.clone(), fov: 50 };
    }
    // vault family
    const anchor = toWorld(250, 690, 0);
    const u = clamp(show.holdT / (show.spec.hold || 2), 0, 1);
    const big = show.kind === 'multiball' || show.kind === 'wizard';
    const ang = show.orbit * (-0.55 + u * (big ? 1.2 : 0.8));
    const r = big ? lerp(230, 420, easeInOutCubic(u)) : lerp(240, 200, u);
    const h = big ? lerp(70, 300, easeInOutCubic(u)) : lerp(90, 70, u);
    const pos = anchor.clone().add(V(Math.sin(ang) * r, h, Math.cos(ang) * r));
    const look = anchor.clone().add(V(0, big ? lerp(55, 20, u) : 58, -8));
    return { pos, look, fov: big ? lerp(46, 52, u) : 44 };
  }

  /** Camera choreography for LEVEL UP. The table is frozen in build/collapse, so anything goes. */
  levelUpPose(game, dt) {
    const lu = game.levelUp;
    const S = this.lu || (this.lu = { startPos: this.pos.clone(), startLook: this.look.clone(), startFov: this.fov, orbit: 1 });
    const kind = lu.kind || 'wings';
    const wide = (this.wides && this.wides[kind]) || this.wide;
    const centre = { wings: [268, 470], broadside: [265, 820], summit: [268, 780] }[kind];
    const orbitPose = (amt) => {
      // swing the wide pose around the expanded machine's centre for a 3D reveal
      const c = toWorld(centre[0], centre[1], 0);
      const off = wide.pos.clone().sub(c);
      off.applyAxisAngle(V(0, 1, 0), amt);
      return { pos: c.clone().add(off), look: wide.look.clone(), fov: wide.fov };
    };
    if (lu.phase === 'build') {
      const u = clamp(lu.t / lu.dur, 0, 1);
      let close;
      if (kind === 'broadside') {
        // low over the top of the table, looking out to sea as she surfaces
        close = { pos: toWorld(265 + S.orbit * 90, 700, 200), look: toWorld(265, 1380, 60), fov: 50 };
      } else if (kind === 'summit') {
        // low three-quarter view from the front as the table sinks and the mountain rises
        close = { pos: toWorld(265 + S.orbit * 320, -300, 260), look: toWorld(265, 520, 40), fov: 50 };
      } else {
        const anchor = toWorld(250, 690, 0);
        close = { pos: anchor.clone().add(V(S.orbit * 120, 150, 230)), look: anchor.clone().add(V(0, 50, 0)), fov: 46 };
      }
      const land = { wings: [0.47], broadside: [0.3], summit: [0.46, 0.57, 0.68] }[kind];
      let pose;
      let letterbox;
      if (u < 0.16) {
        const k = easeOutCubic(u / 0.16);
        pose = blendPose({ pos: S.startPos, look: S.startLook, fov: S.startFov }, close, k);
        letterbox = k;
      } else {
        const k = easeInOutCubic(clamp((u - 0.2) / 0.62, 0, 1));
        const swing = orbitPose(S.orbit * 0.55 * (1 - k));
        const lift = { pos: swing.pos.clone().add(V(0, 260 * (1 - k) * k * 4, 0)), look: swing.look, fov: swing.fov };
        pose = blendPose(close, lift, k);
        letterbox = 1 - smoothstep(clamp((u - 0.8) / 0.2, 0, 1));
      }
      S.landN = S.landN || 0;
      if (S.landN < land.length && u > land[S.landN]) {
        S.landN += 1;
        this.addTrauma(kind === 'summit' ? 0.45 : 0.7);
        this.flash = Math.max(this.flash, 0.3);
        this.flashColor.set(0.6, 0.9, 1);
      }
      if (!S.armed && u > 0.8) {
        S.armed = true;
        this.addTrauma(0.35);
      }
      return { pose, letterbox, caption: { title: game.theme.wizard, sub: lu.style ? lu.style.tagline : '', kind: 'levelup', t: lu.t } };
    }
    if (lu.phase === 'bonus') {
      const b = Math.sin(lu.t * 0.35) * 0.02;
      const p = orbitPose(b);
      return { pose: p, letterbox: 0, caption: null };
    }
    // collapse: hold wide while the wings fold, then settle back onto the main table
    const u = clamp(lu.t / lu.dur, 0, 1);
    const k = easeInOutCubic(clamp((u - 0.35) / 0.65, 0, 1));
    const from = { pos: S.fromPos || wide.pos, look: S.fromLook || wide.look, fov: S.fromFov || wide.fov };
    return { pose: blendPose(from, this.full, k), letterbox: 0.6 * Math.sin(u * Math.PI), caption: null };
  }

  update(realDt, game) {
    const dt = Math.min(realDt, 0.05);
    let timeScale = 1;
    let letterbox = 0;

    if (game.levelUp && game.phase === 'play') {
      this.show = null;
      const r = this.levelUpPose(game, dt);
      if (game.levelUp.phase === 'bonus') {
        const k = 1 - Math.exp(-dt * 5);
        this.pos.lerp(r.pose.pos, k);
        this.look.lerp(r.pose.look, k);
        this.fov = lerp(this.fov, r.pose.fov, k);
      } else {
        this.pos.copy(r.pose.pos);
        this.look.copy(r.pose.look);
        this.fov = r.pose.fov;
      }
      letterbox = r.letterbox;
      this.caption = r.caption;
    } else if (this.tutorial && this.full) {
      // bonus tutorial: hold the whole table square-on so the pointers line up
      this.show = null;
      const k = 1 - Math.exp(-dt * 3);
      this.pos.lerp(this.full.pos, k);
      this.look.lerp(this.full.look, k);
      this.fov = lerp(this.fov, this.full.fov, k);
    } else if (game.phase === 'attract' || game.phase === 'gameover') {
      this.show = null;
      const a = this.attractPose(dt);
      const k = 1 - Math.exp(-dt * 1.6);
      this.pos.lerp(a.pos, k);
      this.look.lerp(a.look, k);
      this.fov = lerp(this.fov, a.fov, k);
    } else {
      this.attractT = 0;
      if (this.caption && this.caption.kind === 'levelup') this.caption = null;
      this.pollShows(game);
      const main = this.mainPose(game, dt);
      let pose = main;
      const S = this.show;
      if (S) {
        const spec = S.spec;
        const safe = game.custodySafe();
        const win = game.safeWindow();
        const target = this.showPose(game, S, dt) || main;
        S.t += dt;
        if (S.phase === 'in') {
          if (this.hitstop <= 0) S.inT = (S.inT || 0) + dt;
          const u = easeOutCubic((S.inT || 0) / spec.inDur);
          pose = blendPose({ pos: S.startPos, look: S.startLook, fov: S.startFov }, target, u);
          timeScale = lerp(1, spec.ts, u);
          letterbox = u;
          if (u >= 1) S.phase = 'hold';
        } else if (S.phase === 'hold') {
          S.holdT += dt;
          pose = target;
          timeScale = spec.ts;
          letterbox = 1;
          // budget: sim time needed to blend out ≈ outDur * average timescale (+ margin)
          const outBudget = spec.outDur * (spec.ts + 1) * 0.5 + 0.12;
          const timeUp = S.kind === 'ramp' ? S.holdT > spec.maxHold : S.holdT > spec.hold;
          if (!safe || win < outBudget || timeUp) {
            S.phase = 'out';
            S.outT = 0;
            S.fromPos = this.pos.clone();
            S.fromLook = this.look.clone();
            S.fromFov = this.fov;
            S.fast = !safe;
          }
        }
        if (S.phase === 'out') {
          S.outT += dt;
          const dur = S.fast ? 0.15 : spec.outDur;
          const u = easeInOutCubic(S.outT / dur);
          pose = blendPose({ pos: S.fromPos, look: S.fromLook, fov: S.fromFov }, main, u);
          timeScale = lerp(spec.ts, 1, u);
          letterbox = 1 - u;
          if (u >= 1) {
            game.resolveShow(S.id, true);
            this.show = null;
            this.caption = null;
          }
        }
        if (this.caption) this.caption.t += dt;
        this.pos.copy(pose.pos);
        this.look.copy(pose.look);
        this.fov = pose.fov;
      } else {
        const k = 1 - Math.exp(-dt * 6);
        this.pos.lerp(pose.pos, k);
        this.look.lerp(pose.look, k);
        this.fov = lerp(this.fov, pose.fov, k);
      }
    }

    // hit-stop freezes the sim briefly for impact
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      timeScale = 0;
    }

    // camera shake from trauma
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    const sh = this.trauma * this.trauma;
    const t = performance.now() / 1000;
    const shake = V(Math.sin(t * 61) * 7, Math.sin(t * 53 + 1) * 5, Math.sin(t * 47 + 2) * 4).multiplyScalar(sh);
    const cam = this.camera;
    cam.position.copy(this.pos).add(shake);
    cam.lookAt(this.look.clone().addScaledVector(shake, 0.4));
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }

    this.flash = Math.max(0, this.flash - dt * 2.4);
    this.aberration = Math.max(0, this.aberration - dt * 0.05);
    return { timeScale, letterbox, flash: this.flash, flashColor: this.flashColor, aberration: this.aberration + sh * 0.006, caption: this.caption };
  }

  reset() {
    this.show = null;
    this.caption = null;
    this.hitstop = 0;
  }
}

function blendPose(a, b, u) {
  return { pos: a.pos.clone().lerp(b.pos, u), look: a.look.clone().lerp(b.look, u), fov: lerp(a.fov, b.fov, u) };
}
