import * as THREE from '../vendor/three.module.min.js';
import { TABLE_HEIGHT, TABLE_WIDTH } from './constants.js';
import { getMovingTargetSegment } from './physics.js';

const HALF_W = TABLE_WIDTH * 0.5; // 320
const HALF_H = TABLE_HEIGHT * 0.5; // 560

const MAX_TRAIL_INSTANCES = 48;
const MAX_PARTICLE_INSTANCES = 64;

export const QUALITY_PROFILES = {
  high: {
    id: 'high',
    label: 'High',
    dprCap: 1.75,
    shadows: true,
    clearcoat: true,
    substeps: 8,
    trailLen: 10,
    particleScale: 1.0,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    dprCap: 1.15,
    shadows: false,
    clearcoat: false,
    substeps: 5,
    trailLen: 6,
    particleScale: 0.7,
  },
  fast: {
    id: 'fast',
    label: 'Fast',
    dprCap: 0.95,
    shadows: false,
    clearcoat: false,
    substeps: 4,
    trailLen: 4,
    particleScale: 0.45,
  },
};

export function isLowPowerDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Silk|Kindle|KF[A-Z0-9]+|Android|Mobile|iPhone|iPad|iPod/i.test(ua)) {
    return true;
  }
  if (
    typeof window !== 'undefined' &&
    navigator.maxTouchPoints > 1 &&
    Math.min(window.screen?.width || 1280, window.screen?.height || 800) <= 920
  ) {
    return true;
  }
  return false;
}

function mergeBakedGeometries(geometries) {
  const nonIndexed = [];
  let totalFloats = 0;

  for (let i = 0; i < geometries.length; i += 1) {
    const src = geometries[i];
    const g = src.index ? src.toNonIndexed() : src;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    if (pos && pos.count > 0) {
      totalFloats += pos.count * 3;
      nonIndexed.push(g);
    }
    if (g !== src) src.dispose();
  }

  const posArr = new Float32Array(totalFloats);
  const normArr = new Float32Array(totalFloats);
  let offset = 0;

  for (let i = 0; i < nonIndexed.length; i += 1) {
    const g = nonIndexed[i];
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    const len = pos.count * 3;
    posArr.set(pos.array.subarray(0, len), offset);
    if (norm) {
      normArr.set(norm.array.subarray(0, len), offset);
    }
    offset += len;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  merged.computeBoundingSphere();
  return merged;
}

const _railUpAxis = new THREE.Vector3(0, 1, 0);
const _railMat4 = new THREE.Matrix4();
const _railPos = new THREE.Vector3();
const _railQuat = new THREE.Quaternion();
const _railScale = new THREE.Vector3(1, 1, 1);

function pushBakedRailGeometries(x1, y1, x2, y2, radius, height, yOffset, outGeos) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.max(1, Math.hypot(dx, dy));
  const cx = toWorldX((x1 + x2) * 0.5);
  const cz = toWorldZ((y1 + y2) * 0.5);
  const ang = Math.atan2(dy, dx);

  _railPos.set(cx, yOffset, cz);
  _railQuat.setFromAxisAngle(_railUpAxis, -ang);
  _railMat4.compose(_railPos, _railQuat, _railScale);

  const baseGeo = new THREE.BoxGeometry(len, height * 0.68, radius * 1.65);
  baseGeo.translate(0, height * 0.34, 0);
  baseGeo.applyMatrix4(_railMat4);

  const topR = radius * 1.04;
  const topCylGeo = new THREE.CylinderGeometry(topR, topR, len, 10);
  topCylGeo.rotateZ(Math.PI / 2);
  topCylGeo.translate(0, height * 0.78, 0);
  topCylGeo.applyMatrix4(_railMat4);

  const capAGeo = new THREE.CylinderGeometry(radius, radius, height * 0.78, 8);
  capAGeo.translate(-len * 0.5, height * 0.39, 0);
  capAGeo.applyMatrix4(_railMat4);

  const capBGeo = new THREE.CylinderGeometry(radius, radius, height * 0.78, 8);
  capBGeo.translate(len * 0.5, height * 0.39, 0);
  capBGeo.applyMatrix4(_railMat4);

  const domeAGeo = new THREE.SphereGeometry(topR, 8, 6);
  domeAGeo.translate(-len * 0.5, height * 0.78, 0);
  domeAGeo.applyMatrix4(_railMat4);

  const domeBGeo = new THREE.SphereGeometry(topR, 8, 6);
  domeBGeo.translate(len * 0.5, height * 0.78, 0);
  domeBGeo.applyMatrix4(_railMat4);

  outGeos.push(baseGeo, topCylGeo, capAGeo, capBGeo, domeAGeo, domeBGeo);
}

function createBallShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.32)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function toWorldX(x) {
  return x - HALF_W;
}
function toWorldZ(y) {
  return y - HALF_H;
}

function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#090d1f');

  const panelGeo = new THREE.PlaneGeometry(10, 18);
  const addLightPanel = (color, intensity, x, y, z, rx = Math.PI / 2) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(panelGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rx;
    envScene.add(mesh);
  };

  addLightPanel('#ffffff', 2.8, 0, 14, 0);
  addLightPanel('#38bdf8', 2.2, -12, 8, -4, Math.PI / 3);
  addLightPanel('#f43f5e', 2.0, 12, 8, 2, Math.PI / 3);
  addLightPanel('#fde047', 1.8, 0, 10, -14, Math.PI / 2.5);

  const rt = pmrem.fromScene(envScene, 0.04);
  panelGeo.dispose();
  pmrem.dispose();
  return rt;
}

function createBackboardTexture(table) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  const { id, theme } = table.machine;

  const sky = ctx.createLinearGradient(0, 0, 0, 320);
  sky.addColorStop(0, '#020617');
  sky.addColorStop(0.6, theme.bgMid);
  sky.addColorStop(1, theme.bgTop);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 320);

  // Stars
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  for (let i = 0; i < 65; i += 1) {
    const sx = (i * 173) % 1024;
    const sy = (i * 59) % 180;
    ctx.beginPath();
    ctx.arc(sx, sy, (i % 3) * 0.7 + 0.8, 0, Math.PI * 2);
    ctx.fill();
  }

  if (id === 'cybergrid') {
    // Glowing synthwave sunset orb
    const sun = ctx.createRadialGradient(512, 165, 10, 512, 165, 120);
    sun.addColorStop(0, 'rgba(232, 121, 249, 0.85)');
    sun.addColorStop(0.55, 'rgba(244, 63, 94, 0.45)');
    sun.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(512, 165, 120, 0, Math.PI * 2);
    ctx.fill();

    // Neon skyscraper silhouettes with lit windows
    const heights = [140, 210, 120, 245, 175, 260, 190, 235, 130, 200, 155];
    heights.forEach((bh, idx) => {
      const bx = 25 + idx * 90;
      ctx.fillStyle = '#090d1f';
      ctx.fillRect(bx, 320 - bh, 72, bh);
      ctx.strokeStyle = idx % 2 === 0 ? '#22d3ee' : '#e879f9';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, 320 - bh, 72, bh);
      ctx.fillStyle = idx % 2 === 0 ? 'rgba(34,211,238,0.65)' : 'rgba(232,121,249,0.65)';
      for (let wy = 320 - bh + 14; wy < 305; wy += 18) {
        ctx.fillRect(bx + 10, wy, 52, 5);
      }
    });
  } else if (id === 'pirate') {
    // Full harvest moon + dark ocean cliffs
    const moon = ctx.createRadialGradient(740, 105, 8, 740, 105, 76);
    moon.addColorStop(0, '#fef08a');
    moon.addColorStop(0.45, 'rgba(245, 158, 11, 0.55)');
    moon.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = moon;
    ctx.beginPath();
    ctx.arc(740, 105, 76, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#041218';
    ctx.beginPath();
    ctx.moveTo(0, 320);
    ctx.lineTo(0, 210);
    ctx.lineTo(180, 150);
    ctx.lineTo(360, 230);
    ctx.lineTo(540, 215);
    ctx.lineTo(740, 165);
    ctx.lineTo(1024, 225);
    ctx.lineTo(1024, 320);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(45, 212, 191, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 280);
    ctx.quadraticCurveTo(512, 250, 1024, 285);
    ctx.stroke();
  } else {
    // Aurora ribbon + snow-capped alpine peaks
    const aurora = ctx.createLinearGradient(120, 30, 900, 160);
    aurora.addColorStop(0, 'rgba(52, 211, 153, 0)');
    aurora.addColorStop(0.35, 'rgba(52, 211, 153, 0.45)');
    aurora.addColorStop(0.65, 'rgba(230, 190, 90, 0.35)');
    aurora.addColorStop(1, 'rgba(52, 211, 153, 0)');
    ctx.fillStyle = aurora;
    ctx.beginPath();
    ctx.moveTo(0, 130);
    ctx.bezierCurveTo(300, 20, 720, 175, 1024, 70);
    ctx.lineTo(1024, 155);
    ctx.bezierCurveTo(700, 220, 310, 95, 0, 185);
    ctx.closePath();
    ctx.fill();

    const peaks = [
      [140, 125, 220],
      [380, 90, 270],
      [660, 105, 260],
      [900, 130, 210],
    ];
    for (const [px, py, baseW] of peaks) {
      ctx.fillStyle = '#091f15';
      ctx.beginPath();
      ctx.moveTo(px - baseW * 0.5, 320);
      ctx.lineTo(px, py);
      ctx.lineTo(px + baseW * 0.5, 320);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
      ctx.beginPath();
      ctx.moveTo(px - baseW * 0.14, py + 52);
      ctx.lineTo(px, py);
      ctx.lineTo(px + baseW * 0.14, py + 52);
      ctx.lineTo(px, py + 40);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Title banner
  ctx.fillStyle = theme.gold;
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.shadowColor = theme.accent;
  ctx.shadowBlur = 18;
  ctx.fillText(table.machine.name.toUpperCase(), 512, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGlowHaloTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  g.addColorStop(0.32, 'rgba(255, 255, 255, 0.48)');
  g.addColorStop(0.68, 'rgba(255, 255, 255, 0.12)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowDisc(glowTex, color, radius, x, z, y = 0.8, opacity = 0.52) {
  const mat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  return { mesh, mat };
}

function createBumperCapTexture(color, valueText = '250') {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');

  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, color);
  g.addColorStop(0.85, '#0f172a');
  g.addColorStop(1, '#ffffff');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#020617';
  ctx.font = '900 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(valueText, 64, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLampLabelTexture(label, color) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');

  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.55, color);
  g.addColorStop(1, '#0f172a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = '#020617';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#020617';
  ctx.font = label.length > 2 ? '900 26px system-ui, sans-serif' : '900 54px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlayfieldTexture(table) {
  const w = 1024;
  const h = Math.round((TABLE_HEIGHT / TABLE_WIDTH) * w); // 1792
  const sx = w / TABLE_WIDTH;
  const sy = h / TABLE_HEIGHT;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const theme = table.machine.theme;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, theme.bgTop);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgBot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle woodgrain planks
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 1.5;
  for (let x = 24; x < w; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 8, h * 0.35, x - 8, h * 0.7, x, h);
    ctx.stroke();
  }
  ctx.restore();

  // Pattern lines
  ctx.save();
  if (theme.pattern === 'grid') {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1.5;
    for (let x = 60; x < w - 80; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 80);
      ctx.lineTo(x, h - 120);
      ctx.stroke();
    }
    for (let y = 120; y < h - 120; y += 64) {
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(w - 90, y);
      ctx.stroke();
    }
  } else if (theme.pattern === 'pine') {
    ctx.strokeStyle = 'rgba(116, 198, 157, 0.16)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i += 1) {
      const cy = 960 + i * 70;
      ctx.beginPath();
      ctx.moveTo(310, cy + 50);
      ctx.lineTo(472, cy);
      ctx.lineTo(634, cy + 50);
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(295 * sx, 725 * sy, 145 * sx, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Central 8-Wedge Mode Wheel Art
  const wheelCx = 295 * sx;
  const wheelCy = 725 * sy;
  const wheelR = 118 * sx;
  ctx.save();
  ctx.translate(wheelCx, wheelCy);
  const wheelGrad = ctx.createRadialGradient(0, 0, 20, 0, 0, wheelR);
  wheelGrad.addColorStop(0, 'rgba(255,255,255,0.08)');
  wheelGrad.addColorStop(0.7, theme.glowA);
  wheelGrad.addColorStop(1, 'rgba(2, 6, 23, 0.85)');
  ctx.fillStyle = wheelGrad;
  ctx.beginPath();
  ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = theme.gold;
  ctx.lineWidth = 4;
  ctx.stroke();

  const wedgeLabels = ['RAMP L', 'RAMP R', 'VAULT', 'SCOOP', 'TOY', 'LANES', 'DISC', 'BANK'];
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.26)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * wheelR, Math.sin(a) * wheelR);
    ctx.stroke();

    const midA = a + Math.PI / 8;
    const lx = Math.cos(midA) * (wheelR * 0.82);
    const ly = Math.sin(midA) * (wheelR * 0.82);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(midA + Math.PI / 2);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(wedgeLabels[i], 0, 0);
    ctx.restore();
  }

  ctx.fillStyle = '#090d1e';
  ctx.beginPath();
  ctx.arc(0, 0, 42 * sx, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 18px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(theme.emblemTitle, 0, -6);
  ctx.fillStyle = theme.gold;
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText('8-WEDGE WHEEL', 0, 14);
  ctx.restore();

  // Radiating shot arrows pointing to ramps & bash toy
  const drawShotArrow = (x, y, ang, label, color) => {
    ctx.save();
    ctx.translate(x * sx, y * sy);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(18, 12);
    ctx.lineTo(0, 2);
    ctx.lineTo(-18, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, x * sx, (y + 28) * sy);
    ctx.restore();
  };

  for (const r of table.ramps) {
    const dx = r.entry.x - 295;
    const dy = r.entry.y - 725;
    const ang = Math.atan2(dy, dx) + Math.PI / 2;
    drawShotArrow(r.entry.x + (r.entry.x < 295 ? 24 : -24), r.entry.y + 82, ang, r.name, r.color);
  }
  if (table.bashToy) {
    drawShotArrow(table.bashToy.x - 24, table.bashToy.y + 62, 0.35, table.bashToy.label, table.bashToy.color);
  }

  // Shooter-lane calibration scale ticks (1-10) for zoomed-in Launch Minigame detail!
  ctx.save();
  const laneCx = table.plunger.x * sx;
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.36)';
  ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
  ctx.font = '800 11px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let tick = 1; tick <= 10; tick += 1) {
    const ty = (770 + tick * 23) * sy;
    const halfSpan = tick % 5 === 0 ? 15 * sx : 9 * sx;
    ctx.lineWidth = tick % 5 === 0 ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(laneCx - halfSpan, ty);
    ctx.lineTo(laneCx + halfSpan, ty);
    ctx.stroke();
    if (tick % 2 === 0) {
      ctx.fillText(String(tick), laneCx - 16 * sx, ty);
    }
  }
  ctx.restore();

  // Inlane / Outlane crisp arcade callouts
  ctx.save();
  ctx.font = '900 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(52, 211, 153, 0.85)';
  ctx.save();
  ctx.translate(32 * sx, 835 * sy);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('KICKBACK', 0, 0);
  ctx.restore();
  ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.save();
  ctx.translate(80 * sx, 835 * sy);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('RETURN', 0, 0);
  ctx.restore();
  ctx.save();
  ctx.translate(510 * sx, 835 * sy);
  ctx.rotate(Math.PI / 2);
  ctx.fillText('RETURN', 0, 0);
  ctx.restore();
  ctx.restore();

  // Painted metal bottom apron wings with instruction cards
  const drawApron = (pts, cx, cy, ang, line1, line2) => {
    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = theme.wallInner;
    ctx.lineWidth = 4;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * sx, y * sy) : ctx.lineTo(x * sx, y * sy)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.translate(cx * sx, cy * sy);
    ctx.rotate(ang);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-66, -26, 132, 52);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.strokeRect(-66, -26, 132, 52);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(line1, 0, -5);
    ctx.fillStyle = '#475569';
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.fillText(line2, 0, 14);
    ctx.restore();
  };

  drawApron(
    [
      [8, 918],
      [185, 1055],
      [232, 1116],
      [8, 1116],
    ],
    96,
    1042,
    0.66,
    'TAP GREEN LAUNCH',
    'LEFT RAMP → 2ND LEVEL'
  );
  drawApron(
    [
      [582, 918],
      [405, 1055],
      [358, 1116],
      [582, 1116],
    ],
    494,
    1042,
    -0.66,
    table.machine.name.toUpperCase(),
    'LIGHT 8 WEDGES → WIZARD'
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeRailMesh(x1, y1, x2, y2, radius, height, material, yOffset = 0) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.max(1, Math.hypot(dx, dy));
  const cx = toWorldX((x1 + x2) * 0.5);
  const cz = toWorldZ((y1 + y2) * 0.5);
  const ang = Math.atan2(dy, dx);

  const grp = new THREE.Group();
  grp.position.set(cx, yOffset, cz);
  grp.rotation.y = -ang;

  // Lower brushed base rail + upper polished round tubular rail with spherical joint caps
  const baseGeo = new THREE.BoxGeometry(len, height * 0.68, radius * 1.65);
  const baseMesh = new THREE.Mesh(baseGeo, material);
  baseMesh.position.y = height * 0.34;
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;

  const topR = radius * 1.04;
  const topCylGeo = new THREE.CylinderGeometry(topR, topR, len, 12);
  topCylGeo.rotateZ(Math.PI / 2);
  const topCyl = new THREE.Mesh(topCylGeo, material);
  topCyl.position.y = height * 0.78;
  topCyl.castShadow = true;

  const capGeo = new THREE.CylinderGeometry(radius, radius, height * 0.78, 10);
  const capA = new THREE.Mesh(capGeo, material);
  capA.position.set(-len * 0.5, height * 0.39, 0);
  const capB = new THREE.Mesh(capGeo, material);
  capB.position.set(len * 0.5, height * 0.39, 0);

  const domeGeo = new THREE.SphereGeometry(topR, 10, 8);
  const domeA = new THREE.Mesh(domeGeo, material);
  domeA.position.set(-len * 0.5, height * 0.78, 0);
  const domeB = new THREE.Mesh(domeGeo, material);
  domeB.position.set(len * 0.5, height * 0.78, 0);

  grp.add(baseMesh, topCyl, capA, capB, domeA, domeB);
  return grp;
}

function makeCapsuleMesh(x1, y1, x2, y2, radius, height, material, yOffset = 0) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const cx = toWorldX((x1 + x2) * 0.5);
  const cz = toWorldZ((y1 + y2) * 0.5);
  const ang = Math.atan2(dy, dx);

  const geo = new THREE.BoxGeometry(len + radius * 1.4, height, radius * 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(cx, height * 0.5 + yOffset, cz);
  mesh.rotation.y = -ang;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeFlipperGroup(def, theme) {
  const group = new THREE.Group();
  group.position.set(toWorldX(def.x), 0, toWorldZ(def.y));

  const shape = new THREE.Shape();
  const r1 = def.baseRadius;
  const r2 = def.tipRadius;
  const L = def.length;
  shape.absarc(0, 0, r1, Math.PI * 0.5, Math.PI * 1.5, false);
  shape.absarc(L, 0, r2, -Math.PI * 0.5, Math.PI * 0.5, false);
  shape.closePath();

  const rubberGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 14,
    bevelEnabled: true,
    bevelThickness: 2,
    bevelSize: 1.2,
    bevelSegments: 2,
  });
  rubberGeo.rotateX(Math.PI / 2);

  const rubberMat = new THREE.MeshStandardMaterial({
    color: theme.flipperAccent,
    emissive: theme.flipperAccent,
    emissiveIntensity: 0.25,
    roughness: 0.45,
    metalness: 0.1,
  });
  const rubberMesh = new THREE.Mesh(rubberGeo, rubberMat);
  rubberMesh.position.y = 16;
  rubberMesh.castShadow = true;

  const coreGeo = new THREE.BoxGeometry(L + r1 * 0.5, 4, r1 * 0.85);
  const coreMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    roughness: 0.25,
    metalness: 0.2,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.set(L * 0.46, 17.5, 0);

  const boltGeo = new THREE.CylinderGeometry(4.5, 4.5, 20, 14);
  const boltMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.15 });
  const boltMesh = new THREE.Mesh(boltGeo, boltMat);
  boltMesh.position.y = 10;

  group.add(rubberMesh, coreMesh, boltMesh);
  return { group, rubberMat };
}

function buildWireformRamp(ramp, wireGeos, group) {
  const centerPts = ramp.path.map((p) => new THREE.Vector3(toWorldX(p.x), (p.z || 0) + 4, toWorldZ(p.y)));
  const curve = new THREE.CatmullRomCurve3(centerPts);
  const samples = curve.getSpacedPoints(40);

  for (const offset of [-11, 11]) {
    const railPts = samples.map((pt, idx) => {
      const next = samples[Math.min(samples.length - 1, idx + 1)];
      const prev = samples[Math.max(0, idx - 1)];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      return new THREE.Vector3(pt.x + (-tz / len) * offset, pt.y + 7, pt.z + (tx / len) * offset);
    });
    const railCurve = new THREE.CatmullRomCurve3(railPts);
    const tubeGeo = new THREE.TubeGeometry(railCurve, 44, 2.2, 7, false);
    wireGeos.push(tubeGeo);
  }

  const ribbonGeo = new THREE.TubeGeometry(curve, 40, 8.5, 6, false);
  ribbonGeo.scale(1, 0.16, 1);
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: ramp.color,
    emissive: ramp.color,
    emissiveIntensity: 0.32,
    transparent: true,
    opacity: 0.35,
    roughness: 0.2,
  });
  group.add(new THREE.Mesh(ribbonGeo, ribbonMat));

  for (const idx of [12, 24, 34]) {
    const pt = samples[idx];
    if (pt && pt.y > 14) {
      const postGeo = new THREE.CylinderGeometry(2.2, 2.6, pt.y, 7);
      postGeo.translate(pt.x, pt.y * 0.5, pt.z);
      wireGeos.push(postGeo);
    }
  }

  if (ramp.entry) {
    const archGeo = new THREE.TorusGeometry(ramp.entry.r * 0.9, 3, 8, 18, Math.PI);
    const archMat = new THREE.MeshStandardMaterial({
      color: ramp.color,
      emissive: ramp.color,
      emissiveIntensity: 1.2,
    });
    const arch = new THREE.Mesh(archGeo, archMat);
    arch.position.set(toWorldX(ramp.entry.x), 8, toWorldZ(ramp.entry.y));
    group.add(arch);
  }
}

function buildLandmarkMesh(landmark) {
  const group = new THREE.Group();
  let beaconPivot = null;
  if (!landmark) return { group, beaconPivot };
  group.position.set(toWorldX(landmark.x), 0, toWorldZ(landmark.y));

  const mainMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.65,
    roughness: 0.28,
  });
  const neonMat = new THREE.MeshStandardMaterial({
    color: landmark.color,
    emissive: landmark.color,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: landmark.accent,
    emissive: landmark.accent,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  if (landmark.type === 'skyscraper') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(46, 62, 34), mainMat);
    base.position.y = 31;
    base.castShadow = true;

    const mid = new THREE.Mesh(new THREE.BoxGeometry(34, 34, 26), mainMat);
    mid.position.y = 76;
    mid.castShadow = true;

    const helipad = new THREE.Mesh(new THREE.TorusGeometry(11, 1.5, 8, 20), neonMat);
    helipad.rotation.x = Math.PI / 2;
    helipad.position.y = 94;

    const spire = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 4, 24, 8), accentMat);
    spire.position.y = 106;

    group.add(base, mid, helipad, spire);
    for (let row = 0; row < 4; row += 1) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(48, 3.5, 36), row % 2 === 0 ? neonMat : accentMat);
      band.position.y = 16 + row * 12;
      group.add(band);
    }
  } else if (landmark.type === 'lighthouse') {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(14, 24, 86, 16), mainMat);
    tower.position.y = 43;
    tower.castShadow = true;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(12, 16, 16), neonMat);
    beacon.position.y = 94;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(16, 18, 16), accentMat);
    roof.position.y = 108;

    // Rotating translucent volumetric spotlight cone
    beaconPivot = new THREE.Group();
    beaconPivot.position.y = 94;
    const beamGeo = new THREE.ConeGeometry(52, 260, 20, 1, true);
    beamGeo.translate(0, -130, 0);
    beamGeo.rotateX(-Math.PI / 2);
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beaconPivot.add(beamMesh);

    group.add(tower, beacon, roof, beaconPivot);
  } else {
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(58, 44, 38),
      new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.7 })
    );
    cabin.position.y = 22;
    cabin.castShadow = true;
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(44, 34, 4),
      new THREE.MeshStandardMaterial({ color: '#14532d', roughness: 0.5 })
    );
    roof.position.y = 60;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    const win = new THREE.Mesh(new THREE.BoxGeometry(34, 15, 40), neonMat);
    win.position.y = 24;
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(10, 28, 10), mainMat);
    chimney.position.set(18, 56, -8);

    // Flanking snow-tipped pine trees
    const pineMat = new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.75 });
    const snowMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.6 });
    for (const sideX of [-42, 42]) {
      const tree = new THREE.Mesh(new THREE.ConeGeometry(13, 38, 8), pineMat);
      tree.position.set(sideX, 19, -4);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(6, 13, 8), snowMat);
      cap.position.set(sideX, 34, -4);
      group.add(tree, cap);
    }

    group.add(cabin, roof, win, chimney);
  }

  return { group, beaconPivot };
}

function buildHelixSpringMesh(length, radius, turns, material) {
  const pts = [];
  const totalPts = turns * 12;
  for (let i = 0; i <= totalPts; i += 1) {
    const t = i / totalPts;
    const angle = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, t * length));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, totalPts, 2.0, 6, false);
  return new THREE.Mesh(geo, material);
}

export class PinballRenderer3D {
  constructor(canvas, initialQuality = 'auto') {
    this.canvas = canvas;
    this.lowPowerHint = isLowPowerDevice();
    this.qualityPref = initialQuality;
    this.qualityProfile = this._resolveProfile(initialQuality);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.lowPowerHint,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.qualityProfile.dprCap));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = this.qualityProfile.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#050814');

    this.envTarget = createStudioEnvironment(this.renderer);
    this.scene.environment = this.envTarget.texture;

    this.camera = new THREE.PerspectiveCamera(42, 1, 10, 4000);
    this.baseCamPos = new THREE.Vector3(0, 960, 840);
    this.baseLookAt = new THREE.Vector3(0, 10, 28);
    this.baseFov = 39;

    this.tableGroup = new THREE.Group();
    this.scene.add(this.tableGroup);

    this.dynamicGroup = new THREE.Group();
    this.scene.add(this.dynamicGroup);

    this.tableKey = null;
    this.tableTextures = [];
    this.dynamicObjects = {};
    this.ballMeshes = new Map();
    this.ballShadowPool = [];
    this.ballShadowTex = createBallShadowTexture();
    this._projVec = new THREE.Vector3();
    this._tmpColor = new THREE.Color();
    this._tmpDummy = new THREE.Object3D();

    // InstancedMesh pools for ball trails and sparks (2 total draw calls instead of 80+)
    this.trailMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(7, 8, 6),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.34, depthWrite: false }),
      MAX_TRAIL_INSTANCES
    );
    this.trailMesh.count = 0;
    this.trailMesh.frustumCulled = false;

    this.particleMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(3.2, 6, 5),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      MAX_PARTICLE_INSTANCES
    );
    this.particleMesh.count = 0;
    this.particleMesh.frustumCulled = false;

    this.dynamicGroup.add(this.trailMesh, this.particleMesh);

    this._setupLights();
    this.resize();
  }

  _resolveProfile(pref) {
    if (pref === 'high' || pref === 'balanced' || pref === 'fast') {
      return QUALITY_PROFILES[pref];
    }
    return this.lowPowerHint ? QUALITY_PROFILES.balanced : QUALITY_PROFILES.high;
  }

  setQualityMode(mode) {
    this.qualityPref = mode;
    const next = this._resolveProfile(mode);
    const prev = this.qualityProfile;
    this.qualityProfile = next;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, next.dprCap));
    this.renderer.shadowMap.enabled = next.shadows;
    if (this.keyLight) {
      this.keyLight.castShadow = next.shadows;
    }

    // Rebuild deck material cleanly only if clearcoat changed
    if (prev.clearcoat !== next.clearcoat && this.dynamicObjects && this.dynamicObjects.deckMesh) {
      const dm = this.dynamicObjects.deckMesh;
      const oldMat = dm.material;
      const mapTex = oldMat.map;
      dm.material = next.clearcoat
        ? new THREE.MeshPhysicalMaterial({
            map: mapTex,
            roughness: 0.26,
            metalness: 0.06,
            clearcoat: 0.88,
            clearcoatRoughness: 0.12,
            envMapIntensity: 0.42,
          })
        : new THREE.MeshStandardMaterial({
            map: mapTex,
            roughness: 0.2,
            metalness: 0.14,
            envMapIntensity: 0.72,
          });
      oldMat.dispose();
    }
    this.resize();
    return next;
  }

  /**
   * Projects playfield coordinates (x, y, z) through the live 3D camera into normalized [0..1]
   * canvas coordinates so crisp HTML score popups track 3D collisions & camera swoops!
   */
  projectToNormalized(x, y, z = 24) {
    this._projVec.set(toWorldX(x), z, toWorldZ(y));
    this._projVec.project(this.camera);
    return {
      u: (this._projVec.x + 1) * 0.5,
      v: (1 - this._projVec.y) * 0.5,
      visible: this._projVec.z >= -1 && this._projVec.z <= 1,
    };
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight('#cbd5e1', '#090d1e', 0.64);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.75);
    keyLight.position.set(-180, 760, 340);
    keyLight.castShadow = this.qualityProfile.shadows;
    keyLight.shadow.mapSize.set(768, 768);
    keyLight.shadow.camera.left = -400;
    keyLight.shadow.camera.right = 400;
    keyLight.shadow.camera.top = 620;
    keyLight.shadow.camera.bottom = -620;
    keyLight.shadow.camera.near = 100;
    keyLight.shadow.camera.far = 1600;
    this.keyLight = keyLight;
    this.scene.add(keyLight);

    this.accentLight = new THREE.PointLight('#38bdf8', 2.4, 900, 1.4);
    this.accentLight.position.set(0, 220, -140);
    this.scene.add(this.accentLight);

    this.bumperFlashLight = new THREE.PointLight('#facc15', 0, 420, 1.6);
    this.bumperFlashLight.position.set(0, 90, -260);
    this.scene.add(this.bumperFlashLight);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(240, rect.width || this.canvas.clientWidth || 480);
    const h = Math.max(320, rect.height || this.canvas.clientHeight || 820);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.qualityProfile.dprCap));
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;

    if (aspect < 0.72) {
      this.baseFov = 43;
      this.baseCamPos.set(0, 1010, 800);
      this.baseLookAt.set(0, 12, 35);
    } else {
      this.baseFov = 39;
      this.baseCamPos.set(0, 960, 840);
      this.baseLookAt.set(0, 10, 28);
    }
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  _trackTex(tex) {
    this.tableTextures.push(tex);
    return tex;
  }

  _buildTableScene(state) {
    const { table } = state;
    const theme = table.machine.theme;

    this._clearGroup(this.tableGroup);
    for (const tex of this.tableTextures) tex.dispose();
    this.tableTextures = [];

    this.accentLight.color.set(theme.accent);

    // 1. Clearcoated (High) or Glossy Standard (Balanced/Fast) Playfield Deck
    const glowTex = this._trackTex(createGlowHaloTexture());
    const playfieldTex = this._trackTex(createPlayfieldTexture(table));
    const deckGeo = new THREE.BoxGeometry(TABLE_WIDTH, 16, TABLE_HEIGHT);
    const deckMat = this.qualityProfile.clearcoat
      ? new THREE.MeshPhysicalMaterial({
          map: playfieldTex,
          roughness: 0.26,
          metalness: 0.06,
          clearcoat: 0.88,
          clearcoatRoughness: 0.12,
          envMapIntensity: 0.42,
        })
      : new THREE.MeshStandardMaterial({
          map: playfieldTex,
          roughness: 0.2,
          metalness: 0.14,
          envMapIntensity: 0.72,
        });
    const deckMesh = new THREE.Mesh(deckGeo, deckMat);
    deckMesh.position.set(0, -8, 0);
    deckMesh.receiveShadow = true;
    this.tableGroup.add(deckMesh);

    // 2. Outer Cabinet Rails, Brushed Lockdown Bar & Illuminated 3D Backboard Art Panel
    const railMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.7 });
    const leftSideGeo = new THREE.BoxGeometry(22, 74, TABLE_HEIGHT + 24);
    leftSideGeo.translate(-HALF_W - 10, 25, 0);
    const rightSideGeo = new THREE.BoxGeometry(22, 74, TABLE_HEIGHT + 24);
    rightSideGeo.translate(HALF_W + 10, 25, 0);
    const backWallGeo = new THREE.BoxGeometry(TABLE_WIDTH + 44, 150, 22);
    backWallGeo.translate(0, 64, -HALF_H - 10);
    this.tableGroup.add(new THREE.Mesh(mergeBakedGeometries([leftSideGeo, rightSideGeo, backWallGeo]), railMat));

    const backboardTex = this._trackTex(createBackboardTexture(table));
    const backboardPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(TABLE_WIDTH + 6, 156),
      new THREE.MeshBasicMaterial({ map: backboardTex })
    );
    backboardPanel.position.set(0, 74, -HALF_H + 2);

    const lockMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.85, roughness: 0.25 });
    const lockdownBar = new THREE.Mesh(new THREE.BoxGeometry(TABLE_WIDTH + 44, 34, 28), lockMat);
    lockdownBar.position.set(0, 14, HALF_H + 6);
    this.tableGroup.add(backboardPanel, lockdownBar);

    // 3. Instanced Side-Rail LED Strips (36 orbs -> 1 single draw call!)
    const sideLedMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(4.8, 8, 8),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      36
    );
    sideLedMesh.frustumCulled = false;
    const ledColor = new THREE.Color();
    let ledInstanceIdx = 0;
    for (let i = 0; i < 18; i += 1) {
      const z = -HALF_H + 45 + (i * (TABLE_HEIGHT - 90)) / 17;
      for (const sideX of [-HALF_W + 2, HALF_W - 2]) {
        this._tmpDummy.position.set(sideX, 42, z);
        this._tmpDummy.scale.setScalar(1);
        this._tmpDummy.updateMatrix();
        sideLedMesh.setMatrixAt(ledInstanceIdx, this._tmpDummy.matrix);
        ledColor.set(i % 2 === 0 ? theme.accent : theme.gold);
        sideLedMesh.setColorAt(ledInstanceIdx, ledColor);
        ledInstanceIdx += 1;
      }
    }
    sideLedMesh.instanceMatrix.needsUpdate = true;
    if (sideLedMesh.instanceColor) sideLedMesh.instanceColor.needsUpdate = true;
    this.tableGroup.add(sideLedMesh);

    // 4. Merged Rounded Chrome Steel Guide Rails (~360 segments -> 1 single draw call!)
    const wallMat = new THREE.MeshStandardMaterial({
      color: theme.wallInner,
      metalness: 0.9,
      roughness: 0.15,
      envMapIntensity: 1.4,
    });
    const wallGeos = [];
    for (const w of table.walls) {
      pushBakedRailGeometries(w.x1, w.y1, w.x2, w.y2, w.r, 22, 0, wallGeos);
    }
    if (wallGeos.length > 0) {
      const mergedWalls = new THREE.Mesh(mergeBakedGeometries(wallGeos), wallMat);
      mergedWalls.castShadow = true;
      mergedWalls.receiveShadow = true;
      this.tableGroup.add(mergedWalls);
    }

    // 5. Merged Rubber Posts & Hex Bolt Caps (~24 meshes -> 2 draw calls!)
    const postMat = new THREE.MeshStandardMaterial({ color: theme.gold, roughness: 0.35, metalness: 0.25 });
    const capMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.15 });
    const postGeos = [];
    const capGeos = [];
    for (const p of table.posts) {
      const pGeo = new THREE.CylinderGeometry(p.r, p.r, 24, 12);
      pGeo.translate(toWorldX(p.x), 12, toWorldZ(p.y));
      postGeos.push(pGeo);

      const cGeo = new THREE.CylinderGeometry(p.r * 0.55, p.r * 0.55, 26, 8);
      cGeo.translate(toWorldX(p.x), 13, toWorldZ(p.y));
      capGeos.push(cGeo);
    }
    if (postGeos.length > 0) {
      const postsMesh = new THREE.Mesh(mergeBakedGeometries(postGeos), postMat);
      postsMesh.castShadow = true;
      this.tableGroup.add(postsMesh);
      this.tableGroup.add(new THREE.Mesh(mergeBakedGeometries(capGeos), capMat));
    }

    // 6. 3D Acrylic Slingshot Plastics
    const slingMats = [];
    const slingDefs = [
      [
        [104, 755],
        [104, 878],
        [176, 915],
      ],
      [
        [486, 755],
        [486, 878],
        [414, 915],
      ],
    ];
    for (const pts of slingDefs) {
      const shape = new THREE.Shape();
      shape.moveTo(toWorldX(pts[0][0]), -toWorldZ(pts[0][1]));
      shape.lineTo(toWorldX(pts[1][0]), -toWorldZ(pts[1][1]));
      shape.lineTo(toWorldX(pts[2][0]), -toWorldZ(pts[2][1]));
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, { depth: 4, bevelEnabled: true, bevelSize: 1, bevelThickness: 1 });
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({
        color: theme.accent,
        emissive: theme.accent,
        emissiveIntensity: 0.3,
        roughness: 0.18,
        transparent: true,
        opacity: 0.84,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 22;
      mesh.castShadow = true;
      this.tableGroup.add(mesh);
      slingMats.push(mat);
    }

    // 7. Elevated Twin-Rail 3D Wireform Ramps + Entry Neon Glow Pools (static tubes batched!)
    const wireMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.95, roughness: 0.09, envMapIntensity: 1.5 });
    const wireGeos = [];
    for (const ramp of table.ramps) {
      buildWireformRamp(ramp, wireGeos, this.tableGroup);
      if (ramp.entry) {
        const g = makeGlowDisc(glowTex, ramp.color, ramp.entry.r * 1.9, toWorldX(ramp.entry.x), toWorldZ(ramp.entry.y), 0.7, 0.46);
        this.tableGroup.add(g.mesh);
      }
    }

    // 8. 2nd-Tier Smoked-Glass Upper Mezzanine Deck + Return Wireform + Rooftop Mini-Bumpers
    const upperBumperObjects = [];
    if (table.upperDeck) {
      const ud = table.upperDeck;
      const { left, right, top, bottom } = ud.bounds;
      const uW = right - left;
      const uH = bottom - top;
      const uCx = toWorldX((left + right) * 0.5);
      const uCz = toWorldZ((top + bottom) * 0.5);

      const glassMat = new THREE.MeshStandardMaterial({
        color: '#0f172a',
        emissive: ud.color,
        emissiveIntensity: 0.12,
        transparent: true,
        opacity: 0.58,
        roughness: 0.15,
        metalness: 0.25,
      });
      const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(uW, 4, uH), glassMat);
      floorMesh.position.set(uCx, ud.z - 2, uCz);
      this.tableGroup.add(floorMesh);

      // Merged neon deck perimeter guardrails
      const trimMat = new THREE.MeshStandardMaterial({
        color: ud.color,
        emissive: ud.color,
        emissiveIntensity: 1.0,
        roughness: 0.2,
      });
      const trimGeos = [];
      pushBakedRailGeometries(left, top, right, top, 2.5, 12, ud.z, trimGeos);
      pushBakedRailGeometries(left, top, left, 214, 2.5, 12, ud.z, trimGeos);
      pushBakedRailGeometries(right, top, right, 214, 2.5, 12, ud.z, trimGeos);
      pushBakedRailGeometries(left, 214, ud.exitHole.x - 14, ud.exitHole.y + 12, 2.5, 12, ud.z, trimGeos);
      pushBakedRailGeometries(right, 214, ud.exitHole.x + 14, ud.exitHole.y + 12, 2.5, 12, ud.z, trimGeos);
      this.tableGroup.add(new THREE.Mesh(mergeBakedGeometries(trimGeos), trimMat));

      // 4 Chrome support columns baked into shared wireform mesh
      for (const [lx, ly] of [
        [left + 4, top + 4],
        [right - 4, top + 4],
        [left + 4, 214],
        [right - 4, 214],
      ]) {
        const legGeo = new THREE.CylinderGeometry(2.6, 3.0, ud.z, 8);
        legGeo.translate(toWorldX(lx), ud.z * 0.5, toWorldZ(ly));
        wireGeos.push(legGeo);
      }

      // Glowing Exit Drop-Chute Ring
      const exitRing = new THREE.Mesh(
        new THREE.TorusGeometry(ud.exitHole.r * 0.9, 3, 10, 22),
        new THREE.MeshStandardMaterial({ color: ud.color, emissive: ud.color, emissiveIntensity: 1.5 })
      );
      exitRing.rotation.x = Math.PI / 2;
      exitRing.position.set(toWorldX(ud.exitHole.x), ud.z + 2, toWorldZ(ud.exitHole.y));
      this.tableGroup.add(exitRing);

      // 2 Rooftop Mini-Bumpers
      for (const ub of ud.bumpers) {
        const grp = new THREE.Group();
        grp.position.set(toWorldX(ub.x), ud.z, toWorldZ(ub.y));
        const capTex = this._trackTex(createBumperCapTexture(ub.color, '1K'));
        const capMatU = new THREE.MeshStandardMaterial({
          map: capTex,
          emissive: ub.color,
          emissiveIntensity: 0.45,
          roughness: 0.2,
        });
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(ub.r, ub.r * 1.05, 14, 18), capMatU);
        cyl.position.y = 7;
        grp.add(cyl);
        this.tableGroup.add(grp);
        upperBumperObjects.push({ grp, capMat: capMatU });
      }

      // Return Wireform descending from Upper Deck Drop-Chute to Left Inlane
      buildWireformRamp(ud.returnRamp, wireGeos, this.tableGroup);
    }

    if (wireGeos.length > 0) {
      const mergedWireMesh = new THREE.Mesh(mergeBakedGeometries(wireGeos), wireMat);
      mergedWireMesh.castShadow = true;
      this.tableGroup.add(mergedWireMesh);
    }

    // 9. Center 3D Landmark Tower (with optional Lighthouse Spotlight!) & Scoop Ring
    const landmarkBuilt = buildLandmarkMesh(table.landmark);
    this.tableGroup.add(landmarkBuilt.group);

    const scoopRing = new THREE.Mesh(
      new THREE.TorusGeometry(table.scoop.r, 3.5, 10, 24),
      new THREE.MeshStandardMaterial({ color: theme.gold, emissive: theme.gold, emissiveIntensity: 0.9 })
    );
    scoopRing.rotation.x = Math.PI / 2;
    scoopRing.position.set(toWorldX(table.scoop.x), 3, toWorldZ(table.scoop.y));
    const scoopGlow = makeGlowDisc(glowTex, theme.gold, table.scoop.r * 2.3, toWorldX(table.scoop.x), toWorldZ(table.scoop.y), 0.7, 0.5);
    this.tableGroup.add(scoopRing, scoopGlow.mesh);

    // 10. 3D Mushroom Pop Bumpers with Chrome Wafer Ring, Starburst Caps & Additive Neon Halos
    const bumperObjects = [];
    for (const b of table.bumpers) {
      const grp = new THREE.Group();
      grp.position.set(toWorldX(b.x), 0, toWorldZ(b.y));

      const halo = makeGlowDisc(glowTex, b.color, b.r * 2.15, toWorldX(b.x), toWorldZ(b.y), 0.75, 0.45);
      this.tableGroup.add(halo.mesh);

      const skirtMat = new THREE.MeshStandardMaterial({
        color: b.color,
        emissive: b.color,
        emissiveIntensity: 0.65,
        roughness: 0.25,
      });
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.95, b.r * 1.06, 12, 20), skirtMat);
      skirt.position.y = 8;

      const wafer = new THREE.Mesh(new THREE.TorusGeometry(b.r * 1.03, 1.7, 8, 22), wireMat);
      wafer.rotation.x = Math.PI / 2;
      wafer.position.y = 14.5;

      const capTex = this._trackTex(createBumperCapTexture(b.color, '250'));
      const capMatB = new THREE.MeshStandardMaterial({
        map: capTex,
        emissive: b.color,
        emissiveIntensity: 0.35,
        roughness: 0.16,
        metalness: 0.25,
      });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.82, b.r * 0.96, 14, 20), capMatB);
      cap.position.y = 22;
      cap.castShadow = true;

      grp.add(skirt, wafer, cap);
      this.tableGroup.add(grp);
      bumperObjects.push({ grp, wafer, skirtMat, capMat: capMatB, haloMat: halo.mat, baseColor: b.color });
    }

    // 11. 3D Destructible Bash Toy Crate / Vault with Hinged Lid & Straps
    let bashToyObj = null;
    if (table.bashToy) {
      const bt = table.bashToy;
      const grp = new THREE.Group();
      grp.position.set(toWorldX(bt.x), 0, toWorldZ(bt.y));

      const bodyMat = new THREE.MeshStandardMaterial({
        color: bt.color,
        metalness: 0.55,
        roughness: 0.35,
      });
      const strapMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.85, roughness: 0.25 });
      const baseBox = new THREE.Mesh(new THREE.BoxGeometry(bt.halfW * 2, 24, bt.halfH * 2), bodyMat);
      baseBox.position.y = 12;
      baseBox.castShadow = true;

      const strap = new THREE.Mesh(new THREE.BoxGeometry(bt.halfW * 2.08, 6, bt.halfH * 2.08), strapMat);
      strap.position.y = 12;

      const coreMat = new THREE.MeshStandardMaterial({
        color: bt.coreColor,
        emissive: bt.coreColor,
        emissiveIntensity: 1.9,
      });
      const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(11, 0), coreMat);
      coreMesh.position.y = 18;

      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 24, -bt.halfH);
      const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(bt.halfW * 2.06, 7, bt.halfH * 2.06), bodyMat);
      lidMesh.position.set(0, 3.5, bt.halfH);
      lidMesh.castShadow = true;
      lidPivot.add(lidMesh);

      grp.add(baseBox, strap, coreMesh, lidPivot);
      this.tableGroup.add(grp);
      bashToyObj = { grp, lidPivot, coreMesh, bodyMat };
    }

    // 12. 3D Spinning Medallion Disc
    let discMesh = null;
    if (table.spinnerDisc) {
      const sd = table.spinnerDisc;
      const discGrp = new THREE.Group();
      discGrp.position.set(toWorldX(sd.x), 2, toWorldZ(sd.y));
      const plate = new THREE.Mesh(
        new THREE.CylinderGeometry(sd.r, sd.r, 4, 28),
        new THREE.MeshStandardMaterial({ color: sd.color, metalness: 0.85, roughness: 0.18 })
      );
      const cross1 = new THREE.Mesh(
        new THREE.BoxGeometry(sd.r * 1.7, 5.5, 5),
        new THREE.MeshStandardMaterial({ color: sd.accent, emissive: sd.accent, emissiveIntensity: 0.75 })
      );
      const cross2 = cross1.clone();
      cross2.rotation.y = Math.PI / 2;
      discGrp.add(plate, cross1, cross2);
      this.tableGroup.add(discGrp);
      discMesh = discGrp;
    }

    // 13. 3D Sculpted Moving Toy (Cyber Interceptor / Ghost Galleon / Alpine Gondola)
    let movingToyGrp = null;
    if (table.movingTarget) {
      const mt = table.movingTarget;
      movingToyGrp = new THREE.Group();
      movingToyGrp.position.set(toWorldX(mt.baseX), 0, toWorldZ(mt.y));
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(mt.halfWidth * 2, 16, 18),
        new THREE.MeshStandardMaterial({
          color: mt.color,
          emissive: mt.color,
          emissiveIntensity: 0.4,
          metalness: 0.55,
          roughness: 0.28,
        })
      );
      hull.position.y = 10;
      hull.castShadow = true;
      movingToyGrp.add(hull);

      if (mt.id === 'ghost-galleon') {
        const sailMat = new THREE.MeshStandardMaterial({ color: '#2dd4bf', emissive: '#2dd4bf', emissiveIntensity: 0.95 });
        const sail1 = new THREE.Mesh(new THREE.ConeGeometry(13, 28, 4), sailMat);
        sail1.position.set(-7, 28, 0);
        const sail2 = new THREE.Mesh(new THREE.ConeGeometry(10, 22, 4), sailMat);
        sail2.position.set(10, 24, 0);
        movingToyGrp.add(sail1, sail2);
      } else if (mt.id === 'interceptor') {
        const cockpit = new THREE.Mesh(
          new THREE.BoxGeometry(22, 8, 12),
          new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.9, roughness: 0.1 })
        );
        cockpit.position.y = 20;
        const headlights = new THREE.Mesh(
          new THREE.BoxGeometry(mt.halfWidth * 1.8, 4, 20),
          new THREE.MeshBasicMaterial({ color: '#22d3ee' })
        );
        headlights.position.y = 11;
        movingToyGrp.add(cockpit, headlights);
      } else {
        // Gondola windows + overhead cable bar
        const win = new THREE.Mesh(
          new THREE.BoxGeometry(mt.halfWidth * 1.6, 8, 19),
          new THREE.MeshBasicMaterial({ color: '#fef08a' })
        );
        win.position.y = 12;
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 175, 8), wireMat);
        cable.rotation.z = Math.PI / 2;
        cable.position.set(toWorldX(mt.baseX), 36, toWorldZ(mt.y));
        this.tableGroup.add(cable);
        const hanger = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 18, 6), wireMat);
        hanger.position.y = 27;
        movingToyGrp.add(win, hanger);
      }
      this.tableGroup.add(movingToyGrp);
    }

    // 14. Drop & Right Targets
    const dropMeshes = table.dropTargets.map((dt) => {
      const m = makeCapsuleMesh(
        dt.x1,
        dt.y1,
        dt.x2,
        dt.y2,
        dt.r,
        20,
        new THREE.MeshStandardMaterial({ color: '#22d3ee', emissive: '#22d3ee', emissiveIntensity: 0.6 })
      );
      this.tableGroup.add(m);
      return m;
    });
    const rightMeshes = table.rightTargets.map((rt) => {
      const m = makeCapsuleMesh(
        rt.x1,
        rt.y1,
        rt.x2,
        rt.y2,
        rt.r,
        20,
        new THREE.MeshStandardMaterial({ color: '#a855f7', emissive: '#a855f7', emissiveIntensity: 0.6 })
      );
      this.tableGroup.add(m);
      return m;
    });

    // 15. Orbit Spinners
    const spinnerMeshes = table.spinners.map((sp) => {
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(38, 16, 4),
        new THREE.MeshStandardMaterial({ color: theme.accent, metalness: 0.85, roughness: 0.18 })
      );
      plate.position.set(toWorldX(sp.cx), 18, toWorldZ(sp.cy));
      this.tableGroup.add(plate);
      return plate;
    });

    // 16. Lettered 3D Lamp Inserts (Rollovers, 8 Mode Wheel Wedges, Saver, Kickback)
    const lampGeo = new THREE.CylinderGeometry(13, 13, 2.5, 18);
    const rolloverLamps = table.rollovers.map((ro) => {
      const lTex = this._trackTex(createLampLabelTexture(ro.label, theme.gold));
      const mat = new THREE.MeshStandardMaterial({
        map: lTex,
        emissive: theme.gold,
        emissiveIntensity: 0.2,
      });
      const m = new THREE.Mesh(lampGeo, mat);
      m.position.set(toWorldX(ro.x), 1, toWorldZ(ro.y));
      this.tableGroup.add(m);
      return mat;
    });

    const wheelLampGeo = new THREE.CylinderGeometry(10, 10, 2.5, 12);
    const wheelLamps = Array.from({ length: 8 }, (_, i) => {
      const ang = (i * Math.PI) / 4 + Math.PI / 8;
      const mat = new THREE.MeshStandardMaterial({ color: theme.accent, emissive: theme.accent, emissiveIntensity: 0.1 });
      const m = new THREE.Mesh(wheelLampGeo, mat);
      m.position.set(toWorldX(295 + Math.cos(ang) * 76), 1.2, toWorldZ(725 + Math.sin(ang) * 76));
      this.tableGroup.add(m);
      return mat;
    });

    const saverTex = this._trackTex(createLampLabelTexture('SAVED', '#34d399'));
    const saverMat = new THREE.MeshStandardMaterial({ map: saverTex, emissive: '#34d399', emissiveIntensity: 0.15 });
    const saverLamp = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 2.5, 20), saverMat);
    saverLamp.position.set(toWorldX(295), 1.2, toWorldZ(1060));
    this.tableGroup.add(saverLamp);

    const kickTex = this._trackTex(createLampLabelTexture('KICK', '#34d399'));
    const kickbackMat = new THREE.MeshStandardMaterial({ map: kickTex, emissive: '#34d399', emissiveIntensity: 0.85 });
    const kickbackLamp = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 2.5, 16), kickbackMat);
    kickbackLamp.position.set(toWorldX(table.kickback.x), 1.2, toWorldZ(table.kickback.y));
    this.tableGroup.add(kickbackLamp);

    // 17. Pop-Up Center Save Post
    const centerPostMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(table.centerPost.r, table.centerPost.r, 24, 16),
      new THREE.MeshStandardMaterial({ color: '#34d399', emissive: '#34d399', emissiveIntensity: 1.0 })
    );
    centerPostMesh.position.set(toWorldX(table.centerPost.x), -14, toWorldZ(table.centerPost.y));
    this.tableGroup.add(centerPostMesh);

    // 18. True 3D Compressing Coiled Plunger Spring + Chrome Rod + Rubber Tip
    const plungerX = toWorldX(table.plunger.x);
    const springRestLen = 58;
    const plungerSpring = buildHelixSpringMesh(springRestLen, 8.5, 7, wireMat);
    plungerSpring.position.set(plungerX, 11, toWorldZ(table.plunger.restY + 6));
    this.tableGroup.add(plungerSpring);

    const plungerRod = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 84, 12), wireMat);
    plungerRod.rotation.x = Math.PI / 2;
    plungerRod.position.set(plungerX, 11, toWorldZ(table.plunger.restY + 46));
    this.tableGroup.add(plungerRod);

    const plungerHead = new THREE.Mesh(
      new THREE.CylinderGeometry(12, 12, 12, 16),
      new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.4 })
    );
    plungerHead.rotation.x = Math.PI / 2;
    plungerHead.position.set(plungerX, 11, toWorldZ(table.plunger.restY));
    this.tableGroup.add(plungerHead);

    // 19. 3D Flippers
    const flipperObjects = table.flippers.map((def) => {
      const f = makeFlipperGroup(def, theme);
      this.tableGroup.add(f.group);
      return f;
    });

    this.dynamicObjects = {
      deckMesh,
      sideLedMesh,
      slingMats,
      bumperObjects,
      upperBumperObjects,
      beaconPivot: landmarkBuilt.beaconPivot,
      bashToyObj,
      discMesh,
      movingToyGrp,
      dropMeshes,
      rightMeshes,
      spinnerMeshes,
      rolloverLamps,
      wheelLamps,
      saverMat,
      kickbackMat,
      centerPostMesh,
      plungerHead,
      plungerRod,
      plungerSpring,
      flipperObjects,
    };
  }

  _syncBallsAndTrails(state, renderAlpha = 1) {
    const activeIds = new Set(state.balls.map((b) => b.id));
    for (const [id, mesh] of this.ballMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.dynamicGroup.remove(mesh);
        this.ballMeshes.delete(id);
      }
    }

    while (this.ballShadowPool.length < state.balls.length) {
      const shMat = new THREE.MeshBasicMaterial({
        map: this.ballShadowTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), shMat);
      sh.rotation.x = -Math.PI / 2;
      this.dynamicGroup.add(sh);
      this.ballShadowPool.push(sh);
    }

    const trailColor = state.launch.celebrationTimer > 0 ? '#fde047' : state.table.machine.theme.accent;
    this._tmpColor.set(trailColor);
    let trailCount = 0;

    for (let bi = 0; bi < state.balls.length; bi += 1) {
      const ball = state.balls[bi];
      let mesh = this.ballMeshes.get(ball.id);
      if (!mesh) {
        const geo = new THREE.SphereGeometry(ball.r, 20, 18);
        const mat = new THREE.MeshStandardMaterial({
          color: '#f8fafc',
          metalness: 0.98,
          roughness: 0.06,
          envMapIntensity: 1.75,
        });
        mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        this.dynamicGroup.add(mesh);
        this.ballMeshes.set(ball.id, mesh);
      }

      // Smooth frame interpolation between fixed physics steps when ball hasn't teleported
      let bx = ball.x;
      let by = ball.y;
      let bz = ball.z || 0;
      if (renderAlpha < 1 && ball.prevX !== undefined) {
        const dx = ball.x - ball.prevX;
        const dy = ball.y - ball.prevY;
        if (dx * dx + dy * dy < 7200) {
          bx = ball.prevX + dx * renderAlpha;
          by = ball.prevY + dy * renderAlpha;
          bz = (ball.prevZ || 0) + (bz - (ball.prevZ || 0)) * renderAlpha;
        }
      }

      const wx = toWorldX(bx);
      const wz = toWorldZ(by);
      mesh.position.set(wx, ball.r + bz, wz);

      // Soft ground contact shadow disc (provides 3D depth even when shadow maps are off)
      const sh = this.ballShadowPool[bi];
      sh.visible = true;
      sh.position.set(wx + 2, 0.85, wz + 3);
      const heightShrink = Math.max(0.5, 1 - bz * 0.006);
      sh.scale.setScalar(heightShrink);
      sh.material.opacity = Math.max(0.22, 0.56 - bz * 0.004);

      for (let i = 0; i < ball.trail.length && trailCount < MAX_TRAIL_INSTANCES; i += 1) {
        const pt = ball.trail[i];
        const frac = (i + 1) / (ball.trail.length + 1);
        this._tmpDummy.position.set(toWorldX(pt.x), 11 + (pt.z || 0), toWorldZ(pt.y));
        this._tmpDummy.scale.setScalar(0.42 + frac * 0.62);
        this._tmpDummy.updateMatrix();
        this.trailMesh.setMatrixAt(trailCount, this._tmpDummy.matrix);
        this.trailMesh.setColorAt(trailCount, this._tmpColor);
        trailCount += 1;
      }
    }

    for (let bi = state.balls.length; bi < this.ballShadowPool.length; bi += 1) {
      this.ballShadowPool[bi].visible = false;
    }

    this.trailMesh.count = trailCount;
    if (trailCount > 0) {
      this.trailMesh.instanceMatrix.needsUpdate = true;
      if (this.trailMesh.instanceColor) this.trailMesh.instanceColor.needsUpdate = true;
    }
  }

  _syncParticles(state) {
    const count = Math.min(state.particles.length, MAX_PARTICLE_INSTANCES);
    for (let i = 0; i < count; i += 1) {
      const p = state.particles[i];
      this._tmpDummy.position.set(toWorldX(p.x), p.z || 10, toWorldZ(p.y));
      this._tmpDummy.scale.setScalar(Math.max(0.2, p.life / p.maxLife));
      this._tmpDummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._tmpDummy.matrix);
      this._tmpColor.set(p.color);
      this.particleMesh.setColorAt(i, this._tmpColor);
    }
    this.particleMesh.count = count;
    if (count > 0) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  render(state, cinemaFrame, renderAlpha = 1) {
    if (this.tableKey !== state.machineId) {
      this.tableKey = state.machineId;
      this._buildTableScene(state);
    }

    const dyn = this.dynamicObjects;
    const { table, elapsed } = state;
    const theme = table.machine.theme;

    // 1. Animated Instanced Side LEDs (36 orbs -> 1 draw call!)
    const celebrating = state.launch && state.launch.celebrationTimer > 0;
    const chaseSpeed = celebrating ? 22 : state.mode.active ? 16 : 6;
    let ledInstanceIdx = 0;
    for (let i = 0; i < 18; i += 1) {
      const wave = Math.sin(elapsed * chaseSpeed - i * 0.6);
      if (celebrating) {
        this._tmpColor.set(wave > 0 ? '#fde047' : '#ffffff');
      } else {
        this._tmpColor.set(wave > -0.15 ? (i % 2 === 0 ? theme.accent : theme.gold) : '#1e293b');
      }
      dyn.sideLedMesh.setColorAt(ledInstanceIdx, this._tmpColor);
      dyn.sideLedMesh.setColorAt(ledInstanceIdx + 1, this._tmpColor);
      ledInstanceIdx += 2;
    }
    if (dyn.sideLedMesh.instanceColor) dyn.sideLedMesh.instanceColor.needsUpdate = true;

    // 2. Rotating Lighthouse Spotlight Cone (Pirate's Cove)
    if (dyn.beaconPivot) {
      dyn.beaconPivot.rotation.y = elapsed * 1.15;
    }

    // 3. Flippers
    for (let i = 0; i < table.flippers.length; i += 1) {
      const fState = state.flipperStates[i];
      const fObj = dyn.flipperObjects[i];
      fObj.group.rotation.y = -fState.angle;
      fObj.rubberMat.emissiveIntensity = fState.active ? 1.1 : 0.25;
    }

    // 4. 3D Compressing Coiled Plunger Spring & Rod
    const pull = state.plunger.pull;
    const plungerY = table.plunger.restY + pull * (table.plunger.maxPullY - table.plunger.restY);
    dyn.plungerHead.position.z = toWorldZ(plungerY);
    dyn.plungerRod.position.z = toWorldZ(plungerY + 46);
    dyn.plungerSpring.position.z = toWorldZ(plungerY + 6);
    dyn.plungerSpring.scale.z = Math.max(0.28, 1 - pull * 0.65);

    // 5. Bumpers + Upper Deck Mini-Bumpers + Flash Light
    let anyFlash = false;
    for (let i = 0; i < dyn.bumperObjects.length; i += 1) {
      const flash = state.flashTimers.bumpers[i] > 0;
      const bObj = dyn.bumperObjects[i];
      bObj.grp.scale.setScalar(flash ? 1.14 : 1.0);
      bObj.wafer.position.y = flash ? 10.5 : 14.5;
      bObj.capMat.emissiveIntensity = flash ? 1.75 : 0.35;
      bObj.skirtMat.emissiveIntensity = flash ? 1.9 : 0.65;
      bObj.haloMat.opacity = flash ? 0.92 : 0.44;
      if (flash) {
        anyFlash = true;
        this.bumperFlashLight.color.set(bObj.baseColor);
        this.bumperFlashLight.position.copy(bObj.grp.position).setY(80);
      }
    }
    for (let i = 0; i < dyn.upperBumperObjects.length; i += 1) {
      const flash = (state.flashTimers.upperBumpers[i] || 0) > 0;
      const uObj = dyn.upperBumperObjects[i];
      uObj.grp.scale.setScalar(flash ? 1.18 : 1.0);
      uObj.capMat.emissiveIntensity = flash ? 1.8 : 0.45;
    }
    this.bumperFlashLight.intensity = anyFlash ? 4.5 : 0;

    // 6. Slingshot Flash
    for (let i = 0; i < 2; i += 1) {
      dyn.slingMats[i].emissiveIntensity = state.flashTimers.slings[i] > 0 ? 1.5 : 0.3;
    }

    // 7. Bash Toy (recoil & hinged lid)
    if (dyn.bashToyObj) {
      const bt = dyn.bashToyObj;
      const isOpen = state.bashToy.openTimer > 0;
      const targetLid = isOpen ? -1.8 : 0;
      bt.lidPivot.rotation.x += (targetLid - bt.lidPivot.rotation.x) * 0.2;
      bt.coreMesh.rotation.y = elapsed * 3.5;
      bt.grp.position.y = state.bashToy.recoil * 6;
    }

    // 8. Spinning Disc & Spinners
    if (dyn.discMesh) {
      dyn.discMesh.rotation.y = state.spinnerDisc.angle;
    }
    for (let i = 0; i < dyn.spinnerMeshes.length; i += 1) {
      dyn.spinnerMeshes[i].rotation.x = state.spinners[i].angle;
    }

    // 9. Moving Toy
    if (dyn.movingToyGrp && table.movingTarget) {
      const seg = getMovingTargetSegment(table.movingTarget, elapsed);
      dyn.movingToyGrp.position.x = toWorldX(seg.cx);
      dyn.movingToyGrp.scale.setScalar(state.flashTimers.movingTarget > 0 ? 1.15 : 1.0);
    }

    // 10. Drop Targets & Right Targets
    for (let i = 0; i < dyn.dropMeshes.length; i += 1) {
      dyn.dropMeshes[i].position.y = state.dropTargetsDown[i] ? -18 : 10;
    }
    for (let i = 0; i < dyn.rightMeshes.length; i += 1) {
      if (table.machine.rightBankIsDrop) {
        dyn.rightMeshes[i].position.y = state.rightTargetsLit[i] ? -18 : 10;
      } else {
        dyn.rightMeshes[i].material.emissiveIntensity = state.rightTargetsLit[i] ? 1.5 : 0.45;
      }
    }

    // 11. Lamps & Pop-Up Center Save Post
    for (let i = 0; i < dyn.rolloverLamps.length; i += 1) {
      const lit = state.starLit[i] || state.flashTimers.rollovers[i] > 0;
      dyn.rolloverLamps[i].emissiveIntensity = lit ? 1.8 : 0.2;
    }
    for (let i = 0; i < 8; i += 1) {
      dyn.wheelLamps[i].emissiveIntensity = state.wheelWedges[i] ? 1.9 : 0.1;
    }
    dyn.saverMat.emissiveIntensity =
      state.ballSaverTimer > 0 && (state.ballSaverTimer > 3 || Math.sin(elapsed * 16) > 0) ? 2.0 : 0.12;
    dyn.kickbackMat.emissiveIntensity = state.kickbackLit ? 1.7 : 0.12;

    const targetPostY = state.centerPostTimer > 0 ? 12 : -16;
    dyn.centerPostMesh.position.y += (targetPostY - dyn.centerPostMesh.position.y) * 0.25;

    // 12. Balls, Trails & Particles (with smooth interpolation alpha)
    this._syncBallsAndTrails(state, renderAlpha);
    this._syncParticles(state);

    // 13. Camera Blending (Playable <-> Launch Zoom <-> Short Micro-Moments <-> Hero Cinematics)
    const shakeX = state.nudge.shakeX * 0.6;
    const shakeZ = state.nudge.shakeY * 0.6;

    if (cinemaFrame && cinemaFrame.active && cinemaFrame.camPos) {
      const b = cinemaFrame.blend;
      this.camera.position.set(
        THREE.MathUtils.lerp(this.baseCamPos.x, cinemaFrame.camPos.x, b) + shakeX,
        THREE.MathUtils.lerp(this.baseCamPos.y, cinemaFrame.camPos.y, b),
        THREE.MathUtils.lerp(this.baseCamPos.z, cinemaFrame.camPos.z, b) + shakeZ
      );
      const lookX = THREE.MathUtils.lerp(this.baseLookAt.x, cinemaFrame.lookAt.x, b);
      const lookY = THREE.MathUtils.lerp(this.baseLookAt.y, cinemaFrame.lookAt.y, b);
      const lookZ = THREE.MathUtils.lerp(this.baseLookAt.z, cinemaFrame.lookAt.z, b);
      this.camera.lookAt(lookX, lookY, lookZ);
      this.camera.fov = this.baseFov + cinemaFrame.fovDelta;
      this.camera.updateProjectionMatrix();
    } else {
      this.camera.position.set(this.baseCamPos.x + shakeX, this.baseCamPos.y, this.baseCamPos.z + shakeZ);
      this.camera.lookAt(this.baseLookAt);
      if (this.camera.fov !== this.baseFov) {
        this.camera.fov = this.baseFov;
        this.camera.updateProjectionMatrix();
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
