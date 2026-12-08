// The game state and every change to it. The GM console owns the state and runs reduce();
// phones only send requests ("intents"), which reduce() checks before accepting.
// Pure: no DOM, no network. Every change returns { state, fx } where fx are show effects
// (announcements, loot reveals, roll results…) for the TV, table and phones to play.

import { indexPack } from './pack.js';
import { parseDice, scoreFaces, withMod } from './dice.js';

/** Requests a player's phone may send. Everything else is GM-only. */
export const PLAYER_TYPES = new Set(['claim', 'release', 'submit', 'cancel-submit', 'roll-result', 'equip', 'open-loot']);

const MAX_LOG = 60;
const MAX_DONE_ROLLS = 12;

export function createGame(pack) {
  const crawlers = {};
  for (const c of pack.crawlers) {
    crawlers[c.id] = {
      hp: c.health.max,
      mana: c.mana?.max ?? 0,
      buffs: [],
      debuffs: [],
      inventory: (c.inventory || []).map((s) => ({ itemId: s.itemId, qty: s.qty ?? 1, equipped: !!s.equipped })),
      achievements: [],
      pendingLoot: [],
      claimedBy: null,
      absent: false,
    };
  }
  return {
    v: 1,
    packId: pack.id,
    rev: 0,
    seq: 0,
    crawlers,
    sceneId: pack.scenes?.[0]?.id ?? null,
    tv: { mode: 'lobby' },
    table: { mode: 'idle', npcId: null, line: '' },
    encounter: null,
    queue: [],
    rolls: [],
    feed: [],
    timer: null,
    log: [],
  };
}

/** Crawler ids look like "c:rosa" inside an encounter; monsters get "m<number>". */
export const crawlerTarget = (crawlerId) => `c:${crawlerId}`;

/** Name, health and defenses of any target id ("c:rosa", "m4"), or null. */
export function describeTarget(state, idx, targetId) {
  if (!targetId) return null;
  if (targetId.startsWith('c:')) {
    const id = targetId.slice(2);
    const def = idx.crawlers.get(id);
    const live = state.crawlers[id];
    if (!def || !live) return null;
    return { kind: 'crawler', id: targetId, crawlerId: id, name: def.name, hp: live.hp, maxHp: def.health.max, evade: def.evade ?? 0, dr: def.armor ?? 0, down: live.hp <= 0 };
  }
  const m = state.encounter?.monsters[targetId];
  if (!m) return null;
  const def = idx.monsters.get(m.monsterId) || {};
  return { kind: 'monster', id: targetId, monsterId: m.monsterId, name: m.name, hp: m.hp, maxHp: m.maxHp, evade: def.evade ?? 0, dr: def.dr ?? 0, down: m.down };
}

/** Suggested damage to apply for a finished damage roll: total minus the target's DR (never below 0). */
export function damageSuggestion(state, idx, roll) {
  if (!roll?.result) return 0;
  const t = describeTarget(state, idx, roll.targetId);
  const dr = idx.rules.subtractDR && t ? t.dr : 0;
  return Math.max(0, roll.result.total - dr);
}

/** Expression for an attack's to-hit roll: the pack's attack die + rank + stat modifier (or a monster's toHit). */
export function toHitExpr(idx, attack) {
  const bonus = attack.toHit ?? (attack.rank || 0) + (attack.statMod || 0);
  return withMod(idx.rules.attackDie, bonus);
}

/** Who acts next in the encounter, skipping the defeated and anyone not at the table. */
export function currentTurnId(state) {
  const enc = state.encounter;
  if (!enc || !enc.order.length) return null;
  return enc.order[enc.turn % enc.order.length] ?? null;
}

function canAct(state, id) {
  if (id.startsWith('c:')) {
    const c = state.crawlers[id.slice(2)];
    return !!c && !c.absent && c.hp > 0;
  }
  const m = state.encounter?.monsters[id];
  return !!m && !m.down && !m.hidden;
}

/**
 * Apply one change. `action.by` is 'gm' or a phone's device id. `idx` comes from indexPack(pack).
 * Returns { state, fx, error }; on error the state is returned unchanged.
 */
export function reduce(prev, idx, action, now = Date.now()) {
  const by = action.by ?? 'gm';
  if (by !== 'gm' && !PLAYER_TYPES.has(action.type)) return { state: prev, fx: [], error: `${action.type} is GM-only` };
  const s = structuredClone(prev);
  const fx = [];
  const fail = (error) => ({ state: prev, fx: [], error });
  const id = (prefix) => `${prefix}${(s.seq += 1)}`;
  const log = (text) => { s.log.push({ t: now, text }); if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG); };
  const emit = (e) => fx.push({ id: id('fx'), at: now, ...e });
  const crawlerDef = (cid) => idx.crawlers.get(cid);
  const live = (cid) => s.crawlers[cid];
  // A phone may only act for the crawler it has claimed.
  const owns = (cid) => by === 'gm' || (live(cid) && live(cid).claimedBy === by);
  const itemName = (itemId) => idx.items.get(itemId)?.name ?? itemId;
  const targetName = (tid) => describeTarget(s, idx, tid)?.name ?? 'someone';

  function addItem(cid, itemId, qty = 1) {
    const inv = live(cid).inventory;
    const slot = inv.find((x) => x.itemId === itemId);
    if (slot) slot.qty += qty;
    else inv.push({ itemId, qty, equipped: false });
  }
  function removeItem(cid, itemId, qty = 1) {
    const inv = live(cid).inventory;
    const i = inv.findIndex((x) => x.itemId === itemId);
    if (i < 0) return false;
    inv[i].qty -= qty;
    if (inv[i].qty <= 0) inv.splice(i, 1);
    return true;
  }
  function setHp(tid, hp) {
    const t = describeTarget(s, idx, tid);
    if (!t) return null;
    const next = Math.max(0, Math.min(t.maxHp, hp));
    if (t.kind === 'crawler') live(t.crawlerId).hp = next;
    else { s.encounter.monsters[tid].hp = next; s.encounter.monsters[tid].down = next <= 0; }
    if (next <= 0 && !t.down) { emit({ kind: 'down', targetId: tid, name: t.name }); log(`${t.name} is down!`); }
    return { ...t, hp: next, change: next - t.hp };
  }
  function requestRoll(r) {
    parseDice(r.expr); // throws on a bad expression before it reaches a phone
    const roll = { id: id('r'), crawlerId: null, purpose: 'check', status: 'waiting', result: null, decided: false, at: now, ...r };
    s.rolls.push(roll);
    return roll;
  }
  function pruneRolls() {
    const done = s.rolls.filter((r) => r.status === 'done' && r.decided);
    if (done.length > MAX_DONE_ROLLS) {
      const drop = new Set(done.slice(0, done.length - MAX_DONE_ROLLS).map((r) => r.id));
      s.rolls = s.rolls.filter((r) => !drop.has(r.id));
    }
  }
  const rollerName = (roll) => (roll.crawlerId ? crawlerDef(roll.crawlerId)?.name : roll.rollerName) || 'GM';

  try {
    switch (action.type) {
      // ------------------------------------------------------------------ players joining
      case 'claim': {
        const c = live(action.crawlerId);
        if (!c) return fail('no such crawler');
        if (by === 'gm') return fail('claim comes from a phone');
        for (const other of Object.values(s.crawlers)) if (other.claimedBy === by) other.claimedBy = null;
        c.claimedBy = by;
        c.absent = false;
        emit({ kind: 'joined', crawlerId: action.crawlerId, name: crawlerDef(action.crawlerId).name });
        log(`${crawlerDef(action.crawlerId).name} joined from a phone`);
        break;
      }
      case 'release': {
        const c = live(action.crawlerId);
        if (!c || !owns(action.crawlerId)) return fail('not your crawler');
        c.claimedBy = null;
        break;
      }
      case 'absent': {
        const c = live(action.crawlerId);
        if (!c) return fail('no such crawler');
        c.absent = !!action.absent;
        log(`${crawlerDef(action.crawlerId).name} is ${c.absent ? 'sitting out' : 'back in'}`);
        break;
      }

      // ------------------------------------------------------------------ scene, screens, timer
      case 'set-scene':
        if (!idx.scenes.has(action.sceneId)) return fail('no such scene');
        s.sceneId = action.sceneId;
        log(`Scene: ${idx.scenes.get(action.sceneId).title}`);
        break;
      case 'tv':
        s.tv = { mode: action.mode };
        break;
      case 'table':
        s.table = { mode: action.mode, npcId: action.npcId ?? null, line: action.line ?? '' };
        break;
      case 'timer':
        s.timer = action.clear ? null : { endsAt: now + Math.round(action.minutes * 60000), label: action.label || 'Time left' };
        break;

      // ------------------------------------------------------------------ show moments
      case 'announce': {
        const title = action.title || 'Attention, crawlers';
        emit({ kind: 'announce', title, text: action.text || '' });
        s.feed.push({ t: now, kind: 'announce', title, text: action.text || '' });
        if (s.feed.length > 30) s.feed.shift();
        log(`Announcement: ${title}`);
        break;
      }
      case 'award-achievement': {
        const base = action.achievementId ? idx.achievements.get(action.achievementId) : action;
        if (!base?.title) return fail('achievement needs a title');
        const names = [];
        for (const cid of action.crawlerIds || []) {
          if (!live(cid)) continue;
          live(cid).achievements.push({ id: id('a'), title: base.title, text: base.text || '', reward: base.reward || '', t: now });
          names.push(crawlerDef(cid).name);
        }
        if (!names.length) return fail('pick at least one crawler');
        emit({ kind: 'achievement', crawlerIds: action.crawlerIds, names, title: base.title, text: base.text || '', reward: base.reward || '' });
        log(`Achievement "${base.title}" → ${names.join(', ')}`);
        break;
      }
      case 'give-loot': {
        const box = idx.lootBoxes.get(action.lootBoxId);
        if (!box || !live(action.crawlerId)) return fail('no such loot box or crawler');
        live(action.crawlerId).pendingLoot.push({ id: id('l'), lootBoxId: box.id });
        emit({ kind: 'loot-given', crawlerId: action.crawlerId, name: crawlerDef(action.crawlerId).name, box: box.name, tier: box.tier });
        log(`${crawlerDef(action.crawlerId).name} received a ${box.name}`);
        break;
      }
      case 'open-loot': {
        if (!owns(action.crawlerId)) return fail('not your crawler');
        const c = live(action.crawlerId);
        const i = c.pendingLoot.findIndex((x) => x.id === action.pendingId);
        if (i < 0) return fail('that box is already open');
        const box = idx.lootBoxes.get(c.pendingLoot[i].lootBoxId);
        c.pendingLoot.splice(i, 1);
        const items = (box?.items || []).map((x) => ({ itemId: x.itemId, qty: x.qty ?? 1, name: itemName(x.itemId), rarity: idx.items.get(x.itemId)?.rarity || '' }));
        for (const x of items) addItem(action.crawlerId, x.itemId, x.qty);
        emit({ kind: 'loot-open', crawlerId: action.crawlerId, name: crawlerDef(action.crawlerId).name, box: box?.name ?? 'Loot box', tier: box?.tier, items });
        log(`${crawlerDef(action.crawlerId).name} opened ${box?.name}: ${items.map((x) => `${x.qty}× ${x.name}`).join(', ') || 'nothing!'}`);
        break;
      }
      case 'boss-intro': {
        const m = idx.monsters.get(action.monsterId);
        if (!m) return fail('no such monster');
        emit({ kind: 'boss', monsterId: m.id, name: m.name, portrait: m.portrait || '', title: m.boss?.title || 'Boss', intro: m.boss?.intro || m.description || '' });
        break;
      }

      // ------------------------------------------------------------------ gear
      case 'give-item':
        if (!live(action.crawlerId) || !idx.items.has(action.itemId)) return fail('no such crawler or item');
        addItem(action.crawlerId, action.itemId, action.qty || 1);
        log(`${crawlerDef(action.crawlerId).name} got ${itemName(action.itemId)}`);
        break;
      case 'remove-item':
        if (!live(action.crawlerId) || !removeItem(action.crawlerId, action.itemId, action.qty || 1)) return fail('item not in inventory');
        break;
      case 'equip': {
        if (!owns(action.crawlerId)) return fail('not your crawler');
        const slot = live(action.crawlerId).inventory.find((x) => x.itemId === action.itemId);
        if (!slot) return fail('item not in inventory');
        slot.equipped = !!action.equipped;
        break;
      }

      // ------------------------------------------------------------------ health, mana, effects
      case 'hp': {
        const t = describeTarget(s, idx, action.targetId);
        if (!t) return fail('no such target');
        const r = setHp(action.targetId, action.set ?? t.hp + action.delta);
        if (r.change < 0) emit({ kind: 'damage', targetId: r.id, name: r.name, amount: -r.change });
        if (r.change > 0) emit({ kind: 'heal', targetId: r.id, name: r.name, amount: r.change });
        break;
      }
      case 'mana': {
        const c = live(action.crawlerId);
        const def = crawlerDef(action.crawlerId);
        if (!c) return fail('no such crawler');
        c.mana = Math.max(0, Math.min(def.mana?.max ?? 0, c.mana + action.delta));
        break;
      }
      case 'effect-add': {
        const list = effectList(s, action.targetId, action.kind);
        if (!list || !String(action.text || '').trim()) return fail('no such target');
        list.push(String(action.text).trim());
        break;
      }
      case 'effect-remove': {
        const list = effectList(s, action.targetId, action.kind);
        if (!list) return fail('no such target');
        list.splice(action.index, 1);
        break;
      }

      // ------------------------------------------------------------------ encounters
      case 'encounter-start': {
        const scene = idx.scenes.get(action.sceneId);
        const enc = scene?.encounters?.find((e) => e.id === action.encounterId);
        const groups = enc ? enc.monsters : action.monsters;
        if (!groups) return fail('no such encounter');
        s.encounter = { label: enc?.label || action.label || 'Fight!', round: 1, turn: 0, order: [], monsters: {} };
        for (const [cid, c] of Object.entries(s.crawlers)) if (!c.absent) s.encounter.order.push(crawlerTarget(cid));
        for (const g of groups) addMonsters(g.monsterId, g.count ?? 1);
        s.table = { mode: 'encounter', npcId: null, line: '' };
        s.tv = { mode: 'scene' };
        emit({ kind: 'encounter', label: s.encounter.label });
        log(`Encounter: ${s.encounter.label}`);
        break;
      }
      case 'encounter-add':
        if (!s.encounter) return fail('no encounter running');
        if (!idx.monsters.has(action.monsterId)) return fail('no such monster');
        addMonsters(action.monsterId, action.count ?? 1);
        break;
      case 'encounter-remove': {
        if (!s.encounter) return fail('no encounter running');
        const cur = currentTurnId(s);
        delete s.encounter.monsters[action.targetId];
        s.encounter.order = s.encounter.order.filter((x) => x !== action.targetId);
        keepTurnOn(cur);
        break;
      }
      case 'encounter-end':
        if (s.encounter) log(`Encounter over after ${s.encounter.round} round(s)`);
        s.encounter = null;
        s.table = { mode: 'idle', npcId: null, line: '' };
        s.queue = s.queue.filter((q) => q.status === 'pending' && q.action.kind === 'other');
        s.rolls = s.rolls.filter((r) => r.status === 'waiting' && r.purpose === 'check');
        break;
      case 'turn-next':
      case 'turn-prev': {
        const enc = s.encounter;
        if (!enc || !enc.order.length) return fail('no encounter running');
        const step = action.type === 'turn-next' ? 1 : -1;
        for (let i = 0; i < enc.order.length; i += 1) {
          enc.turn += step;
          if (enc.turn >= enc.order.length) { enc.turn = 0; enc.round += 1; }
          if (enc.turn < 0) { enc.turn = enc.order.length - 1; enc.round = Math.max(1, enc.round - 1); }
          if (canAct(s, enc.order[enc.turn])) break;
        }
        const t = describeTarget(s, idx, currentTurnId(s));
        if (t) emit({ kind: 'turn', targetId: t.id, name: t.name, round: enc.round });
        break;
      }
      case 'turn-set': {
        const enc = s.encounter;
        if (!enc) return fail('no encounter running');
        const i = enc.order.indexOf(action.targetId);
        if (i < 0) return fail('not in this fight');
        enc.turn = i;
        const t = describeTarget(s, idx, action.targetId);
        emit({ kind: 'turn', targetId: t.id, name: t.name, round: enc.round });
        break;
      }
      case 'order-move': {
        const enc = s.encounter;
        if (!enc) return fail('no encounter running');
        const cur = currentTurnId(s);
        const i = enc.order.indexOf(action.targetId);
        const j = i + action.dir;
        if (i < 0 || j < 0 || j >= enc.order.length) break;
        [enc.order[i], enc.order[j]] = [enc.order[j], enc.order[i]];
        keepTurnOn(cur);
        break;
      }

      // ------------------------------------------------------------------ actions from phones
      case 'submit': {
        const cid = action.crawlerId;
        if (!owns(cid)) return fail('not your crawler');
        const a = action.action || {};
        const def = crawlerDef(cid);
        let summary;
        if (a.kind === 'attack') {
          const atk = def.attacks?.[a.attack];
          if (!atk) return fail('no such attack');
          if (!describeTarget(s, idx, a.targetId)) return fail('pick a target');
          summary = `${atk.name} → ${targetName(a.targetId)}`;
        } else if (a.kind === 'item') {
          if (!live(cid).inventory.some((x) => x.itemId === a.itemId)) return fail('item not in inventory');
          summary = `Use ${itemName(a.itemId)}${a.targetId ? ` → ${targetName(a.targetId)}` : ''}`;
        } else if (a.kind === 'other') {
          const text = String(a.text || '').trim().slice(0, 280);
          if (!text) return fail('say what you do');
          a.text = text;
          summary = text;
        } else return fail('unknown action');
        s.queue = s.queue.filter((q) => !(q.crawlerId === cid && q.status === 'pending'));
        s.queue.push({ id: id('q'), crawlerId: cid, action: a, summary, status: 'pending', at: now });
        emit({ kind: 'submitted', crawlerId: cid, name: def.name, summary });
        break;
      }
      case 'cancel-submit':
        if (!owns(action.crawlerId)) return fail('not your crawler');
        s.queue = s.queue.filter((q) => !(q.crawlerId === action.crawlerId && q.status === 'pending'));
        break;
      case 'resolve-queue': {
        const q = s.queue.find((x) => x.id === action.queueId);
        if (!q) return fail('no such action');
        if (q.action.kind !== 'attack') return fail('only attacks roll automatically');
        const atk = crawlerDef(q.crawlerId).attacks[q.action.attack];
        q.status = 'rolling';
        requestRoll({ crawlerId: q.crawlerId, label: `${atk.name}: to hit ${targetName(q.action.targetId)}`, expr: toHitExpr(idx, atk), purpose: 'to-hit', queueId: q.id, attackerId: crawlerTarget(q.crawlerId), targetId: q.action.targetId, attack: { name: atk.name, damage: atk.damage } });
        break;
      }
      case 'finish-queue': {
        const q = s.queue.find((x) => x.id === action.queueId);
        if (!q) return fail('no such action');
        if (action.consume && q.action.kind === 'item') removeItem(q.crawlerId, q.action.itemId, 1);
        s.queue = s.queue.filter((x) => x.id !== q.id);
        log(`${crawlerDef(q.crawlerId).name}: ${q.summary}${action.note ? ` (${action.note})` : ''}`);
        break;
      }
      case 'monster-attack': {
        const m = s.encounter?.monsters[action.attackerId];
        const atk = m && idx.monsters.get(m.monsterId)?.attacks?.[action.attack];
        if (!atk) return fail('no such monster attack');
        if (!describeTarget(s, idx, action.targetId)) return fail('pick a target');
        requestRoll({ crawlerId: null, rollerName: m.name, label: `${m.name} · ${atk.name}: to hit ${targetName(action.targetId)}`, expr: toHitExpr(idx, atk), purpose: 'to-hit', attackerId: action.attackerId, targetId: action.targetId, attack: { name: atk.name, damage: atk.damage } });
        break;
      }

      // ------------------------------------------------------------------ rolls
      case 'request-roll': {
        if (action.crawlerId && !live(action.crawlerId)) return fail('no such crawler');
        const r = requestRoll({ crawlerId: action.crawlerId || null, label: action.label || 'Roll', expr: action.expr, purpose: 'check' });
        if (r.crawlerId) emit({ kind: 'roll-request', crawlerId: r.crawlerId, name: crawlerDef(r.crawlerId).name, label: r.label });
        break;
      }
      case 'roll-result': {
        const r = s.rolls.find((x) => x.id === action.rollId);
        if (!r || r.status !== 'waiting') return fail('that roll is already done');
        if (by !== 'gm' && (!r.crawlerId || !owns(r.crawlerId))) return fail('not your roll');
        const result = scoreFaces(parseDice(r.expr), action.values);
        r.result = { ...result, physical: !!action.physical };
        r.status = 'done';
        if (r.purpose === 'check') r.decided = action.decided ?? false;
        emit({ kind: 'roll', rollId: r.id, crawlerId: r.crawlerId, name: rollerName(r), label: r.label, expr: r.expr, faces: result.faces, mod: result.mod, total: result.total, natural: result.natural, physical: !!action.physical });
        log(`${rollerName(r)} rolled ${result.total} (${r.label})${action.physical ? ' with real dice' : ''}`);
        break;
      }
      case 'cancel-roll': {
        const r = s.rolls.find((x) => x.id === action.rollId);
        s.rolls = s.rolls.filter((x) => x.id !== action.rollId);
        const q = r?.queueId && s.queue.find((x) => x.id === r.queueId);
        if (q) q.status = 'pending';
        break;
      }
      case 'dismiss-roll': {
        const r = s.rolls.find((x) => x.id === action.rollId);
        if (r) r.decided = true;
        break;
      }
      case 'decide-hit': {
        const r = s.rolls.find((x) => x.id === action.rollId);
        if (!r || r.purpose !== 'to-hit' || r.status !== 'done' || r.decided) return fail('nothing to decide');
        r.decided = true;
        const attacker = describeTarget(s, idx, r.attackerId);
        const target = describeTarget(s, idx, r.targetId);
        emit({ kind: action.hit ? 'hit' : 'miss', attacker: attacker?.name ?? 'Someone', target: target?.name ?? 'someone', targetId: r.targetId });
        if (action.hit) {
          requestRoll({ crawlerId: r.crawlerId, rollerName: r.rollerName, label: `${r.attack.name}: damage to ${target?.name ?? 'target'}`, expr: r.attack.damage, purpose: 'damage', queueId: r.queueId, attackerId: r.attackerId, targetId: r.targetId, attack: r.attack });
        } else {
          log(`${attacker?.name} missed ${target?.name}`);
          if (r.queueId) s.queue = s.queue.filter((x) => x.id !== r.queueId);
        }
        break;
      }
      case 'apply-damage': {
        const r = action.rollId && s.rolls.find((x) => x.id === action.rollId);
        const targetId = action.targetId ?? r?.targetId;
        const amount = Math.max(0, Math.round(Number(action.amount) || 0));
        const t = describeTarget(s, idx, targetId);
        if (!t) return fail('no such target');
        const res = setHp(targetId, t.hp - amount);
        emit({ kind: 'damage', targetId, name: t.name, amount, attacker: r ? describeTarget(s, idx, r.attackerId)?.name : undefined });
        log(`${t.name} took ${amount} damage (${res.hp}/${t.maxHp})`);
        if (r) {
          r.decided = true;
          if (r.queueId) s.queue = s.queue.filter((x) => x.id !== r.queueId);
        }
        break;
      }
      default:
        return fail(`unknown change "${action.type}"`);
    }
  } catch (e) {
    return fail(e.message);
  }

  pruneRolls();
  s.rev += 1;
  return { state: s, fx };

  // -- helpers that need the working copy
  function addMonsters(monsterId, count) {
    const def = idx.monsters.get(monsterId);
    if (!def) throw new Error(`unknown monster "${monsterId}"`);
    const existing = Object.values(s.encounter.monsters).filter((m) => m.monsterId === monsterId).length;
    for (let i = 0; i < count; i += 1) {
      const mid = id('m');
      const n = existing + i + 1;
      const numbered = count > 1 || existing > 0;
      s.encounter.monsters[mid] = { id: mid, monsterId, name: numbered ? `${def.name} ${n}` : def.name, hp: def.health.max, maxHp: def.health.max, buffs: [], debuffs: [], down: false, hidden: false };
      s.encounter.order.push(mid);
    }
  }
  function keepTurnOn(curId) {
    const enc = s.encounter;
    const i = curId ? enc.order.indexOf(curId) : -1;
    enc.turn = i >= 0 ? i : Math.min(enc.turn, Math.max(0, enc.order.length - 1));
  }
}

function effectList(s, targetId, kind) {
  const key = kind === 'debuff' ? 'debuffs' : 'buffs';
  if (targetId?.startsWith('c:')) return s.crawlers[targetId.slice(2)]?.[key] ?? null;
  return s.encounter?.monsters[targetId]?.[key] ?? null;
}

export { indexPack };
