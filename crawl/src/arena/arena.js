// The arena: shows a plan (plan.js) and acts out rolls the host has already settled. It never decides anything.
import * as THREE from '../../vendor/three.module.min.js';
import { PostFX } from './post.js';
import { GRAIN } from './clay.js';
import { makeFigure, pose, REST } from './people.js';
import { createSet } from './scene.js';
import { createFx } from './fx.js';
import { figureKey } from './plan.js';
import { ELEMENTS, STATUSES } from '../kit/parts.js';

// 0 is for devices with no real graphics chip. It starts at 1 and moves up or down with how fast it runs.
const LEVELS = [{ dpr: 0.6, post: false, shadow: false, grain: 0 }, { dpr: 1, post: true, glow: 3, msaa: 0, shadow: true, grain: 0 }, { dpr: 1.5, post: true, glow: 4, msaa: 4, shadow: true, grain: 1 }, { dpr: 2, post: true, glow: 4, msaa: 4, shadow: true, grain: 1 }];
const out = (k) => 1 - (1 - k) ** 3; const inOut = (k) => k * k * (3 - 2 * k); const V = (x, y, z) => new THREE.Vector3(x, y, z);
const rgb = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
const BLOOD = { goblin: ['#7ac23c', '#4a8a2a'], blob: ['#8dff7a', '#4fc46a'], bug: ['#c8e04a', '#6a8a2a'] };

export function createArena(canvas, { calm = false, onFloat = () => {}, onTags = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 40);
  const post = new PostFX(renderer, 'high'); Object.assign(post.params, { strength: 0.32, threshold: 1.0, exposure: 1.12, vignette: 0.7 });
  const set = createSet(scene); const fx = createFx(scene);
  const gl = renderer.getContext(); const info = gl.getExtension('WEBGL_debug_renderer_info');
  const software = /swiftshader|llvmpipe|software|basic render/i.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
  let level = software ? 0 : 1; let size = { w: 1, h: 1 }; let clock = 0; let last = 0; let raf = 0; let on = false; let shake = 0; let zoom = 0; let good = 0; let slow = 0; let frames = 0; let ceiling = 3; let dead = false; let alone = false;
  const people = new Map(); const jobs = new Set(); const aim = V(0, 0.85, 0); const eye = V(0, 0, 0);
  let queue = Promise.resolve(); let playing = 0; let nextPlan = null;

  const tween = (dur, fn) => new Promise((done) => { const j = { t: 0, dur, fn, done }; jobs.add(j); fn(0); });
  const wait = (s) => tween(s, () => {});
  const jolt = (k) => { if (!calm) shake = Math.max(shake, k); };

  // ---- people
  const forget = (g) => { scene.remove(g); g.traverse((o) => { if (o.isMesh && !o.userData.ink) o.geometry.dispose(); }); g.userData.mat.dispose(); };
  function put(f) {
    const key = figureKey(f); const p = people.get(f.id) || { id: f.id, a: REST(), side: f.side, spot: null, dying: false };
    if (p.key !== key) {
      const g = makeFigure(f); g.scale.setScalar((f.side === 'foe' ? 1.12 : 1) * f.scale); if (p.g) { g.position.copy(p.g.position); forget(p.g); } p.key = key; p.g = g; scene.add(g);
      p.h = g.userData.height * g.scale.x;
    }
    const [x, z] = f.spot;
    if (!p.spot) p.g.position.set(x, 0, z); else if (p.spot[0] !== x || p.spot[1] !== z) { const a = p.g.position.clone(); p.a.walk = 1; tween(0.5, (k) => { p.g.position.lerpVectors(a, V(x, 0, z), inOut(k)); p.a.step = k * 1.5; p.a.walk = Math.sin(k * Math.PI); }); }
    Object.assign(p, { spot: [x, z], name: f.name, hp: f.hp, maxHp: f.maxHp, status: f.status, guard: f.guard, me: f.me, body: f.body });
    p.g.userData.side = f.side === 'hero' ? 1 : -1; p.g.rotation.y = alone ? 0.62 : p.g.userData.side * (Math.PI / 2 - 0.6); p.face = p.g.rotation.y;
    people.set(f.id, p); return p;
  }
  /** Bring the scene in line with a plan. While a blow is being acted out it waits, so nobody falls before they're hit. */
  function sync(plan) {
    if (playing) { nextPlan = plan; return; }
    nextPlan = null; alone = !!plan.portrait; set.show(plan.theme, plan.props);
    const seen = new Set(plan.fighters.map((f) => f.id));
    for (const f of plan.fighters) if (!people.get(f.id)?.dying) put(f);
    for (const p of people.values()) if (!seen.has(p.id) && !p.dying) { if (p.side === 'foe') fall(p); else leave(p); }
    frameUp(); tags();
  }
  const drop = (p) => { forget(p.g); people.delete(p.id); tags(); };
  async function fall(p) {
    if (p.dying) return; p.dying = true; p.status = []; tags(); const c = BLOOD[p.body] || ['#b3202a', '#7a1420'];
    fx.bits(mid(p, 0.5), 16, [...c, '#3a2a2a'], 0.9); fx.puff(mid(p, 0.3), 8, { shade: 0.35, a: 0.35, size: 0.4 }); jolt(0.12);
    await tween(0.42, (k) => { p.a.fall = k * k; p.a.hurt = 1 - k; }); fx.puff(mid(p, 0.05), 8, { up: 0.3, spread: 0.6, shade: 0.45, a: 0.3 });
    await wait(0.5); const u = p.g.userData.u; await tween(0.7, (k) => { u.uGone.value = k * 1.05; p.g.traverse((o) => { if (o.userData.ink) o.visible = false; }); }); drop(p);
  }
  async function leave(p) { if (p.dying) return; p.dying = true; const a = p.g.position.clone(); p.g.rotation.y = -Math.PI / 2; await tween(0.9, (k) => { p.a.walk = 1; p.a.step = k * 2.5; p.g.position.copy(a).add(V(-k * 4, 0, 0)); }); drop(p); }
  const mid = (p, k = 0.6) => p.g.position.clone().add(V(0, p.h * k, 0));
  const flash = (p, hex, k = 0.8) => { const u = p.g.userData.u; u.uFlashCol.value.set(hex); tween(0.28, (t) => { u.uFlash.value = (1 - t) * k; }); };
  const tipOf = (p) => { const { j, tips } = p.g.userData; const at = tips.hold || [0, 0, 0.2]; const o = j.hold || j.head; o.updateWorldMatrix(true, false); return V(...at).applyMatrix4(o.matrixWorld); };

  // ---- what elements look like when they land
  function burst(at, element, big = 1) {
    const e = ELEMENTS[element];
    if (!e) { fx.sparks(at, Math.round(12 * big), { c: [3, 2.2, 1.2], speed: 2.4 * big }); return; }
    if (element === 'fire') { fx.fire(at, Math.round(20 * big), 0.6 * big, 0.75); fx.puff(at, 5, { shade: 0.2, a: 0.3 }); } else if (element === 'cold') { fx.sparks(at, Math.round(24 * big), { c: rgb(e.color, 2.4), speed: 2, g: 4, size: 0.08 }); fx.puff(at, 6, { tint: [0.75, 0.92, 1], a: 0.3, up: 0.2 }); } else if (element === 'poison' || element === 'acid') { fx.puff(at, 10, { tint: rgb(e.color, 0.8), a: 0.4, size: 0.35 }); fx.sparks(at, 10, { c: rgb(e.color, 1.4), g: 9 }); } else fx.sparks(at, Math.round(30 * big), { c: rgb(e.color, 3), speed: 3.4, size: 0.07, g: 1.5 });
    glowAt(at, e.color, 26 * big);
  }
  const spark = new THREE.PointLight(0xffffff, 0, 7, 1.7); scene.add(spark);
  const glowAt = (at, hex, k) => { spark.color.set(hex); spark.position.copy(at).add(V(0, 0.2, 0.5)); tween(0.35, (t) => { spark.intensity = k * (1 - t) ** 2; }); };
  const shot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); shot.visible = false; scene.add(shot);
  const fly = (from, to, dur, hex, { arc = 0, len = 1, trail = null } = {}) => { shot.visible = true; shot.material.color.set(hex).multiplyScalar(2.6); shot.scale.set(1, 1, len); shot.lookAt(to); return tween(dur, (k) => { shot.position.lerpVectors(from, to, k); shot.position.y += Math.sin(k * Math.PI) * arc; shot.lookAt(to); if (trail) trail(shot.position); }).then(() => { shot.visible = false; }); };

  function land(b, from, to) {
    if (!to) return;
    const at = mid(to, 0.62);
    if (!b.hit) { onFloat({ at: project(mid(to, 1.05)), text: 'MISS', kind: 'miss' }); tween(0.34, (k) => { to.a.hop = Math.sin(k * Math.PI) * 0.35; to.g.position.z = to.spot[1] + Math.sin(k * Math.PI) * -0.3; }); return; }
    to.hp = Math.max(0, Number.isFinite(b.after) ? b.after : to.hp - b.dealt); tags(); // the game's own count, never a second one
    const k = b.crit ? 1.7 : 1; burst(at, b.element, k); flash(to, b.element ? ELEMENTS[b.element].color : '#ff5a3a'); jolt(b.crit ? 0.2 : 0.09); if (b.crit) zoom = calm ? 0 : 1;
    fx.bits(at, b.crit ? 12 : 5, BLOOD[to.body] || ['#b3202a', '#7a1420'], 0.7);
    onFloat({ at: project(mid(to, 1.05)), text: `${b.crit ? 'CRIT ' : ''}−${b.dealt}`, kind: b.crit ? 'crit' : to.side === 'hero' ? 'ouch' : 'hit' });
    if (b.status && STATUSES[b.status]) onFloat({ at: project(mid(to, 1.25)), text: `${STATUSES[b.status].icon} ${STATUSES[b.status].label}`, kind: 'status', late: 260 });
    if (b.kill) fall(to);
    else { const dir = Math.sign(to.g.position.x - from.g.position.x) || 1; tween(0.42, (t) => { to.a.hurt = Math.sin(t * Math.PI); to.g.position.x = to.spot[0] + Math.sin(t * Math.PI) * 0.22 * dir; }); }
  }
  /** Step up to someone, do something, step back. */
  async function closeIn(p, to, reach, act) {
    const a = V(p.spot[0], 0, p.spot[1]); const d = to.g.position.clone().sub(a); d.y = 0; const far = Math.max(0, d.length() - reach); const b = a.clone().add(d.normalize().multiplyScalar(far)); const face = p.face; const turn = Math.atan2(to.g.position.x - a.x, to.g.position.z - a.z);
    await tween(0.24, (k) => { p.a.walk = Math.sin(k * Math.PI); p.a.step = k * 0.9; p.a.wind = out(k); p.g.position.lerpVectors(a, b, inOut(k)); p.g.rotation.y = face + (turn - face) * k * 0.8; });
    await act();
    await wait(0.12);
    await tween(0.3, (k) => { p.a.swing = 1 - out(k); p.a.walk = Math.sin(k * Math.PI) * 0.7; p.a.step = -k * 0.9; p.g.position.lerpVectors(b, a, inOut(k)); p.g.rotation.y = turn * 0.8 + face * 0.2 + (face - (turn * 0.8 + face * 0.2)) * k; });
  }
  const hero = () => [...people.values()].find((p) => p.me);
  const ACT = {
    swing: (b, p, to) => closeIn(p, to, 1.15 + (p.g.userData.both ? 0.35 : 0), async () => { await tween(0.1, (k) => { p.a.wind = 1 - k; p.a.swing = k; }); land(b, p, to); }),
    thrust: (b, p, to) => closeIn(p, to, 1.75, async () => { p.a.wind = 0; await tween(0.12, (k) => { p.a.aim = out(k); p.a.swing = k * 0.4; }); land(b, p, to); tween(0.3, (k) => { p.a.aim = 1 - k; }); }),
    punch: (b, p, to) => closeIn(p, to, 0.8, async () => { await tween(0.08, (k) => { p.a.wind = 1 - k; p.a.aim = k; p.a.swing = k * 0.6; }); land(b, p, to); tween(0.3, (k) => { p.a.aim = 1 - k; }); }),
    lunge: (b, p, to) => closeIn(p, to, 0.75, async () => { await tween(0.13, (k) => { p.a.wind = 1 - k; p.a.swing = k; p.a.hop = Math.sin(k * Math.PI) * 0.7; }); land(b, p, to); }),
    async shoot(b, p, to) { await tween(0.24, (k) => { p.a.aim = out(k); }); await wait(0.1); const tip = tipOf(p); fx.sparks(tip, 12, { c: [4, 2.6, 0.9], speed: 1.6, g: 0, life: 0.18 }); fx.puff(tip, 4, { size: 0.16, shade: 0.7 }); glowAt(tip, b.element ? ELEMENTS[b.element].color : '#ffc25a', 34); jolt(0.07); tween(0.22, (k) => { p.a.wind = (1 - k) * 0.22; }); await fly(tip, aimPoint(b, to), 0.07, b.element ? ELEMENTS[b.element].color : '#ffe9a8', { len: 9 }); land(b, p, to); await wait(0.25); await tween(0.25, (k) => { p.a.aim = 1 - k; }); },
    async bow(b, p, to) { await tween(0.3, (k) => { p.a.aim = out(k); p.a.guard = k * 0.4; }); await wait(0.12); await fly(tipOf(p), aimPoint(b, to), 0.16, b.element ? ELEMENTS[b.element].color : '#e8c98a', { len: 7, arc: 0.12 }); land(b, p, to); await tween(0.3, (k) => { p.a.aim = 1 - k; p.a.guard = (1 - k) * 0.4; }); },
    async throw(b, p, to) { await tween(0.24, (k) => { p.a.wind = out(k); }); await tween(0.08, (k) => { p.a.wind = 1 - k; p.a.swing = k; }); await fly(tipOf(p), aimPoint(b, to), 0.26, b.element ? ELEMENTS[b.element].color : '#e6ecf4', { arc: 0.35, len: 2 }); land(b, p, to); await tween(0.25, (k) => { p.a.swing = 1 - k; }); },
    async cast(b, p, to) { const hex = ELEMENTS[b.element || 'force']?.color || '#c58cff'; await tween(0.4, (k) => { p.a.cast = out(k); if (Math.random() < 0.6) fx.sparks(mid(p, 0.75).add(V(0.35, 0, 0.1)), 2, { c: rgb(hex, 3), speed: 0.6, g: -1, up: 0.4 }); }); glowAt(mid(p, 0.8), hex, 20); await fly(mid(p, 0.75).add(V(0.4, 0, 0.1)), aimPoint(b, to), 0.24, hex, { len: 2.4, trail: (at) => fx.sparks(at, 2, { c: rgb(hex, 2.4), speed: 0.5, g: 0, up: 0.2, life: 0.35 }) }); land(b, p, to); await tween(0.3, (k) => { p.a.cast = 1 - k; }); },
    async stunt(b, p, to) { // anything at all: a run-up, a leap, and a mess
      const a = V(p.spot[0], 0, p.spot[1]); const goal = to ? to.g.position.clone().add(V(-0.95, 0, 0.1)) : a.clone().add(V(0.9, 0, 0)); const spin = p.face;
      await tween(0.2, (k) => { p.a.guard = k; }); await tween(0.42, (k) => { p.g.position.lerpVectors(a, goal, k); p.a.hop = Math.sin(k * Math.PI) * 2.6; p.a.guard = 1 - k; p.a.wind = k; if (!calm) p.g.rotation.y = spin + (b.hit ? Math.PI * 2 * inOut(k) : 0); }); p.g.rotation.y = spin;
      await tween(0.08, (k) => { p.a.wind = 1 - k; p.a.swing = k; }); fx.puff(p.g.position.clone(), 10, { spread: 0.7, up: 0.4, shade: 0.55, a: 0.4 });
      if (b.hit) { if (to && b.dealt) land({ ...b, crit: b.dealt >= 8 }, p, to); else { fx.sparks(mid(p, 1.1), 26, { c: [3, 2.4, 0.8], speed: 2.4 }); onFloat({ at: project(mid(p, 1.15)), text: 'NAILED IT', kind: 'crit' }); if (to && b.status) { flash(to, '#ffd23c'); onFloat({ at: project(mid(to, 1.2)), text: `${STATUSES[b.status].icon} ${STATUSES[b.status].label}`, kind: 'status' }); } } jolt(0.14); } else { onFloat({ at: project(mid(p, 1.15)), text: 'WHOOPS', kind: 'miss' }); tween(0.5, (k) => { p.a.prone = Math.sin(k * Math.PI); }); }
      await wait(0.35); const b0 = p.g.position.clone(); await tween(0.34, (k) => { p.a.swing = 1 - k; p.a.walk = Math.sin(k * Math.PI); p.a.step = -k; p.g.position.lerpVectors(b0, a, inOut(k)); });
    },
    async check(b, p) { await tween(0.35, (k) => { p.a.cast = Math.sin(k * Math.PI) * 0.5; }); if (b.hit) fx.sparks(mid(p, 1.0), 16, { c: [2.6, 2.2, 0.8] }); else fx.puff(mid(p, 1.0), 5, { shade: 0.3 }); onFloat({ at: project(mid(p, 1.15)), text: b.hit ? 'SUCCESS' : 'FAILED', kind: b.hit ? 'crit' : 'miss' }); },
    async guard(b, p) { onFloat({ at: project(mid(p, 1.15)), text: '🛡️ GUARD', kind: 'status' }); fx.sparks(mid(p, 0.6), 12, { c: [0.8, 1.6, 3], g: 0, speed: 1.4 }); await tween(0.3, (k) => { p.a.guard = out(k); }); },
    async flee(b, p) { const a = p.g.position.clone(); await tween(0.5, (k) => { p.g.rotation.y = -Math.PI / 2; p.a.walk = 1; p.a.step = k * 2; p.g.position.copy(a).add(V(-k * 2.5, 0, 0)); }); },
    async dazed(b, p) { onFloat({ at: project(mid(p, 1.15)), text: b.dot ? `−${b.dot} · loses its turn` : 'Loses its turn', kind: 'status' }); await tween(0.7, (k) => { p.a.daze = Math.sin(k * Math.PI); }); },
    async dot(b, p) { if (!p) return; flash(p, '#ff7a2a'); onFloat({ at: project(mid(p, 1.1)), text: `−${b.dealt}`, kind: 'hit' }); fx.fire(mid(p, 0.5), 14, 0.5); await fall(p); },
  };
  const aimPoint = (b, to) => mid(to, 0.62).add(b.hit ? V(0, 0, 0) : V(1.6, 0.35, -0.7));

  /** Act out a list of beats (plan.js), one after another. Resolves when they're done. */
  function play(beats) {
    if (!beats.length || dead) return queue;
    playing += 1;
    queue = queue.then(async () => {
      for (const b of beats) {
        if (dead) return;
        const p = people.get(b.from) || (b.act === 'dot' ? people.get(b.to) : b.act === 'dazed' ? null : hero()); const to = people.get(b.to);
        if (!p || p.dying) continue;
        if (!to && !['check', 'guard', 'flee', 'stunt', 'dazed', 'dot'].includes(b.act)) continue;
        await (ACT[b.act] || ACT.swing)(b, p, to);
        if (b.down) { const h = to; await tween(0.4, (k) => { h.a.prone = k; }); }
      }
    }).catch(() => {}).then(() => { playing -= 1; if (!playing) { for (const p of people.values()) if (!p.dying) Object.assign(p.a, { wind: 0, swing: 0, aim: 0, cast: 0, hurt: 0, walk: 0, hop: 0 }); if (nextPlan) sync(nextPlan); } });
    return queue;
  }

  // ---- camera, tags, time
  let dist = 8;
  // `alone`: one person, close up, turned to the camera
  function frameUp() {
    const xs = [...people.values()].filter((p) => !p.dying).map((p) => p.spot[0]); const wide = alone ? 0.95 : Math.max(1.2, ...xs.map(Math.abs)) + 0.85; const tall = Math.max(alone ? 0.9 : 1.9, ...[...people.values()].map((p) => p.h || 1.8)) + (alone ? 0.2 : 0.75);
    const half = Math.tan((camera.fov * Math.PI) / 360); dist = Math.max(wide / (half * camera.aspect), tall / 2 / half) + 0.3; aim.set(0, Math.min(half * dist * 0.66, tall * 0.5), 0);
  }
  const P = V(0, 0, 0);
  const project = (v) => { P.copy(v).project(camera); return { x: (P.x * 0.5 + 0.5) * size.w, y: (-P.y * 0.5 + 0.5) * size.h }; };
  function tags() { onTags([...people.values()].filter((p) => !p.dying).map((p) => ({ id: p.id, side: p.side, me: !!p.me, name: p.name, hp: p.hp, maxHp: p.maxHp, status: p.status || [], ...project(V(p.spot[0], p.h * 1.02 + 0.16, p.spot[1])) }))); }
  function configure(next) { level = next; const L = LEVELS[level]; GRAIN.value = L.grain; set.key.castShadow = L.shadow; renderer.shadowMap.enabled = L.shadow; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, L.dpr)); renderer.setSize(size.w, size.h, false); renderer.toneMapping = L.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping; post.configure({ post: L.post, levels: L.glow || 0, samples: L.msaa || 0 }); const px = renderer.getPixelRatio(); post.setSize(Math.round(size.w * px), Math.round(size.h * px)); fx.size(size.h * px, camera.fov); scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
  function resize(w, h) { w = Math.round(w); h = Math.round(h); if (w < 2 || h < 2 || (w === size.w && h === size.h)) return; size = { w, h }; camera.aspect = w / h; camera.updateProjectionMatrix(); configure(level); frameUp(); place(1); tags(); }
  function place(k) { const s = calm ? 0 : Math.sin(clock * 0.23) * 0.35; const z = dist * (1 - zoom * 0.14); eye.set(s, 1.75 + dist * 0.05, z); camera.position.lerp(eye, k); if (shake > 0.001) camera.position.add(V((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0)); camera.lookAt(aim); camera.updateMatrixWorld(); }

  function tick(now) {
    if (!on) return; raf = requestAnimationFrame(tick);
    const busy = playing || jobs.size; if (!busy && now - last < 30) return; // standing about needs half the frames
    const real = Math.min(0.25, (now - last) / 1000 || 0.016); last = now; const dt = Math.min(0.05, real); clock += dt; frames += 1;
    for (const j of [...jobs]) { j.t += real; const k = Math.min(1, j.t / j.dur); j.fn(k); if (k >= 1) { jobs.delete(j); j.done(); } }
    shake *= Math.exp(-9 * dt); zoom *= Math.exp(-3.2 * dt);
    for (const p of people.values()) {
      const st = p.status || []; const a = p.a; const ease = (key, goal) => { a[key] += (goal - a[key]) * Math.min(1, dt * 7); };
      if (!p.dying && !playing) { ease('guard', p.guard ? 0.8 : 0); ease('daze', st.includes('stunned') || st.includes('blinded') ? 0.9 : 0); ease('prone', st.includes('prone') ? 1 : 0); ease('shiver', st.includes('chilled') ? 1 : 0); }
      pose(p.g, clock, a);
      if (!p.dying && Math.random() < dt * 9) { if (st.includes('burning')) fx.fire(mid(p, 0.3 + Math.random() * 0.5), 2, 0.4, 0.42); if (st.includes('poisoned')) fx.puff(mid(p, 0.9), 1, { tint: [0.4, 0.8, 0.25], a: 0.35, size: 0.18 }); if (st.includes('corroded')) fx.sparks(mid(p, 0.6), 1, { c: [1.6, 2.4, 0.4], speed: 0.4 }); if (st.includes('chilled')) fx.puff(mid(p, 0.2), 1, { tint: [0.7, 0.9, 1], a: 0.3, up: 0.1 }); if (st.includes('stunned')) fx.sparks(mid(p, 1.1), 1, { c: [3, 2.6, 0.8], speed: 0.8, g: 0 }); }
    }
    for (const q of set.live) { q.t -= dt; if (q.t <= 0) { q.t = 0.12; if (q.id === 'fire') { fx.fire(q.at.clone().add(V(0, 0.2, 0)), 3, 0.3, 0.42); fx.puff(q.at.clone().add(V(0, 0.7, 0)), 1, { shade: 0.22, a: 0.25 }); } if (q.id === 'smoke') fx.puff(q.at.clone().add(V(0, 0.2, 0)), 3, { shade: 0.62, a: 0.38, size: 0.5, spread: 0.5, life: 2.2 }); if (q.id === 'sparks' && Math.random() < 0.4) fx.sparks(q.at.clone().add(V(0.24, 0.08, -0.1)), 8, { c: [1, 2, 3.4], speed: 1.6 }); } }
    if (Math.random() < dt * 5) fx.dust(V((Math.random() - 0.5) * 4, 0, -0.5));
    set.glow.intensity = 15 + Math.sin(clock * 7.3) * 1.2 + Math.sin(clock * 3.1) * 1.6;
    fx.tick(dt); place(Math.min(1, dt * 5)); post.render(scene, camera);
    if (busy) return; // judge speed only while idling at its own pace
    if (real > 0.055) { slow += 1; good = 0; } else { good += 1; slow = Math.max(0, slow - 0.2); }
    if (slow > 12 && level > 0) { ceiling = Math.max(0, level - 1); slow = 0; configure(ceiling); } else if (good > 45 && level < ceiling && !software) { good = 0; configure(level + 1); }
  }
  const run = (yes) => { if (yes === on || dead) return; on = yes; if (on) { last = performance.now(); raf = requestAnimationFrame(tick); } else cancelAnimationFrame(raf); };
  configure(level);
  return {
    sync, play, resize, run, tags,
    stats: () => ({ level, frames, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, software, on, playing, people: [...people.values()].map((p) => ({ id: p.id, body: p.body, dying: p.dying, h: p.h })) }),
    dispose() { run(false); dead = true; jobs.clear(); for (const p of people.values()) forget(p.g); people.clear(); set.dispose(); post.dispose(); renderer.dispose(); renderer.forceContextLoss?.(); },
  };
}
