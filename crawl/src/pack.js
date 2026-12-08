// Content packs: the adventure, crawlers, monsters, items and show material, as one JSON file.
// The demo pack lives in crawl/demo/. Real book content lives ONLY in the private crawl-content
// folder on the GM's Mac and is never committed to this public repo (see crawl/README.md).
// Pure: no DOM.

import { parseDice } from './dice.js';

export const PACK_FORMAT = 'crawl-pack/1';
export const STAT_KEYS = ['str', 'int', 'con', 'dex', 'cha'];
export const STAT_NAMES = { str: 'Strength', int: 'Intelligence', con: 'Constitution', dex: 'Dexterity', cha: 'Charisma' };

export const DEFAULT_TIERS = {
  bronze: { label: 'Bronze', color: '#c98a4b' },
  silver: { label: 'Silver', color: '#c9d1d9' },
  gold: { label: 'Gold', color: '#f2c94c' },
  platinum: { label: 'Platinum', color: '#9be7ff' },
  legendary: { label: 'Legendary', color: '#ff7ad9' },
};

export const DEFAULT_RULES = { attackDie: '1d20', subtractDR: true };

const LISTS = ['crawlers', 'items', 'monsters', 'npcs', 'scenes', 'announcements', 'achievements', 'lootBoxes'];

/** Look-up tables by id for every list in the pack, plus merged rules and loot tiers. */
export function indexPack(pack) {
  const byId = (list) => new Map((list || []).map((x) => [x.id, x]));
  const idx = {};
  for (const key of LISTS) idx[key] = byId(pack[key]);
  idx.rules = { ...DEFAULT_RULES, ...(pack.rules || {}) };
  idx.tiers = { ...DEFAULT_TIERS, ...(pack.tiers || {}) };
  return idx;
}

/**
 * Check a pack before the game uses it. Errors stop the pack loading; warnings are shown to the
 * GM (mostly "this transcription looks unfinished") but the game still runs.
 */
export function validatePack(pack) {
  const errors = [];
  const warnings = [];
  if (!pack || typeof pack !== 'object') return { ok: false, errors: ['pack is not a JSON object'], warnings };
  if (pack.format !== PACK_FORMAT) errors.push(`format must be "${PACK_FORMAT}" (got ${JSON.stringify(pack.format)})`);
  if (!pack.id) errors.push('pack needs an id');
  if (!pack.title) errors.push('pack needs a title');
  for (const key of LISTS) {
    if (pack[key] === undefined) continue;
    if (!Array.isArray(pack[key])) { errors.push(`${key} must be a list`); continue; }
    const seen = new Set();
    pack[key].forEach((x, i) => {
      if (!x || !x.id) errors.push(`${key}[${i}] has no id`);
      else if (seen.has(x.id)) errors.push(`${key}: id "${x.id}" is used twice`);
      else seen.add(x.id);
    });
  }
  if (!pack.crawlers?.length) errors.push('pack needs at least one crawler');
  if (errors.length) return { ok: false, errors, warnings };

  const idx = indexPack(pack);
  const dice = (where, expr) => {
    try { parseDice(expr); } catch (e) { errors.push(`${where}: ${e.message}`); }
  };
  const item = (where, id) => { if (!idx.items.has(id)) errors.push(`${where}: unknown item "${id}"`); };
  dice('rules.attackDie', idx.rules.attackDie);

  for (const c of pack.crawlers) {
    const w = `crawler "${c.id}"`;
    if (!c.name) errors.push(`${w} has no name`);
    if (!(c.health?.max > 0)) errors.push(`${w}: health.max must be a positive number`);
    for (const k of STAT_KEYS) if (!c.stats?.[k]) warnings.push(`${w}: missing ${STAT_NAMES[k]}`);
    (c.attacks || []).forEach((a, i) => {
      if (!a.name) errors.push(`${w} attack ${i + 1} has no name`);
      dice(`${w} attack "${a.name}" damage`, a.damage);
    });
    (c.inventory || []).forEach((s) => item(`${w} inventory`, s.itemId));
  }
  for (const m of pack.monsters || []) {
    const w = `monster "${m.id}"`;
    if (!m.name) errors.push(`${w} has no name`);
    if (!(m.health?.max > 0)) errors.push(`${w}: health.max must be a positive number`);
    (m.attacks || []).forEach((a) => {
      dice(`${w} attack "${a.name}" damage`, a.damage);
      if (!Number.isFinite(a.toHit)) errors.push(`${w} attack "${a.name}": toHit must be a number`);
    });
  }
  for (const s of pack.scenes || []) {
    const w = `scene "${s.id}"`;
    if (!s.title) errors.push(`${w} has no title`);
    for (const e of s.encounters || []) {
      if (!e.id) errors.push(`${w}: an encounter has no id`);
      for (const g of e.monsters || []) if (!idx.monsters.has(g.monsterId)) errors.push(`${w} encounter "${e.id}": unknown monster "${g.monsterId}"`);
    }
    for (const id of s.npcs || []) if (!idx.npcs.has(id)) errors.push(`${w}: unknown npc "${id}"`);
  }
  for (const b of pack.lootBoxes || []) {
    if (!idx.tiers[b.tier]) warnings.push(`loot box "${b.id}": tier "${b.tier}" has no color (add it under "tiers")`);
    for (const s of b.items || []) item(`loot box "${b.id}"`, s.itemId);
  }
  // Transcription helper: "[?]" marks text that couldn't be read from a photo.
  const unsure = JSON.stringify(pack).match(/\[\?\]/g);
  if (unsure) warnings.push(`${unsure.length} spot(s) marked [?] still need checking against the book`);
  return { ok: errors.length === 0, errors, warnings };
}
