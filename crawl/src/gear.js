// Dynamic gear, stats, weapon attacks, granted skills, slot rules, and Floor-capped custom items.
// Pure: no DOM. Used by state.js (combat & equip), view.js (live character sheets), and aigm.js.

import { STAT_KEYS } from './pack.js';
import { DEFAULT_STAT_MODS, statModFor } from './rules.js';
import { withMod } from './dice.js';

const SINGLE_SLOTS = new Set(['head', 'torso', 'arms', 'legs', 'feet']);
const MAX_ACCESSORIES = 10;
const ALLOWED_AI_DICE = new Set(['1d4', '1d6', '1d8']);
const ALLOWED_AI_RARITIES = new Set(['common', 'uncommon', 'rare']);
const DAMAGE_TYPES = ['bludgeoning', 'piercing', 'slashing', 'fire', 'cold', 'lightning', 'acid', 'poison', 'psychic', 'force'];

/** Look up an item definition from the pack OR state.customItems. */
export function getItemDef(state, idx, itemId) {
  if (!itemId) return null;
  return idx?.items?.get(itemId) || state?.customItems?.[itemId] || null;
}

/** Determine which official DCC gear slot an item occupies. */
export function slotOfItem(it) {
  if (!it) return 'accessories';
  const explicit = String(it.slot || '').toLowerCase();
  if (SINGLE_SLOTS.has(explicit) || explicit === 'hands' || explicit === 'accessories') return explicit;
  const nm = `${it.name || ''} ${it.kind || ''}`.toLowerCase();
  if (it.kind === 'weapon' || it.attack) return 'hands';
  if (/helmet|hat|crown|glasses|tiara|hood\b|bandana|mask/.test(nm)) return 'head';
  if (/gloves|gauntlet|bracer|sleeve/.test(nm)) return 'arms';
  if (/boots|shoes|socks|sandals|slippers|crocs/.test(nm)) return 'feet';
  if (/pants|jeans|shorts|boxers|leggings|skirt/.test(nm)) return 'legs';
  if (/collar|bell|ring|necklace|ribbon|patch|charm|amulet|harness|bracelet|earring/.test(nm)) return 'accessories';
  if (it.kind === 'armor' || it.kind === 'apparel') return 'torso';
  return 'accessories';
}

export function isTwoHanded(it) {
  return !!it?.twoHanded || /\btwo[- ]?hands?\b/i.test(String(it?.text || ''));
}

/**
 * Enforce slot rules when equipping `targetItemId` inside `inventory` (mutates inventory slots in place).
 * - Single-wear slots (head/torso/arms/legs/feet): swaps out any other equipped item in that slot.
 * - Hands: two-handed unequips other hands items; one-handed unequips two-handed (allows up to 2 one-handed).
 * - Accessories: allows up to 10 equipped accessories.
 */
export function applyEquipSlotRules(inventory, targetItemId, equipped, resolveItem) {
  const slot = inventory.find((x) => x.itemId === targetItemId);
  if (!slot) return { ok: false, error: 'item not in inventory' };
  if (!equipped) {
    slot.equipped = false;
    return { ok: true, unequipped: [] };
  }
  const it = resolveItem(targetItemId);
  const targetSlot = slotOfItem(it);
  const unequipped = [];

  if (SINGLE_SLOTS.has(targetSlot)) {
    for (const other of inventory) {
      if (other.itemId !== targetItemId && other.equipped && slotOfItem(resolveItem(other.itemId)) === targetSlot) {
        other.equipped = false;
        unequipped.push(other.itemId);
      }
    }
  } else if (targetSlot === 'hands') {
    const twoH = isTwoHanded(it);
    const held = inventory.filter((other) => other.itemId !== targetItemId && other.equipped && slotOfItem(resolveItem(other.itemId)) === 'hands');
    if (twoH) {
      for (const other of held) { other.equipped = false; unequipped.push(other.itemId); }
    } else {
      for (const other of held) {
        if (isTwoHanded(resolveItem(other.itemId))) { other.equipped = false; unequipped.push(other.itemId); }
      }
      const stillHeld = held.filter((other) => other.equipped);
      while (stillHeld.length >= 2) {
        const drop = stillHeld.shift();
        drop.equipped = false;
        unequipped.push(drop.itemId);
      }
    }
  } else if (targetSlot === 'accessories') {
    const acc = inventory.filter((other) => other.itemId !== targetItemId && other.equipped && slotOfItem(resolveItem(other.itemId)) === 'accessories');
    if (acc.length >= MAX_ACCESSORIES) {
      return { ok: false, error: `Accessories full (max ${MAX_ACCESSORIES}). Unequip one first.` };
    }
  }

  slot.equipped = true;
  return { ok: true, unequipped };
}

/** Extract DR bonus from an item (explicit `it.dr` or `"DR 1"` in its text). */
export function itemDr(it) {
  if (!it) return 0;
  if (Number.isFinite(Number(it.dr))) return Number(it.dr);
  const m = /\bDR\s*\+?(\d+)\b/i.exec(String(it.text || ''));
  return m ? Number(m[1]) : 0;
}

/** Extract Evade bonus from an item (explicit `it.evade` or `"+1 Evade"` in its text). */
export function itemEvade(it) {
  if (!it) return 0;
  if (Number.isFinite(Number(it.evade))) return Number(it.evade);
  const m = /([+-]\d+)\s+(?:to\s+)?evade\b/i.exec(String(it.text || ''));
  return m ? Number(m[1]) : 0;
}

/** Extract stat score bonuses (`{ str, int, con, dex, cha }`) from an item. */
export function itemStatMods(it) {
  const out = {};
  if (!it) return out;
  if (it.statMods && typeof it.statMods === 'object') {
    for (const k of STAT_KEYS) {
      const v = Number(it.statMods[k]);
      if (Number.isFinite(v) && v !== 0) out[k] = v;
    }
    return out;
  }
  const text = String(it.text || '');
  for (const k of STAT_KEYS) {
    const re = new RegExp(`([+-]\\d+)\\s+(?:to\\s+)?${k}\\b`, 'i');
    const m = re.exec(text);
    if (m) out[k] = Number(m[1]);
  }
  return out;
}

const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function matchesAttackName(attackName, itemName) {
  const a = normName(attackName);
  const b = normName(itemName);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  // Also match parenthetical aliases like "Knife (Dagger)" against "Knife" or "Dagger"
  const parts = b.split(' ').filter((w) => w.length >= 4);
  return parts.some((w) => a.split(' ').includes(w));
}

/** Match a weapon item to the crawler's best weapon skill rank (0 if untrained). */
function weaponSkillRank(skills, item) {
  const hay = `${item.name || ''} ${item.text || ''} ${item.attack?.skill || ''}`.toLowerCase();
  const explicit = String(item.attack?.skill || '').toLowerCase();
  const families = [
    ['knife', 'dagger', 'shiv', 'dirk', 'blade'],
    ['sword', 'longsword', 'katana', 'machete', 'saber', 'scimitar'],
    ['axe', 'hatchet', 'cleaver'],
    ['club', 'bat', 'mace', 'hammer', 'maul', 'sledgehammer', 'bludgeon', 'tire iron'],
    ['spear', 'polearm', 'halberd', 'staff', 'javelin'],
    ['bow', 'crossbow', 'archery'],
    ['handgun', 'pistol', 'shotgun', 'rifle', 'firearm', 'gun'],
    ['shuriken', 'thrown', 'throwing'],
  ];
  let best = 0;
  for (const sk of skills || []) {
    const sn = String(sk.name || '').toLowerCase();
    if (!sn) continue;
    if (explicit && sn === explicit) return Number(sk.rank) || 0;
    if (hay.includes(sn)) best = Math.max(best, Number(sk.rank) || 0);
    for (const fam of families) {
      if (fam.some((w) => hay.includes(w)) && fam.some((w) => sn.includes(w))) {
        best = Math.max(best, Number(sk.rank) || 0);
      }
    }
  }
  return best;
}

/** Parse a weapon item into a live DCC Attack entry using the crawler's effective stats & skills. */
export function attackFromWeapon(item, statsMap, skills) {
  if (!item || (item.kind !== 'weapon' && !item.attack)) return null;
  const spec = item.attack && typeof item.attack === 'object' ? item.attack : {};
  const text = String(item.text || '');

  // Hit stat: explicit > "DEX to hit" / ranged / knife / dagger / bow / gun > STR
  let hitStat = STAT_KEYS.includes(spec.hitStat) ? spec.hitStat : '';
  if (!hitStat) {
    const hm = /\b(str|int|con|dex|cha)\s+to\s+hit\b/i.exec(text);
    if (hm) hitStat = hm[1].toLowerCase();
    else if (/\b(bow|crossbow|handgun|pistol|shotgun|rifle|shuriken|knife|dagger|dirk|shiv|javelin|thrown)\b/i.test(`${item.name} ${text}`)) hitStat = 'dex';
    else hitStat = 'str';
  }
  const hitMod = statsMap?.[hitStat]?.mod ?? 0;
  const rank = Number.isFinite(spec.rank) ? Number(spec.rank) : weaponSkillRank(skills, item);

  // Damage expression: explicit `spec.damage` or parse "1d4 + STR" / "1d8" from text
  let damage = spec.damage || '';
  if (!damage) {
    const dm = /(\d*d\d+)(?:\s*\+\s*(str|int|con|dex|cha|\d+))?/i.exec(text);
    if (dm) {
      const dice = dm[1].toLowerCase().startsWith('d') ? `1${dm[1].toLowerCase()}` : dm[1].toLowerCase();
      const tail = dm[2] ? dm[2].toLowerCase() : '';
      if (STAT_KEYS.includes(tail)) damage = withMod(dice, statsMap?.[tail]?.mod ?? 0);
      else if (tail && Number.isFinite(Number(tail))) damage = withMod(dice, Number(tail));
      else damage = dice;
    } else {
      damage = withMod('1d4', statsMap?.str?.mod ?? 0);
    }
  } else if (/\b(str|int|con|dex|cha)\b/i.test(damage)) {
    damage = damage.replace(/\b(str|int|con|dex|cha)\b/gi, (m) => String(statsMap?.[m.toLowerCase()]?.mod ?? 0));
    const simp = /^(\d*d\d+)\s*\+\s*(\d+)$/i.exec(damage.replace(/\s+/g, ''));
    if (simp) damage = withMod(simp[1], Number(simp[2]));
  }

  // Range in feet (if ranged/thrown)
  let range = Number.isFinite(spec.range) ? Number(spec.range) : null;
  if (range === null) {
    const rm = /(\d+)\s*ft\b/i.exec(text);
    if (rm) range = Number(rm[1]);
  }

  // Damage type
  let type = spec.type || null;
  if (!type) {
    const lower = text.toLowerCase();
    type = DAMAGE_TYPES.find((t) => lower.includes(t)) || null;
  }

  return {
    name: spec.name || item.name,
    rank,
    statMod: hitMod,
    damage,
    effects: spec.effects || text || (range ? `Range ${range} ft` : 'Melee'),
    type,
    icon: item.icon || null,
    range,
    fromItem: item.id,
    fromItemName: item.name,
  };
}

/**
 * Compute a crawler's live effective stats, armor (DR), evade, attacks, and skills after
 * applying equipped gear bonuses (without double-counting starting gear baked into `def`).
 */
export function effectiveCrawler(def, live, state, idx) {
  if (!def) return null;
  const inv = live?.inventory || [];
  const resolve = (id) => getItemDef(state, idx, id);
  const baseEquippedIds = new Set((def.inventory || []).filter((s) => s.equipped).map((s) => s.itemId));
  const curEquippedIds = new Set(inv.filter((s) => s.equipped).map((s) => s.itemId));

  const sumGear = (idSet) => {
    let dr = 0;
    let evade = 0;
    const stats = Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
    for (const id of idSet) {
      const it = resolve(id);
      if (!it) continue;
      dr += itemDr(it);
      evade += itemEvade(it);
      const sm = itemStatMods(it);
      for (const k of STAT_KEYS) stats[k] += sm[k] || 0;
    }
    return { dr, evade, stats };
  };

  const baseG = sumGear(baseEquippedIds);
  const curG = sumGear(curEquippedIds);
  const statTable = Array.isArray(idx?.rules?.statMods) ? idx.rules.statMods : DEFAULT_STAT_MODS;

  // Effective stats: unenhanced stays untouched; enhanced reflects newly equipped gear deltas
  const stats = {};
  for (const k of STAT_KEYS) {
    const b = def.stats?.[k] || {};
    const delta = curG.stats[k] - baseG.stats[k];
    const unenhanced = b.unenhanced ?? b.enhanced ?? 0;
    const baseEnh = b.enhanced ?? unenhanced;
    const enhanced = Math.max(0, baseEnh + delta);
    let mod = b.mod ?? 0;
    if (delta !== 0) {
      const prevFromTable = statModFor(baseEnh, statTable);
      const nextFromTable = statModFor(enhanced, statTable);
      if (prevFromTable !== null && nextFromTable !== null && nextFromTable !== prevFromTable) {
        mod = (b.mod ?? 0) + (nextFromTable - prevFromTable);
      } else {
        // Guarantee a +1 stat item feels tangible on Floor 1 even between table thresholds
        mod = (b.mod ?? 0) + delta;
      }
    }
    stats[k] = { ...b, enhanced, unenhanced, mod, gearBonus: curG.stats[k] };
  }

  const baseDexMod = def.stats?.dex?.mod ?? 0;
  const dexModDelta = (stats.dex?.mod ?? 0) - baseDexMod;
  const armor = Math.max(0, (def.armor ?? 0) + (curG.dr - baseG.dr));
  const evade = (def.evade ?? 0) + dexModDelta + (curG.evade - baseG.evade);

  // Effective skills: base skills + skills granted by currently equipped items
  const skills = (def.skills || []).map((k) => ({ ...k }));
  const skillIndex = new Map(skills.map((k, i) => [k.name.toLowerCase(), i]));
  for (const slot of inv) {
    if (!slot.equipped) continue;
    const it = resolve(slot.itemId);
    if (!Array.isArray(it?.grantsSkills)) continue;
    for (const gs of it.grantsSkills) {
      const name = String(gs?.name || '').trim();
      if (!name) continue;
      const rank = Math.max(1, Math.min(5, Math.round(Number(gs.rank) || 1)));
      const stat = STAT_KEYS.includes(gs.stat) ? gs.stat : '';
      const key = name.toLowerCase();
      if (skillIndex.has(key)) {
        const existing = skills[skillIndex.get(key)];
        existing.rank = Math.max(Number(existing.rank) || 0, rank);
        existing.fromItem = it.name;
        if (gs.notes) existing.notes = [existing.notes, `${it.name}: ${gs.notes}`].filter(Boolean).join(' · ');
      } else {
        skillIndex.set(key, skills.length);
        skills.push({
          name,
          rank,
          stat,
          type: gs.type || (stat ? 'Unopposed' : 'Passive'),
          notes: gs.notes || `Granted by ${it.name}`,
          fromItem: it.name,
        });
      }
    }
  }

  // Effective attacks: base attacks + attacks generated from newly equipped weapons
  const attacks = (def.attacks || []).map((a) => ({ ...a }));
  for (const slot of inv) {
    if (!slot.equipped) continue;
    const it = resolve(slot.itemId);
    if (!it || (it.kind !== 'weapon' && !it.attack)) continue;
    if (attacks.some((a) => matchesAttackName(a.name, it.name))) continue;
    const derived = attackFromWeapon(it, stats, skills);
    if (derived) attacks.push(derived);
  }

  return { stats, armor, evade, attacks, skills, gearDr: curG.dr, gearEvade: curG.evade };
}

/**
 * Sanitize and floor-cap a custom item invented by the AI GM (`create-item` action).
 * Keeps Floor 1 loot fun, flavorful, and balanced (no +10 god-swords on Floor 1!).
 */
export function sanitizeCustomItem(raw, { floor = 1, idPrefix = 'ai' } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const name = str(raw.name, 60);
  if (!name) return null;
  const kind = ['weapon', 'armor', 'consumable', 'misc'].includes(raw.kind) ? raw.kind : 'misc';
  const rarityRaw = str(raw.rarity || 'uncommon', 20).toLowerCase();
  const rarity = ALLOWED_AI_RARITIES.has(rarityRaw) ? rarityRaw : 'uncommon';
  const maxBonus = Math.max(1, Math.min(2, Math.floor(floor)));
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'item';
  const id = str(raw.id, 48).replace(/[^a-zA-Z0-9_-]/g, '') || `${idPrefix}-${slug}`;

  const item = {
    id,
    name,
    kind,
    rarity,
    icon: str(raw.icon, 6) || (kind === 'weapon' ? '🗡️' : kind === 'armor' ? '🛡️' : kind === 'consumable' ? '🧪' : '✨'),
    text: str(raw.text, 220),
    equippable: kind === 'weapon' || kind === 'armor' || !!raw.equippable,
    usable: kind === 'consumable' || !!raw.usable,
    custom: true,
  };
  if (raw.slot) {
    const sl = String(raw.slot).toLowerCase();
    if (SINGLE_SLOTS.has(sl) || sl === 'hands' || sl === 'accessories') item.slot = sl;
  }
  if (Number.isFinite(Number(raw.dr)) && Number(raw.dr) > 0) {
    item.dr = Math.min(maxBonus, Math.round(Number(raw.dr)));
  }
  if (Number.isFinite(Number(raw.evade)) && Number(raw.evade) > 0) {
    item.evade = Math.min(maxBonus, Math.round(Number(raw.evade)));
  }
  if (raw.statMods && typeof raw.statMods === 'object') {
    const sm = {};
    let count = 0;
    for (const k of STAT_KEYS) {
      const v = Math.round(Number(raw.statMods[k]) || 0);
      if (v > 0 && count < 1) {
        sm[k] = Math.min(maxBonus, v);
        count += 1;
      }
    }
    if (Object.keys(sm).length) item.statMods = sm;
  }
  if (kind === 'weapon' || raw.attack) {
    const a = raw.attack && typeof raw.attack === 'object' ? raw.attack : {};
    const rawDice = str(a.damage || raw.damage || '1d4', 20).toLowerCase();
    const dm = /(1d[468])(?:\s*\+\s*(str|int|con|dex|cha|\d+))?/i.exec(rawDice);
    const baseDice = dm && ALLOWED_AI_DICE.has(dm[1]) ? dm[1] : '1d4';
    let dmgStr = baseDice;
    if (dm?.[2]) {
      if (STAT_KEYS.includes(dm[2].toLowerCase())) dmgStr = `${baseDice} + ${dm[2].toUpperCase()}`;
      else dmgStr = `${baseDice}+${Math.min(maxBonus, Math.max(0, Number(dm[2]) || 0))}`;
    } else {
      dmgStr = `${baseDice} + STR`;
    }
    const hitStat = STAT_KEYS.includes(a.hitStat) ? a.hitStat : (STAT_KEYS.includes(raw.hitStat) ? raw.hitStat : 'dex');
    const typeRaw = str(a.type || raw.damageType || 'piercing', 20).toLowerCase();
    const type = DAMAGE_TYPES.includes(typeRaw) ? typeRaw : 'piercing';
    item.attack = {
      hitStat,
      damage: dmgStr,
      type,
      ...(Number.isFinite(Number(a.range)) && Number(a.range) > 0 ? { range: Math.min(150, Math.round(Number(a.range))) } : {}),
    };
  }
  if (Array.isArray(raw.grantsSkills) && raw.grantsSkills.length) {
    const gs = raw.grantsSkills[0];
    const sName = str(gs?.name, 40);
    if (sName) {
      item.grantsSkills = [{
        name: sName,
        rank: Math.min(maxBonus, Math.max(1, Math.round(Number(gs.rank) || 1))),
        stat: STAT_KEYS.includes(gs.stat) ? gs.stat : 'dex',
        type: 'Unopposed',
        notes: str(gs.notes, 120) || `Granted by ${name}`,
      }];
    }
  }
  return item;
}
