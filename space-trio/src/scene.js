// Draws the game in 3D with pinball's renderer: its glow pass (PostFX), its studio lighting, its
// sparks. Reads the game state and never changes it. The camera looks straight at the screen, so a
// spot in the game is always at the same spot on the glass, whatever is moving in front or behind.

import * as THREE from '../../pinball/vendor/three.module.min.js';
import { PostFX } from '../../pinball/src/render/post.js';
import { createBursts, createShards, createRocks, createWaves } from './effects.js';
import { BOMB_R, TRIO_REACH, tilt, trioReady } from './sim.js';
import { PAINT, TINTS, buildBomb, buildBosses, buildFoes, buildPickups, buildShips, hdr } from './models.js';

const FOV = 30;
const ROOM = 96; // most of any one kind of thing on screen
const COLORS = Object.values(PAINT);

const WORLDS = [
  { top: 0x070a22, low: 0x25244f, cloud: 0x4a3f86, base: '#8f899c', spots: ['#6c667c', '#a9a3b5', '#5c566c'], air: 0x8f8bd0 },
  { top: 0x041712, low: 0x12452f, cloud: 0x1f7a4a, base: '#4f9a34', spots: ['#2f6f1f', '#8bd052', '#3b8527'], air: 0x58d66a },
  { top: 0x061433, low: 0x174a78, cloud: 0x2f86b0, base: '#a5d8e6', spots: ['#ffffff', '#6fb4cf', '#d8f3f8'], air: 0x8fe0ff },
  { top: 0x1c060d, low: 0x561a14, cloud: 0x9a3318, base: '#7a2415', spots: ['#ff7a1f', '#3d0d08', '#ffb13b'], air: 0xff7038 },
  { top: 0x100526, low: 0x3f1668, cloud: 0x7a2ca8, base: '#6d3bb5', spots: ['#46208a', '#b06cf0', '#2f1266'], air: 0xb87aff },
];

// ---- borrowed from pinball/src/render/scene.js ----

// Studio lighting: bright panels in a dark room, seen only as reflections.
function studio(renderer) {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial({ color: 0x0a0a14, side: THREE.BackSide })));
  const panel = (w, h, color, k, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: hdr(color, k), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  panel(5, 1.2, 0xffffff, 6, [0, 4.6, 2]);
  panel(3, 0.8, 0xffffff, 4, [-3, 2.5, 3.8]);
  panel(4, 2, 0xff5cab, 2, [-4.8, -1, 0.5]);
  panel(4, 2, 0x3f9bff, 2.2, [4.8, -1, 0.5]);
  panel(6, 1, 0xffffff, 1.2, [0, -4.6, 2]);
  const pm = new THREE.PMREMGenerator(renderer);
  const texture = pm.fromScene(env, 0.035).texture;
  pm.dispose();
  return texture;
}

const SPARK_VERT = /* glsl */ `
attribute float aLife; attribute vec3 aCol; varying float vLife; varying vec3 vCol;
uniform float uScale;
void main() {
  vLife = aLife; vCol = aCol;
  gl_PointSize = uScale * (0.6 + aLife * 1.6);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SPARK_FRAG = /* glsl */ `
varying float vLife; varying vec3 vCol;
void main() {
  float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)) * vLife;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol * a * 3.0, 1.0);
}`;

// Pinball's sparks, drifting to a stop in space instead of bouncing on a table.
class Sparks {
  constructor(n = 700) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.col = new Float32Array(n * 3);
    this.next = 0;
    this.live = false;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3));
    this.uniforms = { uScale: { value: 4 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  burst(x, y, color, count = 14, speed = 420) {
    this.live = true;
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.25 + Math.random() * 0.75);
      this.put(i, x, y, Math.cos(a) * v, Math.sin(a) * v, (Math.random() - 0.3) * v * 0.5, color, 1);
    }
  }

  put(i, x, y, vx, vy, vz, color, life) {
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = 20;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.col[k] = color.r; this.col[k + 1] = color.g; this.col[k + 2] = color.b;
    this.life[i] = life;
  }

  /** One spark going a particular way: engine trails, a bomb's fuse. */
  trail(x, y, vx, vy, color, life) {
    this.live = true;
    this.put(this.next, x, y, vx, vy, 0, color, life);
    this.next = (this.next + 1) % this.n;
  }

  update(dt) {
    if (!this.live) return;
    this.live = false;
    const drag = Math.exp(-2.6 * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.live = true;
      this.life[i] = Math.max(0, this.life[i] - dt * 1.9);
      for (let k = i * 3; k < i * 3 + 3; k++) {
        this.vel[k] *= drag;
        this.pos[k] += this.vel[k] * dt;
      }
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aLife.needsUpdate = true;
    g.attributes.aCol.needsUpdate = true;
  }
}

// ---- bits of scenery ----

function paint(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const css = (hex, a = 1) => `rgba(${hex >> 16}, ${(hex >> 8) & 255}, ${hex & 255}, ${a})`;

/** The same scattered number every time for the same i. */
const chance = (i) => { const n = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return n - Math.floor(n); };

function skyTexture(world, seed) {
  return paint(256, 256, (g, w, h) => {
    const f = g.createLinearGradient(0, 0, 0, h);
    f.addColorStop(0, css(world.top));
    f.addColorStop(1, css(world.low));
    g.fillStyle = f;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) { // soft clouds of gas
      const x = ((seed * 97 + i * 71) % 256);
      const y = ((seed * 53 + i * 113) % 256);
      const r = 40 + ((i * 37) % 50);
      const c = g.createRadialGradient(x, y, 0, x, y, r);
      c.addColorStop(0, css(world.cloud, 0.22));
      c.addColorStop(1, css(world.cloud, 0));
      g.fillStyle = c;
      g.fillRect(0, 0, w, h);
    }
  });
}

function groundTexture(world, seed) {
  return paint(512, 256, (g, w, h) => {
    g.fillStyle = world.base;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 130; i++) {
      g.fillStyle = world.spots[i % world.spots.length];
      g.globalAlpha = 0.25 + ((i * 13) % 40) / 100;
      const x = (i * 151 + seed * 37) % w;
      const y = (i * 83 + seed * 61) % h;
      const r = 4 + ((i * 29) % 26);
      for (const dx of [-w, 0, w]) { // wraps around without a seam
        g.beginPath();
        g.ellipse(x + dx, y, r * 1.5, r * 0.7, (i % 5) * 0.2, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

/** A planet's ring: pale bands that thin out toward both edges. */
function ringTexture() {
  return paint(256, 4, (g, w, h) => {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const a = Math.min(1, u * 6, (1 - u) * 4) * (0.35 + 0.3 * Math.sin(u * 40) * Math.sin(u * 17 + 1));
      g.fillStyle = `rgba(214, 206, 240, ${Math.max(0, a).toFixed(3)})`;
      g.fillRect(x, 0, 1, h);
    }
  });
}
/** Across the ring from its inner edge to its outer one. */
function ringUv(geo) {
  const p = geo.attributes.position;
  const uv = [];
  for (let i = 0; i < p.count; i++) uv.push((Math.hypot(p.getX(i), p.getY(i)) - 1.35) / 0.8, 0.5);
  return uv;
}

function label(text, color) {
  const map = paint(192, 56, (g, w, h) => {
    g.font = '800 38px ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 9;
    g.lineJoin = 'round';
    g.strokeStyle = '#0b0d26';
    g.strokeText(text, w / 2, h / 2);
    g.fillStyle = color;
    g.fillText(text, w / 2, h / 2);
  });
  return new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, toneMapped: false });
}

const RIM_VERT = /* glsl */ `
varying vec3 vN; varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const RIM_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uPower; varying vec3 vN; varying vec3 vV;
void main() { gl_FragColor = vec4(uColor * pow(1.0 - abs(dot(normalize(vN), normalize(vV))), uPower), 1.0); }`;
/** See-through shell that's bright at the edges: rescue bubbles, shields, a planet's air. */
const shell = (color, power) => new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(color) }, uPower: { value: power } }, vertexShader: RIM_VERT, fragmentShader: RIM_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });

// ---- the stage ----

export function createStage(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance', stencil: false });
  } catch {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, stencil: false });
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // used when the glow pass is off
  const post = new PostFX(renderer, 'high');
  Object.assign(post.params, { strength: 0.75, threshold: 1, exposure: 1.08, vignette: 0.55 });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 50, 12000);
  scene.environment = studio(renderer);
  scene.add(new THREE.HemisphereLight(0xc4d2ff, 0x1a1430, 0.8));
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(-500, 900, 900);
  scene.add(sun);
  const flash = new THREE.PointLight(0xffffff, 0, 900, 1.2);
  flash.position.z = 120;
  scene.add(flash);

  // everything in the game hangs off this: 0,0 is the field's top left corner, and y is flipped (the
  // game counts down the screen, 3D counts up)
  const field = new THREE.Group();
  scene.add(field);

  // sky, planet, stars
  const skies = WORLDS.map(skyTexture);
  const grounds = WORLDS.map(groundTexture);
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: skies[0], depthWrite: false }));
  sky.renderOrder = -10;
  const planet = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), new THREE.MeshStandardMaterial({ map: grounds[0], roughness: 0.9, metalness: 0, envMapIntensity: 0.25 }));
  const air = new THREE.Mesh(new THREE.SphereGeometry(1.035, 48, 32), shell(0xffffff, 3.2));
  air.material.side = THREE.FrontSide;
  const planetSpot = new THREE.Group();
  planetSpot.add(planet, air);
  scene.add(sky, planetSpot);
  const STARS = 130;
  const stars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: hdr(0xdfe6ff, 0.95), transparent: true, opacity: 0.8, depthWrite: false }), STARS);
  stars.frustumCulled = false;
  const starAt = Array.from({ length: STARS }, (_, i) => ({ x: chance(i), y: chance(i + 200), deep: 0.35 + chance(i + 400) * 0.65 }));
  scene.add(stars);

  // a ringed moon far off, and rocks drifting past between it and the game
  const moon = new THREE.Group();
  const moonBall = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), new THREE.MeshStandardMaterial({ map: grounds[1], roughness: 0.9, metalness: 0, envMapIntensity: 0.15 }));
  const moonRing = new THREE.Mesh(new THREE.RingGeometry(1.35, 2.15, 72), new THREE.MeshBasicMaterial({ map: ringTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  moonRing.rotation.x = -1.2;
  moonRing.geometry.attributes.uv.array.set(ringUv(moonRing.geometry));
  moon.add(moonBall, moonRing);
  moon.rotation.z = 0.4;
  scene.add(moon);
  const drift = createRocks(scene);

  // things that come in crowds are drawn as instances: one draw call per part, however many there are
  const put = new THREE.Object3D();
  const tone = new THREE.Color();
  const shiny = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.15 });
  function crowd(geo, material, tinted) {
    const m = new THREE.InstancedMesh(geo, material, ROOM);
    m.frustumCulled = false;
    m.count = 0;
    if (tinted) m.setColorAt(0, tone.set(0xffffff));
    field.add(m);
    return m;
  }
  const parts = buildFoes();
  const foes = {};
  for (const [name, p] of Object.entries(parts)) {
    foes[name] = {
      tint: crowd(p.tint, name === 'rock' ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.05, flatShading: true }) : shiny(), true),
      glow: p.glow && crowd(p.glow, new THREE.MeshBasicMaterial(), true),
      plain: p.plain && crowd(p.plain, shiny(), false),
    };
  }
  const bullets = crowd(new THREE.CapsuleGeometry(4, 22, 4, 8), new THREE.MeshBasicMaterial(), true);
  const shots = crowd(new THREE.SphereGeometry(10, 16, 12), new THREE.MeshBasicMaterial({ color: hdr(0xff3420, 2.4) }), false);
  const cores = crowd(new THREE.SphereGeometry(5.5, 12, 8).translate(0, 0, 9), new THREE.MeshBasicMaterial({ color: hdr(0xffffff, 1.6) }), false);
  const pickups = {};
  for (const [name, p] of Object.entries(buildPickups())) pickups[name] = crowd(p.geo, new THREE.MeshStandardMaterial({ color: p.color, emissive: p.color, emissiveIntensity: 0.55, roughness: 0.25, metalness: 0.3 }), false);
  const bomb = buildBomb();
  const bombBodies = crowd(bomb.body, shiny(), false);
  const bombSparks = crowd(bomb.spark, new THREE.MeshBasicMaterial(), true);
  const bombHalos = crowd(bomb.halo, new THREE.MeshBasicMaterial(), true);
  const fuseColor = hdr(0xffb040, 3);
  const haloColor = hdr(0xff5a1a, 1.8);
  const bulletColors = COLORS.map((c) => hdr(c, 2.6));
  const white = hdr(0xffffff, 1.5);

  const bosses = buildBosses();
  field.add(...bosses);
  const ships = buildShips();
  const bubbleGeo = new THREE.SphereGeometry(48, 32, 24);
  const ringGeo = new THREE.TorusGeometry(TRIO_REACH / 3 - 6, 2.4, 8, 48);
  const beamGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const cpu = label('CPU', '#c5cbf0');
  const help = label('HELP!', '#ffffff');
  const extras = ships.map((ship, i) => {
    const bubble = new THREE.Mesh(bubbleGeo, shell(0xffffff, 2.2));
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: hdr(COLORS[i], 2), transparent: true }));
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: hdr(COLORS[i], 2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    const tag = new THREE.Sprite(cpu);
    tag.scale.set(66, 19, 1);
    tag.renderOrder = 6;
    beam.position.z = -30;
    field.add(ship, bubble, ring, beam, tag);
    return { bubble, ring, beam, tag };
  });
  const waves = createWaves(field);
  const bursts = createBursts(field);
  const shards = createShards(field);
  // where the field ends, when the screen is wider than it is (playing online)
  const edges = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.MeshBasicMaterial({ color: 0x9aa6ff, transparent: true, opacity: 0.35 }));
    field.add(m);
    return m;
  });
  const sparks = new Sparks();
  field.add(sparks.points);
  const sparkColors = [...COLORS, 0xff9a3c, 0xcfd6ff, 0xffffff].map((c) => new THREE.Color(c));
  const engineColor = new THREE.Color(0xff7a22);
  const popColors = Object.fromEntries(Object.entries({ ...TINTS, pebble: TINTS.rock }).map(([kind, list]) => [kind, list.map((c) => new THREE.Color(c))]));

  // ---- fitting the screen ----

  let view = { w: 1, h: 1, scale: 1, x: 0, y: 0 };
  let seen = { w: 1, h: 1 }; // how much of the field's plane the screen shows
  let dpr = 1;
  let deep = 1; // how much more of the sky's plane the screen shows than the field's

  /** `v`: screen size in px, px per field unit, and where the field's corner is on the screen. */
  function resize(v, tier) {
    view = v;
    dpr = Math.min(tier.dpr, window.devicePixelRatio || 1);
    post.configure({ post: tier.post, levels: tier.levels, samples: tier.samples });
    renderer.setPixelRatio(dpr);
    renderer.setSize(v.w, v.h, false);
    post.setSize(Math.round(v.w * dpr), Math.round(v.h * dpr));
    seen = { w: v.w / v.scale, h: v.h / v.scale };
    camera.aspect = v.w / v.h;
    camera.userData.far = seen.h / 2 / Math.tan((FOV * Math.PI) / 360);
    camera.updateProjectionMatrix();
    field.position.set(v.x / v.scale - seen.w / 2, seen.h / 2 - v.y / v.scale, 0);
    const back = 2600;
    deep = (camera.userData.far + back) / camera.userData.far;
    sky.position.z = -back;
    sky.scale.set(seen.w * deep * 1.1, seen.h * deep * 1.1, 1);
    const size = Math.max(seen.w, seen.h) * 1.05;
    stars.position.z = -back + 20;
    moon.userData = { x: seen.w * deep * 0.3, y: seen.h * deep * 0.26 };
    moon.position.z = -back + 200;
    moon.scale.setScalar(Math.min(seen.w, seen.h) * deep * 0.062);
    drift.resize(seen);
    planetSpot.scale.setScalar(size);
    planetSpot.userData.y = -seen.h * 0.72 - size * 0.86;
    planetSpot.position.z = -size - 300;
    sparks.uniforms.uScale.value = 5.5 * v.scale * dpr;
  }

  // ---- effects for things that just happened ----

  let lit = 0;
  function show(e) {
    const y = -e.y;
    const mine = e.who >= 0 ? sparkColors[e.who] : sparkColors[4];
    if (e.type === 'tick') sparks.burst(e.x, y, mine, 3, 260);
    else if (e.type === 'bump') sparks.burst(e.x, y, sparkColors[4], 4, 160);
    else if (e.type === 'star') sparks.burst(e.x, y, sparkColors[4], 4, 170);
    else if (e.type === 'fire') sparks.burst(e.x, y, mine, 2, 120);
    else if (e.type === 'pop') {
      const color = popColors[e.kind]?.[e.look] || sparkColors[3];
      const big = 0.55 + Math.min(1.4, e.size) * 0.5;
      sparks.burst(e.x, y, e.kind === 'worm' ? color : sparkColors[3], Math.round(8 + e.size * 6), 420 * big);
      shards.burst(e.x, y, color, Math.round(3 + e.size * 4), 300 * big);
      bursts.add(e.x, y, 62 * big, e.kind === 'rock' || e.kind === 'pebble' ? sparkColors[3] : color, 0.42);
      light(e, 0xffa04a, 0.5);
    } else if (e.type === 'gotBomb') { sparks.burst(e.x, y, sparkColors[3], 18, 420); waves.add(e.x, y, 110, mine, 0.4); }
    else if (e.type === 'bomb') { sparks.burst(e.x, y, mine, 12, 300); bursts.add(e.x, y, 34, mine, 0.22); }
    else if (e.type === 'boom') {
      bursts.add(e.x, y, BOMB_R * 0.95, sparkColors[3], 0.75);
      bursts.add(e.x, y, BOMB_R * 0.6, sparkColors[3], 0.5, 0.05);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + e.x;
        bursts.add(e.x + Math.cos(a) * BOMB_R * 0.68, y + Math.sin(a) * BOMB_R * 0.68, BOMB_R * 0.3, i % 2 ? mine : sparkColors[3], 0.55, 0.09 + (i % 3) * 0.05);
      }
      waves.add(e.x, y, BOMB_R, sparkColors[5], 0.42);
      waves.add(e.x, y, BOMB_R * 1.25, mine, 0.7);
      sparks.burst(e.x, y, sparkColors[3], 60, 1150);
      sparks.burst(e.x, y, mine, 30, 800);
      light(e, 0xffb060, 1.4);
    }
    else if (e.type === 'power' || e.type === 'heart' || e.type === 'join') sparks.burst(e.x, y, mine, 16, 380);
    else if (e.type === 'rescue') { sparks.burst(e.x, y, mine, 26, 560); sparks.burst(e.x, y, sparkColors[5], 10, 700); waves.add(e.x, y, 120, mine, 0.45); light(e, COLORS[e.who], 1.6); }
    else if (e.type === 'hurt' || e.type === 'down') { sparks.burst(e.x, y, mine, 26, 620); bursts.add(e.x, y, 60, mine, 0.35); light(e, 0xff4040, 2); }
    else if (e.type === 'bossPop') {
      for (let i = 0; i < 6; i++) sparks.burst(e.x, y, sparkColors[i], 30, 500 + i * 150);
      bursts.add(e.x, y, 210, sparkColors[3], 0.8);
      for (let i = 0; i < 9; i++) bursts.add(e.x + Math.cos(i * 2.4) * 25 * Math.sqrt(i) * 1.4, y + Math.sin(i * 2.4) * 25 * Math.sqrt(i) * 1.4, 95, sparkColors[3], 0.7, i * 0.11);
      shards.burst(e.x, y, sparkColors[4], 24, 700);
      waves.add(e.x, y, 700, sparkColors[5], 0.8);
      waves.add(e.x, y, 420, sparkColors[3], 0.9);
      light(e, 0xffffff, 2);
    }
    else if (e.type === 'trio') { for (let i = 0; i < 3; i++) sparks.burst(e.x, y, sparkColors[i], 26, 900); for (let i = 0; i < 3; i++) waves.add(e.x, y, 480 + i * 220, sparkColors[i], 0.7 + i * 0.15); light(e, 0xffffff, 3); }
  }
  function light(e, color, k) {
    flash.color.set(color);
    flash.position.set(e.x + field.position.x, field.position.y - e.y, 120);
    lit = Math.max(lit, k);
  }

  // ---- one frame ----

  let world = -1;
  let warp = 0;
  let rise = 0;
  let clock = 0;
  let swayX = 0;
  const counts = new Map();

  function add(mesh, color) {
    const i = counts.get(mesh) || 0;
    if (i >= ROOM) return;
    put.updateMatrix();
    mesh.setMatrixAt(i, put.matrix);
    if (color) mesh.setColorAt(i, color);
    counts.set(mesh, i + 1);
  }
  function flush(mesh) {
    mesh.count = counts.get(mesh) || 0;
    if (!mesh.count) return;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  const crowds = [bullets, shots, cores, bombBodies, bombSparks, bombHalos, ...Object.values(pickups), ...Object.values(foes).flatMap((f) => [f.tint, f.glow, f.plain].filter(Boolean))];

  function drawFoe(f) {
    const head = f.kind === 'worm' && !f.ahead;
    const set = foes[head ? 'head' : f.kind === 'pebble' ? 'rock' : f.kind];
    const turn = -tilt(f);
    const color = tone.set(TINTS[f.kind === 'pebble' ? 'rock' : f.kind][f.look]);
    const hurt = f.hurt > 0;
    put.position.set(f.x, -f.y, 0);
    put.scale.setScalar(hurt ? 1.12 : 1); // a squash when hit, like pinball's bumpers
    if (f.kind === 'rock' || f.kind === 'pebble') {
      put.scale.setScalar((f.kind === 'rock' ? 40 : 22) * (hurt ? 1.08 : 1));
      put.rotation.set(turn * 0.6, turn * 0.8, turn);
      add(set.tint, hurt ? white : color);
      return;
    }
    if (f.kind === 'saucer') {
      put.rotation.set(0.5, 0, turn);
      add(set.plain);
      add(set.tint, hurt ? white : color);
      put.rotation.set(0.5, clock * 2.5 + f.look, 0);
      add(set.glow, tone.multiplyScalar(3.2).addScalar(0.4));
      return;
    }
    put.rotation.set(0, 0, turn);
    if (f.kind === 'worm') {
      put.position.z = head ? 14 : 0;
      put.rotation.y = Math.sin(clock * 5 + f.x * 0.02) * 0.2;
    }
    if (set.plain) add(set.plain);
    add(set.tint, hurt ? white : color);
    if (set.glow) add(set.glow, tone.multiplyScalar(3).addScalar(0.3));
  }

  /**
   * Put something nearer or further without it seeming to move on the screen. Ships fly through each
   * other, so each colour has a layer of its own.
   */
  function layer(m, x, y, z) {
    const k = 1 - z / camera.userData.far;
    m.position.set((x + field.position.x) * k - field.position.x, (field.position.y - y) * k - field.position.y, z);
  }

  function drawBomb(x, y, size, color) {
    put.position.set(x, -y, 34);
    put.rotation.set(0, 0, 0);
    put.scale.setScalar(size);
    add(bombHalos, color);
    put.rotation.set(0, Math.sin(clock * 2) * 0.4, Math.sin(clock * 5) * 0.16);
    add(bombBodies);
    add(bombSparks, fuseColor);
  }

  /** Draw the game. `feel` is the shake, flash and fringe right now (feel.js). */
  function draw(s, dt, feel) {
    clock += dt;
    if (world !== s.planet) {
      world = s.planet;
      sky.material.map = skies[world];
      planet.material.map = grounds[world];
      air.material.uniforms.uColor.value.set(WORLDS[world].air);
      moonBall.material.map = grounds[(world + 1) % grounds.length];
      drift.tint(WORLDS[world].cloud);
      rise = 0;
    }
    // between planets: leave this one behind at warp speed, then the next one rises into view
    const leaving = s.phase === 'clear' || s.phase === 'won';
    warp += ((leaving && !feel.calm ? 1 : 0) - warp) * Math.min(1, dt * 1.6);
    rise += ((leaving ? 0 : 1) - rise) * Math.min(1, dt * 1.4);
    planetSpot.position.y = planetSpot.userData.y - (1 - rise) * seen.h * 0.7;
    planet.rotation.set(clock * 0.03, 0, Math.PI / 2); // on its side, so the ground rolls by underneath

    moon.position.x = moon.userData.x - swayX * 1.2;
    moon.position.y = moon.userData.y + (1 - rise) * seen.h * 1.5;
    moonBall.rotation.y = clock * 0.05;
    drift.move(feel.calm ? dt * 0.3 : dt * (1 + warp * 22), swayX);

    for (let i = 0; i < STARS; i++) {
      const st = starAt[i];
      st.y -= (dt * st.deep * (feel.calm ? 25 : 110 + warp * 2400)) / seen.h;
      if (st.y < 0) st.y += 1;
      put.position.set((st.x - 0.5) * seen.w * deep * 1.1, (st.y - 0.5) * seen.h * deep * 1.1, 0);
      put.rotation.set(0, 0, 0);
      put.scale.set((1.6 + st.deep * 1.6) * deep, (2 + st.deep * 3) * (1 + warp * 26) * deep, 1);
      put.updateMatrix();
      stars.setMatrixAt(i, put.matrix);
    }
    stars.instanceMatrix.needsUpdate = true;

    counts.clear();
    for (const f of s.foes) drawFoe(f);
    put.rotation.set(0, 0, 0);
    put.scale.setScalar(1);
    for (const b of s.bullets) { put.position.set(b.x, -b.y, 0); add(bullets, bulletColors[b.who]); }
    for (const b of s.shots) {
      put.position.set(b.x, -b.y, 24);
      put.scale.setScalar(1 + Math.sin(clock * 14 + b.id) * 0.1);
      add(shots);
      add(cores);
    }
    for (const b of s.bombs) {
      drawBomb(b.x, b.y, 1.25 + Math.sin(clock * 40) * 0.08, bulletColors[b.who]);
      if (dt > 0) for (let i = 0; i < 2; i++) sparks.trail(b.x + (Math.random() - 0.5) * 14, -b.y - 16, (Math.random() - 0.5) * 90, -160 - Math.random() * 160, i ? engineColor : sparkColors[b.who], 0.9);
    }
    for (const p of s.pickups) {
      if (p.kind === 'bomb') { drawBomb(p.x, p.y, 1.35 + Math.sin(clock * 6) * 0.1, haloColor); continue; }
      put.position.set(p.x, -p.y, 10);
      put.rotation.set(0, p.kind === 'star' ? clock * 3 + p.id : Math.sin(clock * 3) * 0.6, 0);
      put.scale.setScalar(p.kind === 'star' ? 1.05 : 1.15 + Math.sin(clock * 6) * 0.08);
      add(pickups[p.kind]);
    }
    for (let i = 0; i < bosses.length; i++) bosses[i].visible = !!s.boss && s.boss.kind === i;
    if (s.boss) {
      const m = bosses[s.boss.kind];
      const hurt = s.boss.hurt > 0;
      m.position.set(s.boss.x, -s.boss.y, -10);
      m.rotation.set(Math.sin(clock * 1.7) * 0.12, Math.sin(clock * 1.1) * 0.32, Math.sin(s.boss.sway * 3) * 0.08);
      m.scale.set(1 + Math.sin(clock * 5) * 0.025, 1 - Math.sin(clock * 5) * 0.025, 1).multiplyScalar(hurt ? 1.03 : 1);
      m.material.emissiveIntensity = hurt ? 0.09 : 0; // gentle: with three ships firing it's hit all the time
    }

    const ready = trioReady(s);
    for (const o of s.ships) {
      const m = ships[o.id];
      const x = extras[o.id];
      const bank = Math.max(-0.75, Math.min(0.75, o.vx * 0.0017));
      layer(m, o.x, o.y, (1 - o.id) * 26);
      if (o.bomb && !o.down) drawBomb(o.x + 40, o.y + 8 + Math.sin(clock * 3 + o.id) * 3, 0.7, bulletColors[o.id]);
      if (!o.down && dt > 0 && Math.random() < dt * (feel.calm ? 12 : 34)) sparks.trail(o.x + (Math.random() - 0.5) * 10, -o.y - 44, -o.vx * 0.15 + (Math.random() - 0.5) * 40, -150 - Math.random() * 130, engineColor, 0.55);
      m.rotation.set(o.down ? 0 : -0.12, o.down ? 0 : bank, o.down ? Math.sin(clock * 1.6 + o.id) * 0.6 : -bank * 0.22);
      m.scale.setScalar(o.down ? 0.72 : 1);
      m.userData.flames.visible = !o.down;
      m.userData.flames.scale.set(1, 0.8 + Math.sin(clock * 43 + o.id * 2) * 0.22, 1);
      x.bubble.visible = o.down || o.safe > 0;
      layer(x.bubble, o.x, o.y, (1 - o.id) * 26);
      x.bubble.scale.setScalar(o.down ? 1 + Math.sin(clock * 5) * 0.05 : 1.05);
      x.bubble.material.uniforms.uColor.value.set(o.down ? 0xcfe8ff : COLORS[o.id]).multiplyScalar(o.down ? 1.6 : 1.5 + Math.sin(clock * 12) * 0.4);
      x.ring.visible = ready && !o.down;
      x.ring.position.set(o.x, -o.y, -4);
      x.ring.scale.setScalar(1 + Math.sin(clock * 7) * 0.06);
      x.beam.visible = s.blast > 0;
      x.beam.position.set(o.x, -o.y + 30, -30);
      x.beam.scale.set(70 + Math.sin(clock * 34 + o.id) * 26, seen.h * 1.3, 1);
      x.beam.material.opacity = Math.min(0.75, s.blast * 0.8);
      x.tag.visible = o.down || !o.human;
      x.tag.material = o.down ? help : cpu;
      x.tag.position.set(o.x, -o.y + (o.down ? 66 : -64), 30);
    }

    crowds.forEach(flush);

    for (let i = 0; i < 2; i++) {
      edges[i].visible = view.x > 4;
      edges[i].position.set(i ? s.w : 0, -s.h / 2, 0);
      edges[i].scale.y = s.h;
    }
    waves.update(dt);
    bursts.update(dt);
    shards.update(dt);
    sparks.update(dt);
    lit = Math.max(0, lit - dt * 7);
    flash.intensity = lit * 60000;

    // the camera leans a touch toward the ships (depth behind them shifts) and shakes on hits
    const mid = (s.ships[0].x + s.ships[1].x + s.ships[2].x) / 3 / s.w - 0.5;
    swayX += ((feel.calm ? 0 : mid * 60) - swayX) * Math.min(1, dt * 2);
    const sh = feel.trauma * feel.trauma;
    const cx = Math.sin(clock * 61) * 14 * sh;
    const cy = Math.sin(clock * 53 + 1) * 11 * sh;
    camera.position.set(cx, cy, camera.userData.far);
    camera.lookAt(cx * 0.6, cy * 0.6, 0);
    sky.position.x = -swayX * 1.4;
    planetSpot.position.x = -swayX * 1.1;
    stars.position.x = -swayX * 1.25;

    const p = post.params;
    p.flash = feel.flash * 0.6;
    p.flashColor.setRGB(...feel.color);
    p.aberration = feel.fringe + sh * 0.006;
    renderer.info.reset();
    post.render(scene, camera);
  }

  /** A picture of each ship for the menu. Call before the first resize(). */
  function portraits(targets) {
    const cam = new THREE.PerspectiveCamera(FOV, 1, 10, 1000);
    cam.position.set(0, -4, 205);
    cam.lookAt(0, -4, 0);
    renderer.setPixelRatio(1);
    renderer.setSize(512, 512, false); // twice the size, for smooth edges
    renderer.setClearColor(0x000000, 0);
    const booth = new THREE.Scene();
    booth.environment = scene.environment;
    booth.add(new THREE.HemisphereLight(0xffffff, 0x404060, 1.2), sun.clone());
    ships.forEach((ship, i) => {
      booth.add(ship);
      ship.position.set(0, 0, 0);
      ship.rotation.set(-0.2, 0.35, 0);
      renderer.render(booth, cam);
      for (const t of targets[i]) t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
      field.add(ship);
    });
  }

  /** Get every texture and shader onto the graphics chip now, so nothing hitches mid-game. */
  function warm() {
    for (const t of [...skies, ...grounds]) renderer.initTexture(t);
    const hidden = [];
    scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    renderer.compile(scene, camera);
    for (const o of hidden) o.visible = false;
  }

  return { renderer, resize, draw, show, portraits, warm, dispose() { post.dispose(); } };
}
