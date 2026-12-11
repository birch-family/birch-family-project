// The battle-map board: grid geometry for a scene's map and where tokens can stand.
// Pure: no DOM. Positions are grid cells { col, row }; pixel coordinates are in the map
// image's own pixels (grid.width × grid.height), so any screen can scale them.
//
// Hex grids are "pointy-top, odd rows shifted right" (the layout tools/maps draws): cell (0, 0)
// is centred half a hex in from the top-left corner, and each odd row sits half a hex further right.
// Square grids count diagonals the same as straight moves (Rules p. 32).
//
// A map can say where its floor is: `grid.mask` is one string per row, one character per cell,
// '#' for a cell nobody can stand on or cross (rock, a wall, a drop-off), anything else for floor.
// No mask: every cell is floor.
//
// `grid.exits` are its doors and ways out: [{ "to": "scene-id", "label": "the saferoom door",
// "cells": [[col, row], …] }].

const SQRT3 = Math.sqrt(3);

/** The scene's grid with every number worked out, or null when the scene has no gridded map. */
export function gridOf(scene) {
  const g = scene?.grid;
  if (!scene?.map || !g || (g.type !== 'hex' && g.type !== 'square')) return null;
  const cols = Math.max(1, Math.round(Number(g.cols) || 0));
  if (!Number(g.cols)) return null;
  const width = Number(g.width) || 1920;
  const height = Number(g.height) || 1080;
  const feet = Number(g.feet) || 5;
  if (g.type === 'hex') {
    const cell = width / cols;
    const r = cell / SQRT3;
    const rows = Math.max(1, Math.floor((height - r) / (1.5 * r)) + 1);
    return withMask({ type: 'hex', cols, rows, width, height, cell, r, feet, party: cells(g.party), foes: cells(g.foes), exits: exitsOf(g.exits) }, g.mask);
  }
  const cell = width / cols;
  const rows = Math.max(1, Math.floor(height / cell));
  return withMask({ type: 'square', cols, rows, width, height, cell, r: cell / 2, feet, party: cells(g.party), foes: cells(g.foes), exits: exitsOf(g.exits) }, g.mask);
}

function withMask(g, mask) {
  if (Array.isArray(mask) && mask.length && mask.every((row) => typeof row === 'string') && mask.some((row) => row.includes('#'))) g.mask = mask;
  return g;
}

/** A map's ways out (`grid.exits`): [{ to: scene id, label, cells }]. Walking through one, once the
 *  scene's story is done, takes the party on (autopilot). */
const exitsOf = (list) => (Array.isArray(list) ? list.filter((e) => e && typeof e.to === 'string').map((e) => ({ to: e.to, label: String(e.label || 'the way out'), cells: cells(e.cells) })) : []);

const cells = (list) => (Array.isArray(list) ? list.filter((p) => Array.isArray(p) && p.length === 2).map(([col, row]) => ({ col, row })) : []);

export const cellKey = (c) => `${c.col},${c.row}`;

export function inBounds(g, c) {
  return Number.isInteger(c?.col) && Number.isInteger(c?.row) && c.col >= 0 && c.row >= 0 && c.col < g.cols && c.row < g.rows;
}

/** A cell on the board that's floor (not rock, wall or drop-off): somewhere a token can stand or pass. */
export function isOpen(g, c) {
  return inBounds(g, c) && g.mask?.[c.row]?.[c.col] !== '#';
}

/** Centre of a cell, in map pixels. */
export function center(g, c) {
  if (g.type === 'hex') return { x: g.cell * (c.col + 0.5 + (c.row & 1) * 0.5), y: g.r + c.row * 1.5 * g.r };
  return { x: g.cell * (c.col + 0.5), y: g.cell * (c.row + 0.5) };
}

/** The cell under a map pixel, clamped onto the board. */
export function cellAt(g, x, y) {
  let col;
  let row;
  if (g.type === 'hex') {
    const px = x - g.cell / 2;
    const py = y - g.r;
    const q = ((SQRT3 / 3) * px - py / 3) / g.r;
    const r = ((2 / 3) * py) / g.r;
    const [cq, cr] = cubeRound(q, r);
    row = cr;
    col = cq + (cr - (cr & 1)) / 2;
  } else {
    col = Math.floor(x / g.cell);
    row = Math.floor(y / g.cell);
  }
  return { col: clamp(col, 0, g.cols - 1), row: clamp(row, 0, g.rows - 1) };
}

function cubeRound(q, r) {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return [rq, rr];
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const toAxial = (c) => ({ q: c.col - (c.row - (c.row & 1)) / 2, r: c.row });

/** Steps between two cells (hexes, or squares with diagonals costing 1). */
export function distance(g, a, b) {
  if (g.type === 'hex') {
    const A = toAxial(a);
    const B = toAxial(b);
    const dq = A.q - B.q;
    const dr = A.r - B.r;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }
  return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
}

/** Cells next to a cell that are floor (on the board, and not rock). */
export function neighbors(g, c) {
  return around(g, c).filter((n) => isOpen(g, n));
}

/** Cells next to a cell that are on the board, floor or not. */
function around(g, c) {
  let deltas;
  if (g.type === 'hex') {
    deltas = c.row & 1
      ? [[1, 0], [-1, 0], [0, -1], [1, -1], [0, 1], [1, 1]]
      : [[1, 0], [-1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]];
  } else {
    deltas = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  }
  return deltas.map(([dc, dr]) => ({ col: c.col + dc, row: c.row + dr })).filter((n) => inBounds(g, n));
}

/** The nearest floor cell to `start` (itself included) that isn't in `taken` (a Set of cellKey). */
export function nearestFree(g, start, taken) {
  const first = { col: clamp(Math.round(start?.col ?? 0), 0, g.cols - 1), row: clamp(Math.round(start?.row ?? 0), 0, g.rows - 1) };
  const seen = new Set([cellKey(first)]);
  const queue = [first];
  while (queue.length) {
    const c = queue.shift();
    if (!taken.has(cellKey(c)) && isOpen(g, c)) return c;
    // searches across rock too, so a start cell inside the rock still finds the floor nearest it
    for (const n of around(g, c)) {
      const k = cellKey(n);
      if (!seen.has(k)) { seen.add(k); queue.push(n); }
    }
  }
  return null;
}

/**
 * One step from `from` toward the nearest of `targets`: the free neighbouring cell that gets
 * closest (ties: the first found). Null when no free neighbour is closer than where it stands.
 */
export function stepToward(g, from, targets, taken) {
  if (!targets.length) return null;
  const gap = (c) => Math.min(...targets.map((t) => distance(g, c, t)));
  // among equally good cells, the one nearest the straight line to the target (no zig-zag into a wall)
  const goal = targets.reduce((a, t) => (distance(g, from, t) < distance(g, from, a) ? t : a));
  const gp = center(g, goal);
  const off = (c) => { const p = center(g, c); return Math.hypot(p.x - gp.x, p.y - gp.y); };
  let best = null;
  let bestGap = gap(from);
  for (const n of neighbors(g, from)) {
    if (taken.has(cellKey(n))) continue;
    const d = gap(n);
    if (d < bestGap || (best && d === bestGap && off(n) < off(best))) { best = n; bestGap = d; }
  }
  return best;
}

/**
 * The way from `from` to `to` over floor, as the cells walked through (both ends included): the
 * fewest steps, and among those the one that keeps nearest the straight line. Tokens don't block it
 * (it's for drawing a move the rules already allowed). Just the two ends when there's no way round.
 */
export function pathBetween(g, from, to) {
  const start = cellKey(from);
  const goal = cellKey(to);
  if (start === goal) return [from];
  const prev = new Map([[start, null]]);
  const queue = [from];
  const a = center(g, from);
  const b = center(g, to);
  const off = (c) => {
    const p = center(g, c);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / (Math.hypot(dx, dy) || 1);
  };
  while (queue.length) {
    const c = queue.shift();
    if (cellKey(c) === goal) break;
    // nearest the line first, so ties in steps go the straight way
    for (const n of neighbors(g, c).sort((p, q) => off(p) - off(q))) {
      const k = cellKey(n);
      if (prev.has(k)) continue;
      prev.set(k, c);
      queue.push(n);
    }
  }
  if (!prev.has(goal)) return [from, to];
  const out = [];
  for (let c = to; c; c = prev.get(cellKey(c))) out.push(c);
  return out.reverse();
}

/** The free cell nearest to `from` that's next to one of `targets` (or null): where a walker ends up. */
export function besideNearest(g, from, targets, taken) {
  let best = null;
  let bestD = Infinity;
  for (const t of targets) {
    for (const n of neighbors(g, t)) {
      if (taken.has(cellKey(n))) continue;
      const d = distance(g, from, n);
      if (d < bestD) { best = n; bestD = d; }
    }
  }
  return best;
}

/**
 * Cells for `count` new tokens, filling `wanted` cells first (skipping taken ones) and then
 * spreading to the nearest free cells. Returns an array of cells (shorter only if the board is full).
 */
export function placeMany(g, wanted, count, taken) {
  const busy = new Set(taken);
  const out = [];
  const seeds = wanted.length ? wanted : [{ col: Math.floor(g.cols / 2), row: Math.floor(g.rows / 2) }];
  const open = wanted.filter((c) => isOpen(g, c) && !busy.has(cellKey(c)));
  for (let i = 0; i < count; i += 1) {
    // free start cells first, in order; then the nearest free cell around the start cells
    const c = open.length ? open.shift() : nearestFree(g, seeds[i % seeds.length], busy);
    if (!c) break;
    busy.add(cellKey(c));
    out.push(c);
  }
  return out;
}

/** How many cells across a token is drawn, from a size like "Huge (6)". Drawing only. */
export function tokenScale(size) {
  const n = Number(String(size || '').match(/\((\d+)\)/)?.[1]) || { tiny: 1, small: 2, medium: 4, large: 5, huge: 6, gargantuan: 7 }[String(size || '').trim().split(/\s/)[0].toLowerCase()] || 4;
  if (n <= 2) return 0.8;
  if (n === 3) return 0.9;
  if (n === 4) return 1;
  if (n === 5) return 1.25;
  if (n === 6) return 2;
  return 2.8;
}

/** Short label for a token with no art: "Big Cave Rat 3" → "BR3" (first and last word). */
export function initials(name) {
  const m = String(name || '').match(/^(.*?)(?:\s+(\d+))?$/);
  const words = (m?.[1] || '').split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
  const letters = (words.length > 2 ? [words[0], words[words.length - 1]] : words).map((w) => w[0].toUpperCase()).join('').slice(0, 2);
  return `${letters || '?'}${m?.[2] || ''}`;
}
