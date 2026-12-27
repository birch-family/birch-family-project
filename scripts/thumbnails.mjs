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
  {
    name: 'puppy-names',
    async shoot(page) {
      // Dedicated Golden Retriever puppy-themed hub banner drawn at 2x resolution
      await page.goto(url(BLANK));
      await page.evaluate(() => {
        const W = 1600, H = 900;
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        c.style.cssText = 'display:block;width:100vw;height:100vh';
        document.body.style.margin = '0';
        document.body.appendChild(c);
        const g = c.getContext('2d');

        // Sunlit warm sky + golden glow
        const sky = g.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#fff7e0');
        sky.addColorStop(0.42, '#fcebc3');
        sky.addColorStop(1, '#dce7bc');
        g.fillStyle = sky;
        g.fillRect(0, 0, W, H);

        const sun = g.createRadialGradient(W * 0.84, H * 0.16, 20, W * 0.84, H * 0.16, 420);
        sun.addColorStop(0, 'rgba(255, 222, 125, 0.85)');
        sun.addColorStop(0.55, 'rgba(255, 228, 152, 0.25)');
        sun.addColorStop(1, 'rgba(255, 228, 152, 0)');
        g.fillStyle = sun;
        g.fillRect(0, 0, W, H);

        // Rolling sunlit meadow hills
        const hills = [
          { y: 470, amp: 52, freq: 1.5, color: '#cfe0a8' },
          { y: 580, amp: 44, freq: 1.25, color: '#bdd48f' },
          { y: 710, amp: 34, freq: 1.4, color: '#acc87b' },
        ];
        hills.forEach((hill, idx) => {
          g.beginPath();
          g.moveTo(0, H);
          for (let s = 0; s <= 20; s += 1) {
            const x = (s / 20) * W;
            const y = hill.y + Math.sin((s / 20) * Math.PI * hill.freq + idx * 1.3) * hill.amp;
            g.lineTo(x, y);
          }
          g.lineTo(W, H);
          g.closePath();
          g.fillStyle = hill.color;
          g.fill();
        });

        // Scattered daisies & buttercups
        for (let i = 0; i < 24; i += 1) {
          const fx = ((i * 211 + 80) % 1480) + 60;
          const fy = 540 + ((i * 137) % 310);
          g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.85)' : 'rgba(255,210,80,0.85)';
          g.beginPath();
          g.arc(fx, fy, i % 2 === 0 ? 10 : 8, 0, Math.PI * 2);
          g.fill();
          if (i % 2 === 0) {
            g.fillStyle = '#eab338';
            g.beginPath();
            g.arc(fx, fy, 4.5, 0, Math.PI * 2);
            g.fill();
          }
        }

        // Cute subtle floating paw prints in upper left
        const drawPaw = (px, py, sc, rot, alpha) => {
          g.save();
          g.translate(px, py);
          g.rotate(rot);
          g.scale(sc, sc);
          g.fillStyle = `rgba(198, 139, 44, ${alpha})`;
          g.beginPath();
          g.ellipse(0, 12, 17, 13, 0, 0, Math.PI * 2);
          g.fill();
          for (const [tx, ty] of [[-18, -8], [-6, -16], [8, -16], [19, -7]]) {
            g.beginPath();
            g.ellipse(tx, ty, 6.5, 8.5, 0, 0, Math.PI * 2);
            g.fill();
          }
          g.restore();
        };
        drawPaw(135, 145, 1.4, -0.3, 0.2);
        drawPaw(245, 240, 1.0, 0.2, 0.16);
        drawPaw(1450, 210, 1.35, 0.25, 0.2);

        // Adorable large hero Golden Retriever puppy sitting center-left!
        const drawHeroPuppy = (cx, cy, sc) => {
          g.save();
          g.translate(cx, cy);
          g.scale(sc, sc);

          // Ground shadow
          g.fillStyle = 'rgba(72, 102, 46, 0.28)';
          g.beginPath();
          g.ellipse(0, 146, 150, 34, 0, 0, Math.PI * 2);
          g.fill();

          // Fluffy wagging tail
          g.save();
          g.translate(-95, 78);
          g.rotate(-0.55);
          g.fillStyle = '#f9e3b4';
          g.strokeStyle = '#8b5c22';
          g.lineWidth = 6;
          g.beginPath();
          g.ellipse(-36, -18, 52, 24, -0.3, 0, Math.PI * 2);
          g.fill();
          g.stroke();
          g.restore();

          // Plump sitting golden body
          g.fillStyle = '#e7b562';
          g.strokeStyle = '#8b5c22';
          g.lineWidth = 6;
          g.beginPath();
          g.ellipse(-8, 62, 92, 84, -0.1, 0, Math.PI * 2);
          g.fill();
          g.stroke();

          // Cream fluffy chest
          g.fillStyle = '#fdf1d4';
          g.beginPath();
          g.ellipse(16, 60, 56, 62, 0.08, 0, Math.PI * 2);
          g.fill();

          // Front paws
          for (const [px, py] of [[-26, 128], [40, 128]]) {
            g.fillStyle = '#e7b562';
            g.strokeStyle = '#8b5c22';
            g.lineWidth = 6;
            g.beginPath();
            g.roundRect(px - 24, 58, 48, 74, 22);
            g.fill();
            g.stroke();
            g.fillStyle = '#fdf1d4';
            g.beginPath();
            g.ellipse(px + 4, py, 29, 17, 0, 0, Math.PI * 2);
            g.fill();
            g.stroke();
          }

          // Coral ribbon collar + golden heart tag
          g.strokeStyle = '#d95f66';
          g.lineWidth = 18;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(-56, -4);
          g.quadraticCurveTo(8, 22, 72, -4);
          g.stroke();
          g.fillStyle = '#f6c851';
          g.strokeStyle = '#8b5c22';
          g.lineWidth = 4.5;
          g.beginPath();
          g.arc(8, 24, 17, 0, Math.PI * 2);
          g.fill();
          g.stroke();

          // Big velvety floppy Golden Retriever ears
          const drawEar = (side) => {
            g.save();
            g.scale(side, 1);
            g.fillStyle = '#c98c3a';
            g.strokeStyle = '#8b5c22';
            g.lineWidth = 6;
            g.beginPath();
            g.moveTo(64, -124);
            g.bezierCurveTo(138, -108, 152, 8, 96, 26);
            g.bezierCurveTo(58, 34, 48, -28, 56, -98);
            g.closePath();
            g.fill();
            g.stroke();
            g.restore();
          };
          drawEar(-1);
          drawEar(1);

          // Big round puppy head
          const headGrad = g.createLinearGradient(0, -180, 0, 0);
          headGrad.addColorStop(0, '#f5d289');
          headGrad.addColorStop(1, '#e1a64e');
          g.fillStyle = headGrad;
          g.strokeStyle = '#8b5c22';
          g.lineWidth = 6;
          g.beginPath();
          g.arc(6, -86, 98, 0, Math.PI * 2);
          g.fill();
          g.stroke();

          // Cream muzzle
          g.fillStyle = '#fdf2d8';
          g.beginPath();
          g.ellipse(6, -50, 54, 40, 0, 0, Math.PI * 2);
          g.fill();

          // Big expressive glossy eyes
          for (const ex of [-34, 46]) {
            g.fillStyle = '#2c1d13';
            g.beginPath();
            g.arc(ex, -102, 14.5, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = '#ffffff';
            g.beginPath();
            g.arc(ex + 5, -107, 5, 0, Math.PI * 2);
            g.fill();
          }

          // Soft blush cheeks
          g.fillStyle = 'rgba(240, 140, 145, 0.35)';
          g.beginPath();
          g.ellipse(-56, -72, 18, 10, 0, 0, Math.PI * 2);
          g.ellipse(68, -72, 18, 10, 0, 0, Math.PI * 2);
          g.fill();

          // Cute button nose
          g.fillStyle = '#312016';
          g.beginPath();
          g.ellipse(6, -64, 21, 15, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = 'rgba(255,255,255,0.35)';
          g.beginPath();
          g.ellipse(0, -69, 6, 3, -0.2, 0, Math.PI * 2);
          g.fill();

          // Happy smile & bouncing pink tongue
          g.strokeStyle = '#5c3b24';
          g.lineWidth = 6;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(-22, -40);
          g.quadraticCurveTo(6, -18, 34, -40);
          g.stroke();
          g.fillStyle = '#f28b98';
          g.strokeStyle = '#b95866';
          g.lineWidth = 4;
          g.beginPath();
          g.ellipse(6, -18, 16, 20, 0, 0, Math.PI * 2);
          g.fill();
          g.stroke();

          g.restore();
        };

        // Playful smaller cream puppy trotting right-side chasing a bouncing tennis ball
        drawHeroPuppy(500, 560, 1.55);

        // Tennis ball bouncing in the grass
        g.fillStyle = 'rgba(72, 102, 46, 0.26)';
        g.beginPath();
        g.ellipse(865, 760, 44, 14, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#cde44c';
        g.strokeStyle = '#8fa829';
        g.lineWidth = 5;
        g.beginPath();
        g.arc(865, 695, 34, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.9)';
        g.lineWidth = 4.5;
        g.beginPath();
        g.arc(846, 695, 22, -0.8, 0.8);
        g.stroke();

        // Warm playful badge on right: "PUPPY NAMES" + 4 colored readiness dots
        const bx = 940, by = 225, bw = 560, bh = 370;
        g.save();
        g.shadowColor = 'rgba(74, 54, 24, 0.16)';
        g.shadowBlur = 32;
        g.shadowOffsetY = 12;
        g.fillStyle = 'rgba(255, 253, 246, 0.94)';
        g.strokeStyle = '#d69c36';
        g.lineWidth = 7;
        g.beginPath();
        g.roundRect(bx, by, bw, bh, 38);
        g.fill();
        g.stroke();
        g.restore();

        g.textAlign = 'center';
        g.fillStyle = '#c48322';
        g.font = '800 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        g.fillText('GOLDEN RETRIEVER VAULT', bx + bw / 2, by + 76);

        g.fillStyle = '#251d13';
        g.font = '900 72px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        g.fillText('Puppy Names', bx + bw / 2, by + 162);

        // Four cute family tags with green lights
        const tags = ['Dad', 'Mom', 'Boy', 'Girl'];
        tags.forEach((label, i) => {
          const tx = bx + 84 + i * 130;
          const ty = by + 245;
          g.fillStyle = '#eef6e8';
          g.strokeStyle = '#47a467';
          g.lineWidth = 3.5;
          g.beginPath();
          g.roundRect(tx - 54, ty - 28, 108, 56, 28);
          g.fill();
          g.stroke();
          g.fillStyle = '#22c55e';
          g.beginPath();
          g.arc(tx - 30, ty, 9, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#1f2e22';
          g.font = '800 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          g.fillText(label, tx + 10, ty + 8);
        });

        g.fillStyle = '#6c5c46';
        g.font = '700 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        g.fillText('Blurred Lists · Gemini Couch Show', bx + bw / 2, by + 332);
      });
      return { png: await page.screenshot() };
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
