// The bowler. A jointed figure posed every frame from the game's state: the charge drives the
// wind-up directly, so what his arm is doing is always how hard the roll will be.
//
// He is modelled facing away from the camera (toward -z), in millimetres, with the floor at y = 0.
// A pose is a flat list of numbers so blending two poses is one loop and allocates nothing.

import * as THREE from '../../../pinball/vendor/three.module.min.js';
import { clamp, smoothstep, easeOutCubic } from '../../../pinball/src/engine/geometry.js';
import { RULES } from '../engine/game.js';

const UP = new THREE.Vector3(0, 1, 0);
const THIGH = 372, SHIN = 372, UPPER = 262, FORE = 246, SHOULDER = 188, CHEST = 430;

const KEYS = [
  'hipY', 'hipZ', // pelvis height, and how far forward it is
  'lean', 'twist', 'roll', // torso: forward, right shoulder back when negative, sideways
  'rArm', 'rElbow', 'rOut', // 0 hangs down, + swings forward and up, - swings back and up
  'lArm', 'lElbow', 'lOut',
  'nod', 'look',
  'lFoot', 'rFoot', // forward (+) or back (-)
  'hop', // both feet off the ground
  'turn', // whole body: 0 faces the machine, π faces the camera
];
const pose = (o) => Float32Array.from(KEYS, (k) => o[k] || 0);
const I = Object.fromEntries(KEYS.map((k, i) => [k, i]));

const POSES = {
  idle: pose({ hipY: 742, lean: 0.1, rArm: 0.5, rElbow: 1.5, rOut: 0.1, lArm: 0.55, lElbow: 1.35, lOut: 0.02, nod: 0.12, lFoot: 40, rFoot: -30 }),
  windLow: pose({ hipY: 715, hipZ: 20, lean: 0.34, twist: -0.05, rArm: 0.1, rElbow: 0.35, rOut: 0.05, lArm: 0.5, lElbow: 0.7, lOut: 0.25, nod: 0.1, lFoot: 130, rFoot: -110 }),
  windHigh: pose({ hipY: 598, hipZ: 40, lean: 0.86, twist: -0.55, roll: 0.04, rArm: -2.35, rElbow: 0.12, rOut: 0.2, lArm: 1.25, lElbow: 0.35, lOut: 0.5, nod: -0.5, lFoot: 230, rFoot: -260 }),
  release: pose({ hipY: 560, hipZ: 90, lean: 0.92, twist: 0.12, rArm: 0.22, rElbow: 0.04, rOut: -0.06, lArm: -0.5, lElbow: 0.5, lOut: 0.6, nod: -0.55, lFoot: 235, rFoot: -300 }),
  follow: pose({ hipY: 625, hipZ: 110, lean: 0.62, twist: 0.45, roll: -0.05, rArm: 1.62, rElbow: 0.55, rOut: 0.02, lArm: -0.75, lElbow: 0.5, lOut: 0.5, nod: -0.3, lFoot: 235, rFoot: -280 }),
  watch: pose({ hipY: 725, hipZ: 10, lean: 0.2, rArm: 0.85, rElbow: 2.0, rOut: 0.5, lArm: 0.85, lElbow: 2.0, lOut: 0.5, nod: -0.02, lFoot: 90, rFoot: -80 }),
  pump: pose({ hipY: 690, lean: 0.12, twist: 0.25, rArm: 1.7, rElbow: 1.75, rOut: 0.3, lArm: 0.2, lElbow: 1.5, lOut: 0.35, nod: -0.05, lFoot: 90, rFoot: -80, turn: 0.5 }),
  cheer: pose({ hipY: 735, lean: -0.08, rArm: 2.85, rElbow: 0.15, rOut: 0.42, lArm: 2.85, lElbow: 0.15, lOut: 0.42, nod: -0.2, lFoot: 20, rFoot: -20, turn: Math.PI }),
  slump: pose({ hipY: 690, lean: 0.42, rArm: 0.35, rElbow: 0.15, rOut: 0.05, lArm: 0.35, lElbow: 0.15, lOut: 0.05, nod: 0.65, lFoot: 30, rFoot: -30, turn: 0.25 }),
  shrug: pose({ hipY: 730, lean: 0.05, rArm: 0.35, rElbow: 1.5, rOut: 0.75, lArm: 0.35, lElbow: 1.5, lOut: 0.75, nod: 0.05, look: 0.3, lFoot: 40, rFoot: -30, turn: 0.5 }),
};

function mixPose(out, a, b, t) {
  for (let i = 0; i < out.length; i += 1) out[i] = a[i] + (b[i] - a[i]) * t;
}

/** Which way he reacts to the ball he just rolled. */
export function reactionTo(last) {
  if (!last || last.back) return 'shrug';
  if (last.points === 100 || last.total >= 100) return 'cheer';
  if (last.points >= 40 || last.hot) return 'pump';
  if (last.points === 0) return 'slump';
  return 'watch';
}

export class Guy {
  constructor(theme, shirtTexture) {
    this.group = new THREE.Group();
    this.time = 0;
    this.cur = POSES.idle.slice();
    this.goal = POSES.idle.slice();
    this.hand = new THREE.Vector3(); // where the ball sits in his hand (world)
    this.basis = new THREE.Matrix4();
    this.v = Array.from({ length: 12 }, () => new THREE.Vector3());
    this.build(theme, shirtTexture);
  }

  build(theme, shirtTexture) {
    const C = theme.colors;
    const mat = (color, roughness = 0.75, extra) => new THREE.MeshStandardMaterial({ color, roughness, envMapIntensity: 0.6, ...extra });
    const M = {
      skin: mat(0xd99a6c, 0.6), shirt: mat(C.secondary, 0.8), cream: mat(C.cream, 0.8), jeans: mat(0x2f4a7d, 0.9),
      hair: mat(0x3b2216, 0.85), cap: mat(C.accent, 0.7), shoe: mat(0xf5efe4, 0.55), sole: mat(0xc8443c, 0.6), white: mat(0xffffff, 0.35), dark: mat(0x1c1420, 0.4), mouth: mat(0x7a2330, 0.6),
    };
    const add = (parent, geo, m, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    const G = this.group;
    const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 6, 14);
    const sphere = (r, a = 24, b = 18) => new THREE.SphereGeometry(r, a, b);

    // torso
    const T = (this.torso = new THREE.Group());
    G.add(T);
    const outline = [[146, 74], [160, 100], [167, 150], [169, 215], [167, 290], [160, 355], [143, 410], [112, 450], [66, 476], [1, 484]];
    const trunk = add(T, new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), 36), M.shirt);
    trunk.scale.set(1.06, 1, 0.8);
    add(T, sphere(150, 32, 24), M.shirt, 0, 178, -28).scale.set(1.08, 0.86, 0.84); // a bit of a belly
    const hips = add(T, sphere(158), M.jeans, 0, 32, 0);
    hips.scale.set(1.04, 0.72, 0.86);
    const belt = add(T, new THREE.CylinderGeometry(163, 163, 26, 28, 1, true), M.dark, 0, 82, 0);
    belt.scale.set(1.03, 1, 0.85);
    const collar = add(T, new THREE.TorusGeometry(74, 17, 8, 24), M.cream, 0, 474, 0);
    collar.rotation.x = Math.PI / 2;
    // lettering across his back, bent around the shirt
    const back = add(T, new THREE.CylinderGeometry(177, 184, 235, 28, 1, true, -0.85, 1.7), new THREE.MeshStandardMaterial({ map: shirtTexture, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0, 268, 0);
    back.scale.set(1, 1, 0.775);

    // head: faces -z like the rest of him, cap on backwards so the peak points at the camera
    const H = (this.head = new THREE.Group());
    G.add(H);
    add(H, capsule(50, 60), M.skin, 0, -110, 6);
    add(H, sphere(128, 28, 22), M.skin).scale.set(0.95, 1.06, 0.98);
    const hair = add(H, new THREE.SphereGeometry(131, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), M.hair, 0, -2, 6);
    hair.rotation.x = 0.42;
    const cap = add(H, new THREE.SphereGeometry(145, 32, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), M.cap, 0, 12, 3);
    cap.rotation.x = 0.1;
    const peak = add(H, new THREE.CylinderGeometry(92, 92, 10, 24, 1, false, -Math.PI / 2, Math.PI), M.cap, 0, 48, 104);
    peak.rotation.x = 0.28;
    add(H, sphere(13, 10, 8), M.cream, 0, 156, 0);
    for (const s of [-1, 1]) {
      add(H, sphere(28, 12, 10), M.skin, s * 122, -8, 6).scale.set(0.5, 1, 0.8);
      add(H, sphere(25, 14, 12), M.white, s * 44, 18, -106).scale.set(1, 1.2, 0.6);
      add(H, sphere(12, 12, 10), M.dark, s * 41, 16, -120);
      const brow = add(H, capsule(7, 38), M.hair, s * 46, 58, -110);
      brow.rotation.z = Math.PI / 2 + s * 0.16;
      const tash = add(H, capsule(15, 40), M.hair, s * 28, -40, -122);
      tash.rotation.z = Math.PI / 2 - s * 0.34;
    }
    add(H, sphere(27, 14, 12), M.skin, 0, -12, -130);
    add(H, sphere(30, 14, 10), M.mouth, 0, -70, -100).scale.set(1.2, 0.55, 0.6);

    // limbs: each one is a capsule that gets stretched between two joints
    const limb = (r, len, m) => {
      const mesh = new THREE.Mesh(capsule(r, len), m);
      G.add(mesh);
      return mesh;
    };
    this.arms = [-1, 1].map((side) => {
      const hand = new THREE.Group();
      // +y runs out along the fingers and +z is the palm side, so an underhand grip cups the ball
      add(hand, sphere(50, 18, 14), M.skin, 0, 16, -14).scale.set(1, 1.05, 0.72);
      for (const f of [-1, 0, 1]) {
        const finger = add(hand, capsule(17, 40), M.skin, f * 31, 76 - Math.abs(f) * 9, 0);
        finger.rotation.set(0.5, 0, -f * 0.2);
      }
      const thumb = add(hand, capsule(17, 34), M.skin, side * 52, 24, 12);
      thumb.rotation.set(0.35, 0, -side * 0.75);
      G.add(hand);
      const sleeve = limb(66, 92, M.shirt);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(69, 71, 20, 18), M.cream);
      G.add(cuff);
      return { side, upper: limb(46, UPPER - 10, M.skin), sleeve, cuff, fore: limb(39, FORE - 40, M.skin), hand };
    });
    this.legs = [-1, 1].map((side) => {
      const foot = new THREE.Group();
      const shoe = add(foot, capsule(50, 110), M.shoe, 0, 14, -38);
      shoe.rotation.x = Math.PI / 2;
      shoe.scale.set(1, 1, 0.86);
      add(foot, new THREE.BoxGeometry(96, 18, 210), M.sole, 0, -30, -38);
      G.add(foot);
      return { side, thigh: limb(80, THIGH - 60, M.jeans), shin: limb(62, SHIN - 40, M.jeans), foot };
    });
  }

  reset() { this.cur.set(POSES.idle); }

  /** Choose the pose for this moment, then blend toward it. `ballX`: where the ball is (mm), or null. */
  update(dt, game, ballX) {
    this.time += dt;
    const t = this.time, g = this.goal, c = this.cur;
    const wind = smoothstep(0.12 + game.power * 0.88);
    let rate = 9;
    switch (game.phase) {
      case 'charge':
        mixPose(g, POSES.windLow, POSES.windHigh, wind);
        if (game.tired) {
          g[I.rArm] += Math.sin(t * 47) * 0.07;
          g[I.roll] += Math.sin(t * 39) * 0.02;
        }
        rate = 16;
        break;
      case 'swing': {
        // the whole swing is timed so his hand is on the lane exactly when the ball leaves it
        const u = clamp(game.phaseT / RULES.SWING, 0, 1);
        mixPose(g, POSES.windLow, POSES.windHigh, wind);
        mixPose(g, g, POSES.release, u * u);
        rate = 60;
        break;
      }
      case 'roll':
        if (game.phaseT < 0.3) {
          mixPose(g, POSES.release, POSES.follow, easeOutCubic(game.phaseT / 0.24));
          rate = 40;
        } else {
          g.set(POSES.watch);
          // leaning to steer a ball that is long gone
          if (ballX !== null) {
            const lean = clamp(ballX / 300, -1, 1);
            g[I.roll] = -lean * 0.22;
            g[I.look] = -lean * 0.25;
          }
          rate = 6;
        }
        break;
      case 'result': {
        const kind = reactionTo(game.last);
        g.set(POSES[kind]);
        if (kind === 'cheer') g[I.hop] = Math.abs(Math.sin(t * 8.5)) * 95;
        else if (kind === 'pump') g[I.rElbow] += Math.sin(t * 17) * 0.35;
        rate = 8;
        break;
      }
      case 'gameover':
        g.set(POSES.cheer);
        g[I.hop] = Math.max(0, Math.sin(t * 6)) * 55;
        g[I.rArm] += Math.sin(t * 6) * 0.2;
        g[I.lArm] -= Math.sin(t * 6) * 0.2;
        rate = 5;
        break;
      default: // aim, attract: shifting his weight, sizing up the shot
        g.set(POSES.idle);
        g[I.hipY] += Math.sin(t * 2.1) * 7;
        g[I.roll] = Math.sin(t * 1.05) * 0.025;
        g[I.look] = game.phase === 'attract' ? Math.sin(t * 0.6) * 0.5 : -game.angle * 2;
        g[I.twist] = -game.angle * 1.6;
        rate = 8;
    }
    const k = 1 - Math.exp(-rate * dt);
    for (let i = 0; i < c.length; i += 1) c[i] += (g[i] - c[i]) * k;
    this.solve();
  }

  /** Stretch a limb mesh from a to b. */
  between(mesh, a, b, along = 0.5) {
    const d = this.v[9].subVectors(b, a);
    mesh.position.copy(a).addScaledVector(d, along);
    mesh.quaternion.setFromUnitVectors(UP, d.normalize());
  }

  solve() {
    const c = this.cur;
    const [shoulder, elbow, hand, hip, knee, ankle, dir, bend, , , palm, across] = this.v;
    this.group.rotation.y = c[I.turn];

    const T = this.torso;
    T.position.set(0, c[I.hipY] + c[I.hop], -c[I.hipZ]);
    T.rotation.set(-c[I.lean], c[I.twist], c[I.roll], 'YXZ');
    T.updateMatrix();
    this.head.position.set(0, 628, -8).applyMatrix4(T.matrix);
    this.head.rotation.set(-c[I.lean] * 0.35 - c[I.nod], c[I.twist] * 0.35 + c[I.look], c[I.roll] * 0.6, 'YXZ');

    for (const a of this.arms) {
      const right = a.side > 0;
      const pitch = c[right ? I.rArm : I.lArm], bendA = c[right ? I.rElbow : I.lElbow], out = c[right ? I.rOut : I.lOut];
      shoulder.set(a.side * SHOULDER, CHEST, 0).applyMatrix4(T.matrix);
      dir.set(a.side * Math.sin(out), -Math.cos(pitch) * Math.cos(out), -Math.sin(pitch) * Math.cos(out));
      elbow.copy(shoulder).addScaledVector(dir, UPPER);
      this.between(a.upper, shoulder, elbow);
      this.between(a.sleeve, shoulder, elbow, 0.26);
      a.cuff.position.copy(shoulder).addScaledVector(dir, 140);
      a.cuff.quaternion.copy(a.sleeve.quaternion);
      const p2 = pitch + bendA, o2 = out * 0.25 - (bendA > 1 ? 0.3 : 0); // bent arms tuck in front of him
      dir.set(a.side * Math.sin(o2), -Math.cos(p2) * Math.cos(o2), -Math.sin(p2) * Math.cos(o2));
      hand.copy(elbow).addScaledVector(dir, FORE);
      this.between(a.fore, elbow, hand);
      a.hand.position.copy(hand);
      // palm forward when the arm hangs, whichever way it has swung since
      // (on the backswing the wrist rolls over, so the ball rides on his palm where you can see it)
      across.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
      if (right) across.applyAxisAngle(dir, clamp(-pitch / 1.6, 0, 1) * 2.5);
      this.basis.makeBasis(across, dir, palm.crossVectors(across, dir));
      a.hand.quaternion.setFromRotationMatrix(this.basis);
      if (right) {
        this.hand.copy(hand).addScaledVector(dir, 46).addScaledVector(palm, 34);
      }
    }

    for (const l of this.legs) {
      hip.set(l.side * 84, 6, 0).applyMatrix4(T.matrix);
      const fz = -c[l.side > 0 ? I.rFoot : I.lFoot];
      // the back foot comes up on its toes when he reaches forward
      const heel = Math.max(0, fz - 120) * 0.28;
      ankle.set(l.side * 112, 62 + heel + c[I.hop], fz);
      dir.subVectors(ankle, hip);
      const d = Math.min(dir.length(), THIGH + SHIN - 2);
      dir.normalize();
      const along = (THIGH * THIGH - SHIN * SHIN + d * d) / (2 * d);
      const off = Math.sqrt(Math.max(0, THIGH * THIGH - along * along));
      bend.set(l.side * 0.16, 0, -1).addScaledVector(dir, dir.z - l.side * 0.16 * dir.x).normalize(); // knees bend forward
      knee.copy(hip).addScaledVector(dir, along).addScaledVector(bend, off);
      this.between(l.thigh, hip, knee);
      this.between(l.shin, knee, ankle);
      l.foot.position.copy(ankle).setY(ankle.y - 23);
      l.foot.rotation.set(-heel * 0.006, -l.side * 0.12, 0);
    }
    this.group.updateMatrix();
    this.hand.applyMatrix4(this.group.matrix);
  }
}
