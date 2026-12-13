// Effects that exist only on screen (physics never sees them): chips and shards that fly off a
// smash, bounce and fade, and soft dust clouds and sparks. Fixed-size pools allocated once; the
// per-frame update only does arithmetic on typed arrays and uploads the instance matrices.

import * as THREE from '../vendor/three.module.min.js';
import { chipGeometry, shardGeometry } from './shapes.js';
import { puffTexture } from './textures.js';

const GRAVITY = 20;

/**
 * @param scene     the three.js scene
 * @param floorAt   (x, z, y) => height of whatever a piece at (x, y, z) would land on
 * @param envMap    reflections for the shiny shards (optional)
 */
export function createFx(scene, floorAt, envMap = null) {
  let level = 1; // effects level 0..1 (Graphics setting)

  // ---------------------------------------------------------------- pieces (chips + shards)
  const chipMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const shardMat = new THREE.MeshPhongMaterial({ side: THREE.DoubleSide, shininess: 90, specular: 0x8899aa, envMap, reflectivity: 0.35, combine: THREE.MixOperation });
  const pools = [makePool(chipGeometry(), chipMat, 700), makePool(shardGeometry(), shardMat, 500)];
  const [chips, shards] = pools;

  function makePool(geo, mat, max) {
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.count = 0;
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(mesh);
    return {
      mesh, max, next: 0, alive: 0, top: 0,
      p: new Float32Array(max * 3), v: new Float32Array(max * 3),
      r: new Float32Array(max * 3), w: new Float32Array(max * 3), s: new Float32Array(max * 3),
      life: new Float32Array(max), floor: new Float32Array(max), check: new Float32Array(max), drag: new Float32Array(max),
    };
  }

  const col = new THREE.Color();
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scl = new THREE.Vector3();

  /**
   * Throw `count` pieces out of a box (centre x,y,z, half sizes hx,hy,hz) moving at (vx,vy,vz).
   * shape: 'chip' | 'splinter' | 'shard' | 'leaf' | 'straw'. size: about how big (m).
   */
  function pieces(shape, count, hex, x, y, z, hx, hy, hz, vx, vy, vz, size = 0.5, scatter = 5) {
    const pool = shape === 'chip' || shape === 'splinter' ? chips : shards;
    col.setHex(hex);
    for (let k = 0; k < count; k++) {
      const i = pool.next;
      pool.next = (pool.next + 1) % pool.max;
      const j = i * 3;
      pool.p[j] = x + (Math.random() * 2 - 1) * hx;
      pool.p[j + 1] = y + (Math.random() * 2 - 1) * hy;
      pool.p[j + 2] = z + (Math.random() * 2 - 1) * hz;
      // outwards from the middle of the block, plus the block's own motion
      const ox = pool.p[j] - x, oz = pool.p[j + 2] - z;
      const od = Math.hypot(ox, oz) || 1;
      const out = scatter * (0.4 + Math.random() * 0.8);
      pool.v[j] = vx * 0.7 + (ox / od) * out + (Math.random() - 0.5) * scatter * 0.5;
      pool.v[j + 1] = vy * 0.5 + Math.random() * scatter * 0.9;
      pool.v[j + 2] = vz * 0.7 + (oz / od) * out + (Math.random() - 0.5) * scatter * 0.5;
      pool.r[j] = Math.random() * 6; pool.r[j + 1] = Math.random() * 6; pool.r[j + 2] = Math.random() * 6;
      const spin = shape === 'leaf' || shape === 'straw' ? 4 : 9;
      pool.w[j] = (Math.random() - 0.5) * spin; pool.w[j + 1] = (Math.random() - 0.5) * spin; pool.w[j + 2] = (Math.random() - 0.5) * spin;
      const sz = size * (0.5 + Math.random() * 0.9);
      if (shape === 'splinter') { pool.s[j] = sz * 0.35; pool.s[j + 1] = sz * 0.35; pool.s[j + 2] = sz * 2.2; }
      else if (shape === 'straw') { pool.s[j] = sz * 0.08; pool.s[j + 1] = 1; pool.s[j + 2] = sz * 1.4; }
      else if (shape === 'leaf') { pool.s[j] = sz * 0.6; pool.s[j + 1] = 1; pool.s[j + 2] = sz * 0.8; }
      else { pool.s[j] = sz; pool.s[j + 1] = sz; pool.s[j + 2] = sz; }
      // leaves and straw flutter down slowly
      pool.drag[i] = shape === 'leaf' || shape === 'straw' ? 2.2 : 0.15;
      pool.life[i] = 2.5 + Math.random() * 2.5;
      pool.floor[i] = floorAt(pool.p[j], pool.p[j + 2], pool.p[j + 1]);
      pool.check[i] = Math.random() * 0.25;
      const v = 0.85 + Math.random() * 0.3;
      pool.mesh.setColorAt(i, col.setRGB(col.r * v, col.g * v, col.b * v));
      col.setHex(hex);
      pool.top = Math.max(pool.top, i + 1);
    }
    pool.alive = pool.max;
    pool.mesh.instanceColor.needsUpdate = true;
  }

  function stepPool(pool, dt) {
    if (!pool.alive) return;
    let alive = 0;
    const { p, v, r, w, s, life } = pool;
    for (let i = 0; i < pool.top; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const j = i * 3;
      if (life[i] <= 0) { pool.mesh.setMatrixAt(i, m4.makeScale(0, 0, 0)); continue; }
      alive += 1;
      const drag = pool.drag[i];
      v[j + 1] -= GRAVITY * dt * (drag > 1 ? 0.15 : 1);
      if (drag > 1) { v[j] -= v[j] * drag * dt * 0.5; v[j + 1] -= v[j + 1] * drag * dt; v[j + 2] -= v[j + 2] * drag * dt * 0.5; }
      p[j] += v[j] * dt; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt;
      pool.check[i] -= dt;
      if (pool.check[i] <= 0) { pool.check[i] = 0.25; pool.floor[i] = floorAt(p[j], p[j + 2], p[j + 1]); }
      const rest = pool.floor[i] + s[j + 1] * 0.3;
      if (p[j + 1] < rest) {
        p[j + 1] = rest;
        if (v[j + 1] < 0) v[j + 1] = -v[j + 1] * 0.3;
        v[j] *= 0.6; v[j + 2] *= 0.6;
        w[j] *= 0.6; w[j + 1] *= 0.6; w[j + 2] *= 0.6;
      } else {
        r[j] += w[j] * dt; r[j + 1] += w[j + 1] * dt; r[j + 2] += w[j + 2] * dt;
      }
      const fade = life[i] < 0.6 ? life[i] / 0.6 : 1; // shrink away at the end
      pos.set(p[j], p[j + 1], p[j + 2]);
      quat.setFromEuler(euler.set(r[j], r[j + 1], r[j + 2]));
      scl.set(s[j] * fade, s[j + 1] * fade, s[j + 2] * fade);
      pool.mesh.setMatrixAt(i, m4.compose(pos, quat, scl));
    }
    pool.alive = alive;
    if (!alive) pool.top = 0;
    pool.mesh.count = pool.top;
    pool.mesh.instanceMatrix.clearUpdateRanges();
    pool.mesh.instanceMatrix.addUpdateRange(0, Math.max(1, pool.top) * 16);
    pool.mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- particles (dust, smoke, sparks)
  // Soft round sprites (GL points), sized in metres, so they work in both split-screen views.
  const MAXP = 700;
  const pPos = new Float32Array(MAXP * 3);
  const pCol = new Float32Array(MAXP * 3);
  const pSize = new Float32Array(MAXP);
  const pAlpha = new Float32Array(MAXP);
  const pVel = new Float32Array(MAXP * 3);
  const pLife = new Float32Array(MAXP);
  const pMax = new Float32Array(MAXP);
  const pGrow = new Float32Array(MAXP);
  const pA0 = new Float32Array(MAXP);
  const pGrav = new Float32Array(MAXP);
  const pDrag = new Float32Array(MAXP);
  for (let i = 0; i < MAXP; i++) pPos[i * 3 + 1] = -1000;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('size', new THREE.BufferAttribute(pSize, 1).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('alpha', new THREE.BufferAttribute(pAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const pMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null }, scale: { value: 400 }, maxSize: { value: 256 }, light: { value: 1 } }]),
    vertexShader: `
      attribute float size;
      attribute float alpha;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float scale;
      uniform float maxSize;
      #include <fog_pars_vertex>
      void main() {
        vColor = color;
        vAlpha = alpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = alpha <= 0.0 ? 0.0 : min(maxSize, size * scale / max(0.5, -mvPosition.z));
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D map;
      uniform float light;
      varying vec3 vColor;
      varying float vAlpha;
      #include <fog_pars_fragment>
      void main() {
        vec4 t = texture2D(map, gl_PointCoord);
        gl_FragColor = vec4(vColor * light, t.a * vAlpha);
        if (gl_FragColor.a < 0.01) discard;
        #include <fog_fragment>
      }`,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  pMat.uniforms.map.value = puffTexture();
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  points.renderOrder = 2;
  scene.add(points);
  let pNext = 0, pAlive = 0;

  function particle(x, y, z, vx, vy, vz, hex, size, grow, life, alpha, gravity, drag) {
    const i = pNext;
    pNext = (pNext + 1) % MAXP;
    const j = i * 3;
    pPos[j] = x; pPos[j + 1] = y; pPos[j + 2] = z;
    pVel[j] = vx; pVel[j + 1] = vy; pVel[j + 2] = vz;
    col.setHex(hex);
    const v = 0.9 + Math.random() * 0.2;
    pCol[j] = col.r * v; pCol[j + 1] = col.g * v; pCol[j + 2] = col.b * v;
    pSize[i] = size; pGrow[i] = grow; pLife[i] = life; pMax[i] = life; pA0[i] = alpha; pAlpha[i] = 0;
    pGrav[i] = gravity; pDrag[i] = drag;
    pAlive = MAXP;
  }

  /** A billowing dust cloud filling a box (half sizes hx, hy, hz), drifting with (vx, vz). */
  function dust(count, hex, x, y, z, hx, hy, hz, vx = 0, vz = 0, size = 4) {
    for (let k = 0; k < count; k++) {
      particle(
        x + (Math.random() * 2 - 1) * hx, y + (Math.random() * 2 - 1) * hy, z + (Math.random() * 2 - 1) * hz,
        vx * 0.3 + (Math.random() - 0.5) * 3, 0.3 + Math.random() * 1, vz * 0.3 + (Math.random() - 0.5) * 3,
        hex, size * (0.6 + Math.random() * 0.6), size * (0.5 + Math.random() * 0.6), 2 + Math.random() * 2, 0.55 + Math.random() * 0.25, -0.03, 1.2,
      );
    }
    pGeo.attributes.color.needsUpdate = true;
  }

  /** A low ring of dust rolling out from a collapsing building. */
  function dustRing(x, z, radius, hex, count) {
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + Math.random() * 0.3;
      const sp = 5 + Math.random() * 5;
      particle(
        x + Math.cos(a) * radius, 1 + Math.random() * 3, z + Math.sin(a) * radius,
        Math.cos(a) * sp, 0.3 + Math.random() * 0.8, Math.sin(a) * sp,
        hex, 6 + Math.random() * 4, 8 + Math.random() * 6, 3.5 + Math.random() * 2.5, 0.7, -0.02, 0.6,
      );
    }
    pGeo.attributes.color.needsUpdate = true;
  }

  /** Small bright bits that fall (sparks, confetti, glitter). */
  function sparks(count, hex, x, y, z, speed = 6, size = 0.35) {
    for (let k = 0; k < count; k++) {
      particle(
        x, y, z, (Math.random() - 0.5) * speed, Math.random() * speed * 0.8, (Math.random() - 0.5) * speed,
        hex, size * (0.7 + Math.random() * 0.6), 0, 0.6 + Math.random() * 0.8, 1, 1, 0.3,
      );
    }
    pGeo.attributes.color.needsUpdate = true;
  }

  function stepParticles(dt) {
    if (!pAlive) return;
    let alive = 0;
    for (let i = 0; i < MAXP; i++) {
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt;
      const j = i * 3;
      if (pLife[i] <= 0) { pAlpha[i] = 0; pPos[j + 1] = -1000; continue; }
      alive += 1;
      const t = 1 - pLife[i] / pMax[i]; // 0 → 1 over its life
      pVel[j + 1] -= GRAVITY * pGrav[i] * dt;
      const k = Math.max(0, 1 - pDrag[i] * dt);
      pVel[j] *= k; pVel[j + 1] *= k; pVel[j + 2] *= k;
      pPos[j] += pVel[j] * dt;
      pPos[j + 1] = Math.max(0.2, pPos[j + 1] + pVel[j + 1] * dt);
      pPos[j + 2] += pVel[j + 2] * dt;
      pSize[i] += pGrow[i] * dt / pMax[i];
      // fade in quickly, then out
      pAlpha[i] = pA0[i] * Math.min(1, t * 8) * (1 - t) * (1 - t);
    }
    pAlive = alive;
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.size.needsUpdate = true;
    pGeo.attributes.alpha.needsUpdate = true;
  }

  return {
    pieces, dust, dustRing, sparks,
    get level() { return level; },
    setLevel(l) { level = l; },
    update(dt) {
      stepPool(chips, dt);
      stepPool(shards, dt);
      stepParticles(dt);
    },
    /** Call before drawing each view: sprite sizes depend on the view's height and field of view. */
    setView(camera, heightPx) {
      pMat.uniforms.scale.value = heightPx / (2 * Math.tan((camera.fov * Math.PI) / 360));
    },
    setMaxPointSize(px) { pMat.uniforms.maxSize.value = px; },
    setLight(l) { pMat.uniforms.light.value = l; },
    setEnvMap(env) { shardMat.envMap = env; },
    clear() {
      for (const pool of pools) { pool.life.fill(0); pool.alive = 0; pool.top = 0; pool.mesh.count = 0; }
      pLife.fill(0); pAlpha.fill(0); pAlive = MAXP;
    },
  };
}
