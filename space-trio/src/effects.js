// Explosions and the things they throw about, plus rocks drifting by in the background. Each kind is
// one draw call however many there are, in a fixed pool, so a busy moment never makes new objects.

import * as THREE from '../../pinball/vendor/three.module.min.js';

const BURST_VERT = /* glsl */ `
attribute vec4 aLook; varying vec2 vP; varying float vAge; varying float vSeed; varying vec3 vCol;
void main() {
  vP = position.xy; vAge = aLook.x; vSeed = aLook.y; vCol = instanceColor;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
// a ball of fire: yellow-hot in the middle, and eaten away from the inside by noise as it cools
const BURST_FRAG = /* glsl */ `
varying vec2 vP; varying float vAge; varying float vSeed; varying vec3 vCol;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float r = length(vP);
  if (r > 1.0 || vAge >= 1.0) discard;
  vec2 q = vP * 3.2 + vSeed * 17.0;
  float n = noise(q) * 0.65 + noise(q * 2.3 + vAge * 2.0) * 0.35;
  float body = smoothstep(1.0, 0.55, r + (n - 0.5) * 0.7);
  float left = smoothstep(vAge * 1.25 - 0.25, vAge * 1.25 + 0.12, n * 0.75 + r * 0.3);
  float hot = clamp((1.0 - vAge) * 1.5 - r * 0.9 - (n - 0.5) * 0.9, 0.0, 1.0);
  vec3 col = mix(vCol * 0.55, vCol * 1.15, smoothstep(0.0, 0.35, hot));
  col = mix(col, vec3(1.25, 1.0, 0.5), smoothstep(0.35, 0.95, hot));
  float a = body * left * smoothstep(1.0, 0.7, vAge);
  gl_FragColor = vec4(col * a, a); // covers what's behind it instead of adding up to white
}`;

const hide = new THREE.Matrix4().makeScale(0, 0, 0);

/** Fireballs. */
export function createBursts(parent, max = 48) {
  const look = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  const geo = new THREE.PlaneGeometry(2, 2);
  geo.setAttribute('aLook', look);
  const mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ vertexShader: BURST_VERT, fragmentShader: BURST_FRAG, transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: false }), max);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  const list = Array.from({ length: max }, () => ({ x: 0, y: 0, r: 0, t: 1, life: 1 }));
  const m = new THREE.Matrix4();
  for (let i = 0; i < max; i++) { mesh.setMatrixAt(i, hide); mesh.setColorAt(i, new THREE.Color(1, 1, 1)); }
  parent.add(mesh);
  let next = 0;
  let live = 0;
  return {
    add(x, y, r, color, life, wait = 0) {
      const b = list[next];
      Object.assign(b, { x, y, r, life, t: -wait });
      look.array[next * 4 + 1] = (x * 0.013 + y * 0.029 + next) % 7;
      mesh.setColorAt(next, color);
      mesh.instanceColor.needsUpdate = true;
      next = (next + 1) % max;
      live = Math.max(live, wait + life);
    },
    update(dt) {
      mesh.visible = live > 0;
      if (live <= 0) return;
      live -= dt;
      for (let i = 0; i < max; i++) {
        const b = list[i];
        if (b.t >= b.life) continue;
        b.t += dt;
        const age = Math.min(1, Math.max(0, b.t / b.life));
        look.array[i * 4] = age;
        if (b.t <= 0 || age >= 1) { mesh.setMatrixAt(i, hide); continue; }
        const size = b.r * (0.35 + 0.65 * (1 - (1 - age) ** 4)); // out fast, then hangs
        mesh.setMatrixAt(i, m.makeScale(size, size, 1).setPosition(b.x, b.y, 40));
      }
      mesh.instanceMatrix.needsUpdate = true;
      look.needsUpdate = true;
    },
  };
}

/** Shock waves: thin rings that race out to a size. */
export function createWaves(parent, max = 8) {
  const geo = new THREE.RingGeometry(0.94, 1, 80);
  const list = Array.from({ length: max }, () => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    mesh.visible = false;
    mesh.renderOrder = 4;
    parent.add(mesh);
    return { mesh, t: 0, r: 1, life: 1 };
  });
  let next = 0;
  return {
    add(x, y, r, color, life) {
      const w = list[next];
      next = (next + 1) % max;
      Object.assign(w, { t: 0, r, life });
      w.mesh.position.set(x, y, 30);
      w.mesh.material.color.copy(color).multiplyScalar(2.4);
      w.mesh.visible = true;
    },
    update(dt) {
      for (const w of list) {
        if (!w.mesh.visible) continue;
        w.t += dt;
        const u = w.t / w.life;
        if (u >= 1) { w.mesh.visible = false; continue; }
        w.mesh.scale.setScalar(Math.max(1, w.r * (1 - (1 - u) ** 3)));
        w.mesh.material.opacity = (1 - u) ** 1.5;
      }
    },
  };
}

/** Splinters in the colour of whatever broke, tumbling to a stop. */
export function createShards(parent, max = 120) {
  const mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(7).scale(1, 0.75, 0.5), new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.2, flatShading: true }), max);
  mesh.frustumCulled = false;
  const list = Array.from({ length: max }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, spin: 0, t: 1, life: 1, size: 1 }));
  for (let i = 0; i < max; i++) { mesh.setMatrixAt(i, hide); mesh.setColorAt(i, new THREE.Color(1, 1, 1)); }
  parent.add(mesh);
  const put = new THREE.Object3D();
  let next = 0;
  let live = 0;
  return {
    burst(x, y, color, count, speed) {
      for (let k = 0; k < count; k++) {
        const a = Math.random() * Math.PI * 2;
        const v = speed * (0.3 + Math.random() * 0.7);
        Object.assign(list[next], { x, y, z: Math.random() * 30, vx: Math.cos(a) * v, vy: Math.sin(a) * v, spin: (Math.random() - 0.5) * 16, t: 0, life: 0.5 + Math.random() * 0.5, size: 0.6 + Math.random() * 0.9 });
        mesh.setColorAt(next, color);
        next = (next + 1) % max;
      }
      mesh.instanceColor.needsUpdate = true;
      live = 1;
    },
    update(dt) {
      mesh.visible = live > 0;
      if (live <= 0) return;
      live -= dt;
      const drag = Math.exp(-2.2 * dt);
      for (let i = 0; i < max; i++) {
        const p = list[i];
        if (p.t >= p.life) continue;
        p.t += dt;
        if (p.t >= p.life) { mesh.setMatrixAt(i, hide); continue; }
        p.vx *= drag;
        p.vy *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        put.position.set(p.x, p.y, p.z);
        put.rotation.set(p.spin * p.t, p.spin * p.t * 0.7, i);
        put.scale.setScalar(p.size * (1 - (p.t / p.life) ** 3));
        put.updateMatrix();
        mesh.setMatrixAt(i, put.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Dark rocks sliding past, well behind the game, for a feeling of speed and depth. */
export function createRocks(parent, max = 16) {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, flatShading: true, envMapIntensity: 0.1 }), max);
  mesh.frustumCulled = false;
  parent.add(mesh);
  const put = new THREE.Object3D();
  const chance = (i) => { const n = Math.sin(i * 78.233 + 1.7) * 43758.5453; return n - Math.floor(n); };
  const list = Array.from({ length: max }, (_, i) => ({ x: chance(i) - 0.5, y: chance(i + 50) - 0.5, z: -500 - chance(i + 90) * 700, size: 8 + chance(i + 130) * 20, spin: chance(i + 170) - 0.5 }));
  let seen = { w: 1, h: 1 };
  let clock = 0;
  return {
    resize(s) { seen = s; },
    tint(hex) { mesh.material.color.set(hex).multiplyScalar(0.55); },
    move(dt, sway) {
      clock += dt;
      for (let i = 0; i < max; i++) {
        const r = list[i];
        r.y -= (dt * 42 * (900 / -r.z)) / seen.h;
        if (r.y < -0.95) r.y += 1.9;
        put.position.set(r.x * seen.w * 1.9 - sway * 0.7, r.y * seen.h, r.z);
        put.rotation.set(clock * r.spin, clock * r.spin * 0.6, i);
        put.scale.set(r.size, r.size * 0.8, r.size * 0.9);
        put.updateMatrix();
        mesh.setMatrixAt(i, put.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
