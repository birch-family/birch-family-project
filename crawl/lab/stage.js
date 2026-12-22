// The stage: camera, figures, markers on the floor, and acting out what the rules decided.
// play(events) shows a finished result; it never decides anything.
import * as THREE from '../vendor/three.module.min.js';
import { PostFX } from '../src/arena/post.js';
import { GRAIN } from '../src/arena/clay.js';
import { FIGURES, REST, pose } from '../src/arena/figures.js';
import { buildRoom, at } from './room.js';
import { createFx } from '../src/arena/fx.js';
import { W, D, isWater, isPit } from './rules.js';
import { disposeWebGLRenderer, registerPageCleanup } from '../../shared/page-nav.js';

// 0 is for devices with no real graphics chip; Auto starts at 1 and works up.
const LEVELS = [{ dpr: 0.5, post: false, shadow: false, grain: 0 }, { dpr: 1, post: true, glow: 3, msaa: 0, shadow: true, grain: 0 }, { dpr: 1.5, post: true, glow: 4, msaa: 2, shadow: true, grain: 1 }, { dpr: 2, post: true, glow: 5, msaa: 4, shadow: true, grain: 1 }];
const out = (k) => 1 - (1 - k) ** 3; const inOut = (k) => k * k * (3 - 2 * k); const UP = new THREE.Vector3(0, 1, 0);

export function createStage(canvas, { sfx, calm = false, onFrame = () => {} }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#050908'); scene.fog = new THREE.FogExp2('#071210', 0.018);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 60);
  const post = new PostFX(renderer, 'high'); Object.assign(post.params, { strength: 0.42, threshold: 1.05, exposure: 1.12, vignette: 0.85 });
  const room = buildRoom(scene, renderer); const fx = createFx(scene, { hole: (x, z) => isPit(Math.round(x + 4), Math.round(z + 3)) });
  const lamp = new THREE.SpotLight(0xffefcf, 16, 7, 0.5, 0.7, 1.4); scene.add(lamp, lamp.target);

  const gl = renderer.getContext(); const info = gl.getExtension('WEBGL_debug_renderer_info');
  const software = /swiftshader|llvmpipe|software|basic render/i.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
  let level = software ? 0 : 1; let ceiling = 3; let good = 0; let clock = 0; let slow = 1; let slowFor = 0; let shake = 0; let punch = 0; let view = { w: 1, h: 1 }; let safe = { l: 0, r: 0, t: 0, b: 0 };
  const jobs = new Set(); const people = new Map(); const base = new THREE.Vector3(); const look = new THREE.Vector3(); const sway = new THREE.Vector2();

  // ---- time
  const tween = (dur, fn) => new Promise((done) => { const j = { t: 0, dur, fn, done }; jobs.add(j); fn(0); });
  const wait = (s) => tween(s, () => {});

  // ---- figures
  function person(id, kind, x, z) {
    const g = FIGURES[kind](); g.scale.setScalar(kind === 'foreman' ? 1.08 : 1.2); g.position.copy(at(x, z)); if (isWater(x, z)) g.position.y = -0.12;
    const stars = new THREE.Group(); for (let i = 0; i < 4; i += 1) { const m = new THREE.Mesh(starGeo, starMat); m.position.set(Math.cos(i * 1.571) * 0.26, 0, Math.sin(i * 1.571) * 0.26); stars.add(m); }
    stars.position.y = g.userData.height + 0.1; stars.visible = false; g.add(stars);
    scene.add(g); const p = { id, kind, g, a: REST(), stars, face: kind === 'hero' ? Math.PI / 2 : -Math.PI / 2, height: g.userData.height * g.scale.x, dir: { x: 0, z: 1 }, dazed: false };
    g.rotation.y = p.face; people.set(id, p); return p;
  }
  const starGeo = new THREE.OctahedronGeometry(0.045); const starMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe27a').multiplyScalar(2.4) });
  const turn = (p, dx, dz) => { if (dx || dz) p.face = Math.atan2(dx, dz); };
  const ground = (x, z) => (isWater(x, z) ? -0.12 : 0);
  const mid = (p, y = 0.6) => p.g.position.clone().add(new THREE.Vector3(0, y, 0));
  const jolt = (k) => { if (!calm) shake = Math.max(shake, k); };
  const drop = (pos) => room.water.uDrop.value.set(pos.x, pos.z, clock, 0);

  // ---- markers on the floor
  const markGeo = new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2);
  const markMat = (color, style) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, uniforms: { uT: room.water.uT, uC: { value: new THREE.Color(color) }, uS: { value: style } }, vertexShader: 'varying vec2 v; varying vec3 w; void main(){ v=uv-.5; w=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `uniform float uT; uniform vec3 uC; uniform float uS; varying vec2 v; varying vec3 w;
    void main(){ vec2 q=abs(v); float m=max(q.x,q.y); float edge=smoothstep(.41,.44,m)*smoothstep(.485,.465,m); float a; 
      if(uS<.5){ float s=smoothstep(.35,.65,abs(fract((w.x+w.z)*2.6-uT*.55)-.5)*2.); a=max(edge*.95,s*.34+.12)*(.8+.2*sin(uT*5.)); }
      else if(uS<1.5){ float d=length(v); a=smoothstep(.075,.055,d)*.75+edge*.10+.035; }
      else { float c=step(.27,min(q.x,q.y)); a=max(edge*c,.10+.05*sin(uT*4.)); }
      if(a<.02) discard; gl_FragColor=vec4(uC,a); }` });
  const marks = {};
  for (const [name, color, style, n] of [['threat', '#ff2a1a', 0, 40], ['walk', '#9fffe0', 1, 40], ['aim', '#ffd84a', 2, 16], ['push', '#7fe9ff', 0, 24]]) {
    const mat = markMat(color, style); mat.uniforms.uC.value.multiplyScalar(name === 'threat' ? 1.5 : 1.15);
    marks[name] = Array.from({ length: n }, () => { const m = new THREE.Mesh(markGeo, mat); m.visible = false; m.renderOrder = 2; scene.add(m); return m; });
  }
  const mark = (name, tiles) => marks[name].forEach((m, i) => { const t = tiles[i]; m.visible = !!t; if (t) m.position.copy(at(t[0], t[1], isPit(...t) ? 0.02 : isWater(...t) ? -0.035 : 0.022 + (name === 'threat' ? 0.004 : 0))); });

  // ---- acting it out
  const swing = async (p, dx, dz, quick = 1) => { turn(p, dx, dz); await tween(0.2 / quick, (k) => { p.a.wind = out(k); }); sfx('whoosh'); await tween(0.09, (k) => { p.a.wind = 1 - k; p.a.swing = k; p.g.position.addScaledVector(new THREE.Vector3(dx, 0, dz), 0.012); }); tween(0.3, (k) => { p.a.swing = 1 - inOut(k); }); };
  const home = (p, x, z) => { const a = p.g.position.clone(); const b = at(x, z, ground(x, z)); return tween(0.16, (k) => p.g.position.lerpVectors(a, b, out(k))); };
  const flashOn = (p) => { const u = p.g.userData.u; tween(0.26, (k) => { u.uFlash.value = (1 - k) * 0.85; }); };
  const lose = (id) => { const p = people.get(id); if (p) { scene.remove(p.g); p.g.traverse((o) => { if (o.isMesh && o.geometry !== starGeo) { o.geometry.dispose(); if (o.material !== starMat) o.material.dispose(); } }); people.delete(id); } };

  const ACT = {
    async walk(e) {
      const p = people.get(e.id); if (!p) return;
      for (const [x, z] of e.path) {
        const a = p.g.position.clone(); const b = at(x, z, ground(x, z)); turn(p, b.x - a.x, b.z - a.z); const s0 = p.a.step;
        sfx(isWater(x, z) ? 'splash' : 'step'); if (isWater(x, z)) drop(b);
        await tween(p.kind === 'hero' ? 0.17 : 0.2, (k) => { p.g.position.lerpVectors(a, b, k); p.a.step = s0 + k * 0.5; p.a.walk = Math.min(1, p.a.walk + 0.25); });
      }
      tween(0.16, (k) => { p.a.walk = 1 - k; });
    },
    async strike(e, ui) {
      const h = people.get('hero'); const f = people.get(e.id); const d = f.g.position.clone().sub(h.g.position); const s = Math.sign; const dx = Math.abs(d.x) > 0.5 ? s(d.x) : 0; const dz = Math.abs(d.z) > 0.5 ? s(d.z) : 0; const [x, z] = tileOf(h);
      ui.die(e); await wait(0.42); await swing(h, dx, dz);
      if (e.hit) { fx.sparks(mid(f, 0.7), e.crit ? 34 : 16); jolt(e.crit ? 0.28 : 0.13); sfx('clang'); } else { sfx('miss'); const a = f.g.position.clone(); tween(0.3, (k) => { f.g.position.copy(a).addScaledVector(d, 0.22 * Math.sin(k * Math.PI)); }); }
      home(h, x, z); await wait(0.12);
    },
    async shove(e) { const h = people.get('hero'); const [x, z] = tileOf(h); turn(h, e.dir.x, e.dir.z); await tween(0.15, (k) => { h.a.crouch = k; }); sfx('shove'); await tween(0.08, (k) => { h.a.crouch = 1 - k; h.a.push = k; h.g.position.addScaledVector(new THREE.Vector3(e.dir.x, 0, e.dir.z), 0.03); }); tween(0.35, (k) => { h.a.push = 1 - k; }); home(h, x, z); const p = people.get(e.id); if (p) p.dir = e.dir; jolt(0.08); },
    async slide(e) { const p = people.get(e.id); if (!p) return; const a = p.g.position.clone(); const b = at(e.x, e.z, ground(e.x, e.z)); p.dir = { x: Math.sign(b.x - a.x), z: Math.sign(b.z - a.z) }; if (!e.fast) p.a.hurt = 0.7; else { p.a.walk = 1; p.a.crouch = 1; } fx.puff(p.g.position, 3, { size: 0.22, up: 0.3, shade: 0.4, a: 0.28 }); if (isWater(e.x, e.z)) { drop(b); sfx('splash'); } await tween(e.fast ? 0.085 : 0.11, (k) => { p.g.position.lerpVectors(a, b, k); p.a.step += 0.02; }); if (!e.fast) tween(0.3, (k) => { p.a.hurt = 0.7 * (1 - k); }); },
    async bump(e) { const p = people.get(e.id); if (!p) return; const a = p.g.position.clone(); const b = at(e.x, e.z); sfx('thud'); jolt(0.16); fx.puff(a.clone().lerp(b, 0.5).setY(0.6), 7, { shade: 0.5 }); await tween(0.14, (k) => { p.g.position.lerpVectors(a, b, 0.32 * Math.sin(k * Math.PI)); p.g.position.y = a.y; }); },
    async hurt(e, ui) { const p = people.get(e.id); if (!p) return; flashOn(p); ui.number(e, p); if (e.id === 'hero') { jolt(0.24); sfx('ouch'); } else sfx('hit'); tween(0.36, (k) => { p.a.hurt = 1 - k; }); await wait(0.13); },
    async down(e, ui) {
      const p = people.get(e.id); if (!p) return; ui.down(e, p); if (!calm) { slow = 0.32; slowFor = 0.42; punch = 1; }
      if (e.trick === 'pit') { const a = p.g.position.clone(); sfx('fall'); await tween(0.75, (k) => { p.g.position.set(a.x + p.dir.x * k * 0.25, a.y - 4.2 * k * k, a.z + p.dir.z * k * 0.25); p.g.rotation.x = k * 2.4 * (p.dir.z || 0.6); p.g.rotation.z = -k * 2.4 * p.dir.x; p.a.hurt = 1; }); fx.fire(new THREE.Vector3(a.x, -0.4, a.z), 16, 0.5); for (let i = 0; i < 14; i += 1) fx.ember(new THREE.Vector3(a.x, -0.5, a.z)); lose(e.id); return; }
      const a = p.g.position.clone(); const d = p.dir; const u = p.g.userData.u; const far = e.trick === 'blast' ? 0.9 : 0.42;
      await tween(0.42, (k) => { p.a.fall = out(k); p.a.hurt = 1 - k * 0.5; p.g.position.set(a.x + d.x * far * out(k), a.y + Math.sin(k * Math.PI) * (e.trick === 'blast' ? 1.1 : 0.4), a.z + d.z * far * out(k)); });
      sfx('thud'); fx.puff(p.g.position, 6, { shade: 0.42 }); tween(0.8, (k) => { u.uGone.value = Math.max(0.001, k); if (Math.random() < 0.35) fx.ember(mid(p, 0.2)); }).then(() => lose(e.id)); await wait(0.15);
    },
    async kick(e) { const h = people.get('hero'); turn(h, e.dir.x, e.dir.z); await tween(0.13, (k) => { h.a.wind = k * 0.5; h.a.walk = k; h.a.step = 0.75; }); h.a.wind = 0; sfx('clang'); tween(0.2, (k) => { h.a.walk = 1 - k; h.a.step = 0.25; }); },
    async roll(e) { const g = room.props[e.id]; const p = g.userData.pivot; const a = g.position.clone(); const b = at(e.x, e.z); const d = b.clone().sub(a); const n = d.length(); if (n < 0.1) return; const ax = Math.abs(d.x) > Math.abs(d.z); sfx('roll'); await tween(0.12 + n * 0.09, (k) => { g.position.lerpVectors(a, b, k); p.position.y = 0.31; p.rotation.set(ax ? Math.PI / 2 : (d.z * k) / 0.3, 0, ax ? 0 : Math.PI / 2); if (ax) p.rotation.y = (-d.x * k) / 0.3; }); },
    async sink(e) { const g = room.props[e.id]; const y = g.position.y; await tween(0.5, (k) => { g.position.y = y - 3.4 * k * k; }); g.visible = false; const p = g.position.clone().setY(-0.3); fx.fire(p, 34, 0.7); sfx('boom', 0.4); jolt(0.2); },
    async blast(e) { const g = room.props[e.id]; const c = at(e.x, e.z, 0.4); g.visible = false; sfx('boom'); fx.fire(c, 90, 1); fx.sparks(c, 46, { speed: 5.5, up: 5, life: 0.9 }); fx.puff(c, 22, { up: 1.7, spread: 0.5, size: 0.7, grow: 0.9, life: 1.9, shade: 0.12, a: 0.5 }); fx.bits(c, 16, ['#c72a1c', '#f2c21d', '#3a3a34'], 1.3); jolt(0.62); room.flash.position.copy(c).setY(1); tween(0.55, (k) => { room.flash.intensity = 190 * (1 - k) ** 2; }); if (!calm) tween(0.3, (k) => { post.params.flash = 0.3 * (1 - k); post.params.flashColor.setRGB(1, 0.7, 0.4); post.params.aberration = 0.012 * (1 - k); }); await wait(0.16); },
    async steam() { const w = room.props.valve.userData.wheel; const h = people.get('hero'); turn(h, room.props.valve.position.x - h.g.position.x, -0.4); sfx('squeak'); await tween(0.3, (k) => { w.rotation.z = -k * 4; h.a.push = Math.sin(k * Math.PI) * 0.7; }); sfx('steam'); jolt(0.1); tween(1.1, (k) => { if (k < 0.8) for (let i = 0; i < 2; i += 1) fx.puff(room.vent.clone().add(new THREE.Vector3(0, 0.05, Math.random() * 0.8)), 2, { up: 0.3, spread: 0.12, size: 0.35, grow: 1.1, life: 0.95, shade: 0.86, a: 0.34, v: { x: 0, z: 5.6 } }); }); await wait(0.3); },
    async topple(e, ui, ev) { const p = room.props.rack.userData.pivot; const h = people.get('hero'); turn(h, room.props.rack.position.x - h.g.position.x, 0); sfx('squeak'); await tween(0.3, (k) => { p.rotation.x = 0.12 * out(k); h.a.push = Math.sin(k * Math.PI); }); await tween(0.34, (k) => { p.rotation.x = 0.12 + (Math.PI / 2 - 0.16) * k * k; }); sfx('crash'); jolt(0.5); for (const z of [1, 2, 3]) { const c = at(7, z, 0.1); fx.puff(c, 9, { spread: 0.5, size: 0.5, shade: 0.42, a: 0.42 }); fx.bits(c, 9, ['#8a6a42', '#7d8a90', '#a63a2c', '#5d6f86']); } await wait(0.08); },
    async cut() { const c = room.props.cable; const h = people.get('hero'); const d = c.position.clone().sub(h.g.position); await swing(h, Math.sign(Math.round(d.x)), Math.sign(Math.round(d.z))); c.userData.up.visible = false; c.userData.down.visible = true; sfx('zap'); for (const z of [[6, 4], [7, 4], [6, 5], [7, 5], [5, 5], [7, 6]]) fx.sparks(at(z[0], z[1], 0.05), 12, { c: [0.7, 1.9, 3.4], speed: 1.6, up: 3.4, life: 0.5 }); jolt(0.22); await wait(0.25); },
    async chop(e) { const p = people.get(e.id); if (!p) return; const [x, z] = tileOf(p); await swing(p, e.x - x, e.z - z, 0.8); fx.sparks(at(e.x, e.z, 0.1), 8); jolt(0.06); home(p, x, z); },
    async bomb(e) { const p = people.get(e.id); if (!p) return; const b = at(e.x, e.z, 0.1); turn(p, b.x - p.g.position.x, b.z - p.g.position.z); await tween(0.22, (k) => { p.a.wind = k; }); sfx('whoosh'); tween(0.14, (k) => { p.a.wind = 1 - k; p.a.swing = 1 - k; }); const a = mid(p, 1.1); const q = new THREE.Vector3(); await tween(0.5, (k) => { q.lerpVectors(a, b, k); q.y += Math.sin(k * Math.PI) * 1.5; ball.position.copy(q); ball.visible = true; fx.sparks(q, 1, { speed: 0.4, up: 0.6, life: 0.35 }); }); ball.visible = false; sfx('boom', 0.55); fx.fire(b, 40, 0.9); fx.puff(b, 12, { shade: 0.16, up: 1.2, size: 0.5, a: 0.45 }); jolt(0.26); room.flash.position.copy(b).setY(0.8); tween(0.35, (k) => { room.flash.intensity = 80 * (1 - k) ** 2; }); },
    async charge(e) { const p = people.get(e.id); if (!p) return; sfx('roar'); await tween(0.42, (k) => { p.a.crouch = out(k); p.a.wind = 0.4 * k; p.g.position.y = Math.sin(k * 30) * 0.02; }); p.a.wind = 0; },
    async crash(e) { const p = people.get(e.id); if (!p) return; p.a.crouch = 0; p.a.walk = 0; p.dazed = true; sfx('crash'); jolt(0.5); const c = p.g.position.clone().lerp(at(e.x, e.z), 0.5).setY(0.7); fx.puff(c, 14, { shade: 0.45, spread: 0.4 }); fx.bits(c, 12, ['#5b5d55', '#7a4a38']); await wait(0.2); },
    async enter(e) { people.get(e.id) || person(e.id, e.kind, e.x, e.z); const p = people.get(e.id); const b = at(e.x, e.z); sfx('roar'); jolt(0.35); p.face = 0; fx.puff(room.door.clone().setY(0.6), 12, { shade: 0.3, v: { x: 0, z: 2 } }); await tween(0.8, (k) => { p.g.position.set(b.x, 0, b.z - 1.1 * (1 - out(k))); p.a.walk = 1 - k; p.a.step = k * 1.5; p.a.wind = Math.sin(k * Math.PI) * 0.9; }); },
    async edge(e) { const p = people.get(e.id); const a = p.g.position.clone(); sfx('ouch'); await tween(0.3, (k) => { p.g.position.y = a.y - 0.7 * Math.sin(k * Math.PI); }); },
    async lost() { const p = people.get('hero'); sfx('lose'); await tween(0.7, (k) => { p.a.fall = out(k); }); },
    async won() { const p = people.get('hero'); sfx('win'); await wait(0.5); tween(1.6, (k) => { p.a.hop = Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k); p.a.wind = 1; }); },
  };
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), new THREE.MeshStandardMaterial({ color: 0x22262c, metalness: 0.8, roughness: 0.35 })); ball.visible = false; scene.add(ball);
  const tileOf = (p) => [Math.round(p.g.position.x + (W - 1) / 2), Math.round(p.g.position.z + (D - 1) / 2)];

  // ---- picture size, camera and quality
  const corners = [[-4.7, -0.5, 3.8], [4.7, -0.5, 3.8], [-4.8, 0, -3.5], [4.7, 0, -3.5], [-4.7, 2.5, -3.6], [4.6, 2.5, -3.6]].map((c) => new THREE.Vector3(...c)); const v = new THREE.Vector3();
  function frame() {
    const { w, h } = view; const tall = h > w; const sw = Math.max(60, w - safe.l - safe.r); const sh = Math.max(60, h - safe.t - safe.b);
    camera.aspect = w / h; camera.clearViewOffset(); look.set(0, 0.35, 0); const dir = new THREE.Vector3(tall ? 0.06 : 0.2, tall ? 1.75 : 0.86, 1).normalize();
    let lo = 6; let hi = 60; let box;
    for (let i = 0; i < 22; i += 1) { const d = (lo + hi) / 2; camera.position.copy(look).addScaledVector(dir, d); camera.lookAt(look); camera.updateMatrixWorld(); camera.updateProjectionMatrix(); box = [9, 9, -9, -9]; for (const c of corners) { v.copy(c).project(camera); box = [Math.min(box[0], v.x), Math.min(box[1], v.y), Math.max(box[2], v.x), Math.max(box[3], v.y)]; } if (((box[2] - box[0]) * w) / 2 > sw || ((box[3] - box[1]) * h) / 2 > sh) lo = d; else hi = d; }
    const cx = (((box[0] + box[2]) / 2 + 1) / 2) * w; const cy = ((1 - (box[1] + box[3]) / 2) / 2) * h;
    camera.setViewOffset(w, h, cx - (safe.l + sw / 2), cy - (safe.t + sh / 2), w, h); base.copy(camera.position); fx.size(h * renderer.getPixelRatio(), camera.fov);
  }
  function resize() { const L = LEVELS[level]; const w = canvas.clientWidth; const h = canvas.clientHeight; if (!w || !h) return; view = { w, h }; const dpr = Math.min(window.devicePixelRatio || 1, L.dpr); renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); post.configure({ post: L.post, levels: L.glow || 1, samples: L.msaa || 0 }); post.setSize(Math.round(w * dpr), Math.round(h * dpr)); renderer.toneMapping = L.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping; room.key.castShadow = L.shadow; for (const l of [...room.extra, lamp]) l.visible = level > 0; GRAIN.value = L.grain; frame(); }
  const ro = new ResizeObserver(resize); ro.observe(canvas);

  let last = 0; let auto = true; let ms = 16; let since = 0; let fpsN = 0;
  function tick(now) {
    raf = requestAnimationFrame(tick); const lag = Math.min(0.3, (now - last) / 1000 || 0.016); const real = Math.min(0.1, lag); last = now;
    if (slowFor > 0) { slowFor -= real; if (slowFor <= 0) slow = 1; }
    const dt = Math.min(0.05, real) * slow; clock += dt;
    for (const j of [...jobs]) { j.t += lag * slow; const k = Math.min(1, j.t / j.dur); j.fn(k); if (k >= 1) { jobs.delete(j); j.done(); } }
    if (room.tick(clock, api.live)) { const u = room.props.cable.userData; if (u.up.visible && Math.random() < 0.5) fx.sparks(u.tip.clone().add(room.props.cable.position), 4, { c: [0.8, 1.8, 3], speed: 0.8, up: 0.6, life: 0.4 }); }
    if (api.live && Math.random() < 0.3) { const t = [[6, 4], [7, 4], [6, 5], [7, 5], [5, 5]][Math.floor(Math.random() * 5)]; fx.sparks(at(t[0], t[1], 0), 2, { c: [0.7, 1.9, 3.4], speed: 0.8, up: 2, life: 0.35 }); }
    if (Math.random() < 0.09) fx.ember(new THREE.Vector3(0.5, -0.6, 0)); if (Math.random() < 0.12) fx.ember(room.door.clone().setY(0.3)); if (Math.random() < 0.05) fx.dust(new THREE.Vector3(0.5, 0, 0.5)); if (Math.random() < 0.05) fx.puff(new THREE.Vector3(3.2, 2.5, -3.2), 2, { size: 0.16, up: 0.35, shade: 0.7, a: 0.16 });
    for (const p of people.values()) { const d = Math.atan2(Math.sin(p.face - p.g.rotation.y), Math.cos(p.face - p.g.rotation.y)); if (p.g.position.y > -0.5) p.g.rotation.y += d * Math.min(1, dt * 14); p.a.daze += ((p.dazed ? 1 : 0) - p.a.daze) * Math.min(1, dt * 6); p.stars.visible = p.dazed; p.stars.rotation.y = clock * 3.4; pose(p.g, clock, p.a); if (p.kind === 'tosser' && Math.random() < 0.25) { p.g.userData.fuse.getWorldPosition(v); fx.sparks(v.setY(v.y + 0.24), 1, { speed: 0.3, up: 0.5, life: 0.25, size: 0.045 }); } }
    const h = people.get('hero'); if (h) { lamp.position.copy(h.g.position).y += 1.25; lamp.target.position.set(h.g.position.x + Math.sin(h.g.rotation.y) * 2.4, 0, h.g.position.z + Math.cos(h.g.rotation.y) * 2.4); }
    fx.tick(dt); shake *= Math.exp(-real * 7); punch *= Math.exp(-real * 3.2);
    camera.position.copy(base).addScaledVector(v.copy(look).sub(base), punch * 0.045); camera.position.x += sway.x * 0.35 + (Math.random() - 0.5) * shake * 0.6; camera.position.y += sway.y * 0.2 + (Math.random() - 0.5) * shake * 0.6; camera.lookAt(look);
    post.render(scene, camera); onFrame(clock);
    ms += (real * 1000 - ms) * 0.05; since += real; fpsN += 1; if (auto && since > 2.2) { // down when frames drop; back up only as far as has held
      if (ms > 24 && level > 0) { ceiling = level - 1; level = ms > 90 ? 0 : level - 1; ms = 16; good = 0; resize(); } else if (ms < 18.5 && level < ceiling && !software) { good += 1; if (good > 1) { level += 1; good = 0; resize(); } }
      since = 0;
    }
  }
  let raf = requestAnimationFrame(tick);
  registerPageCleanup(() => { cancelAnimationFrame(raf); ro.disconnect(); disposeWebGLRenderer(renderer); });

  const api = {
    live: false, mark, people, at, wait, LEVELS, renderer,
    get level() { return level; }, get fps() { return Math.round(1000 / ms); },
    setLevel(n) { auto = n === null; level = n ?? 1; ceiling = 3; ms = 16; resize(); },
    setSafe(s) { safe = s; frame(); }, lean(x, y) { if (!calm) sway.set(x, y); },
    sync(s) { // whatever was acted out, this is where everybody really is
      const all = [{ ...s.hero, kind: 'hero' }, ...s.foes]; for (const id of [...people.keys()]) if (!all.some((u) => u.id === id)) lose(id);
      for (const u of all) { const p = people.get(u.id) || person(u.id, u.kind, u.x, u.z); p.g.position.copy(at(u.x, u.z, ground(u.x, u.z))); p.dazed = !!u.stunned; if (!s.over) Object.assign(p.a, REST(), { daze: p.a.daze }); const i = u.intent; if (i && i.dx !== undefined) turn(p, i.dx, i.dz); else if (u.id !== 'hero') turn(p, s.hero.x - u.x, s.hero.z - u.z); }
      for (const n of ['barrel1', 'barrel2']) { const p = s.props.find((q) => q.id === n); const g = room.props[n]; g.visible = !!p; if (p) { g.position.copy(at(p.x, p.z)); g.userData.pivot.position.y = 0.42; g.userData.pivot.rotation.set(0, 0, 0); } }
      const used = (id) => s.props.find((q) => q.id === id)?.used; room.props.rack.userData.pivot.rotation.x = used('rack') ? Math.PI / 2 - 0.04 : 0; room.props.cable.userData.up.visible = !used('cable'); room.props.cable.userData.down.visible = !!used('cable'); room.rubble.forEach((m, i) => { const r = s.rubble[i]; m.visible = !!r; if (r) m.position.copy(at(r[0], r[1])); }); api.live = s.live > 0;
    },
    async play(events, ui) { for (const e of events) { ui.event?.(e); if (e.t === 'cut') api.live = true; if (ACT[e.t]) await ACT[e.t](e, ui, events); } },
    screen(pos, y = 0) { v.copy(pos); v.y += y; v.project(camera); return [((v.x + 1) / 2) * view.w, ((1 - v.y) / 2) * view.h]; },
    pick(px, py) { const r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2((px / view.w) * 2 - 1, 1 - (py / view.h) * 2), camera); const hit = r.ray.intersectPlane(new THREE.Plane(UP, 0), v); if (!hit) return null; const x = Math.round(hit.x + 4); const z = Math.round(hit.z + 3); return x >= 0 && z >= 0 && x < W && z < D ? { x, z } : null; },
  };
  resize();
  return api;
}
