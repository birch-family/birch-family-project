// 3D dice that tumble in, bounce, and land showing the number that was actually rolled (the
// roll is decided first, by the game; this only shows it). Any mix of d4/d6/d8/d10/d12/d20 at
// once; other dice (d3, d100…) borrow the nearest shape (dicegeo.js).
//
// createDiceSet()      a scene + camera of dice. The TV's arena draws it over the fight with its
//                      own renderer (update(now) each frame while it's busy).
// createDiceTray(el)   the same dice in their own small canvas (the phones). It draws only while
//                      dice are moving, then stops: nothing runs when the dice are still.
//
// How a die lands: its final turn is worked out first (dicegeo.landing: the rolled face towards
// the camera, the number upright), and the tumble is that turn plus a spin that winds down to
// nothing, so it always ends exactly on the right face.

import * as THREE from '../vendor/three.module.min.js';
import { dieFaces, labelsFor, landing } from './dicegeo.js';
import { disposeWebGLRenderer, registerPageCleanup } from '../../shared/page-nav.js';

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

/** Colours a die can be: the roller's colour, else these. */
const DIE_COLORS = { 4: '#2fb36b', 6: '#e8e2d0', 8: '#3b7dff', 10: '#b44dff', 12: '#ff8a1f', 20: '#d6262b' };

const geoCache = new Map();

/** A die's mesh geometry: every face fanned into triangles, mapped into its own cell of the numbers picture. */
function dieGeometry(shape) {
  if (geoCache.has(shape)) return geoCache.get(shape);
  const faces = dieFaces(shape);
  const cols = Math.ceil(Math.sqrt(faces.length));
  const rows = Math.ceil(faces.length / cols);
  const pos = [];
  const uv = [];
  const nor = [];
  const fit = []; // how big the number can be on each face (its inner radius, in cell units)
  faces.forEach((f, i) => {
    const right = v3(f.up).cross(v3(f.n)).normalize();
    const up = v3(f.up);
    const c = v3(f.center);
    const local = f.poly.map((p) => { const d = v3(p).sub(c); return [d.dot(right), d.dot(up)]; });
    const R = Math.max(...local.map(([x, y]) => Math.hypot(x, y)));
    const s = 0.47 / R;
    const cx = (i % cols) + 0.5;
    const cy = Math.floor(i / cols) + 0.5;
    const toUv = ([x, y]) => [(cx + x * s) / cols, 1 - (cy - y * s) / rows];
    // inner radius: the nearest edge to the middle
    let inner = Infinity;
    for (let k = 0; k < local.length; k += 1) {
      const [x1, y1] = local[k];
      const [x2, y2] = local[(k + 1) % local.length];
      inner = Math.min(inner, Math.abs(x1 * y2 - x2 * y1) / Math.hypot(x2 - x1, y2 - y1));
    }
    fit.push(inner * s);
    for (let k = 1; k < f.poly.length - 1; k += 1) {
      for (const j of [0, k, k + 1]) {
        pos.push(...f.poly[j]);
        uv.push(...toUv(local[j]));
        nor.push(...f.n);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const out = { g, cols, rows, fit, edges: new THREE.EdgesGeometry(g, 1) };
  geoCache.set(shape, out);
  return out;
}

/** The numbers picture for one die: each face's cell in the die's colour, its number in the middle. */
function numbersTexture(shape, labels, color) {
  const { cols, rows, fit } = dieGeometry(shape);
  const cell = 128;
  const cv = document.createElement('canvas');
  cv.width = cols * cell;
  cv.height = rows * cell;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, cv.width, cv.height);
  const light = isLight(color);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  labels.forEach((n, i) => {
    const x = ((i % cols) + 0.5) * cell;
    const y = (Math.floor(i / cols) + 0.5) * cell;
    const txt = String(n);
    const size = Math.min(fit[i] * cell * (txt.length > 1 ? 1.15 : 1.5), cell * 0.62);
    ctx.font = `900 ${size.toFixed(0)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.lineWidth = Math.max(2, size * 0.1);
    ctx.strokeStyle = light ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.55)';
    ctx.strokeText(txt, x, y + size * 0.04);
    ctx.fillStyle = light ? '#15121c' : '#ffffff';
    ctx.fillText(txt, x, y + size * 0.04);
    if (txt === '6' || txt === '9') ctx.fillRect(x - size * 0.22, y + size * 0.42, size * 0.44, Math.max(2, size * 0.07));
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function isLight(hex) {
  const c = new THREE.Color(hex);
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 > 0.6;
}

/** A soft round shadow / glow picture, made once. */
let blobTex = null;
function blob() {
  if (blobTex) return blobTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(cv);
  return blobTex;
}

const easeOut = (t) => 1 - (1 - t) ** 3;

/**
 * A set of dice with its own scene and camera.
 * @param {{ speed?: number }} opts speed: 1 = the slow, weighty roll; 2 = twice as quick
 */
export function createDiceSet({ speed = 1, near = 1, lift = 1.6, x = 0 } = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 100);
  camera.position.set(0, 7.5 * near, 11 * near);
  const toCam = camera.position.clone().normalize();
  // looking a little above the dice puts them below the middle of the screen
  camera.lookAt(0, lift * near, 0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x302040, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(-4, 9, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffc070, 1.2);
  rim.position.set(5, 3, -6);
  scene.add(rim);

  let dice = []; // { group, mesh, shadow, glow, t0, dur, from, to, axis, spin, q, done, dim }
  let finish = null;
  let speedNow = speed;
  let aspect = 16 / 9;

  function clear() {
    for (const d of dice) {
      scene.remove(d.group, d.shadow);
      d.mesh.material.map.dispose();
      d.mesh.material.dispose();
      d.shadow.material.dispose();
      d.glow?.material.dispose();
    }
    dice = [];
  }

  /** Where the dice end up: a row across the middle, wider apart when there are fewer. */
  // `x` slides the row sideways, as a share of the half-width (0.42: the right side of the screen)
  function slots(n) {
    const halfW = Math.min(5.2, 2.6 * aspect);
    const room = halfW * (1 - Math.abs(x));
    const gap = Math.min(n <= 2 ? 3.4 : 2.6, (2 * room) / Math.max(1, n));
    return Array.from({ length: n }, (_, i) => new THREE.Vector3(halfW * x + (i - (n - 1) / 2) * gap, 0, 0));
  }

  /**
   * Throw these dice; resolves when the last one has settled (and the dropped one of an
   * advantage pair has dimmed).
   * @param {{ sides: number, value: number, color?: string, dropped?: boolean, glow?: 'max'|'min'|null }[]} list
   * @param {{ now?: number }} [o]
   */
  function roll(list, { now = performance.now() } = {}) {
    clear();
    finish?.();
    const at = slots(list.length);
    const scale = list.length <= 2 ? 1.3 : list.length <= 4 ? 1.1 : 0.85;
    list.forEach((spec, i) => {
      const { shape, labels, face } = labelsFor(spec.sides, spec.value);
      const geo = dieGeometry(shape);
      const color = spec.color || DIE_COLORS[shape] || '#d6262b';
      const mat = new THREE.MeshStandardMaterial({ map: numbersTexture(shape, labels, color), roughness: 0.38, metalness: 0.08, flatShading: true, transparent: true });
      const mesh = new THREE.Mesh(geo.g, mat);
      const edges = new THREE.LineSegments(geo.edges, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
      mesh.add(edges);
      const group = new THREE.Group();
      group.add(mesh);
      group.scale.setScalar(scale * (shape === 4 ? 1.15 : shape === 6 ? 1.05 : 1));
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.MeshBasicMaterial({ map: blob(), color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = -1.05;
      let glow = null;
      if (spec.glow) {
        glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: blob(), color: spec.glow === 'max' ? 0xffd23f : 0xff2a1a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
        glow.scale.setScalar(4.2);
        group.add(glow);
      }
      scene.add(group, shadow);
      const twist = (Math.random() - 0.5) * 0.5;
      const qa = landing(dieFaces(shape)[face], [toCam.x, toCam.y, toCam.z], [0, 1, 0], twist);
      const q = new THREE.Quaternion(qa[0], qa[1], qa[2], qa[3]);
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const dur = (1900 + i * 260 + Math.random() * 300) / speedNow;
      const from = new THREE.Vector3(-7 - Math.random() * 2 + i * 0.6, 3.5, 4.5 + Math.random());
      dice.push({ group, mesh, shadow, glow, t0: now + i * 90 / speedNow, dur, from, to: at[i], axis, spin: (5 + Math.random() * 3) * Math.PI, q, done: false, dim: !!spec.dropped, dimAt: 0 });
    });
    for (const d of dice) place(d, now);
    return new Promise((resolve) => { finish = () => { finish = null; resolve(); }; if (!dice.length) finish(); });
  }

  const tmpQ = new THREE.Quaternion();
  function place(d, now) {
    const t = Math.min(1, Math.max(0, (now - d.t0) / d.dur));
    // along the floor: fast at first, then sliding to a stop
    const e = easeOut(t);
    d.group.position.lerpVectors(d.from, d.to, e);
    d.group.position.y = d.to.y;
    // up and down: three bounces, each lower
    const bounces = [[0, 0.34, 2.6], [0.34, 0.62, 1.0], [0.62, 0.82, 0.32], [0.82, 1, 0.06]];
    for (const [a, b, hgt] of bounces) {
      if (t >= a && t <= b) {
        const u = (t - a) / (b - a);
        d.group.position.y += (a === 0 ? (1 - u) * 1.2 + 4 * hgt * u * (1 - u) : 4 * hgt * u * (1 - u));
        break;
      }
    }
    // the tumble winds down to the landing turn
    tmpQ.setFromAxisAngle(d.axis, d.spin * (1 - e));
    d.group.quaternion.copy(d.q).multiply(tmpQ);
    d.shadow.position.x = d.group.position.x;
    d.shadow.position.z = d.group.position.z;
    d.shadow.material.opacity = 0.5 / (1 + (d.group.position.y - d.to.y) * 0.6);
    if (t >= 1 && !d.done) {
      d.done = true;
      d.dimAt = now;
    }
    if (d.done) {
      const k = Math.min(1, (now - d.dimAt) / (500 / speedNow));
      if (d.dim) {
        d.mesh.material.opacity = 1 - 0.6 * k;
        d.group.position.z = d.to.z - 1.2 * k;
        d.group.position.y = d.to.y - 0.4 * k;
      } else {
        // the settled die lifts a little towards the camera so its number reads
        d.group.position.addScaledVector(toCam, 0.6 * easeOut(k));
      }
      if (d.glow) d.glow.material.opacity = 0.85 * k * (0.8 + 0.2 * Math.cos(Math.min(now - d.dimAt, 3000) / 160));
    }
  }

  return {
    scene,
    camera,
    /** Move everything to this moment; true while anything is still moving. */
    update(now) {
      let moving = false;
      for (const d of dice) {
        place(d, now);
        if (!d.done || now - d.dimAt < (d.glow ? 3000 : 520 / speedNow)) moving = true;
      }
      if (finish && dice.length && dice.every((d) => d.done && now - d.dimAt >= 520 / speedNow)) finish();
      return moving;
    },
    roll,
    clear,
    get busy() { return !!finish; },
    get count() { return dice.length; },
    setAspect(a) { aspect = a; camera.aspect = a; camera.updateProjectionMatrix(); },
    setSpeed(s) { speedNow = s; },
  };
}

/** Can this browser draw 3D? (once) */
let glOk = null;
export function canDraw3d() {
  if (glOk !== null) return glOk;
  try {
    const cv = document.createElement('canvas');
    glOk = !!(cv.getContext('webgl2') || cv.getContext('webgl'));
  } catch { glOk = false; }
  return glOk;
}

/**
 * Dice in their own canvas, sized to `container`. Draws only while dice move.
 * @returns {{ roll: (list) => Promise<void>, destroy: () => void, el: HTMLCanvasElement } | null} null without WebGL
 */
export function createDiceTray(container, { speed = 1, near = 0.62, lift = 0, maxDpr = 2 } = {}) {
  if (!canDraw3d()) return null;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch { return null; }
  registerPageCleanup(() => { disposeWebGLRenderer(renderer); });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const el = renderer.domElement;
  el.className = 'dice-canvas';
  container.append(el);
  const set = createDiceSet({ speed, near, lift });
  let raf = 0;
  let w = 0;
  let hgt = 0;
  const size = () => {
    w = container.clientWidth || window.innerWidth || 300;
    hgt = container.clientHeight || window.innerHeight || 160;
    renderer.setSize(w, hgt, false);
    set.setAspect(w / hgt);
    renderer.render(set.scene, set.camera);
  };
  const ro = new ResizeObserver(size);
  ro.observe(container);
  size();
  const frame = (now) => {
    const moving = set.update(now);
    renderer.render(set.scene, set.camera);
    raf = moving ? requestAnimationFrame(frame) : 0;
  };
  return {
    el,
    resize: size,
    roll(list) {
      size();
      const p = set.roll(list);
      if (!raf) raf = requestAnimationFrame(frame);
      return p;
    },
    clear() {
      cancelAnimationFrame(raf);
      raf = 0;
      set.clear();
      renderer.render(set.scene, set.camera);
    },
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      set.clear();
      renderer.dispose();
      el.remove();
    },
  };
}
