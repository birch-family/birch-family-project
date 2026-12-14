// The TV's fight arena: the battle map laid out as a floor in 3D, the scene's picture far behind
// it, the monsters standing on their cells as paper puppets (puppet.js) and the crawlers as big
// 3D coins with their portraits, all on the same grid as the phones' battle map. The fight show
// (fightshow.js) tells it what to act out: a fight's opening, an attack, a hit, a fall. The 3D
// dice (dice3d.js) are drawn over it.
//
// The frame loop runs only while the arena is on screen. In it: no DOM reads, no layout, no
// allocations beyond a few reused vectors. Textures and figures are built when a unit first
// appears, never per frame. Graphics: Auto (steps down when frames drop) or Low/Medium/High
// (gfxauto.js); the fps shows in a corner.

import * as THREE from '../vendor/three.module.min.js';
import { asset } from './ui.js';
import { disposeWebGLRenderer, registerPageCleanup } from '../../shared/page-nav.js';
import { center, isOpen, pathBetween } from './board.js';
import { worldOf, floorSize, frameFight, facing } from './arenalayout.js';
import { monsterLook } from './look.js';
import { buildPuppet, pose } from './puppet.js';
import { createDiceSet } from './dice3d.js';
import { GFX_LEVELS, createGovernor } from './gfxauto.js';
import { CRAWLER_COLORS } from './boardview.js';

const PITCH = 0.62; // radians the camera looks down
const COIN_HOVER = 0.38; // how high a crawler's coin floats over its space
const RING_SEGS = 64; // a coin's health ring, in steps
// a monster's label over its head: its name, then its health bar with the numbers on it
// (narrower than a space, so a row of mobs side by side keeps every label)
const BAR_H = 0.17;
const BAR_W = 0.62;
const BAR_Y = 0.24;
const TAG_H = 0.19;
const TAG_Y = 0.46;
const LABEL_H = 0.44; // the whole label, name and bar, for lifting one clear of another
const FOV = 38;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const easeOut = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 3);
const back = (t) => { const c = 1.7; return t >= 1 ? 1 : 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

// ------------------------------------------------------------------ pictures, loaded once
const images = new Map();
function loadImage(url) {
  if (!url) return Promise.resolve(null);
  if (!images.has(url)) {
    images.set(url, new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    }));
  }
  return images.get(url);
}

function radial(inner, outer, size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(cv);
}
let BLOB = null;
const blob = () => (BLOB ||= radial('rgba(255,255,255,1)', 'rgba(255,255,255,0)'));
let RING = null;
function ring() {
  if (RING) return RING;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 10;
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.stroke();
  RING = new THREE.CanvasTexture(cv);
  return RING;
}

/** A word on a sprite (names, damage numbers): drawn once. */
function textSprite(text, { color = '#fff', size = 64, weight = 800, stroke = '#000', bg = null } = {}) {
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  const font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width + size * 0.8);
  cv.width = w;
  cv.height = Math.ceil(size * 1.5);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (bg) { ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(2, 2, w - 4, cv.height - 4, cv.height / 2); ctx.fill(); }
  ctx.lineWidth = size * 0.16;
  ctx.strokeStyle = stroke;
  ctx.lineJoin = 'round';
  if (stroke) ctx.strokeText(text, w / 2, cv.height / 2);
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, cv.height / 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  sp.renderOrder = 10;
  sp.userData.aspect = w / cv.height;
  return sp;
}

/** A crawler's coin face: their portrait in a ring of their colour. */
function coinFace(img, color, initials) {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.42, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#1b1626';
  ctx.fillRect(0, 0, S, S);
  if (img) {
    const s = Math.max(S / img.width, S / img.height) * 0.86;
    ctx.drawImage(img, S / 2 - (img.width * s) / 2, S / 2 - (img.height * s) / 2, img.width * s, img.height * s);
  } else {
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${S * 0.36}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, S / 2, S / 2);
  }
  ctx.restore();
  // a bevelled rim
  ctx.lineWidth = S * 0.05;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.445, Math.PI * 0.9, Math.PI * 1.6);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.445, Math.PI * 1.9, Math.PI * 2.6);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * @param {HTMLElement} container where the arena's canvas goes (it fills it)
 * @param {{ gfx?: string, onFps?: (fps: number, level: string) => void }} opts
 */
export function createArena(container, { gfx = 'auto', onFps = () => {} } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch { return null; }
  registerPageCleanup(() => { disposeWebGLRenderer(renderer); });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.autoClear = false;
  const canvas = renderer.domElement;
  canvas.className = 'arena-canvas';
  container.append(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#07060a');
  scene.fog = new THREE.Fog('#07060a', 18, 60);
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xd8d0ff, 0x221a14, 1.5));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.2);
  key.position.set(-6, 14, 8);
  scene.add(key);

  // the floor (the battle map), its hex lines, the picture far behind, a pool of light
  const world = new THREE.Group();
  scene.add(world);
  const floorMat = new THREE.MeshLambertMaterial({ color: 0x9a94a6 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), floorMat);
  floor.rotation.x = -Math.PI / 2;
  world.add(floor);
  const gridLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16 }));
  gridLines.position.y = 0.01;
  world.add(gridLines);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: radial('rgba(255,230,190,0.22)', 'rgba(255,230,190,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.02;
  world.add(pool);
  const edge = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: radial('rgba(7,6,10,0)', 'rgba(7,6,10,0.95)'), transparent: true, depthWrite: false }));
  edge.rotation.x = -Math.PI / 2;
  edge.position.y = 0.03;
  world.add(edge);
  const backdropMat = new THREE.MeshBasicMaterial({ color: 0x55505f, side: THREE.BackSide, fog: false });
  const backdrop = new THREE.Mesh(new THREE.CylinderGeometry(55, 55, 34, 48, 1, true, Math.PI * 0.62, Math.PI * 0.76), backdropMat);
  backdrop.position.y = 10;
  backdrop.visible = false;
  scene.add(backdrop);

  // dust drifting in the light
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(160 * 3);
  for (let i = 0; i < 160; i += 1) { dustPos[i * 3] = (Math.random() - 0.5) * 24; dustPos[i * 3 + 1] = Math.random() * 6; dustPos[i * 3 + 2] = (Math.random() - 0.5) * 14; }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ map: blob(), color: 0xffe2b0, size: 0.09, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(dust);

  // the dice land bottom right: the tally has the bottom left and the fighters the top half
  const dice = createDiceSet({ lift: 2.1, x: 0.5 });

  // ------------------------------------------------------------------ units
  /** id → unit */
  const units = new Map();
  let grid = null;
  let mapUrl = '';
  let artUrl = '';
  let base = '';
  let view = null;

  function unitSpot(t) {
    const w = worldOf(grid, t.x, t.y);
    return new THREE.Vector3(w.x, 0, w.z);
  }
  /** A cell as something unitSpot takes. */
  function worldCell(c) {
    return { ...center(grid, c), col: c.col, row: c.row };
  }

  function hpBar(width) {
    const g = new THREE.Group();
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.06, BAR_H + 0.06), new THREE.MeshBasicMaterial({ color: 0x0b0910, transparent: true, opacity: 0.85, depthTest: false }));
    const fg = new THREE.PlaneGeometry(width, BAR_H);
    fg.translate(width / 2, 0, 0);
    const fill = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0x46d160, transparent: true, depthTest: false }));
    fill.position.set(-width / 2, 0, 0.001);
    bg.renderOrder = 8;
    fill.renderOrder = 9;
    g.add(bg, fill);
    return { g, fill };
  }
  /**
   * A crawler's health, as a ring around its coin: it moves with the coin, so it can't drift away
   * from it or pile up over a crowd the way a floating bar does. Built once; health changes only
   * how much of the ring is drawn.
   */
  function hpRing(r) {
    const bg = new THREE.Mesh(new THREE.RingGeometry(r * 1.03, r * 1.34, RING_SEGS), new THREE.MeshBasicMaterial({ color: 0x0b0910, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    // starts at the top (away from the camera) and runs round; drawn after its dark backing
    const fill = new THREE.Mesh(new THREE.RingGeometry(r * 1.07, r * 1.3, RING_SEGS, 1, Math.PI / 2, Math.PI * 2), new THREE.MeshBasicMaterial({ color: 0x46d160, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    bg.renderOrder = 6;
    fill.renderOrder = 7;
    fill.position.z = 0.002;
    const g = new THREE.Group();
    g.add(bg, fill);
    g.rotation.x = -Math.PI / 2;
    return { g, fill };
  }
  const HP_COLOR = new THREE.Color();
  function paintHp(u) {
    const p = Math.max(0, Math.min(1, u.hpShown));
    HP_COLOR.setHSL(0.33 * p, 0.8, 0.5);
    if (u.ring) {
      u.ring.fill.geometry.setDrawRange(0, Math.round(p * RING_SEGS) * 6);
      u.ring.fill.material.color.copy(HP_COLOR);
    }
    if (u.bar) {
      u.bar.fill.scale.x = Math.max(0.0001, p);
      u.bar.fill.material.color.copy(HP_COLOR);
    }
  }
  /** A monster's health in numbers ("7 / 12"), on its bar. Redrawn only when the numbers change. */
  function paintNums(u, nums) {
    if (!u.bar || !nums) return;
    const text = `${nums.hp} / ${nums.max}`;
    if (u.numsText === text) return;
    u.numsText = text;
    if (u.nums) { u.bar.g.remove(u.nums); u.nums.material.map.dispose(); u.nums.material.dispose(); }
    u.nums = textSprite(text, { size: 44, color: '#ffffff', stroke: '#000000' });
    u.nums.scale.set(BAR_H * 1.25 * u.nums.userData.aspect, BAR_H * 1.25, 1);
    u.nums.position.z = 0.003;
    u.bar.g.add(u.nums);
  }

  function makeUnit(t, info) {
    const u = {
      id: t.id, kind: t.kind, name: t.name, boss: !!t.boss, crawlerId: t.crawlerId || null,
      obj: new THREE.Group(), body: new THREE.Group(), puppet: null, coin: null, look: null,
      spot: unitSpot(t), cell: { col: t.col, row: t.row }, path: null, pathLen: 0, from: null, moveT0: 0, moveMs: 0,
      hpShown: info.hpPct ?? 1, hpFrom: 0, hpTo: 0, hpT0: 0, hpMs: 0,
      down: !!t.down, downT0: t.down ? -1e9 : 0, acts: [], seed: Math.random() * 10, face: 1, height: 1,
      appear: 0, ringOn: false,
    };
    u.obj.add(u.body);
    u.body.rotation.order = 'YXZ';
    u.obj.position.copy(u.spot);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blob(), color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    u.obj.add(shadow);
    u.shadow = shadow;
    const turn = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), new THREE.MeshBasicMaterial({ map: ring(), color: 0xffd23f, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    turn.rotation.x = -Math.PI / 2;
    turn.position.y = 0.04;
    u.obj.add(turn);
    u.turn = turn;
    if (t.kind === 'monster') {
      u.look = monsterLook({ name: info.name, description: info.description, look: info.look, size: info.size, boss: t.boss });
      u.look.height = Math.max(1.35, u.look.height);
      u.height = u.look.height * (u.look.body === 'beast' ? 0.85 : 1);
      const build = (img) => {
        if (u.puppet) { u.body.remove(u.puppet.group); u.puppet.dispose(); }
        u.puppet = buildPuppet(u.look, img);
        u.body.add(u.puppet.group);
      };
      build(null);
      if (t.portrait) loadImage(asset(base, t.portrait)).then((img) => { if (img && units.get(u.id) === u) build(img); });
      shadow.scale.set(u.height * 0.7, u.height * 0.35, 1);
      if (t.boss) {
        const aura = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blob(), color: 0xb04dff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
        aura.rotation.x = -Math.PI / 2;
        aura.position.y = 0.03;
        aura.scale.setScalar(u.height * 1.6);
        u.obj.add(aura);
        u.aura = aura;
      }
    } else {
      // a coin lying flat, floating a little above its space, face up (the top of the picture away
      // from the camera, so it reads the right way up)
      const r = 0.36 * (t.scale || 1);
      const geo = new THREE.CylinderGeometry(r, r, 0.08, 56);
      geo.rotateY(Math.PI / 2);
      const color = t.kind === 'crawler' ? CRAWLER_COLORS[(t.color ?? 0) % CRAWLER_COLORS.length] : '#9fe870';
      const rim = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#d4a017'), 0.45), metalness: 0.75, roughness: 0.3, transparent: true });
      const faceMat = new THREE.MeshStandardMaterial({ map: coinFace(null, color, t.label), metalness: 0.2, roughness: 0.5, transparent: true });
      const backMat = new THREE.MeshStandardMaterial({ map: coinFace(null, color, t.label), metalness: 0.4, roughness: 0.4, transparent: true });
      u.coin = new THREE.Mesh(geo, [rim, faceMat, backMat]);
      u.coin.position.y = COIN_HOVER;
      u.body.add(u.coin);
      u.coinR = r;
      u.height = COIN_HOVER + 0.25;
      u.mats = [rim, faceMat, backMat];
      shadow.scale.set(r * 2.2, r * 1.1, 1);
      if (t.portrait) loadImage(asset(base, t.portrait)).then((img) => {
        if (!img || units.get(u.id) !== u) return;
        for (const m of [faceMat, backMat]) { m.map.dispose(); m.map = coinFace(img, color, t.label); m.needsUpdate = true; }
      });
    }
    if (u.coin) {
      // a coin wears its health as a ring, and shows its name only in the spotlight (the cards
      // along the bottom name everyone)
      u.ring = hpRing(u.coinR);
      u.coin.add(u.ring.g);
    } else {
      u.bar = hpBar(t.boss ? BAR_W * 1.6 : BAR_W);
      u.bar.g.position.y = u.height + BAR_Y;
      u.obj.add(u.bar.g);
      paintNums(u, info.nums);
    }
    const tag = textSprite(t.kind === 'crawler' ? t.name.split(/\s+/)[0] : t.name, { size: 44, color: t.boss ? '#e5b3ff' : t.kind === 'monster' ? '#ffd7cf' : '#ffffff' });
    tag.scale.set(TAG_H * tag.userData.aspect, TAG_H, 1);
    tag.position.y = u.height + (u.bar ? TAG_Y : 0.3);
    u.obj.add(tag);
    u.tag = tag;
    paintHp(u);
    world.add(u.obj);
    return u;
  }

  function dropUnit(u) {
    world.remove(u.obj);
    u.puppet?.dispose();
    u.obj.traverse((o) => { if (o.geometry && o !== u.puppet) o.geometry.dispose?.(); });
  }

  /** A monster's health in numbers, from the view ({ hp, max }), or null. */
  function numsOf(t) {
    const m = t.kind === 'monster' && view.encounter?.monsters.find((x) => x.id === t.id);
    return m && Number.isFinite(m.hp) && m.maxHp ? { hp: m.hp, max: m.maxHp } : null;
  }
  /** What each token's health is, from the view (0…1). */
  function hpOf(t) {
    if (t.kind === 'monster') return view.encounter?.monsters.find((m) => m.id === t.id)?.hpPct ?? 1;
    if (t.kind === 'crawler') { const c = view.crawlers.find((x) => x.id === t.crawlerId); return c && c.maxHp ? c.hp / c.maxHp : 1; }
    return 1;
  }

  // ------------------------------------------------------------------ syncing with the game
  let held = false; // the show is mid-moment: positions, health and falls wait for it (or apply())
  function setScene(v) {
    view = v;
    base = v.assetBase || '';
    const g = v.board?.grid;
    const map = v.scene?.map || '';
    if (g && (g !== grid || map !== mapUrl)) {
      grid = g;
      mapUrl = map;
      const { w, d } = floorSize(g);
      floor.scale.set(w, d, 1);
      pool.scale.set(Math.max(w, d) * 0.9, Math.max(w, d) * 0.9, 1);
      edge.scale.set(w * 1.25, d * 1.35, 1);
      buildGridLines();
      loadImage(asset(base, map)).then((img) => {
        if (!img || mapUrl !== map) return;
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        floorMat.map?.dispose();
        floorMat.map = tex;
        floorMat.color.set(0xffffff);
        floorMat.needsUpdate = true;
      });
    }
    const art = v.scene?.image || v.cover || '';
    if (art !== artUrl) {
      artUrl = art;
      backdrop.visible = false;
      loadImage(asset(base, art)).then((img) => {
        if (!img || artUrl !== art) return;
        // a small copy, so it reads soft and far away
        const cv = document.createElement('canvas');
        cv.width = 384;
        cv.height = Math.round((384 * img.height) / img.width);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        backdropMat.map?.dispose();
        backdropMat.map = tex;
        backdropMat.color.set(0x6a6478);
        backdropMat.needsUpdate = true;
        backdrop.visible = true;
      });
    }
  }

  function buildGridLines() {
    const pts = [];
    if (grid.type === 'hex') {
      for (let row = 0; row < grid.rows; row += 1) {
        for (let col = 0; col < grid.cols; col += 1) {
          if (!isOpen(grid, { col, row })) continue; // rock and walls get no hexes, as on the map
          const c = center(grid, { col, row });
          for (let k = 0; k < 6; k += 1) {
            const a1 = (Math.PI / 180) * (60 * k - 30);
            const a2 = (Math.PI / 180) * (60 * (k + 1) - 30);
            const p1 = worldOf(grid, c.x + grid.r * Math.cos(a1), c.y + grid.r * Math.sin(a1));
            const p2 = worldOf(grid, c.x + grid.r * Math.cos(a2), c.y + grid.r * Math.sin(a2));
            pts.push(p1.x, 0, p1.z, p2.x, 0, p2.z);
          }
        }
      }
    } else if (grid.mask) {
      const { w, d } = floorSize(grid);
      for (let row = 0; row < grid.rows; row += 1) {
        for (let col = 0; col < grid.cols; col += 1) {
          if (!isOpen(grid, { col, row })) continue;
          const x0 = col - w / 2;
          const z0 = row - d / 2;
          pts.push(x0, 0, z0, x0 + 1, 0, z0, x0 + 1, 0, z0, x0 + 1, 0, z0 + 1, x0 + 1, 0, z0 + 1, x0, 0, z0 + 1, x0, 0, z0 + 1, x0, 0, z0);
        }
      }
    } else {
      const { w, d } = floorSize(grid);
      for (let x = 0; x <= grid.cols; x += 1) pts.push(x - w / 2, 0, -d / 2, x - w / 2, 0, d / 2);
      for (let z = 0; z <= grid.rows; z += 1) pts.push(-w / 2, 0, z - d / 2, w / 2, 0, z - d / 2);
    }
    gridLines.geometry.dispose();
    gridLines.geometry = new THREE.BufferGeometry();
    gridLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  }

  /**
   * Bring the arena up to date with the game. Units come and go straight away; where they stand,
   * their health and whether they're down change only when `apply` says so (the show plays those
   * as moments) or when nothing is being shown.
   * @param {object} v the view
   * @param {{ apply?: boolean | Set<string> }} o
   */
  function sync(v, { apply = !held } = {}) {
    setScene(v);
    if (!grid) return;
    const now = performance.now();
    const seen = new Set();
    for (const t of v.board?.tokens || []) {
      seen.add(t.id);
      let u = units.get(t.id);
      const info = t.kind === 'monster' ? v.encounter?.monsters.find((m) => m.id === t.id) || { name: t.name } : {};
      if (!u) {
        u = makeUnit(t, { ...info, name: info.name || t.name, look: info.look, size: info.size, hpPct: hpOf(t), nums: numsOf(t) });
        u.appear = now;
        units.set(t.id, u);
      }
      u.latest = { t, hp: hpOf(t), nums: numsOf(t) };
      if (apply === true || (apply instanceof Set && apply.has(t.id))) applyUnit(u, now);
    }
    for (const [id, u] of units) if (!seen.has(id)) { dropUnit(u); units.delete(id); }
    // whose turn it is: a gold ring under each crawler who can still act
    const enc = v.encounter;
    for (const u of units.values()) {
      const c = u.crawlerId && v.crawlers.find((x) => x.id === u.crawlerId);
      u.ringOn = !!(enc && c && (enc.phase === 'act' || enc.phase === 'surprise') && c.actions > 0 && !c.down);
    }
    // everyone faces the other side
    const party = [...units.values()].filter((u) => u.kind !== 'monster').map((u) => u.spot);
    const foes = [...units.values()].filter((u) => u.kind === 'monster').map((u) => u.spot);
    for (const u of units.values()) u.face = facing(u.spot, u.kind === 'monster' ? party : foes);
  }

  function applyUnit(u, now = performance.now()) {
    if (!u.latest) return;
    const { t, hp } = u.latest;
    const to = unitSpot(t);
    if (to.distanceTo(u.spot) > 0.01) {
      // walk the way the rules let it go: over floor, round walls and rock, not over them
      const cells = u.cell ? pathBetween(grid, u.cell, t) : [];
      u.path = [u.obj.position.clone(), ...cells.slice(1, -1).map((c) => unitSpot(worldCell(c))), to];
      u.pathLen = 0;
      for (let i = 1; i < u.path.length; i += 1) u.pathLen += u.path[i].distanceTo(u.path[i - 1]);
      u.from = u.path[0];
      u.spot = to;
      u.moveT0 = now;
      u.moveMs = Math.min(2200, 350 + u.pathLen * 180);
    }
    u.cell = { col: t.col, row: t.row };
    if (Math.abs(hp - u.hpShown) > 0.001 && !u.hpMs) setHp(u, hp, 600);
    paintNums(u, u.latest.nums);
    if (!!t.down !== u.down) { u.down = !!t.down; u.downT0 = u.down ? now : 0; }
  }

  function setHp(u, to, ms, now = performance.now()) {
    u.hpFrom = u.hpShown;
    u.hpTo = to;
    u.hpT0 = now;
    u.hpMs = Math.max(1, ms);
  }

  // ------------------------------------------------------------------ moments the show asks for
  const effects = []; // { t0, ms, update(k), done() }
  function effect(ms, update, done = () => {}, delay = 0) {
    effects.push({ t0: performance.now() + delay, ms, update, done });
  }

  function floatText(u, text, color, { big = false, delay = 0 } = {}) {
    const sp = textSprite(text, { size: big ? 120 : 88, color, weight: 900 });
    const h = big ? 0.95 : 0.7;
    sp.scale.set(h * sp.userData.aspect, h, 1);
    const y0 = u.height + 0.5;
    sp.position.set(u.obj.position.x, y0, u.obj.position.z);
    sp.visible = false;
    world.add(sp);
    effect(1700, (k) => {
      sp.visible = true;
      sp.position.y = y0 + easeOut(k) * 1.2;
      const s = k < 0.15 ? back(k / 0.15) : 1;
      sp.scale.set(h * sp.userData.aspect * s, h * s, 1);
      sp.material.opacity = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    }, () => { world.remove(sp); sp.material.map.dispose(); sp.material.dispose(); }, delay);
  }

  let shakeT0 = 0;
  let shakeAmp = 0;
  function shake(amp = 0.12) { shakeT0 = performance.now(); shakeAmp = amp; }

  /** A burst of light where a blow lands. */
  function flash(at, color = 0xffd23f, size = 1.6) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: blob(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.copy(at);
    world.add(sp);
    effect(450, (k) => { const s = size * (0.4 + k); sp.scale.set(s, s, 1); sp.material.opacity = 1 - k; }, () => { world.remove(sp); sp.material.dispose(); });
  }

  /** Something going off on the floor (a barrel bursting, torches flaring): light on those cells. */
  const BURST = { blast: 0xff7a2f, fire: 0xff4d1f, torch: 0xffc04a, junk: 0xd8d0c0, dust: 0xc8b48a };
  function burst(cells, fx = 'blast') {
    cells.forEach((c, i) => {
      const at = unitSpot(worldCell(c)).setY(0.6);
      effect(1, () => {}, () => flash(at, BURST[fx] || 0xffd23f, fx === 'blast' ? 4.2 : 2.4), i * 90);
    });
    if (fx === 'blast') shake(0.25);
  }

  /** Something flying from one unit to another (an arrow, a spell, a bottle). */
  function projectile(a, b, kind, ms) {
    const color = kind === 'magic' ? 0x8fd0ff : kind === 'blast' ? 0xff8a3c : 0xfff0c0;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: blob(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.scale.setScalar(kind === 'shot' ? 0.45 : 0.8);
    world.add(sp);
    const p0 = a.obj.position.clone().setY(a.height * 0.6);
    const p1 = b.obj.position.clone().setY(b.height * 0.5);
    const arc = kind === 'shot' ? 0.6 : 1.4;
    effect(ms, (k) => {
      sp.position.lerpVectors(p0, p1, k);
      sp.position.y += Math.sin(k * Math.PI) * arc;
    }, () => { world.remove(sp); sp.material.dispose(); });
  }

  /** The line from an attacker to whoever it has picked, glowing on the floor. */
  const aims = new Map();
  function aim(attackerId, targetId) {
    const a = units.get(attackerId);
    const b = units.get(targetId);
    if (!a || !b) return;
    const key = `${attackerId}>${targetId}`;
    if (aims.has(key)) return;
    const p0 = a.spot.clone().setY(0.06);
    const p1 = b.spot.clone().setY(0.06);
    const mid = p0.clone().lerp(p1, 0.5).setY(0.06);
    const side = new THREE.Vector3(p1.z - p0.z, 0, p0.x - p1.x).normalize().multiplyScalar(p0.distanceTo(p1) * 0.18);
    mid.add(side);
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p1);
    const geo = new THREE.TubeGeometry(curve, 32, 0.045, 6, false);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: a.kind === 'monster' ? 0xff3b2f : 0x3be8ff, transparent: true, opacity: 0.85, depthWrite: false }));
    const total = geo.index ? geo.index.count : geo.attributes.position.count;
    geo.setDrawRange(0, 0);
    world.add(mesh);
    aims.set(key, mesh);
    effect(600, (k) => geo.setDrawRange(0, Math.floor(total * easeOut(k))));
  }
  function clearAims() {
    for (const m of aims.values()) { world.remove(m); m.geometry.dispose(); m.material.dispose(); }
    aims.clear();
  }

  /**
   * An attack, acted out: the attacker swings (stepping in for a melee blow) or throws, and the
   * target takes it, dodges or watches it go wide. Returns when the blow lands (ms).
   */
  function attack(attackerId, targetId, { kind = 'slash', outcome = 'hit', amount = 0 } = {}) {
    const a = units.get(attackerId);
    const b = units.get(targetId);
    if (!a || !b) return 0;
    const now = performance.now();
    const melee = kind === 'slash' || kind === 'smash' || kind === 'bite';
    const hitAt = melee ? 620 : 900;
    a.acts.push({ type: 'swing', t0: now, ms: 1300, toward: b.spot.clone(), melee });
    if (!melee) projectile(a, b, kind, 520 + 0 * hitAt);
    setTimeout(() => {
      const at = b.obj.position.clone().setY(b.height * 0.55);
      if (outcome === 'hit') {
        b.acts.push({ type: 'hurt', t0: performance.now(), ms: 700, from: a.spot.clone() });
        flash(at, kind === 'magic' ? 0x8fd0ff : 0xffd23f, 1.4 + Math.min(1.5, amount / 6));
        if (amount >= 6 || b.boss) shake(0.08 + Math.min(0.14, amount / 80));
      } else if (outcome === 'evaded') {
        b.acts.push({ type: 'dodge', t0: performance.now(), ms: 700, from: a.spot.clone() });
      } else {
        flash(at.clone().add(new THREE.Vector3(0.6, 0.3, 0.3)), 0xffffff, 0.8);
      }
    }, melee ? hitAt : 520);
    return hitAt;
  }

  function hurtNumber(id, amount, { heal = false, ms = 900 } = {}) {
    const u = units.get(id);
    if (!u) return;
    floatText(u, heal ? `+${amount}` : `−${amount}`, heal ? '#7dff6a' : '#ff5a4a', { big: amount >= 8 });
    if (u.latest) { setHp(u, u.latest.hp, ms); paintNums(u, u.latest.nums); }
  }

  function fall(id) {
    const u = units.get(id);
    if (!u) return;
    if (u.latest) u.latest.t = { ...u.latest.t, down: true };
    u.down = true;
    u.downT0 = performance.now();
    if (u.kind === 'monster') shake(u.boss ? 0.22 : 0.08);
  }

  /** A unit takes the spot the game has for it now (the show's "moved" moment). */
  function moveNow(id) {
    const u = units.get(id);
    if (u) applyUnit(u);
  }

  // ------------------------------------------------------------------ the camera
  const cam = { x: 0, z: 0, dist: 14, pitch: PITCH, yaw: 0 };
  const want = { x: 0, z: 0, dist: 14, pitch: PITCH, yaw: 0 };
  let focusIds = null;
  let introT0 = 0;
  // The spotlight's beam, from the one acting to the one it's aimed at, with a marker over each
  // (gold over the actor, red over the target), so a crowd reads as "this one, at that one" even
  // from across the room. Built when the spotlight moves (a few times a fight), never per frame.
  const pin = (color) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false }));
    m.rotation.x = Math.PI; // pointing down at the unit
    m.visible = false;
    world.add(m);
    return m;
  };
  const pins = { actor: pin(0xffd23f), target: pin(0xff3b2f) };
  let beam = null;
  function dropBeam() {
    if (!beam) return;
    world.remove(beam);
    beam.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    beam = null;
  }
  function makeBeam(a, b) {
    const p0 = a.spot.clone().setY(0.35);
    const p1 = b.spot.clone().setY(0.35);
    const len = p0.distanceTo(p1);
    if (len < 0.05) return;
    // a low arc over everyone in between, ending in an arrowhead just short of the target
    const end = p1.clone().lerp(p0, Math.min(0.45, 0.6 / len));
    const mid = p0.clone().lerp(end, 0.5).setY(0.35 + Math.min(2.2, 0.35 + len * 0.18));
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, end);
    const geo = new THREE.TubeGeometry(curve, 40, 0.075, 8, false);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff8a3d, transparent: true, opacity: 0.95, depthWrite: false });
    const tube = new THREE.Mesh(geo, mat);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 14), mat.clone());
    head.position.copy(end);
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangent(1).normalize());
    head.visible = false;
    beam = new THREE.Group();
    beam.add(tube, head);
    world.add(beam);
    const total = geo.index ? geo.index.count : geo.attributes.position.count;
    geo.setDrawRange(0, 0);
    const mine = beam;
    effect(500, (k) => { if (beam === mine) { geo.setDrawRange(0, Math.floor(total * easeOut(k))); head.visible = k >= 1; } });
  }

  /** Look at these units for a while (null: everyone). */
  function focus(ids) {
    focusIds = ids && ids.length ? ids : null;
    framedAt = 0;
    dropBeam();
    pins.actor.visible = false;
    pins.target.visible = false;
    if (focusIds && focusIds.length > 1 && units.has(focusIds[0]) && units.has(focusIds[1])) makeBeam(units.get(focusIds[0]), units.get(focusIds[1]));
    // the declared attacks' lines: only the one between the pair in the spotlight stays bright
    for (const [key, m] of aims) {
      const [a, b] = key.split('>');
      m.material.opacity = !focusIds || (focusIds.includes(a) && focusIds.includes(b)) ? 0.85 : 0.08;
    }
  }

  /** The fight's opening: the camera sweeps down from high above and everyone rises up. */
  function intro() {
    introT0 = performance.now();
    for (const u of units.values()) u.appear = introT0 + 500 + Math.random() * 900;
    clearAims();
  }

  const tmp = new THREE.Vector3();
  const DIR = new THREE.Vector3();
  const SIDE = new THREE.Vector3();
  let framedAt = 0;
  function aimCamera(now, dt) {
    if (now - framedAt > 250) { framedAt = now; frameAll(now); declutter(); }
    moveCamera(now, dt);
  }
  // A monster's name and health bar that would overlap another's on screen: the nearer one keeps
  // its place, the one behind lifts one row, and if that still overlaps it hides until it's in the
  // spotlight (the side panel lists every monster's health). Labels never wander off: lifted at
  // most a row, they stay over their own monster. Worked out with the camera framing (4 times a
  // second), with scratch vectors, never per frame.
  const LP = new THREE.Vector3();
  const LQ = new THREE.Vector3();
  const RIGHT = new THREE.Vector3();
  const placed = [];
  function declutter() {
    RIGHT.setFromMatrixColumn(camera.matrixWorld, 0);
    placed.length = 0;
    const items = [];
    for (const u of units.values()) {
      u.tucked = false;
      if (!u.bar || u.down) continue;
      u.obj.getWorldPosition(LP);
      LP.y += u.height + (TAG_Y + BAR_Y) / 2;
      // as wide as the wider of the name and the bar
      const halfW = Math.max(TAG_H * u.tag.userData.aspect, u.bar.g.children[0].geometry.parameters.width) / 2;
      LQ.copy(LP).addScaledVector(RIGHT, halfW).project(camera);
      LP.project(camera);
      const w = Math.abs(LQ.x - LP.x) * 2;
      items.push({ u, x: LP.x, y: LP.y, z: LP.z, w, h: (w / (halfW * 2)) * LABEL_H * camera.aspect, lift: 0 });
    }
    items.sort((a, b) => a.z - b.z);
    const lit = (u) => !!focusIds && focusIds.includes(u.id);
    // the spotlit go first, so they're never the ones tucked away
    items.sort((a, b) => Number(lit(b.u)) - Number(lit(a.u)));
    for (const it of items) {
      const hits = (o) => Math.abs(o.x - it.x) < (o.w + it.w) / 2 && Math.abs(o.y + o.lift * o.h - (it.y + it.lift * it.h)) < (o.h + it.h) / 2;
      if (placed.some(hits)) it.lift = 1;
      if (it.lift && placed.some(hits)) { it.u.tucked = true; it.lift = 0; } else placed.push(it);
      it.u.tag.position.y = it.u.height + TAG_Y + it.lift * LABEL_H;
      it.u.bar.g.position.y = it.u.height + BAR_Y + it.lift * LABEL_H;
    }
  }
  function frameAll(now) {
    const list = [...units.values()].filter((u) => (focusIds ? focusIds.includes(u.id) : !u.down || u.kind !== 'monster'));
    const spots = (list.length ? list : [...units.values()]).map((u) => ({ x: u.spot.x, z: u.spot.z }));
    const tall = Math.max(1.5, ...list.map((u) => u.height));
    // in the spotlight the camera comes in, but not so close that a crowd fills the screen
    const f = frameFight(spots, { aspect: camera.aspect, fov: FOV, tall, min: focusIds ? 8.5 : 7 });
    want.x = f.x;
    want.z = f.z + tall * 0.15;
    want.dist = Math.min(f.dist, 34);
    // the fighters sit in the top half of the screen: the dice and the tally take the bottom
    want.z += want.dist * (focusIds ? 0.22 : 0.12);
    want.pitch = PITCH;
    want.yaw = Math.sin(now / 9000) * 0.07;
  }
  function moveCamera(now, dt) {
    let k = 1 - Math.exp(-dt * (focusIds ? 1.6 : 1.0));
    if (introT0) {
      const t = (now - introT0) / 2800;
      if (t >= 1) introT0 = 0;
      else {
        const e = ease(t);
        cam.x = want.x;
        cam.z = want.z;
        cam.dist = want.dist * (2.4 - 1.4 * e);
        cam.pitch = 1.25 - (1.25 - PITCH) * e;
        cam.yaw = 0.6 * (1 - e);
        k = 0;
      }
    }
    cam.x += (want.x - cam.x) * k;
    cam.z += (want.z - cam.z) * k;
    cam.dist += (want.dist - cam.dist) * k;
    cam.pitch += (want.pitch - cam.pitch) * k;
    cam.yaw += (want.yaw - cam.yaw) * k;
    const sh = shakeAmp ? shakeAmp * Math.max(0, 1 - (now - shakeT0) / 450) : 0;
    camera.position.set(
      cam.x + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist + (sh ? (Math.random() - 0.5) * sh : 0),
      Math.sin(cam.pitch) * cam.dist + (sh ? (Math.random() - 0.5) * sh : 0),
      cam.z + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist,
    );
    tmp.set(cam.x, 0.8, cam.z);
    camera.lookAt(tmp);
  }

  // ------------------------------------------------------------------ the frame loop
  const GREY = new THREE.Color(0.42, 0.42, 0.48);
  const WHITE = new THREE.Color(1, 1, 1);
  const RED = new THREE.Color(2.4, 0.7, 0.6);
  // a moment's spotlight: everyone it isn't about fades back, so a crowd reads as "these two"
  const DIM = new THREE.Color(0.16, 0.16, 0.2);
  const DIM_ALPHA = 0.35; // and see-through, so the pair in front of a crowd stands out
  /** The point `k` (0…1) of the way along a unit's walk. */
  function alongPath(u, k, out) {
    const p = u.path;
    if (!p || p.length < 2 || !u.pathLen) { out.lerpVectors(u.from, u.spot, k); return; }
    let left = k * u.pathLen;
    for (let i = 1; i < p.length; i += 1) {
      const seg = p[i].distanceTo(p[i - 1]);
      if (left <= seg || i === p.length - 1) { out.lerpVectors(p[i - 1], p[i], seg ? Math.min(1, left / seg) : 1); return; }
      left -= seg;
    }
  }
  function animateUnit(u, now, t) {
    const dim = !!focusIds && !focusIds.includes(u.id);
    // walking to a new cell
    let walk = 0;
    if (u.from) {
      const k = (now - u.moveT0) / u.moveMs;
      if (k >= 1) { u.obj.position.copy(u.spot); u.from = null; u.path = null; } else {
        alongPath(u, ease(k), u.obj.position);
        walk = 1;
      }
    }
    // swings, flinches and dodges
    let attackK = 0;
    let hurt = 0;
    tmp.set(0, 0, 0);
    for (let i = u.acts.length - 1; i >= 0; i -= 1) {
      const a = u.acts[i];
      const k = (now - a.t0) / a.ms;
      if (k >= 1) { u.acts.splice(i, 1); continue; }
      if (k < 0) continue;
      if (a.type === 'swing') {
        attackK = k;
        const dir = DIR.copy(a.toward).sub(u.spot).setY(0);
        const len = dir.length();
        if (len > 0.01) {
          dir.multiplyScalar(1 / len);
          const reach = a.melee ? Math.max(0, len - 0.9) * Math.sin(Math.min(1, k * 1.25) * Math.PI) : 0.25 * Math.sin(k * Math.PI);
          tmp.addScaledVector(dir, reach);
        }
      } else if (a.type === 'hurt') {
        hurt = Math.max(hurt, 1 - k);
        const dir = DIR.copy(u.spot).sub(a.from).setY(0).normalize();
        tmp.addScaledVector(dir, 0.35 * Math.sin(k * Math.PI));
      } else if (a.type === 'dodge') {
        const dir = DIR.copy(u.spot).sub(a.from).setY(0).normalize();
        const side = SIDE.set(-dir.z, 0, dir.x);
        tmp.addScaledVector(side, 0.7 * Math.sin(k * Math.PI));
        tmp.y += 0.35 * Math.sin(k * Math.PI);
      }
    }
    u.body.position.copy(tmp);
    // turn to face the camera (and the other side)
    u.body.rotation.y = Math.atan2(camera.position.x - u.obj.position.x, camera.position.z - u.obj.position.z);
    // rising up at the start of the fight
    const rise = u.appear ? Math.min(1, Math.max(0, (now - u.appear) / 700)) : 1;
    if (rise >= 1) u.appear = 0;
    const s = rise < 1 ? back(rise) : 1;
    const downK = u.down ? Math.min(1, (now - u.downT0) / 900) : 0;
    if (u.puppet) {
      pose(u.puppet, t, { attack: attackK, hurt, walk, seed: u.seed, body: u.look.body });
      u.puppet.group.scale.x = u.face * Math.abs(u.puppet.group.scale.y);
      u.body.scale.set(s, s, s);
      u.body.rotation.z = -u.face * downK * 1.35;
      u.body.position.y -= downK * 0.15;
      const tint = hurt > 0.3 ? RED : downK > 0 ? GREY : dim ? DIM : WHITE;
      for (const m of u.puppet.materials) { m.color.copy(tint); m.opacity = dim ? DIM_ALPHA : 1; }
      if (u.look.body === 'flyer' && !u.down) u.body.position.y += 0.6 + Math.sin(t * 2 + u.seed) * 0.12;
    } else if (u.coin) {
      // floats flat over its space; down, it settles onto the floor. An attack spins it where it
      // lies (no tipping), a hit gives it a short wobble.
      const bob = u.down ? 0 : Math.sin(t * 1.6 + u.seed) * 0.04;
      u.coin.position.y = (COIN_HOVER + bob) * (1 - downK) + 0.05 * downK;
      u.coin.rotation.y = attackK ? Math.sin(attackK * Math.PI) * Math.PI : 0;
      u.coin.rotation.x = hurt * 0.3 * Math.sin(t * 30);
      u.body.scale.setScalar(rise < 1 ? s : 1);
      if (rise < 1) u.body.position.y += (1 - easeOut(rise)) * 4;
      const tint = hurt > 0.3 ? RED : downK > 0 ? GREY : dim ? DIM : WHITE;
      for (const m of u.mats) { m.color.copy(tint); m.opacity = dim ? DIM_ALPHA : 1; }
    }
    u.shadow.material.opacity = 0.55 * rise;
    const spot = !!focusIds && focusIds.includes(u.id);
    if (u.ring) u.ring.g.visible = !u.down && rise >= 1 && !dim;
    if (u.bar) {
      u.bar.g.visible = !u.down && rise >= 1 && !dim && !u.tucked;
      u.bar.g.quaternion.copy(camera.quaternion);
    }
    u.tag.visible = rise >= 1 && !dim && (u.bar ? !u.tucked && !u.down : spot);
    if (u.hpMs) {
      const k = (now - u.hpT0) / u.hpMs;
      u.hpShown = k >= 1 ? u.hpTo : u.hpFrom + (u.hpTo - u.hpFrom) * ease(k);
      if (k >= 1) u.hpMs = 0;
      paintHp(u);
    }
    // in the spotlight: the one acting gets a gold ring, the one it's aimed at a red one
    const lit = focusIds && !dim ? (focusIds.length > 1 && focusIds[0] === u.id ? 'actor' : 'target') : null;
    if (lit) {
      // its marker floats over the name tag
      const p = pins[lit];
      p.visible = rise >= 1;
      p.position.set(u.obj.position.x, u.tag.position.y + 0.55 + 0.1 * Math.sin(t * 5), u.obj.position.z);
      u.turn.material.color.set(lit === 'actor' ? 0xffd23f : 0xff3b2f);
      u.turn.material.opacity = 0.75 + 0.25 * Math.sin(t * 6);
      u.turn.scale.setScalar(lit === 'target' ? 1.25 + 0.08 * Math.sin(t * 6) : 1.1);
    } else {
      u.turn.material.color.set(0xffd23f);
      u.turn.scale.setScalar(1);
      u.turn.material.opacity = u.ringOn && !dim ? 0.55 + 0.35 * Math.sin(t * 4) : 0;
    }
    if (u.aura) u.aura.material.opacity = u.down ? 0 : 0.28 + 0.12 * Math.sin(t * 2.2);
  }

  let running = false;
  let raf = 0;
  let last = 0;
  let width = 0;
  let height = 0;
  const gov = createGovernor({ start: 1 });
  let mode = gfx;
  let level = mode === 'auto' ? gov.level : Math.max(0, GFX_LEVELS.findIndex((l) => l.id === mode));
  let fpsT = 0;
  let fpsN = 0;
  let holdFps = 0;

  function applyLevel() {
    const L = GFX_LEVELS[level];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * L.dpr);
    renderer.setSize(width, height, false);
    dust.visible = L.dust > 0;
    dustGeo.setDrawRange(0, L.dust);
    holdFps = 2;
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - (last || now)) / 1000);
    last = now;
    const t = now / 1000;
    aimCamera(now, dt);
    for (const u of units.values()) animateUnit(u, now, t);
    for (let i = effects.length - 1; i >= 0; i -= 1) {
      const e = effects[i];
      const k = (now - e.t0) / e.ms;
      if (k < 0) continue;
      if (k >= 1) { e.update(1); e.done(); effects.splice(i, 1); } else e.update(k);
    }
    dust.rotation.y = t * 0.01;
    dust.position.y = Math.sin(t * 0.2) * 0.2;
    renderer.clear();
    renderer.render(scene, camera);
    if (dice.count) {
      dice.update(now);
      renderer.clearDepth();
      renderer.render(dice.scene, dice.camera);
    }
    // frames per second, and Auto graphics
    fpsT += dt;
    fpsN += 1;
    if (fpsT >= 1) {
      const fps = fpsN / fpsT;
      fpsT = 0;
      fpsN = 0;
      if (holdFps > 0) holdFps -= 1;
      else if (mode === 'auto') {
        const next = gov.feed(fps);
        if (next !== level) { level = next; applyLevel(); }
      }
      onFps(fps, GFX_LEVELS[level].label);
    }
  }

  const ro = new ResizeObserver(() => {
    width = container.clientWidth || 1280;
    height = container.clientHeight || 720;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    dice.setAspect(width / height);
    applyLevel();
  });
  ro.observe(container);

  return {
    canvas,
    dice,
    sync,
    /** Hold positions/health/falls for the show (true) or let them follow the game (false). */
    hold(on) {
      held = on;
      if (!on) for (const u of units.values()) applyUnit(u);
    },
    applyUnit: (id) => { const u = units.get(id); if (u) applyUnit(u); },
    moveNow,
    has: (id) => units.has(id),
    unitName: (id) => units.get(id)?.name || '',
    intro,
    aim,
    clearAims,
    attack,
    hurtNumber,
    fall,
    focus,
    shake,
    burst,
    floatText: (id, text, color, o) => { const u = units.get(id); if (u) floatText(u, text, color, o); },
    start() {
      if (running) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    get running() { return running; },
    setGfx(id) {
      mode = id;
      if (id !== 'auto') level = Math.max(0, GFX_LEVELS.findIndex((l) => l.id === id));
      applyLevel();
    },
    clear() {
      for (const u of units.values()) dropUnit(u);
      units.clear();
      clearAims();
      focus(null);
      dice.clear();
    },
  };
}
