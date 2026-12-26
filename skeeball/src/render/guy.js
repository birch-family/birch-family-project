// The bowler, whichever character that is. A jointed figure posed every frame from the game's state: the charge drives the
// wind-up directly, so what his arm is doing is always how hard the roll will be.
//
// He is modelled facing away from the camera (toward -z), in millimetres, with the floor at y = 0.
// A pose is a flat list of numbers so blending two poses is one loop and allocates nothing.

import * as THREE from '../../../pinball/vendor/three.module.min.js';
import { clamp, smoothstep, easeOutCubic } from '../../../pinball/src/engine/geometry.js';
import { RULES } from '../engine/game.js';
import { Tube, Bag, Trail, skinLimb, fixedTube, buildHead, buildCap, buildHand, buildShoe } from './body.js';
import { paintTop, paintCape } from './art.js';

// The skeleton is the same for everyone, then each character scales it (see characters.js).
const LEG = 372, UPPER = 262, FORE = 246, SHOULDER = 170, CHEST = 428;
const SOLE = 39; // the ankle joint sits this far above the ground, less the sole

// outlines: [mm along the limb, half-width, half-depth]. Arms are measured from inside the shoulder.
const ARM0 = 76; // from there to the shoulder joint
const WRIST = ARM0 + UPPER + FORE;
const SHOULDERS = [[0, 46, 52], [24, 57, 60], [50, 64, 64], [78, 66, 65]];
const SLEEVES = {
  short: [...SHOULDERS, [108, 64, 62], [142, 63, 61], [176, 65, 63], [208, 68, 66]],
  long: [...SHOULDERS, [120, 63, 62], [180, 60, 60], [250, 57, 58], [300, 56, 57], [340, 57, 58], [390, 58, 58], [450, 57, 57], [510, 55, 55], [545, 47, 47], [556, 38, 38]],
  wide: [...SHOULDERS, [120, 66, 66], [180, 66, 70], [250, 66, 76], [300, 68, 82], [340, 71, 88], [390, 75, 96], [440, 80, 105], [480, 84, 112]],
};
const CUFFS = {
  short: [[190, 66, 64], [191, 69, 67], [209, 71, 69], [210, 66, 64]],
  long: [[538, 38, 38], [540, 43, 43], [562, 43, 42], [WRIST - 2, 41, 40], [WRIST, 32, 32]],
  wide: [[452, 80, 105], [453, 84, 109], [482, 87, 115], [483, 82, 110]],
};
const ARM = [[150, 48], [196, 49], [236, 48], [276, 44], [312, 40], [ARM0 + UPPER, 38], [364, 41], [396, 44], [430, 42], [474, 36], [520, 30], [560, 26, 25], [WRIST - 12, 25, 24]];
const WRAP = Array.from({ length: 13 }, (_, i) => { const u = i / 12, r = 47 - 15 * u + (i % 2 ? 2.6 : 0); return [392 + 176 * u, r, r]; });
const LEGS = [[0, 84, 92], [56, 88, 94], [120, 85, 89], [200, 77, 80], [280, 69, 72], [330, 65, 68], [LEG, 63, 67], [416, 63, 67], [480, 63, 66], [560, 60, 62], [640, 58, 60], [694, 59, 62], [712, 61, 66]];
const TURNUP = [[676, 60, 63], [677, 64, 67], [716, 66, 70], [717, 58, 60]];
const BOOT = [[560, 58, 60], [561, 68, 72], [588, 70, 74], [590, 62, 66], [640, 58, 62], [700, 54, 62], [728, 52, 64]];
// the top, worn loose: [height above the hips, half-width, half-depth, forward]
const SHIRT = [[-44, 190, 142, 0], [-10, 183, 134, 0], [40, 166, 120, 2], [100, 150, 110, 3], [165, 149, 108, 2], [230, 155, 110, 0], [295, 164, 114, -2], [350, 169, 113, -3], [392, 166, 106, -2], [424, 150, 94, 0], [448, 122, 80, 3], [466, 92, 68, 4], [480, 70, 60, 4]];
const SASH = [[60, 150, 108, 2], [61, 164, 121, 2], [88, 163, 121, 3], [116, 161, 119, 3], [117, 148, 106, 3]];
const HIPS = [[46, 142, 102], [10, 150, 110], [-28, 150, 112], [-62, 132, 104], [-88, 90, 84], [-104, 40, 44], [-108, 0, 0]];
const LANE_TOP = 430 + 62; // how high his knuckles ride over the lane, from the floor
const LANE_EDGE = 360; // how far in front of him the lane begins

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
  windHigh: pose({ hipY: 598, hipZ: 40, lean: 0.86, twist: -0.55, roll: 0.04, rArm: -2.35, rElbow: 0.12, rOut: 0.2, lArm: 1.25, lElbow: 0.35, lOut: 0.5, nod: -0.5, lFoot: 165, rFoot: -260 }),
  release: pose({ hipY: 560, hipZ: 90, lean: 0.92, twist: 0.12, rArm: 0.22, rElbow: 0.04, rOut: -0.06, lArm: -0.5, lElbow: 0.5, lOut: 0.6, nod: -0.55, lFoot: 165, rFoot: -300 }),
  follow: pose({ hipY: 625, hipZ: 110, lean: 0.62, twist: 0.45, roll: -0.05, rArm: 1.62, rElbow: 0.55, rOut: 0.02, lArm: -0.75, lElbow: 0.5, lOut: 0.5, nod: -0.3, lFoot: 165, rFoot: -300 }),
  watch: pose({ hipY: 725, hipZ: 10, lean: 0.2, rArm: 0.85, rElbow: 2.0, rOut: 0.5, lArm: 0.85, lElbow: 2.0, lOut: 0.5, nod: -0.02, lFoot: 90, rFoot: -80 }),
  pump: pose({ hipY: 690, lean: 0.12, twist: 0.25, rArm: 1.7, rElbow: 1.75, rOut: 0.3, lArm: 0.2, lElbow: 1.5, lOut: 0.35, nod: -0.05, lFoot: 90, rFoot: -80, turn: 0.5 }),
  cheer: pose({ hipY: 735, lean: -0.08, rArm: 2.85, rElbow: 0.15, rOut: 0.42, lArm: 2.85, lElbow: 0.15, lOut: 0.42, nod: -0.2, lFoot: 20, rFoot: -20, turn: Math.PI }),
  slump: pose({ hipY: 690, lean: 0.42, rArm: 0.35, rElbow: 0.15, rOut: 0.05, lArm: 0.35, lElbow: 0.15, lOut: 0.05, nod: 0.65, lFoot: 30, rFoot: -30, turn: 0.25 }),
  show: pose({ hipY: 740, lean: -0.02, roll: 0.05, twist: 0.12, rArm: 0.42, rElbow: 1.75, rOut: 0.3, lArm: 0.25, lElbow: 0.5, lOut: 0.5, nod: -0.04, lFoot: 46, rFoot: -30, turn: Math.PI - 0.32 }),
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
  /** who: an entry from characters.js. texture(canvas): makes a texture the renderer's way. */
  constructor(who, theme, texture) {
    this.who = who;
    this.group = new THREE.Group();
    this.group.scale.setScalar(who.size);
    this.chest = 420 * who.body;
    this.leg = LEG * who.legs;
    this.upper = UPPER * who.arms;
    this.fore = FORE * who.arms;
    this.time = 0;
    this.cur = POSES.idle.slice();
    this.goal = POSES.idle.slice();
    this.hand = new THREE.Vector3(); // where the ball sits in his hand (world)
    this.basis = new THREE.Matrix4();
    this.hipX = new THREE.Vector3();
    this.chestX = new THREE.Vector3();
    this.inv = new THREE.Matrix4();
    this.cheerT = 0;
    this.keepOff = this.keepOff.bind(this);
    this.v = Array.from({ length: 16 }, () => new THREE.Vector3());
    this.wind = 0;
    this.build(who, theme, texture);
  }

  build(who, theme, texture) {
    const G = this.group;
    const mat = (color, roughness, extra) => new THREE.MeshStandardMaterial({ color, roughness, envMapIntensity: 0.5, ...extra });
    const both = { side: THREE.DoubleSide };
    const painted = mat(0xffffff, 0.62, { vertexColors: true, ...both });
    const cloth = (c) => mat(c, 0.82, both);
    const scaled = (shape, k, len = 1) => shape.map((r) => [r[0] * len, r[1] * k, (r[2] ?? r[1]) * k, r[3] || 0]);
    const tube = (shape, segs, m, round) => {
      const t = new Tube(shape.length, segs, { round });
      const mesh = new THREE.Mesh(t.geo, m);
      mesh.frustumCulled = false; // its rings move, so a stored size would be wrong
      G.add(mesh);
      return { t, shape };
    };
    const W = who.wide, B = who.body, A = who.arms;
    const armLen = (shape) => shape.map((r) => [r[0] <= ARM0 ? r[0] : ARM0 + (r[0] - ARM0) * A, r[1], r[2] ?? r[1]]);
    const tall = (shape) => shape.map((r) => [r[0] * (r[0] > 0 ? B : 1), r[1], r[2], r[3]]);
    // jackets that wrap over have a skirt below the sash
    const top = who.collar === 'wrap' ? [[-108, 214, 172, -4], [-44, 192, 150, -2], [-10, 178, 134, 0], ...SHIRT.slice(2)] : SHIRT;
    this.shirt = tube(scaled(tall(top), W), 36, mat(0xffffff, 0.82, { map: texture(paintTop(who)), ...both }), 2.35);
    this.sash = who.sash ? tube(scaled(tall(SASH), W), 32, cloth(who.sash), 2.35) : null;
    const jeans = mat(who.pants, 0.9);
    this.hips = tube(scaled(HIPS, W), 26, jeans, 2.2);
    this.neck = tube([0, 1, 2, 3, 4], 18, mat(who.skin, 0.58));

    // fixed to the chest: collar, hood or scarf
    this.torso = new THREE.Group();
    const c = new Bag(), ring = (y, a, b, z, x = 0) => [x, y, z, a * W, b * W];
    if (who.collar === 'open') c.add(fixedTube([ring(486, 58, 52, 4), ring(494, 63, 57, 5), ring(486, 76, 68, 6), ring(466, 95, 80, 8), ring(460, 97, 82, 8), ring(462, 88, 74, 6)], 30, 2.1), who.trim);
    else if (who.collar === 'wrap') c.add(fixedTube([ring(478, 62, 56, 4), ring(492, 70, 62, 6), ring(488, 82, 72, 8), ring(462, 100, 82, 8), ring(456, 98, 78, 6)], 30, 2.1), who.trim);
    else {
      // a fat roll of cloth round the neck
      const roll = [], hood = who.collar === 'hood';
      for (let i = 0; i <= 28; i += 1) {
        const a = (i / 28) * Math.PI * 2, back = 0.5 + 0.5 * Math.cos(a);
        roll.push([Math.sin(a) * 88 * W, 474 + (hood ? 10 * back : 6 * Math.sin(a * 5)), Math.cos(a) * 80 * W + 6, hood ? 21 + 13 * back : 27 + 2.5 * Math.sin(a * 7), hood ? 17 + 9 * back : 24]);
      }
      c.add(fixedTube(roll, 14, 2, new THREE.Vector3(0, 1, 0)), hood ? who.main : who.scarf);
      if (hood) {
        // its hood is up (see HAIR.hooded), so here there are just the two drawstrings
        for (const x of [-1, 1]) {
          c.add(fixedTube([[x * 30 * W, 462, -92 * W, 5], [x * 33 * W, 425, -110 * W, 5], [x * 36 * W, 380, -120 * W, 5], [x * 36 * W, 338 + x * 9, -122 * W, 5], [x * 36 * W, 337 + x * 9, -122 * W, 0]], 8), who.trim);
          c.add(new THREE.SphereGeometry(1, 10, 8), who.accent, { at: [x * 36 * W, 334 + x * 9, -122 * W], scale: [8, 13, 8] });
        }
      }
      else { // the knot's two ends, down his chest
        c.add(new THREE.SphereGeometry(1, 14, 10), who.scarf, { at: [34 * W, 456, -92 * W], scale: [24, 21, 18] });
        for (const [x, l] of [[52, 128], [22, 96]]) c.add(fixedTube([[34 * W, 452, -96 * W, 13, 8], [x * W, 452 - l * 0.4, -116 * W, 20, 7], [x * W, 452 - l, -120 * W, 24, 5], [x * W, 451 - l, -120 * W, 0, 0]], 10, 2.6), who.scarf);
      }
    }
    const neckline = c.mesh(painted);
    neckline.position.y = 480 * (B - 1); // everything above was drawn for a full-length back
    this.torso.add(neckline);
    G.add(this.torso);

    this.head = new THREE.Group();
    this.head.scale.setScalar(who.head);
    const { bag, lids } = buildHead(who);
    this.lids = lids.mesh(painted);
    this.lids.visible = false;
    this.head.add(bag.mesh(painted), this.lids);
    if (who.cap) {
      const cap = buildCap(who.cap).mesh(mat(0xffffff, 0.78, { vertexColors: true, ...both }));
      cap.position.set(0, 14, 0);
      cap.rotation.x = 0.08; // tipped up a little at the front
      this.head.add(cap);
    }
    G.add(this.head);

    // hair and capes that swing
    this.trails = [];
    if (who.style === 'ponytail') {
      const shape = [[17, 16], [38, 32], [52, 42], [58, 45], [58, 43], [54, 39], [47, 33], [39, 27], [29, 19], [17, 11], [0, 0]];
      const trail = new Trail(shape, 700, { stiff: 0.004 });
      const col = new Float32Array(trail.tube.pos.length), a = new THREE.Color(who.hair), b = new THREE.Color(who.hairTip), k = new THREE.Color();
      const row = trail.tube.segs + 1;
      for (let i = 0; i < shape.length; i += 1) for (let j = 0; j < row; j += 1) k.copy(a).lerp(b, smoothstep((i / (shape.length - 1) - 0.25) / 0.7)).multiplyScalar(j % 2 ? 1.12 : 0.84).toArray(col, (i * row + j) * 3);
      trail.tube.geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const tie = new Bag().add(new THREE.TorusGeometry(17, 8, 10, 20), who.accent, { at: [0, 100, 52], turn: [Math.PI / 2 - 0.62, 0, 0] });
      this.head.add(tie.mesh(painted));
      this.trails.push({ trail, on: this.head, at: new THREE.Vector3(0, 104, 55), out: new THREE.Vector3(0, 0.55, 0.84), radius: 112 * who.head });
      const mesh = new THREE.Mesh(trail.tube.geo, mat(0xffffff, 0.5, { vertexColors: true }));
      mesh.frustumCulled = false;
      G.add(mesh);
    }
    if (who.cape) {
      const shape = Array.from({ length: 10 }, (_, i) => { const u = i / 9; return [(118 + 70 * u) * W, 9 - 4 * u]; });
      const trail = new Trail(shape, 600 * B, { stiff: 0.05, round: 3.2, segs: 28 });
      this.trails.push({ trail, on: this.torso, at: new THREE.Vector3(0, 452 * B, 92 * W), out: new THREE.Vector3(0, -0.94, 0.34), radius: 0 });
      const mesh = new THREE.Mesh(trail.tube.geo, mat(0xffffff, 0.85, { map: texture(paintCape(who)), ...both }));
      mesh.frustumCulled = false;
      G.add(mesh);
    }

    const line = (n) => Array.from({ length: n }, () => new THREE.Vector3());
    const sleeve = SLEEVES[who.sleeve], slim = 0.9 + 0.1 * W;
    this.arms = [-1, 1].map((side) => {
      const hand = new THREE.Group();
      hand.scale.setScalar(1.08);
      hand.add(buildHand(side, who.skin, side > 0 ? 1.55 : 1.15, who.gloves || who.skin).mesh(painted));
      G.add(hand);
      return {
        side, P: line(4), hand,
        skins: [
          tube(armLen(ARM), 16, mat(who.skin, 0.58)),
          tube(scaled(armLen(sleeve), slim), 20, cloth(who.sleeveColor || who.main)),
          tube(scaled(armLen(CUFFS[who.sleeve]), slim), 20, cloth(who.cuff || who.trim)),
          ...(who.wraps ? [tube(armLen(WRAP), 16, cloth(who.wraps))] : []),
        ],
      };
    });
    const long = who.legs, wideLeg = who.baggy || 1, girth = 0.45 + 0.55 * W;
    this.legs = [-1, 1].map((side) => {
      const foot = new THREE.Group();
      foot.add(buildShoe(who.shoe, SOLE).mesh(painted));
      G.add(foot);
      const shape = LEGS.map(([d, a, b]) => { const k = 1 + (wideLeg - 1) * Math.min(1, d / 150) * (d > 560 ? 0.6 : 1) - (who.boots && d > 520 ? 0.17 : 0); return [d * long, a * k * girth, b * k * girth]; });
      return {
        side, P: line(3), foot,
        skins: [tube(shape, 20, jeans), ...(who.turnup ? [tube(scaled(TURNUP, 1, long), 20, cloth(who.turnup))] : []), ...(who.boots ? [tube(scaled(BOOT, 1.02, long), 20, cloth(who.boots))] : [])],
      };
    });
  }

  reset() { this.cur.set(POSES.idle); }

  /** Choose the pose for this moment, then blend toward it. `ballX`: where the ball is (mm), or null. */
  update(dt, game, ballX, breeze = 0) {
    this.time += dt;
    this.wind = breeze;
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
        mixPose(g, g, POSES.release, u * u * (2 - u)); // whips down, then slows to the speed the ball leaves at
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
      case 'attract': // showing himself off while you choose
        g.set(POSES.show);
        g[I.hipY] += Math.sin(t * 2.2) * 6;
        g[I.roll] += Math.sin(t * 1.1) * 0.03;
        g[I.look] = Math.sin(t * 0.7) * 0.22;
        g[I.rElbow] += Math.sin(t * 2.2) * 0.08;
        if (this.cheerT > 0) { // just picked
          this.cheerT -= dt;
          g[I.rArm] = 2.8; g[I.rElbow] = 0.3; g[I.hop] = Math.abs(Math.sin(this.cheerT * 9)) * 60;
        }
        rate = 9;
        break;
      default: // aim: shifting his weight, sizing up the shot
        g.set(POSES.idle);
        g[I.hipY] += Math.sin(t * 2.1) * 7;
        g[I.roll] = Math.sin(t * 1.05) * 0.025;
        g[I.look] = -game.angle * 2;
        g[I.twist] = -game.angle * 1.6;
        rate = 8;
    }
    const k = 1 - Math.exp(-rate * dt);
    for (let i = 0; i < c.length; i += 1) c[i] += (g[i] - c[i]) * k;
    this.blinkT = (this.blinkT ?? 2) - dt;
    if (this.blinkT < -0.11) this.blinkT = 1.4 + ((t * 7919) % 3.2);
    this.lids.visible = this.blinkT < 0;
    this.solve(dt);
  }

  /** Just been picked: a jump for joy. */
  hello() { this.cheerT = 0.75; }

  /** Bend a shirt or sash round his spine: a curve from hips that only tip part way to a chest that tips all of it. */
  wrap(part) {
    const [at, up0, up1, sideA, sideB, dir, , , , low, high, , tmp] = this.v;
    const { t, shape } = part, reach = low.distanceTo(high);
    for (let i = 0; i < shape.length; i += 1) {
      const [y, a, b, z] = shape[i];
      const u = y / this.chest, e = clamp(u, 0, 1), k = e * e * (3 - 2 * e);
      if (u <= 0) at.copy(low).addScaledVector(up0, y);
      else if (u >= 1) at.copy(high).addScaledVector(up1, y - this.chest);
      else {
        const u2 = u * u, u3 = u2 * u;
        at.copy(low).multiplyScalar(2 * u3 - 3 * u2 + 1).addScaledVector(up0, (u3 - 2 * u2 + u) * reach)
          .addScaledVector(high, 3 * u2 - 2 * u3).addScaledVector(up1, (u3 - u2) * reach);
      }
      dir.copy(up0).lerp(up1, k).normalize();
      sideA.copy(this.hipX).lerp(tmp.copy(this.chestX), k);
      sideA.addScaledVector(dir, -sideA.dot(dir)).normalize();
      sideB.crossVectors(dir, sideA); // points forward
      t.ring(i, at.addScaledVector(sideB, -z), sideA, sideB, a, b);
    }
    t.finish();
  }

  /** Keep a swinging point outside his back and his head. */
  keepOff(p) {
    const [, , , , , , , , , , , , , , q] = this.v;
    q.copy(p).applyMatrix4(this.inv);
    if (q.y < 500 * this.who.body && q.y > -260) {
      const half = 150 * this.who.wide, back = (122 + (q.y < 40 ? 14 : 0)) * this.who.wide * Math.sqrt(Math.max(0, 1 - Math.min(1, (q.x * q.x) / (half * half * 1.6)))) + 12;
      if (q.z < back) { q.z = back; p.copy(q).applyMatrix4(this.torso.matrix); }
    }
    if (this.headR) {
      q.subVectors(p, this.head.position);
      const d = q.length();
      if (d < this.headR) p.addScaledVector(q, (this.headR - d) / (d || 1));
    }
  }

  solve(dt = 0) {
    const c = this.cur;
    const [at, up0, up1, sideA, sideB, dir, bend, palm, across, low, high, hip] = this.v;
    this.group.rotation.y = c[I.turn];

    // chest: everything above the waist hangs off this
    const T = this.torso;
    const who = this.who;
    T.position.set(0, c[I.hipY] * who.legs + c[I.hop], -c[I.hipZ]);
    T.rotation.set(-c[I.lean], c[I.twist], c[I.roll], 'YXZ');
    T.updateMatrix();
    const tm = T.matrix.elements;
    const tip = c[I.lean] * 0.3, turn = c[I.twist] * 0.3;
    up0.set(0, Math.cos(tip), -Math.sin(tip));
    up1.set(tm[4], tm[5], tm[6]);
    low.copy(T.position);
    high.set(0, this.chest, 0).applyMatrix4(T.matrix);
    this.hipX.set(Math.cos(turn), 0, -Math.sin(turn));
    this.chestX.set(tm[0], tm[1], tm[2]);
    this.wrap(this.shirt);
    if (this.sash) this.wrap(this.sash);
    sideA.copy(this.hipX);
    dir.copy(up0).negate();
    sideB.crossVectors(dir, sideA);
    const H = this.hips;
    for (let i = 0; i < H.shape.length; i += 1) H.t.ring(i, at.copy(low).addScaledVector(up0, H.shape[i][0]), sideA, sideB, H.shape[i][1], H.shape[i][2]);
    H.t.finish();

    // head, balanced on the neck
    this.head.position.set(0, 468 * who.body + 96 * who.head, -10).applyMatrix4(T.matrix);
    this.head.rotation.set(-c[I.lean] * 0.35 - c[I.nod], c[I.twist] * 0.35 + c[I.look], c[I.roll] * 0.6, 'YXZ');
    this.head.updateMatrix();
    low.set(0, 440 * who.body, 6).applyMatrix4(T.matrix);
    high.set(0, -60, 14).applyMatrix4(this.head.matrix);
    sideA.set(tm[0], tm[1], tm[2]);
    dir.subVectors(high, low).normalize();
    sideA.addScaledVector(dir, -sideA.dot(dir)).normalize();
    sideB.crossVectors(dir, sideA);
    for (let i = 0; i < 5; i += 1) this.neck.t.ring(i, at.lerpVectors(low, high, i / 4), sideA, sideB, 54 - i * 2, 50 - i * 1.5);
    this.neck.t.finish();

    for (const a of this.arms) {
      const right = a.side > 0;
      const [inner, shoulder, elbow, wrist] = a.P;
      const pitch = c[right ? I.rArm : I.lArm], bendA = c[right ? I.rElbow : I.lElbow], out = c[right ? I.rOut : I.lOut] + 0.06;
      const sh = SHOULDER * this.who.wide;
      inner.set(a.side * (sh - ARM0), CHEST * who.body + 4, 0).applyMatrix4(T.matrix);
      shoulder.set(a.side * sh, CHEST * who.body - 6, 0).applyMatrix4(T.matrix);
      dir.set(a.side * Math.sin(out), -Math.cos(pitch) * Math.cos(out), -Math.sin(pitch) * Math.cos(out));
      elbow.copy(shoulder).addScaledVector(dir, this.upper);
      const p2 = pitch + bendA, o2 = out * 0.25 - (bendA > 1 ? 0.3 : 0.3 * Math.max(0, bendA)); // bent arms tuck in front of him
      dir.set(a.side * Math.sin(o2), -Math.cos(p2) * Math.cos(o2), -Math.sin(p2) * Math.cos(o2));
      wrist.copy(elbow).addScaledVector(dir, this.fore);
      if (right) this.clearLane(shoulder, elbow, wrist, dir);
      for (const k of a.skins) skinLimb(k.t, a.P, ARM_BEND, k.shape, up1);
      a.hand.position.copy(wrist);
      // palm forward when the arm hangs, whichever way it has swung since
      // (on the backswing the wrist rolls over, so the ball rides on his palm where you can see it)
      across.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
      across.applyAxisAngle(dir, right ? clamp(-pitch / 1.6, 0, 1) * 2.5 : 1.1); // the empty hand hangs palm in
      this.basis.makeBasis(across, dir, palm.crossVectors(across, dir));
      a.hand.quaternion.setFromRotationMatrix(this.basis);
      if (right) this.hand.copy(wrist).addScaledVector(dir, 72).addScaledVector(palm, 46);
    }

    const leg = this.leg;
    for (const l of this.legs) {
      const [top, knee, ankle] = l.P;
      top.set(l.side * 80 * this.who.wide, -10, 0).applyMatrix4(tmp2.makeRotationY(turn)).add(T.position);
      hip.copy(top);
      const fz = -c[l.side > 0 ? I.rFoot : I.lFoot];
      // the back foot comes up on its toes when he reaches forward
      const heel = Math.max(0, fz - 120) * 0.28;
      ankle.set(l.side * 100, 62 + heel + c[I.hop], fz);
      dir.subVectors(ankle, hip);
      const d = Math.min(dir.length(), 2 * leg - 2);
      dir.normalize();
      const along = d / 2;
      const off = Math.sqrt(Math.max(0, leg * leg - along * along));
      bend.set(l.side * 0.16, 0, -1).addScaledVector(dir, dir.z - l.side * 0.16 * dir.x).normalize(); // knees bend forward
      knee.copy(hip).addScaledVector(dir, along).addScaledVector(bend, off);
      for (const k of l.skins) skinLimb(k.t, l.P, LEG_BEND, k.shape, SIDE);
      l.foot.position.copy(ankle).setY(ankle.y - 62 + SOLE);
      l.foot.rotation.set(-heel * 0.006, -l.side * 0.12, 0);
    }
    this.group.updateMatrix();
    this.hand.applyMatrix4(this.group.matrix);

    if (!this.trails.length) return;
    this.inv.copy(T.matrix).invert();
    const facing = Math.cos(c[I.turn]); // the breeze blows across the lane, whichever way he has turned
    for (const k of this.trails) {
      this.headR = k.radius;
      k.on.updateMatrix();
      at.copy(k.at).applyMatrix4(k.on.matrix);
      dir.copy(k.out).transformDirection(k.on.matrix);
      sideA.set(1, 0, 0).transformDirection(k.on.matrix);
      k.trail.update(dt, at, dir, sideA, this.wind * facing, this.keepOff);
    }
  }

  /** Reaching out over the lane, his hand skims the boards instead of going through them: raise the wrist, bend the elbow to suit. */
  clearLane(shoulder, elbow, wrist, dir) {
    const S = this.who.size, up = this.upper, fore = this.fore, ahead = smoothstep((-wrist.z * S - LANE_EDGE + 600) / 600); // starts well back, so it's a scoop and not a hop
    const low = (LANE_TOP / S) * ahead;
    if (wrist.y >= low || ahead <= 0) return;
    wrist.y = low;
    dir.subVectors(wrist, shoulder);
    const d = Math.min(dir.length(), up + fore - 1);
    dir.normalize();
    wrist.copy(shoulder).addScaledVector(dir, d);
    const u = (up * up - fore * fore + d * d) / (2 * d), off = Math.sqrt(Math.max(0, up * up - u * u));
    const out = this.v[13].set(0.55, 0.2, 1); // elbow goes back and out
    out.addScaledVector(dir, -out.dot(dir)).normalize();
    elbow.copy(shoulder).addScaledVector(dir, u).addScaledVector(out, off);
    dir.subVectors(wrist, elbow).normalize();
  }
}

const ARM_BEND = [0, 52, 62, 0], LEG_BEND = [0, 78, 0];
const SIDE = new THREE.Vector3(1, 0, 0);
const tmp2 = new THREE.Matrix4();
