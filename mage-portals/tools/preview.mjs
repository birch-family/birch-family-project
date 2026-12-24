#!/usr/bin/env node
// Draws the addon's window outside WoW, from the sizes and places the addon really uses (tools/sim.lua layout),
// to check for overlaps and cut-off text. Close, not exact: the font and the icons are stand-ins.
//   node mage-portals/tools/preview.mjs <folder for the pictures>      needs Lua 5.1 and Playwright
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(app, '../scripts/.smoke');
const { chromium } = createRequire(import.meta.url)('playwright');

const FONT = {
  GameFontNormalLarge: [16, '#ffd100'], GameFontHighlightLarge: [16, '#fff'], GameFontNormal: [12, '#ffd100'], GameFontHighlight: [12, '#fff'],
  GameFontHighlightSmall: [10, '#fff'], GameFontDisableSmall: [10, '#8a8a90'],
};
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const colored = (s) => esc(s).replace(/\|cff([0-9a-f]{6})(.*?)\|r/gi, '<span style="color:#$1">$2</span>').replace(/\n/g, '<br>');
const rgba = ([r, g, b, a = 1]) => `rgba(${r * 255 | 0},${g * 255 | 0},${b * 255 | 0},${a})`;

function html(items) {
  const byParent = new Map();
  for (const w of items) byParent.set(w.parent, [...(byParent.get(w.parent) || []), w]);
  const order = { BACKGROUND: 0, BORDER: 1, ARTWORK: 2, OVERLAY: 3 };
  const draw = (w) => {
    const css = ['position:absolute', `opacity:${w.alpha}`];
    const names = w.points.map((p) => p[0]);
    if (w.all) css.push('inset:0');
    for (const [p, x, y, relp] of w.points) {
      if (p === 'CENTER') css.push(`left:calc(50% + ${x}px)`, `top:calc(50% - ${y}px)`, 'transform:translate(-50%,-50%)');
      else if (p === 'TOP') css.push(`left:calc(50% + ${x}px)`, `top:${-y}px`, 'transform:translateX(-50%)');
      else if (p === 'LEFT') css.push(relp === 'CENTER' ? `left:calc(50% + ${x}px)` : `left:${x}px`, `top:calc(50% - ${y}px)`, 'transform:translateY(-50%)');
      else if (p === 'BOTTOM') css.push(`left:calc(50% + ${x}px)`, relp === 'CENTER' ? `bottom:calc(50% + ${y / w.scale}px)` : `bottom:${y}px`, 'transform:translateX(-50%)');
      else {
        css.push(p.includes('LEFT') ? `left:${x}px` : `right:${-x}px`, p.includes('TOP') ? `top:${-y}px` : `bottom:${y}px`);
      }
    }
    if (w.w && !(names.includes('TOPLEFT') && names.includes('TOPRIGHT'))) css.push(`width:${w.w}px`);
    if (w.h && !(names.includes('TOPLEFT') && names.includes('BOTTOMLEFT'))) css.push(`height:${w.h}px`);
    let inner = '';
    if (w.kind === 'text' || (w.kind === 'EditBox' && w.text)) {
      const [size, color] = w.size ? [w.size, '#fff'] : w.kind === 'EditBox' ? [16, '#fff'] : FONT[w.font];
      if (w.kind === 'EditBox') css.push('text-indent:10px');
      css.push(`font-size:${size}px`, `line-height:${w.kind === 'EditBox' ? w.h : size + 2}px`, `color:${w.color.length ? rgba(w.color) : color}`, 'text-shadow:1px 1px 0 #000', `text-align:${(w.justify || 'left').toLowerCase()}`);
      if (!w.wrap || !w.w) css.push('white-space:nowrap', 'overflow:hidden', 'text-overflow:ellipsis');
      inner = colored(w.text);
    }
    if (w.off.length === 4) { // a quad whose corners were moved: upper left, lower left, upper right, lower right
      const own = [[-0.5, 0.5], [-0.5, -0.5], [0.5, 0.5], [0.5, -0.5]];
      const at = w.off.map(([x, y], i) => `${50 + x + own[i][0]},${50 - y - own[i][1]}`);
      return `<svg width="100" height="100" style="position:absolute;left:calc(50% - 50px);top:calc(50% - 50px);overflow:visible"><polygon fill="${rgba(w.tint)}" points="${at[0]} ${at[1]} ${at[3]} ${at[2]}"/></svg>`;
    }
    if (w.scale !== 1) css.push(`zoom:${w.scale}`);
    if (w.fill.length) css.push(`background:${rgba(w.fill)}`);
    if (w.texture) { css.push('background:#4a3b8f', 'border-radius:6px'); }
    if (w.template === 'UIPanelCloseButton') { css.push('width:32px', 'height:32px', 'text-align:center', 'line-height:32px', 'color:#ffd100'); inner = '&times;'; }
    const kids = (byParent.get(w.id) || []).sort((a, b) => (order[a.layer] ?? 4) - (order[b.layer] ?? 4) || a.id - b.id);
    return `<div data-text="${w.kind === 'text' ? 1 : ''}" style="${css.join(';')}">${inner}${kids.map(draw).join('')}</div>`;
  };
  const ui = items.find((w) => w.parent === 0 && w.w === 1280);
  return `<body style="margin:0;font-family:'DejaVu Sans Condensed','Liberation Sans',sans-serif;background:linear-gradient(#4a3a2c,#2a211b)"><div style="position:relative;width:1280px;height:800px;overflow:hidden">${(byParent.get(ui.id) || []).map(draw).join('')}</div></body>`;
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
for (const view of ['buyer-setup', 'mage-setup', 'buyer', 'mage', 'alert', 'tip', 'buyer-arrow', 'mage-arrows', 'repost', 'repost-ready']) {
  const items = JSON.parse(execFileSync('lua5.1', ['tools/sim.lua', 'layout', view], { cwd: app, encoding: 'utf8' }));
  await page.setContent(html(items));
  const cut = await page.$$eval('[data-text="1"]', (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  const clip = view.startsWith('repost') ? { x: 520, y: 0, width: 240, height: 70 } : view.includes('arrow') ? { x: 440, y: 40, width: 480, height: 400 } : view === 'alert' || view === 'tip' ? { x: 400, y: 120, width: 480, height: 130 } : { x: 268, y: view.endsWith('setup') ? 212 : 140, width: 744, height: view.endsWith('setup') ? 376 : 520 };
  await page.screenshot({ path: join(out, `mage-portals-${view}.png`), clip });
  console.log(view, 'cut short:', cut);
}
await browser.close();
