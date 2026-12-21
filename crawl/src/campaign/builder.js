// Character creation for a campaign: turns a player's draft (who they are, backgrounds, stats,
// how they fight, personal hooks, starting stuff) into the same crawler sheet the fight engine
// already reads (see demo/pack.json "crawlers"). Every table (backgrounds, weapons, spells,
// fighting styles, kits, hooks) comes from the campaign pack, so this file holds the rules'
// arithmetic, not content. Pure: no DOM.
//
// The arithmetic, as the rules print it:
//   - a stat's mod comes from its score (rules.js statModFor);
//   - Health is 10 slots, each worth the CON mod; Mana is the INT score; Evade is the DEX mod;
//   - an attack's to-hit is its skill rank + its to-hit stat's mod, and its damage is the base
//     dice + its damage stat's mod (some attacks, like a handgun, add no stat at all). A skill's
//     "rank damage die" is NOT added by default: only an effect that says "add a rank damage die"
//     adds it (rankDie() works it out for those);
//   - every crawler starts with an unarmed attack at rank 3 plus one combat choice at rank 3: a
//     weapon, a low-mana attack spell (stat-gated), or a hand-to-hand style with its damage effect.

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
  styleEffectRank: 3,
  rankCap: 15,
  // A rank damage die by skill rank, as [lowest rank, dice]: added only by effects that say so.
  rankDice: [[1, '1'], [2, '1d2'], [4, '1d4'], [6, '1d6'], [8, '1d8'], [10, '1d10']],
  crawlerNumber: { min: 500000, max: 12900000 },
  backgroundDie: 12,
  personalDie: 12,
  statMods: DEFAULT_STAT_MODS,
};

/** The steps a player walks through, in order (stats come before combat: a spell needs its stat). */
export const STEPS = ['identity', 'backgrounds', 'stats', 'combat', 'personal', 'story', 'kit'];

export const STEP_TITLES = {
  identity: 'Who you are',
  backgrounds: 'Before the dungeon',
  stats: 'Your stats',
  combat: 'How you fight',
  personal: 'What haunts you',
  story: 'The night it happened',
  kit: 'What you had on you',
};

const rulesOf = (rules) => ({ ...BUILDER_DEFAULTS, ...(rules || {}) });
const kindOf = (draft) => (draft?.kind === 'animal' ? 'animal' : 'human');
const num = (v) => Number(String(v ?? '').replace(/[,\s]/g, ''));

/** A skill's rank damage die ('' at rank 0), for effects that add one. */
export function rankDie(rank, rules) {
  let die = '';
  for (const [min, d] of rulesOf(rules).rankDice) if (rank >= min) die = d;
  return die;
}

/** Roll a stat line: one die per stat, in order, rerolling anything under `rerollBelow`. */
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

/** A crawler number in the rules' range. */
export function rollCrawlerNumber(rng, rules) {
  const { min, max } = rulesOf(rules).crawlerNumber;
  return min + rng(max - min + 1) - 1;
}

/** "4,102,577" */
export const formatNumber = (n) => (Number.isFinite(num(n)) && String(n ?? '').trim() !== '' ? num(n).toLocaleString('en-US') : '');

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
        byName.set(name, { name, rank: stage.rank, stat: entry.stat ?? info.stat ?? null, type: info.type ?? (entry.stat ? 'Unopposed' : 'Passive'), notes: info.notes, from: [stage.id] });
        continue;
      }
      wasted.push({ name, stage: stage.id, rank: Math.min(have.rank, stage.rank) });
      if (stage.rank > have.rank) { have.rank = stage.rank; have.stat = entry.stat ?? have.stat; }
      have.from.push(stage.id);
    }
  }
  return { skills: [...byName.values()], wasted };
}

/**
 * Skills another stage already gave this draft (for the UI: "you already have Perception").
 * { name: stageId } for every skill picked in a stage other than `exceptStage`.
 */
export function takenSkills(draft, tables, exceptStage = null) {
  const out = {};
  for (const stage of stagesFor(draft, tables)) {
    if (stage.id === exceptStage) continue;
    for (const n of draft?.backgrounds?.[stage.id]?.skills || []) out[n] ??= stage.id;
  }
  return out;
}

/** Display label for a skill with its governing stat: "Streetwise (CHA)", or "Catcher (Passive)". */
export function skillLabel(skill, tables) {
  if (!skill?.name) return '';
  const info = tables?.skills?.[skill.name] || {};
  const stat = skill.stat ?? info.stat ?? null;
  const tag = stat ? String(stat).toUpperCase() : info.type || 'Passive';
  return `${skill.name} (${tag})`;
}

/** Short context line for a skill during character creation: opposed check type + rules note. */
export function skillDetail(skill, tables) {
  const info = tables?.skills?.[skill?.name] || {};
  const parts = [];
  if (info.type && info.type !== 'Passive' && info.type !== 'Unopposed') parts.push(info.type);
  if (info.notes) parts.push(info.notes);
  return parts.join(' · ');
}

/** Rank 5 upgrade preview text for a skill, if documented in the tables. */
export function skillUpgrade5(skill, tables) {
  return tables?.skills?.[skill?.name]?.upgrade5 || '';
}

/**
 * Combat choices this crawler can take: weapons, hand-to-hand styles, and starting spells
 * (ok: false with a reason when the stat isn't there).
 */
export function combatChoices(draft, tables) {
  const values = draft?.stats?.values || {};
  const kind = kindOf(draft);
  const fits = (c) => !c.kinds || c.kinds.includes(kind);
  const gate = (c, type) => {
    const short = Object.entries(c.needs || {}).filter(([k, min]) => !((values[k] ?? 0) >= min));
    return { ...c, kind: type, ok: !short.length, why: short.map(([k, min]) => `needs ${k.toUpperCase()} ${min}+`).join(', ') };
  };
  return [
    ...(tables?.weapons || []).filter(fits).map((w) => gate(w, 'weapon')),
    ...(tables?.styles || []).filter(fits).map((s) => gate(s, 'style')),
    ...(tables?.spells || []).filter(fits).map((s) => gate(s, 'spell')),
  ];
}

const modOf = (values, key, r) => (key ? statModFor(values?.[key] ?? 0, r.statMods) ?? 0 : 0);
/** An attack's to-hit stat: `hit`, else the old single `stat`, else DEX at range and STR in melee. */
const hitStatOf = (def) => def.hit ?? def.stat ?? (def.range && def.range > 10 ? 'dex' : 'str');
/** Its damage stat: `dmg` (null for none), else the to-hit stat when the old single `stat` is used, else STR. */
const dmgStatOf = (def) => ('dmg' in def ? def.dmg : def.stat ?? 'str');

/** Display label for a combat choice with its to-hit stat: "Crossbow (DEX)", "Longsword (STR)". */
export function combatLabel(def) {
  if (!def?.name) return '';
  const hit = hitStatOf(def);
  return hit ? `${def.name} (${String(hit).toUpperCase()})` : def.name;
}

/** Formula summary for a combat choice before stats are set: "DEX to hit · 1d8 · 50 ft". */
export function combatFormula(def) {
  if (!def) return '';
  const hit = hitStatOf(def);
  const dmg = dmgStatOf(def);
  const base = def.die || '1d4';
  const dmgText = dmg ? `${base}+${String(dmg).toUpperCase()}` : base;
  return `${String(hit).toUpperCase()} to hit · ${dmgText}${def.range ? ` · ${def.range} ft` : ''}${def.mana ? ` · ${def.mana} mana` : ''}`;
}

/** One attack line on the sheet: to-hit = rank + the to-hit stat's mod; damage = base dice + the damage stat's mod. */
export function attackFor(def, rank, values, rules) {
  const r = rulesOf(rules);
  const hit = hitStatOf(def);
  const dmg = dmgStatOf(def);
  const statMod = modOf(values, hit, r);
  const dmgMod = modOf(values, dmg, r);
  const base = def.die || '1d4';
  return {
    name: def.name,
    skill: def.skill || def.name,
    rank,
    statMod,
    hitStat: hit,
    dmgStat: dmg || null,
    damage: formatDice(parseDice(dmgMod ? `${base}+${dmgMod}` : base)),
    baseDamage: base,
    effects: [def.damageType ? `${def.damageType} damage` : '', def.effects || ''].filter(Boolean).join('. '),
    ...(def.range ? { range: def.range } : {}),
    ...(def.mana ? { mana: def.mana } : {}),
    ...(def.hands ? { hands: def.hands } : {}),
  };
}

/** Starting stuff a custom kit makes into items: { clothes, useful, weird } → [{ key, name }]. */
export const CUSTOM_KIT_SLOTS = [
  { key: 'clothes', label: 'Clothes', hint: 'What you were wearing' },
  { key: 'useful', label: 'Something useful', hint: 'One interesting or useful item' },
  { key: 'weird', label: 'Weird stuff', hint: 'Whatever was in your pockets (the GM may say no)' },
];

/** Animal custom kit slots (animals aren't wearing human clothes or carrying pocket stuff). */
export const ANIMAL_KIT_SLOTS = [
  { key: 'clothes', label: 'Collar, harness, or markings', hint: 'What you had on (or "Just fur" / "Nothing")' },
  { key: 'useful', label: 'Something useful', hint: 'A tag, leash, harness pocket, or something you carried' },
  { key: 'weird', label: 'Weird stuff', hint: 'A squeaky toy, shiny junk, half a treat (the GM may say no)' },
];

/** Book Table 10 animal sizes. */
export const ANIMAL_SIZES = [
  { value: 'Tiny (1)', hint: 'Rat, Scatterer' },
  { value: 'Small (2)', hint: 'Cat, Raccoon' },
  { value: 'Petite (3)', hint: 'Dog, Boar' },
  { value: 'Medium (4)', hint: 'Chimpanzee, Wolf' },
  { value: 'Large (5)', hint: 'Horse' },
];

/** Custom kit slots for this crawler (human or animal). */
export const customKitSlotsFor = (draft) => (kindOf(draft) === 'animal' ? ANIMAL_KIT_SLOTS : CUSTOM_KIT_SLOTS);

/** Starting kits available for this crawler (human or animal). */
export const kitsFor = (draft, tables) => {
  const kind = kindOf(draft);
  return (tables?.kits || []).filter((k) => !k.kinds || k.kinds.includes(kind));
};

/** Problems per step: { identity: [...], backgrounds: [...], … } (an empty list is a finished step). */
export function draftProblems(draft, tables, rules) {
  const r = rulesOf(rules);
  const out = Object.fromEntries(STEPS.map((s) => [s, []]));
  if (!String(draft?.name || '').trim()) out.identity.push('give your crawler a name');
  const n = num(draft?.crawlerNumber);
  if (String(draft?.crawlerNumber ?? '').trim() === '') out.identity.push('pick or roll a crawler number');
  else if (!(Number.isInteger(n) && n >= r.crawlerNumber.min && n <= r.crawlerNumber.max)) out.identity.push(`crawler number runs ${r.crawlerNumber.min.toLocaleString('en-US')} to ${r.crawlerNumber.max.toLocaleString('en-US')}`);
  if (kindOf(draft) === 'animal' && !String(draft?.species || '').trim()) out.identity.push('say what kind of animal you are');
  for (const stage of stagesFor(draft, tables)) {
    const pick = draft?.backgrounds?.[stage.id];
    const option = stage.options?.find((o) => o.id === pick?.option);
    const need = stage.pick ?? 2;
    if (!option) { out.backgrounds.push(`choose your ${stage.label || stage.id}`); continue; }
    const names = pick.skills || [];
    if (names.length !== need || new Set(names).size !== names.length) out.backgrounds.push(`pick ${need} different skills from ${option.name}`);
    for (const nm of names) if (!option.skills.some((s) => s.name === nm)) out.backgrounds.push(`${nm} isn't one of ${option.name}'s skills`);
  }
  out.stats.push(...statProblems(draft?.stats, r));
  const choice = combatChoices(draft, tables).find((c) => c.id === draft?.combat?.id);
  if (!choice) out.combat.push('choose a weapon, a fighting style or a starting spell');
  else if (!choice.ok) out.combat.push(`${choice.name} ${choice.why}`);
  for (const [key, label] of [['trauma', 'a past trauma'], ['looseEnd', 'a loose end'], ['regret', 'a regret']]) {
    if ((tables?.personal?.[key] || []).length && !String(draft?.personal?.[key] || '').trim()) out.personal.push(`choose ${label}`);
  }
  if (draft?.kit === 'custom') {
    for (const s of customKitSlotsFor(draft)) if (!String(draft?.custom?.[s.key] || '').trim()) out.kit.push(`write your ${s.label.toLowerCase()}`);
  } else {
    const kits = kitsFor(draft, tables);
    if (kits.length && !kits.some((k) => k.id === draft?.kit)) out.kit.push('choose your starting stuff');
  }
  return out;
}

/** True when every step is finished. */
export const draftReady = (draft, tables, rules) => Object.values(draftProblems(draft, tables, rules)).every((l) => !l.length);

export const slug = (s) => String(s || 'crawler').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'crawler';

function addInv(inventory, it) {
  const have = inventory.find((x) => x.itemId === it.itemId);
  if (have) { have.qty += it.qty ?? 1; if (it.equipped) have.equipped = true; }
  else inventory.push({ itemId: it.itemId, qty: it.qty ?? 1, ...(it.equipped ? { equipped: true } : {}) });
}

/**
 * The finished crawler sheet, in the format pack.crawlers uses. Throws when a step isn't done.
 * opts.id names it (default: from the name); opts.portrait sets the picture.
 * Items a custom kit makes up are returned on `newItems` (the campaign adds them to its items);
 * loot boxes it starts with (a hand-to-hand style's weapon box) on `startLoot`.
 */
export function buildCrawler(draft, tables, rules, opts = {}) {
  const r = rulesOf(rules);
  const problems = draftProblems(draft, tables, r);
  const bad = STEPS.flatMap((s) => problems[s].map((p) => `${s}: ${p}`));
  if (bad.length) throw new Error(`crawler isn't finished: ${bad.join('; ')}`);
  const kind = kindOf(draft);
  const id = opts.id || slug(draft.name);
  const values = draft.stats.values;
  const stats = Object.fromEntries(STAT_KEYS.map((k) => [k, { enhanced: values[k], unenhanced: values[k], mod: modOf(values, k, r) }]));

  const { skills, wasted } = backgroundSkills(draft, tables);
  const attacks = [];
  const inventory = [];
  const newItems = [];
  const startLoot = [];
  const unarmed = tables?.unarmed?.[kind];
  if (unarmed) attacks.push(attackFor(unarmed, r.combatRank, values, r));
  const choice = combatChoices(draft, tables).find((c) => c.id === draft.combat?.id);
  if (choice) {
    const bg = skills.find((s) => s.name === choice.skill);
    if (bg) wasted.push({ name: choice.skill, stage: 'combat', rank: Math.min(bg.rank, r.combatRank) });
    const rank = Math.min(r.rankCap, Math.max(r.combatRank, bg?.rank ?? 0));
    if (bg) skills.splice(skills.indexOf(bg), 1);
    const atk = attackFor(choice, rank, values, r);
    const customWep = String(draft.combat?.weaponLabel || '').trim().slice(0, 40);
    if (customWep && choice.kind === 'weapon' && customWep.toLowerCase() !== choice.name.toLowerCase()) {
      atk.name = `${customWep} (${choice.name})`;
    }
    attacks.push(atk);
    const chosenEffect = (Array.isArray(choice.effectOptions) && choice.effectOptions.length)
      ? (choice.effectOptions.find((e) => e.name === draft.combat?.effectName) || choice.effectOptions[0])
      : choice.effect;
    if (chosenEffect) skills.push({ name: chosenEffect.name, rank: r.styleEffectRank, type: 'Passive', ...(chosenEffect.notes ? { notes: chosenEffect.notes } : {}) });
    for (const it of choice.items || []) addInv(inventory, it);
    for (const boxId of choice.loot || []) startLoot.push(boxId);
  }
  for (const g of tables?.grants || []) {
    if (g.itemId) addInv(inventory, g);
    else if (g.attack) attacks.push(attackFor(g.attack, g.rank ?? 1, values, r));
    else skills.push({ name: g.name, rank: g.rank ?? 1, ...(g.stat ? { stat: g.stat } : {}), type: g.type ?? 'Passive', ...(g.notes ? { notes: g.notes } : {}) });
  }
  if (draft.kit === 'custom') {
    for (const s of customKitSlotsFor(draft)) {
      const name = String(draft.custom[s.key]).trim();
      const itemId = `${id}-${s.key}`;
      newItems.push({ id: itemId, name, kind: s.key === 'clothes' ? 'apparel' : 'misc', text: `${s.label}: brought into the dungeon.`, ...(s.key === 'clothes' ? { equippable: true } : {}) });
      addInv(inventory, { itemId, qty: 1, ...(s.key === 'clothes' ? { equipped: true } : {}) });
    }
  } else {
    const kit = kitsFor(draft, tables).find((k) => k.id === draft.kit);
    for (const it of kit?.items || []) addInv(inventory, it);
  }

  const notes = [];
  const stageNames = stagesFor(draft, tables).map((st) => st.options.find((o) => o.id === draft.backgrounds?.[st.id]?.option)?.name).filter(Boolean);
  if (stageNames.length) notes.push({ title: 'Before the dungeon', text: stageNames.join(' · ') });
  for (const [key, title] of [['trauma', 'Past trauma'], ['looseEnd', 'Loose end'], ['regret', 'Regret']]) {
    const v = draft.personal?.[key];
    if (v) notes.push({ title, text: String(v), ...(draft.personal?.secret?.[key] ? { secret: true } : {}) });
  }
  for (const [key, title] of [['outside', 'Why I was outside'], ['party', 'How I know the others']]) {
    const v = String(draft.story?.[key] || '').trim();
    if (v) notes.push({ title, text: v });
  }

  const conMod = stats.con.mod;
  const raceLabel = String(draft.earlyRace || '').trim().slice(0, 48)
    || (kind === 'animal' ? String(draft.species).trim() : 'Human');
  const classLabel = String(draft.earlyClass || '').trim().slice(0, 48) || 'Not yet assigned';
  return {
    id,
    name: String(draft.name).trim(),
    race: raceLabel,
    pronouns: draft.pronouns || '',
    level: 1,
    crawlerNumber: formatNumber(draft.crawlerNumber),
    class: classLabel,
    floor: 1,
    ...(opts.portrait || draft.portrait ? { portrait: opts.portrait || draft.portrait } : {}),
    ...(draft.avatarColor ? { avatarColor: String(draft.avatarColor).slice(0, 24) } : {}),
    blurb: String(draft.blurb || '').trim(),
    stats,
    health: { max: Math.max(1, conMod) * r.healthSlots, boxes: r.healthSlots },
    evade: stats.dex.mod,
    armor: 0,
    move: r.move,
    step: r.step,
    aiFavor: r.aiFavor[kind] ?? 0,
    size: kind === 'animal' ? (draft.size || '') : r.size.human,
    mana: { max: values.int },
    attacks,
    inventory,
    skills: skills.map(({ from, ...s }) => Object.fromEntries(Object.entries(s).filter(([, v]) => v != null))),
    notes,
    built: { wasted, kit: draft.kit || null, combat: draft.combat?.id || null, stats: draft.stats.method },
    ...(newItems.length ? { newItems } : {}),
    ...(startLoot.length ? { startLoot } : {}),
  };
}

/**
 * What the sheet would say so far, for the live preview while building (never throws): the
 * derived numbers once the stats are in, and the skills picked so far.
 */
export function previewSheet(draft, tables, rules) {
  const r = rulesOf(rules);
  const values = draft?.stats?.values || {};
  const haveStats = STAT_KEYS.every((k) => Number.isInteger(values[k]));
  const kind = kindOf(draft);
  const mods = haveStats ? Object.fromEntries(STAT_KEYS.map((k) => [k, modOf(values, k, r)])) : null;
  const { skills } = backgroundSkills(draft, tables);
  const choice = combatChoices(draft, tables).find((c) => c.id === draft?.combat?.id);
  const attacks = [];
  if (haveStats) {
    if (tables?.unarmed?.[kind]) attacks.push(attackFor(tables.unarmed[kind], r.combatRank, values, r));
    if (choice?.ok) attacks.push(attackFor(choice, r.combatRank, values, r));
  }
  return {
    name: String(draft?.name || '').trim(),
    kind,
    species: draft?.species || '',
    crawlerNumber: formatNumber(draft?.crawlerNumber),
    stats: haveStats ? STAT_KEYS.map((k) => ({ key: k, score: values[k], mod: mods[k] })) : null,
    health: haveStats ? { max: Math.max(1, mods.con) * r.healthSlots, slots: r.healthSlots, perSlot: Math.max(1, mods.con) } : null,
    mana: haveStats ? values.int : null,
    evade: haveStats ? mods.dex : null,
    move: r.move,
    step: r.step,
    aiFavor: r.aiFavor[kind] ?? 0,
    size: kind === 'animal' ? (draft?.size || '') : r.size.human,
    skills: skills.map((s) => ({ name: s.name, rank: s.rank, stat: s.stat })),
    attacks: attacks.map((a) => ({ name: a.name, rank: a.rank, toHit: a.rank + a.statMod, damage: a.damage })),
    combat: choice ? { name: choice.name, kind: choice.kind, ok: choice.ok } : null,
  };
}
