// Builds and animates the boardwalk: the alley, its lights, the bowler and the ball.
// World mapping: alley (x, y, z) mm → three (x, z, -y). The bowler's floor is FLOOR below the lane.

import * as THREE from '../../../pinball/vendor/three.module.min.js';
import { Sparks, makeEnvironment } from '../../../pinball/src/render/scene.js';
import { radialTexture } from '../../../pinball/src/render/art.js';
import { DMD } from '../../../pinball/src/ui/dmd.js';
import { clamp } from '../../../pinball/src/engine/geometry.js';
import {
  BALL_R, LANE, RAMP, LIP, BOARD, CUPS, FENCES, GUARDS, DRAINS, WALL_R, WALL_H, HOOD_H, BACKSTOP_Y,
  HOLES, GATE, BONUS, BONUS_BACKSTOP_Y, laneProfile, fencePoints, boardToAlley, alleyToBoard,
} from '../engine/alley.js';
import { RULES, ringOf } from '../engine/game.js';
import { PHYS, releaseSpeed, spinPull } from '../engine/physics.js';
import { Guy } from './guy.js';
import {
  paintLane, paintBoard, paintNumber, paintPlanks, paintSky, paintSign, paintFront, paintBadge, paintNet, paintStripes, paintBonus, paintBonusText,
} from './art.js';

export const FLOOR = 430;
export const GUY_X = -196, GUY_Z = 400;
const GUIDE_N = 13;
const BULBS_PER_RAIL = 22;
const DEEP = 95; // how far a sunk ball drops below the board before it disappears
const HAND_OFF = 0.26; // seconds the ball takes to ease from his fingers onto its own path
const STREAMER_N = 10;
const PATH_N = 60, PATH_Y0 = 90, PATH_Y1 = LANE.len - 100; // how finely the aim guide follows the ball's path

export const toWorld = (x, y, z = 0, out = new THREE.Vector3()) => out.set(x, z, -y);
const hdr = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

/** The machine's scoreboard: pinball's dot-matrix display, drawn onto a texture. */
class Scoreboard extends DMD {
  constructor(color) {
    super(document.createElement('canvas'));
    this.setColor(color);
    this.canvas.width = 960;
    this.canvas.height = 216;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
  }

  resize() {}

  draw() {
    super.draw();
    this.texture.needsUpdate = true;
  }
}

/** A wall standing on the board along [u, v] points, in board coordinates. */
function ribbon(pts, h, h0 = 0) {
  const n = pts.length;
  const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
  pts.forEach(([u, v], i) => {
    pos.set([u, v, h0, u, v, h], i * 6);
    uv.set([i / (n - 1), 0, i / (n - 1), 1], i * 4);
    if (i < n - 1) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const circlePts = (c, a0 = 0, a1 = Math.PI * 2, n = 40) => Array.from({ length: n + 1 }, (_, i) => {
  const a = a0 + ((a1 - a0) * i) / n;
  return [c.u + Math.cos(a) * c.r, c.v + Math.sin(a) * c.r];
});
const tube = (pts, h, r, closed = false, segs = 64) => new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3((closed ? pts.slice(0, -1) : pts).map(([u, v]) => new THREE.Vector3(u, v, h)), closed, 'centripetal'), segs, r, 8, closed,
);

export class AlleyView {
  constructor(renderer, theme, quality, who) {
    this.first = who;
    this.renderer = renderer;
    this.theme = theme;
    this.quality = quality;
    this.scene = new THREE.Scene();
    this.time = 0;
    this.v = new THREE.Vector3();
    this.v2 = new THREE.Vector3();
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.one = new THREE.Vector3(1, 1, 1);
    this.col = new THREE.Color();
    this.p = {};
    this.at = { x: 0, y: 0, z: BALL_R }; // where the ball is drawn: between its last two physics steps
    this.inHand = new THREE.Vector3(); // the last place it was drawn in his hand
    this.offHand = 1;
    this.sink = { u: 0, v: 0, h: 0, speed: 0, cu: 0, cv: 0 };
    this.pathX = new Float32Array(PATH_N + 1);
    this.pathA = new Float32Array(PATH_N + 1);
    this.pathEnd = 1;
    this.flashK = 0;
    this.party = 0;
    this.fireT = 0;
    this.build();
  }

  texture(cv, repeat) {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
    return t;
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      for (const m of [].concat(o.material || [])) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
      if (o.isInstancedMesh) o.dispose();
    });
    if (this.scene.environment) this.scene.environment.dispose();
  }

  build() {
    const S = this.scene, C = this.theme.colors;
    S.background = new THREE.Color(C.bg);
    S.fog = new THREE.Fog(0x54274f, 5200, 15000);
    S.environment = makeEnvironment(this.renderer, this.theme);
    S.add(new THREE.HemisphereLight(0xffc7a8, 0x3a2350, 1.15));
    const key = new THREE.DirectionalLight(0xffe2c0, 2.1);
    key.position.set(-900, 2400, 1500);
    const sun = new THREE.DirectionalLight(0xff8a5c, 1.1);
    sun.position.set(1500, 700, -4000);
    const fill = new THREE.DirectionalLight(0xffe6d2, 0.55); // from the player's side, so faces aren't lost in shadow
    fill.position.set(500, 250, 3000);
    S.add(key, sun, fill);
    this.flashLight = new THREE.PointLight(0xffffff, 0, 1500, 1.5);
    S.add(this.flashLight);

    const std = (color, roughness = 0.6, extra) => new THREE.MeshStandardMaterial({ color, roughness, envMapIntensity: 0.6, ...extra });
    this.mats = {
      cream: std(C.cream, 0.45), red: std(0xc8364f, 0.4), plum: std(0x4d1a3c, 0.5), teal: std(C.secondary, 0.45), dark: std(0x1a0c22, 0.6),
      chrome: std(0xffffff, 0.18, { metalness: 1, envMapIntensity: 1.1 }),
      wood: std(0x9c5527, 0.4),
    };
    this.machine = this.buildMachine();
    S.add(this.machine);
    this.buildNeighbours();
    this.buildTwists();
    this.buildDynamic();
    this.buildPier();

    this.guys = new Map(); // each bowler is built once, then kept
    this.setGuy(this.first);

    this.sparks = new Sparks(this.quality === 'low' ? 120 : 260);
    this.sparks.uniforms.uScale.value = 9000;
    S.add(this.sparks.points);
  }

  // ---------------------------------------------------------------- the machine (never moves)
  buildMachine() {
    const M = this.mats, G = new THREE.Group();
    const add = (geo, mat, x = 0, y = 0, z = 0, parent = G) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    const len = LANE.len - LANE.front;
    const hi = this.quality === 'high';

    // lane
    const laneTex = this.texture(paintLane(this.theme, hi ? 1024 : 512, hi ? 4096 : 2048));
    const lane = add(new THREE.PlaneGeometry(LANE.half * 2, len), new THREE.MeshStandardMaterial({ map: laneTex, roughness: 0.34, envMapIntensity: 0.55 }), 0, 0, -(LANE.len + LANE.front) / 2);
    lane.rotation.x = -Math.PI / 2;

    // the hop: the ramp profile swept across the lane
    const prof = laneProfile().slice(1);
    const pos = [], uv = [], idx = [];
    prof.forEach(([y, z], i) => {
      pos.push(-LANE.half, z, -y, LANE.half, z, -y);
      uv.push(0, i / prof.length, 1, i / prof.length);
      if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    });
    const hop = new THREE.BufferGeometry();
    hop.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    hop.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    hop.setIndex(idx);
    hop.computeVertexNormals();
    add(hop, new THREE.MeshStandardMaterial({ color: 0xb4622c, roughness: 0.32, envMapIntensity: 0.6, side: THREE.DoubleSide }));
    add(new THREE.BoxGeometry(LANE.half * 2, 7, 9), new THREE.MeshBasicMaterial({ color: hdr(this.theme.colors.accent, 1.5) }), 0, LIP.z + 2, -LIP.y);
    add(new THREE.BoxGeometry(LANE.half * 2, LIP.z + 60, 6), M.dark, 0, LIP.z / 2 - 32, -LIP.y - 6);

    // side rails, all the way to the board
    const railLen = LIP.y - LANE.front;
    const railTop = new THREE.MeshStandardMaterial({ color: 0xb9a68c, roughness: 0.7, envMapIntensity: 0.4 }); // it lies flat under the lights: true cream would glare
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(46, LANE.rail + FLOOR, railLen), M.plum, s * (LANE.half + 23), (LANE.rail - FLOOR) / 2, -(LIP.y + LANE.front) / 2);
      add(new THREE.BoxGeometry(56, 14, railLen + 10), railTop, s * (LANE.half + 23), LANE.rail + 5, -(LIP.y + LANE.front) / 2);
    }
    // front panel under the lane
    const front = add(new THREE.PlaneGeometry(LANE.half * 2 + 92, FLOOR), new THREE.MeshStandardMaterial({ map: this.texture(paintFront(this.theme)), roughness: 0.7 }), 0, -FLOOR / 2, -LANE.front + 2);
    void front;
    add(new THREE.BoxGeometry(LANE.half * 2 + 100, 22, 34), M.cream, 0, -8, -LANE.front - 6);
    // ball trough along the right-hand side
    add(new THREE.BoxGeometry(92, 16, 800), M.wood, 400, 0, -470);
    add(new THREE.BoxGeometry(12, 34, 800), M.cream, 446, 10, -470);
    for (const y of [70, 870]) add(new THREE.BoxGeometry(100, 40, 12), M.cream, 400, 12, -y);

    // target board: children of B use board coordinates (u, v, h) directly
    const B = (this.board = new THREE.Group());
    B.position.copy(toWorld(0, BOARD.y0, BOARD.z0));
    B.rotation.x = -(Math.PI / 2 - BOARD.tilt);
    G.add(B);
    // everything that slides on balls 7 and 8 hangs off `face`; the dark backing shows at its edges
    const F = (this.face = new THREE.Group());
    const backing = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.half * 2, BOARD.top + 60), M.dark);
    backing.position.set(0, BOARD.top / 2, -4);
    B.add(F, backing);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.half * 2, BOARD.top), new THREE.MeshStandardMaterial({ map: this.texture(paintBoard(this.theme, hi ? 1536 : 1024)), roughness: 0.55, envMapIntensity: 0.35 }));
    face.position.set(0, BOARD.top / 2, 0);
    F.add(face);

    this.rings = {};
    const badges = (this.badges = {});
    const badgeTex = this.texture(paintBadge(this.theme));
    const badge = (ring, u, v, h) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthWrite: false }));
      s.position.set(u, v, h);
      s.scale.setScalar(96);
      s.visible = false;
      F.add(s);
      (badges[ring] ||= []).push(s);
    };
    for (const c of CUPS) {
      const R = this.rings[c.points] || this.ringMats(c.points);
      if (!R.number.map) R.number.map = this.texture(paintNumber(String(c.points), this.theme.rings[c.points]));
      F.add(new THREE.Mesh(ribbon(circlePts(c), WALL_H), R.wall));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(c.r, WALL_R, 8, 48), R.rim);
      rim.position.set(c.u, c.v, WALL_H);
      F.add(rim);
      const num = new THREE.Mesh(new THREE.PlaneGeometry(c.r * 1.5, c.r * 1.5), R.number);
      num.position.set(c.u, c.v, 1);
      F.add(num);
      if (c.hood) {
        F.add(new THREE.Mesh(ribbon(circlePts(c, 0, Math.PI, 24), c.hood, WALL_H), R.wall));
        F.add(new THREE.Mesh(tube(circlePts(c, 0, Math.PI, 24), c.hood, WALL_R, false, 32), R.rim));
      }
      badge(ringOf(c.id), c.u, c.v, 190);
    }
    for (const f of FENCES) {
      const R = this.ringMats(f.points);
      F.add(new THREE.Mesh(ribbon(fencePoints(f), WALL_H), R.wall));
      F.add(new THREE.Mesh(tube(fencePoints(f), WALL_H, WALL_R, false, 90), R.rim));
    }
    badge('20', DRAINS[0].u, DRAINS[0].v, 150);
    for (const g of GUARDS) {
      F.add(new THREE.Mesh(ribbon(g, HOOD_H), this.rings[100].wall));
      F.add(new THREE.Mesh(tube(g, HOOD_H, WALL_R, false, 4), this.rings[100].rim));
    }

    // cage: painted cheeks beside the board, then net up to the header
    const cageTop = 1130;
    const cheek = new THREE.Shape();
    const p = this.p;
    boardToAlley(0, BOARD.top, 0, p);
    cheek.moveTo(LIP.y - 60, -FLOOR);
    cheek.lineTo(LIP.y - 60, LIP.z + 70);
    cheek.quadraticCurveTo(LIP.y + 80, LIP.z + 130, p.y - 60, p.z + 190);
    cheek.lineTo(BACKSTOP_Y + 20, p.z + 190);
    cheek.lineTo(BACKSTOP_Y + 20, -FLOOR);
    const cheekGeo = new THREE.ExtrudeGeometry(cheek, { depth: 34, bevelEnabled: false, curveSegments: 12 });
    cheekGeo.rotateY(Math.PI / 2); // drawn as (y, z), stands along the lane
    for (const s of [-1, 1]) add(cheekGeo, M.plum, s > 0 ? BOARD.half : -BOARD.half - 34, 0, 0);
    const netTex = this.texture(paintNet(), [14, 14]);
    const netMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: 0xb98d8d });
    const netH = cageTop - p.z;
    this.net = add(new THREE.PlaneGeometry(BOARD.half * 2, netH), netMat, 0, p.z + netH / 2, -BACKSTOP_Y - 6);
    const postGeo = new THREE.CylinderGeometry(13, 13, cageTop + FLOOR, 12);
    for (const s of [-1, 1]) for (const y of [LIP.y - 40, BACKSTOP_Y + 16]) add(postGeo, M.chrome, s * (BOARD.half + 34), (cageTop - FLOOR) / 2, -y);
    add(new THREE.BoxGeometry(BOARD.half * 2 + 90, 12, BACKSTOP_Y - LIP.y + 90), M.plum, 0, cageTop, -(LIP.y + BACKSTOP_Y) / 2);

    // header: sign above, scoreboard below, both tipped toward the player
    const H = (this.header = new THREE.Group());
    H.position.set(0, cageTop, -LIP.y + 46);
    H.rotation.x = 0.1;
    G.add(H);
    add(new THREE.BoxGeometry(850, 420, 70), M.plum, 0, 60, -40, H);
    add(new THREE.PlaneGeometry(800, 162), new THREE.MeshBasicMaterial({ map: this.texture(paintSign(this.theme)), color: new THREE.Color(1.05, 1.05, 1.05) }), 0, 166, -3, H);
    this.scoreboard = new Scoreboard(this.theme.colors.dmd);
    this.screen = add(new THREE.PlaneGeometry(772, 174), new THREE.MeshBasicMaterial({ map: this.scoreboard.texture, color: new THREE.Color(1.5, 1.5, 1.5) }), 0, -34, -3, H);
    return G;
  }

  ringMats(points) {
    const color = this.theme.rings[points];
    const wall = new THREE.MeshStandardMaterial({ color, roughness: 0.5, side: THREE.DoubleSide, emissive: new THREE.Color(color), emissiveIntensity: 0.12, envMapIntensity: 0.5 });
    const rim = new THREE.MeshBasicMaterial({ color: hdr(color, 1.25) });
    const number = new THREE.MeshBasicMaterial({ map: null, transparent: true, depthWrite: false });
    this.rings[points] = { wall, rim, number, base: new THREE.Color(color), pulse: 0 };
    return this.rings[points];
  }

  /** The things that make the later balls harder. Only the player's own machine has them. */
  buildTwists() {
    const C = this.theme.colors, M = this.mats;
    // the gate: a striped, padded bumper that rises through the lane
    const G = (this.gate = new THREE.Group());
    const n = 14, side = [], cap = new THREE.Shape();
    for (const s of [1, -1]) for (let i = 0; i <= n; i += 1) {
      const a = s * Math.PI / 2 - (Math.PI * i) / n;
      side.push([s * GATE.half + Math.cos(a) * GATE.r, Math.sin(a) * GATE.r]);
    }
    side.push(side[0]);
    side.forEach(([x, y], i) => (i ? cap.lineTo(x, y) : cap.moveTo(x, y)));
    const pos = [], uv = [], idx = [];
    let run = 0;
    side.forEach(([x, y], i) => {
      if (i) run += Math.hypot(x - side[i - 1][0], y - side[i - 1][1]);
      pos.push(x, 0, -y, x, GATE.h, -y);
      uv.push(run / 92, 0, run / 92 + 0.55, 1);
      if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    });
    const wall = new THREE.BufferGeometry();
    wall.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wall.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    wall.setIndex(idx);
    wall.computeVertexNormals();
    G.add(new THREE.Mesh(wall, new THREE.MeshStandardMaterial({ map: this.texture(paintStripes(this.theme), [1, 1]), roughness: 0.42, envMapIntensity: 0.6, side: THREE.DoubleSide })));
    const top = new THREE.Mesh(new THREE.ShapeGeometry(cap), M.cream);
    top.rotation.x = -Math.PI / 2;
    top.position.y = GATE.h;
    G.add(top);
    const gn = (this.gateN = 9);
    this.gateBulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(11, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), gn);
    for (let i = 0; i < gn; i += 1) {
      this.gateBulbs.setMatrixAt(i, this.m.makeTranslation(((i / (gn - 1)) * 2 - 1) * GATE.half, GATE.h + 6, 0));
      this.gateBulbs.setColorAt(i, this.col.set(C.gold));
    }
    G.add(this.gateBulbs);
    G.visible = false;
    this.gateK = 0;
    this.scene.add(G);

    // the bonus hole: a panel that swings up over the top of the board
    const B = (this.bonus = new THREE.Group());
    B.position.y = BOARD.top;
    const h = BONUS.top - BOARD.top;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.half * 2, h), new THREE.MeshStandardMaterial({ map: this.texture(paintBonus(this.theme)), roughness: 0.5, envMapIntensity: 0.4, side: THREE.DoubleSide }));
    panel.position.y = h / 2;
    B.add(panel);
    const R = this.ringMats(500);
    R.number.map = this.texture(paintNumber('500', this.theme.rings[500]));
    const cupAt = (this.bonusCup = new THREE.Group());
    cupAt.position.y = BONUS.v - BOARD.top;
    const at = { u: 0, v: 0, r: BONUS.r };
    const hole = new THREE.Mesh(new THREE.CircleGeometry(BONUS.r, 40), new THREE.MeshBasicMaterial({ color: 0x0a0412 }));
    hole.position.z = 0.8;
    const num = new THREE.Mesh(new THREE.PlaneGeometry(BONUS.r * 1.6, BONUS.r * 1.6), R.number);
    num.position.z = 1.6;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(BONUS.r, WALL_R, 8, 48), R.rim);
    rim.position.z = WALL_H;
    cupAt.add(hole, num, rim, new THREE.Mesh(ribbon(circlePts(at), WALL_H), R.wall),
      new THREE.Mesh(ribbon(circlePts(at, 0, Math.PI, 24), BONUS.hood, WALL_H), R.wall),
      new THREE.Mesh(tube(circlePts(at, 0, Math.PI, 24), BONUS.hood, WALL_R, false, 32), R.rim));
    B.add(cupAt);
    this.bonusText = new THREE.Mesh(new THREE.PlaneGeometry(330, 124), new THREE.MeshBasicMaterial({ map: this.texture(paintBonusText(this.theme)), transparent: true, depthWrite: false }));
    this.bonusText.position.set(0, h / 2, 2);
    B.add(this.bonusText);
    B.visible = false;
    this.bonusK = 0;
    this.board.add(B);

    // streamers on the cabinet's front posts, and paper bits in the air, show which way the breeze blows
    this.streamers = [];
    const mats = [C.accent, C.gold, C.secondary].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide, emissive: new THREE.Color(c), emissiveIntensity: 0.25 }));
    for (const s of [-1, 1]) for (let k = 0; k < 3; k += 1) {
      const g = new THREE.PlaneGeometry(1, 1, STREAMER_N, 1);
      g.attributes.position.setUsage(THREE.DynamicDrawUsage);
      const m = new THREE.Mesh(g, mats[k]);
      m.position.set(s * (BOARD.half + 34), 860 - k * 34, -(LIP.y - 62 - k * 9));
      m.frustumCulled = false;
      this.scene.add(m);
      this.streamers.push({ mesh: m, len: 270 - k * 45, phase: k * 1.7 + (s > 0 ? 0.9 : 0) });
    }
    this.windNow = 0;
    this.bits = new THREE.InstancedMesh(new THREE.PlaneGeometry(17, 11), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), 26);
    this.bits.frustumCulled = false;
    this.bitAt = Array.from({ length: 26 }, (_, i) => {
      const f = (k) => (Math.sin((i + 1) * k) * 43758.5) % 1;
      this.bits.setColorAt(i, this.col.set([C.accent, C.gold, C.secondary, C.cream][i % 4]));
      return { x: f(12.9) * 520, y: LIP.y + 60 + Math.abs(f(78.2)) * 620, z: 240 + Math.abs(f(39.4)) * 620, s: 0.7 + Math.abs(f(9.7)) * 0.6 };
    });
    this.scene.add(this.bits);
  }

  /** The same machine either side, dimmer, so it reads as a row of alleys. */
  buildNeighbours() {
    if (this.quality === 'low') return;
    // their rings and screens don't follow the player's game, so those get still copies
    const still = new Map([[this.screen.material, this.mats.dark]]);
    for (const R of Object.values(this.rings)) for (const m of [R.wall, R.rim, R.number]) still.set(m, m.clone());
    const row = this.quality === 'high' ? [-2, -1, 1, 2] : [-1, 1];
    for (const k of row) {
      const g = this.machine.clone(true); // shares geometry and everything else
      g.position.x = k * 1130;
      g.traverse((o) => {
        if (o.isSprite) o.visible = false;
        else if (still.has(o.material)) o.material = still.get(o.material);
      });
      this.scene.add(g);
    }
  }

  // ---------------------------------------------------------------- lights, ball, guide
  buildDynamic() {
    const S = this.scene, C = this.theme.colors;
    // rail bulbs double as the power meter
    const n = BULBS_PER_RAIL * 2;
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(13, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    for (let i = 0; i < n; i += 1) {
      const s = i % 2 ? 1 : -1, k = i >> 1;
      const y = 60 + (k / (BULBS_PER_RAIL - 1)) * (LANE.len - 40);
      this.bulbs.setMatrixAt(i, this.m.makeTranslation(s * (LANE.half + 23), LANE.rail + 18, -y));
      this.bulbs.setColorAt(i, this.col.set(C.gold));
    }
    S.add(this.bulbs);
    // bulbs chasing round the header
    const hn = (this.headN = 44);
    this.headBulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(11, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), hn);
    const W = 836, H = 404, per = 2 * (W + H);
    for (let i = 0; i < hn; i += 1) {
      let d = (i / hn) * per, x, y;
      if (d < W) { x = -W / 2 + d; y = H / 2; } else if ((d -= W) < H) { x = W / 2; y = H / 2 - d; } else if ((d -= H) < W) { x = W / 2 - d; y = -H / 2; } else { d -= W; x = -W / 2; y = -H / 2 + d; }
      this.headBulbs.setMatrixAt(i, this.m.makeTranslation(x, y + 60, 2));
      this.headBulbs.setColorAt(i, this.col.set(C.gold));
    }
    this.header.add(this.headBulbs);

    // aim guide: a run of chevrons on the lane
    const chev = new THREE.Shape();
    chev.moveTo(0, 34); chev.lineTo(27, -14); chev.lineTo(27, -36); chev.lineTo(0, 8); chev.lineTo(-27, -36); chev.lineTo(-27, -14);
    const cg = new THREE.ShapeGeometry(chev);
    cg.rotateX(-Math.PI / 2);
    this.guide = new THREE.InstancedMesh(cg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }), GUIDE_N);
    this.guide.frustumCulled = false;
    for (let i = 0; i < GUIDE_N; i += 1) this.guide.setColorAt(i, this.col.set(C.gold));
    S.add(this.guide);

    // ball: same polished finish as pinball's, but a solid red arcade ball
    this.ballMat = new THREE.MeshStandardMaterial({ map: this.texture(ballStripe(this.theme)), roughness: 0.22, metalness: 0.05, envMapIntensity: 1, emissive: new THREE.Color(0xff5a1f), emissiveIntensity: 0 });
    const ballGeo = new THREE.SphereGeometry(BALL_R, 32, 24);
    this.ball = new THREE.Mesh(ballGeo, this.ballMat);
    S.add(this.ball);
    this.rack = new THREE.InstancedMesh(new THREE.SphereGeometry(BALL_R, 20, 14), this.ballMat, RULES.BALLS);
    this.rack.frustumCulled = false;
    S.add(this.rack);
    this.rackN = -1;
    const shadowTex = new THREE.CanvasTexture(radialTexture(64, [[0, 'rgba(20,4,16,0.75)'], [0.5, 'rgba(20,4,16,0.4)'], [1, 'rgba(20,4,16,0)']]));
    const shadowMat = () => new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
    this.laneShadow = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), shadowMat());
    this.laneShadow.rotation.x = -Math.PI / 2;
    S.add(this.laneShadow);
    this.boardShadow = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), shadowMat());
    this.board.add(this.boardShadow);
    this.guyShadow = new THREE.Mesh(new THREE.PlaneGeometry(760, 980), shadowMat());
    this.guyShadow.rotation.x = -Math.PI / 2;
    this.guyShadow.position.set(GUY_X, -FLOOR + 2, GUY_Z);
    S.add(this.guyShadow);
  }

  // ---------------------------------------------------------------- the pier around it
  buildPier() {
    const S = this.scene, C = this.theme.colors, M = this.mats;
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshStandardMaterial({ map: this.texture(paintPlanks(), [9, 9]), roughness: 0.62, envMapIntensity: 0.35 }));
    deck.rotation.x = -Math.PI / 2;
    deck.position.set(0, -FLOOR, -1500);
    S.add(deck);
    // the picture, mirrored a little way past each side so no camera angle finds its edge
    const skyTex = this.texture(paintSky(this.quality === 'low' ? 1024 : 2048, this.quality === 'low' ? 512 : 1024));
    skyTex.wrapS = THREE.MirroredRepeatWrapping;
    skyTex.repeat.set(1.6, 1);
    skyTex.offset.set(-0.3, 0);
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(26000 * 1.6, 13000), new THREE.MeshBasicMaterial({ map: skyTex, fog: false }));
    sky.position.set(0, 3300, -13000);
    S.add(sky);

    // Ferris wheel, turning slowly behind the alleys
    const F = (this.wheel = new THREE.Group());
    F.position.set(-2350, 2050, -7600);
    const steel = new THREE.MeshBasicMaterial({ color: 0x3a1c4c });
    for (const r of [1560, 1350]) F.add(new THREE.Mesh(new THREE.TorusGeometry(r, 18, 6, 60), steel));
    const spokes = 12;
    for (let i = 0; i < spokes / 2; i += 1) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(3120, 18, 18), steel);
      spoke.rotation.z = (i * Math.PI) / (spokes / 2);
      F.add(spoke);
    }
    const per = 5, wn = spokes * per + 48;
    this.wheelBulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(34, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), wn);
    const palette = [C.gold, C.accent, C.secondary, C.cream];
    let k = 0;
    const bulb = (r, a, c) => {
      this.wheelBulbs.setMatrixAt(k, this.m.makeTranslation(Math.cos(a) * r, Math.sin(a) * r, 24));
      this.wheelBulbs.setColorAt(k, this.col.set(c).multiplyScalar(1.7));
      k += 1;
    };
    for (let i = 0; i < spokes; i += 1) for (let j = 1; j <= per; j += 1) bulb((j / (per + 1)) * 1560, (i * 2 * Math.PI) / spokes, palette[i % 3]);
    for (let i = 0; i < 48; i += 1) bulb(1560, (i * 2 * Math.PI) / 48, palette[i % 2 ? 3 : 0]);
    F.add(this.wheelBulbs);
    S.add(F);
    this.cabins = [];
    const cabin = new THREE.BoxGeometry(210, 190, 120);
    for (let i = 0; i < spokes; i += 1) {
      const c = new THREE.Mesh(cabin, [M.red, M.teal, M.cream][i % 3]);
      S.add(c);
      this.cabins.push(c);
    }
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(70, 2900, 70), steel);
      leg.position.set(-2350 + s * 560, 780, -7650);
      leg.rotation.z = s * 0.4;
      S.add(leg);
    }

    // railing at the end of the pier, and strings of lights overhead
    const rail = new THREE.Mesh(new THREE.BoxGeometry(9000, 34, 34), M.cream);
    rail.position.set(0, 160, -5900);
    S.add(rail);
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(44, 600, 44), M.cream, 19);
    for (let i = 0; i < 19; i += 1) posts.setMatrixAt(i, this.m.makeTranslation((i - 9) * 500, -130, -5900));
    S.add(posts);
    const strings = [[-3000, 1900, 300, 3000, 2000, -1500], [-3000, 2050, -2200, 3000, 1900, -300], [-3200, 2150, -4300, 3200, 2250, -3600]];
    const each = this.quality === 'low' ? 14 : 24;
    const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(24, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), strings.length * each);
    const wire = new THREE.LineBasicMaterial({ color: 0x1a0c22 });
    k = 0;
    for (const [x0, y0, z0, x1, y1, z1] of strings) {
      const pts = [];
      for (let i = 0; i <= each; i += 1) {
        const u = i / each;
        const sag = -330 * Math.sin(Math.PI * u) - 60 * Math.abs(Math.sin(Math.PI * u * 3));
        pts.push(new THREE.Vector3(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + sag, z0 + (z1 - z0) * u));
        if (i < each) {
          const p = pts[i];
          lights.setMatrixAt(k, this.m.makeTranslation(p.x, p.y - 30, p.z));
          lights.setColorAt(k, this.col.set(i % 3 ? '#ffc978' : i % 2 ? C.accent : C.secondary).multiplyScalar(1.9));
          k += 1;
        }
      }
      S.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wire));
    }
    lights.frustumCulled = false;
    S.add(lights);
  }

  // ---------------------------------------------------------------- events
  flash(x, y, z, color, k) {
    toWorld(x, y, z + 160, this.flashLight.position);
    this.flashLight.color.set(color);
    this.flashK = Math.max(this.flashK, k);
  }

  burst(e, color, n, speed, up) {
    this.sparks.burst(toWorld(e.x, e.y, e.z + 30, this.v), color, n, speed, up);
  }

  onEvent(e) {
    const C = this.theme.colors;
    switch (e.type) {
      case 'hop': this.burst(e, C.gold, 5, 240, 200); break;
      case 'hit': if (e.mat === 'ring' && e.impact > 400) this.burst(e, C.cream, 6, 360, 240); break;
      case 'roll': this.offHand = 0; break;
      case 'sunk': this.startSink(e); break;
      case 'score': {
        if (!e.points) break;
        const color = this.theme.rings[e.points];
        this.rings[e.points].pulse = 1;
        this.burst(e, color, 12 + Math.round(e.points / 3), 520 + e.points * 3, 520 + e.points * 4);
        if (e.points >= 50 || e.hot) { this.burst(e, C.gold, 26, 760, 900); this.party = 1; }
        this.flash(e.x, e.y, e.z, color, e.points >= 50 ? 2.4 : 1.2);
        break;
      }
      case 'gameStart': this.party = 1; break;
      case 'gameOver': this.party = 2.5; break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- per frame
  /** simDt: time the physics just advanced. alpha: how far we are toward its next step. sceneDt: real time, slowed with the action. */
  update(game, simDt, realDt, alpha = 1, sceneDt = realDt) {
    this.time += sceneDt;
    const t = this.time, C = this.theme.colors;
    const b = game.alley.ball;
    if (b) {
      const k = b.mode === 'free' ? alpha : 1;
      this.at.x = b.px + (b.x - b.px) * k;
      this.at.y = b.py + (b.y - b.py) * k;
      this.at.z = b.pz + (b.z - b.pz) * k;
    }
    this.guy.update(sceneDt, game, b && b.mode === 'free' && b.on !== 'air' ? this.at.x : null, this.windNow);
    this.updateTwists(game.alley, t, sceneDt);
    this.updateBall(game, b, simDt, sceneDt);
    this.updateGuide(game, t);
    this.updateLights(game, t, sceneDt, C);

    // rings
    for (const key in this.rings) {
      const R = this.rings[key];
      const hot = game.hot === key;
      R.pulse = Math.max(0, R.pulse - realDt * 1.4);
      const beat = hot ? 0.5 + 0.5 * Math.sin(t * 7) : 0;
      R.wall.emissiveIntensity = 0.12 + beat * 0.55 + R.pulse * 1.6;
      R.rim.color.copy(R.base).multiplyScalar(1.15 + beat * 1.5 + R.pulse * 4);
      R.number.color.setScalar(1.1 + beat * 0.9 + R.pulse * 3);
    }
    for (const key in this.badges) {
      const on = game.hot === key && game.playing;
      for (const s of this.badges[key]) {
        s.visible = on;
        if (on) {
          s.position.z = 185 + Math.sin(t * 4.2) * 14;
          s.scale.setScalar(104 + Math.sin(t * 8.4) * 5);
        }
      }
    }

    // Ferris wheel, its cabins hanging level
    this.wheel.rotation.z = t * 0.07;
    for (let i = 0; i < this.cabins.length; i += 1) {
      const a = this.wheel.rotation.z + (i * 2 * Math.PI) / this.cabins.length;
      this.cabins[i].position.set(this.wheel.position.x + Math.cos(a) * 1560, this.wheel.position.y + Math.sin(a) * 1560 - 110, this.wheel.position.z + 60);
    }

    this.flashK = Math.max(0, this.flashK - realDt * 3);
    this.flashLight.intensity = this.flashK * 260000;
    this.sparks.update(sceneDt);
  }

  /** Build a bowler ready for later, without showing him. Returns false if he was there already. */
  warmGuy(who) {
    if (this.guys.has(who.id)) return false;
    const guy = new Guy(who, this.theme, (cv) => {
      const t = this.texture(cv);
      this.renderer.initTexture(t); // sent to the graphics chip now, not in the frame he first appears
      return t;
    });
    guy.group.position.set(GUY_X, -FLOOR, GUY_Z);
    guy.group.visible = false;
    this.scene.add(guy.group);
    this.guys.set(who.id, guy);
    return true;
  }

  setGuy(who) {
    this.warmGuy(who);
    const next = this.guys.get(who.id);
    if (this.guy === next) return;
    if (this.guy) { // carries on from the same pose
      next.cur.set(this.guy.cur);
      this.guy.group.visible = false;
    }
    next.group.visible = true;
    this.guy = next;
  }

  updateTwists(alley, t, dt) {
    this.face.position.set(alley.faceU, alley.faceV, 0);

    // up fast with a little bounce at the top, down gently
    const move = (k, on, up, down) => clamp(k + (on ? dt / up : -dt / down), 0, 1);
    this.gateK = move(this.gateK, alley.gate, 0.7, 0.5);
    this.gate.visible = this.gateK > 0;
    if (this.gate.visible) {
      this.gate.position.set(0, (backOut(this.gateK) - 1) * (GATE.h + 22), -GATE.y);
      const step = Math.floor(t * 6);
      if (step !== this.gateStep) {
        this.gateStep = step;
        for (let i = 0; i < this.gateN; i += 1) this.gateBulbs.setColorAt(i, this.col.set(this.theme.colors.gold).multiplyScalar((i + step) % 3 ? 0.35 : 2.1));
        this.gateBulbs.instanceColor.needsUpdate = true;
      }
    }
    this.bonusK = move(this.bonusK, alley.bonus !== 0, 0.9, 0.5);
    this.bonus.visible = this.bonusK > 0;
    if (alley.bonus) {
      this.bonusCup.position.x = BONUS.u * alley.bonus;
      this.bonusText.position.x = -110 * alley.bonus;
    }
    const open = this.bonusK * this.bonusK * (3 - 2 * this.bonusK);
    this.net.position.z = -(BACKSTOP_Y + (BONUS_BACKSTOP_Y - BACKSTOP_Y) * Math.min(1, open * 2)) - 6;
    if (this.bonus.visible) this.bonus.rotation.x = -1.9 * (1 - open); // folded away behind the board, then up

    // the breeze
    this.windNow += (alley.wind - this.windNow) * Math.min(1, dt * 2.2);
    const w = this.windNow, k = Math.abs(w);
    for (const s of this.streamers) {
      const pos = s.mesh.geometry.attributes.position, arr = pos.array;
      let x = 0, y = 0, z = 0;
      const seg = s.len / STREAMER_N;
      for (let i = 0; i <= STREAMER_N; i += 1) {
        const u = i / STREAMER_N;
        // hangs down when it's calm, lifts and ripples as it blows
        const lift = k * (1.15 + 0.12 * Math.sin(t * 2.3 + s.phase)) + 0.1 * Math.sin(t * (3 + 9 * k) - u * 6 + s.phase) * (0.3 + k) * (0.3 + u);
        if (i) {
          x += Math.sign(w || 1) * Math.sin(lift) * seg;
          y -= Math.cos(lift) * seg;
          z = Math.sin(t * (4 + 8 * k) - u * 7 + s.phase) * 14 * u * (0.25 + k);
        }
        const half = 13 * (1 - u * 0.75), j = i * 3, o = (STREAMER_N + 1) * 3;
        const cx = Math.cos(lift) * half * Math.sign(w || 1), cy = Math.sin(lift) * half;
        arr[j] = x + cx; arr[j + 1] = y + cy; arr[j + 2] = z;
        arr[o + j] = x - cx; arr[o + j + 1] = y - cy; arr[o + j + 2] = z;
      }
      pos.needsUpdate = true;
    }
    this.bits.visible = k > 0.03;
    if (this.bits.visible) {
      for (let i = 0; i < this.bitAt.length; i += 1) {
        const a = this.bitAt[i];
        a.x += w * 520 * a.s * dt;
        if (Math.abs(a.x) > 520) a.x = -Math.sign(w) * 520;
        this.q.setFromAxisAngle(this.v.set(a.s - 0.8, 0.8, 0.35).normalize(), t * 5 * a.s + i);
        this.v2.setScalar(Math.min(1, k * 2.2) * Math.min(1, (520 - Math.abs(a.x)) / 90));
        this.bits.setMatrixAt(i, this.m.compose(toWorld(a.x, a.y, a.z + Math.sin(t * 2 * a.s + i) * 26, this.v), this.q, this.v2));
      }
      this.bits.instanceMatrix.needsUpdate = true;
    }
  }

  /** The ball just dropped into a hole: carry on from exactly where it was, at the speed it had. */
  startSink(e) {
    const s = this.sink, p = alleyToBoard(e.x, e.y, e.z, this.p);
    const c = e.hole === 'bonus' ? { u: Math.sign(p.u) * BONUS.u, v: BONUS.v } : HOLES.find((h) => h.id === e.hole);
    s.u = p.u - this.face.position.x;
    s.v = p.v - this.face.position.y;
    s.h = p.h;
    s.cu = c.u;
    s.cv = c.v;
    s.speed = null;
  }

  updateBall(game, b, simDt, realDt) {
    const mesh = this.ball, v = this.v, p = this.p, at = this.at;
    const inHand = !b && (game.phase === 'aim' || game.phase === 'charge' || game.phase === 'swing' || game.phase === 'attract');
    mesh.visible = inHand || !!b;
    this.laneShadow.visible = this.boardShadow.visible = false;
    if (inHand) this.inHand.copy(mesh.position.copy(this.guy.hand));
    else if (b) {
      if (b.mode === 'sunk') {
        // keeps falling into the machine, drifting to the middle of the hole, then it's gone
        const s = this.sink;
        if (s.speed === null) s.speed = clamp(b.sink || 0, 260, 900);
        s.speed += 1500 * realDt;
        s.h -= s.speed * realDt;
        const c = 1 - Math.exp(-14 * realDt);
        s.u += (s.cu - s.u) * c;
        s.v += (s.cv - s.v) * c;
        const g = boardToAlley(s.u + this.face.position.x, s.v + this.face.position.y, s.h, p);
        toWorld(g.x, g.y, g.z, mesh.position);
        mesh.visible = s.h > -DEEP;
      } else {
        toWorld(at.x, at.y, at.z, mesh.position);
        if (b.mode === 'gutter') mesh.visible = false;
        else if (this.offHand < 1) {
          // out of his fingers and onto its own path, with no jump between the two
          this.offHand = Math.min(1, this.offHand + simDt / HAND_OFF);
          const k = 1 - this.offHand;
          mesh.position.addScaledVector(this.v2.copy(this.inHand).sub(toWorld(0, PATH_Y0, BALL_R + 6, v)), k * k * (3 - 2 * k));
        }
      }
      const sp = Math.hypot(b.vx, b.vy, b.vz);
      if (sp > 1) {
        v.set(-b.vy / sp, 0, -b.vx / sp);
        mesh.rotateOnWorldAxis(v, (sp * simDt) / BALL_R);
        if (b.spin) mesh.rotateOnWorldAxis(UPV, -b.spin * 22 * simDt); // you can see the spin you put on it
      }
      if (b.mode === 'free') this.shadeBall(at, p);
    }
    // on fire: it glows and trails sparks
    const fire = game.onFire && game.playing;
    this.ballMat.emissiveIntensity += ((fire ? 1.5 + Math.sin(this.time * 23) * 0.35 : 0) - this.ballMat.emissiveIntensity) * Math.min(1, realDt * 10);
    this.fireT += realDt;
    if (fire && mesh.visible && this.fireT > 0.035) {
      this.fireT = 0;
      this.sparks.burst(mesh.position, this.fireN ? 0xffb02e : 0xff5a1f, 2, 90, 330);
      this.fireN = !this.fireN;
    }

    // the balls still to come, waiting in the trough
    const waiting = game.phase === 'attract' ? RULES.BALLS - 1 : game.playing ? Math.max(0, game.ballsLeft - 1) : 0;
    if (waiting !== this.rackN) {
      this.rackN = waiting;
      this.rack.count = waiting;
      this.q.identity();
      for (let i = 0; i < waiting; i += 1) this.rack.setMatrixAt(i, this.m.makeTranslation(400, 8 + BALL_R, -(112 + i * (BALL_R * 2 + 3))));
      this.rack.instanceMatrix.needsUpdate = true;
    }
  }

  shadeBall(b, p) {
    if (b.y < LIP.y) {
      const past = Math.max(0, b.y - LANE.len);
      const a = Math.asin(Math.min(1, past / RAMP.radius));
      const z = RAMP.radius * (1 - Math.cos(a));
      const s = this.laneShadow;
      s.visible = true;
      s.position.set(b.x + 10, z + 1.5, -b.y);
      s.rotation.x = -Math.PI / 2 + a;
      s.material.opacity = clamp(1 - (b.z - z - BALL_R) / 200, 0, 1);
      return;
    }
    alleyToBoard(b.x, b.y, b.z, p);
    if (p.v < 0 || p.v > BOARD.top) return;
    const s = this.boardShadow, k = 1 + Math.max(0, p.h - BALL_R) / 260;
    s.visible = true;
    s.position.set(p.u, p.v - (p.h - BALL_R) * 0.4, 1.5);
    s.scale.setScalar(k);
    s.material.opacity = 1 / (k * k);
  }

  /** The ball's path down the lane for this aim, power and spin, worked out the way the physics does it. */
  tracePath(game) {
    const lim = LANE.half - BALL_R, dy = (PATH_Y1 - PATH_Y0) / PATH_N;
    const speed = releaseSpeed(game.phase === 'aim' ? 0.7 : Math.max(0.35, game.power));
    const vy = Math.cos(game.angle) * speed, dt = dy / vy;
    let x = 0, vx = Math.sin(game.angle) * speed, spin = game.spin;
    this.pathEnd = 1;
    for (let i = 0; i <= PATH_N; i += 1) {
      const y = PATH_Y0 + i * dy;
      this.pathX[i] = x;
      this.pathA[i] = Math.atan2(vx, vy);
      if (game.alley.gate && this.pathEnd === 1 && y > GATE.y - GATE.r - BALL_R - dy && Math.abs(x) < GATE.half + GATE.r + BALL_R) this.pathEnd = i / PATH_N;
      vx += spinPull(spin, y) * dt;
      x += vx * dt;
      if (Math.abs(x) > lim) {
        x = Math.sign(x) * (2 * lim - Math.abs(x));
        vx *= -PHYS.RAIL_BOUNCE;
        spin *= PHYS.RAIL_SPIN;
      }
    }
  }

  /** Chevrons along that path, so you can see the spin bend it. They stop at the gate if that's where it would. */
  updateGuide(game, t) {
    const on = game.phase === 'aim' || game.phase === 'charge' || game.phase === 'swing';
    this.guide.visible = on;
    if (!on) return;
    this.tracePath(game);
    const heat = game.power / game.maxPower;
    const hot = this.v2c || (this.v2c = new THREE.Color(this.theme.colors.accent));
    const blocked = this.pathEnd < 1;
    this.guideT = (this.guideT || 0) + (t - (this.guideAt || t)) * (0.7 + heat * 2.4); // speeds up with the charge
    this.guideAt = t;
    const flow = this.guideT % 1;
    for (let i = 0; i < GUIDE_N; i += 1) {
      const u = (i + flow) / GUIDE_N, k = (0.05 + 0.95 * u) * PATH_N;
      const j = Math.min(PATH_N - 1, Math.floor(k)), f = k - j;
      const x = this.pathX[j] + (this.pathX[j + 1] - this.pathX[j]) * f;
      this.q.setFromAxisAngle(UPV, -(this.pathA[j] + (this.pathA[j + 1] - this.pathA[j]) * f));
      this.m.compose(this.v.set(x, 3, -(PATH_Y0 + (k / PATH_N) * (PATH_Y1 - PATH_Y0))), this.q, this.one);
      this.guide.setMatrixAt(i, this.m);
      const end = k / PATH_N > this.pathEnd ? 0 : 1;
      const fade = end * Math.sin(Math.PI * Math.min(1, u * 1.04));
      this.col.set(this.theme.colors.gold).lerp(hot, blocked ? 1 : heat).multiplyScalar(fade * (0.55 + heat * 0.7));
      this.guide.setColorAt(i, this.col);
    }
    this.guide.instanceMatrix.needsUpdate = true;
    this.guide.instanceColor.needsUpdate = true;
  }

  updateLights(game, t, dt, C) {
    this.party = Math.max(0, this.party - dt);
    const gold = this.cGold || (this.cGold = new THREE.Color(C.gold)), red = this.cRed || (this.cRed = new THREE.Color(C.accent));
    const winding = game.phase === 'charge' || game.phase === 'swing';
    const b = game.phase === 'roll' ? game.alley.ball : null;
    for (let i = 0; i < BULBS_PER_RAIL; i += 1) {
      const u = i / (BULBS_PER_RAIL - 1);
      let k;
      if (winding) k = u <= game.power / game.maxPower ? 1.9 : 0.12; // fills up toward the board with the charge
      else if (b) k = 0.2 + 1.9 * Math.exp(-Math.pow((u * LANE.len - this.at.y) / 260, 2)); // runs alongside the ball
      else if (this.party > 0) k = Math.sin(t * 20 + i * 1.7) > 0 ? 1.9 : 0.2;
      else k = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(i * 0.55 - t * 3), 3);
      this.col.copy(gold);
      if (winding) this.col.lerp(red, u);
      this.col.multiplyScalar(k);
      this.bulbs.setColorAt(i * 2, this.col);
      this.bulbs.setColorAt(i * 2 + 1, this.col);
    }
    this.bulbs.instanceColor.needsUpdate = true;
    const step = Math.floor(t * (this.party > 0 ? 14 : 5));
    if (step === this.headStep) return;
    this.headStep = step;
    for (let i = 0; i < this.headN; i += 1) {
      const lit = this.party > 0 ? (i + step) % 2 === 0 : (i + step) % 4 !== 0;
      this.headBulbs.setColorAt(i, this.col.copy(gold).multiplyScalar(lit ? 1.7 : 0.18));
    }
    this.headBulbs.instanceColor.needsUpdate = true;
  }
}

const UPV = new THREE.Vector3(0, 1, 0);
/** 0→1 that overshoots a touch before settling. */
const backOut = (k) => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);

function ballStripe(theme) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#c62f45';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = theme.colors.cream;
  g.fillRect(0, 27, 128, 10);
  return c;
}
