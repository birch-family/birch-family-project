// Draws the world with three.js. Built once; per frame it only moves things (no allocations, no
// DOM reads). All blocks and debris share ONE instanced mesh, traffic is two more, so the whole city
// is a handful of draw calls.

import * as THREE from '../vendor/three.module.min.js';
import { SPACING, ROADS, ROAD_HALF, CITY, BOUNDS, rampHeight } from './world.js';

const SKY = {
  light: { sky: 0x9fd3ff, hemiTop: 0xddeeff, hemiBottom: 0x5a7a45, hemi: 1.0, sun: 1.6, sunColor: 0xfff1d6 },
  dark: { sky: 0x2a3350, hemiTop: 0x8090c0, hemiBottom: 0x30402a, hemi: 0.75, sun: 0.9, sunColor: 0xffc890 },
};

export function createView(canvas, world, sim, { antialias = true } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias, powerPreference: 'high-performance' });
  renderer.setClearColor(SKY.light.sky);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(SKY.light.sky, 150, 450);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 700);

  const hemi = new THREE.HemisphereLight(SKY.light.hemiTop, SKY.light.hemiBottom, SKY.light.hemi);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(SKY.light.sunColor, SKY.light.sun);
  sun.position.set(0.5, 1, 0.3);
  scene.add(sun);

  // ---------------------------------------------------------------- ground, roads, ramps
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(BOUNDS * 2 + 1400, BOUNDS * 2 + 1400), new THREE.MeshLambertMaterial({ color: 0x6aa84f }));
  grass.rotation.x = -Math.PI / 2;
  scene.add(grass);
  const citySize = CITY * 2 * SPACING + ROAD_HALF * 2;
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(citySize, citySize), new THREE.MeshLambertMaterial({ color: 0xa7a9ac }));
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.01;
  scene.add(pad);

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
  scene.add(flatQuads(roadQuads, 0.03, 0x3b3f45));
  scene.add(flatQuads(dashQuads, 0.05, 0xf2d15c));

  const rampMesh = new THREE.Mesh(rampGeometry(world.ramps), new THREE.MeshLambertMaterial({ color: 0xe0a030 }));
  scene.add(rampMesh);

  // distant hills so the edge of the map isn't a cliff into the sky
  const hillMat = new THREE.MeshLambertMaterial({ color: 0x4f7f3f, flatShading: true });
  const hillGeo = new THREE.ConeGeometry(1, 1, 6);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const r = BOUNDS + 120 + ((i * 37) % 60);
    const h = new THREE.Mesh(hillGeo, hillMat);
    h.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    h.scale.set(90 + ((i * 53) % 50), 40 + ((i * 29) % 45), 90 + ((i * 41) % 50));
    h.position.y = h.scale.y / 2;
    scene.add(h);
  }

  // ---------------------------------------------------------------- blocks (+ debris)
  const blocks = world.blocks;
  const blockMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), blocks.length);
  blockMesh.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    b.i = i;
    writeBlock(b);
    blockMesh.setColorAt(i, col.setHex(b.color));
  }
  blockMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(blockMesh);

  function writeBlock(b) {
    pos.set(b.x, b.y, b.z);
    quat.setFromEuler(euler.set(b.rx, b.ry, b.rz));
    scl.set(b.hx * 2, b.hy * 2, b.hz * 2);
    m4.compose(pos, quat, scl);
    blockMesh.setMatrixAt(b.i, m4);
  }

  // ---------------------------------------------------------------- traffic
  const TRAFFIC_COLORS = [0xf5f5f5, 0x2b2d42, 0x1d4ed8, 0xfacc15, 0x16a34a, 0x9ca3af, 0xea580c, 0x7c3aed, 0x0ea5e9, 0x111827];
  const n = sim.traffic.length;
  const bodyMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.8, 4.3), new THREE.MeshLambertMaterial(), n);
  const cabinMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.62, 2.2), new THREE.MeshLambertMaterial({ color: 0x1c2330 }), n);
  bodyMesh.frustumCulled = cabinMesh.frustumCulled = false;
  for (let i = 0; i < n; i++) bodyMesh.setColorAt(i, col.setHex(TRAFFIC_COLORS[i % TRAFFIC_COLORS.length]));
  bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cabinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(bodyMesh, cabinMesh);
  const bodyOff = new THREE.Matrix4().makeTranslation(0, 0.65, 0);
  const cabinOff = new THREE.Matrix4().makeTranslation(0, 1.35, -0.25);
  const carM = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);

  // ---------------------------------------------------------------- the Roadster
  const roadster = buildRoadster();
  scene.add(roadster.group);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(1.15, 2.4, 1);
  scene.add(shadow);

  // ---------------------------------------------------------------- per frame
  const cam = { x: 0, y: 40, z: -80, lx: 0, ly: 0, lz: 0, fov: 62, shake: 0, mode: 0, orbit: 0 };
  let farDist = 700;

  function update(dt, { menu = false } = {}) {
    const c = sim.car;
    // car
    const g = roadster.group;
    g.position.set(c.x, c.y, c.z);
    g.rotation.set(-c.pitch, c.yaw, c.roll, 'YXZ');
    for (const w of roadster.wheels) w.rotation.x = c.wheelSpin;
    const flick = 0.85 + Math.random() * 0.3;
    for (const f of roadster.boostFlames) { f.visible = c.boost > 0.02; f.scale.set(1, 1, c.boost * flick * 1.6); }
    for (const f of roadster.liftFlames) { f.visible = c.jet > 0.02; f.scale.set(1, c.jet * flick * 1.3, 1); }
    const gy = rampHeight(world, c.x, c.z);
    shadow.position.set(c.x, (c.grounded ? c.y : gy) + 0.06, c.z);
    shadow.rotation.z = c.yaw;
    const hgt = Math.max(0, c.y - gy);
    shadow.material.opacity = 0.35 / (1 + hgt * 0.15);

    // traffic
    for (let i = 0; i < n; i++) {
      const t = sim.traffic[i];
      pos.set(t.x, t.y, t.z);
      quat.setFromEuler(euler.set(t.pitch, t.yaw, t.roll, 'YXZ'));
      carM.compose(pos, quat, one);
      m4.multiplyMatrices(carM, bodyOff);
      bodyMesh.setMatrixAt(i, m4);
      m4.multiplyMatrices(carM, cabinOff);
      cabinMesh.setMatrixAt(i, m4);
    }
    bodyMesh.instanceMatrix.needsUpdate = true;
    cabinMesh.instanceMatrix.needsUpdate = true;

    // debris: only the pieces that moved
    let lo = Infinity, hi = -1;
    for (const d of sim.debris) { writeBlock(d); if (d.i < lo) lo = d.i; if (d.i > hi) hi = d.i; }
    for (const d of sim.dirty) { writeBlock(d); if (d.i < lo) lo = d.i; if (d.i > hi) hi = d.i; }
    sim.dirty.length = 0;
    if (hi >= 0) {
      const attr = blockMesh.instanceMatrix;
      attr.clearUpdateRanges();
      attr.addUpdateRange(lo * 16, (hi - lo + 1) * 16);
      attr.needsUpdate = true;
    }

    // camera
    if (menu) {
      cam.orbit += dt * 0.06;
      const r = 230;
      camera.position.set(Math.sin(cam.orbit) * r, 95, Math.cos(cam.orbit) * r);
      camera.lookAt(0, 20, 0);
      setFov(55);
    } else {
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      const sp = c.speed;
      const far = cam.mode === 1;
      const dist = (far ? 13 : 7.2) + Math.min(6, sp * 0.05) + (c.grounded ? 0 : 2);
      const h = (far ? 5.5 : 2.8) + Math.min(2, sp * 0.015) + (c.grounded ? 0 : 1);
      // smooth the camera's offset from the car (not its world position), so it never falls
      // behind however fast the car goes
      const k = 1 - Math.exp(-dt * (c.grounded ? 6 : 4));
      cam.x += (-fx * dist - cam.x) * k; cam.y += (h - cam.y) * k; cam.z += (-fz * dist - cam.z) * k;
      const lk = 1 - Math.exp(-dt * 10);
      cam.lx += (fx * 5 - cam.lx) * lk; cam.ly += (1.2 - cam.ly) * lk; cam.lz += (fz * 5 - cam.lz) * lk;
      cam.shake = Math.max(0, cam.shake - dt * 2.5);
      const s = cam.shake * cam.shake * 0.6;
      camera.position.set(c.x + cam.x + (Math.random() - 0.5) * s, Math.max(1.2, c.y + cam.y) + (Math.random() - 0.5) * s, c.z + cam.z + (Math.random() - 0.5) * s);
      camera.lookAt(c.x + cam.lx, c.y + cam.ly, c.z + cam.lz);
      setFov(62 + Math.min(22, sp * 0.2) + c.boost * 6);
    }
    renderer.render(scene, camera);
  }

  function setFov(f) {
    cam.fov += (f - cam.fov) * 0.1;
    if (Math.abs(camera.fov - cam.fov) > 0.05) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
  }

  /** Snap the chase camera behind the car (after a reset or leaving the menu). */
  function snapCamera() {
    const c = sim.car;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    cam.x = -fx * 9; cam.y = 3.5; cam.z = -fz * 9;
    cam.lx = fx * 5; cam.ly = 1.2; cam.lz = fz * 5;
  }

  /** Rebuild all block matrices (after the city is reset). */
  function resetBlocks() {
    for (const b of blocks) writeBlock(b);
    blockMesh.instanceMatrix.clearUpdateRanges();
    blockMesh.instanceMatrix.needsUpdate = true;
  }

  function resize(w, h, pixelRatio) {
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }

  function setDrawDistance(far) {
    farDist = far;
    camera.far = far;
    camera.updateProjectionMatrix();
    scene.fog.near = far * 0.3;
    scene.fog.far = far * 0.95;
  }

  function setScheme(dark) {
    const s = dark ? SKY.dark : SKY.light;
    renderer.setClearColor(s.sky);
    scene.fog.color.setHex(s.sky);
    hemi.color.setHex(s.hemiTop); hemi.groundColor.setHex(s.hemiBottom); hemi.intensity = s.hemi;
    sun.color.setHex(s.sunColor); sun.intensity = s.sun;
    for (const l of roadster.lights) l.material.color.setHex(dark ? 0xffffff : 0xf4f6ff);
  }

  return {
    update, resize, setDrawDistance, setScheme, snapCamera, resetBlocks,
    shake: (amount) => { cam.shake = Math.min(1.5, cam.shake + amount); },
    toggleCamera: () => { cam.mode = (cam.mode + 1) % 2; },
    get far() { return farDist; },
    renderer,
  };
}

// One flat mesh from a list of [x0, z0, x1, z1] rectangles.
function flatQuads(quads, y, color) {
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
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
}

// Wedge ramps (sloped top, two triangle sides, a tall back face).
function rampGeometry(ramps) {
  const pts = [];
  for (const r of ramps) {
    // corners in local (along, across) → world
    const w = (along, across, y) => {
      const a = along * r.sign;
      return r.axis === 'x' ? [r.x + a, y, r.z + across] : [r.x + across, y, r.z + a];
    };
    const L = r.halfLen, W = r.halfWid, H = r.h;
    const A = w(-L, -W, 0.02), B = w(-L, W, 0.02), C = w(L, W, H), D = w(L, -W, H), E = w(L, W, 0), F = w(L, -W, 0);
    const tri = (p, q, s) => pts.push(...p, ...q, ...s);
    tri(A, B, C); tri(A, C, D); // slope
    tri(F, D, C); tri(F, C, E); // back
    tri(A, D, F); tri(B, E, C); // sides
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.computeVertexNormals();
  return geo;
}

// A low, wide two-seat electric roadster in red, with booster nozzles at the back and lift jets
// underneath. Built from a few extruded side profiles, so it stays cheap to draw.
function buildRoadster() {
  const group = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({ color: 0xc8141e });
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
  group.add(sideExtrude(body, 1.84, paint, 0.07));

  const cabin = new THREE.Shape();
  cabin.moveTo(-1.25, 0.86);
  cabin.quadraticCurveTo(-0.8, 1.08, -0.5, 1.13);
  cabin.lineTo(-0.05, 1.15);
  cabin.lineTo(0.8, 0.86);
  cabin.closePath();
  group.add(sideExtrude(cabin, 1.42, glass, 0.05));

  // wheels (a pivot each so they can spin)
  const tyreGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 16).rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.32, 8).rotateZ(Math.PI / 2);
  const wheels = [];
  for (const [x, z] of [[0.86, 1.38], [-0.86, 1.38], [0.88, -1.36], [-0.88, -1.36]]) {
    const w = new THREE.Group();
    w.position.set(x, 0.36, z);
    w.add(new THREE.Mesh(tyreGeo, dark), new THREE.Mesh(rimGeo, rim));
    group.add(w);
    wheels.push(w);
  }

  // lights
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xf4f6ff });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const lights = [];
  for (const x of [-0.62, 0.62]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.05), lightMat);
    h.position.set(x, 0.56, 2.15);
    h.rotation.y = x > 0 ? 0.25 : -0.25;
    group.add(h);
    lights.push(h);
  }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.04), tailMat);
  tail.position.set(0, 0.74, -2.25);
  group.add(tail);

  // booster nozzles + flames (behind the rear plate, like the real thing)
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
  // lift jets: four downward blue flames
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
  return { group, wheels, boostFlames, liftFlames, lights };
}

// Extrude a side profile (x = length, y = height) across the car's width, centred, nose to +z.
function sideExtrude(shape, width, material, bevel) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2); // length (x) → z
  return new THREE.Mesh(geo, material);
}
