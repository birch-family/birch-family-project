// Pure helpers for the debug log (see log.js for the browser side and server.mjs for the file).
// Nothing here touches the DOM, the network or the clock, so it's all unit-tested.
//
// A log entry is one JSON object per line in the log file:
//   { t: ISO time, page: 'gm' | 'tv' | 'table' | 'play' | 'home' | 'server', dev: device id,
//     lvl: 'info' | 'warn' | 'error' | 'bug', ev: what happened ('action', 'snapshot', 'net', …), …details }

export const LEVELS = new Set(['info', 'warn', 'error', 'bug']);

const MAX_STRING = 400;
const MAX_ARRAY = 30;
const MAX_DEPTH = 6;

/** A copy that's safe and small enough to log: long strings and lists cut short, no functions or DOM nodes. */
export function trimForLog(value, depth = 0) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…(${value.length} chars)` : value;
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (typeof value === 'bigint') return String(value);
  if (value instanceof Error) return { name: value.name, message: trimForLog(value.message), stack: trimForLog(value.stack) };
  if (depth >= MAX_DEPTH) return '…';
  if (Array.isArray(value)) {
    const out = value.slice(0, MAX_ARRAY).map((v) => trimForLog(v, depth + 1));
    if (value.length > MAX_ARRAY) out.push(`…(${value.length - MAX_ARRAY} more)`);
    return out;
  }
  if (typeof value === 'object') {
    if (typeof value.nodeType === 'number') return `<${value.nodeName || 'node'}>`;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const t = trimForLog(v, depth + 1);
      if (t !== undefined) out[k] = t;
    }
    return out;
  }
  return String(value);
}

/**
 * Build one entry. `now` is a Date (passed in so tests can fix it). `raw` keeps the data whole
 * (for game-state snapshots, which must be complete to replay a bug); everything else is trimmed.
 */
export function makeEntry({ page, dev, lvl = 'info', ev, data = {}, now, raw = false }) {
  const level = LEVELS.has(lvl) ? lvl : 'info';
  return { t: now.toISOString(), page: String(page || '?'), dev: dev ? String(dev) : undefined, lvl: level, ev: String(ev || 'note'), ...(raw ? data : trimForLog(data)) };
}

/** Entries that are kept whole on the server too (up to MAX_RAW_BYTES of JSON). */
export const RAW_EVENTS = new Set(['snapshot']);
export const MAX_RAW_BYTES = 1_500_000;

/**
 * A flood guard: at most `max` entries per `windowMs`. allow(nowMs) says whether to keep an entry;
 * after a flood, takeDropped() reports how many were skipped (once) so the log says so.
 */
export function createRateCap({ max = 120, windowMs = 10_000 } = {}) {
  let windowStart = 0;
  let count = 0;
  let dropped = 0;
  return {
    allow(nowMs) {
      if (nowMs - windowStart >= windowMs) { windowStart = nowMs; count = 0; }
      count += 1;
      if (count > max) { dropped += 1; return false; }
      return true;
    },
    takeDropped() { const d = dropped; dropped = 0; return d; },
  };
}

/** Check a batch a screen POSTed to the server: a list of entry objects, each cut to size. */
export function cleanBatch(body, { maxEntries = 200 } = {}) {
  const list = Array.isArray(body?.entries) ? body.entries : [];
  return list.slice(0, maxEntries).filter((e) => e && typeof e === 'object' && !Array.isArray(e)).map((e) => {
    const whole = RAW_EVENTS.has(e.ev) && JSON.stringify(e).length <= MAX_RAW_BYTES;
    const out = whole ? { ...e } : trimForLog(e);
    out.lvl = LEVELS.has(out.lvl) ? out.lvl : 'info';
    out.ev = String(out.ev || 'note').slice(0, 60);
    out.page = String(out.page || '?').slice(0, 20);
    return out;
  });
}

/** The log file name for a server run that started at `date` (local time, sortable). */
export function logFileName(date, part = 0) {
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
  return `crawl-${stamp}${part ? `-part${part + 1}` : ''}.jsonl`;
}

const cellText = (c) => (c ? `${c.col},${c.row}` : 'off');

/**
 * What one GM action changed, in a few short fields, so the log reads like a play-by-play:
 * the game's own log lines, scene/screen changes, fight round and phase, health, mana, favor,
 * effects, who claimed which crawler, monsters joining or falling, tokens moving, move requests.
 * Fields with no change are left out; returns {} when nothing changed.
 */
export function summarizeChange(before, after) {
  const out = {};
  if (!before || !after) return out;

  // the game's own log lines added by this action (the list is capped, so match from the end)
  const prevLog = before.log || [];
  const nextLog = after.log || [];
  const last = prevLog[prevLog.length - 1];
  let start = 0;
  if (last) {
    for (let i = nextLog.length - 1; i >= 0; i -= 1) {
      if (nextLog[i].t === last.t && nextLog[i].text === last.text) { start = i + 1; break; }
    }
  }
  const lines = nextLog.slice(start).map((l) => l.text);
  if (lines.length) out.said = lines;

  if (before.sceneId !== after.sceneId) out.scene = `${before.sceneId} → ${after.sceneId}`;
  if (before.tv?.mode !== after.tv?.mode) out.tv = `${before.tv?.mode} → ${after.tv?.mode}`;
  if (before.table?.mode !== after.table?.mode || before.table?.npcId !== after.table?.npcId) {
    out.table = `${before.table?.mode}${before.table?.npcId ? `:${before.table.npcId}` : ''} → ${after.table?.mode}${after.table?.npcId ? `:${after.table.npcId}` : ''}`;
  }
  if (before.moveApproval !== after.moveApproval && before.moveApproval !== undefined) out.moveApproval = after.moveApproval;

  const e0 = before.encounter;
  const e1 = after.encounter;
  if (!e0 && e1) out.fight = `started: ${e1.label} (round ${e1.round}, ${e1.phase})`;
  else if (e0 && !e1) out.fight = 'ended';
  else if (e0 && e1 && (e0.round !== e1.round || e0.phase !== e1.phase)) out.fight = `round ${e0.round} ${e0.phase} → round ${e1.round} ${e1.phase}`;

  // crawlers
  const crawlers = [];
  for (const [id, c1] of Object.entries(after.crawlers || {})) {
    const c0 = before.crawlers?.[id];
    if (!c0) continue;
    const bits = [];
    if (c0.hp !== c1.hp) bits.push(`hp ${c0.hp}→${c1.hp}`);
    if (c0.mana !== c1.mana) bits.push(`mana ${c0.mana}→${c1.mana}`);
    if (c0.favor !== c1.favor) bits.push(`favor ${c0.favor}→${c1.favor}`);
    if (c0.actions !== c1.actions) bits.push(`actions ${c0.actions}→${c1.actions}`);
    if (c0.claimedBy !== c1.claimedBy) bits.push(c1.claimedBy ? `claimed by ${c1.claimedBy}` : 'released');
    if (c0.absent !== c1.absent) bits.push(c1.absent ? 'absent' : 'present');
    const fx0 = (c0.effects || []).map((x) => x.effectId || x.name || x.id).join(',');
    const fx1 = (c1.effects || []).map((x) => x.effectId || x.name || x.id).join(',');
    if (fx0 !== fx1) bits.push(`effects [${fx0}]→[${fx1}]`);
    if ((c0.inventory || []).length !== (c1.inventory || []).length) bits.push(`items ${(c0.inventory || []).length}→${(c1.inventory || []).length}`);
    if ((c0.pendingLoot || []).length !== (c1.pendingLoot || []).length) bits.push(`loot waiting ${(c0.pendingLoot || []).length}→${(c1.pendingLoot || []).length}`);
    if ((c0.achievements || []).length !== (c1.achievements || []).length) bits.push(`achievements ${(c0.achievements || []).length}→${(c1.achievements || []).length}`);
    if (bits.length) crawlers.push(`${id}: ${bits.join(', ')}`);
  }
  if (crawlers.length) out.crawlers = crawlers;

  // monsters in the fight
  const m0 = e0?.monsters || {};
  const m1 = e1?.monsters || {};
  const monsters = [];
  for (const [id, m] of Object.entries(m1)) {
    const p = m0[id];
    if (!p) { monsters.push(`${id} ${m.name} joins (hp ${m.hp})`); continue; }
    const bits = [];
    if (p.hp !== m.hp) bits.push(`hp ${p.hp}→${m.hp}`);
    if (p.down !== m.down) bits.push(m.down ? 'DOWN' : 'back up');
    if (p.hidden !== m.hidden) bits.push(m.hidden ? 'hidden' : 'shown');
    const fx0 = (p.effects || []).map((x) => x.effectId || x.name || x.id).join(',');
    const fx1 = (m.effects || []).map((x) => x.effectId || x.name || x.id).join(',');
    if (fx0 !== fx1) bits.push(`effects [${fx0}]→[${fx1}]`);
    if (bits.length) monsters.push(`${id} ${m.name}: ${bits.join(', ')}`);
  }
  if (e1) for (const [id, m] of Object.entries(m0)) if (!m1[id]) monsters.push(`${id} ${m.name} removed`);
  if (monsters.length) out.monsters = monsters;

  // tokens on the battle maps
  const moves = [];
  const boards = new Set([...Object.keys(before.board || {}), ...Object.keys(after.board || {})]);
  for (const key of boards) {
    const b0 = before.board?.[key] || {};
    const b1 = after.board?.[key] || {};
    for (const tok of new Set([...Object.keys(b0), ...Object.keys(b1)])) {
      const a = b0[tok];
      const b = b1[tok];
      if (cellText(a) !== cellText(b)) moves.push(`${key}/${tok} ${cellText(a)}→${cellText(b)}`);
    }
  }
  if (moves.length) out.tokens = moves.length > 20 ? [...moves.slice(0, 20), `…(${moves.length - 20} more)`] : moves;

  const asks = [];
  for (const id of new Set([...Object.keys(before.proposals || {}), ...Object.keys(after.proposals || {})])) {
    const a = before.proposals?.[id];
    const b = after.proposals?.[id];
    if (cellText(a) !== cellText(b)) asks.push(`${id} ${a ? cellText(a) : 'none'}→${b ? cellText(b) : 'none'}`);
  }
  if (asks.length) out.moveRequests = asks;

  const q0 = new Map((before.queue || []).map((q) => [q.id, q.status]));
  const queue = (after.queue || []).filter((q) => q0.get(q.id) !== q.status).map((q) => `${q.id} ${q.crawlerId} ${q0.has(q.id) ? `${q0.get(q.id)}→` : 'new '}${q.status}`);
  if (queue.length) out.queue = queue;
  if ((after.rolls || []).length !== (before.rolls || []).length) out.rolls = (after.rolls || []).length - (before.rolls || []).length;
  return out;
}
