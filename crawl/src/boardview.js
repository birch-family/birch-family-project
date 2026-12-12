// Draws a scene's battle map with its tokens, as one SVG, for the TV, the GM console and the
// phones. update() is called when a new view arrives (never per frame); it keeps each token's
// element and only changes what moved, so CSS can slide tokens to their new cell.
//
// Interaction (GM and phones) works in map pixels: a click or drag is turned into a grid cell
// with board.js, and the screen calls back with that cell. Layout is read only during a drag
// or click, never while idle.

import { asset } from './ui.js';
import { cellAt, center, cellKey, neighbors } from './board.js';

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;

/** Ring colors for crawlers, by their order in the pack. */
export const CRAWLER_COLORS = ['#3be8ff', '#ffd23f', '#ff5ca8', '#7dff6a', '#b18cff', '#ff9a3c', '#ffffff', '#4a7dff'];

function el(tag, attrs = {}, parent = null) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, String(v));
  if (parent) parent.append(e);
  return e;
}

/**
 * @param {HTMLElement} container
 * @param {{ onCell?: (cell) => void, onToken?: (tokenId) => void, onDrop?: (tokenId, cell) => void, canDrag?: (token) => boolean, label?: string }} opts
 */
export function createBoardView(container, opts = {}) {
  const id = (uid += 1);
  const svg = el('svg', { class: 'board', viewBox: '0 0 1920 1080', preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': opts.label || 'Battle map' });
  const defs = el('defs', {}, svg);
  const clip = el('clipPath', { id: `tokclip${id}`, clipPathUnits: 'objectBoundingBox' }, defs);
  el('circle', { cx: 0.5, cy: 0.5, r: 0.5 }, clip);
  const img = el('image', { x: 0, y: 0, width: 1920, height: 1080, preserveAspectRatio: 'none' }, svg);
  const marks = el('path', { class: 'board-reach' }, svg);
  const target = el('path', { class: 'board-target' }, svg);
  const hint = el('path', { class: 'board-hint' }, svg); // where the veteran is beckoning
  const exits = el('path', { class: 'board-exit' }, svg); // the way on, once the party is free to explore
  const spots = el('g', { class: 'board-pois' }, svg); // points of interest (roam.js)
  const ghosts = el('g', { class: 'board-ghosts' }, svg);
  const layer = el('g', { class: 'board-tokens' }, svg);
  const fxLayer = el('g', { class: 'board-fx', 'aria-hidden': 'true' }, svg); // a chase's hazards and call-outs
  container.append(svg);

  const tokens = new Map(); // id -> { g, key, data }
  let board = null;
  let lastMap = '';
  let lastSize = '';
  let selected = null;

  function hexPath(grid, cell, shrink = 0.92) {
    const { x, y } = center(grid, cell);
    if (grid.type === 'square') {
      const s = (grid.cell * shrink) / 2;
      return `M${x - s},${y - s}h${2 * s}v${2 * s}h${-2 * s}Z`;
    }
    const r = grid.r * shrink;
    let d = '';
    for (let k = 0; k < 6; k += 1) {
      const a = (Math.PI / 180) * (60 * k - 30);
      d += `${k ? 'L' : 'M'}${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`;
    }
    return `${d}Z`;
  }

  function buildToken(t, base) {
    const g = el('g', { class: 'tok', 'data-id': t.id });
    const ring = el('circle', { class: 'tok-ring' }, g);
    const face = t.portrait
      ? el('image', { class: 'tok-face', href: asset(base, t.portrait), preserveAspectRatio: 'xMidYMid slice', 'clip-path': `url(#tokclip${id})` }, g)
      : el('text', { class: 'tok-initials', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, g);
    if (!t.portrait) face.textContent = t.label;
    const cross = el('path', { class: 'tok-down' }, g);
    const name = el('text', { class: 'tok-name', 'text-anchor': 'middle' }, g);
    // A monster with no art already shows its label inside the token; don't repeat it underneath.
    name.textContent = t.kind === 'monster' ? (t.portrait ? t.label : '') : t.name.split(/\s+/)[0];
    return { g, ring, face, cross, name };
  }

  function paintToken(rec, t, grid) {
    const r = grid.r * 0.82 * t.scale;
    rec.ring.setAttribute('r', r);
    if (rec.face.tagName === 'image') {
      for (const [k, v] of [['x', -r * 0.88], ['y', -r * 0.88], ['width', r * 1.76], ['height', r * 1.76]]) rec.face.setAttribute(k, v);
    } else rec.face.setAttribute('font-size', (r * (t.label.length > 2 ? 0.62 : 0.8)).toFixed(1));
    const c = r * 0.6;
    rec.cross.setAttribute('d', t.down ? `M${-c},${-c}L${c},${c}M${c},${-c}L${-c},${c}` : '');
    rec.name.setAttribute('y', (r + grid.r * 0.12).toFixed(1)); // overlaps the ring's bottom edge so it isn't cut off at the map edge
    rec.name.setAttribute('font-size', (grid.r * 0.36).toFixed(1));
    const color = t.kind === 'crawler' ? CRAWLER_COLORS[(t.color ?? 0) % CRAWLER_COLORS.length] : t.boss ? '#ffd23f' : t.kind === 'npc' ? '#9fe870' : '#ff4d3d';
    rec.ring.style.setProperty('--tok', color);
    rec.g.setAttribute('class', `tok ${t.kind}${t.down ? ' down' : ''}${t.boss ? ' boss' : ''}${t.id === selected ? ' selected' : ''}${opts.mine === t.crawlerId && t.crawlerId ? ' mine' : ''}${opts.picked === t.id ? ' picked' : ''}`);
    rec.g.style.transform = `translate(${t.x}px, ${t.y}px)`;
  }

  /**
   * @param {object|null} b view.board
   * @param {string} mapUrl the scene's map path
   * @param {string} base asset base
   * @param {{ reach?: { from: {col,row}, steps: number }, focus?: {x,y}, span?: number, mine?: string, target?: {col,row}|null, hint?: {col,row}|null,
   *   pois?: { id, x, y, icon, label, open, near? }[], picked?: string|null }} extra  pois: the points of interest to mark (near: yours
   *   to search now); picked: a token ringed as the one you're about to attack
   */
  function update(b, mapUrl, base, extra = {}) {
    board = b;
    if (!b) { svg.style.display = 'none'; return; }
    svg.style.display = '';
    const { grid } = b;
    opts.mine = extra.mine ?? opts.mine;
    opts.picked = extra.picked ?? null;
    const size = `${grid.width}x${grid.height}`;
    if (size !== lastSize) {
      lastSize = size;
      img.setAttribute('width', grid.width);
      img.setAttribute('height', grid.height);
    }
    if (mapUrl !== lastMap) { lastMap = mapUrl; img.setAttribute('href', asset(base, mapUrl)); }
    let vb = `0 0 ${grid.width} ${grid.height}`;
    if (extra.focus && extra.span) {
      const w = Math.min(grid.width, extra.span * grid.cell);
      const hgt = Math.min(grid.height, w);
      const x = Math.max(0, Math.min(grid.width - w, extra.focus.x - w / 2));
      const y = Math.max(0, Math.min(grid.height - hgt, extra.focus.y - hgt / 2));
      vb = `${x.toFixed(0)} ${y.toFixed(0)} ${w.toFixed(0)} ${hgt.toFixed(0)}`;
    }
    if (svg.getAttribute('viewBox') !== vb) svg.setAttribute('viewBox', vb);

    // cells a crawler can reach with one Move: steps over floor, around the map's rock and walls
    let reach = '';
    if (extra.reach) {
      const seen = new Set([cellKey(extra.reach.from)]);
      let ring = [extra.reach.from];
      for (let n = 0; n < extra.reach.steps && ring.length; n += 1) {
        const next = [];
        for (const c of ring) for (const nb of neighbors(grid, c)) {
          if (seen.has(cellKey(nb))) continue;
          seen.add(cellKey(nb));
          next.push(nb);
          reach += hexPath(grid, nb);
        }
        ring = next;
      }
    }
    marks.setAttribute('d', reach);
    target.setAttribute('d', extra.target ? hexPath(grid, extra.target, 0.96) : '');
    hint.setAttribute('d', extra.hint ? hexPath(grid, extra.hint, 0.9) : '');
    exits.setAttribute('d', (extra.exits || []).map((c) => hexPath(grid, c, 0.94)).join(''));
    // points of interest: a marker each (a handful; redrawn only when a view arrives)
    spots.replaceChildren();
    for (const p of extra.pois || []) {
      const g = el('g', { class: `poi${p.open ? ' open' : ' done'}${p.near ? ' near' : ''}`, 'data-poi': p.id }, spots);
      const r = grid.r * 0.55;
      el('circle', { cx: p.x, cy: p.y, r, class: 'poi-ring' }, g);
      const ico = el('text', { x: p.x, y: p.y, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': (r * 1.1).toFixed(1), class: 'poi-ico' }, g);
      ico.textContent = p.open ? p.icon || '🔍' : '✓';
      const lab = el('text', { x: p.x, y: p.y - r * 1.35, 'text-anchor': 'middle', 'font-size': (r * 0.62).toFixed(1), class: 'poi-label' }, g);
      lab.textContent = p.label;
    }

    const seen = new Set();
    for (const t of b.tokens) {
      seen.add(t.id);
      let rec = tokens.get(t.id);
      const key = `${t.portrait}|${t.label}|${t.name}`;
      if (!rec || rec.key !== key) {
        rec?.g.remove();
        rec = { ...buildToken(t, base), key };
        tokens.set(t.id, rec);
        layer.append(rec.g);
      }
      rec.data = t;
      paintToken(rec, t, grid);
    }
    for (const [tid, rec] of tokens) if (!seen.has(tid)) { rec.g.remove(); tokens.delete(tid); }

    // Moves the players asked for: a faded token where they want to go, a dotted line from where they are.
    ghosts.replaceChildren();
    for (const p of b.proposals || []) {
      const from = b.tokens.find((t) => t.id === p.tokenId);
      const color = CRAWLER_COLORS[(p.color ?? 0) % CRAWLER_COLORS.length];
      const g = el('g', { class: 'ghost', 'data-crawler': p.crawlerId }, ghosts);
      if (from) el('line', { x1: from.x, y1: from.y, x2: p.x, y2: p.y, stroke: color, class: 'ghost-line' }, g);
      const r = grid.r * 0.82 * (from?.scale ?? 1);
      el('circle', { cx: p.x, cy: p.y, r, stroke: color, class: 'ghost-ring' }, g);
      const q = el('text', { x: p.x, y: p.y, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': (r * 0.9).toFixed(1), class: 'ghost-q' }, g);
      q.textContent = '?';
    }
  }

  function select(tokenId) {
    selected = tokenId;
    for (const rec of tokens.values()) rec.g.classList.toggle('selected', rec.data?.id === tokenId);
  }

  // ---- input: map pixels from a pointer event (layout is read here, on input only)
  function toMap(ev) {
    const m = svg.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  let drag = null;
  if (opts.onCell || opts.onDrop || opts.onToken) {
    svg.classList.add('interactive');
    svg.addEventListener('pointerdown', (ev) => {
      if (!board) return;
      const g = ev.target.closest?.('.tok');
      const rec = g ? tokens.get(g.dataset.id) : null;
      if (rec && opts.onDrop && (!opts.canDrag || opts.canDrag(rec.data))) {
        const p = toMap(ev);
        if (!p) return;
        drag = { rec, start: p, moved: false };
        svg.setPointerCapture(ev.pointerId);
        rec.g.classList.add('dragging');
        ev.preventDefault();
      }
    });
    svg.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const p = toMap(ev);
      if (!p) return;
      if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < board.grid.r * 0.4) return;
      drag.moved = true;
      drag.rec.g.style.transform = `translate(${p.x}px, ${p.y}px)`;
    });
    const end = (ev) => {
      if (!drag) return;
      const { rec, moved } = drag;
      drag = null;
      rec.g.classList.remove('dragging');
      const p = toMap(ev);
      if (moved && p) {
        const cell = cellAt(board.grid, p.x, p.y);
        const c = center(board.grid, cell);
        rec.g.style.transform = `translate(${c.x}px, ${c.y}px)`;
        opts.onDrop(rec.data.id, cell);
      } else {
        rec.g.style.transform = `translate(${rec.data.x}px, ${rec.data.y}px)`;
        opts.onToken?.(rec.data.id);
      }
      ev.stopPropagation();
      suppressClick = true;
    };
    let suppressClick = false;
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', (ev) => { if (drag) { drag.rec.g.classList.remove('dragging'); drag.rec.g.style.transform = `translate(${drag.rec.data.x}px, ${drag.rec.data.y}px)`; drag = null; } ev.preventDefault(); });
    svg.addEventListener('click', (ev) => {
      if (suppressClick) { suppressClick = false; return; }
      if (!board) return;
      const ghost = ev.target.closest?.('.ghost');
      if (ghost && opts.onGhost) { opts.onGhost(ghost.dataset.crawler); return; }
      const g = ev.target.closest?.('.tok');
      if (g && opts.onToken) { opts.onToken(g.dataset.id); return; }
      const p = toMap(ev);
      if (p && opts.onCell) opts.onCell(cellAt(board.grid, p.x, p.y));
    });
  }

  // A moment on the map (a chase's hazard, a runner's Ground): a few emoji at map points that play a
  // CSS animation and are gone in a couple of seconds. Called on an fx, never per frame.
  const LOOKS = { junk: ['🔩', '🥫', '🗑️', '⚙️'], blast: ['💥'], fire: ['🔥'], torch: ['🔥'], dust: ['💨'] };
  function burst(points, kind, text = null, tone = '') {
    if (!board) return;
    const r = board.grid.r;
    for (const [n, p] of points.entries()) {
      const g = el('g', { transform: `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})` }, fxLayer);
      const looks = LOOKS[kind] || [''];
      const bits = text !== null ? [text] : kind === 'junk' ? looks : [looks[n % looks.length]];
      bits.forEach((b, k) => {
        const e = el('text', { class: `fx-${text !== null ? 'mark' : kind} ${tone}`, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': (r * (text !== null ? 0.9 : kind === 'blast' ? 2.2 : 1.1)).toFixed(1) }, g);
        e.style.setProperty('--dx', `${(Math.cos((k / bits.length) * 6.283 + n) * r * 1.6).toFixed(0)}px`);
        e.style.setProperty('--dy', `${(Math.sin((k / bits.length) * 6.283 + n) * r * 1.6).toFixed(0)}px`);
        e.style.animationDelay = `${(n * 90) % 600}ms`;
        e.textContent = b;
      });
      setTimeout(() => g.remove(), 2600);
    }
  }

  return { svg, update, select, burst };
}
