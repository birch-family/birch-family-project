// Photographs every bowler for the chooser's buttons: skeeball/cast/<id>.jpg
//   node skeeball/tools/portraits.mjs      (needs Playwright, like scripts/smoke.mjs)
// Run it again after changing how a character looks.
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { CHARACTERS } from '../src/characters.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path.endsWith('/')) path += 'index.html';
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 360, height: 360 } });
await page.goto(`http://127.0.0.1:${server.address().port}/skeeball/?debug&gfx=balanced`);
await page.waitForFunction(() => window.__skee?.view, null, { timeout: 60000 });
await page.addStyleTag({ content: '.hud, .overlay, .meter { display: none !important; }' });
await mkdir(join(root, 'skeeball/cast'), { recursive: true });
for (const who of CHARACTERS) {
  await page.evaluate((c) => {
    const { view, rig } = window.__skee, cam = rig.camera;
    view.setGuy(c);
    rig.update = () => {
      const g = view.guy, p = g.group.position, s = g.group.scale.x, y = g.head.position.y * s;
      cam.position.set(p.x + 270, p.y + y + 60, p.z + 1150);
      cam.lookAt(p.x, p.y + y - 10, p.z);
      cam.fov = 31;
      cam.updateProjectionMatrix();
      return 1;
    };
    window.__skee.fast(1.3, false);
    view.guy.lids.visible = false; // eyes open, please
    window.__skee.fast(0, false);
  }, who);
  await writeFile(join(root, `skeeball/cast/${who.id}.jpg`), await page.screenshot({ type: 'jpeg', quality: 80 }));
  console.log(`skeeball/cast/${who.id}.jpg`);
}
await browser.close();
server.close();
