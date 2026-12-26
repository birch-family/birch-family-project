// Builds and animates the 3D table from the engine's table definition.
// World mapping: playfield (x, y, z) mm  →  three (x - 265, z, 530 - y).

import * as THREE from '../../vendor/three.module.min.js';
import { paintPlayfield, paintBackboard, radialTexture, lampPath, paintWing, paintDeck, paintSummitTier } from './art.js';
import { samplePath } from '../engine/geometry.js';
import { lampColor } from '../themes.js';
import {
  BALL_R, buildWing, WING_W, WING_OFFSETS, buildDeck, DECK_OFFSET, DECK_H, buildSummit, SUMMIT_OFFSET, SUMMIT_TIER, SUMMIT_DROP,
} from '../engine/tables.js';
import { clamp, smoothstep, lerp } from '../engine/geometry.js';

const OX = 265, OY = 530;
export const toWorld = (x, y, z = 0, out = new THREE.Vector3()) => out.set(x - OX, z, OY - y);

// ---------------------------------------------------------------- geometry helpers
function mergeGeos(geos) {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

/** Outline of a thick polyline (capsule chain) as a THREE.Shape in shape-space (x-OX, y-OY). */
function thickShape(pts, hw) {
  const P = pts.map(([x, y]) => new THREE.Vector2(x - OX, y - OY));
  const n = P.length;
  const left = [], right = [];
  for (let i = 0; i < n; i += 1) {
    const prev = P[Math.max(0, i - 1)], next = P[Math.min(n - 1, i + 1)];
    const d0 = new THREE.Vector2().subVectors(P[i], prev);
    const d1 = new THREE.Vector2().subVectors(next, P[i]);
    if (i === 0) d0.copy(d1);
    if (i === n - 1) d1.copy(d0);
    d0.normalize(); d1.normalize();
    const n0 = new THREE.Vector2(-d0.y, d0.x), n1 = new THREE.Vector2(-d1.y, d1.x);
    const m = n0.clone().add(n1);
    if (m.lengthSq() < 1e-6) m.copy(n1);
    m.normalize();
    const k = Math.min(2.2, 1 / Math.max(0.3, m.dot(n1)));
    left.push(P[i].clone().addScaledVector(m, hw * k));
    right.push(P[i].clone().addScaledVector(m, -hw * k));
  }
  const shape = new THREE.Shape();
  shape.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < n; i += 1) shape.lineTo(left[i].x, left[i].y);
  // round end cap
  const dEnd = new THREE.Vector2().subVectors(P[n - 1], P[Math.max(0, n - 2)]).normalize();
  const aEnd = Math.atan2(dEnd.y, dEnd.x);
  shape.absarc(P[n - 1].x, P[n - 1].y, hw, aEnd + Math.PI / 2, aEnd - Math.PI / 2, true);
  for (let i = n - 1; i >= 0; i -= 1) shape.lineTo(right[i].x, right[i].y);
  const dStart = new THREE.Vector2().subVectors(P[1] || P[0], P[0]).normalize();
  const aStart = Math.atan2(dStart.y, dStart.x);
  shape.absarc(P[0].x, P[0].y, hw, aStart - Math.PI / 2, aStart - Math.PI * 1.5, true);
  return shape;
}

function extrudeShape(shape, h0, h1, segs = 6) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h1 - h0, bevelEnabled: false, curveSegments: segs });
  g.rotateX(-Math.PI / 2);
  g.translate(0, h0, 0);
  return g;
}

function flatShape(shape, h, segs = 8) {
  const g = new THREE.ShapeGeometry(shape, segs);
  g.rotateX(-Math.PI / 2);
  g.translate(0, h, 0);
  return g;
}

function hdr(hex, k) {
  return new THREE.Color(hex).multiplyScalar(k);
}

// ---------------------------------------------------------------- environment
export function makeEnvironment(renderer, theme) {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial({ color: 0x0a0a10, side: THREE.BackSide }));
  env.add(room);
  const panel = (w, h, color, k, pos, look) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: hdr(color, k), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(...look);
    env.add(m);
  };
  panel(5, 1.2, 0xffffff, 6, [0, 4.8, 1], [0, 0, 0]);
  panel(3, 0.6, 0xffffff, 4, [-3, 3.5, -2], [0, 0, 0]);
  panel(3, 0.6, 0xffffff, 3, [3, 3.5, 2], [0, 0, 0]);
  panel(4, 2, theme.colors.trim, 2.2, [-4.9, 1, 0], [0, 1, 0]);
  panel(4, 2, theme.colors.trim2, 2.2, [4.9, 1, 0], [0, 1, 0]);
  panel(6, 1, 0xffffff, 1.2, [0, 1, -4.9], [0, 1, 0]);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.035);
  pm.dispose();
  return rt.texture;
}

// ---------------------------------------------------------------- lamps (single draw call)
const LAMP_VERT = /* glsl */ `
uniform float uI[32];
attribute float aIdx; attribute vec3 aColor; attribute vec2 aLocal;
varying vec3 vC; varying float vI; varying vec2 vL;
void main() {
  vC = aColor; vI = uI[int(aIdx + 0.5)]; vL = aLocal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const LAMP_FRAG = /* glsl */ `
varying vec3 vC; varying float vI; varying vec2 vL;
void main() {
  float r = clamp(length(vL), 0.0, 1.0);
  vec3 off = vC * (0.07 + 0.05 * (1.0 - r)) + vec3(0.015);
  vec3 on = vC * (1.6 + 2.4 * (1.0 - r * r)) + vec3(1.0) * pow(1.0 - r, 3.0) * 1.4;
  gl_FragColor = vec4(mix(off, on, vI), 1.0);
}`;
const GLOW_FRAG = /* glsl */ `
varying vec3 vC; varying float vI; varying vec2 vL;
void main() {
  float r = length(vL);
  float a = exp(-r * r * 4.0) * vI;
  gl_FragColor = vec4(vC * a * 0.9, 1.0);
}`;

function buildLamps(table, theme) {
  const ids = table.lamps.map((l) => l.id);
  const insertGeos = [], glowGeos = [];
  table.lamps.forEach((L, idx) => {
    const col = new THREE.Color(lampColor(theme, L.id));
    // trace the same path the art uses → points
    const shape = new THREE.Shape();
    const pts = lampShapePoints(L.shape, L.size);
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) shape.lineTo(pts[i][0], pts[i][1]);
    const g = new THREE.ShapeGeometry(shape);
    // canvas y points down; our shape y should point up the table: flip
    const pos = g.attributes.position;
    const local = new Float32Array(pos.count * 2);
    const rot = L.rot || 0;
    for (let i = 0; i < pos.count; i += 1) {
      const lx = pos.getX(i), ly = -pos.getY(i);
      local[i * 2] = lx / L.size;
      local[i * 2 + 1] = ly / L.size;
      const rx = lx * Math.cos(rot) - ly * Math.sin(rot);
      const ry = lx * Math.sin(rot) + ly * Math.cos(rot);
      pos.setXYZ(i, L.x + rx - OX, 0.7, OY - L.y - ry);
    }
    g.setAttribute('aLocal', new THREE.BufferAttribute(local, 2));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(pos.count * 3).map((_, i) => [col.r, col.g, col.b][i % 3]), 3));
    g.setAttribute('aIdx', new THREE.BufferAttribute(new Float32Array(pos.count).fill(idx), 1));
    insertGeos.push(g);

    const q = new THREE.PlaneGeometry(L.size * 5.2, L.size * 5.2);
    q.rotateX(-Math.PI / 2);
    q.translate(L.x - OX, 1.2, OY - L.y);
    const ql = new Float32Array(q.attributes.position.count * 2);
    const quv = q.attributes.uv;
    for (let i = 0; i < quv.count; i += 1) { ql[i * 2] = (quv.getX(i) - 0.5) * 2; ql[i * 2 + 1] = (quv.getY(i) - 0.5) * 2; }
    q.setAttribute('aLocal', new THREE.BufferAttribute(ql, 2));
    q.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count * 3).map((_, i) => [col.r, col.g, col.b][i % 3]), 3));
    q.setAttribute('aIdx', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count).fill(idx), 1));
    glowGeos.push(q);
  });
  const merge = (geos, names) => {
    const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    const out = new THREE.BufferGeometry();
    for (const name of names) {
      const size = parts[0].attributes[name].itemSize;
      const total = parts.reduce((a, g) => a + g.attributes[name].count, 0);
      const arr = new Float32Array(total * size);
      let o = 0;
      for (const g of parts) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    return out;
  };
  const uniforms = { uI: { value: new Float32Array(32) } };
  const inserts = new THREE.Mesh(
    merge(insertGeos, ['position', 'aLocal', 'aColor', 'aIdx']),
    new THREE.ShaderMaterial({ uniforms, vertexShader: LAMP_VERT, fragmentShader: LAMP_FRAG, side: THREE.DoubleSide }),
  );
  const glows = new THREE.Mesh(
    merge(glowGeos, ['position', 'aLocal', 'aColor', 'aIdx']),
    new THREE.ShaderMaterial({ uniforms, vertexShader: LAMP_VERT, fragmentShader: GLOW_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  glows.renderOrder = 2;
  return { inserts, glows, uniforms, ids, values: new Float32Array(32) };
}

function lampShapePoints(shape, size) {
  // Reuse the canvas path definition by recording lineTo/arc calls on a fake context.
  const pts = [];
  const rec = {
    beginPath() {},
    closePath() {},
    moveTo(x, y) { pts.push([x, y]); },
    lineTo(x, y) { pts.push([x, y]); },
    quadraticCurveTo(cx, cy, x, y) {
      const [x0, y0] = pts[pts.length - 1];
      for (let t = 0.2; t <= 1.001; t += 0.2) {
        const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
        pts.push([a * x0 + b * cx + c * x, a * y0 + b * cy + c * y]);
      }
    },
    arc(cx, cy, r, a0, a1) {
      const n = 24;
      for (let i = 0; i <= n; i += 1) {
        const a = a0 + ((a1 - a0) * i) / n;
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
    },
  };
  lampPath(rec, shape, size);
  return pts;
}

// ---------------------------------------------------------------- particles
const SPARK_VERT = /* glsl */ `
attribute float aLife; attribute vec3 aCol; varying float vLife; varying vec3 vCol;
uniform float uScale;
void main() {
  vLife = aLife; vCol = aCol;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uScale * (0.6 + aLife * 1.6) / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const SPARK_FRAG = /* glsl */ `
varying float vLife; varying vec3 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(d)) * vLife;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol * a * 3.0, 1.0);
}`;

export class Sparks {
  constructor(n = 220) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.col = new Float32Array(n * 3);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3));
    this.uniforms = { uScale: { value: 3000 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  burst(p, color, count = 14, speed = 420, up = 260) {
    const c = new THREE.Color(color);
    for (let k = 0; k < count; k += 1) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.65);
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.vel[i * 3] = Math.cos(a) * sp;
      this.vel[i * 3 + 1] = up * (0.4 + Math.random());
      this.vel[i * 3 + 2] = Math.sin(a) * sp;
      this.life[i] = 1;
      this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
    }
  }

  update(dt) {
    for (let i = 0; i < this.n; i += 1) {
      if (this.life[i] <= 0) continue;
      this.life[i] = Math.max(0, this.life[i] - dt * 1.9);
      this.vel[i * 3 + 1] -= 1400 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] = Math.max(1, this.pos[i * 3 + 1] + this.vel[i * 3 + 1] * dt);
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] <= 1) { this.vel[i * 3 + 1] *= -0.4; this.vel[i * 3] *= 0.7; this.vel[i * 3 + 2] *= 0.7; }
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aLife.needsUpdate = true;
    g.attributes.aCol.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- table view
export class TableView {
  constructor(renderer, game, quality) {
    this.renderer = renderer;
    this.game = game;
    this.table = game.table;
    this.theme = game.theme;
    this.quality = quality;
    this.scene = new THREE.Scene();
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.dyn = {};
    this.time = 0;
    this.lampSmooth = {};
    this.build();
  }

  /** Clear one-shot effects so a kept view starts a new game clean. */
  reset() {
    this.flashK = 0;
    this.landedPulse = 0;
    this.rampPulse = {};
    this.lampSmooth = {};
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) {
          for (const k of ['map', 'emissiveMap', 'alphaMap']) if (m[k]) m[k].dispose();
          m.dispose();
        }
      }
    });
    if (this.envTex) this.envTex.dispose();
  }

  build() {
    const T = this.table, theme = this.theme, C = theme.colors;
    const S = this.scene, R = this.root;
    S.background = new THREE.Color(C.bg);
    this.envTex = makeEnvironment(this.renderer, theme);
    S.environment = this.envTex;

    S.add(new THREE.HemisphereLight(0x9fb3d9, 0x0a0a0a, 0.55));
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(-260, 900, 520);
    S.add(key);
    const rim = new THREE.DirectionalLight(new THREE.Color(C.trim), 0.6);
    rim.position.set(400, 300, -600);
    S.add(rim);
    this.flashLight = new THREE.PointLight(0xffffff, 0, 420, 1.6);
    this.flashLight.position.set(0, 80, 0);
    S.add(this.flashLight);

    // materials
    const M = (this.mats = {
      wall: new THREE.MeshStandardMaterial({ color: C.wall, roughness: 0.42, metalness: 0.25 }),
      trim: new THREE.MeshBasicMaterial({ color: hdr(C.trim, 2.4) }),
      trim2: new THREE.MeshBasicMaterial({ color: hdr(C.trim2, 2.2) }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.14, envMapIntensity: 1.2 }),
      darkChrome: new THREE.MeshStandardMaterial({ color: 0x9aa3b2, metalness: 1, roughness: 0.28 }),
      rubber: new THREE.MeshStandardMaterial({ color: C.rubber, roughness: 0.55, metalness: 0 }),
      cabinet: new THREE.MeshStandardMaterial({ color: theme.id === 'lodge' ? 0x4a2c16 : theme.id === 'pirate' ? 0x3a2414 : 0x0d0b1c, roughness: 0.35, metalness: theme.id === 'cyber' ? 0.6 : 0.1 }),
      // polished steel, but not a perfect mirror: a slightly wider, softer highlight stays stable
      // as the ball moves instead of sparkling pixel-to-pixel
      ball: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 1, roughness: 0.2, envMapIntensity: 1.0 }),
    });

    // playfield
    const texW = this.quality === 'high' ? 2048 : this.quality === 'medium' ? 1536 : 1024;
    const art = paintPlayfield(T, theme, texW);
    const tex = new THREE.CanvasTexture(art);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const pf = new THREE.Mesh(new THREE.PlaneGeometry(T.W, T.H), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.26, metalness: 0.0, envMapIntensity: 0.55 }));
    pf.rotation.x = -Math.PI / 2;
    pf.position.set(T.W / 2 - OX, 0, OY - T.H / 2);
    R.add(pf);
    this.playfield = pf;

    this.buildWalls();
    this.buildPosts();
    this.buildSlings();
    this.buildBumpers();
    this.buildFlippers();
    this.buildTargets();
    this.buildRamps();
    this.buildVault();
    this.buildMisc();
    this.buildCabinet();
    if (theme.levelUp === 'wings') this.buildWings();
    else if (theme.levelUp === 'broadside') this.buildDeck();
    else if (theme.levelUp === 'summit') this.buildSummit();

    // lamps
    this.lamps = buildLamps(T, theme);
    R.add(this.lamps.inserts, this.lamps.glows);

    // balls
    this.ballGeo = new THREE.SphereGeometry(BALL_R, 40, 28);
    this.shadowTex = new THREE.CanvasTexture(radialTexture(64, [[0, 'rgba(0,0,0,0.75)'], [0.55, 'rgba(0,0,0,0.35)'], [1, 'rgba(0,0,0,0)']]));
    this.ballMeshes = [];
    this.sparks = new Sparks();
    S.add(this.sparks.points);
  }

  buildWalls() {
    const T = this.table, M = this.mats, R = this.root;
    const wallGeos = [], trimGeos = [], outerGeos = [];
    for (const w of T.walls) {
      const outer = w.kind === 'outer';
      const hw = outer ? w.r + 3 : w.r;
      const h = outer ? 44 : w.kind === 'fin' ? 24 : w.kind === 'vault' ? 34 : 28;
      const shape = thickShape(w.pts, hw);
      (outer ? outerGeos : wallGeos).push(extrudeShape(shape, 0, h, 4));
      if (!outer) trimGeos.push(flatShape(thickShape(w.pts, Math.max(1.2, hw * 0.42)), h + 0.15, 4));
    }
    R.add(new THREE.Mesh(mergeGeos(wallGeos), M.wall));
    R.add(new THREE.Mesh(mergeGeos(outerGeos), M.cabinet));
    R.add(new THREE.Mesh(mergeGeos(trimGeos), M.trim));
    // chrome cap rail on the outer wall(s)
    const rails = T.walls.filter((w) => w.kind === 'outer').map((w) => flatShape(thickShape(w.pts, 3.5), 44.2, 4));
    R.add(new THREE.Mesh(mergeGeos(rails), M.chrome));
  }

  buildPosts() {
    const T = this.table, M = this.mats;
    const n = T.posts.length;
    const core = new THREE.InstancedMesh(new THREE.CylinderGeometry(2.6, 2.6, 30, 12), M.chrome, n);
    const ring = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.42, 10, 24), M.rubber, n);
    const cap = new THREE.InstancedMesh(new THREE.CylinderGeometry(4.2, 4.2, 3, 16), M.chrome, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    T.posts.forEach((post, i) => {
      m.compose(toWorld(post.x, post.y, 15, p), q.identity(), sc.set(1, 1, 1));
      core.setMatrixAt(i, m);
      m.compose(toWorld(post.x, post.y, 30, p), q.identity(), sc.set(1, 1, 1));
      cap.setMatrixAt(i, m);
      const rr = post.r - 1.5;
      m.compose(toWorld(post.x, post.y, 11, p), flat, sc.set(rr, rr, 3.6 / 0.42 * 0.42 * 2.4));
      ring.setMatrixAt(i, m);
    });
    this.root.add(core, ring, cap);
  }

  buildSlings() {
    const T = this.table, C = this.theme.colors;
    this.slingViews = [];
    for (const sl of T.slings) {
      const g = new THREE.Group();
      // translucent plastic cover
      const shape = new THREE.Shape();
      sl.tri.forEach(([x, y], i) => (i ? shape.lineTo(x - OX, y - OY) : shape.moveTo(x - OX, y - OY)));
      const plasticMat = new THREE.MeshStandardMaterial({ color: C.secondary, transparent: true, opacity: 0.55, roughness: 0.15, metalness: 0, emissive: new THREE.Color(C.secondary), emissiveIntensity: 0.35 });
      g.add(new THREE.Mesh(extrudeShape(shape, 33, 36), plasticMat));
      const edge = new THREE.Mesh(flatShape(thickShape([...sl.tri, sl.tri[0]], 1.4), 36.2), new THREE.MeshBasicMaterial({ color: hdr(C.secondary, 2.2) }));
      g.add(edge);
      // rubber band around the three posts
      const hull = roundedHull(sl.tri, 7.5);
      const curve = new THREE.CatmullRomCurve3(hull.map(([x, y]) => toWorld(x, y, 11)), true, 'catmullrom', 0.1);
      const rubberMat = new THREE.MeshStandardMaterial({ color: C.rubber, roughness: 0.5, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0 });
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 96, 3.4, 8, true), rubberMat));
      this.root.add(g);
      this.slingViews.push({ plasticMat, rubberMat, edge });
    }
  }

  buildBumpers() {
    const T = this.table, C = this.theme.colors, M = this.mats;
    this.bumperViews = [];
    for (const b of T.bumpers) {
      const g = new THREE.Group();
      toWorld(b.x, b.y, 0, g.position);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(b.r + 7, b.r + 8, 4, 32), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 }));
      base.position.y = 2;
      const skirtMat = new THREE.MeshStandardMaterial({ color: C.bumperSkirt, transparent: true, opacity: 0.85, roughness: 0.2, emissive: new THREE.Color(C.bumperSkirt), emissiveIntensity: 0.5 });
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(b.r + 3, b.r + 6, 12, 32, 1, true), skirtMat);
      skirt.position.y = 9;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(b.r - 3, b.r - 3, 26, 32), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.15 }));
      body.position.y = 18;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(b.r - 0.5, 1.6, 10, 40), M.chrome);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 20;
      const capMat = new THREE.MeshStandardMaterial({ color: C.bumperCap, roughness: 0.25, metalness: 0.1, emissive: new THREE.Color(C.bumperCap), emissiveIntensity: 0.4 });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(b.r + 3, b.r + 1, 8, 40), capMat);
      cap.position.y = 35;
      const top = new THREE.Mesh(new THREE.CircleGeometry(b.r - 4, 32), new THREE.MeshBasicMaterial({ color: hdr(C.bumperCap, 1.4) }));
      top.rotation.x = -Math.PI / 2;
      top.position.y = 39.2;
      const topRing = new THREE.Mesh(new THREE.RingGeometry(b.r - 2, b.r + 1.5, 40), new THREE.MeshBasicMaterial({ color: hdr(0xffffff, 1.6) }));
      topRing.rotation.x = -Math.PI / 2;
      topRing.position.y = 39.3;
      g.add(base, skirt, body, ring, cap, top, topRing);
      this.root.add(g);
      this.bumperViews.push({ ring, skirtMat, capMat, top, topRing, base: new THREE.Color(C.bumperCap) });
    }
  }

  buildFlippers() {
    const C = this.theme.colors;
    this.flipperViews = [];
    for (const f of this.table.flippers) {
      const g = new THREE.Group();
      toWorld(f.x, f.y, 0, g.position);
      const outline = (rb, rt, grow) => {
        const sh = new THREE.Shape();
        const a = Math.asin((rb - rt) / f.len);
        sh.absarc(0, 0, rb + grow, Math.PI / 2 - a, Math.PI * 1.5 + a, false);
        sh.absarc(f.len, 0, rt + grow, -Math.PI / 2 + a, Math.PI / 2 - a, false);
        sh.closePath();
        return sh;
      };
      const bodyMat = new THREE.MeshStandardMaterial({ color: C.flipper, roughness: 0.3, metalness: 0.05 });
      const body = new THREE.Mesh(extrudeShape(outline(f.rb - 2.4, f.rt - 2.4, 0), 4, 22, 16), bodyMat);
      const rubberMat = new THREE.MeshStandardMaterial({ color: C.flipperRubber, roughness: 0.5, emissive: new THREE.Color(C.flipperRubber), emissiveIntensity: 0.25 });
      const rubber = new THREE.Mesh(extrudeShape(outline(f.rb, f.rt, 0), 6, 18, 16), rubberMat);
      const stripe = new THREE.Mesh(flatShape(outline(f.rb * 0.32, f.rt * 0.32, 0), 22.2, 10), new THREE.MeshBasicMaterial({ color: hdr(C.flipperRubber, 1.8) }));
      const pivot = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 3, 16), this.mats.chrome);
      pivot.position.y = 23.5;
      const inner = new THREE.Group();
      inner.add(body, rubber, stripe);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(f.len + 30, 34), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(radialTexture(64, [[0, 'rgba(0,0,0,0.6)'], [1, 'rgba(0,0,0,0)']])), transparent: true, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(f.len / 2 + 6, 0.4, 6);
      g.add(shadow, inner, pivot);
      this.root.add(g);
      this.flipperViews.push({ g, rubberMat });
    }
  }

  buildTargets() {
    const C = this.theme.colors, M = this.mats;
    this.standupViews = this.table.standups.map((st) => {
      const len = Math.hypot(st.b[0] - st.a[0], st.b[1] - st.a[1]);
      const mat = new THREE.MeshStandardMaterial({ color: C.accent, roughness: 0.3, emissive: new THREE.Color(C.accent), emissiveIntensity: 0.3 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(5, 26, len - 4), mat);
      const cx = (st.a[0] + st.b[0]) / 2, cy = (st.a[1] + st.b[1]) / 2;
      toWorld(cx - st.n[0] * 1, cy, 13, m.position);
      m.rotation.y = Math.atan2(st.b[0] - st.a[0], -(st.b[1] - st.a[1]));
      const face = new THREE.Mesh(new THREE.PlaneGeometry(len - 8, 4), new THREE.MeshBasicMaterial({ color: hdr(0xffffff, 2) }));
      face.position.set(2.6, 4, 0);
      face.rotation.y = Math.PI / 2;
      m.add(face);
      this.root.add(m);
      return { mesh: m, mat };
    });
    this.dropViews = this.table.drops.map((d, i) => {
      const len = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) + 6;
      const mat = new THREE.MeshStandardMaterial({ color: [C.primary, C.gold, C.secondary][i % 3], roughness: 0.25, emissive: new THREE.Color([C.primary, C.gold, C.secondary][i % 3]), emissiveIntensity: 0.35 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, 26, 6), mat);
      const cx = (d.a[0] + d.b[0]) / 2;
      toWorld(cx, d.a[1], 13, m.position);
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(len - 6, 5), new THREE.MeshBasicMaterial({ color: hdr(0xffffff, 1.8) }));
      stripe.position.set(0, 3, 3.1);
      m.add(stripe);
      this.root.add(m);
      return { mesh: m, baseY: 13 };
    });
    // moving target (pirate galleon)
    this.moverViews = this.table.movers.map((mv) => {
      const g = new THREE.Group();
      const hull = new THREE.Shape();
      hull.moveTo(-mv.half - 6, 6); hull.lineTo(mv.half + 8, 6); hull.lineTo(mv.half - 2, -4); hull.lineTo(-mv.half + 2, -4); hull.closePath();
      const hullGeo = new THREE.ExtrudeGeometry(hull, { depth: 12, bevelEnabled: true, bevelSize: 1, bevelThickness: 1, bevelSegments: 2 });
      hullGeo.translate(0, 0, -6);
      const hullMesh = new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({ color: 0x3b2a1a, roughness: 0.6 }));
      hullMesh.position.y = 12;
      const sailMat = new THREE.MeshStandardMaterial({ color: 0xe2fdf8, transparent: true, opacity: 0.7, emissive: new THREE.Color(C.primary), emissiveIntensity: 0.7, side: THREE.DoubleSide });
      for (const [x, h] of [[-8, 30], [6, 36]]) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, h + 6, 6), M.darkChrome);
        mast.position.set(x, 18 + h / 2, 0);
        const sail = new THREE.Mesh(new THREE.PlaneGeometry(16, h * 0.7), sailMat);
        sail.position.set(x + 1, 22 + h * 0.4, 0.5);
        g.add(mast, sail);
      }
      g.add(hullMesh);
      this.root.add(g);
      return { g, sailMat };
    });
  }

  buildRamps() {
    const C = this.theme.colors, M = this.mats;
    const wireGeos = [], supportGeos = [];
    const up = new THREE.Vector3(0, 1, 0);
    const addWireform = (path, from, to, rails) => {
      const pts = { bl: [], br: [], tl: [], tr: [] };
      const p = new THREE.Vector3(), t = new THREE.Vector3(), side = new THREE.Vector3(), nUp = new THREE.Vector3();
      for (let s = from; s <= to + 0.01; s += 10) {
        const q = samplePath(path, Math.min(s, path.length));
        toWorld(q.x, q.y, q.z + BALL_R, p);
        t.set(q.tx, q.tz, -q.ty).normalize();
        side.crossVectors(t, up).normalize();
        nUp.crossVectors(side, t).normalize();
        for (const [k, sx, sy] of rails) pts[k].push(p.clone().addScaledVector(side, sx).addScaledVector(nUp, sy));
      }
      for (const [k] of rails) {
        if (pts[k].length < 2) continue;
        const curve = new THREE.CatmullRomCurve3(pts[k], false, 'catmullrom', 0.2);
        wireGeos.push(new THREE.TubeGeometry(curve, Math.max(8, pts[k].length * 2), 1.5, 6, false));
      }
    };
    const RAILS = [['bl', -8, -10.5], ['br', 8, -10.5], ['tl', -15.5, 3], ['tr', 15.5, 3]];
    const flapLen = 150;
    this.rampFlaps = [];
    this.table.ramps.forEach((r, i) => {
      // solid plastic entry flap
      const col = i === 0 ? C.ramp : C.ramp2;
      const flapMat = new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: 0.5, roughness: 0.1, metalness: 0, emissive: new THREE.Color(col), emissiveIntensity: 0.3, side: THREE.DoubleSide, depthWrite: false });
      const edgeMat = new THREE.MeshBasicMaterial({ color: hdr(col, 2.4) });
      const floor = [], wallL = [], wallR = [], edgeL = [], edgeR = [];
      const q0 = {};
      for (let s = 0; s <= flapLen; s += 6) {
        const q = samplePath(r.path, s, q0);
        const t = new THREE.Vector3(q.tx, q.tz, -q.ty).normalize();
        const side = new THREE.Vector3().crossVectors(t, up).normalize();
        const base = toWorld(q.x, q.y, q.z + 0.6);
        floor.push(base.clone().addScaledVector(side, -24), base.clone().addScaledVector(side, 24));
        wallL.push(base.clone().addScaledVector(side, -24), base.clone().addScaledVector(side, -24).add(new THREE.Vector3(0, 18, 0)));
        wallR.push(base.clone().addScaledVector(side, 24), base.clone().addScaledVector(side, 24).add(new THREE.Vector3(0, 18, 0)));
        edgeL.push(base.clone().addScaledVector(side, -24).add(new THREE.Vector3(0, 18, 0)));
        edgeR.push(base.clone().addScaledVector(side, 24).add(new THREE.Vector3(0, 18, 0)));
      }
      const strip = (arr) => {
        const g = new THREE.BufferGeometry();
        const pos = [];
        for (let k = 0; k + 3 < arr.length; k += 2) {
          const a = arr[k], b = arr[k + 1], c = arr[k + 2], d = arr[k + 3];
          pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, b.x, b.y, b.z, d.x, d.y, d.z, c.x, c.y, c.z);
        }
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        return g;
      };
      const flap = new THREE.Mesh(mergeGeos([strip(floor), strip(wallL), strip(wallR)]), flapMat);
      flap.renderOrder = 1;
      this.root.add(flap);
      for (const e of [edgeL, edgeR]) {
        this.root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(e), 40, 1.4, 6, false), edgeMat));
      }
      this.rampFlaps.push({ flapMat, edgeMat, col: new THREE.Color(col) });
      addWireform(r.path, flapLen - 10, r.path.length - 30, RAILS);
      // supports
      for (let s = flapLen + 60; s < r.path.length - 80; s += 170) {
        const q = samplePath(r.path, s);
        if (q.z < 20) continue;
        const h = q.z + BALL_R - 10;
        const cyl = new THREE.CylinderGeometry(1.8, 2.2, h, 8);
        cyl.translate(q.x - OX, h / 2, OY - q.y);
        supportGeos.push(cyl);
      }
    });
    for (const r of this.table.rails) {
      addWireform(r.path, 30, r.path.length - 30, RAILS);
      for (let s = 120; s < 400; s += 160) {
        const q = samplePath(r.path, s);
        if (q.z < 20) continue;
        const h = q.z + BALL_R - 10;
        const cyl = new THREE.CylinderGeometry(1.8, 2.2, h, 8);
        cyl.translate(q.x - OX, h / 2, OY - q.y);
        supportGeos.push(cyl);
      }
    }
    this.root.add(new THREE.Mesh(mergeGeos(wireGeos), M.chrome));
    if (supportGeos.length) this.root.add(new THREE.Mesh(mergeGeos(supportGeos), M.darkChrome));
  }

  buildVault() {
    const theme = this.theme, C = theme.colors, M = this.mats;
    const g = new THREE.Group();
    toWorld(250, 700, 0, g.position);
    this.vault = { g, open: 0, pulse: 0, spin: 0 };
    // hole
    const hole = new THREE.Mesh(new THREE.CircleGeometry(17, 32), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(0, 0.5, 12);
    const holeRing = new THREE.Mesh(new THREE.RingGeometry(17, 20, 32), new THREE.MeshBasicMaterial({ color: hdr(C.gold, 1.8) }));
    holeRing.rotation.x = -Math.PI / 2;
    holeRing.position.set(0, 0.6, 12);
    g.add(hole, holeRing);
    this.vault.ringMat = holeRing.material;
    // canopy arch over the pocket
    const glowMat = new THREE.MeshBasicMaterial({ color: hdr(C.gold, 2) });
    this.vault.glowMat = glowMat;
    if (theme.toy === 'core') {
      const coreMat = new THREE.MeshStandardMaterial({ color: C.primary, emissive: new THREE.Color(C.primary), emissiveIntensity: 1.2, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.92 });
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(22, 0), coreMat);
      core.position.set(0, 78, -6);
      const ringA = new THREE.Mesh(new THREE.TorusGeometry(34, 1.6, 8, 48), new THREE.MeshBasicMaterial({ color: hdr(C.secondary, 2.4) }));
      ringA.position.copy(core.position);
      const ringB = ringA.clone();
      ringB.material = new THREE.MeshBasicMaterial({ color: hdr(C.primary, 2.2) });
      const pillarGeo = new THREE.CylinderGeometry(3, 3, 52, 10);
      for (const x of [-38, 38]) {
        const p = new THREE.Mesh(pillarGeo, M.chrome);
        p.position.set(x, 26, -6);
        g.add(p);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(84, 5, 10), M.wall);
      bridge.position.set(0, 52, -6);
      g.add(core, ringA, ringB, bridge);
      this.vault.toy = { kind: 'core', core, ringA, ringB, coreMat };
    } else if (theme.toy === 'chest') {
      const wood = new THREE.MeshStandardMaterial({ color: 0x6b3f1d, roughness: 0.55 });
      const band = new THREE.MeshStandardMaterial({ color: C.gold, metalness: 1, roughness: 0.25 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(70, 30, 34), wood);
      box.position.set(0, 50, -10);
      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 65, -27);
      const lidGeo = new THREE.CylinderGeometry(17, 17, 70, 20, 1, false, 0, Math.PI);
      lidGeo.rotateZ(Math.PI / 2);
      const lid = new THREE.Mesh(lidGeo, wood);
      lid.position.set(0, 0, 17);
      lid.rotation.x = -Math.PI / 2;
      lidPivot.add(lid);
      for (const x of [-24, 24]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(5, 31, 35), band);
        b.position.set(x, 50, -10);
        g.add(b);
      }
      const gold = new THREE.Mesh(new THREE.SphereGeometry(28, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: hdr(C.gold, 1.2) }));
      gold.scale.set(1.1, 0.35, 0.5);
      gold.position.set(0, 62, -10);
      const legs = new THREE.Mesh(new THREE.BoxGeometry(84, 36, 6), M.wall);
      legs.position.set(0, 18, -26);
      g.add(box, lidPivot, gold, legs);
      this.vault.toy = { kind: 'chest', lidPivot, gold };
    } else {
      const logMat = new THREE.MeshStandardMaterial({ color: 0x7c4a24, roughness: 0.7 });
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(74, 34, 40), logMat);
      cabin.position.set(0, 52, -12);
      const roofGeo = new THREE.CylinderGeometry(1, 1, 86, 3);
      roofGeo.rotateZ(Math.PI / 2);
      const roof = new THREE.Mesh(roofGeo, new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 }));
      roof.scale.set(1, 30, 30);
      roof.position.set(0, 80, -12);
      roof.rotation.x = Math.PI / 6;
      const winMat = new THREE.MeshBasicMaterial({ color: hdr(C.gold, 1.6) });
      for (const x of [-20, 20]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(12, 10), winMat);
        w.position.set(x, 54, 8.2);
        g.add(w);
      }
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(9, 22, 9), new THREE.MeshStandardMaterial({ color: 0x57534e }));
      chimney.position.set(22, 92, -18);
      const stilts = new THREE.Mesh(new THREE.BoxGeometry(84, 36, 6), M.wall);
      stilts.position.set(0, 18, -30);
      g.add(cabin, roof, chimney, stilts);
      this.vault.toy = { kind: 'cabin', winMat, roof };
    }
    this.root.add(g);
  }

  buildMisc() {
    const T = this.table, M = this.mats, C = this.theme.colors;
    // spinner
    this.spinnerViews = this.table.spinners.map((sp) => {
      const g = new THREE.Group();
      const cx = (sp.a[0] + sp.b[0]) / 2;
      toWorld(cx, sp.a[1], 26, g.position);
      const len = Math.abs(sp.b[0] - sp.a[0]);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(len - 6, 22, 1.2), new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 1, roughness: 0.2, emissive: new THREE.Color(C.primary), emissiveIntensity: 0.15 }));
      plate.position.y = -11;
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, len + 4, 8), M.chrome);
      axle.rotation.z = Math.PI / 2;
      const pivot = new THREE.Group();
      pivot.add(plate);
      g.add(pivot, axle);
      for (const x of [sp.a[0], sp.b[0]]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 28, 8), M.darkChrome);
        toWorld(x, sp.a[1], 14, post.position);
        this.root.add(post);
      }
      this.root.add(g);
      return { pivot };
    });
    this.buildGates();
    // plunger
    const p = T.plunger;
    const plunger = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 90, 10), M.chrome);
    rod.rotation.x = Math.PI / 2;
    rod.position.z = 45;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 8, 16), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 }));
    tip.rotation.x = Math.PI / 2;
    const spring = new THREE.Mesh(new THREE.TorusGeometry(5, 1, 6, 16), M.chrome);
    plunger.add(rod, tip);
    toWorld(p.x, p.restY - 4, 12, plunger.position);
    this.root.add(plunger);
    this.plungerView = { g: plunger, baseZ: plunger.position.z };
    void spring;
    // kickback piston
    const kb = new THREE.Mesh(new THREE.BoxGeometry(18, 10, 14), new THREE.MeshStandardMaterial({ color: C.gold, metalness: 0.6, roughness: 0.3, emissive: new THREE.Color(C.gold), emissiveIntensity: 0.2 }));
    toWorld(T.kickback.x, T.kickback.y - 30, 5, kb.position);
    this.root.add(kb);
    this.kickbackView = { mesh: kb, baseZ: kb.position.z, fire: 0 };

    // apron
    const apron = new THREE.Shape();
    apron.moveTo(10 - OX, -70 - OY);
    apron.lineTo(490 - OX, -70 - OY);
    apron.lineTo(490 - OX, 60 - OY);
    apron.lineTo(336 - OX, 18 - OY);
    apron.quadraticCurveTo(250 - OX, -6 - OY, 164 - OX, 18 - OY);
    apron.lineTo(10 - OX, 60 - OY);
    apron.closePath();
    const apronMat = new THREE.MeshStandardMaterial({ color: 0x0b0b12, roughness: 0.35, metalness: 0.2 });
    this.root.add(new THREE.Mesh(extrudeShape(apron, 0, 30, 12), apronMat));
    const apronEdge = new THREE.Mesh(flatShape(thickShape([[490, 60], [336, 18], [300, 8], [250, 4], [200, 8], [164, 18], [10, 60]], 1.6), 30.2), new THREE.MeshBasicMaterial({ color: hdr(C.trim, 2.2) }));
    this.root.add(apronEdge);
  }

  buildGates() {
    const M = this.mats;
    this.gateViews = this.table.gates.map((gt) => {
      const g = new THREE.Group();
      const ax = gt.a[0], ay = gt.a[1], bx = gt.b[0], by = gt.b[1];
      toWorld((ax + bx) / 2, (ay + by) / 2, 24, g.position);
      const len = Math.hypot(bx - ax, by - ay);
      g.rotation.y = Math.atan2(by - ay, bx - ax);
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, len, 6), M.chrome);
      axle.rotation.z = Math.PI / 2;
      const flap = new THREE.Group();
      const wire = new THREE.Mesh(new THREE.BoxGeometry(len - 6, 18, 1.2), new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 1, roughness: 0.25 }));
      wire.position.y = -9;
      flap.add(wire);
      g.add(axle, flap);
      this.root.add(g);
      return { flap };
    });
  }

  buildHoles() {
    const C = this.theme.colors;
    this.holeViews = this.table.holes.map((h) => {
      const g = new THREE.Group();
      toWorld(h.x, h.y, 0, g.position);
      const pit = new THREE.Mesh(new THREE.CircleGeometry(h.r + 2, 28), new THREE.MeshBasicMaterial({ color: 0x020203 }));
      pit.rotation.x = -Math.PI / 2;
      pit.position.y = 0.4;
      const ringMat = new THREE.MeshBasicMaterial({ color: hdr(h.id === 'summit' ? C.gold : C.accent, 2.2) });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(h.r + 4, 2, 8, 32), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 1;
      g.add(pit, ring);
      this.root.add(g);
      return { g, ringMat, base: new THREE.Color(h.id === 'summit' ? C.gold : C.accent) };
    });
  }

  buildCabinet() {
    const M = this.mats, C = this.theme.colors;
    const side = new THREE.BoxGeometry(46, 70, 1200);
    const left = new THREE.Mesh(side, M.cabinet);
    left.position.set(-OX - 18, 20, -20);
    const right = new THREE.Mesh(side, M.cabinet);
    right.position.set(530 - OX + 22, 20, -20);
    const capGeo = new THREE.BoxGeometry(48, 4, 1200);
    const capL = new THREE.Mesh(capGeo, M.chrome);
    capL.position.set(-OX - 18, 57, -20);
    const capR = capL.clone();
    capR.position.x = 530 - OX + 22;
    const lockdown = new THREE.Mesh(new THREE.BoxGeometry(640, 20, 40), M.chrome);
    lockdown.position.set(265 - OX, 48, OY + 100);
    const front = new THREE.Mesh(new THREE.BoxGeometry(640, 90, 40), M.cabinet);
    front.position.set(265 - OX, 0, OY + 100);
    // backboard
    const bbTex = new THREE.CanvasTexture(paintBackboard(this.theme, 1024, 300));
    bbTex.colorSpace = THREE.SRGBColorSpace;
    const bb = new THREE.Mesh(new THREE.PlaneGeometry(560, 164), new THREE.MeshBasicMaterial({ map: bbTex, color: new THREE.Color(1.25, 1.25, 1.25) }));
    bb.position.set(265 - OX, 82, -OY - 18);
    const bbFrame = new THREE.Mesh(new THREE.BoxGeometry(600, 190, 20), M.cabinet);
    bbFrame.position.set(265 - OX, 80, -OY - 30);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(600, 3, 3), new THREE.MeshBasicMaterial({ color: hdr(C.trim, 2.4) }));
    edge.position.set(265 - OX, 172, -OY - 18);
    this.root.add(left, right, capL, capR, lockdown, front, bbFrame, bb, edge);
    this.sideRails = [left, right, capL, capR].map((m) => ({ m, y: m.position.y }));
    this.backboard = [bbFrame, bb, edge].map((m) => ({ m, y: m.position.y }));
    // floor below everything for the cinematic low angles
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: 0x050508, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -160;
    this.scene.add(floor);
    this.floor = floor;
  }

  // ---------------------------------------------------------------- LEVEL UP wings
  // Each wing is built with the same builders as the main table (through a prototype-linked
  // context so the main table's view lists are untouched), inside a hinge group on the wing's
  // inner edge. The transform animation raises the folded wing out of the floor, drops it open
  // like a drawbridge, grows the walls, rains the toys in and spins the flippers into place.
  buildWings() {
    const C = this.theme.colors;
    this.wings = [0, 1].map((i) => {
      const def = buildWing(i);
      const off = WING_OFFSETS[i];
      const innerX = i === 0 ? off + WING_W : off;
      const hinge = new THREE.Group();
      hinge.position.set(innerX - OX, 0, 0);
      const content = new THREE.Group();
      content.position.set(off - innerX + OX, 0, 0);
      hinge.add(content);
      this.root.add(hinge);
      hinge.visible = false;

      // playfield slab
      const texW = this.quality === 'high' ? 1024 : 512;
      const tex = new THREE.CanvasTexture(paintWing(def, this.theme, texW));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      const pfMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.28, metalness: 0, envMapIntensity: 0.5, emissive: new THREE.Color(0xffffff), emissiveMap: tex, emissiveIntensity: 0 });
      const pf = new THREE.Mesh(new THREE.PlaneGeometry(def.W, def.H + 40), pfMat);
      pf.rotation.x = -Math.PI / 2;
      pf.position.set(def.W / 2 - OX, 0, OY - (def.H - 40) / 2);
      const under = new THREE.Mesh(new THREE.BoxGeometry(def.W + 16, 26, def.H + 50), this.mats.cabinet);
      under.position.set(def.W / 2 - OX, -13.5, OY - (def.H - 40) / 2);
      const edgeMat = new THREE.MeshBasicMaterial({ color: hdr(i === 0 ? C.trim : C.trim2, 2.6) });
      const edgeGeo = new THREE.BoxGeometry(def.W + 18, 3, 3);
      const edgeF = new THREE.Mesh(edgeGeo, edgeMat);
      edgeF.position.set(def.W / 2 - OX, 0.5, OY + 42);
      const sideGeo = new THREE.BoxGeometry(3, 3, def.H + 52);
      const edgeL = new THREE.Mesh(sideGeo, edgeMat);
      edgeL.position.set(-OX - 9, 0.5, OY - (def.H - 40) / 2);
      const edgeR = edgeL.clone();
      edgeR.position.x = def.W - OX + 9;
      content.add(under, pf, edgeF, edgeL, edgeR);

      const ctx = Object.create(this);
      ctx.table = def;
      ctx.root = content;
      let mark = content.children.length;
      ctx.buildWalls();
      const walls = content.children.slice(mark);
      mark = content.children.length;
      ctx.buildPosts();
      ctx.buildSlings();
      ctx.buildBumpers();
      ctx.buildTargets();
      const items = content.children.slice(mark).map((o, k) => ({ o, y: o.position.y, k }));
      ctx.buildFlippers();
      return {
        i, def, hinge, content, pfMat, edgeMat, walls, items,
        flipperViews: ctx.flipperViews, bumperViews: ctx.bumperViews, slingViews: ctx.slingViews,
        standupViews: ctx.standupViews, dropViews: ctx.dropViews,
        landed: false,
      };
    });
  }

  updateWings(game, realDt) {
    if (!this.wings) return;
    const e = game.expansion();
    const lu = game.levelUp;
    const t = this.time;
    // main cabinet side rails duck out of the way first
    const rails = smoothstep(clamp(e / 0.16, 0, 1));
    for (const r of this.sideRails) r.m.position.y = r.y - rails * 95;
    for (const W of this.wings) {
      const vis = e > 0.002;
      W.hinge.visible = vis;
      if (!vis) { W.landed = false; continue; }
      const sign = W.i === 0 ? -1 : 1;
      const rise = smoothstep(clamp(e / 0.2, 0, 1));
      const u = clamp((e - 0.17) / 0.3, 0, 1);
      const unfold = easeOutBack(u);
      W.hinge.position.y = lerp(-760, 0, rise);
      W.hinge.rotation.z = sign * (Math.PI / 2) * (1 - unfold);
      if (u >= 1 && !W.landed && lu && lu.phase === 'build') {
        W.landed = true;
        const v = new THREE.Vector3();
        for (let k = 0; k < 5; k += 1) {
          const gx = WING_OFFSETS[W.i] + (k + 0.5) * (WING_W / 5);
          this.sparks.burst(toWorld(gx, 30 + k * 150, 4, v), this.theme.colors.trim, 8, 380, 120);
        }
        this.landedPulse = 1;
      }
      const wallsK = smoothstep(clamp((e - 0.44) / 0.18, 0, 1));
      for (const m of W.walls) {
        m.visible = wallsK > 0.01;
        m.scale.y = Math.max(0.01, wallsK);
      }
      const n = W.items.length;
      for (const it of W.items) {
        const k0 = 0.56 + (it.k / Math.max(1, n)) * 0.2;
        const k = clamp((e - k0) / 0.12, 0, 1);
        it.o.visible = k > 0.01;
        it.o.position.y = it.y + (1 - easeOutBounce(k)) * 380;
      }
      const fk = smoothstep(clamp((e - 0.8) / 0.14, 0, 1));
      const world = lu ? lu.boards[W.i].world : null;
      W.flipperViews.forEach((v, j) => {
        const f = world ? world.flippers[j] : W.def.flippers[j];
        const ang = world ? f.angle : f.rest;
        v.g.rotation.y = ang + (1 - fk) * sign * Math.PI * 2;
        v.g.scale.setScalar(Math.max(0.01, fk));
        v.g.visible = fk > 0.01;
        if (world) v.rubberMat.emissiveIntensity = f.pressed ? 0.8 : 0.25;
      });
      // neon: chase while building, steady pulse in the bonus, flare as it collapses
      const bonus = lu && lu.phase === 'bonus';
      const chase = bonus ? 0.6 + 0.4 * Math.sin(t * 6 + W.i * 3) : 1.4 + Math.sin(t * 22) * 0.8;
      const col = new THREE.Color(W.i === 0 ? this.theme.colors.trim : this.theme.colors.trim2);
      W.edgeMat.color.copy(col).multiplyScalar(2.2 * chase * smoothstep(clamp((e - 0.35) / 0.2, 0, 1)) + 0.2);
      W.pfMat.emissiveIntensity = (bonus ? 0.08 : 0.25) * smoothstep(clamp((e - 0.4) / 0.3, 0, 1));
      if (!world) continue;
      world.bumpers.forEach((b, j) => {
        const v = W.bumperViews[j];
        const k = b.flash;
        v.ring.position.y = 20 - k * 9;
        v.capMat.emissiveIntensity = 0.4 + k * 3;
        v.skirtMat.emissiveIntensity = 0.5 + k * 4;
        v.top.material.color.copy(v.base).multiplyScalar(1.4 + k * 4);
        v.topRing.material.color.setScalar(1.4 + k * 5);
      });
      world.slings.forEach((sl, j) => {
        const v = W.slingViews[j];
        v.plasticMat.emissiveIntensity = 0.35 + sl.flash * 2.5;
        v.rubberMat.emissiveIntensity = sl.flash * 1.5;
      });
      world.standups.forEach((st, j) => {
        W.standupViews[j].mat.emissiveIntensity = 0.6 + Math.sin(t * 8 + j) * 0.3 + st.flash * 4;
      });
      if (e < 0.999) continue;
      world.drops.forEach((d, j) => {
        const v = W.dropViews[j];
        v.mesh.position.y = v.baseY - d.anim * 28;
        v.mesh.visible = d.anim < 0.98;
      });
    }
    void realDt;
  }

  // ---------------------------------------------------------------- LEVEL UP boards (shared)
  /** Build a board's toys into `content` with the main-table builders (prototype-linked ctx). */
  buildBoardItems(def, content) {
    const ctx = Object.create(this);
    ctx.table = def;
    ctx.root = content;
    let mark = content.children.length;
    ctx.buildWalls();
    const walls = content.children.slice(mark);
    mark = content.children.length;
    ctx.buildPosts();
    ctx.buildSlings();
    ctx.buildBumpers();
    ctx.buildTargets();
    ctx.buildGates();
    ctx.buildHoles();
    const movers = new Set(ctx.moverViews.map((v) => v.g));
    const items = content.children.slice(mark).filter((o) => !movers.has(o)).map((o, k) => ({ o, y: o.position.y, k }));
    ctx.buildFlippers();
    return {
      def, walls, items, off: {},
      flipperViews: ctx.flipperViews, bumperViews: ctx.bumperViews, slingViews: ctx.slingViews, standupViews: ctx.standupViews,
      dropViews: ctx.dropViews, moverViews: ctx.moverViews, gateViews: ctx.gateViews, holeViews: ctx.holeViews,
    };
  }

  /** Transform-in staging for a board: walls grow, toys rain in, flippers spin into place. */
  stageBoard(B, e, w0, sign, world) {
    const wallsK = smoothstep(clamp((e - w0) / 0.12, 0, 1));
    for (const m of B.walls) {
      m.visible = wallsK > 0.01;
      m.scale.y = Math.max(0.01, wallsK);
    }
    const n = B.items.length;
    for (const it of B.items) {
      const k0 = w0 + 0.08 + (it.k / Math.max(1, n)) * 0.14;
      const k = clamp((e - k0) / 0.1, 0, 1);
      it.o.visible = k > 0.01;
      it.o.position.y = it.y + (1 - easeOutBounce(k)) * 320;
    }
    const fk = smoothstep(clamp((e - (w0 + 0.25)) / 0.1, 0, 1));
    const fo = B.off.flippers || 0;
    B.flipperViews.forEach((v, j) => {
      const f = world ? world.flippers[fo + j] : B.def.flippers[j];
      v.g.rotation.y = (world ? f.angle : f.rest) + (1 - fk) * sign * Math.PI * 2;
      v.g.scale.setScalar(Math.max(0.01, fk));
      v.g.visible = fk > 0.01;
      if (world) v.rubberMat.emissiveIntensity = f.pressed ? 0.8 : 0.25;
    });
  }

  /** Live toy state from a board's physics world (`B.off` maps the board's part into the world). */
  updateBoardViews(B, world, t, settled) {
    const o = B.off;
    B.bumperViews.forEach((v, j) => {
      const k = world.bumpers[(o.bumpers || 0) + j].flash;
      v.ring.position.y = 20 - k * 9;
      v.capMat.emissiveIntensity = 0.4 + k * 3;
      v.skirtMat.emissiveIntensity = 0.5 + k * 4;
      v.top.material.color.copy(v.base).multiplyScalar(1.4 + k * 4);
      v.topRing.material.color.setScalar(1.4 + k * 5);
    });
    B.slingViews.forEach((v, j) => {
      const sl = world.slings[(o.slings || 0) + j];
      v.plasticMat.emissiveIntensity = 0.35 + sl.flash * 2.5;
      v.rubberMat.emissiveIntensity = sl.flash * 1.5;
    });
    B.standupViews.forEach((v, j) => {
      const st = world.standups[(o.standups || 0) + j];
      v.mat.emissiveIntensity = 0.6 + Math.sin(t * 8 + j) * 0.3 + st.flash * 4;
    });
    B.gateViews.forEach((v, j) => { v.flap.rotation.x = -Math.abs(world.gates[(o.gates || 0) + j].swing) * 1.2; });
    B.holeViews.forEach((v, j) => { v.ringMat.color.copy(v.base).multiplyScalar(1.6 + Math.sin(t * 6 + j) * 0.8); });
    B.moverViews.forEach((v, j) => {
      const m = world.movers[(o.movers || 0) + j];
      toWorld(m.x, m.y, -m.sink * 46, v.g.position);
      v.g.rotation.z = Math.sin(t * 2.2) * 0.05 + m.sink * 0.5;
      v.g.visible = m.sink < 0.98;
      v.sailMat.emissiveIntensity = 0.7 + m.flash * 3;
    });
    if (!settled) return;
    B.dropViews.forEach((v, j) => {
      const d = world.drops[(o.drops || 0) + j];
      v.mesh.position.y = v.baseY - d.anim * 28;
      v.mesh.visible = d.anim < 0.98;
    });
  }

  /** Board group pivoting about its centre, with content placed so local table coords land at (offX, offY). */
  boardPivot(offX, offY, cx, cy) {
    const pivot = new THREE.Group();
    toWorld(offX + cx, offY + cy, 0, pivot.position);
    const content = new THREE.Group();
    content.position.set(offX - pivot.position.x, 0, -offY - pivot.position.z);
    pivot.add(content);
    pivot.visible = false;
    this.scene.add(pivot);
    return { pivot, content };
  }

  boardTexture(cv) {
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  // ---------------------------------------------------------------- LEVEL UP: BROADSIDE (pirate)
  // The enemy ship surfaces out of the sea beyond the backboard (which sinks out of the way),
  // bow-up and rolling, then settles; her deck grows its rails and toys and the galleon sails in.
  buildDeck() {
    const C = this.theme.colors;
    const def = buildDeck();
    const y0 = -40, y1 = DECK_H;
    const { pivot, content } = this.boardPivot(DECK_OFFSET.x, DECK_OFFSET.y, def.W / 2, (y0 + y1) / 2);
    const outline = [[-4, y0], [-4, 380]];
    for (let k = 1; k < 24; k += 1) {
      const a = Math.PI - (k / 24) * Math.PI;
      outline.push([205 + Math.cos(a) * 209, 380 + Math.sin(a) * 209]);
    }
    outline.push([414, 380], [414, y0]);
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    const deckGeo = new THREE.ShapeGeometry(shape);
    const pos = deckGeo.attributes.position, uv = deckGeo.attributes.uv;
    for (let i = 0; i < pos.count; i += 1) uv.setXY(i, pos.getX(i) / def.W, (pos.getY(i) - y0) / (y1 - y0));
    deckGeo.rotateX(-Math.PI / 2);
    deckGeo.translate(-OX, 0, OY);
    const tex = this.boardTexture(paintDeck(def, this.theme, this.quality === 'high' ? 1024 : 512, y0, y1));
    const pfMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0, envMapIntensity: 0.4 });
    const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: 70, bevelEnabled: true, bevelSize: 6, bevelThickness: 6, bevelSegments: 2 });
    hullGeo.translate(0, 0, -84);
    hullGeo.rotateX(-Math.PI / 2);
    hullGeo.translate(-OX, 0, OY);
    const hull = new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({ color: 0x2a170b, roughness: 0.65 }));
    const edgeMat = new THREE.MeshBasicMaterial({ color: hdr(C.gold, 2.2) });
    const edge = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outline.map(([x, y]) => toWorld(x, y, 1))), 160, 1.8, 6, false), edgeMat);
    content.add(hull, new THREE.Mesh(deckGeo, pfMat), edge);
    // stern chasers pointing back at your table, and the jolly roger at the bow
    const iron = new THREE.MeshStandardMaterial({ color: 0x1f2328, metalness: 0.8, roughness: 0.35 });
    const cannons = [70, 340].map((x) => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(7, 10, 54, 14), iron);
      c.rotation.x = Math.PI / 2;
      toWorld(x, y0 - 14, 14, c.position);
      content.add(c);
      return c;
    });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.5, 150, 8), this.mats.darkChrome);
    toWorld(205, 596, 75, pole.position);
    const flagMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: new THREE.Color(C.accent), emissiveIntensity: 0.25, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(56, 34, 8, 1), flagMat);
    toWorld(205 + 30, 596, 130, flag.position);
    content.add(pole, flag);
    const B = this.buildBoardItems(def, content);
    // she's the star of the deck: a bigger galleon than the one on your own table
    for (const v of B.moverViews) { v.g.scale.setScalar(1.7); v.scale = 1.7; }
    // the sea the ship rises out of
    const seaMat = new THREE.MeshStandardMaterial({ color: 0x07343c, roughness: 0.12, metalness: 0.2, envMapIntensity: 1.1, transparent: true, opacity: 0, emissive: new THREE.Color(C.primary), emissiveIntensity: 0.05 });
    // open water all around: your table becomes a ship too
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), seaMat);
    sea.rotation.x = -Math.PI / 2;
    toWorld(265, 900, -34, sea.position);
    sea.visible = false;
    this.scene.add(sea);
    this.deckView = { def, pivot, content, B, sea, seaMat, edgeMat, flag, cannons, breached: false };
  }

  updateDeck(game, realDt) {
    const D = this.deckView;
    if (!D) return;
    const e = game.expansion();
    const lu = game.levelUp;
    const t = this.time;
    const bbK = smoothstep(clamp(e / 0.18, 0, 1));
    for (const r of this.backboard) r.m.position.y = r.y - bbK * 280;
    for (const r of this.sideRails) r.m.position.y = r.y - bbK * 95;
    const vis = e > 0.002;
    D.pivot.visible = vis;
    D.sea.visible = vis;
    if (!vis) { D.breached = false; return; }
    D.seaMat.opacity = 0.92 * smoothstep(clamp(e / 0.14, 0, 1));
    D.sea.position.y = -34 + Math.sin(t * 1.3) * 3;
    const r = clamp((e - 0.12) / 0.42, 0, 1);
    const settle = 1 - r;
    D.pivot.position.y = lerp(-560, 0, easeOutBack(r));
    D.pivot.rotation.x = settle * settle * 0.45;
    D.pivot.rotation.z = Math.sin(r * Math.PI * 4) * 0.1 * settle;
    if (r > 0.42 && !D.breached && lu && lu.phase === 'build') {
      D.breached = true;
      const v = new THREE.Vector3();
      for (let k = 0; k < 9; k += 1) {
        const a = (k / 8) * Math.PI;
        const x = DECK_OFFSET.x + 205 - Math.cos(a) * 230, y = DECK_OFFSET.y + 300 + Math.sin(a) * 300;
        this.sparks.burst(toWorld(x, y, 0, v), 0xc8f7ff, 12, 520, 520);
      }
      this.flash(265, 1300, this.theme.colors.primary, 2.5);
    }
    if (r < 0.2) D.breached = false;
    const world = lu ? lu.boards[0].world : null;
    this.stageBoard(D.B, e, 0.54, 1, world);
    const bonus = lu && lu.phase === 'bonus';
    if (world) this.updateBoardViews(D.B, world, t, e >= 0.999);
    // the enemy galleon sails in from starboard once the deck is dressed, and out as it folds
    const sail = 1 - smoothstep(clamp((e - 0.72) / 0.2, 0, 1));
    for (const v of D.B.moverViews) {
      if (!world) toWorld(D.def.movers[0].x0, D.def.movers[0].y, 0, v.g.position);
      v.g.position.x += sail * 460;
      v.g.visible = v.g.visible && e > 0.7;
    }
    D.flag.rotation.y = Math.sin(t * 3) * 0.25;
    const glow = bonus ? 0.7 + 0.3 * Math.sin(t * 5) : 1.3 + Math.sin(t * 18) * 0.6;
    D.edgeMat.color.set(this.theme.colors.gold).multiplyScalar(2 * glow * smoothstep(clamp((e - 0.4) / 0.2, 0, 1)) + 0.15);
    void realDt;
  }

  // ---------------------------------------------------------------- LEVEL UP: THE SUMMIT (lodge)
  // The whole main table sinks into the ground; three snowfield tiers punch up out of it one after
  // another, the ridge first, then the mountain's peak, and the chairlifts start running.
  buildSummit() {
    const C = this.theme.colors;
    const def = buildSummit();
    const off = {};
    const rock = new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: 0.85 });
    const pine = new THREE.MeshStandardMaterial({ color: 0x0f3a24, roughness: 0.8 });
    const snow = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.6, emissive: new THREE.Color(0x9fb8d8), emissiveIntensity: 0.12 });
    const tiers = def.parts.map((part, k) => {
      const y0 = k === 0 ? -40 : k * SUMMIT_TIER, y1 = k === 2 ? def.H : (k + 1) * SUMMIT_TIER;
      const { pivot, content } = this.boardPivot(SUMMIT_OFFSET.x, SUMMIT_OFFSET.y, part.W / 2, (y0 + y1) / 2);
      const tex = this.boardTexture(paintSummitTier(part, this.theme, k, this.quality === 'high' ? 1024 : 512, y0, y1));
      const pfMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0, envMapIntensity: 0.12 });
      const pf = new THREE.Mesh(new THREE.PlaneGeometry(part.W, y1 - y0), pfMat);
      pf.rotation.x = -Math.PI / 2;
      toWorld(part.W / 2, (y0 + y1) / 2, 0, pf.position);
      const under = new THREE.Mesh(new THREE.BoxGeometry(part.W + 30, 90, y1 - y0), rock);
      toWorld(part.W / 2, (y0 + y1) / 2, -46, under.position);
      const edgeMat = new THREE.MeshBasicMaterial({ color: hdr(C.trim, 2.2) });
      const edgeF = new THREE.Mesh(new THREE.BoxGeometry(part.W + 30, 3, 3), edgeMat);
      toWorld(part.W / 2, y0, 1, edgeF.position);
      content.add(under, pf, edgeF);
      // pines on the slopes either side, snow-capped
      for (let n = 0; n < 4; n += 1) {
        for (const x of [-34, part.W + 34]) {
          const y = y0 + 60 + n * ((y1 - y0 - 100) / 3) + (x < 0 ? 0 : 40);
          const h = 60 + ((n * 37 + k * 11) % 30);
          const tree = new THREE.Mesh(new THREE.ConeGeometry(17, h, 7), pine);
          toWorld(x, y, h / 2, tree.position);
          const cap = new THREE.Mesh(new THREE.ConeGeometry(8, h * 0.32, 7), snow);
          toWorld(x, y, h * 0.86, cap.position);
          content.add(tree, cap);
        }
      }
      let peak = null;
      if (k === 2) {
        peak = new THREE.Group();
        const body = new THREE.Mesh(new THREE.ConeGeometry(250, 330, 9), rock);
        body.position.y = 165;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(118, 156, 9), snow);
        cap.position.y = 252;
        peak.add(body, cap);
        toWorld(part.W / 2, def.H + 170, -10, peak.position);
        content.add(peak);
        const h = part.holes[0];
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 70, 6), this.mats.chrome);
        toWorld(h.x + 30, h.y + 10, 35, pole.position);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(30, 18), new THREE.MeshBasicMaterial({ color: hdr(C.gold, 1.8), side: THREE.DoubleSide }));
        toWorld(h.x + 46, h.y + 10, 60, flag.position);
        content.add(pole, flag);
      }
      const B = this.buildBoardItems(part, content);
      B.off = { ...off };
      for (const key of ['flippers', 'bumpers', 'slings', 'standups', 'drops', 'gates', 'holes', 'movers']) off[key] = (off[key] || 0) + part[key].length;
      return { k, pivot, B, edgeMat, landed: false };
    });
    // chairlifts: a cable from each tier's scoop up to the drop point of the tier above
    const cableMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
    const towerMat = this.mats.darkChrome;
    const lifts = [0, 1].map((k) => {
      const h = def.parts[k].holes[0];
      const a = toWorld(SUMMIT_OFFSET.x + h.x, h.y, 120), d = SUMMIT_DROP(k + 1);
      const b = toWorld(SUMMIT_OFFSET.x + d.x, d.y + 40, 120);
      const g = new THREE.Group();
      const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 1.2, 5, false), cableMat);
      g.add(cable);
      for (const p of [a, b]) {
        const tw = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 120, 8), towerMat);
        tw.position.set(p.x, 60, p.z);
        g.add(tw);
      }
      const chairs = [0, 1, 2, 3].map(() => {
        const c = new THREE.Group();
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 18, 5), towerMat);
        rod.position.y = -9;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(18, 3, 11), new THREE.MeshStandardMaterial({ color: C.accent, emissive: new THREE.Color(C.accent), emissiveIntensity: 0.4 }));
        seat.position.y = -18;
        c.add(rod, seat);
        g.add(c);
        return c;
      });
      g.visible = false;
      this.scene.add(g);
      return { g, a, b, chairs };
    });
    // light snowfall over the mountain
    const NF = 420;
    const flakes = new Float32Array(NF * 3);
    const seed = new Float32Array(NF);
    for (let i = 0; i < NF; i += 1) {
      toWorld(-40 + Math.random() * 620, -80 + Math.random() * 1800, Math.random() * 420, this._v || (this._v = new THREE.Vector3()));
      flakes[i * 3] = this._v.x; flakes[i * 3 + 1] = this._v.y; flakes[i * 3 + 2] = this._v.z;
      seed[i] = Math.random() * 100;
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(flakes, 3));
    const flakeTex = new THREE.CanvasTexture(radialTexture(32, [[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]));
    const snowMat = new THREE.PointsMaterial({ size: 7, map: flakeTex, transparent: true, opacity: 0, depthWrite: false, color: 0xe8f1ff });
    const snowfall = new THREE.Points(fg, snowMat);
    snowfall.frustumCulled = false;
    snowfall.visible = false;
    this.scene.add(snowfall);
    this.summitView = { def, tiers, lifts, snowfall, snowMat, seed, floorBase: this.floor.material.color.clone() };
  }

  updateSummit(game, realDt) {
    const S = this.summitView;
    if (!S) return;
    const e = game.expansion();
    const lu = game.levelUp;
    const t = this.time;
    const sink = smoothstep(clamp((e - 0.02) / 0.3, 0, 1));
    this.root.position.y = -sink * 820;
    this.root.rotation.x = sink * 0.06;
    this.root.visible = sink < 0.995;
    const vis = e > 0.002;
    const world = lu ? lu.boards[0].world : null;
    const bonus = lu && lu.phase === 'bonus';
    const v = new THREE.Vector3();
    for (const T of S.tiers) {
      T.pivot.visible = vis;
      if (!vis) { T.landed = false; continue; }
      const r = clamp((e - (0.24 + T.k * 0.11)) / 0.22, 0, 1);
      T.pivot.position.y = lerp(-760, 0, easeOutBack(r));
      T.pivot.rotation.x = (1 - r) * (1 - r) * 0.5;
      if (r >= 1 && !T.landed && lu && lu.phase === 'build') {
        T.landed = true;
        for (let n = 0; n < 6; n += 1) {
          const x = SUMMIT_OFFSET.x + (n + 0.5) * (470 / 6);
          this.sparks.burst(toWorld(x, T.k * SUMMIT_TIER + 20, 6, v), 0xffffff, 10, 420, 260);
        }
        this.flash(265, T.k * SUMMIT_TIER + 250, 0xdbeafe, 1.6);
      }
      if (r <= 0) T.landed = false;
      this.stageBoard(T.B, e, 0.58 + T.k * 0.04, T.k % 2 ? -1 : 1, world);
      if (world) this.updateBoardViews(T.B, world, t, e >= 0.999);
      const glow = bonus ? 0.6 + 0.4 * Math.sin(t * 4 + T.k) : 1.3 + Math.sin(t * 16 + T.k) * 0.6;
      T.edgeMat.color.set(this.theme.colors.trim).multiplyScalar(2 * glow * smoothstep(clamp((e - 0.4) / 0.2, 0, 1)) + 0.1);
    }
    // the ground turns to a moonlit snowfield and it starts to snow
    this.floor.material.color.copy(S.floorBase).lerp(new THREE.Color(0x172133), smoothstep(clamp(e / 0.4, 0, 1)));
    const sk = smoothstep(clamp((e - 0.4) / 0.4, 0, 1));
    S.snowfall.visible = sk > 0.01;
    S.snowMat.opacity = 0.75 * sk;
    if (S.snowfall.visible) {
      const pa = S.snowfall.geometry.attributes.position;
      const arr = pa.array;
      for (let i = 0; i < S.seed.length; i += 1) {
        arr[i * 3 + 1] -= realDt * (35 + (S.seed[i] % 1) * 45);
        arr[i * 3] += Math.sin(t * 0.8 + S.seed[i]) * realDt * 12;
        if (arr[i * 3 + 1] < -10) arr[i * 3 + 1] += 430;
      }
      pa.needsUpdate = true;
    }
    const lk = smoothstep(clamp((e - 0.88) / 0.1, 0, 1));
    for (const L of S.lifts) {
      L.g.visible = lk > 0.01;
      L.g.scale.y = Math.max(0.01, lk);
      L.chairs.forEach((c, i) => {
        const u = (t * 0.12 + i / L.chairs.length) % 1;
        c.position.lerpVectors(L.a, L.b, u);
        c.rotation.z = Math.sin(t * 2 + i) * 0.08;
      });
    }
    void realDt;
  }

  // ---------------------------------------------------------------- per frame
  ensureBalls(n) {
    while (this.ballMeshes.length < n) {
      const mesh = new THREE.Mesh(this.ballGeo, this.mats.ball);
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(46, 46), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false }));
      sh.rotation.x = -Math.PI / 2;
      sh.renderOrder = 1;
      this.scene.add(mesh, sh);
      this.ballMeshes.push({ mesh, sh });
    }
  }

  ballWorld(b, out = new THREE.Vector3()) {
    let z = b.z + BALL_R;
    if (b.mode === 'held') z = BALL_R - 9;
    if (b.mode === 'free' && b.y < 26 && (b.wing || b.x < 490)) z -= (26 - b.y) * 1.3;
    return toWorld(b.x, b.y, z, out);
  }

  onEvent(e) {
    const C = this.theme.colors;
    const v = new THREE.Vector3();
    switch (e.type) {
      case 'bumper':
        this.sparks.burst(toWorld(e.x, e.y, 30, v), C.bumperCap, 10, 380, 200);
        break;
      case 'sling':
        this.sparks.burst(toWorld(e.x, e.y, 14, v), C.secondary, 6, 300, 140);
        break;
      case 'drop':
      case 'standup':
      case 'mover':
        this.sparks.burst(toWorld(e.x, e.y, 14, v), C.accent, 8, 320, 160);
        break;
      case 'jackpot':
      case 'superJackpot':
      case 'missionComplete':
      case 'skillShot':
        this.sparks.burst(toWorld(e.x, e.y, 40, v), C.gold, 40, 700, 520);
        this.flash(e.x, e.y, C.gold, 2.5);
        break;
      case 'vault':
        this.vault.pulse = 1;
        this.sparks.burst(toWorld(250, 700, 40, v), C.gold, e.kind === 'vault' ? 14 : 36, 520, 500);
        this.flash(250, 700, C.gold, e.kind === 'vault' ? 1.2 : 3);
        break;
      case 'vaultOpen':
        this.vault.pulse = 1;
        this.flash(250, 680, C.primary, 1.5);
        break;
      case 'kickback':
        this.kickbackView.fire = 1;
        this.flash(30, 150, C.gold, 1.8);
        break;
      case 'rampMade':
        this.rampPulse = this.rampPulse || {};
        this.rampPulse[e.rampId] = 1;
        break;
      case 'eject':
        this.vault.pulse = Math.max(this.vault.pulse, 0.6);
        break;
      // LEVEL UP: BROADSIDE / THE SUMMIT
      case 'cannon':
        this.sparks.burst(toWorld(e.x, e.y, 30, v), 0xffb347, 26, 620, 420);
        this.flash(e.x, e.y, 0xffb347, 2.4);
        break;
      case 'cannonLand':
        this.sparks.burst(toWorld(e.x, e.y, 10, v), 0xd6b27a, 16, 420, 220);
        break;
      case 'enemyCannon':
        this.sparks.burst(toWorld(e.x, e.y, 40, v), 0xff7a3d, 22, 560, 380);
        this.flash(e.x, e.y, 0xff7a3d, 2);
        break;
      case 'shipSunk':
        this.sparks.burst(toWorld(e.x, e.y, 20, v), 0xc8f7ff, 50, 760, 620);
        this.sparks.burst(toWorld(e.x, e.y, 30, v), C.gold, 30, 600, 500);
        this.flash(e.x, e.y, C.gold, 3);
        break;
      case 'lift':
        this.sparks.burst(toWorld(e.x, e.y, 20, v), C.accent, 18, 420, 360);
        this.flash(e.x, e.y, C.accent, 1.5);
        break;
      case 'summit':
        this.sparks.burst(toWorld(e.x, e.y, 30, v), C.gold, 50, 760, 600);
        this.sparks.burst(toWorld(e.x, e.y, 30, v), 0xffffff, 30, 560, 520);
        this.flash(e.x, e.y, C.gold, 3);
        break;
      case 'flightLand':
        this.sparks.burst(toWorld(e.x, e.y, 8, v), e.style === 'summit' ? 0xffffff : C.secondary, 8, 300, 160);
        break;
      default:
        break;
    }
  }

  flash(x, y, color, k) {
    toWorld(x, y, 90, this.flashLight.position);
    this.flashLight.color.set(color);
    this.flashK = Math.max(this.flashK || 0, k);
  }

  update(game, dt, realDt) {
    const w = game.world;
    this.time += realDt;
    const t = this.time;

    // flippers
    w.flippers.forEach((f, i) => {
      const v = this.flipperViews[i];
      v.g.rotation.y = f.angle;
      v.rubberMat.emissiveIntensity = f.pressed ? 0.8 : 0.25;
    });
    // bumpers
    w.bumpers.forEach((b, i) => {
      const v = this.bumperViews[i];
      const k = b.flash;
      v.ring.position.y = 20 - k * 9;
      v.capMat.emissiveIntensity = 0.4 + k * 3;
      v.skirtMat.emissiveIntensity = 0.5 + k * 4;
      v.top.material.color.copy(v.base).multiplyScalar(1.4 + k * 4);
      v.topRing.material.color.setScalar(1.4 + k * 5);
    });
    w.slings.forEach((s, i) => {
      const v = this.slingViews[i];
      v.plasticMat.emissiveIntensity = 0.35 + s.flash * 2.5;
      v.rubberMat.emissiveIntensity = s.flash * 1.5;
    });
    w.standups.forEach((s, i) => {
      const v = this.standupViews[i];
      const lit = game.standups[i];
      v.mat.emissiveIntensity = 0.25 + (lit ? 1.4 : 0) + s.flash * 3;
    });
    w.drops.forEach((d, i) => {
      const v = this.dropViews[i];
      v.mesh.position.y = v.baseY - d.anim * 28;
      v.mesh.visible = d.anim < 0.98;
    });
    w.movers.forEach((m, i) => {
      const v = this.moverViews[i];
      toWorld(m.x, m.y, -m.sink * 46, v.g.position);
      v.g.rotation.z = Math.sin(t * 2.2) * 0.05;
      v.g.visible = m.sink < 0.98;
      v.sailMat.emissiveIntensity = 0.7 + m.flash * 3;
    });
    w.spinners.forEach((s, i) => { this.spinnerViews[i].pivot.rotation.x = s.angle; });
    w.gates.forEach((g, i) => { this.gateViews[i].flap.rotation.x = -g.swing * 1.2; });
    const p = w.plunger;
    this.plungerView.g.position.z = this.plungerView.baseZ + (p.restY - p.tipY);
    const kv = this.kickbackView;
    kv.fire = Math.max(0, kv.fire - realDt * 5);
    kv.mesh.position.z = kv.baseZ - kv.fire * 24;
    kv.mesh.material.emissiveIntensity = (w.kickbackLit ? 0.8 : 0.1) + kv.fire * 3;

    // ramps glow
    this.table.ramps.forEach((r, i) => {
      const pulse = (this.rampPulse && this.rampPulse[r.id]) || 0;
      if (this.rampPulse) this.rampPulse[r.id] = Math.max(0, pulse - realDt * 1.5);
      const v = this.rampFlaps[i];
      v.flapMat.emissiveIntensity = 0.3 + pulse * 2;
      v.edgeMat.color.copy(v.col).multiplyScalar(2.4 + pulse * 5);
    });

    // vault toy
    const V = this.vault;
    V.pulse = Math.max(0, V.pulse - realDt * 0.8);
    const open = game.vaultOpen ? 1 : 0;
    V.open += (open - V.open) * Math.min(1, realDt * 5);
    V.ringMat.color.set(this.theme.colors.gold).multiplyScalar(0.6 + V.open * 1.6 + V.pulse * 4);
    const toy = V.toy;
    if (toy.kind === 'core') {
      V.spin += realDt * (0.8 + V.open * 1.5 + V.pulse * 8);
      toy.core.rotation.y = V.spin;
      toy.core.position.y = 78 + Math.sin(t * 2) * 3 + V.pulse * 10;
      toy.coreMat.emissiveIntensity = 0.8 + V.open * 1.2 + V.pulse * 5;
      toy.ringA.rotation.set(Math.PI / 2 + Math.sin(V.spin) * 0.4, V.spin * 0.7, 0);
      toy.ringB.rotation.set(Math.PI / 2 - 0.5, -V.spin * 0.9, Math.cos(V.spin) * 0.3);
      const s = 1 + V.pulse * 0.6;
      toy.ringA.scale.setScalar(s);
      toy.ringB.scale.setScalar(s * 1.15);
    } else if (toy.kind === 'chest') {
      toy.lidPivot.rotation.x = -(V.open * 0.5 + V.pulse * 1.1);
      toy.gold.material.color.set(this.theme.colors.gold).multiplyScalar(0.6 + V.open + V.pulse * 4);
    } else {
      toy.winMat.color.set(this.theme.colors.gold).multiplyScalar(0.8 + V.open * 1.4 + V.pulse * 4 + Math.sin(t * 7) * 0.08);
    }

    this.updateWings(game, realDt);
    this.updateDeck(game, realDt);
    this.updateSummit(game, realDt);

    // balls (main table, wings, and balls in flight during the LEVEL UP collapse)
    const balls = game.renderBalls(this.rb || (this.rb = []));
    this.ensureBalls(balls.length);
    const v = new THREE.Vector3();
    this.ballMeshes.forEach((bm, i) => {
      const b = balls[i];
      bm.mesh.visible = bm.sh.visible = !!b;
      if (!b) return;
      this.ballWorld(b, v);
      bm.mesh.position.copy(v);
      // fake rolling: rotate about the axis perpendicular to motion
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 1) {
        const ang = (sp * dt) / BALL_R;
        bm.mesh.rotateOnWorldAxis(new THREE.Vector3(-b.vy / sp, 0, -b.vx / sp), -ang);
      }
      const h = b.z;
      bm.sh.position.set(v.x + h * 0.22, 0.6, v.z + h * 0.32);
      const k = 1 + h / 60;
      bm.sh.scale.setScalar(k);
      bm.sh.material.opacity = (b.mode === 'held' ? 0 : 1) / (k * k);
    });

    // lamps (smooth incandescent-ish response)
    const L = game.lamps(t);
    const vals = this.lamps.uniforms.uI.value;
    this.lamps.ids.forEach((id, i) => {
      const target = L[id] || 0;
      const cur = vals[i];
      const rate = target > cur ? 40 : 14;
      vals[i] = cur + (target - cur) * Math.min(1, realDt * rate);
    });

    this.flashK = Math.max(0, (this.flashK || 0) - realDt * 5);
    this.flashLight.intensity = this.flashK * 60000;
    this.sparks.update(realDt);
  }
}

function easeOutBack(x) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeOutBounce(x) {
  const n1 = 7.5625, d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}

function roundedHull(tri, r) {
  // closed outline around three circles of radius r at the triangle corners
  const out = [];
  const n = tri.length;
  const cx = tri.reduce((a, p) => a + p[0], 0) / n, cy = tri.reduce((a, p) => a + p[1], 0) / n;
  let pts = tri.map(([x, y]) => [x, y]);
  // ensure counter-clockwise
  const area = pts.reduce((a, p, i) => a + (p[0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * p[1]), 0);
  if (area < 0) pts = pts.reverse();
  for (let i = 0; i < n; i += 1) {
    const p = pts[i];
    const a0 = Math.atan2(pts[(i + n - 1) % n][1] - p[1], pts[(i + n - 1) % n][0] - p[0]) + Math.PI / 2;
    const a1 = Math.atan2(pts[(i + 1) % n][1] - p[1], pts[(i + 1) % n][0] - p[0]) - Math.PI / 2;
    let start = a0, end = a1;
    while (end < start) end += Math.PI * 2;
    for (let k = 0; k <= 4; k += 1) {
      const a = start + ((end - start) * k) / 4;
      out.push([p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r]);
    }
  }
  void cx; void cy;
  return out;
}
