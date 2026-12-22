// One material for nearly everything in the room, and the tools to sculpt with it.
//
// A Sculpt gathers simple shapes, each with its own colour, roughness, metal, glow and grain, into ONE
// geometry, so a goblin's arm is one draw call and so is the whole brick room. The grain (chips, pores,
// rust, dirt) is worked out in the shader from the shape's own coordinates: no image files.
import * as THREE from '../../vendor/three.module.min.js';

export const GRAIN = { value: 1 };

/** @param rim colour of the back light that makes a figure stand out from the dark */
export function clay({ rim = 0x000000, side = THREE.FrontSide, paint = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side });
  const u = { uRim: { value: new THREE.Color(rim) }, uFlash: { value: 0 }, uFlashCol: { value: new THREE.Color(1, 0.25, 0.15) }, uGone: { value: 0 }, uGrain: GRAIN };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 pbr; varying vec4 vPbr; varying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = pbr; vObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vPbr; varying vec3 vObj; uniform mat3 normalMatrix;
        uniform vec3 uRim; uniform float uFlash; uniform vec3 uFlashCol; uniform float uGone; uniform float uGrain;
        float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float vn(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float grain(vec3 p) { return vn(p * 9.0) * 0.62 + vn(p * 27.0) * 0.38; }
        float gN;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        gN = vn(vObj * 3.1) * 0.55 + vn(vObj * 11.0) * 0.45;
        if (uGone > 0.0 && vn(vObj * 14.0) < uGone) discard;
        diffuseColor.rgb *= mix(1.0, 0.55 + 0.9 * gN, vPbr.w);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vPbr.x + (gN - 0.5) * 0.5 * vPbr.w, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = vPbr.y * mix(1.0, smoothstep(0.25, 0.55, gN), vPbr.w)${paint ? ' * 0.4' : ''};`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uGrain > 0.5 && vPbr.w > 0.02) {
          float e = 0.012; float g0 = grain(vObj);
          vec3 g = vec3(grain(vObj + vec3(e,0,0)), grain(vObj + vec3(0,e,0)), grain(vObj + vec3(0,0,e))) - g0;
          normal = normalize(normal - normalMatrix * g * 2.6 * vPbr.w);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * vPbr.z;')
      .replace('#include <opaque_fragment>', `
        float rimK = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6);
        ${paint ? `float lum = dot(outgoingLight, vec3(0.3, 0.59, 0.11)) + 1e-4;
        float brush = (vn(vObj * vec3(16.0, 34.0, 16.0)) - 0.5) * 0.55;
        float band = (floor(log2(lum * 9.0 + 1.0) * 1.7 + 0.5 + brush) + 0.35) / 1.7;
        float lit = (exp2(band) - 1.0) / 9.0;
        outgoingLight *= mix(1.0, max(lit, 0.0) / lum, 0.62);
        outgoingLight += vec3(0.10, 0.035, 0.17) * diffuseColor.rgb * (1.0 - smoothstep(0.0, 0.16, lum)) * 1.6;` : ''}
        outgoingLight += uRim * rimK * (0.35 + 0.65 * saturate(normal.y * 0.6 + 0.5))${paint ? ' * (0.75 - 0.45 * vPbr.y)' : ''};
        outgoingLight = mix(outgoingLight, uFlashCol * 1.6, uFlash);
        if (uGone > 0.0) outgoingLight += vec3(1.0, 0.45, 0.12) * 3.0 * smoothstep(uGone + 0.09, uGone, vn(vObj * 14.0));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (paint ? 'clay-paint' : 'clay');
  return m;
}

// ------------------------------------------------------------------ shapes
const cache = new Map();
const keep = (k, make) => { if (!cache.has(k)) cache.set(k, make()); return cache.get(k); };

/** A box with soft edges: hard corners are what make computer graphics look like computer graphics. */
export const block = (w, h, d, r = 0.03) => keep(`b${w},${h},${d},${r}`, () => {
  const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3);
  const p = g.attributes.position; const n = g.attributes.normal; const v = new THREE.Vector3(); const c = new THREE.Vector3();
  const snap = (a, half) => (Math.abs(a) > half - 1e-5 ? a : Math.sign(a) * (half - r));
  for (let i = 0; i < p.count; i += 1) {
    v.set(snap(p.getX(i), w / 2), snap(p.getY(i), h / 2), snap(p.getZ(i), d / 2));
    c.set(THREE.MathUtils.clamp(v.x, r - w / 2, w / 2 - r), THREE.MathUtils.clamp(v.y, r - h / 2, h / 2 - r), THREE.MathUtils.clamp(v.z, r - d / 2, d / 2 - r));
    v.sub(c).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    p.setXYZ(i, c.x + v.x * r, c.y + v.y * r, c.z + v.z * r);
  }
  return g;
});
export const ball = (r = 1, seg = 18) => keep(`s${r},${seg}`, () => new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)));
export const pill = (r, l, seg = 12) => keep(`p${r},${l},${seg}`, () => new THREE.CapsuleGeometry(r, l, 5, seg));
export const tube = (a, b, h, seg = 18, open = false) => keep(`c${a},${b},${h},${seg},${open}`, () => new THREE.CylinderGeometry(a, b, h, seg, 1, open));
export const cone = (r, h, seg = 12) => keep(`k${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg));
export const ringG = (R, r, arc = Math.PI * 2, seg = 28) => keep(`t${R},${r},${arc},${seg}`, () => new THREE.TorusGeometry(R, r, 9, seg, arc));
/** Spin an outline round the y axis. The outline may run either way: a surface is never left inside out. */
export const turned = (pts, seg = 24) => keep(`l${pts.flat().join()},${seg}`, () => {
  const area = pts.reduce((n, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return n + x * y2 - x2 * y; }, 0);
  return new THREE.LatheGeometry((area < 0 ? [...pts].reverse() : pts).map(([x, y]) => new THREE.Vector2(x, y)), seg);
});

export const STONE = { rough: 0.92, grain: 0.75 };
export const METAL = { rough: 0.42, metal: 0.9, grain: 0.45 };
export const RUST = { rough: 0.7, metal: 0.7, grain: 1 };
export const SKIN = { rough: 0.62, grain: 0.22 };
export const CLOTH = { rough: 0.95, grain: 0.4 };
export const GLOW = (k = 2) => ({ rough: 1, glow: k, grain: 0 });

const M = new THREE.Matrix4(); const Q = new THREE.Quaternion(); const E = new THREE.Euler(); const P = new THREE.Vector3(); const S = new THREE.Vector3(); const N = new THREE.Matrix3(); const V = new THREE.Vector3(); const C = new THREE.Color();

export class Sculpt {
  constructor() { this.parts = []; }

  /** Add a shape at p (position), r (turn, radians), s (size), coloured and with a surface. */
  add(geo, color, surf = STONE, p = [0, 0, 0], r = [0, 0, 0], s = 1) {
    this.parts.push({ geo, color, surf, m: new THREE.Matrix4().compose(P.set(...p), Q.setFromEuler(E.set(...r)), Array.isArray(s) ? S.set(...s) : S.set(s, s, s)) });
    return this;
  }

  /** Take in everything another sculpt holds, moved to p, turned by r and scaled by k. */
  graft(other, p = [0, 0, 0], r = [0, 0, 0], k = 1) {
    const m = new THREE.Matrix4().compose(P.set(...p), Q.setFromEuler(E.set(...r)), Array.isArray(k) ? S.set(...k) : S.set(k, k, k));
    for (const q of other.parts) this.parts.push({ ...q, m: m.clone().multiply(q.m) });
    return this;
  }

  /** The same thing on both sides. */
  pair(geo, color, surf, p, r = [0, 0, 0], s = 1) {
    return this.add(geo, color, surf, p, r, s).add(geo, color, surf, [-p[0], p[1], p[2]], [r[0], -r[1], -r[2]], s);
  }

  geometry() {
    let nv = 0; let ni = 0;
    for (const { geo } of this.parts) { nv += geo.attributes.position.count; ni += geo.index ? geo.index.count : geo.attributes.position.count; }
    const pos = new Float32Array(nv * 3); const nor = new Float32Array(nv * 3); const col = new Float32Array(nv * 3); const pbr = new Float32Array(nv * 4); const idx = new Uint32Array(ni);
    let v = 0; let k = 0;
    for (const { geo, color, surf, m } of this.parts) {
      const a = geo.attributes.position; const b = geo.attributes.normal;
      N.getNormalMatrix(m); C.set(color);
      for (let i = 0; i < a.count; i += 1) {
        V.fromBufferAttribute(a, i).applyMatrix4(m).toArray(pos, (v + i) * 3);
        V.fromBufferAttribute(b, i).applyMatrix3(N).normalize().toArray(nor, (v + i) * 3);
        C.toArray(col, (v + i) * 3);
        pbr.set([surf.rough ?? 0.8, surf.metal ?? 0, surf.glow ?? 0, surf.grain ?? 0], (v + i) * 4);
      }
      const n = geo.index ? geo.index.count : a.count; const mirrored = m.determinant() < 0; // a mirrored shape has to be wound the other way
      for (let i = 0; i < n; i += 1) { const q = mirrored ? i - (i % 3) + (2 - (i % 3)) : i; idx[k++] = (geo.index ? geo.index.getX(q) : q) + v; }
      v += a.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('pbr', new THREE.BufferAttribute(pbr, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }

  mesh(mat, { cast = true, receive = true } = {}) {
    const m = new THREE.Mesh(this.geometry(), mat);
    m.castShadow = cast; m.receiveShadow = receive;
    return m;
  }
}

/** A dark line round a shape: the same geometry, inside out and a little fatter. It sits a touch further back,
 *  so lines show round a whole body and not at every elbow. */
const INK = new THREE.ShaderMaterial({
  side: THREE.BackSide, uniforms: { uW: { value: 0.011 } },
  vertexShader: 'uniform float uW; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * normal); p.xyz += n * uW * clamp(-p.z * 0.13, 0.5, 1.6); gl_Position = projectionMatrix * p; vec4 q = projectionMatrix * (p - vec4(0.0, 0.0, 0.055, 0.0)); gl_Position.z = q.z / q.w * gl_Position.w; }',
  fragmentShader: 'void main() { gl_FragColor = vec4(0.018, 0.010, 0.030, 1.0); }',
});
export function inked(mesh) {
  const o = new THREE.Mesh(mesh.geometry, INK);
  o.userData.ink = true;
  mesh.add(o);
  return mesh;
}
