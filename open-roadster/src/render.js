// Draws the world with three.js. Built once; per frame it only moves things (no allocations, no
// DOM reads). Blocks are drawn by style (glass tower, brick, concrete, shopfront, house,
// corrugated metal, planks, plain box, cylinder, tree top, roof: see styles.js and facades.js),
// one instanced mesh per style, and traffic by vehicle type (vehicles.js), so the whole city is a
// couple of dozen draw calls. Once a chunky block breaks it is drawn as rubble instead (stone,
// timber or crumpled metal, rubble.js + shapes.js), with chips, shards and dust flying off (fx.js).
// The sun casts shadows around each player (Graphics setting), and glass and paint reflect the sky.
// Two players get a split screen: the scene is drawn once per viewport.

import * as THREE from '../vendor/three.module.min.js';
import { SPACING, ROADS, ROAD_HALF, CITY, BOUNDS, rampHeight } from './world.js';
import { solidAt, supportHeight } from './sim.js';
import { STYLES, FACADES, styleOf, houseIds } from './styles.js';
import { facadeBoxGeometry, facadeMaterial } from './facades.js';
import { buildVehicle, sideExtrudeGeometry, PAINT, TAXI_YELLOW, TYPE_SEQUENCE } from './vehicles.js';
import { rubbleKind, rubbleColor, smashEffect, scaled } from './rubble.js';
import { stoneClump, woodClump, metalClump, canopyGeometry, pieceGeometry } from './shapes.js';
import { KINDS as PIECE_KINDS } from './fracture.js';
import { grassTexture, asphaltTexture, pavementTexture, plazaTexture, rubbleTexture } from './textures.js';
import { createFx } from './fx.js';

// `sky` is the horizon (and the fog), `zenith` the top of the sky dome.
const SKY = {
  light: { sky: 0xcfe6f8, zenith: 0x4f9be0, hemiTop: 0xddeeff, hemiBottom: 0x5a7a45, hemi: 1.0, sun: 1.6, sunColor: 0xfff1d6, ground: 0x6f8f5a, dust: 1 },
  dark: { sky: 0x3b4766, zenith: 0x141a30, hemiTop: 0x8090c0, hemiBottom: 0x30402a, hemi: 0.75, sun: 0.9, sunColor: 0xffc890, ground: 0x2a3326, dust: 0.55 },
};
const SUN_DIR = new THREE.Vector3(0.5, 1, 0.3).normalize();
// default paint for each car slot (an online party can have up to six; the lobby picks colours)
const PLAYER_COLORS = [0xc8141e, 0x1f6fe0, 0x5cc428, 0xf27a12, 0x7b3fe4, 0xf2c418];
const MEDAL_COLORS = { none: 0x52e0ff, bronze: 0xd08a4a, silver: 0xdfe6ee, gold: 0xffcf3a };

export function createView(canvas, world, sim, { antialias = true, onContextLost = null, onContextRestored = null } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias, powerPreference: 'high-performance' });
  } catch {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  }
  let contextLost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    if (onContextLost) onContextLost();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    if (onContextRestored) onContextRestored();
  });
  renderer.setClearColor(SKY.light.sky);
  renderer.setScissorTest(false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const aniso = 1; // texture filtering for the ground, set by the Graphics level (setQuality)
  const groundMaps = [];
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(SKY.light.sky, 150, 450);

  const hemi = new THREE.HemisphereLight(SKY.light.hemiTop, SKY.light.hemiBottom, SKY.light.hemi);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(SKY.light.sunColor, SKY.light.sun);
  sun.position.copy(SUN_DIR);
  scene.add(sun, sun.target);
  // Shadows cover a square around the player (the Graphics setting picks the size, or none).
  // The square moves in whole shadow-map texels so shadow edges don't crawl as you drive.
  let shadowExtent = 70;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
  const sunUp = new THREE.Vector3().crossVectors(SUN_DIR, sunRight);
  const focus = new THREE.Vector3();
  function aimSun(x, y, z) {
    if (!sun.castShadow) return;
    const texel = (shadowExtent * 2) / sun.shadow.mapSize.x;
    focus.set(x, y, z);
    const a = Math.round(focus.dot(sunRight) / texel) * texel;
    const b = Math.round(focus.dot(sunUp) / texel) * texel;
    const c = focus.dot(SUN_DIR);
    focus.copy(sunRight).multiplyScalar(a).addScaledVector(sunUp, b).addScaledVector(SUN_DIR, c);
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(SUN_DIR, 200);
    sun.target.updateMatrixWorld();
  }

  // Sky reflections for glass and paint: a blurred copy of the sky above a plain ground, made
  // lazily on first use for each colour scheme so startup only builds the active scheme once.
  const envs = { light: undefined, dark: undefined };
  function getEnvMap(dark) {
    const key = dark ? 'dark' : 'light';
    if (envs[key] !== undefined) return envs[key];
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      envs[key] = envMapFor(pmrem, dark ? SKY.dark : SKY.light);
      pmrem.dispose();
    } catch {
      envs[key] = null;
    }
    return envs[key];
  }
  function envMapFor(pmrem, s) {
    const g = new THREE.SphereGeometry(1, 32, 16);
    const c = new Float32Array(g.attributes.position.count * 3);
    const top = new THREE.Color(s.zenith), low = new THREE.Color(s.sky), ground = new THREE.Color(s.ground), k = new THREE.Color();
    for (let i = 0; i < g.attributes.position.count; i++) {
      const y = g.attributes.position.getY(i);
      if (y >= 0) k.copy(low).lerp(top, Math.pow(y, 0.6));
      else k.copy(low).lerp(ground, Math.min(1, -y * 6));
      c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const tex = pmrem.fromScene(envScene, 0.04).texture;
    g.dispose();
    return tex;
  }
  const shiny = []; // materials that reflect the sky (swapped with the colour scheme)

  // sky dome: a gradient from the horizon (same colour as the fog) up to a deeper blue.
  // It follows the camera and sits just inside the far plane, drawn first behind everything.
  const skyGeo = new THREE.SphereGeometry(1, 24, 12);
  skyGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(skyGeo.attributes.position.count * 3), 3));
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false }));
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);
  function paintSky(s) {
    const top = new THREE.Color(s.zenith), low = new THREE.Color(s.sky), c = new THREE.Color();
    const p = skyGeo.attributes.position, colr = skyGeo.attributes.color;
    for (let i = 0; i < p.count; i++) {
      c.copy(low).lerp(top, Math.pow(Math.max(0, p.getY(i)), 0.6));
      colr.setXYZ(i, c.r, c.g, c.b);
    }
    colr.needsUpdate = true;
  }
  paintSky(SKY.light);
  function placeSky(camera) {
    sky.position.copy(camera.position);
    sky.scale.setScalar(camera.far * 0.9);
  }

  // ---------------------------------------------------------------- ground, roads, ramps
  // The ground is several flat layers (grass, paving, roads, lane lines). Instead of lifting each
  // a few cm (which flickers from far away), they sit almost flat and a depth offset decides who wins.
  const grassSize = BOUNDS * 2 + 1400;
  const grassMap = grassTexture(aniso);
  groundMaps.push(grassMap);
  grassMap.repeat.set(grassSize / 14, grassSize / 14);
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(grassSize, grassSize), new THREE.MeshLambertMaterial({ map: grassMap }));
  grass.rotation.x = -Math.PI / 2;
  grass.receiveShadow = true;
  scene.add(grass);
  const paved = [];
  const plazas = [];
  for (let i = -ROADS; i < ROADS; i++) {
    for (let j = -ROADS; j < ROADS; j++) {
      const x0 = i * SPACING, z0 = j * SPACING;
      const r = Math.max(i < 0 ? -i - 1 : i, j < 0 ? -j - 1 : j);
      const industrial = r >= 3 && r <= 4 && i >= 1 && j <= -2;
      if (r < CITY || industrial) paved.push([x0, z0, x0 + SPACING, z0 + SPACING]);
    }
  }
  for (const p of world.parks) if (p.kind === 'plaza') plazas.push([p.x - p.half, p.z - p.half, p.x + p.half, p.z + p.half]);
  const pavedMap = pavementTexture(aniso), plazaMap = plazaTexture(aniso), roadMap = asphaltTexture(aniso);
  groundMaps.push(pavedMap, plazaMap, roadMap);
  scene.add(flatQuads(paved, 0.005, 0xffffff, 1, pavedMap, 8));
  scene.add(flatQuads(plazas, 0.006, 0xffffff, 2, plazaMap, 8));

  const roadLen = ROADS * SPACING * 2 + ROAD_HALF * 2;
  const roadQuads = [];
  const dashQuads = [];
  const edgeQuads = [];
  for (let i = -ROADS; i <= ROADS; i++) {
    const c = i * SPACING;
    roadQuads.push([c - ROAD_HALF, -roadLen / 2, c + ROAD_HALF, roadLen / 2]); // along z
    roadQuads.push([-roadLen / 2, c - ROAD_HALF, roadLen / 2, c + ROAD_HALF]); // along x
    for (let s = -roadLen / 2; s < roadLen / 2; s += 8) {
      const m = s + 2;
      if (Math.abs(m - Math.round(m / SPACING) * SPACING) < ROAD_HALF + 2) continue; // not across intersections
      dashQuads.push([c - 0.15, s, c + 0.15, s + 4]);
      dashQuads.push([s, c - 0.15, s + 4, c + 0.15]);
    }
    // solid white edge lines, broken at the crossings
    for (let k = -ROADS; k < ROADS; k++) {
      const a = k * SPACING + ROAD_HALF, b = (k + 1) * SPACING - ROAD_HALF;
      for (const e of [-1, 1]) {
        const o = c + e * (ROAD_HALF - 0.45);
        edgeQuads.push([o - 0.1, a, o + 0.1, b]);
        edgeQuads.push([a, o - 0.1, b, o + 0.1]);
      }
    }
  }
  scene.add(flatQuads(roadQuads, 0.01, 0xffffff, 3, roadMap, 10));
  scene.add(flatQuads(dashQuads, 0.012, 0xf2d15c, 4));
  scene.add(flatQuads(edgeQuads, 0.012, 0xeeeeea, 4));

  const rampMesh = new THREE.Mesh(rampGeometry(world.ramps), new THREE.MeshLambertMaterial({ color: 0xe0a030 }));
  rampMesh.castShadow = rampMesh.receiveShadow = true;
  scene.add(rampMesh);

  // distant hills so the edge of the map isn't a cliff into the sky
  const hillMat = new THREE.MeshLambertMaterial({ color: 0x4f7f3f, flatShading: true });
  const hillGeo = new THREE.ConeGeometry(1, 1, 7);
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r = BOUNDS + 140 + ((i * 37) % 70);
    const h = new THREE.Mesh(hillGeo, hillMat);
    h.scale.set(100 + ((i * 53) % 60), 45 + ((i * 29) % 50), 100 + ((i * 41) % 60));
    h.position.set(Math.cos(a) * r, h.scale.y / 2, Math.sin(a) * r);
    scene.add(h);
  }

  // ---------------------------------------------------------------- blocks (+ debris), by style
  const blocks = world.blocks;
  const facadeGeo = facadeBoxGeometry();
  const geos = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 14),
    blob: canopyGeometry(),
    roof: roofGeometry(),
  };
  const mats = {
    box: new THREE.MeshLambertMaterial(),
    cyl: new THREE.MeshLambertMaterial(),
    blob: new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true }),
    roof: new THREE.MeshLambertMaterial({ flatShading: true }),
  };
  for (const f of FACADES) {
    geos[f] = facadeGeo;
    mats[f] = facadeMaterial(f);
    shiny.push(mats[f]);
  }
  const houses = houseIds(world);
  const counts = Object.fromEntries(STYLES.map((s) => [s, 0]));
  // rubble: what each chunky block is drawn as once it breaks, one instanced mesh per kind
  const RUBBLE = ['stone', 'wood', 'metal'];
  const rubbleCap = { stone: 0, wood: 0, metal: 0 };
  blocks.forEach((b, i) => {
    b.style = styleOf(b, houses);
    b.mi = counts[b.style];
    counts[b.style] += 1;
    b.rk = rubbleKind(b, b.style);
    if (b.rk) rubbleCap[b.rk] += 1;
    b.ri = -1; // rubble slot, once broken
    b.fxd = false; // smash effects done
    b.pvy = 0; // last vertical speed seen (for landing dust)
    // a quarter turn (or half turn, for long blocks) so neighbouring heaps don't look the same
    b.ryo = (Math.abs(b.hx - b.hz) < 0.05 ? (i % 4) : (i % 2) * 2) * (Math.PI / 2);
  });
  const meshes = {};
  const styleRange = {};
  for (const s of STYLES) {
    const mesh = new THREE.InstancedMesh(geos[s], mats[s], Math.max(1, counts[s]));
    mesh.count = counts[s];
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = s !== 'blob';
    meshes[s] = mesh;
    styleRange[s] = { mesh, lo: Infinity, hi: -1 };
    scene.add(mesh);
  }
  const rubbleGeo = { stone: stoneClump(), wood: woodClump(), metal: metalClump() };
  const rubble = {};
  for (const k of RUBBLE) {
    const mat = new THREE.MeshLambertMaterial({ map: rubbleTexture(k, aniso), vertexColors: true, side: k === 'metal' ? THREE.DoubleSide : THREE.FrontSide });
    const mesh = new THREE.InstancedMesh(rubbleGeo[k], mat, Math.max(1, rubbleCap[k]));
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    rubble[k] = { mesh, used: 0, lo: Infinity, hi: -1 };
    scene.add(mesh);
  }
  // the pieces blocks shatter into (fracture.js): a few shapes per material, one instanced mesh
  // each, filled in the order pieces appear; when one goes, the last instance moves into its place
  const FR = sim.frags;
  FR.track = true;
  const PIECE_SHAPES = [3, 2, 2]; // stone, wood, metal
  const pieceBase = [];
  const pieceShapes = [];
  PIECE_KINDS.forEach((k, ki) => {
    pieceBase[ki] = pieceShapes.length;
    const mat = new THREE.MeshLambertMaterial({ map: rubbleTexture(k, aniso), vertexColors: true });
    for (let v = 0; v < PIECE_SHAPES[ki]; v++) pieceShapes.push({ k, mat, seed: 41 + v * 17 });
  });
  const pieceMeshes = pieceShapes.map(({ k, mat, seed }) => {
    const mesh = new THREE.InstancedMesh(pieceGeometry(k, seed), mat, FR.max);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(mesh);
    return { mesh, slotOf: new Int32Array(FR.max), lo: Infinity, hi: -1, colors: false };
  });
  const pieceInst = new Int32Array(FR.max).fill(-1);
  const pieceKind = new Int8Array(FR.max).fill(-1);
  const m4b = new THREE.Matrix4();
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const b of blocks) {
    writeBlock(b);
    meshes[b.style].setColorAt(b.mi, col.setHex(b.color));
  }

  function touch(r, i) {
    if (i < r.lo) r.lo = i;
    if (i > r.hi) r.hi = i;
  }
  function flush(r) {
    if (r.hi < 0) return;
    const attr = r.mesh.instanceMatrix;
    attr.clearUpdateRanges();
    attr.addUpdateRange(r.lo * 16, (r.hi - r.lo + 1) * 16);
    attr.needsUpdate = true;
    r.lo = Infinity;
    r.hi = -1;
  }

  // A block has just started to fall or fly: throw chips, shards and dust, and swap a chunky one
  // for a heap of rubble. `budget` keeps a whole tower coming down from flooding the effects.
  let fxBudget = 0;
  function breakApart(b) {
    b.fxd = true;
    // a storey that will shatter falls whole (drawn as itself) and bursts when it lands
    // (if there was no room for its pieces it comes to rest as a heap instead, below)
    if (b.fk && !b.gone && b.active) return;
    if (b.rk && !b.gone) {
      const r = rubble[b.rk];
      b.ri = r.used++;
      r.mesh.count = r.used;
      r.mesh.setColorAt(b.ri, col.setHex(rubbleColor(b, b.rk)));
      r.mesh.instanceColor.needsUpdate = true;
      meshes[b.style].setMatrixAt(b.mi, hidden);
      touch(styleRange[b.style], b.mi);
    }
    smashFx(b, b.gone ? 0.45 : 1);
  }

  /** Chips, shards, dust (sparks, leaves, straw) for a block breaking; `chipShare` < 1 when real pieces fly too. */
  function smashFx(b, chipShare) {
    if (fxBudget <= 0) return;
    const e = smashEffect(b, b.style);
    const L = fx.level;
    const size = Math.min(0.55, 0.18 + Math.min(b.hx, b.hy, b.hz) * 0.15);
    const splinters = b.mat === 'wood' || b.mat === 'crate' || b.mat === 'trunk' || b.mat === 'fence';
    const n = scaled(Math.round(e.chips * chipShare), L);
    if (n) fx.pieces(splinters ? 'splinter' : 'chip', n, e.chipColor, b.x, b.y, b.z, b.hx, b.hy, b.hz, b.vx, b.vy, b.vz, size, 5);
    const sh = scaled(e.shards, L);
    if (sh) fx.pieces('shard', sh, e.shardColor, b.x, b.y, b.z, b.hx, b.hy, b.hz, b.vx, b.vy, b.vz, 0.45, 6);
    const lv = scaled(e.leaves, L);
    if (lv) fx.pieces('leaf', lv, e.leafColor, b.x, b.y, b.z, b.hx, b.hy, b.hz, b.vx, b.vy, b.vz, 0.5, 4);
    const st = scaled(e.straw, L);
    if (st) fx.pieces('straw', st, 0xe8cf6a, b.x, b.y, b.z, b.hx, b.hy, b.hz, b.vx, b.vy, b.vz, 0.6, 4);
    const du = scaled(e.dust, L);
    if (du) fx.dust(du, e.dustColor, b.x, b.y, b.z, b.hx, b.hy, b.hz, b.vx, b.vz, 1.5 + b.hy * 1.4);
    const sp = scaled(e.sparks, L);
    if (sp) fx.sparks(sp, 0xffd27a, b.x, b.y, b.z, 9, 0.3);
    fxBudget -= n + sh + lv + st + du * 2;
  }

  function hideBlock(b) {
    meshes[b.style].setMatrixAt(b.mi, hidden);
    touch(styleRange[b.style], b.mi);
    if (b.ri >= 0) {
      rubble[b.rk].mesh.setMatrixAt(b.ri, hidden);
      touch(rubble[b.rk], b.ri);
    }
  }

  // ---------------------------------------------------------------- pieces
  function placePiece(s) {
    const pm = pieceMeshes[pieceKind[s]];
    const i = pieceInst[s];
    pos.set(FR.x[s], FR.y[s], FR.z[s]);
    quat.set(FR.qx[s], FR.qy[s], FR.qz[s], FR.qw[s]);
    scl.set(FR.hx[s] * 2, FR.hy[s] * 2, FR.hz[s] * 2);
    pm.mesh.setMatrixAt(i, m4.compose(pos, quat, scl));
    touch(pm, i);
  }
  function dropPiece(s) {
    const k = pieceKind[s];
    if (k < 0) return;
    const pm = pieceMeshes[k];
    const i = pieceInst[s];
    const last = pm.mesh.count - 1;
    if (i !== last) {
      pm.mesh.getMatrixAt(last, m4b);
      pm.mesh.setMatrixAt(i, m4b);
      pm.mesh.getColorAt(last, col);
      pm.mesh.setColorAt(i, col);
      const moved = pm.slotOf[last];
      pm.slotOf[i] = moved;
      pieceInst[moved] = i;
      touch(pm, i);
      pm.colors = true;
    }
    pm.mesh.count = last;
    pieceKind[s] = -1;
    pieceInst[s] = -1;
  }
  function addPiece(s) {
    const ki = FR.kind[s];
    const k = pieceBase[ki] + (FR.born[s] % PIECE_SHAPES[ki]);
    const pm = pieceMeshes[k];
    const i = pm.mesh.count++;
    pm.slotOf[i] = s;
    pieceKind[s] = k;
    pieceInst[s] = i;
    pm.mesh.setColorAt(i, col.setHex(FR.color[s]));
    pm.colors = true;
    placePiece(s);
  }
  function updatePieces() {
    for (let n = 0; n < FR.spawned.length; n++) {
      const s = FR.spawned[n];
      dropPiece(s); // (a reused slot: its old piece goes first)
      if (FR.state[s] !== 0) addPiece(s);
    }
    FR.spawned.length = 0;
    for (let n = 0; n < FR.nAwake; n++) { const s = FR.awake[n]; if (pieceKind[s] >= 0) placePiece(s); }
    for (let n = 0; n < FR.settled.length; n++) {
      const s = FR.settled[n];
      if (FR.state[s] === 0) dropPiece(s);
      else if (pieceKind[s] >= 0) placePiece(s);
    }
    FR.settled.length = 0;
    for (const pm of pieceMeshes) {
      flush(pm);
      if (pm.colors) { pm.mesh.instanceColor.needsUpdate = true; pm.colors = false; }
    }
  }

  function writeBlock(b) {
    if (b.gone) { hideBlock(b); return; }
    if (b.ri >= 0) {
      // rubble: same place and tumble as the physics box, drawn as a heap. Once it comes to rest
      // it lies flat, like the (always upright) box physics keeps for it.
      pos.set(b.x, b.y, b.z);
      if (b.active) quat.setFromEuler(euler.set(b.rx, b.ry, b.rz));
      else quat.setFromEuler(euler.set(0, b.ry, 0));
      quat.multiply(turn.setFromAxisAngle(yAxis, b.ryo));
      scl.set(b.hx * 2, b.hy * 2, b.hz * 2);
      const r = rubble[b.rk];
      r.mesh.setMatrixAt(b.ri, m4.compose(pos, quat, scl));
      touch(r, b.ri);
      return;
    }
    pos.set(b.x, b.y, b.z);
    if (b.shape === 'roof' && b.hz > b.hx) {
      // roof ridges run along the long side of the house
      quat.setFromEuler(euler.set(b.rx, b.ry + Math.PI / 2, b.rz));
      scl.set(b.hz * 2, b.hy * 2, b.hx * 2);
    } else {
      quat.setFromEuler(euler.set(b.rx, b.ry, b.rz));
      scl.set(b.hx * 2, b.hy * 2, b.hz * 2);
    }
    m4.compose(pos, quat, scl);
    meshes[b.style].setMatrixAt(b.mi, m4);
    touch(styleRange[b.style], b.mi);
  }

  // ---------------------------------------------------------------- traffic
  // a mix of vehicle types; each type is two instanced meshes (paint, trim)
  const n = sim.traffic.length;
  const carType = [];
  const carSlot = [];
  const perType = {};
  for (let i = 0; i < n; i++) {
    const type = TYPE_SEQUENCE[i % TYPE_SEQUENCE.length];
    carType.push(type);
    carSlot.push(perType[type] || 0);
    perType[type] = (perType[type] || 0) + 1;
  }
  const paintMat = new THREE.MeshPhongMaterial({ shininess: 70, specular: 0x3a3a3a, envMap: null, combine: THREE.MixOperation, reflectivity: 0.16 });
  const trimMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0x444444, envMap: null, combine: THREE.MixOperation, reflectivity: 0.1 });
  shiny.push(paintMat, trimMat);
  const vehicleMeshes = {};
  for (const type of Object.keys(perType)) {
    const geo = buildVehicle(type);
    const paint = new THREE.InstancedMesh(geo.paint, paintMat, perType[type]);
    const trim = new THREE.InstancedMesh(geo.trim, trimMat, perType[type]);
    for (const m of [paint, trim]) {
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = true;
      scene.add(m);
    }
    vehicleMeshes[type] = { paint, trim };
  }
  for (let i = 0; i < n; i++) {
    const hex = carType[i] === 'taxi' ? TAXI_YELLOW : PAINT[(i * 5) % PAINT.length];
    vehicleMeshes[carType[i]].paint.setColorAt(carSlot[i], col.setHex(hex));
  }
  const carM = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);

  // ---------------------------------------------------------------- collectibles, pads, balloons, beacon
  const coins = world.collectibles;
  const coinMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.9, 0), new THREE.MeshBasicMaterial({ color: 0xffd23f }), Math.max(1, coins.length));
  coinMesh.frustumCulled = false;
  coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(coinMesh);
  const coinHidden = new Set();

  const padMeshes = world.pads.map((p) => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(p.r - 0.8, p.r, 40), new THREE.MeshBasicMaterial({ color: MEDAL_COLORS.none, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, 6, 32, 1, true), new THREE.MeshBasicMaterial({ color: MEDAL_COLORS.none, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.y = 3;
    g.add(ring, glow);
    g.position.set(p.x, 0, p.z);
    scene.add(g);
    return { g, ring, glow };
  });

  const balloonColors = [0xe53935, 0xfdd835, 0x1e88e5, 0x8e24aa, 0x43a047, 0xfb8c00, 0xec407a, 0x00acc1];
  const nb = Math.max(1, sim.balloons.length);
  const envelopeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12).scale(1, 1.2, 1), new THREE.MeshLambertMaterial(), nb);
  const basketMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 1, 1.4), new THREE.MeshLambertMaterial({ color: 0x8d6e63 }), nb);
  for (const m of [envelopeMesh, basketMesh]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); }
  for (let i = 0; i < nb; i++) envelopeMesh.setColorAt(i, col.setHex(balloonColors[i % balloonColors.length]));
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);

  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 200, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  beacon.visible = false;
  scene.add(beacon);

  // ---------------------------------------------------------------- chips, shards, dust and sparks
  const fx = createFx(scene, (x, z, y) => supportHeight(sim, x, z, y), null);
  const ptRange = renderer.getContext().getParameter(renderer.getContext().ALIASED_POINT_SIZE_RANGE);
  fx.setMaxPointSize((ptRange && ptRange[1]) || 64);

  /** A puff of sparks, glitter or confetti at a point (collectibles, balloons, wrecks). */
  function burst(x, y, z, count, hex, speed = 6) {
    fx.sparks(Math.max(1, Math.round(count * Math.max(0.5, fx.level))), hex, x, y, z, speed, 0.45);
  }

  /** Dust rolling out from a building coming down. */
  function collapseDust(buildingId) {
    const bd = world.buildings[buildingId];
    if (!bd) return;
    const r = Math.sqrt(bd.groundTotal) * 1.75 + 2;
    fx.dustRing(bd.cx, bd.cz, r, 0xc9c2b4, scaled(28, fx.level));
  }

  // ---------------------------------------------------------------- the Roadsters
  const models = PLAYER_COLORS.map((c) => {
    const r = buildRoadster(c, null);
    r.group.visible = false;
    r.group.traverse((o) => { if (o.isMesh && !o.material.transparent) o.castShadow = true; });
    shiny.push(...r.shiny);
    scene.add(r.group);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.15, 2.4, 1);
    scene.add(shadow);
    return { ...r, shadow };
  });

  // ---------------------------------------------------------------- cameras (one per player)
  const cams = [0, 1].map(() => ({
    camera: new THREE.PerspectiveCamera(62, 1, 0.8, 700),
    x: 0, y: 4, z: -9, lx: 0, ly: 1.2, lz: 5, fov: 62, shake: 0, mode: 0, pull: 1,
  }));
  let localCount = 2; // cars that get their own view (the rest are other players' in a party)
  const menuCam = new THREE.PerspectiveCamera(55, 1, 0.8, 900);
  let orbit = 0;
  let farDist = 700;
  let width = 1, height = 1;

  function update(dt, { menu = false } = {}) {
    if (contextLost) return;
    const cars = sim.cars;
    // cars
    models.forEach((md, i) => {
      const c = cars[i];
      md.group.visible = md.shadow.visible = !!c && !c.away;
      if (!c || c.away) return;
      md.group.position.set(c.x, c.y, c.z);
      md.group.rotation.set(-c.pitch, c.yaw, c.roll, 'YXZ');
      for (const w of md.wheels) w.rotation.x = c.wheelSpin;
      const flick = 0.85 + Math.random() * 0.3;
      for (const f of md.boostFlames) { f.visible = c.boost > 0.02; f.scale.set(1, 1, c.boost * flick * 1.6); }
      for (const f of md.liftFlames) { f.visible = c.jet > 0.02; f.scale.set(1, c.jet * flick * 1.3, 1); }
      const gy = rampHeight(world, c.x, c.z);
      md.shadow.position.set(c.x, (c.grounded ? c.y : gy) + 0.03, c.z);
      md.shadow.rotation.z = c.yaw;
      md.shadow.material.opacity = 0.35 / (1 + Math.max(0, c.y - gy) * 0.15);
    });

    // traffic
    for (let i = 0; i < n; i++) {
      const t = sim.traffic[i];
      pos.set(t.x, t.y, t.z);
      quat.setFromEuler(euler.set(t.pitch, t.yaw, t.roll, 'YXZ'));
      carM.compose(pos, quat, one);
      const vm = vehicleMeshes[carType[i]];
      vm.paint.setMatrixAt(carSlot[i], carM);
      vm.trim.setMatrixAt(carSlot[i], carM);
    }
    for (const type in vehicleMeshes) {
      vehicleMeshes[type].paint.instanceMatrix.needsUpdate = true;
      vehicleMeshes[type].trim.instanceMatrix.needsUpdate = true;
    }

    // debris: only the pieces that moved. A piece breaks apart (rubble, chips, dust) once it
    // actually starts moving: in a collapse the upper floors wait their turn.
    fxBudget = 50 * fx.level;
    const debris = sim.debris;
    for (let i = 0; i < debris.length; i++) {
      const d = debris[i];
      if (!d.fxd && d.delay <= 0) breakApart(d);
      // a heavy piece hitting the ground kicks up dust
      if (d.pvy < -9 && d.vy > -1 && d.hy > 0.9 && fxBudget > 0) {
        fx.dust(1, 0xc9c2b4, d.x, d.y - d.hy * 0.6, d.z, d.hx, 0.2, d.hz, d.vx, d.vz, 2 + d.hy);
        fxBudget -= 2;
      }
      d.pvy = d.delay > 0 ? 0 : d.vy;
      writeBlock(d);
    }
    for (let i = 0; i < sim.dirty.length; i++) {
      const d = sim.dirty[i];
      if (d.gone) {
        // shattered: the pieces take over (dust and shards burst out with them, once)
        if (!d.burst) {
          d.burst = true;
          d.fxd = true;
          hideBlock(d);
          smashFx(d, 0.45);
        }
        continue;
      }
      if (!d.fxd || (d.fk && d.ri < 0 && !d.active)) breakApart(d);
      writeBlock(d);
    }
    sim.dirty.length = 0;
    updatePieces();
    for (const s in styleRange) flush(styleRange[s]);
    for (const k in rubble) flush(rubble[k]);

    // collectibles spin and bob; balloons drift
    const tNow = sim.time;
    for (let i = 0; i < coins.length; i++) {
      if (coinHidden.has(i)) { coinMesh.setMatrixAt(i, zero); continue; }
      const c = coins[i];
      pos.set(c.x, c.y + Math.sin(tNow * 2 + i) * 0.3, c.z);
      quat.setFromEuler(euler.set(0, tNow * 2 + i, 0));
      coinMesh.setMatrixAt(i, m4.compose(pos, quat, one));
    }
    coinMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < sim.balloons.length; i++) {
      const b = sim.balloons[i];
      if (!b.alive) { envelopeMesh.setMatrixAt(i, zero); basketMesh.setMatrixAt(i, zero); continue; }
      pos.set(b.x, b.y, b.z);
      scl.set(4, 4, 4);
      envelopeMesh.setMatrixAt(i, m4.compose(pos, quat.identity(), scl));
      pos.y -= 6.2;
      basketMesh.setMatrixAt(i, m4.compose(pos, quat, one));
    }
    envelopeMesh.instanceMatrix.needsUpdate = basketMesh.instanceMatrix.needsUpdate = true;
    // pad glow pulses; it fades right down while a car is inside so it doesn't tint the view
    for (let i = 0; i < padMeshes.length; i++) {
      const pd = world.pads[i];
      let inside = false;
      for (const c of cars) if (Math.abs(c.x - pd.x) < pd.r + 4 && Math.abs(c.z - pd.z) < pd.r + 4) inside = true;
      padMeshes[i].glow.material.opacity = inside ? 0.03 : 0.14 + Math.sin(tNow * 3) * 0.05;
    }

    fx.update(dt);

    // draw: menu = one slow orbit; play = one view per player
    if (menu) {
      orbit += dt * 0.05;
      menuCam.position.set(Math.sin(orbit) * 260, 110, Math.cos(orbit) * 260);
      menuCam.lookAt(0, 20, 0);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, width, height);
      menuCam.aspect = width / height;
      menuCam.updateProjectionMatrix();
      placeSky(menuCam);
      aimSun(0, 0, 0);
      fx.setView(menuCam, height * renderer.getPixelRatio());
      renderer.render(scene, menuCam);
      return;
    }
    const nViews = Math.min(localCount, cars.length);
    const views = viewports(nViews);
    renderer.setScissorTest(nViews > 1);
    for (let i = 0; i < nViews; i++) {
      const c = cars[i];
      const v = views[i];
      followCamera(cams[i], c, dt, v.w / v.h);
      renderer.setViewport(v.x, v.y, v.w, v.h);
      renderer.setScissor(v.x, v.y, v.w, v.h);
      placeSky(cams[i].camera);
      // shadows cover the ground just ahead of the car, where you're looking
      aimSun(c.x + Math.sin(c.yaw) * shadowExtent * 0.4, 0, c.z + Math.cos(c.yaw) * shadowExtent * 0.4);
      fx.setView(cams[i].camera, v.h * renderer.getPixelRatio());
      renderer.render(scene, cams[i].camera);
    }
  }

  /** Viewports in CSS pixels: side by side when the screen is wide, stacked when it's tall. */
  function viewports(count) {
    if (count < 2) return [{ x: 0, y: 0, w: width, h: height }];
    if (width > height) return [{ x: 0, y: 0, w: width / 2, h: height }, { x: width / 2, y: 0, w: width / 2, h: height }];
    // WebGL's y runs up from the bottom: player 1 on top
    return [{ x: 0, y: height / 2, w: width, h: height / 2 }, { x: 0, y: 0, w: width, h: height / 2 }];
  }

  function followCamera(cm, c, dt, aspect) {
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const sp = c.speed;
    const far = cm.mode === 1;
    const dist = (far ? 13 : 7.2) + Math.min(6, sp * 0.05) + (c.grounded ? 0 : 2);
    const h = (far ? 5.5 : 2.8) + Math.min(2, sp * 0.015) + (c.grounded ? 0 : 1);
    // smooth the camera's offset from the car (not its world position), so it never falls
    // behind however fast the car goes
    const k = 1 - Math.exp(-dt * (c.grounded ? 6 : 4));
    cm.x += (-fx * dist - cm.x) * k; cm.y += (h - cm.y) * k; cm.z += (-fz * dist - cm.z) * k;
    const lk = 1 - Math.exp(-dt * 10);
    cm.lx += (fx * 5 - cm.lx) * lk; cm.ly += (1.2 - cm.ly) * lk; cm.lz += (fz * 5 - cm.lz) * lk;
    // keep the camera out of buildings: pull it in towards the car until the line is clear
    let pull = 1;
    for (let s = 1; s <= 6; s++) {
      const t = s / 6;
      if (solidAt(sim, c.x + cm.x * t, Math.max(1.2, c.y + cm.y * t), c.z + cm.z * t)) { pull = Math.max(0.25, (s - 1) / 6); break; }
    }
    cm.pull += (pull - cm.pull) * (pull < cm.pull ? 0.5 : 0.08); // snap in, ease back out
    cm.shake = Math.max(0, cm.shake - dt * 2.5);
    const sh = cm.shake * cm.shake * 0.6;
    const camera = cm.camera;
    camera.position.set(
      c.x + cm.x * cm.pull + (Math.random() - 0.5) * sh,
      Math.max(1.2, c.y + cm.y * Math.max(cm.pull, 0.6)) + (Math.random() - 0.5) * sh,
      c.z + cm.z * cm.pull + (Math.random() - 0.5) * sh,
    );
    camera.lookAt(c.x + cm.lx, c.y + cm.ly, c.z + cm.lz);
    const fov = 62 + Math.min(22, sp * 0.2) + c.boost * 6;
    cm.fov += (fov - cm.fov) * 0.1;
    if (Math.abs(camera.fov - cm.fov) > 0.05 || Math.abs(camera.aspect - aspect) > 1e-3) {
      camera.fov = cm.fov;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
  }

  /** Snap the chase cameras behind the cars (after a reset or leaving the menu). */
  function snapCamera() {
    sim.cars.forEach((c, i) => {
      const cm = cams[i];
      if (!cm) return;
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      cm.x = -fx * 9; cm.y = 3.5; cm.z = -fz * 9;
      cm.lx = fx * 5; cm.ly = 1.2; cm.lz = fz * 5;
      cm.pull = 1;
    });
  }

  /** Rebuild all block matrices (after the city is reset). */
  function resetBlocks() {
    for (const b of blocks) { b.ri = -1; b.fxd = false; b.burst = false; b.pvy = 0; writeBlock(b); }
    for (const pm of pieceMeshes) { pm.mesh.count = 0; pm.lo = Infinity; pm.hi = -1; }
    pieceKind.fill(-1);
    pieceInst.fill(-1);
    FR.spawned.length = 0;
    FR.settled.length = 0;
    for (const s of STYLES) { meshes[s].instanceMatrix.clearUpdateRanges(); meshes[s].instanceMatrix.needsUpdate = true; styleRange[s].lo = Infinity; styleRange[s].hi = -1; }
    for (const k of RUBBLE) { rubble[k].used = 0; rubble[k].mesh.count = 0; rubble[k].lo = Infinity; rubble[k].hi = -1; }
    fx.clear();
  }

  /** Graphics level: shadow map size (0 = no shadows) and how many chips and dust clouds fly. */
  function setQuality({ shadows = 0, fx: level = 1, aniso: a = 1 } = {}) {
    fx.setLevel(level);
    const an = Math.max(1, Math.min(a, maxAniso));
    for (const t of groundMaps) if (t.anisotropy !== an) { t.anisotropy = an; t.needsUpdate = true; }
    const on = shadows > 0;
    if (on && sun.shadow.mapSize.x !== shadows) {
      sun.shadow.mapSize.set(shadows, shadows);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    shadowExtent = shadows >= 2048 ? 90 : 65;
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -shadowExtent;
    cam.right = cam.top = shadowExtent;
    cam.near = 50;
    cam.far = 400;
    cam.updateProjectionMatrix();
    sun.castShadow = on;
  }

  function resize(w, h, pixelRatio) {
    width = w; height = h;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
  }

  function setDrawDistance(far) {
    farDist = far;
    for (const cm of cams) { cm.camera.far = far; cm.camera.updateProjectionMatrix(); }
    scene.fog.near = far * 0.3;
    scene.fog.far = far * 0.95;
  }

  function setScheme(dark) {
    const s = dark ? SKY.dark : SKY.light;
    renderer.setClearColor(s.sky);
    scene.fog.color.setHex(s.sky);
    paintSky(s);
    hemi.color.setHex(s.hemiTop); hemi.groundColor.setHex(s.hemiBottom); hemi.intensity = s.hemi;
    sun.color.setHex(s.sunColor); sun.intensity = s.sun;
    const envMap = getEnvMap(dark);
    for (const m of shiny) { m.envMap = envMap; m.needsUpdate = true; }
    fx.setLight(s.dust);
  }

  function setPadMedal(idx, medal) {
    const p = padMeshes[idx];
    if (!p) return;
    const c = MEDAL_COLORS[medal || 'none'];
    p.ring.material.color.setHex(c);
    p.glow.material.color.setHex(c);
  }

  function setBeacon(buildingId) {
    const bd = world.buildings[buildingId];
    beacon.visible = !!bd;
    if (bd) beacon.position.set(bd.cx, 100, bd.cz);
  }

  return {
    /** How many cars (from the first) are played on this device and get a view. */
    setLocalCount: (n) => { localCount = Math.max(1, Math.min(2, n)); },
    /** Paint car `i` (hex). */
    setCarColor: (i, hex) => { if (models[i]) models[i].paint.color.setHex(hex); },
    update, resize, setDrawDistance, setScheme, setQuality, snapCamera, resetBlocks, burst, collapseDust, setPadMedal, setBeacon,
    hideCollectible: (id) => coinHidden.add(id),
    balloonColor: (i) => balloonColors[i % balloonColors.length],
    showAllCollectibles: () => coinHidden.clear(),
    shake: (amount, player = -1) => {
      for (let i = 0; i < cams.length; i++) if (player == null || player < 0 || player === i) cams[i].shake = Math.min(1.5, cams[i].shake + amount);
    },
    toggleCamera: (player = 0) => { cams[player].mode = (cams[player].mode + 1) % 2; },
    get far() { return farDist; },
    dispose: () => {
      let gl = null;
      try { gl = renderer.getContext(); } catch { /* ignore */ }
      try { renderer.dispose(); } catch { /* ignore */ }
      try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* ignore */ }
    },
    renderer,
    scene, // for debugging and automated checks
  };
}

// One flat mesh from a list of [x0, z0, x1, z1] rectangles. `layer` orders coplanar ground layers.
// With a texture, it repeats every `tile` metres in world space.
function flatQuads(quads, y, color, layer = 0, map = null, tile = 1) {
  const p = new Float32Array(quads.length * 18);
  const uv = new Float32Array(quads.length * 12);
  let o = 0, u = 0;
  for (const [x0, z0, x1, z1] of quads) {
    for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) {
      p[o++] = x; p[o++] = y; p[o++] = z;
      uv[u++] = x / tile; uv[u++] = z / tile;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  if (map) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color, map, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer * 2 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

// Wedge ramps (sloped top, two triangle sides, a tall back face).
function rampGeometry(ramps) {
  const pts = [];
  for (const r of ramps) {
    const w = (along, across, y) => {
      const a = along * r.sign;
      return r.axis === 'x' ? [r.x + a, y, r.z + across] : [r.x + across, y, r.z + a];
    };
    const L = r.halfLen, W = r.halfWid, H = r.h;
    const A = w(-L, -W, 0.02), B = w(-L, W, 0.02), C = w(L, W, H), D = w(L, -W, H), E = w(L, W, 0), F = w(L, -W, 0);
    // Mirroring a ramp (sign, axis) flips its triangles inside out, which made half of them show
    // their dark insides. Wind every triangle so it faces away from a point inside the wedge.
    const inside = w(L * 0.4, 0, H * 0.25);
    const tri = (p, q, s) => {
      const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
      const vx = s[0] - p[0], vy = s[1] - p[1], vz = s[2] - p[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const out = nx * ((p[0] + q[0] + s[0]) / 3 - inside[0]) + ny * ((p[1] + q[1] + s[1]) / 3 - inside[1]) + nz * ((p[2] + q[2] + s[2]) / 3 - inside[2]);
      if (out >= 0) pts.push(...p, ...q, ...s);
      else pts.push(...p, ...s, ...q);
    };
    tri(A, B, C); tri(A, C, D); // slope
    tri(F, D, C); tri(F, C, E); // back
    tri(A, D, F); tri(B, E, C); // sides
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.computeVertexNormals();
  return geo;
}

// Unit triangular prism, ridge along x, base at -0.5 and peak at +0.5.
function roofGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.5);
  s.lineTo(0.5, -0.5);
  s.lineTo(0, 0.5);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  g.translate(0, 0, -0.5);
  g.rotateY(Math.PI / 2); // triangle faces ±x, ridge along x
  return g;
}

// A low, wide two-seat electric roadster, with booster nozzles at the back and lift jets
// underneath. Built from a few extruded side profiles, so it stays cheap to draw.
// Exported for the hub thumbnail (scripts/thumbnails.mjs). `envMap` (optional) gives the paint,
// glass and wheels sky reflections; `shiny` lists those materials so the colour scheme can swap it.
export function buildRoadster(color, envMap = null) {
  const group = new THREE.Group();
  const paint = new THREE.MeshPhongMaterial({ color, shininess: 110, specular: 0x666666, envMap, combine: THREE.MixOperation, reflectivity: 0.22 });
  const glass = new THREE.MeshPhongMaterial({ color: 0x141a24, shininess: 140, specular: 0x999999, envMap, combine: THREE.MixOperation, reflectivity: 0.35 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
  const rim = new THREE.MeshPhongMaterial({ color: 0xb8bcc4, shininess: 80, specular: 0x777777, envMap, combine: THREE.MixOperation, reflectivity: 0.4 });
  const shiny = [paint, glass, rim];

  const body = new THREE.Shape();
  body.moveTo(-2.2, 0.3);
  body.lineTo(-2.24, 0.74);
  body.quadraticCurveTo(-2.1, 0.86, -1.6, 0.88);
  body.lineTo(0.7, 0.86);
  body.quadraticCurveTo(1.5, 0.8, 2.05, 0.6);
  body.quadraticCurveTo(2.28, 0.52, 2.22, 0.36);
  body.lineTo(1.95, 0.26);
  body.lineTo(-1.95, 0.26);
  body.closePath();
  group.add(new THREE.Mesh(sideExtrudeGeometry(body, 1.84, 0.07), paint));

  const cabin = new THREE.Shape();
  cabin.moveTo(-1.25, 0.86);
  cabin.quadraticCurveTo(-0.8, 1.08, -0.5, 1.13);
  cabin.lineTo(-0.05, 1.15);
  cabin.lineTo(0.8, 0.86);
  cabin.closePath();
  group.add(new THREE.Mesh(sideExtrudeGeometry(cabin, 1.42, 0.05), glass));

  const tyreGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 16).rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.32, 16).rotateZ(Math.PI / 2);
  const wheels = [];
  for (const [x, z] of [[0.86, 1.38], [-0.86, 1.38], [0.88, -1.36], [-0.88, -1.36]]) {
    const w = new THREE.Group();
    w.position.set(x, 0.36, z);
    w.add(new THREE.Mesh(tyreGeo, dark), new THREE.Mesh(rimGeo, rim));
    group.add(w);
    wheels.push(w);
  }

  const lightMat = new THREE.MeshBasicMaterial({ color: 0xf4f6ff });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  for (const x of [-0.62, 0.62]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.05), lightMat);
    h.position.set(x, 0.56, 2.15);
    h.rotation.y = x > 0 ? 0.25 : -0.25;
    group.add(h);
  }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.04), tailMat);
  tail.position.set(0, 0.74, -2.25);
  group.add(tail);

  const nozzleGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.14, 12).rotateX(Math.PI / 2);
  const flameGeo = new THREE.ConeGeometry(0.12, 1, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.5); // base at origin, tip towards -z
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa640, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const boostFlames = [];
  for (const x of [-0.32, 0.32]) {
    const nz = new THREE.Mesh(nozzleGeo, rim);
    nz.position.set(x, 0.46, -2.22);
    group.add(nz);
    const f = new THREE.Mesh(flameGeo, flameMat);
    f.position.set(x, 0.46, -2.34);
    f.visible = false;
    group.add(f);
    boostFlames.push(f);
  }
  const liftGeo = new THREE.ConeGeometry(0.2, 1, 10).rotateX(Math.PI).translate(0, -0.5, 0); // base at origin, tip down
  const liftMat = new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
  const liftFlames = [];
  for (const [x, z] of [[0.55, 0.9], [-0.55, 0.9], [0.55, -0.9], [-0.55, -0.9]]) {
    const f = new THREE.Mesh(liftGeo, liftMat);
    f.position.set(x, 0.24, z);
    f.visible = false;
    group.add(f);
    liftFlames.push(f);
  }
  return { group, wheels, boostFlames, liftFlames, shiny, paint };
}
