// Draws the world with three.js. Built once; per frame it only moves things (no allocations, no
// DOM reads). Blocks and debris are drawn by shape (box, windowed box, cylinder, round blob, roof),
// one instanced mesh per shape, so the whole city is a handful of draw calls. Two players get a
// split screen: the scene is drawn once per viewport.

import * as THREE from '../vendor/three.module.min.js';
import { SPACING, ROADS, ROAD_HALF, CITY, BOUNDS, rampHeight } from './world.js';
import { solidAt } from './sim.js';

const SKY = {
  light: { sky: 0x9fd3ff, hemiTop: 0xddeeff, hemiBottom: 0x5a7a45, hemi: 1.0, sun: 1.6, sunColor: 0xfff1d6 },
  dark: { sky: 0x2a3350, hemiTop: 0x8090c0, hemiBottom: 0x30402a, hemi: 0.75, sun: 0.9, sunColor: 0xffc890 },
};
const PLAYER_COLORS = [0xc8141e, 0x1f6fe0];
const MEDAL_COLORS = { none: 0x52e0ff, bronze: 0xd08a4a, silver: 0xdfe6ee, gold: 0xffcf3a };
const SHAPES = ['box', 'win', 'cyl', 'blob', 'roof'];

export function createView(canvas, world, sim, { antialias = true } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias, powerPreference: 'high-performance' });
  renderer.setClearColor(SKY.light.sky);
  renderer.setScissorTest(false);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(SKY.light.sky, 150, 450);

  const hemi = new THREE.HemisphereLight(SKY.light.hemiTop, SKY.light.hemiBottom, SKY.light.hemi);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(SKY.light.sunColor, SKY.light.sun);
  sun.position.set(0.5, 1, 0.3);
  scene.add(sun);

  // ---------------------------------------------------------------- ground, roads, ramps
  // The ground is several flat layers (grass, paving, roads, lane lines). Instead of lifting each
  // a few cm (which flickers from far away), they sit almost flat and a depth offset decides who wins.
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(BOUNDS * 2 + 1400, BOUNDS * 2 + 1400), new THREE.MeshLambertMaterial({ color: 0x6aa84f }));
  grass.rotation.x = -Math.PI / 2;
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
  scene.add(flatQuads(paved, 0.005, 0xa7a9ac, 1));
  scene.add(flatQuads(plazas, 0.006, 0xd9cfb8, 2));

  const roadLen = ROADS * SPACING * 2 + ROAD_HALF * 2;
  const roadQuads = [];
  const dashQuads = [];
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
  }
  scene.add(flatQuads(roadQuads, 0.01, 0x3b3f45, 3));
  scene.add(flatQuads(dashQuads, 0.012, 0xf2d15c, 4));

  const rampMesh = new THREE.Mesh(rampGeometry(world.ramps), new THREE.MeshLambertMaterial({ color: 0xe0a030 }));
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

  // ---------------------------------------------------------------- blocks (+ debris), by shape
  const blocks = world.blocks;
  const geos = {
    box: new THREE.BoxGeometry(1, 1, 1),
    win: windowBoxGeometry(),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
    blob: new THREE.IcosahedronGeometry(0.62, 1),
    roof: roofGeometry(),
  };
  const mats = {
    box: new THREE.MeshLambertMaterial(),
    win: new THREE.MeshLambertMaterial({ map: windowTexture() }),
    cyl: new THREE.MeshLambertMaterial(),
    blob: new THREE.MeshLambertMaterial({ flatShading: true }),
    roof: new THREE.MeshLambertMaterial({ flatShading: true }),
  };
  const counts = Object.fromEntries(SHAPES.map((s) => [s, 0]));
  for (const b of blocks) { b.mi = counts[b.shape] || 0; counts[b.shape] = b.mi + 1; }
  const meshes = {};
  for (const s of SHAPES) {
    const mesh = new THREE.InstancedMesh(geos[s], mats[s], Math.max(1, counts[s]));
    mesh.count = counts[s];
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    meshes[s] = mesh;
    scene.add(mesh);
  }
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  for (const b of blocks) {
    writeBlock(b);
    meshes[b.shape].setColorAt(b.mi, col.setHex(b.color));
  }

  function writeBlock(b) {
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
    meshes[b.shape].setMatrixAt(b.mi, m4);
  }

  // ---------------------------------------------------------------- traffic
  const TRAFFIC_COLORS = [0xf5f5f5, 0x2b2d42, 0x1d4ed8, 0xfacc15, 0x16a34a, 0x9ca3af, 0xea580c, 0x7c3aed, 0x0ea5e9, 0x111827];
  const n = sim.traffic.length;
  const bodyMesh = new THREE.InstancedMesh(sedanBodyGeometry(), new THREE.MeshLambertMaterial(), n);
  const cabinMesh = new THREE.InstancedMesh(sedanCabinGeometry(), new THREE.MeshLambertMaterial({ color: 0x1c2330 }), n);
  const wheelMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 10).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1a1a1a }), n * 4);
  for (const m of [bodyMesh, cabinMesh, wheelMesh]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
  }
  for (let i = 0; i < n; i++) bodyMesh.setColorAt(i, col.setHex(TRAFFIC_COLORS[i % TRAFFIC_COLORS.length]));
  const wheelOffs = [[0.86, 0.36, 1.35], [-0.86, 0.36, 1.35], [0.86, 0.36, -1.35], [-0.86, 0.36, -1.35]].map(([x, y, z]) => new THREE.Matrix4().makeTranslation(x, y, z));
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

  // ---------------------------------------------------------------- dust and sparks
  const MAXP = 400;
  const pPos = new Float32Array(MAXP * 3);
  const pCol = new Float32Array(MAXP * 3);
  const pVel = new Float32Array(MAXP * 3);
  const pLife = new Float32Array(MAXP);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.9, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false }));
  points.frustumCulled = false;
  scene.add(points);
  let pNext = 0;
  let pAlive = 0;
  for (let i = 0; i < MAXP; i++) pPos[i * 3 + 1] = -1000;

  /** A puff of dust (or sparks/confetti) at a point. */
  function burst(x, y, z, count, hex, speed = 6) {
    col.setHex(hex);
    for (let k = 0; k < count; k++) {
      const i = pNext;
      pNext = (pNext + 1) % MAXP;
      pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
      pVel[i * 3] = (Math.random() - 0.5) * speed;
      pVel[i * 3 + 1] = Math.random() * speed * 0.8;
      pVel[i * 3 + 2] = (Math.random() - 0.5) * speed;
      const v = 0.85 + Math.random() * 0.3;
      pCol[i * 3] = col.r * v; pCol[i * 3 + 1] = col.g * v; pCol[i * 3 + 2] = col.b * v;
      pLife[i] = 0.6 + Math.random() * 0.8;
    }
    pAlive = MAXP;
    pGeo.attributes.color.needsUpdate = true;
  }

  function stepParticles(dt) {
    if (!pAlive) return;
    let alive = 0;
    for (let i = 0; i < MAXP; i++) {
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt;
      if (pLife[i] <= 0) { pPos[i * 3 + 1] = -1000; continue; }
      alive += 1;
      pVel[i * 3 + 1] -= 9 * dt;
      pPos[i * 3] += pVel[i * 3] * dt;
      pPos[i * 3 + 1] = Math.max(0.1, pPos[i * 3 + 1] + pVel[i * 3 + 1] * dt);
      pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
    }
    pAlive = alive;
    pGeo.attributes.position.needsUpdate = true;
  }

  // ---------------------------------------------------------------- the Roadsters
  const models = PLAYER_COLORS.map((c) => {
    const r = buildRoadster(c);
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
  const menuCam = new THREE.PerspectiveCamera(55, 1, 0.8, 900);
  let orbit = 0;
  let farDist = 700;
  let width = 1, height = 1;

  function update(dt, { menu = false } = {}) {
    const cars = sim.cars;
    // cars
    models.forEach((md, i) => {
      const c = cars[i];
      md.group.visible = md.shadow.visible = !!c;
      if (!c) return;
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
      bodyMesh.setMatrixAt(i, carM);
      cabinMesh.setMatrixAt(i, carM);
      for (let w = 0; w < 4; w++) wheelMesh.setMatrixAt(i * 4 + w, m4.multiplyMatrices(carM, wheelOffs[w]));
    }
    bodyMesh.instanceMatrix.needsUpdate = cabinMesh.instanceMatrix.needsUpdate = wheelMesh.instanceMatrix.needsUpdate = true;

    // debris: only the pieces that moved
    const lo = {}, hi = {};
    const mark = (d) => {
      writeBlock(d);
      if (!(d.shape in lo) || d.mi < lo[d.shape]) lo[d.shape] = d.mi;
      if (!(d.shape in hi) || d.mi > hi[d.shape]) hi[d.shape] = d.mi;
    };
    for (const d of sim.debris) mark(d);
    for (const d of sim.dirty) mark(d);
    sim.dirty.length = 0;
    for (const s in hi) {
      const attr = meshes[s].instanceMatrix;
      attr.clearUpdateRanges();
      attr.addUpdateRange(lo[s] * 16, (hi[s] - lo[s] + 1) * 16);
      attr.needsUpdate = true;
    }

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

    stepParticles(dt);

    // draw: menu = one slow orbit; play = one view per player
    if (menu) {
      orbit += dt * 0.05;
      menuCam.position.set(Math.sin(orbit) * 260, 110, Math.cos(orbit) * 260);
      menuCam.lookAt(0, 20, 0);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, width, height);
      menuCam.aspect = width / height;
      menuCam.updateProjectionMatrix();
      renderer.render(scene, menuCam);
      return;
    }
    const views = viewports(cars.length);
    renderer.setScissorTest(cars.length > 1);
    cars.forEach((c, i) => {
      const v = views[i];
      followCamera(cams[i], c, dt, v.w / v.h);
      renderer.setViewport(v.x, v.y, v.w, v.h);
      renderer.setScissor(v.x, v.y, v.w, v.h);
      renderer.render(scene, cams[i].camera);
    });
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
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      cm.x = -fx * 9; cm.y = 3.5; cm.z = -fz * 9;
      cm.lx = fx * 5; cm.ly = 1.2; cm.lz = fz * 5;
      cm.pull = 1;
    });
  }

  /** Rebuild all block matrices (after the city is reset). */
  function resetBlocks() {
    for (const b of blocks) writeBlock(b);
    for (const s of SHAPES) { meshes[s].instanceMatrix.clearUpdateRanges(); meshes[s].instanceMatrix.needsUpdate = true; }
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
    hemi.color.setHex(s.hemiTop); hemi.groundColor.setHex(s.hemiBottom); hemi.intensity = s.hemi;
    sun.color.setHex(s.sunColor); sun.intensity = s.sun;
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
    update, resize, setDrawDistance, setScheme, snapCamera, resetBlocks, burst, setPadMedal, setBeacon,
    hideCollectible: (id) => coinHidden.add(id),
    balloonColor: (i) => balloonColors[i % balloonColors.length],
    showAllCollectibles: () => coinHidden.clear(),
    shake: (amount, player = -1) => {
      for (let i = 0; i < cams.length; i++) if (player == null || player < 0 || player === i) cams[i].shake = Math.min(1.5, cams[i].shake + amount);
    },
    toggleCamera: (player = 0) => { cams[player].mode = (cams[player].mode + 1) % 2; },
    get far() { return farDist; },
    renderer,
  };
}

// One flat mesh from a list of [x0, z0, x1, z1] rectangles. `layer` orders coplanar ground layers.
function flatQuads(quads, y, color, layer = 0) {
  const p = new Float32Array(quads.length * 18);
  let o = 0;
  for (const [x0, z0, x1, z1] of quads) {
    for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) {
      p[o++] = x; p[o++] = y; p[o++] = z;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer * 2 });
  return new THREE.Mesh(geo, mat);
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

// A 3.5 m building block shows a 2×2 grid of windows on each side; the top and bottom faces
// sample the plain wall corner of the texture so roofs stay clean.
function windowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#5b6b7e';
  for (const x of [9, 37]) for (const y of [11, 39]) g.fillRect(x, y, 18, 16);
  g.fillStyle = '#8ea3b8';
  for (const x of [9, 37]) for (const y of [11, 39]) g.fillRect(x, y, 18, 5);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  return t;
}

function windowBoxGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const uv = g.attributes.uv;
  // faces: +x, -x, +y, -y, +z, -z (4 vertices each); +y / -y get the plain corner
  for (const face of [2, 3]) for (let v = 0; v < 4; v++) uv.setXY(face * 4 + v, 0.02, 0.98);
  return g;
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

// Traffic: a rounded sedan body and a dark glass cabin (same tricks as the Roadster, cheaper).
function sedanBodyGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-2.15, 0.3);
  s.lineTo(-2.2, 0.85);
  s.quadraticCurveTo(-2.1, 0.98, -1.6, 1.0);
  s.lineTo(1.2, 0.98);
  s.quadraticCurveTo(2.05, 0.92, 2.2, 0.62);
  s.lineTo(2.15, 0.32);
  s.lineTo(1.8, 0.25);
  s.lineTo(-1.8, 0.25);
  s.closePath();
  return sideExtrudeGeometry(s, 1.85, 0.06);
}
function sedanCabinGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-1.5, 0.98);
  s.quadraticCurveTo(-1.2, 1.5, -0.8, 1.55);
  s.lineTo(0.35, 1.55);
  s.quadraticCurveTo(0.7, 1.5, 1.05, 0.98);
  s.closePath();
  return sideExtrudeGeometry(s, 1.58, 0.05);
}

// A low, wide two-seat electric roadster, with booster nozzles at the back and lift jets
// underneath. Built from a few extruded side profiles, so it stays cheap to draw.
// Exported for the hub thumbnail (scripts/thumbnails.mjs).
export function buildRoadster(color) {
  const group = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({ color });
  const glass = new THREE.MeshLambertMaterial({ color: 0x141a24 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
  const rim = new THREE.MeshLambertMaterial({ color: 0xb8bcc4 });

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
  return { group, wheels, boostFlames, liftFlames };
}

// Extrude a side profile (x = length, y = height) across the car's width, centred, nose to +z.
function sideExtrudeGeometry(shape, width, bevel) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2); // length (x) → z
  return geo;
}
