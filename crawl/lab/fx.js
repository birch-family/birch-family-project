// Steam, smoke, fire, sparks and flying bits. Two particle clouds and one batch of debris, all made
// once: nothing is allocated while playing.
import * as THREE from '../vendor/three.module.min.js';
import { block, Sculpt, clay, RUST } from './clay.js';
import { isPit } from './rules.js';

const VERT = 'attribute float size; attribute vec4 tint; varying vec4 c; uniform float uH; void main(){ c=tint; vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; gl_PointSize=size*uH/-m.z; }';
const SOFT = 'varying vec4 c; void main(){ vec2 p=gl_PointCoord-.5; float r=length(p)*2.; if(r>1.) discard; float a=pow(1.-r,1.6); gl_FragColor=vec4(c.rgb,c.a*a); }';
const HOT = 'varying vec4 c; void main(){ vec2 p=gl_PointCoord-.5; float r=length(p)*2.; if(r>1.) discard; float a=pow(1.-r,1.4)+pow(max(0.,1.-r*2.4),2.); gl_FragColor=vec4(c.rgb*c.a*a,1.); }';

function cloud(scene, n, hot) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3).fill(-99); const size = new Float32Array(n); const tint = new Float32Array(n * 4);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('tint', new THREE.BufferAttribute(tint, 4).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({ uniforms: { uH: { value: 800 } }, vertexShader: VERT, fragmentShader: hot ? HOT : SOFT, transparent: true, depthWrite: false, blending: hot ? THREE.AdditiveBlending : THREE.NormalBlending });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = hot ? 6 : 5; scene.add(pts);
  const P = Array.from({ length: n }, () => ({ life: 0 })); let next = 0;
  return {
    mat,
    add(o) { const p = P[next]; next = (next + 1) % n; Object.assign(p, { vx: 0, vy: 0, vz: 0, drag: 1, g: 0, grow: 0, a: 1, r: 1, gr: 1, b: 1, cool: 0 }, o); p.max = p.life; },
    tick(dt) {
      for (let i = 0; i < n; i += 1) {
        const p = P[i];
        if (p.life <= 0) { size[i] = 0; continue; }
        p.life -= dt; const k = Math.max(0, p.life / p.max); const d = Math.exp(-p.drag * dt);
        p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt;
        if (p.g > 0 && p.y < 0.03) { p.y = 0.03; p.vy *= -0.4; }
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z; size[i] = p.size;
        tint[i * 4] = p.r; tint[i * 4 + 1] = p.gr * (1 - p.cool * (1 - k)); tint[i * 4 + 2] = p.b * (1 - p.cool * (1 - k)); tint[i * 4 + 3] = p.a * Math.min(1, k * 2.2) * Math.min(1, (1 - k) * 9 + 0.15);
      }
      g.attributes.position.needsUpdate = g.attributes.size.needsUpdate = g.attributes.tint.needsUpdate = true;
    },
  };
}

export function createFx(scene) {
  const soft = cloud(scene, 420, false); const hot = cloud(scene, 520, true);
  const R = (k = 1) => (Math.random() - 0.5) * 2 * k;
  const N = 90; const bitGeo = new Sculpt().add(block(1, 1, 1, 0.14), '#ffffff', RUST).geometry(); const bits = new THREE.InstancedMesh(bitGeo, clay(), N); bits.castShadow = true; bits.frustumCulled = false; bits.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(bits);
  const B = Array.from({ length: N }, () => ({ life: 0, p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: new THREE.Vector3(0, 0, 0) })); let nb = 0;
  const o = new THREE.Object3D(); const col = new THREE.Color(); for (let i = 0; i < N; i += 1) bits.setColorAt(i, col.set('#777'));
  return {
    size(h, fov) { const k = h / (2 * Math.tan((fov * Math.PI) / 360)); soft.mat.uniforms.uH.value = k; hot.mat.uniforms.uH.value = k; },
    puff(p, n = 6, { up = 0.6, spread = 0.2, size = 0.3, grow = 0.5, life = 1.1, shade = 0.72, a = 0.3, v = null, tint = null } = {}) { for (let i = 0; i < n; i += 1) soft.add({ x: p.x + R(spread), y: p.y + R(spread * 0.6), z: p.z + R(spread), vx: R(0.35) + (v ? v.x * (0.6 + Math.random() * 0.6) : 0), vy: up * (0.5 + Math.random()), vz: R(0.35) + (v ? v.z * (0.6 + Math.random() * 0.6) : 0), drag: 1.5, size: size * (0.6 + Math.random() * 0.8), grow, life: life * (0.7 + Math.random() * 0.6), a, r: tint ? tint[0] : shade, gr: tint ? tint[1] : shade, b: tint ? tint[2] : shade * 0.97 }); },
    sparks(p, n = 14, { c = [3, 1.7, 0.6], speed = 2.6, up = 2, size = 0.06, life = 0.6, g = 7 } = {}) { for (let i = 0; i < n; i += 1) hot.add({ x: p.x, y: p.y, z: p.z, vx: R(speed), vy: Math.random() * up + 0.4, vz: R(speed), drag: 0.6, g, size: size * (0.5 + Math.random()), life: life * (0.5 + Math.random()), r: c[0], gr: c[1], b: c[2] }); },
    fire(p, n = 26, spread = 0.7) { for (let i = 0; i < n; i += 1) hot.add({ x: p.x + R(spread * 0.4), y: p.y + Math.random() * 0.3, z: p.z + R(spread * 0.4), vx: R(2.6), vy: 0.8 + Math.random() * 2.6, vz: R(2.6), drag: 3.2, size: 0.35 + Math.random() * 0.5, grow: 0.5, life: 0.35 + Math.random() * 0.45, r: 2.4, gr: 1.15, b: 0.3, cool: 0.75, a: 0.8 }); },
    ember(p) { hot.add({ x: p.x + R(0.6), y: p.y, z: p.z + R(0.3), vx: R(0.25), vy: 0.5 + Math.random() * 0.7, vz: R(0.25) + 0.12, drag: 0.2, size: 0.03 + Math.random() * 0.03, life: 1.6 + Math.random() * 1.4, r: 2.6, gr: 0.9, b: 0.2 }); },
    dust(p) { hot.add({ x: p.x + R(2.4), y: 0.4 + Math.random() * 3, z: p.z + R(2.2), vx: R(0.06), vy: R(0.05), vz: R(0.06), drag: 0, size: 0.022, life: 4 + Math.random() * 3, r: 0.5, gr: 0.42, b: 0.28 }); },
    bits(p, n, colors, k = 1) { for (let i = 0; i < n; i += 1) { const b = B[nb]; b.life = 2.6 + Math.random(); b.p.set(p.x + R(0.2), p.y + 0.2 + Math.random() * 0.4, p.z + R(0.2)); b.v.set(R(3.2 * k), (2 + Math.random() * 3.4) * k, R(3.2 * k)); b.w.set(R(9), R(9), R(9)); const s = 0.05 + Math.random() * 0.12; b.s.set(s * (0.6 + Math.random()), s * 0.4, s * (0.6 + Math.random())); bits.setColorAt(nb, col.set(colors[i % colors.length])); nb = (nb + 1) % N; } bits.instanceColor.needsUpdate = true; },
    tick(dt) {
      soft.tick(dt); hot.tick(dt);
      for (let i = 0; i < N; i += 1) {
        const b = B[i];
        if (b.life > 0) { b.life -= dt; b.v.y -= 11 * dt; b.p.addScaledVector(b.v, dt); const over = isPit(Math.round(b.p.x + 4), Math.round(b.p.z + 3)); if (b.p.y < 0.05 && !over) { b.p.y = 0.05; b.v.y *= -0.35; b.v.x *= 0.6; b.v.z *= 0.6; b.w.multiplyScalar(0.55); } b.r.x += b.w.x * dt; b.r.y += b.w.y * dt; b.r.z += b.w.z * dt; }
        o.position.copy(b.p); o.rotation.copy(b.r); o.scale.copy(b.s).multiplyScalar(Math.max(0, Math.min(1, b.life * 2))); o.updateMatrix(); bits.setMatrixAt(i, o.matrix);
      }
      bits.instanceMatrix.needsUpdate = true;
    },
  };
}
