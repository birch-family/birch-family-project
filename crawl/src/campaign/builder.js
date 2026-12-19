// Character creation for a campaign: turns a player's draft (name, backgrounds, a combat
// skill, stats, personal hooks, starting kit) into the same crawler sheet the fight engine
// already reads (see demo/pack.json "crawlers"). Every table (backgrounds, weapons, spells,
// kits, hooks) comes from the campaign pack, so this file holds arithmetic, not content.
// Pure: no DOM.

import { statModFor, DEFAULT_STAT_MODS } from '../rules.js';
import { STAT_KEYS } from '../pack.js';
import { parseDice, formatDice } from '../dice.js';

/** Builder rules a campaign pack can override (campaign.builder.rules). */
export const BUILDER_DEFAULTS = {
  statArray: [2, 3, 4, 5, 6],
  rollSides: 6,
  rerollBelow: 2,
  healthSlots: 10,
  move: 20,
  step: 10,
  aiFavor: { human: 1, animal: 0 },
  size: { human: 'Medium (4)' },
  combatRank: 3,
  // Extra damage by skill rank, as [lowest rank, dice]; added to an attack's damage.
  rankDice: [[1, '1'], [2, '1d2'], [4, '1d4'], [6, '1d6'], [8, '1d8'], [10, '1d10']],
  crawlerNumber: { min: 500000, max: 12900000 },
  statMods: DEFAULT_STAT_MODS,
};

/** The steps a player walks through, in order. */
export const STEPS = ['identity', 'backgrounds', 'combat', 'stats', 'personal', 'kit'];

const rulesOf = (rules) => ({ ...BUILDER_DEFAULTS, ...(rules || {}) });
const kindOf = (draft) => (draft?.kind === 'animal' ? 'animal' : 'human');

/** Extra damage for a skill rank ('' at rank 0). */
export function rankDie(rank, rules) {
  let die = '';
  for (const [min, d] of rulesOf(rules).rankDice) if (rank >= min) die = d;
  return die;
}

/** Roll a stat line: one die per stat, rerolling anything under `rerollBelow`. */
export function rollStats(rng, rules) {
  const r = rulesOf(rules);
  const out = {};
  for (const k of STAT_KEYS) {
    let v;
    do v = rng(r.rollSides); while (v < r.rerollBelow);
    out[k] = v;
  }
  return out;
}

/** Problems with a stat line, as text ([] when it's fine). */
export function statProblems(stats, rules) {
  const r = rulesOf(rules);
  const values = stats?.values || {};
  const missing = STAT_KEYS.filter((k) => !Number.isInteger(values[k]));
  if (missing.length) return [`set every stat (missing ${missing.join(', ')})`];
  const list = STAT_KEYS.map((k) => values[k]);
  if (stats.method === 'array') {
    const want = [...r.statArray].sort((a, b) => a - b).join(',');
    if ([...list].sort((a, b) => a - b).join(',') !== want) return [`use each of ${r.statArray.join(', ')} once`];
    return [];
  }
  if (stats.method === 'roll') {
    if (list.some((v) => v < r.rerollBelow || v > r.rollSides)) return [`rolled stats run ${r.rerollBelow} to ${r.rollSides}`];
    return [];
  }
  return ['choose the standard array or roll'];
}

/** The background stages for this crawler (human or animal). */
export const stagesFor = (draft, tables) => tables?.backgrounds?.[kindOf(draft)] || [];

/**
 * Skills from the background stages. The same skill from two stages doesn't stack: the
 * higher rank is kept and the other pick is reported in `wasted`, so the UI can suggest a
 * different one. Returns { skills: [{ name, rank, stat, type, notes, from }], wasted }.
 */
export function backgroundSkills(draft, tables) {
  const byName = new Map();
  const wasted = [];
  for (const stage of stagesFor(draft, tables)) {
    const pick = draft?.backgrounds?.[stage.id];
    const option = stage.options?.find((o) => o.id === pick?.option);
    if (!option) continue;
    for (const name of pick.skills || []) {
      const entry = option.skills.find((s) => s.name === name);
      if (!entry) continue;
      const have = byName.get(name);
      if (!have) {
        const info = tables.skills?.[name] || {};
        byName.set(name, { name, rank: stage.rank, stat: entry.stat ?? info.stat ?? null, type: info.type ?? 'Unopposed', notes: info.notes, from: [stage.id] });
        continue;
      }
      wasted.push({ name, stage: stage.id, rank: Math.min(have.rank, stage.rank) });
      if (stage.rank > have.rank) { have.rank = stage.rank; have.stat = entry.stat ?? have.stat; }
      have.from.push(stage.id);
    }
  }
  return { skills: [...byName.values()], wasted };
}

/** Combat choices this crawler can take: weapons, plus spells whose stat needs are met. */
export function combatChoices(draft, tables) {
  const values = draft?.stats?.values || {};
  const spells = (tables?.spells || []).map((s) => {
    const short = Object.entries(s.needs || {}).filter(([k, min]) => !((values[k] ?? 0) >= min));
    return { ...s, kind: 'spell', ok: !short.length, why: short.map(([k, min]) => `needs ${k.toUpperCase()} ${min}+`).join(', ') };
  });
  const weapons = (tables?.weapons || []).filter((w) => !w.kinds || w.kinds.includes(kindOf(draft))).map((w) => ({ ...w, kind: 'weapon', ok: true }));
  return [...weapons, ...spells];
}

const modOf = (values, key, r) => statModFor(values?.[key] ?? 0, r.statMods) ?? 0;

/** One attack line on the sheet: base dice + the rank die + the stat mod. */
export function attackFor(def, rank, values, rules) {
  const r = rulesOf(rules);
  const statMod = modOf(values, def.stat || 'str', r);
  const extra = rankDie(rank, r);
  const parts = [def.die || '1d4', extra, statMod ? String(statMod) : ''].filter(Boolean);
  return {
    name: def.name,
    skill: def.skill,
    rank,
    statMod,
    damage: formatDice(parseDice(parts.join('+'))),
    baseDamage: def.die || '1d4',
    rankDie: extra || null,
    effects: [def.damageType ? `${def.damageType} damage` : '', def.effects || ''].filter(Boolean).join('. '),
    ...(def.range ? { range: def.range } : {}),
    ...(def.mana ? { mana: def.mana } : {}),
  };
}

/** Problems per step: { identity: [...], backgrounds: [...], … } (an empty list is a finished step). */
export function draftProblems(draft, tables, rules) {
  const r = rulesOf(rules);
  const out = Object.fromEntries(STEPS.map((s) => [s, []]));
  if (!String(draft?.name || '').trim()) out.identity.push('give your crawler a name');
  const num = Number(String(draft?.crawlerNumber ?? '').replace(/,/g, ''));
  if (draft?.crawlerNumber != null && !(num >= r.crawlerNumber.min && num <= r.crawlerNumber.max)) out.identity.push(`crawler number runs ${r.crawlerNumber.min.toLocaleString('en-US')} to ${r.crawlerNumber.max.toLocaleString('en-US')}`);
  for (const stage of stagesFor(draft, tables)) {
    const pick = draft?.backgrounds?.[stage.id];
    const option = stage.options?.find((o) => o.id === pick?.option);
    const need = stage.pick ?? 2;
    if (!option) { out.backgrounds.push(`choose your ${stage.label || stage.id}`); continue; }
    const names = pick.skills || [];
    if (names.length !== need || new Set(names).size !== names.length) out.backgrounds.push(`pick ${need} different skills from ${option.name}`);
    for (const n of names) if (!option.skills.some((s) => s.name === n)) out.backgrounds.push(`${n} isn't one of ${option.name}'s skills`);
  }
  out.stats.push(...statProblems(draft?.stats, r));
  const choice = combatChoices(draft, tables).find((c) => c.id === draft?.combat?.id);
  if (draft?.combat?.id !== 'unarmed') {
    if (!choice) out.combat.push('choose a weapon or a starting spell');
    else if (!choice.ok) out.combat.push(`${choice.name} ${choice.why}`);
  }
  for (const [key, label] of [['trauma', 'a past trauma'], ['looseEnd', 'a loose end'], ['regret', 'a regret']]) {
    if ((tables?.personal?.[key] || []).length && !String(draft?.personal?.[key] || '').trim()) out.personal.push(`choose ${label}`);
  }
  if ((tables?.kits || []).length && !(tables.kits.some((k) => k.id === draft?.kit) || draft?.kit === 'custom')) out.kit.push('choose your starting stuff');
  return out;
}

/** True when every step is finished. */
export const draftReady = (draft, tables, rules) => Object.values(draftProblems(draft, tables, rules)).every((l) => !l.length);

const slug = (s) => String(s || 'crawler').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'crawler';

/**
 * The finished crawler sheet, in the format pack.crawlers uses. Throws when a step isn't done.
 * opts.id names it (default: from the name); opts.portrait sets the picture.
 */
export function buildCrawler(draft, tables, rules, opts = {}) {
  const r = rulesOf(rules);
  const problems = draftProblems(draft, tables, r);
  const bad = STEPS.flatMap((s) => problems[s].map((p) => `${s}: ${p}`));
  if (bad.length) throw new Error(`crawler isn't finished: ${bad.join('; ')}`);
  const kind = kindOf(draft);
  const values = draft.stats.values;
  const stats = Object.fromEntries(STAT_KEYS.map((k) => [k, { enhanced: values[k], unenhanced: values[k], mod: modOf(values, k, r) }]));

  const { skills, wasted } = backgroundSkills(draft, tables);
  const attacks = [];
  const inventory = [];
  const unarmed = tables?.unarmed?.[kind];
  if (unarmed) attacks.push(attackFor(unarmed, r.combatRank, values, r));
  const choice = combatChoices(draft, tables).find((c) => c.id === draft.combat?.id);
  if (choice) {
    const bg = skills.find((s) => s.name === choice.skill);
    if (bg) wasted.push({ name: choice.skill, stage: 'combat', rank: Math.min(bg.rank, r.combatRank) });
    const rank = Math.max(r.combatRank, bg?.rank ?? 0);
    if (bg) skills.splice(skills.indexOf(bg), 1);
    attacks.push(attackFor(choice, rank, values, r));
    for (const it of choice.items || []) inventory.push({ itemId: it.itemId, qty: it.qty ?? 1, ...(it.equipped ? { equipped: true } : {}) });
  }
  for (const g of tables?.grants || []) {
    if (g.attack) attacks.push(attackFor(g.attack, g.rank ?? 1, values, r));
    else skills.push({ name: g.name, rank: g.rank ?? 1, ...(g.stat ? { stat: g.stat } : {}), type: g.type ?? 'Passive', ...(g.notes ? { notes: g.notes } : {}) });
  }
  const kit = tables?.kits?.find((k) => k.id === draft.kit);
  for (const it of kit?.items || []) {
    const have = inventory.find((x) => x.itemId === it.itemId);
    if (have) have.qty += it.qty ?? 1;
    else inventory.push({ itemId: it.itemId, qty: it.qty ?? 1, ...(it.equipped ? { equipped: true } : {}) });
  }

  const notes = [];
  for (const [key, title] of [['trauma', 'Past trauma'], ['looseEnd', 'Loose end'], ['regret', 'Regret']]) {
    const v = draft.personal?.[key];
    if (v) notes.push({ title, text: String(v) });
  }
  const stageNames = stagesFor(draft, tables).map((st) => st.options.find((o) => o.id === draft.backgrounds?.[st.id]?.option)?.name).filter(Boolean);
  if (stageNames.length) notes.unshift({ title: 'Before the dungeon', text: stageNames.join(' · ') });

  const conMod = stats.con.mod;
  return {
    id: opts.id || slug(draft.name),
    name: String(draft.name).trim(),
    race: kind === 'animal' ? (draft.species || 'Animal') : 'Human',
    pronouns: draft.pronouns || '',
    level: 1,
    crawlerNumber: draft.crawlerNumber != null ? Number(String(draft.crawlerNumber).replace(/,/g, '')).toLocaleString('en-US') : '',
    class: 'Not yet assigned',
    floor: 1,
    ...(opts.portrait ? { portrait: opts.portrait } : {}),
    blurb: draft.blurb || '',
    stats,
    health: { max: Math.max(1, conMod) * r.healthSlots, boxes: r.healthSlots },
    evade: stats.dex.mod,
    armor: 0,
    move: r.move,
    step: r.step,
    aiFavor: r.aiFavor[kind] ?? 0,
    size: draft.size || r.size[kind] || '',
    mana: { max: values.int },
    attacks,
    inventory,
    skills: skills.map(({ from, ...s }) => Object.fromEntries(Object.entries(s).filter(([, v]) => v != null))),
    notes,
    built: { wasted, kit: draft.kit || null, combat: draft.combat?.id || 'unarmed', stats: draft.stats.method },
  };
}
