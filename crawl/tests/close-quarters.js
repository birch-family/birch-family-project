// Test fixture: a fight that starts at close quarters, every mob already next to a crawler on the
// battle map, for tests about what happens in a swing (Evades, damage, the recap), not about
// walking up to one (range.test.js covers distances).
import { boardKey } from '../src/state.js';
import { gridOf, neighbors, cellKey } from '../src/board.js';

export function closeQuarters(s, idx) {
  const out = structuredClone(s);
  const enc = out.encounter;
  const g = gridOf(idx.scenes.get(enc.sceneId));
  const board = g && out.board[boardKey(idx, enc.sceneId)];
  if (!board) return out;
  const crawlers = Object.keys(board).filter((t) => t.startsWith('c:'));
  const taken = new Set(Object.entries(board).filter(([t]) => t.startsWith('c:') || t.startsWith('n:')).map(([, c]) => cellKey(c)));
  Object.values(enc.monsters).forEach((m, i) => {
    const near = board[crawlers[i % crawlers.length]];
    const spot = near && neighbors(g, near).find((c) => !taken.has(cellKey(c)));
    if (!spot) return;
    board[m.id] = spot;
    taken.add(cellKey(spot));
  });
  return out;
}

/** Put mob `mobId` in a free space next to crawler `crawlerId` (a token id or crawler id). */
export function beside(s, idx, mobId, crawlerId) {
  const out = structuredClone(s);
  const enc = out.encounter;
  const g = gridOf(idx.scenes.get(enc.sceneId));
  const board = g && out.board[boardKey(idx, enc.sceneId)];
  if (!board) return out;
  const near = board[crawlerId.startsWith('c:') ? crawlerId : `c:${crawlerId}`];
  const taken = new Set(Object.entries(board).filter(([t]) => t !== mobId).map(([, c]) => cellKey(c)));
  const spot = near && neighbors(g, near).find((c) => !taken.has(cellKey(c)));
  if (spot) board[mobId] = spot;
  return out;
}
