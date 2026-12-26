#!/usr/bin/env node
// Makes the hub's app thumbnails (thumbs/<app>.jpg) in headless Chromium and saves 800×450 JPEGs.
// Pinball and Wizard Mutations are framed from the running game (HUD hidden); Open Roadster is a
// close-up render of the game's own car model; Foam Blitz is a drawn foam dart.
// Run it again when an app's look changes, and add a SHOTS entry when a new app joins the hub.
//
// Usage: node scripts/thumbnails.mjs              (needs Playwright: npm i --no-save playwright)
//        node scripts/thumbnails.mjs pinball      (only apps whose name contains "pinball")
// Not run by CI. Check the pictures before committing them.

import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'thumbs');
const W = 800, H = 450; // 16:9, sharp on a 2× screen up to a 400px-wide card
const VIEW = { width: 960, height: 540 };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };

const hide = (page, selectors) => page.addStyleTag({ content: `${selectors} { display: none !important; }` });

// One entry per app on the hub. `shoot` leaves the page showing the picture and returns a PNG
// (or several, plus how to lay them out).
const SHOTS = [
  {
    name: 'open-roadster',
    async shoot(page) {
      // the game's own Roadster model, up close: three-quarter front view
      await page.goto(url(BLANK));
      await page.evaluate(async () => {
        const THREE = await import('/open-roadster/vendor/three.module.min.js');
        const { buildRoadster } = await import('/open-roadster/src/render.js');
        document.body.style.margin = '0';
        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'display:block;width:100vw;height:100vh';
        document.body.appendChild(canvas);
        const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
        renderer.setPixelRatio(devicePixelRatio);
        renderer.setSize(innerWidth, innerHeight, false);
        renderer.setClearColor(0x000000, 0);
        const scene = new THREE.Scene();
        scene.fog = new THREE.Fog(0xe6f2fc, 12, 70);
        scene.add(new THREE.HemisphereLight(0xffffff, 0x8a96a3, 1.1));
        const key = new THREE.DirectionalLight(0xfff4e0, 2.2);
        key.position.set(-3, 6, 5);
        const rim = new THREE.DirectionalLight(0xcfe6ff, 1.2);
        rim.position.set(5, 3, -5);
        scene.add(key, rim);
        const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: 0xbcc6d0 }));
        ground.rotation.x = -Math.PI / 2;
        scene.add(ground);
        // soft shadow under the car
        const sc = document.createElement('canvas');
        sc.width = sc.height = 128;
        const sg = sc.getContext('2d');
        const grad = sg.createRadialGradient(64, 64, 4, 64, 64, 64);
        grad.addColorStop(0, 'rgba(0,0,0,0.45)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        sg.fillStyle = grad;
        sg.fillRect(0, 0, 128, 128);
        const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
        shadow.rotation.x = -Math.PI / 2;
        shadow.scale.set(2.8, 5.6, 1);
        shadow.position.y = 0.01;
        scene.add(shadow);
        // glossy paint and glass for the close-up (the game uses flat Lambert shading)
        const car = buildRoadster(0xc8141e);
        car.group.traverse((o) => {
          if (!o.isMesh || !o.material.isMeshLambertMaterial) return;
          const dark = o.material.color.getHSL({}).l < 0.15;
          o.material = new THREE.MeshPhongMaterial({ color: o.material.color, shininess: dark ? 90 : 70, specular: dark ? 0x667788 : 0x555555 });
        });
        scene.add(car.group);
        const cam = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.5, 200);
        cam.position.set(-5.4, 1.6, 6.9);
        cam.lookAt(0.2, 0.55, 0.2);
        cam.updateMatrixWorld();
        // sky behind the transparent canvas, its horizon lined up with where the ground fades out
        const dir = new THREE.Vector3();
        cam.getWorldDirection(dir);
        const far = new THREE.Vector3(dir.x, 0, dir.z).normalize().multiplyScalar(150).add(new THREE.Vector3(cam.position.x, 0, cam.position.z)).project(cam);
        const horizon = Math.max(5, Math.min(95, (1 - far.y) * 50));
        document.body.style.background = `linear-gradient(#6fb6f5 0%, #c4e2fd ${horizon - 6}%, #e6f2fc ${horizon}%)`;
        renderer.render(scene, cam);
      });
      return { png: await page.screenshot() };
    },
  },
  {
    name: 'pinball',
    async shoot(page) {
      await page.goto(url('/pinball/'));
      await page.click('#playBtn');
      await page.click('.tut-skip');
      await page.waitForTimeout(2500);
      // the table, without the score display and buttons above it
      return { png: await page.screenshot({ clip: { x: 120, y: 135, width: 720, height: 405 } }) };
    },
  },
  {
    name: 'space-trio',
    async shoot(page) {
      // the three ships under a worm and a saucer, from the running game
      await page.goto(url('/space-trio/'));
      await page.evaluate(() => localStorage.setItem('space-trio', JSON.stringify({ muted: true, gfx: 'sharp' })));
      await page.reload();
      await page.waitForFunction(() => !document.getElementById('goBtn').disabled);
      await page.click('#goBtn');
      await page.waitForFunction(() => window.spaceTrio.game.phase === 'wave');
      await hide(page, '#hud, #sticks, #banner');
      await page.evaluate(async () => {
        const { addWorm } = await import('/space-trio/src/sim.js');
        const s = window.spaceTrio.game;
        s.foes.length = 0;
        addWorm(s, 8, -1, 40);
        s.foes.forEach((f, i) => { f.x = s.w * 0.74 - i * 34; f.y = s.h * 0.27 + Math.sin(i * 0.9) * 16; f.ty = s.h * 0.27; f.look = 1; f.hp = 99; });
        s.spawnT = 99;
        s.ships.forEach((o, i) => { o.x = s.w * (0.3 + i * 0.2); o.y = s.h * (i === 1 ? 0.64 : 0.76); o.human = true; o.idle = 0; o.fire = 0; });
      });
      await page.waitForFunction(() => window.spaceTrio.game.bullets.length >= 6);
      return { png: await page.screenshot() };
    },
  },
  {
    name: 'skeeball',
    async shoot(page) {
      // the bowler at the top of his wind-up, ball in hand
      await page.goto(url('/skeeball/?debug&gfx=sharp'));
      await page.waitForFunction(() => window.__skee?.view);
      await page.click('#playBtn');
      await page.click('#cast button:nth-child(2)');
      await page.click('#rollBtn');
      await hide(page, '.hud, .meter, .hint, .pops');
      await page.evaluate(() => { window.__skee.fast(1.5, false, 1.5); window.__skee.fast(0.85, true, 1.5); });
      return { png: await page.screenshot() };
    },
  },
  {
    name: 'nerf-gun-fight',
    async shoot(page) {
      // one big foam dart in the game's colours (blue foam, orange tip) flying over its grass
      await page.goto(url(BLANK));
      await page.evaluate(() => {
        const W = 1600, H = 900;
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        c.style.cssText = 'display:block;width:100vw;height:100vh';
        document.body.style.margin = '0';
        document.body.appendChild(c);
        const g = c.getContext('2d');
        // grass, with a few darker tufts (fixed pattern, not random, so reruns match)
        const bg = g.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, W * 0.7);
        bg.addColorStop(0, '#4fa646');
        bg.addColorStop(1, '#2f7a2b');
        g.fillStyle = bg;
        g.fillRect(0, 0, W, H);
        g.strokeStyle = 'rgba(20, 70, 20, 0.35)';
        g.lineWidth = 5;
        g.lineCap = 'round';
        for (let i = 0; i < 90; i++) {
          const x = (i * 397) % W, y = (i * 263 + (i % 7) * 41) % H;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x - 6, y - 18); g.moveTo(x + 8, y); g.lineTo(x + 12, y - 16); g.stroke();
        }
        g.translate(W / 2 + 30, H / 2);
        g.rotate(-0.24);
        const R = 82; // dart radius
        const back = -470, joint = 260, nose = 440;
        // motion streaks behind it
        for (const [y, len] of [[-50, 380], [0, 520], [50, 380], [-90, 220], [90, 220]]) {
          const sg = g.createLinearGradient(back - len, 0, back - 20, 0);
          sg.addColorStop(0, 'rgba(255,255,255,0)');
          sg.addColorStop(1, 'rgba(255,255,255,0.75)');
          g.strokeStyle = sg;
          g.lineWidth = 10;
          g.beginPath(); g.moveTo(back - len, y); g.lineTo(back - 30, y); g.stroke();
        }
        const silhouette = () => {
          g.beginPath();
          g.moveTo(back, -R);
          g.lineTo(joint, -R);
          g.bezierCurveTo(nose - 20, -R, nose + 10, -R * 0.6, nose, 0);
          g.bezierCurveTo(nose + 10, R * 0.6, nose - 20, R, joint, R);
          g.lineTo(back, R);
          g.closePath();
        };
        // shadow on the grass
        g.save();
        g.translate(60, 150);
        g.filter = 'blur(22px)';
        g.fillStyle = 'rgba(0, 30, 0, 0.45)';
        silhouette();
        g.fill();
        g.restore();
        // foam body: shaded round across its width
        const body = g.createLinearGradient(0, -R, 0, R);
        body.addColorStop(0, '#9ad6ff');
        body.addColorStop(0.3, '#38bdf8');
        body.addColorStop(0.7, '#0a84f0');
        body.addColorStop(1, '#0758a8');
        g.fillStyle = body;
        g.fillRect(back, -R, joint - back + 2, R * 2);
        // rubber tip
        const tip = g.createLinearGradient(0, -R, 0, R);
        tip.addColorStop(0, '#ffc180');
        tip.addColorStop(0.35, '#ff8a1f');
        tip.addColorStop(1, '#c44800');
        g.fillStyle = tip;
        g.beginPath();
        g.moveTo(joint, -R - 4);
        g.bezierCurveTo(nose - 20, -R - 4, nose + 14, -R * 0.6, nose + 4, 0);
        g.bezierCurveTo(nose + 14, R * 0.6, nose - 20, R + 4, joint, R + 4);
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(80, 30, 0, 0.35)';
        g.fillRect(joint - 3, -R - 4, 8, R * 2 + 8);
        // open foam end at the back
        g.fillStyle = '#0a5fb8';
        g.beginPath(); g.ellipse(back, 0, 26, R, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#06325f';
        g.beginPath(); g.ellipse(back, 0, 11, R * 0.42, 0, 0, Math.PI * 2); g.fill();
        // shine along the top
        g.fillStyle = 'rgba(255, 255, 255, 0.45)';
        g.beginPath(); g.roundRect(back + 50, -R * 0.62, joint - back - 90, 16, 8); g.fill();
        g.fillStyle = 'rgba(255, 255, 255, 0.5)';
        g.beginPath(); g.ellipse(joint + 90, -R * 0.5, 50, 10, -0.15, 0, Math.PI * 2); g.fill();
        // outline, like the game's darts
        g.lineWidth = 6;
        g.strokeStyle = 'rgba(15, 23, 42, 0.55)';
        silhouette();
        g.stroke();
      });
      return { png: await page.screenshot() };
    },
  },
  {
    name: 'wizard-mutations',
    async shoot(page) {
      // pick a hero, take the first mutation, start the first battle: monster vs mutated hero
      await page.goto(url('/wizard-mutations/'));
      await page.click('text=Play as Noodle the Rebel Elf');
      await page.click('.option-card >> nth=0');
      await page.click('[data-action="start-battle"]');
      await page.waitForTimeout(600);
      const monster = await page.locator('.combatant-monster .stage-box svg').screenshot({ omitBackground: true });
      const hero = await page.locator('.combatant-hero .stage-box svg').screenshot({ omitBackground: true });
      const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.stage-box')).backgroundColor);
      return { pair: [monster, hero], bg };
    },
  },
];

function url(p) { return `http://hub.test${p}`; }
const BLANK = '/__blank.html'; // an empty page on the same origin, for drawn thumbnails

async function serve(page) {
  await page.route('http://hub.test/**', async (route) => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p.endsWith('/')) p += 'index.html';
    if (p === BLANK) return route.fulfill({ status: 200, body: '<!DOCTYPE html><title>thumb</title>', contentType: 'text/html' });
    try {
      route.fulfill({ status: 200, body: await readFile(join(root, p)), contentType: MIME[extname(p)] || 'application/octet-stream' });
    } catch {
      route.fulfill({ status: 404, body: 'not found' });
    }
  });
}

// Scale/crop (cover) to W×H and encode as JPEG, using a canvas in the browser.
// `pair` puts two pictures side by side with a "VS" badge.
async function encode(page, shot) {
  const toUrl = (b) => `data:image/png;base64,${b.toString('base64')}`;
  const srcs = shot.pair ? shot.pair.map(toUrl) : [toUrl(shot.png)];
  const data = await page.evaluate(async ({ srcs, bg, W, H }) => {
    const imgs = await Promise.all(srcs.map((s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = s; })));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    const cover = (img, x, y, w, h) => {
      const s = Math.max(w / img.width, h / img.height);
      const sw = w / s, sh = h / s;
      g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
    };
    if (imgs.length === 1) cover(imgs[0], 0, 0, W, H);
    else {
      // the app's own background colour, then each picture filling its half
      g.fillStyle = bg || '#f3ece0';
      g.fillRect(0, 0, W, H);
      const half = W / 2;
      imgs.forEach((img, k) => {
        const s = Math.min((half - 20) / img.width, (H - 20) / img.height);
        const w = img.width * s, h = img.height * s;
        g.drawImage(img, k * half + (half - w) / 2, (H - h) / 2, w, h);
      });
      g.font = '900 64px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 10;
      g.strokeStyle = '#ffffff';
      g.strokeText('VS', W / 2, H / 2);
      g.fillStyle = '#7b2cbf';
      g.fillText('VS', W / 2, H / 2);
    }
    return c.toDataURL('image/jpeg', 0.84).split(',')[1];
  }, { srcs, bg: shot.bg, W, H });
  return Buffer.from(data, 'base64');
}

const filter = process.argv[2];
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
let failed = 0;
for (const s of SHOTS) {
  if (filter && !s.name.includes(filter)) continue;
  const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: 2, colorScheme: 'light' });
  await serve(page);
  try {
    const shot = await s.shoot(page);
    const jpg = await encode(page, shot);
    await writeFile(join(outDir, `${s.name}.jpg`), jpg);
    console.log(`✓ thumbs/${s.name}.jpg  ${(jpg.length / 1024).toFixed(0)} KB`);
  } catch (e) {
    failed += 1;
    console.log(`✗ ${s.name}: ${e.message.split('\n')[0]}`);
  }
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
