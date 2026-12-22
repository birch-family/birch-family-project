// The set: a goblin maintenance tunnel cut open like a stage. Static scenery is three draw calls;
// everything the player can use is its own object so it can move, break or light up.
import * as THREE from '../vendor/three.module.min.js';
import { Sculpt, clay, block, ball, pill, tube, cone, ringG, turned, STONE, METAL, RUST, CLOTH, GLOW } from '../src/arena/clay.js';
import { W, D, PIT, WATER, isPit, isWater } from './rules.js';

export const at = (x, z, y = 0) => new THREE.Vector3(x - (W - 1) / 2, y, z - (D - 1) / 2);
const mul = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mixc = (a, b, k) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;

function surroundings(renderer) { // what metal and water reflect
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10), new THREE.MeshBasicMaterial({ color: 0x0b1614, side: THREE.BackSide })));
  const lamp = (c, k, p, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); s.add(m); };
  lamp('#ffd9a0', 9, [3, 8, 4], 4, 2); lamp('#ff7a2a', 7, [0, 1, -8], 4, 3); lamp('#4fe0a0', 2.4, [-8, 2, 0], 6, 3); lamp('#5f86b8', 1.6, [7, 3, 3], 5, 5);
  const g = new THREE.PMREMGenerator(renderer); const t = g.fromScene(s, 0.03).texture; g.dispose();
  return t;
}

const WATER_FRAG = /* glsl */ `
uniform float uT; uniform float uLive; uniform vec4 uDrop; varying vec3 vP; varying vec3 vW;
float h(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.3); return fract(p.x * p.y); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
float lift(vec2 p) {
  float v = n(p * 2.2 + uT * 0.22) + 0.5 * n(p * 5.1 - uT * 0.31);
  float r = length(p - uDrop.xy); float age = uT - uDrop.z;
  return v * 0.0085 + 0.05 * sin(r * 16.0 - age * 13.0) * exp(-r * 1.6) * exp(-age * 2.2) * step(0.0, age);
}
float arcs(vec2 p, float s) { float v = abs(n(p * 2.4 + s) + 0.5 * n(p * 6.0 - s * 1.7) - 0.75); return smoothstep(0.045, 0.0, v); }
void main() {
  vec2 p = vW.xz; float e = 0.03; float a = lift(p);
  vec3 N = normalize(vec3(a - lift(p + vec2(e, 0)), e, a - lift(p + vec2(0, e))));
  vec3 V = normalize(cameraPosition - vW); vec3 R = reflect(-V, N);
  float fres = 0.06 + 0.94 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
  vec3 sky = mix(vec3(0.02, 0.05, 0.05), vec3(0.10, 0.34, 0.27), smoothstep(-0.2, 0.9, -R.x * 0.7 + R.y * 0.2));
  sky += vec3(2.6, 0.95, 0.25) * pow(max(dot(R, normalize(vec3(-0.45, 0.42, -0.8))), 0.0), 14.0);
  sky += vec3(3.2, 2.5, 1.6) * pow(max(dot(R, normalize(vec3(0.25, 0.9, -0.35))), 0.0), 90.0);
  vec3 col = mix(vec3(0.008, 0.05, 0.052) + vec3(0.0, 0.022, 0.02) * n(p * 1.7 + uT * 0.05), sky, clamp(fres + 0.16, 0.0, 1.0));
  float z = arcs(p, floor(uT * 14.0) * 3.7) + 0.6 * arcs(p * 1.7, floor(uT * 19.0) * 5.1);
  col += uLive * (vec3(0.35, 1.3, 2.6) * z * 2.2 + vec3(0.02, 0.12, 0.22));
  gl_FragColor = vec4(col, 0.93);
}`;

export function buildRoom(scene, renderer) {
  const rnd = mul(11);
  const jit = (k) => (rnd() - 0.5) * k;
  scene.environment = surroundings(renderer);
  scene.environmentIntensity = 0.55;
  const stone = clay(); const props = {};
  const x0 = -W / 2; const z0 = -D / 2;

  // ---- floor: every slab laid by hand, a little crooked
  const floor = new Sculpt();
  for (let x = 0; x < W; x += 1) for (let z = 0; z < D; z += 1) {
    if (isPit(x, z)) continue;
    const c = at(x, z); const wet = isWater(x, z);
    const edge = PIT.some(([a, b]) => Math.abs(a - x) + Math.abs(b - z) === 1);
    let col = mixc('#5d6660', '#7b7668', rnd()); if (edge) col = mixc(col, '#8a7a2c', 0.32); if (wet) col = '#2c3834';
    if (!wet && !edge && rnd() < 0.1) { // a cracked slab: two pieces
      const k = 0.35 + rnd() * 0.3; floor.add(block(0.96, 0.24, 0.96, 0.035), col, STONE, [c.x - (1 - k) / 2, -0.12 + jit(0.03), c.z], [jit(0.03), 0, jit(0.03)], [k - 0.015, 1, 1]).add(block(0.96, 0.24, 0.96, 0.035), mixc(col, '#000000', 0.12), STONE, [c.x + k / 2, -0.125 + jit(0.03), c.z], [jit(0.03), 0, jit(0.04)], [1 - k - 0.015, 1, 1]);
    } else floor.add(block(0.965, 0.24, 0.965, 0.035), col, wet ? { rough: 0.35, grain: 0.6 } : STONE, [c.x, (wet ? -0.3 : -0.12) + jit(0.022), c.z], [jit(0.018), jit(0.012), jit(0.018)]);
  }
  for (let i = 0; i < 90; i += 1) { const x = x0 + rnd() * W; const z = z0 + rnd() * D; const s = 0.02 + rnd() * 0.05; const tx = Math.round(x + 4); const tz = Math.round(z + 3); if (!isPit(tx, tz) && !isWater(tx, tz)) floor.add(block(1, 1, 1, 0.2), mixc('#6a665c', '#3f463f', rnd()), STONE, [x, s * 0.4, z], [rnd() * 3, rnd() * 3, rnd() * 3], s); }
  floor.add(block(W + 0.7, 0.9, 0.35, 0.05), '#2b2f2c', STONE, [0, -0.66, D / 2 + 0.16]).add(block(0.35, 0.9, D + 0.35, 0.05), '#2b2f2c', STONE, [W / 2 + 0.17, -0.66, 0]);
  for (let i = 0; i < 26; i += 1) floor.add(block(0.5, 0.4, 0.3, 0.05), mixc('#383d39', '#4c4a42', rnd()), STONE, [x0 + rnd() * W, -0.45 - rnd() * 0.7, D / 2 + 0.26 + rnd() * 0.12], [jit(0.2), jit(0.2), jit(0.2)]);
  // the pit's shaft
  const pc = at(4.5, 3); for (let i = 0; i < 7; i += 1) for (const [dx, dz, w, d] of [[0, -0.56, 2.1, 0.14], [0, 0.56, 2.1, 0.14], [-1.06, 0, 0.14, 1.1], [1.06, 0, 0.14, 1.1]]) floor.add(block(1, 0.34, 1, 0.03), mixc('#3a3a34', '#120a06', i / 7), STONE, [pc.x + dx, -0.42 - i * 0.36, pc.z + dz], [0, jit(0.01), 0], [w, 1, d]);
  for (let i = 0; i < 5; i += 1) floor.add(pill(0.022, 0.24, 8), '#6b4a36', RUST, [pc.x - 0.8 + i * 0.4 + jit(0.1), -0.06, pc.z - 0.42], [1.2 + jit(0.5), 0, jit(0.6)]); // the torn grate
  scene.add(floor.mesh(stone));
  const glowDisc = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.1), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff5a14').multiplyScalar(1.6) }));
  glowDisc.rotation.x = -Math.PI / 2; glowDisc.position.set(pc.x, -2.9, pc.z); scene.add(glowDisc);

  // ---- walls: brick by brick, with moss that glows
  const wall = new Sculpt(); const moss = new Sculpt(); const doorX = at(4, 0).x;
  const brick = (px, py, pz, along) => { const c = mixc(rnd() < 0.18 ? '#7a4a38' : '#5b5d55', '#39443f', rnd()); wall.add(block(0.5, 0.235, 0.26, 0.03), mixc(c, '#0c1210', Math.max(0, (py - 1.7) * 0.42)), STONE, [px + (along ? 0 : jit(0.05)), py, pz + (along ? jit(0.05) : 0)], [jit(0.02), along ? jit(0.02) : Math.PI / 2 + jit(0.02), 0]); };
  const rows = 13;
  for (let r = 0; r < rows; r += 1) {
    const y = 0.12 + r * 0.25;
    for (let i = -1; i < W * 2 + 1; i += 1) { const x = x0 + i * 0.515 + (r % 2) * 0.25; if (x > W / 2 + 0.1 || (Math.abs(x - doorX) < 0.78 && y < 2.05) || (r > 9 && rnd() < (r - 9) * 0.2)) continue; brick(x, y, z0 - 0.16, true); }
    for (let i = 0; i < D * 2; i += 1) { const z = z0 + i * 0.515 + (r % 2) * 0.25; if (z > D / 2 - 0.05 || y > 3.1 - i * 0.12 || (Math.abs(z) < 0.62 && y < 1.7)) continue; brick(x0 - 0.16, y, z, false); }
  }
  const clump = (x, y, z, n, spread) => { for (let i = 0; i < n; i += 1) moss.add(ball(1, 8), mixc('#3dffb0', '#a8ff5c', rnd()), GLOW(0.35 + rnd() * 1.1), [x + (z < z0 + 0.1 ? jit(spread) : 0), y + jit(spread * 0.7), z + (z < z0 + 0.1 ? 0 : jit(spread))], [0, 0, 0], [0.02 + rnd() * 0.05, 0.02 + rnd() * 0.05, 0.02 + rnd() * 0.03]); };
  clump(-2.9, 2.25, z0 - 0.01, 46, 1.0); clump(2.0, 2.3, z0 - 0.01, 34, 0.9); clump(x0 - 0.01, 1.55, -1.9, 44, 1.1); clump(x0 - 0.01, 0.8, 1.6, 30, 0.8); clump(3.9, 1.2, z0 - 0.01, 22, 0.6);
  // the way in on the left: worn steps going up into the dark
  for (let i = 0; i < 4; i += 1) wall.add(block(0.4, 0.22, 1.1, 0.04), '#4b4f49', STONE, [x0 - 0.3 - i * 0.36, 0.05 + i * 0.2, 0]);
  wall.add(block(0.32, 0.26, 1.7, 0.05), '#6a6656', STONE, [x0 - 0.13, 1.82, 0]);
  // the furnace door
  for (let i = 0; i < 9; i += 1) { const a = Math.PI * (i / 8); wall.add(block(0.32, 0.34, 0.42, 0.05), mixc('#77705c', '#5a5a50', rnd()), STONE, [doorX - Math.cos(a) * 0.86, 1.28 + Math.sin(a) * 0.82, z0 - 0.08], [0, 0, a - Math.PI / 2]); }
  for (const s of [-1, 1]) for (let i = 0; i < 4; i += 1) wall.add(block(0.34, 0.32, 0.42, 0.05), mixc('#77705c', '#5a5a50', rnd()), STONE, [doorX + s * 0.87, 0.16 + i * 0.32, z0 - 0.08], [0, 0, 0]);
  // pipes: the reason goblins live here
  const pipe = (y, z, r, col, a, b) => { wall.add(tube(r, r, 1, 16), col, RUST, [(a + b) / 2, y, z], [0, 0, Math.PI / 2], [1, b - a, 1]); for (let x = a + 0.5; x < b; x += 1.35) wall.add(tube(r * 1.32, r * 1.32, 0.09, 16), mixc(col, '#000000', 0.3), METAL, [x, y, z], [0, 0, Math.PI / 2]).add(block(0.06, 0.12, 0.2, 0.02), '#2b2f2c', METAL, [x + 0.2, y, z - 0.1]); };
  pipe(2.62, z0 + 0.16, 0.13, '#a8623a', x0 - 0.1, W / 2 + 0.2); pipe(2.93, z0 + 0.1, 0.075, '#6f8c7c', x0 - 0.1, W / 2 - 0.4);
  const vx = at(2, 0).x;
  wall.add(tube(0.1, 0.1, 1.55, 14), '#a8623a', RUST, [vx, 1.82, z0 + 0.2]).add(ball(0.15, 14), '#8a4a2c', RUST, [vx, 1.02, z0 + 0.24]).add(tube(0.1, 0.15, 0.5, 16), '#8a8f92', METAL, [vx, 0.72, z0 + 0.44], [0.95, 0, 0]).add(ringG(0.14, 0.03), '#c9cfd2', METAL, [vx, 0.58, z0 + 0.64], [2.5, 0, 0]).add(tube(0.13, 0.17, 0.12, 14), '#55524a', RUST, [vx, 0.06, z0 + 0.3]).add(tube(0.075, 0.075, 0.75, 12), '#a8623a', RUST, [vx, 0.42, z0 + 0.28]);
  scene.add(wall.mesh(stone)); scene.add(moss.mesh(stone, { cast: false }));

  // ---- things you can use
  const own = (name, tile, fn) => { const g = new THREE.Group(); g.position.copy(tile); const s = new Sculpt(); const m = clay({ rim: 0x000000 }); fn(s, g, m); if (s.parts.length) g.add(s.mesh(m)); g.userData.u = m.userData.u; scene.add(g); props[name] = g; return g; };
  own('valve', at(2, 0), (s, g, m) => { // the red wheel
    const w = new Sculpt(); w.add(ringG(0.2, 0.034), '#e0281c', { rough: 0.45, metal: 0.2, grain: 0.35 }).add(ball(0.05, 12), '#d8dde0', METAL);
    for (let i = 0; i < 4; i += 1) w.add(pill(0.02, 0.28, 8), '#c4231a', { rough: 0.45, metal: 0.2, grain: 0.35 }, [0, 0, 0], [0, 0, (i * Math.PI) / 4]);
    const wheel = w.mesh(m); wheel.position.set(0, 1.03, -0.06); g.add(wheel); g.userData.wheel = wheel;
  });
  own('rack', at(7, 0), (s, g, m) => {
    const p = new THREE.Group(); p.position.set(0, 0, 0.32); g.add(p); g.userData.pivot = p;
    const r = new Sculpt(); const steel = '#7d8a90';
    for (const x of [-0.42, 0.42]) for (const z of [-0.52, -0.08]) r.add(block(0.06, 2.3, 0.06, 0.012), steel, RUST, [x, 1.15, z]);
    for (const y of [0.18, 0.82, 1.46, 2.1]) r.add(block(0.94, 0.05, 0.54, 0.015), steel, RUST, [0, y, -0.3]);
    const box = (x, y, w, h, d, c) => r.add(block(w, h, d, 0.025), c, { rough: 0.9, grain: 0.7 }, [x, y + h / 2 + 0.03, -0.3], [0, jit(0.4), 0]);
    box(-0.22, 0.18, 0.36, 0.34, 0.36, '#8a6a42'); box(0.2, 0.18, 0.3, 0.24, 0.32, '#6d7f58'); box(-0.18, 0.82, 0.4, 0.28, 0.34, '#9a7446'); box(0.24, 0.82, 0.24, 0.4, 0.26, '#a63a2c'); box(-0.24, 1.46, 0.3, 0.36, 0.32, '#5d6f86'); box(0.18, 1.46, 0.36, 0.22, 0.34, '#8a6a42');
    r.add(ball(0.17, 14), '#8f9aa0', METAL, [0.1, 2.3, -0.3]).add(tube(0.14, 0.14, 0.26, 14), '#c9822e', RUST, [-0.24, 2.26, -0.3]);
    p.add(r.mesh(m));
  });
  own('cable', at(8, 3), (s, g, m) => {
    s.add(tube(0.17, 0.24, 0.14, 14), '#3b3f3d', RUST, [0, 0.07, 0]).add(tube(0.055, 0.06, 1.5, 12), '#5c6468', RUST, [0, 0.8, 0]).add(block(0.4, 0.5, 0.24, 0.035), '#d8a516', { rough: 0.5, metal: 0.2, grain: 0.55 }, [0, 1.4, 0.02]).add(block(0.3, 0.38, 0.03, 0.01), '#2a2d2b', METAL, [0, 1.4, 0.15])
      .add(cone(0.075, 0.16, 3), '#ffd21c', GLOW(0.9), [0, 1.42, 0.17], [0, Math.PI, 0], [1, 1, 0.2]).add(ball(0.045, 10), '#4fd8ff', GLOW(4), [0.13, 1.71, 0.02]);
    const line = (pts) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q))), 26, 0.03, 8);
    const black = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.45 });
    const up = new THREE.Mesh(line([[-0.15, 1.5, 0.05], [-0.6, 1.0, 0.5], [-1.0, 1.05, 0.85], [-1.25, 0.72, 1.0]]), black); const down = new THREE.Mesh(line([[-0.15, 1.5, 0.05], [-0.5, 0.5, 0.45], [-0.85, 0.02, 0.9], [-1.6, -0.03, 1.2]]), black);
    up.castShadow = true; down.visible = false; g.add(up, down); g.userData.up = up; g.userData.down = down; g.userData.tip = new THREE.Vector3(...[-1.25, 0.72, 1.0]);
  });
  const barrel = (name, x, z) => own(name, at(x, z), (s, g, m) => {
    const p = new THREE.Group(); p.position.y = 0.42; g.add(p); g.userData.pivot = p; const r = new Sculpt();
    r.add(turned([[0, -0.42], [0.27, -0.42], [0.3, -0.39], [0.29, -0.17], [0.315, -0.15], [0.29, -0.13], [0.29, 0.13], [0.315, 0.15], [0.29, 0.17], [0.3, 0.39], [0.27, 0.42], [0.25, 0.39], [0, 0.39]], 26), '#c72a1c', { rough: 0.42, metal: 0.25, grain: 0.6 })
      .add(tube(0.297, 0.297, 0.2, 26, true), '#f2c21d', { rough: 0.5, grain: 0.5 }).add(tube(0.045, 0.045, 0.05, 10), '#c9cfd2', METAL, [0.13, 0.41, 0]);
    for (let i = 0; i < 3; i += 1) { const a = i * 2.094 + 0.6; r.add(cone(0.075, 0.13, 3), '#1a1410', { rough: 0.7 }, [Math.sin(a) * 0.293, 0, Math.cos(a) * 0.293], [0, a + Math.PI, 0], [1, 1, 0.12]); }
    p.add(r.mesh(m)); g.userData.u = m.userData.u;
  });
  barrel('barrel1', 1, 4); barrel('barrel2', 6, 2);

  const rubble = new Sculpt(); for (let i = 0; i < 16; i += 1) rubble.add(block(1, 1, 1, 0.12), ['#8a6a42', '#7d8a90', '#a63a2c', '#5d6f86'][i % 4], RUST, [jit(0.7), 0.1 + rnd() * 0.16, jit(0.7)], [rnd() * 3, rnd() * 3, rnd() * 3], [0.1 + rnd() * 0.3, 0.05 + rnd() * 0.1, 0.1 + rnd() * 0.2]);
  const rub = rubble.geometry(); const rubbleMeshes = [0, 1].map(() => { const m = new THREE.Mesh(rub, stone); m.castShadow = m.receiveShadow = true; m.visible = false; scene.add(m); return m; });

  // ---- water
  const wu = { uT: { value: 0 }, uLive: { value: 0 }, uDrop: { value: new THREE.Vector4(0, 0, -9, 0) } };
  const wm = new THREE.ShaderMaterial({ transparent: true, uniforms: wu, fragmentShader: `${WATER_FRAG.replace('gl_FragColor = vec4(col, 0.93);', 'gl_FragColor = vec4(col, 0.93);')}`, vertexShader: 'varying vec3 vP; varying vec3 vW; void main() { vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }' });
  const wg = new THREE.PlaneGeometry(1.0, 1.0); wg.rotateX(-Math.PI / 2);
  for (const [x, z] of WATER) { const m = new THREE.Mesh(wg, wm); m.position.copy(at(x, z, -0.07)); scene.add(m); }

  // ---- light
  scene.add(new THREE.HemisphereLight(0x6fa79a, 0x1a0f08, 0.42));
  const key = new THREE.SpotLight(0xffdcaa, 210, 26, 0.62, 0.55, 1.75); key.position.set(3.6, 9.2, 4.2); key.target.position.set(-0.2, 0, -0.2);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 3; key.shadow.camera.far = 18; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025; key.shadow.radius = 5; scene.add(key, key.target);
  const point = (c, k, p, d) => { const l = new THREE.PointLight(c, k, d, 1.8); l.position.set(...p); scene.add(l); return l; };
  const fire = point(0xff6a1c, 26, [doorX, 1.1, z0 - 0.05], 7.5); const pitL = point(0xff5210, 9, [pc.x, -0.9, pc.z], 4);
  const extra = [point(0x3dffb0, 7, [-2.9, 2.1, z0 + 0.7], 5), point(0x4fe6a8, 4, [2.3, 2.0, z0 + 0.7], 4.5)]; point(0x5dff9a, 8, [x0 + 0.6, 1.3, -1.6], 5);
  const spark = point(0x6fd8ff, 0, [2.7, 0.6, 1.4], 6); const flash = point(0xffa040, 0, [0, 1, 0], 11);
  const glowWall = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.2), new THREE.ShaderMaterial({ uniforms: { uT: wu.uT }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }', fragmentShader: 'uniform float uT; varying vec2 v; float h(vec2 p){p=fract(p*vec2(123.3,345.4));p+=dot(p,p+34.3);return fract(p.x*p.y);} float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);} void main(){ float f=n(vec2(v.x*5.,v.y*3.-uT*1.3))*.6+n(vec2(v.x*11.,v.y*7.-uT*2.4))*.4; float k=smoothstep(1.05,.1,v.y+.35-f*.75); gl_FragColor=vec4(mix(vec3(.16,.02,0.),vec3(3.2,1.05,.16),k*k),1.); }' }));
  glowWall.position.set(doorX, 1.05, z0 - 0.34); scene.add(glowWall);
  // a shaft of light from a grate above, with dust in it
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 2.5, 8, 40, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uT: wu.uT }, vertexShader: 'varying vec2 v; varying vec3 n; varying vec3 e; void main(){ v=uv; vec4 m=modelViewMatrix*vec4(position,1.); e=-m.xyz; n=normalMatrix*normal; gl_Position=projectionMatrix*m; }', fragmentShader: 'uniform float uT; varying vec2 v; varying vec3 n; varying vec3 e; void main(){ float k=pow(abs(dot(normalize(n),normalize(e))),2.4); float s=.75+.25*sin(v.x*50.+uT*.2)*sin(v.x*23.-uT*.13); gl_FragColor=vec4(vec3(1.,.82,.55)*k*s*.075*smoothstep(0.,.35,v.y)*smoothstep(1.,.75,v.y),1.); }' }));
  shaft.position.set(0.9, 3.9, 0.7); shaft.rotation.set(0.12, 0, -0.16); scene.add(shaft);

  return {
    props, extra, water: wu, fire, pitL, spark, flash, key, shaft, rubble: rubbleMeshes, vent: new THREE.Vector3(vx, 0.52, z0 + 0.68), door: new THREE.Vector3(doorX, 0, z0),
    tick(t, live) {
      wu.uT.value = t;
      fire.intensity = 24 + Math.sin(t * 11) * 2.4 + Math.sin(t * 17.3) * 2.6 + Math.sin(t * 5.1) * 2; pitL.intensity = 9 + Math.sin(t * 3.1) * 1.6;
      wu.uLive.value += ((live ? 1 : 0) - wu.uLive.value) * 0.2;
      const s = Math.sin(t * 41) * Math.sin(t * 23.7); spark.intensity = wu.uLive.value * (15 + s * 12) + (props.cable.userData.up.visible && s > 0.82 ? 7 : 0);
      return s > 0.86;
    },
  };
}
