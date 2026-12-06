import * as THREE from '../vendor/three.module.min.js';
import { TABLE_HEIGHT, TABLE_WIDTH } from './constants.js';
import { getMovingTargetSegment } from './physics.js';

const HALF_W = TABLE_WIDTH * 0.5; // 320
const HALF_H = TABLE_HEIGHT * 0.5; // 560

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

  // Central 8-Wedge Mode Wheel Art (around 295, 725)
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

  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * wheelR, Math.sin(a) * wheelR);
    ctx.stroke();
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

  // Radiating shot arrows pointing to ramps, scoop, bash toy
  const drawShotArrow = (x, y, ang, label, color) => {
    ctx.save();
    ctx.translate(x * sx, y * sy);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(18, 12);
    ctx.lineTo(0, 2);
    ctx.lineTo(-18, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = '#e2e8f0';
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
    'WIDEBODY 3D PINBALL',
    'RAMPS + CRATE → MULTIBALL'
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

  // Tapered extruded bat shape along +X from 0 to def.length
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

function buildLandmarkMesh(landmark) {
  const group = new THREE.Group();
  if (!landmark) return group;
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

    const spire = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 4, 24, 8), neonMat);
    spire.position.y = 105;

    group.add(base, mid, spire);
    // Glowing window bands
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
    group.add(tower, beacon, roof);
  } else {
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(58, 44, 38), new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.7 }));
    cabin.position.y = 22;
    cabin.castShadow = true;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(42, 34, 4), new THREE.MeshStandardMaterial({ color: '#14532d', roughness: 0.5 }));
    roof.position.y = 60;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    const win = new THREE.Mesh(new THREE.BoxGeometry(32, 14, 40), neonMat);
    win.position.y = 24;
    group.add(cabin, roof, win);
  }

  return group;
}

export class PinballRenderer3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#050814');

    this.envTarget = createStudioEnvironment(this.renderer);
    this.scene.environment = this.envTarget.texture;

    this.camera = new THREE.PerspectiveCamera(42, 1, 10, 4000);
    this.baseCamPos = new THREE.Vector3(0, 960, 820);
    this.baseLookAt = new THREE.Vector3(0, 0, 20);
    this.baseFov = 42;

    this.tableGroup = new THREE.Group();
    this.scene.add(this.tableGroup);

    this.dynamicGroup = new THREE.Group();
    this.scene.add(this.dynamicGroup);

    this.tableKey = null;
    this.playfieldTex = null;
    this.dynamicObjects = {};
    this.ballMeshes = new Map();
    this.particlePool = [];

    this._setupLights();
    this.resize();
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight('#cbd5e1', '#0f172a', 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.9);
    keyLight.position.set(-180, 760, 340);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -400;
    keyLight.shadow.camera.right = 400;
    keyLight.shadow.camera.top = 620;
    keyLight.shadow.camera.bottom = -620;
    keyLight.shadow.camera.near = 100;
    keyLight.shadow.camera.far = 1600;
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
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;

    // Fit full widebody cabinet cleanly for both portrait mobile & widescreen desktop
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

  _buildTableScene(state) {
    const { table } = state;
    const theme = table.machine.theme;

    this._clearGroup(this.tableGroup);
    if (this.playfieldTex) {
      this.playfieldTex.dispose();
      this.playfieldTex = null;
    }

    this.accentLight.color.set(theme.accent);

    // 1. Playfield Deck
    this.playfieldTex = createPlayfieldTexture(table);
    const deckGeo = new THREE.BoxGeometry(TABLE_WIDTH, 16, TABLE_HEIGHT);
    const deckMat = new THREE.MeshStandardMaterial({
      map: this.playfieldTex,
      roughness: 0.24,
      metalness: 0.12,
    });
    const deckMesh = new THREE.Mesh(deckGeo, deckMat);
    deckMesh.position.set(0, -8, 0);
    deckMesh.receiveShadow = true;
    this.tableGroup.add(deckMesh);

    // 2. Outer Wood/Metal Cabinet Rails & Lockdown Bar
    const railMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.7 });
    const leftSide = new THREE.Mesh(new THREE.BoxGeometry(22, 72, TABLE_HEIGHT + 24), railMat);
    leftSide.position.set(-HALF_W - 10, 24, 0);
    const rightSide = new THREE.Mesh(new THREE.BoxGeometry(22, 72, TABLE_HEIGHT + 24), railMat);
    rightSide.position.set(HALF_W + 10, 24, 0);
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(TABLE_WIDTH + 44, 110, 24), railMat);
    backWall.position.set(0, 44, -HALF_H - 8);

    const lockMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.85, roughness: 0.25 });
    const lockdownBar = new THREE.Mesh(new THREE.BoxGeometry(TABLE_WIDTH + 44, 34, 28), lockMat);
    lockdownBar.position.set(0, 14, HALF_H + 6);
    this.tableGroup.add(leftSide, rightSide, backWall, lockdownBar);

    // 3. Animated Side-Rail LED Strips (18 glowing orbs per side)
    const sideLeds = [];
    const ledGeo = new THREE.SphereGeometry(4.5, 10, 10);
    for (let i = 0; i < 18; i += 1) {
      const z = -HALF_H + 45 + (i * (TABLE_HEIGHT - 90)) / 17;
      for (const sideX of [-HALF_W + 2, HALF_W - 2]) {
        const mat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? theme.accent : theme.gold });
        const led = new THREE.Mesh(ledGeo, mat);
        led.position.set(sideX, 40, z);
        this.tableGroup.add(led);
        sideLeds.push({ mesh: led, mat, idx: i });
      }
    }

    // 4. Chrome Steel Walls & One-Way Gate
    const wallMat = new THREE.MeshStandardMaterial({
      color: theme.wallInner,
      metalness: 0.85,
      roughness: 0.2,
    });
    for (const w of table.walls) {
      this.tableGroup.add(makeCapsuleMesh(w.x1, w.y1, w.x2, w.y2, w.r, 22, wallMat));
    }

    // 5. Rubber Posts
    const postMat = new THREE.MeshStandardMaterial({ color: theme.gold, roughness: 0.35, metalness: 0.25 });
    const capMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.15 });
    for (const p of table.posts) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, 24, 14), postMat);
      post.position.set(toWorldX(p.x), 12, toWorldZ(p.y));
      post.castShadow = true;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.55, p.r * 0.55, 26, 8), capMat);
      cap.position.set(toWorldX(p.x), 13, toWorldZ(p.y));
      this.tableGroup.add(post, cap);
    }

    // 6. 3D Acrylic Slingshot Plastics + Rubber Faces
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
        emissiveIntensity: 0.25,
        roughness: 0.2,
        transparent: true,
        opacity: 0.82,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 22;
      mesh.castShadow = true;
      this.tableGroup.add(mesh);
      slingMats.push(mat);
    }

    // 7. Elevated Twin-Rail 3D Wireform Ramps
    const wireMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.95, roughness: 0.1 });
    for (const ramp of table.ramps) {
      const centerPts = ramp.path.map((p) => new THREE.Vector3(toWorldX(p.x), (p.z || 0) + 4, toWorldZ(p.y)));
      const curve = new THREE.CatmullRomCurve3(centerPts);
      const samples = curve.getSpacedPoints(48);

      // Left & Right steel wireform rails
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
        const tubeGeo = new THREE.TubeGeometry(railCurve, 54, 2.2, 8, false);
        const tubeMesh = new THREE.Mesh(tubeGeo, wireMat);
        tubeMesh.castShadow = true;
        this.tableGroup.add(tubeMesh);
      }

      // Translucent glowing ramp floor ribbon
      const ribbonGeo = new THREE.TubeGeometry(curve, 48, 8.5, 6, false);
      ribbonGeo.scale(1, 0.16, 1);
      const ribbonMat = new THREE.MeshStandardMaterial({
        color: ramp.color,
        emissive: ramp.color,
        emissiveIntensity: 0.3,
        transparent: true,
        opacity: 0.35,
        roughness: 0.2,
      });
      const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
      this.tableGroup.add(ribbonMesh);

      // Vertical support stanchions
      for (const idx of [14, 28, 40]) {
        const pt = samples[idx];
        if (pt.y > 14) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, pt.y, 8), wireMat);
          post.position.set(pt.x, pt.y * 0.5, pt.z);
          this.tableGroup.add(post);
        }
      }

      // Glowing Ramp Entry Arch
      const archGeo = new THREE.TorusGeometry(ramp.entry.r * 0.9, 3, 8, 20, Math.PI);
      const archMat = new THREE.MeshStandardMaterial({
        color: ramp.color,
        emissive: ramp.color,
        emissiveIntensity: 1.2,
      });
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.position.set(toWorldX(ramp.entry.x), 8, toWorldZ(ramp.entry.y));
      this.tableGroup.add(arch);
    }

    // 8. Center 3D Landmark Tower & Scoop Ring
    this.tableGroup.add(buildLandmarkMesh(table.landmark));
    const scoopRing = new THREE.Mesh(
      new THREE.TorusGeometry(table.scoop.r, 3.5, 10, 24),
      new THREE.MeshStandardMaterial({ color: theme.gold, emissive: theme.gold, emissiveIntensity: 0.8 })
    );
    scoopRing.rotation.x = Math.PI / 2;
    scoopRing.position.set(toWorldX(table.scoop.x), 3, toWorldZ(table.scoop.y));
    this.tableGroup.add(scoopRing);

    // 9. 3D Mushroom Pop Bumpers
    const bumperObjects = [];
    for (const b of table.bumpers) {
      const grp = new THREE.Group();
      grp.position.set(toWorldX(b.x), 0, toWorldZ(b.y));

      const skirtMat = new THREE.MeshStandardMaterial({
        color: b.color,
        emissive: b.color,
        emissiveIntensity: 0.65,
        roughness: 0.25,
      });
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.95, b.r * 1.05, 12, 20), skirtMat);
      skirt.position.y = 8;

      const capMatB = new THREE.MeshStandardMaterial({
        color: b.color,
        emissive: b.color,
        emissiveIntensity: 0.35,
        roughness: 0.18,
        metalness: 0.35,
      });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.78, b.r * 0.95, 14, 20), capMatB);
      cap.position.y = 22;
      cap.castShadow = true;

      grp.add(skirt, cap);
      this.tableGroup.add(grp);
      bumperObjects.push({ grp, skirtMat, capMat: capMatB, baseColor: b.color });
    }

    // 10. 3D Destructible Bash Toy Crate / Vault with Hinged Lid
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
      const baseBox = new THREE.Mesh(new THREE.BoxGeometry(bt.halfW * 2, 24, bt.halfH * 2), bodyMat);
      baseBox.position.y = 12;
      baseBox.castShadow = true;

      const coreMat = new THREE.MeshStandardMaterial({
        color: bt.coreColor,
        emissive: bt.coreColor,
        emissiveIntensity: 1.8,
      });
      const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(11, 0), coreMat);
      coreMesh.position.y = 18;

      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 24, -bt.halfH);
      const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(bt.halfW * 2.06, 7, bt.halfH * 2.06), bodyMat);
      lidMesh.position.set(0, 3.5, bt.halfH);
      lidMesh.castShadow = true;
      lidPivot.add(lidMesh);

      grp.add(baseBox, coreMesh, lidPivot);
      this.tableGroup.add(grp);
      bashToyObj = { grp, lidPivot, coreMesh, bodyMat };
    }

    // 11. 3D Spinning Medallion Disc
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
        new THREE.MeshStandardMaterial({ color: sd.accent, emissive: sd.accent, emissiveIntensity: 0.7 })
      );
      const cross2 = cross1.clone();
      cross2.rotation.y = Math.PI / 2;
      discGrp.add(plate, cross1, cross2);
      this.tableGroup.add(discGrp);
      discMesh = discGrp;
    }

    // 12. 3D Moving Toy (Interceptor / Ghost Galleon / Gondola)
    let movingToyGrp = null;
    if (table.movingTarget) {
      const mt = table.movingTarget;
      movingToyGrp = new THREE.Group();
      movingToyGrp.position.set(toWorldX(mt.baseX), 0, toWorldZ(mt.y));
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(mt.halfWidth * 2, 18, 16),
        new THREE.MeshStandardMaterial({
          color: mt.color,
          emissive: mt.color,
          emissiveIntensity: 0.45,
          metalness: 0.5,
          roughness: 0.3,
        })
      );
      hull.position.y = 10;
      hull.castShadow = true;
      movingToyGrp.add(hull);

      if (mt.id === 'ghost-galleon') {
        const sail = new THREE.Mesh(
          new THREE.ConeGeometry(14, 28, 4),
          new THREE.MeshStandardMaterial({ color: '#2dd4bf', emissive: '#2dd4bf', emissiveIntensity: 0.9 })
        );
        sail.position.y = 28;
        movingToyGrp.add(sail);
      }
      this.tableGroup.add(movingToyGrp);
    }

    // 13. Drop & Right Target Meshes
    const dropMeshes = table.dropTargets.map((dt) => {
      const m = makeCapsuleMesh(dt.x1, dt.y1, dt.x2, dt.y2, dt.r, 20, new THREE.MeshStandardMaterial({ color: '#22d3ee', emissive: '#22d3ee', emissiveIntensity: 0.6 }));
      this.tableGroup.add(m);
      return m;
    });
    const rightMeshes = table.rightTargets.map((rt) => {
      const m = makeCapsuleMesh(rt.x1, rt.y1, rt.x2, rt.y2, rt.r, 20, new THREE.MeshStandardMaterial({ color: '#a855f7', emissive: '#a855f7', emissiveIntensity: 0.6 }));
      this.tableGroup.add(m);
      return m;
    });

    // 14. Orbit Spinners
    const spinnerMeshes = table.spinners.map((sp) => {
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(38, 16, 4),
        new THREE.MeshStandardMaterial({ color: theme.accent, metalness: 0.8, roughness: 0.2 })
      );
      plate.position.set(toWorldX(sp.cx), 18, toWorldZ(sp.cy));
      this.tableGroup.add(plate);
      return plate;
    });

    // 15. Lamp Inserts (4 Rollovers, 8 Mode Wheel Wedges, Saver, Kickback)
    const lampGeo = new THREE.CylinderGeometry(12, 12, 2.5, 16);
    const rolloverLamps = table.rollovers.map((ro) => {
      const mat = new THREE.MeshStandardMaterial({ color: theme.gold, emissive: theme.gold, emissiveIntensity: 0.15 });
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

    const saverMat = new THREE.MeshStandardMaterial({ color: '#34d399', emissive: '#34d399', emissiveIntensity: 0.15 });
    const saverLamp = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 2.5, 20), saverMat);
    saverLamp.position.set(toWorldX(295), 1.2, toWorldZ(1060));
    this.tableGroup.add(saverLamp);

    const kickbackMat = new THREE.MeshStandardMaterial({ color: '#34d399', emissive: '#34d399', emissiveIntensity: 0.85 });
    const kickbackLamp = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 2.5, 16), kickbackMat);
    kickbackLamp.position.set(toWorldX(table.kickback.x), 1.2, toWorldZ(table.kickback.y));
    this.tableGroup.add(kickbackLamp);

    // 16. Pop-Up Center Save Post
    const centerPostMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(table.centerPost.r, table.centerPost.r, 24, 16),
      new THREE.MeshStandardMaterial({ color: '#34d399', emissive: '#34d399', emissiveIntensity: 1.0 })
    );
    centerPostMesh.position.set(toWorldX(table.centerPost.x), -14, toWorldZ(table.centerPost.y));
    this.tableGroup.add(centerPostMesh);

    // 17. Plunger Assembly
    const plungerHead = new THREE.Mesh(
      new THREE.CylinderGeometry(13, 13, 14, 16),
      new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.4 })
    );
    plungerHead.rotation.x = Math.PI / 2;
    plungerHead.position.set(toWorldX(table.plunger.x), 11, toWorldZ(table.plunger.restY));
    this.tableGroup.add(plungerHead);

    // 18. 3D Flippers
    const flipperObjects = table.flippers.map((def) => {
      const f = makeFlipperGroup(def, theme);
      this.tableGroup.add(f.group);
      return f;
    });

    this.dynamicObjects = {
      sideLeds,
      slingMats,
      bumperObjects,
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
      flipperObjects,
    };
  }

  _syncBalls(state) {
    const activeIds = new Set(state.balls.map((b) => b.id));
    for (const [id, mesh] of this.ballMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.dynamicGroup.remove(mesh);
        this.ballMeshes.delete(id);
      }
    }

    for (const ball of state.balls) {
      let mesh = this.ballMeshes.get(ball.id);
      if (!mesh) {
        const geo = new THREE.SphereGeometry(ball.r, 24, 24);
        const mat = new THREE.MeshStandardMaterial({
          color: '#f8fafc',
          metalness: 0.98,
          roughness: 0.06,
          envMapIntensity: 1.7,
        });
        mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        this.dynamicGroup.add(mesh);
        this.ballMeshes.set(ball.id, mesh);
      }
      mesh.position.set(toWorldX(ball.x), ball.r + (ball.z || 0), toWorldZ(ball.y));
    }
  }

  _syncParticles(state) {
    while (this.particlePool.length < state.particles.length) {
      const geo = new THREE.SphereGeometry(3, 6, 6);
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      const m = new THREE.Mesh(geo, mat);
      this.dynamicGroup.add(m);
      this.particlePool.push(m);
    }
    for (let i = 0; i < this.particlePool.length; i += 1) {
      const m = this.particlePool[i];
      if (i < state.particles.length) {
        const p = state.particles[i];
        m.visible = true;
        m.position.set(toWorldX(p.x), p.z || 10, toWorldZ(p.y));
        m.material.color.set(p.color);
        const s = Math.max(0.2, p.life / p.maxLife);
        m.scale.setScalar(s);
      } else {
        m.visible = false;
      }
    }
  }

  render(state, cinemaFrame) {
    if (this.tableKey !== state.machineId) {
      this.tableKey = state.machineId;
      this._buildTableScene(state);
    }

    const dyn = this.dynamicObjects;
    const { table, elapsed } = state;
    const theme = table.machine.theme;

    // 1. Animated Side LEDs
    const chaseSpeed = state.mode.active ? 16 : 6;
    for (const led of dyn.sideLeds) {
      const on = Math.sin(elapsed * chaseSpeed - led.idx * 0.6) > -0.15;
      led.mat.color.set(on ? (led.idx % 2 === 0 ? theme.accent : theme.gold) : '#1e293b');
    }

    // 2. Flippers
    for (let i = 0; i < table.flippers.length; i += 1) {
      const fState = state.flipperStates[i];
      const fObj = dyn.flipperObjects[i];
      fObj.group.rotation.y = -fState.angle;
      fObj.rubberMat.emissiveIntensity = fState.active ? 1.1 : 0.25;
    }

    // 3. Plunger
    const plungerY = table.plunger.restY + state.plunger.pull * (table.plunger.maxPullY - table.plunger.restY);
    dyn.plungerHead.position.z = toWorldZ(plungerY);

    // 4. Bumpers + Dynamic Flash PointLight
    let anyFlash = false;
    for (let i = 0; i < dyn.bumperObjects.length; i += 1) {
      const flash = state.flashTimers.bumpers[i] > 0;
      const bObj = dyn.bumperObjects[i];
      bObj.grp.scale.setScalar(flash ? 1.14 : 1.0);
      bObj.capMat.emissiveIntensity = flash ? 1.6 : 0.35;
      bObj.skirtMat.emissiveIntensity = flash ? 1.8 : 0.65;
      if (flash) {
        anyFlash = true;
        this.bumperFlashLight.color.set(bObj.baseColor);
        this.bumperFlashLight.position.copy(bObj.grp.position).setY(80);
      }
    }
    this.bumperFlashLight.intensity = anyFlash ? 4.5 : 0;

    // 5. Slingshot Flash
    for (let i = 0; i < 2; i += 1) {
      dyn.slingMats[i].emissiveIntensity = state.flashTimers.slings[i] > 0 ? 1.5 : 0.25;
    }

    // 6. Bash Toy (recoil & hinged lid open!)
    if (dyn.bashToyObj) {
      const bt = dyn.bashToyObj;
      const isOpen = state.bashToy.openTimer > 0;
      const targetLid = isOpen ? -1.8 : 0;
      bt.lidPivot.rotation.x += (targetLid - bt.lidPivot.rotation.x) * 0.2;
      bt.coreMesh.rotation.y = elapsed * 3.5;
      bt.grp.position.y = state.bashToy.recoil * 6;
    }

    // 7. Spinning Disc & Spinners
    if (dyn.discMesh) {
      dyn.discMesh.rotation.y = state.spinnerDisc.angle;
    }
    for (let i = 0; i < dyn.spinnerMeshes.length; i += 1) {
      dyn.spinnerMeshes[i].rotation.x = state.spinners[i].angle;
    }

    // 8. Moving Toy
    if (dyn.movingToyGrp && table.movingTarget) {
      const seg = getMovingTargetSegment(table.movingTarget, elapsed);
      dyn.movingToyGrp.position.x = toWorldX(seg.cx);
      dyn.movingToyGrp.scale.setScalar(state.flashTimers.movingTarget > 0 ? 1.15 : 1.0);
    }

    // 9. Drop Targets & Right Targets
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

    // 10. Lamps & Pop-Up Center Save Post
    for (let i = 0; i < dyn.rolloverLamps.length; i += 1) {
      const lit = state.starLit[i] || state.flashTimers.rollovers[i] > 0;
      dyn.rolloverLamps[i].emissiveIntensity = lit ? 1.8 : 0.15;
    }
    for (let i = 0; i < 8; i += 1) {
      dyn.wheelLamps[i].emissiveIntensity = state.wheelWedges[i] ? 1.9 : 0.1;
    }
    dyn.saverMat.emissiveIntensity =
      state.ballSaverTimer > 0 && (state.ballSaverTimer > 3 || Math.sin(elapsed * 16) > 0) ? 2.0 : 0.1;
    dyn.kickbackMat.emissiveIntensity = state.kickbackLit ? 1.7 : 0.1;

    const targetPostY = state.centerPostTimer > 0 ? 12 : -16;
    dyn.centerPostMesh.position.y += (targetPostY - dyn.centerPostMesh.position.y) * 0.25;

    // 11. Balls & Particles
    this._syncBalls(state);
    this._syncParticles(state);

    // 12. Camera Blending (Playable <-> Smooth 3D Slow-Mo Cinematic) + Nudge Shake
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
