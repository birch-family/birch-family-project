// Content packs: the adventure, crawlers, monsters, items and show material, as one JSON file.
// The demo pack lives in crawl/demo/. Real book content lives ONLY in the private crawl-content
// folder on the GM's Mac and is never committed to this public repo (see crawl/README.md).
// Pure: no DOM.

import { parseDice } from './dice.js';
import { DEFAULT_STAT_MODS, statModFor, REST_ORDER, PHASES } from './rules.js';
import { gridOf, inBounds, isOpen } from './board.js';
import { BODIES, EXTRAS } from './look.js';

export const PACK_FORMAT = 'crawl-pack/1';
/** A campaign pack (src/campaign/): crawlers are made at the table, so its own list starts empty. */
export const CAMPAIGN_FORMAT = 'crawl-pack/2';
export const isCampaignPack = (pack) => pack?.format === CAMPAIGN_FORMAT && pack?.kind === 'campaign';
export const STAT_KEYS = ['str', 'int', 'con', 'dex', 'cha'];
export const STAT_NAMES = { str: 'Strength', int: 'Intelligence', con: 'Constitution', dex: 'Dexterity', cha: 'Charisma' };

export const DEFAULT_TIERS = {
  bronze: { label: 'Bronze', color: '#c98a4b' },
  silver: { label: 'Silver', color: '#c9d1d9' },
  gold: { label: 'Gold', color: '#f2c94c' },
  platinum: { label: 'Platinum', color: '#9be7ff' },
  legendary: { label: 'Legendary', color: '#ff7ad9' },
};

/** Rule numbers the engine uses. A pack's "rules" object overrides any of them. */
export const DEFAULT_RULES = {
  attackDie: '1d20',
  subtractDR: true,
  difficultyBase: 10,
  bigMargin: 10, // succeed or fail by this much for an amazing success / major fail
  nearMiss: 2, // fail by up to this much for a near miss
  mobAdvantage: 5, // a mob with Advantage adds this to its Difficulty; Disadvantage takes it off
  actionsPerRound: 2,
  surpriseActions: 1,
  slotDamage: true, // damage comes off the health bar in whole slots
  healthSlotIsConMod: false, // warn when a crawler's slot size isn't their CON modifier
  statMods: null, // [[min score, mod], …] to check sheets against; null = don't check
  dayHours: 30,
  floorHours: { 1: 150, 2: 180 },
  rests: {
    hour: { label: 'Hour of downtime', hours: 1, slots: 1, mana: 5 },
    short: { label: 'Short rest', hours: 2, slots: 5, manaHalfInt: true },
    long: { label: 'Long rest', hours: 8, full: true },
    full: { label: 'Full day of rest', hours: 30, full: true },
  },
  intervene: '1d6',
};

/** Effects the engine itself hands out. A pack's "effects" list can restyle or replace them by id. */
export const DEFAULT_EFFECTS = [
  { id: 'dying', name: 'Dying', kind: 'debuff', text: 'At 0 health: no actions. Heal before the countdown runs out.' },
  { id: 'minor-injury', name: 'Minor Injury', kind: 'debuff', penalty: -2, endsOn: 'short', worse: 'long-minor-injury', text: '−2 to all checks until a short rest.' },
  { id: 'long-minor-injury', name: 'Long-Term Minor Injury', kind: 'debuff', penalty: -2, endsOn: 'long', text: '−2 to all checks until a long rest.' },
  { id: 'major-injury', name: 'Major Injury', kind: 'debuff', penalty: -5, endsOn: 'long', worse: 'long-major-injury', text: '−5 to all checks until a long rest.' },
  { id: 'long-major-injury', name: 'Long-Term Major Injury', kind: 'debuff', penalty: -5, endsOn: 'full', text: '−5 to all checks until a full day of rest.' },
];

const LISTS = ['crawlers', 'items', 'monsters', 'npcs', 'scenes', 'announcements', 'achievements', 'lootBoxes', 'effects', 'reference'];

/** The pack's own crawler sheets, as a sheet-set id. */
export const DEFAULT_SHEETS = 'default';

/**
 * The sheet sets a GM can pick from: the pack's own crawlers first, then any "sheetSets"
 * (for example the same crawlers at Level 1). [{ id, label, note }]
 */
export function sheetSetsOf(pack) {
  const own = { id: DEFAULT_SHEETS, label: pack?.sheetsLabel || 'The adventure’s sheets', note: pack?.sheetsNote || '' };
  return [own, ...(Array.isArray(pack?.sheetSets) ? pack.sheetSets : []).filter((s) => s?.id && s.id !== DEFAULT_SHEETS).map((s) => ({ id: s.id, label: s.label || s.id, note: s.note || '' }))];
}

/**
 * The pack with one sheet set's crawlers in place of its own (same ids, same order; a crawler
 * the set doesn't cover keeps its own sheet). The dungeon floor stays the adventure's: Level 1
 * sheets on the Second Floor are still on the Second Floor. Unknown ids give the pack unchanged.
 */
export function applySheetSet(pack, setId) {
  const set = setId && setId !== DEFAULT_SHEETS ? (pack.sheetSets || []).find((s) => s.id === setId) : null;
  if (!set) return pack;
  const swap = new Map((set.crawlers || []).map((c) => [c.id, c]));
  return { ...pack, startFloor: pack.startFloor ?? pack.crawlers[0]?.floor, crawlers: pack.crawlers.map((c) => swap.get(c.id) || c) };
}

/** Look-up tables by id for every list in the pack, plus merged rules and loot tiers. */
export function indexPack(pack) {
  const byId = (list) => new Map((list || []).map((x) => [x.id, x]));
  const idx = {};
  for (const key of LISTS) idx[key] = byId(pack[key]);
  idx.rules = { ...DEFAULT_RULES, ...(pack.rules || {}) };
  idx.rules.rests = { ...DEFAULT_RULES.rests, ...(pack.rules?.rests || {}) };
  idx.effects = new Map([...DEFAULT_EFFECTS.map((e) => [e.id, e]), ...idx.effects]);
  idx.tiers = { ...DEFAULT_TIERS, ...(pack.tiers || {}) };
  idx.veteran = pack.veteran && typeof pack.veteran === 'object' ? pack.veteran : {};
  idx.campaign = pack.campaign && typeof pack.campaign === 'object' ? pack.campaign : null;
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
  if (isCampaignPack(pack)) return validateCampaignPack(pack);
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
  for (const it of pack.items || []) {
    const u = it.use;
    if (u === undefined) continue;
    if (!u || typeof u !== 'object') { errors.push(`item "${it.id}": use must be an object`); continue; }
    if (!['healSlots', 'mana', 'manaFull', 'damage'].some((k) => u[k])) errors.push(`item "${it.id}": use needs healSlots, mana, manaFull or damage`);
    if (u.damage) { try { parseDice(u.damage); } catch (e) { errors.push(`item "${it.id}": use.damage: ${e.message}`); } }
  }
  dice('rules.attackDie', idx.rules.attackDie);
  dice('rules.intervene', idx.rules.intervene);
  const slots = (w, health) => {
    if (!(health?.max > 0)) { errors.push(`${w}: health.max must be a positive number`); return; }
    const n = health.boxes ?? 10;
    if (!Number.isInteger(n) || n < 1) errors.push(`${w}: health.boxes must be a whole number of slots`);
    else if (health.max % n) warnings.push(`${w}: health ${health.max} doesn't split evenly into ${n} slots`);
  };
  const statTable = Array.isArray(idx.rules.statMods) ? idx.rules.statMods : idx.rules.statMods === true ? DEFAULT_STAT_MODS : null;

  const crawlerIds = new Set(pack.crawlers.map((c) => c.id));
  if (pack.sheetSets !== undefined && !Array.isArray(pack.sheetSets)) errors.push('sheetSets must be a list');
  const sets = Array.isArray(pack.sheetSets) ? pack.sheetSets : [];
  // the pack's own sheets and every alternate sheet get the same checks
  const everyCrawler = pack.crawlers.map((c) => [c, `crawler "${c.id}"`]);
  for (const [i, set] of sets.entries()) {
    const w = `sheet set "${set?.id ?? i + 1}"`;
    if (!set?.id || set.id === DEFAULT_SHEETS) { errors.push(`${w} needs an id (not "${DEFAULT_SHEETS}")`); continue; }
    if (!set.label) errors.push(`${w} needs a label`);
    if (!Array.isArray(set.crawlers)) { errors.push(`${w}: crawlers must be a list`); continue; }
    for (const c of set.crawlers) {
      if (!crawlerIds.has(c?.id)) errors.push(`${w}: crawler "${c?.id}" isn't one of the pack's crawlers (a sheet set swaps sheets, it can't add people)`);
      else everyCrawler.push([c, `${w} crawler "${c.id}"`]);
    }
  }
  // distances (range.js): an attack's reach in feet or "sight" (melee 5 ft when left out), an area's
  // blast radius, and how far someone moves (Move, and the Step every action allows)
  const feet = (v) => Number.isFinite(v) && v > 0;
  const reach = (w, a) => {
    if (a.range !== undefined && a.range !== 'sight' && !feet(a.range)) errors.push(`${w}: range must be feet (a number) or "sight"`);
    if (a.blast !== undefined && !feet(a.blast)) errors.push(`${w}: blast must be feet (a number)`);
    if (a.range === undefined && /\b\d+\s*(ft|feet)\b/i.test(a.effects || '')) warnings.push(`${w}: its effects mention feet but it has no range, so it only reaches 5 ft`);
  };
  const moves = (w, x) => {
    if (x.move !== undefined && !feet(x.move)) errors.push(`${w}: move must be feet (a number)`);
    if (x.step !== undefined && !(Number.isFinite(x.step) && x.step >= 0)) errors.push(`${w}: step must be feet (a number, 0 for none)`);
  };
  for (const [c, w] of everyCrawler) {
    if (!c.name) errors.push(`${w} has no name`);
    slots(w, c.health);
    for (const k of STAT_KEYS) {
      const st = c.stats?.[k];
      if (!st) { warnings.push(`${w}: missing ${STAT_NAMES[k]}`); continue; }
      if (statTable && Number.isFinite(st.enhanced) && statModFor(st.enhanced, statTable) !== st.mod) warnings.push(`${w}: ${STAT_NAMES[k]} ${st.enhanced} should have mod ${statModFor(st.enhanced, statTable)}, not ${st.mod}`);
    }
    if (idx.rules.healthSlotIsConMod && c.health?.max && c.stats?.con?.mod && c.health.max / (c.health.boxes ?? 10) !== c.stats.con.mod) warnings.push(`${w}: health slots are usually the CON mod (${c.stats.con.mod}), this sheet has ${c.health.max / (c.health.boxes ?? 10)}`);
    (c.attacks || []).forEach((a, i) => {
      if (!a.name) errors.push(`${w} attack ${i + 1} has no name`);
      dice(`${w} attack "${a.name}" damage`, a.damage);
      reach(`${w} attack "${a.name}"`, a);
    });
    moves(w, c);
    (c.inventory || []).forEach((s) => item(`${w} inventory`, s.itemId));
    (c.skills || []).forEach((k, i) => {
      if (!k.name) errors.push(`${w} skill ${i + 1} has no name`);
      if (!Number.isFinite(k.rank) || k.rank < 0) errors.push(`${w} skill "${k.name}": rank must be a number, 0 or more`);
      if (k.stat && !STAT_KEYS.includes(k.stat)) errors.push(`${w} skill "${k.name}": stat must be one of ${STAT_KEYS.join(', ')} (or left out for a passive skill)`);
    });
    (c.notes || []).forEach((n, i) => { if (!n.title || typeof n.text !== 'string') errors.push(`${w} note ${i + 1} needs a title and text`); });
  }
  for (const m of pack.monsters || []) {
    const w = `monster "${m.id}"`;
    if (!m.name) errors.push(`${w} has no name`);
    slots(w, m.health);
    if (!Number.isFinite(m.evade)) errors.push(`${w}: evade (the Difficulty to hit it) must be a number`);
    (m.attacks || []).forEach((a) => {
      dice(`${w} attack "${a.name}" damage`, a.damage);
      if (!Number.isFinite(a.difficulty)) errors.push(`${w} attack "${a.name}": difficulty (what a crawler's Evade must beat) must be a number`);
      reach(`${w} attack "${a.name}"`, a);
    });
    moves(w, m);
    // how it looks in the TV's fight arena (look.js): optional, guessed from its description
    if (m.look !== undefined) {
      const L = m.look;
      if (!L || typeof L !== 'object') errors.push(`${w}: look must be an object like { "body": "ape", "fur": "#5b4a3a" }`);
      else {
        if (L.body !== undefined && !BODIES.includes(L.body)) warnings.push(`${w}: look.body "${L.body}" isn't one of ${BODIES.join(', ')} (it's guessed from the description instead)`);
        for (const k of ['skin', 'fur', 'cloth', 'eyes']) if (L[k] !== undefined && !/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(L[k]))) warnings.push(`${w}: look.${k} should be a colour like "#5b4a3a"`);
        for (const x of L.extras || []) if (!EXTRAS.includes(x)) warnings.push(`${w}: look extra "${x}" isn't one of ${EXTRAS.join(', ')}`);
      }
    }
  }
  for (const e of pack.effects || []) {
    const w = `effect "${e.id}"`;
    if (!e.name) errors.push(`${w} has no name`);
    if (e.kind !== 'buff' && e.kind !== 'debuff') errors.push(`${w}: kind must be "buff" or "debuff"`);
    if (e.roundDamage) dice(`${w} roundDamage`, String(e.roundDamage).replace(/F/g, '1'));
    if (e.penalty !== undefined && !Number.isFinite(e.penalty)) errors.push(`${w}: penalty must be a number`);
    if (e.endsOn && !REST_ORDER.includes(e.endsOn) && e.endsOn !== 'combat') warnings.push(`${w}: endsOn "${e.endsOn}" isn't one the app clears by itself (short, long, full, combat)`);
    if (e.worse && !idx.effects.has(e.worse)) errors.push(`${w}: worse names unknown effect "${e.worse}"`);
  }
  for (const r of pack.reference || []) {
    if (!r.title) errors.push(`reference "${r.id}" has no title`);
    if (!Array.isArray(r.body)) errors.push(`reference "${r.id}": body must be a list of paragraphs`);
  }
  // A checklist step's or fight prompt's button must point at things the pack has (guide.js).
  const checkDo = (w, d, scene) => {
    if (!d) return;
    if (typeof d !== 'object') { errors.push(`${w}: "do" must be an object`); return; }
    const known = (list, key, what) => { if (d[key] !== undefined && !idx[list].has(d[key])) errors.push(`${w}: unknown ${what} "${d[key]}"`); };
    known('npcs', 'npc', 'npc');
    known('npcs', 'approach', 'npc');
    if (d.approach !== undefined && !scene.grid) warnings.push(`${w}: approach needs a map with a grid (without one the step just moves on)`);
    known('announcements', 'announce', 'announcement');
    known('achievements', 'achievement', 'achievement');
    known('lootBoxes', 'loot', 'loot box');
    known('monsters', 'bossIntro', 'monster');
    known('scenes', 'scene', 'scene');
    known('effects', 'effect', 'effect');
    if (d.fight !== undefined && !(scene.encounters || []).some((e) => e.id === d.fight)) errors.push(`${w}: no fight "${d.fight}" in this scene`);
    if (d.rest !== undefined && !idx.rules.rests?.[d.rest]) errors.push(`${w}: unknown rest "${d.rest}"`);
    if (Array.isArray(d.narrate) && d.narrate.some((i) => !Number.isInteger(i) || i < 0 || i >= (scene.readAloud || []).length)) errors.push(`${w}: narrate names a paragraph the scene doesn't have`);
  };
  // What autopilot does at a step (autopilot.js): a card for the players, rolls, who earned a reward.
  const WHO_KEYS = ['killed', 'notKilled', 'hitBy', 'downedBy', 'hurtOnCard', 'bestOnCard'];
  const diceOk = (w, what, expr) => { try { parseDice(expr); } catch (e) { errors.push(`${w}: ${what}: ${e.message}`); } };
  const checkAuto = (w, b, scene, a = b?.auto, inCase = false) => {
    if (a === undefined) return;
    if (!a || typeof a !== 'object') { errors.push(`${w}: "auto" must be an object`); return; }
    const steps = (scene.beats || []).length;
    const isStep = (n) => Number.isInteger(n) && n >= 0 && n < steps;
    if (a.do !== undefined && a.do !== null) checkDo(`${w} auto.do`, a.do, scene);
    if (a.roll !== undefined) {
      const r = a.roll;
      if (!r || typeof r !== 'object') errors.push(`${w}: auto.roll must be an object`);
      else {
        if (!r.expr && !r.skill && !r.stat) errors.push(`${w}: auto.roll needs a skill, a stat or dice`);
        if (r.stat && !STAT_KEYS.includes(r.stat)) errors.push(`${w}: auto.roll has unknown stat "${r.stat}"`);
        if (r.skill && !r.stat && !r.expr) errors.push(`${w}: auto.roll needs a stat too, for crawlers without the skill`);
        if (r.who === 'ask' && !a.ask) errors.push(`${w}: auto.roll is for "ask" but there's no auto.ask question`);
        if (Array.isArray(r.who)) for (const cid of r.who) if (!idx.crawlers.has(cid)) errors.push(`${w}: auto.roll.who names unknown crawler "${cid}"`);
        if (r.expr) diceOk(w, 'auto.roll dice', r.expr);
        if (r.bonus !== undefined && r.bonus !== 'move' && !Number.isFinite(Number(r.bonus))) errors.push(`${w}: auto.roll.bonus must be a number or "move"`);
        if (r.help !== undefined) { if (!r.help?.expr) errors.push(`${w}: auto.roll.help needs dice ({ expr, label })`); else diceOk(w, 'auto.roll.help', r.help.expr); }
      }
    }
    const who = a.who;
    if (who !== undefined && who !== 'ask' && who !== 'everyone') {
      if (!who || typeof who !== 'object' || !WHO_KEYS.some((k) => who[k] !== undefined)) errors.push(`${w}: auto.who must be "ask", "everyone" or one of ${WHO_KEYS.join(', ')}`);
      else {
        for (const k of ['killed', 'notKilled']) if (who[k] !== undefined && who[k] !== 'any' && !idx.monsters.has(who[k])) errors.push(`${w}: auto.who names unknown monster "${who[k]}"`);
        for (const k of ['hurtOnCard', 'bestOnCard']) if (who[k] !== undefined && !isStep(who[k])) errors.push(`${w}: auto.who.${k} must be a step number in this scene (from 0)`);
      }
    }
    if (a.damage !== undefined) {
      if (!a.damage?.expr) errors.push(`${w}: auto.damage needs dice ({ expr, on, half? })`);
      else diceOk(w, 'auto.damage', a.damage.expr);
      if (a.damage?.on !== undefined && !['all', 'fail', 'major'].includes(a.damage.on)) errors.push(`${w}: auto.damage.on must be "all", "fail" or "major"`);
      if (a.damage?.half !== undefined && a.damage.half !== 'success') errors.push(`${w}: auto.damage.half can only be "success"`);
      if (!a.roll && !inCase) errors.push(`${w}: auto.damage needs auto.roll (it hits by how the rolls went)`);
    }
    if (a.reveal !== undefined && (!Array.isArray(a.reveal) || a.reveal.some((t) => !t?.text || (t.min !== undefined && !Number.isFinite(t.min))))) errors.push(`${w}: auto.reveal must be a list of { min, text }`);
    if (a.score !== undefined && (!Array.isArray(a.score?.ground) || a.score.ground.some((n) => !isStep(n)))) errors.push(`${w}: auto.score must be { ground: [step numbers in this scene] }`);
    if (a.showScore && !a.score) errors.push(`${w}: auto.showScore needs auto.score`);
    if (a.duringFight !== undefined) {
      const f = a.duringFight;
      if (!f || typeof f !== 'object') errors.push(`${w}: auto.duringFight must be { round, phase }`);
      else {
        if (f.round !== undefined && !(Number.isInteger(f.round) && f.round >= 0)) errors.push(`${w}: auto.duringFight.round must be a whole number`);
        if (f.phase !== undefined && ![...PHASES, 'surprise'].includes(f.phase)) errors.push(`${w}: auto.duringFight.phase must be one of ${PHASES.join(', ')}`);
      }
    }
    if (a.cases !== undefined) {
      if (!Array.isArray(a.cases) || !a.cases.length) { errors.push(`${w}: auto.cases must be a list`); return; }
      if (!a.score) errors.push(`${w}: auto.cases needs auto.score to choose between them`);
      a.cases.forEach((c, i) => {
        if (!c || typeof c !== 'object') { errors.push(`${w} case ${i + 1} must be an object`); return; }
        if (c.ground !== undefined && !Number.isFinite(c.ground)) errors.push(`${w} case ${i + 1}: ground must be a number`);
        const { ground, ...rest } = c;
        const merged = { ...a, ...rest, cases: undefined };
        checkAuto(`${w} case ${i + 1}`, { do: rest.do !== undefined ? rest.do : b.do }, scene, merged, true);
      });
      if (a.cases[a.cases.length - 1]?.ground !== undefined) warnings.push(`${w}: the last auto.cases entry has a ground, so nothing catches the rest`);
      return;
    }
    const d = a.do !== undefined ? a.do : b.do;
    if (!d && !a.skip && !a.text && !a.roll && !a.ask) errors.push(`${w}: auto needs text, a roll, a question, or skip`);
  };
  for (const s of pack.scenes || []) {
    const w = `scene "${s.id}"`;
    if (!s.title) errors.push(`${w} has no title`);
    if (s.beats !== undefined && !Array.isArray(s.beats)) errors.push(`${w}: beats must be a list`);
    (Array.isArray(s.beats) ? s.beats : []).forEach((b, i) => {
      if (!b?.text) errors.push(`${w} step ${i + 1} has no text`);
      checkDo(`${w} step ${i + 1}`, b?.do, s);
      checkAuto(`${w} step ${i + 1}`, b, s);
    });
    if (s.tips !== undefined && (!Array.isArray(s.tips) || s.tips.some((t) => !t?.text))) errors.push(`${w}: tips must be a list of { title, text }`);
    if (s.next && !idx.scenes.has(s.next)) errors.push(`${w}: next names unknown scene "${s.next}"`);
    if (s.auto !== undefined && (!s.auto || typeof s.auto !== 'object' || Object.keys(s.auto).some((k) => k !== 'skip'))) errors.push(`${w}: scene auto can only be { skip: true } (autopilot passes over the scene)`);
    if (s.saferoom !== undefined && typeof s.saferoom !== 'boolean') errors.push(`${w}: saferoom is true or false`);
    if (s.rest !== undefined) {
      // { allow: 'safe'|'risky'|'no', chance, ambush: encounter id, say, npc, line }
      const r = s.rest;
      if (!r || typeof r !== 'object') errors.push(`${w}: rest must be an object`);
      else {
        if (!['safe', 'risky', 'no'].includes(r.allow)) errors.push(`${w}: rest.allow must be "safe", "risky" or "no"`);
        if (r.chance !== undefined && !(Number(r.chance) >= 0 && Number(r.chance) <= 1)) errors.push(`${w}: rest.chance is a number from 0 to 1`);
        if (r.ambush !== undefined && !(s.encounters || []).some((e) => e.id === r.ambush)) warnings.push(`${w}: rest.ambush "${r.ambush}" isn't a fight in this scene, so a rest there is cut short without one`);
        if (r.npc !== undefined && !idx.npcs.has(r.npc)) errors.push(`${w}: rest.npc "${r.npc}" isn't an NPC`);
      }
    }
    if (s.nudges !== undefined) {
      // [{ when: 'quiet'|'wander'|'rest'|'any' (or a list), title, text, npc, line }]
      if (!Array.isArray(s.nudges)) errors.push(`${w}: nudges must be a list`);
      else s.nudges.forEach((n, i) => {
        const nw = `${w} nudge ${i + 1}`;
        if (!n || typeof n !== 'object') { errors.push(`${nw}: must be an object`); return; }
        if (!n.text && !(n.npc && n.line)) errors.push(`${nw}: needs text, or an npc and a line`);
        if (n.npc !== undefined && !idx.npcs.has(n.npc)) errors.push(`${nw}: "${n.npc}" isn't an NPC`);
        const whens = n.when === undefined ? [] : Array.isArray(n.when) ? n.when : [n.when];
        for (const x of whens) if (!['quiet', 'wander', 'rest', 'any'].includes(x)) errors.push(`${nw}: when "${x}" should be quiet, wander, rest or any`);
      });
    }
    for (const e of s.encounters || []) {
      if (!e.id) errors.push(`${w}: an encounter has no id`);
      (e.guide || []).forEach((g, i) => {
        if (!g?.text) errors.push(`${w} encounter "${e.id}" prompt ${i + 1} has no text`);
        checkDo(`${w} encounter "${e.id}" prompt ${i + 1}`, g?.do, s);
        if (g?.when?.bigHitOn !== undefined && !idx.monsters.has(g.when.bigHitOn)) errors.push(`${w} encounter "${e.id}" prompt ${i + 1}: unknown monster "${g.when.bigHitOn}"`);
      });
      for (const g of e.monsters || []) {
        if (!idx.monsters.has(g.monsterId)) errors.push(`${w} encounter "${e.id}": unknown monster "${g.monsterId}"`);
        if (g.perCrawler !== undefined && !(g.perCrawler > 0)) errors.push(`${w} encounter "${e.id}": perCrawler must be a positive number`);
      }
    }
    // the veteran (veteran.js): beat.vet { say, lead } and scene.secrets [{ id, before, … }]
    const line = (x) => typeof x === 'string' || (x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every((v) => typeof v === 'string'));
    const checkLead = (lw, L) => {
      if (!L || typeof L !== 'object') { errors.push(`${lw} must be an object`); return; }
      for (const k of ['say', 'hint', 'line', 'act', 'button', 'title', 'find', 'miss', 'praise']) if (L[k] !== undefined && !line(L[k])) errors.push(`${lw}: ${k} must be text, or { crawlerId: text, "*": text }`);
      if (!L.say && !L.hint) errors.push(`${lw} needs say (the veteran's beckon)`);
      if (L.near !== undefined && !idx.npcs.has(L.near)) errors.push(`${lw}: near names unknown npc "${L.near}"`);
      if (L.spot !== undefined) {
        const g = gridOf(s);
        if (!g) errors.push(`${lw}: spot needs the scene to have a grid`);
        else if (!Array.isArray(L.spot) || !inBounds(g, { col: L.spot[0], row: L.spot[1] })) errors.push(`${lw}: spot ${JSON.stringify(L.spot)} is off the ${g.cols}×${g.rows} board`);
      }
      if (L.roll !== undefined && (!L.roll || typeof L.roll !== 'object' || (!L.roll.skill && !L.roll.stat && !L.roll.expr))) errors.push(`${lw}: roll needs a skill, stat or expr`);
      if (L.roll?.stat !== undefined && !STAT_KEYS.includes(L.roll.stat)) errors.push(`${lw}: roll.stat "${L.roll.stat}" isn't a stat`);
      for (const g of L.give || []) item(lw, g?.itemId);
      if (L.loot !== undefined && !idx.lootBoxes.has(L.loot)) errors.push(`${lw}: unknown loot box "${L.loot}"`);
      if (L.wait !== undefined && !(Number(L.wait) > 0)) errors.push(`${lw}: wait is a number of milliseconds`);
      if (L.refill !== undefined && L.refill !== 'mana') errors.push(`${lw}: refill can only be "mana"`);
      for (const g of L.give || []) if (typeof g?.qty === 'string') { try { parseDice(g.qty); } catch { errors.push(`${lw}: give qty "${g.qty}" isn't dice`); } }
    };
    (Array.isArray(s.beats) ? s.beats : []).forEach((b, i) => {
      if (b?.vet === undefined) return;
      const vw = `${w} step ${i + 1} vet`;
      if (!b.vet || typeof b.vet !== 'object') { errors.push(`${vw} must be an object`); return; }
      if (b.vet.say !== undefined && !line(b.vet.say)) errors.push(`${vw}: say must be text, or { crawlerId: text, "*": text }`);
      if (b.vet.lead !== undefined) checkLead(`${vw}.lead`, b.vet.lead);
    });
    // a chase leg's roles (roam.js stations)
    (s.beats || []).forEach((b, i) => {
      const st = b.auto?.stations;
      if (st === undefined) return;
      const sw = `${w} step ${i + 1}: stations`;
      if (!Array.isArray(st) || st.length < 2) { errors.push(`${sw}: a leg needs at least two roles`); return; }
      const ids = new Set();
      st.forEach((x) => {
        if (!x?.id) errors.push(`${sw}: every role needs an id`);
        else if (ids.has(x.id)) errors.push(`${sw}: role "${x.id}" appears twice`);
        ids.add(x?.id);
        if (!x?.skill && !x?.stat && !x?.expr) errors.push(`${sw}: role "${x?.id}" needs a skill or a stat`);
      });
    });
    if (s.secrets !== undefined) {
      if (!Array.isArray(s.secrets)) errors.push(`${w}: secrets must be a list`);
      else {
        const seen = new Set();
        s.secrets.forEach((x, i) => {
          const sw = `${w} secret ${x?.id ? `"${x.id}"` : i + 1}`;
          if (!x?.id) errors.push(`${sw} has no id`);
          else if (seen.has(x.id)) errors.push(`${w}: secret id "${x.id}" is used twice`);
          else seen.add(x.id);
          const n = (s.beats || []).length;
          if (!Number.isInteger(x?.before) || x.before < 0 || x.before > n) errors.push(`${sw}: before must be a step number from 0 to ${n} (the steps count from 0; ${n} = after the last)`);
          checkLead(sw, x);
          if (x && !x.find) warnings.push(`${sw} has no find: nobody hears what was found`);
        });
      }
    }
    for (const id of s.npcs || []) if (!idx.npcs.has(id)) errors.push(`${w}: unknown npc "${id}"`);
    if (s.grid) {
      const g = gridOf(s);
      if (!s.map) errors.push(`${w}: grid needs a map image`);
      else if (!g) errors.push(`${w}: grid needs type "hex" or "square" and a number of cols`);
      else {
        if (s.grid.board !== undefined && (typeof s.grid.board !== 'string' || !s.grid.board)) errors.push(`${w}: grid.board must be a name`);
        if (s.grid.mask !== undefined && (!Array.isArray(s.grid.mask) || s.grid.mask.length !== g.rows || s.grid.mask.some((row) => typeof row !== 'string' || row.length !== g.cols))) {
          errors.push(`${w}: grid.mask must be ${g.rows} strings of ${g.cols} characters ('#' for rock)`);
        }
        if (s.grid.exits !== undefined) {
          if (!Array.isArray(s.grid.exits)) errors.push(`${w}: grid.exits must be a list of { to, label, cells }`);
          else s.grid.exits.forEach((e, n) => {
            const ew = `${w}: grid.exits[${n}]`;
            if (!e || typeof e !== 'object') { errors.push(`${ew} must be { to, label, cells }`); return; }
            if (!idx.scenes.has(e.to)) errors.push(`${ew}: unknown scene "${e.to}"`);
            if (e.label !== undefined && typeof e.label !== 'string') errors.push(`${ew}: label must be text`);
            if (!Array.isArray(e.cells) || !e.cells.length) errors.push(`${ew}: needs cells [[col, row], …]`);
            else for (const c of e.cells) if (!Array.isArray(c) || !isOpen(g, { col: c[0], row: c[1] })) errors.push(`${ew}: cell ${JSON.stringify(c)} is off the board or rock`);
          });
        }
        const onRock = (p) => Array.isArray(p) && inBounds(g, { col: p[0], row: p[1] }) && !isOpen(g, { col: p[0], row: p[1] });
        if (s.grid.npcs !== undefined) {
          if (!s.grid.npcs || typeof s.grid.npcs !== 'object' || Array.isArray(s.grid.npcs)) errors.push(`${w}: grid.npcs must be { "npc-id": [col, row] }`);
          else for (const [id, p] of Object.entries(s.grid.npcs)) {
            if (!idx.npcs.has(id)) errors.push(`${w}: grid.npcs names unknown npc "${id}"`);
            if (!Array.isArray(p) || !inBounds(g, { col: p[0], row: p[1] })) errors.push(`${w}: grid.npcs.${id} cell ${JSON.stringify(p)} is off the ${g.cols}×${g.rows} board`);
            else if (onRock(p)) errors.push(`${w}: grid.npcs.${id} cell ${JSON.stringify(p)} is rock in grid.mask`);
          }
        }
        for (const key of ['party', 'foes']) {
          if (s.grid[key] !== undefined && !Array.isArray(s.grid[key])) errors.push(`${w}: grid.${key} must be a list of [col, row]`);
          for (const p of s.grid[key] || []) {
            if (!Array.isArray(p) || !inBounds(g, { col: p[0], row: p[1] })) errors.push(`${w}: grid.${key} cell ${JSON.stringify(p)} is off the ${g.cols}×${g.rows} board`);
            else if (onRock(p)) errors.push(`${w}: grid.${key} cell ${JSON.stringify(p)} is rock in grid.mask`);
          }
        }
        const ch = s.grid.chase;
        if (ch !== undefined) {
          // a chase run on the map (chase.js): its route, its legs' steps, and who's in it
          const cellOk = (p, what) => {
            if (!Array.isArray(p) || !inBounds(g, { col: p[0], row: p[1] })) errors.push(`${w}: grid.chase ${what} ${JSON.stringify(p)} is off the ${g.cols}×${g.rows} board`);
            else if (onRock(p)) errors.push(`${w}: grid.chase ${what} ${JSON.stringify(p)} is rock in grid.mask`);
          };
          const steps = (s.beats || []).length;
          const isStep = (n) => Number.isInteger(n) && n >= 0 && n < steps;
          if (!ch || typeof ch !== 'object') errors.push(`${w}: grid.chase must be { route, legs, quarry }`);
          else {
            if (!Array.isArray(ch.route) || ch.route.length < 2) errors.push(`${w}: grid.chase.route needs at least two [col, row] waypoints`);
            for (const p of ch.route || []) cellOk(p, 'route point');
            if (!Array.isArray(ch.legs) || !ch.legs.length) errors.push(`${w}: grid.chase.legs needs at least one leg`);
            for (const [i, l] of (ch.legs || []).entries()) {
              if (!isStep(l?.step)) errors.push(`${w}: grid.chase leg ${i + 1}: step must be a step number in this scene`);
              if (l?.to !== undefined) cellOk(l.to, `leg ${i + 1} "to"`);
              if (l?.hazard) {
                if (!['junk', 'blast', 'fire', 'torch', 'dust'].includes(l.hazard.fx)) errors.push(`${w}: grid.chase leg ${i + 1}: hazard.fx must be junk, blast, fire, torch or dust`);
                for (const p of l.hazard.cells || []) cellOk(p, `leg ${i + 1} hazard cell`);
              }
            }
            for (const q of ch.quarry || []) {
              if (!isStep(q?.from)) errors.push(`${w}: grid.chase.quarry "from" must be a step number in this scene`);
              if (q?.npc && !idx.npcs.has(q.npc)) errors.push(`${w}: grid.chase.quarry names unknown npc "${q.npc}"`);
              if (q?.monster && !idx.monsters.has(q.monster)) errors.push(`${w}: grid.chase.quarry names unknown monster "${q.monster}"`);
              if (!q?.npc === !q?.monster) errors.push(`${w}: each grid.chase.quarry entry names one npc or one monster`);
            }
            if (ch.pursuers && !idx.monsters.has(ch.pursuers.monster)) errors.push(`${w}: grid.chase.pursuers names unknown monster "${ch.pursuers?.monster}"`);
            if (ch.until !== undefined && !isStep(ch.until)) errors.push(`${w}: grid.chase.until must be a step number in this scene`);
          }
        }
        // stage directions (chase.js walkMoves): a step's auto.walk (or a case's), a fight prompt's walk
        const checkWalk = (ww, walk) => {
          if (walk === undefined) return;
          if (!Array.isArray(walk)) { errors.push(`${ww}: walk must be a list of { who, to, fx? }`); return; }
          walk.forEach((x, i) => {
            const at = `${ww}: walk ${i + 1}`;
            const who = x?.who;
            if (!['answer', 'others', 'party'].includes(who) && !(typeof who === 'string' && ((who.startsWith('npc:') && idx.npcs.has(who.slice(4))) || (who.startsWith('c:') && idx.crawlers.has(who.slice(2)))))) errors.push(`${at}: who must be answer, others, party, npc:<id> or c:<crawler id>`);
            if (!Array.isArray(x?.to) || !x.to.length) errors.push(`${at}: to must be a list of [col, row]`);
            for (const p of x?.to || []) {
              if (!Array.isArray(p) || !inBounds(g, { col: p[0], row: p[1] })) errors.push(`${at}: cell ${JSON.stringify(p)} is off the ${g.cols}×${g.rows} board`);
              else if (onRock(p)) errors.push(`${at}: cell ${JSON.stringify(p)} is rock in grid.mask`);
            }
            if (x?.fx !== undefined) {
              if (!['junk', 'blast', 'fire', 'torch', 'dust'].includes(x.fx?.fx)) errors.push(`${at}: fx.fx must be junk, blast, fire, torch or dust`);
              for (const p of x.fx?.cells || []) if (!Array.isArray(p) || !inBounds(g, { col: p[0], row: p[1] })) errors.push(`${at}: fx cell ${JSON.stringify(p)} is off the board`);
            }
          });
        };
        (s.beats || []).forEach((b, i) => {
          checkWalk(`${w} step ${i + 1}`, b.auto?.walk);
          (b.auto?.cases || []).forEach((c, k) => checkWalk(`${w} step ${i + 1} case ${k + 1}`, c?.walk));
        });
        for (const e of s.encounters || []) (e.guide || []).forEach((x, i) => checkWalk(`${w} encounter "${e.id}" prompt ${i + 1}`, x?.walk));
        // your own spot on the map (roam.js): points of interest, and free roam's gate
        const spotOk = (p) => Array.isArray(p) && inBounds(g, { col: p[0], row: p[1] }) && !onRock(p);
        const stepHere = (n) => Number.isInteger(n) && n >= 0 && n < (s.beats || []).length;
        if (s.pois !== undefined) {
          if (!Array.isArray(s.pois)) errors.push(`${w}: pois must be a list of { id, spot, label, find }`);
          else {
            const seen = new Set();
            s.pois.forEach((x) => {
              const pw = `${w}: point of interest "${x?.id}"`;
              if (!x?.id) { errors.push(`${w}: every point of interest needs an id`); return; }
              if (seen.has(x.id)) errors.push(`${pw} appears twice`);
              seen.add(x.id);
              if (!spotOk(x.spot)) errors.push(`${pw}: spot ${JSON.stringify(x.spot)} is off the map or rock`);
              for (const gv of x.give || []) if (!idx.items.has(gv?.itemId)) errors.push(`${pw}: gives unknown item "${gv?.itemId}"`);
              if (x.loot && !idx.lootBoxes.has(x.loot)) errors.push(`${pw}: unknown loot box "${x.loot}"`);
              for (const k of ['from', 'until']) if (x[k] !== undefined && !stepHere(x[k])) errors.push(`${pw}: ${k} must be a step number in this scene`);
              if (x.roll !== undefined && (!x.roll || typeof x.roll !== 'object' || !(x.roll.skill || x.roll.stat))) errors.push(`${pw}: roll needs a skill or a stat`);
            });
          }
        }
        (s.beats || []).forEach((b, i) => {
          const roam = b.do?.roam ?? b.auto?.do?.roam;
          if (roam === undefined || roam === null) return;
          if (typeof roam !== 'object') { errors.push(`${w} step ${i + 1}: roam must be { gate?, label?, minutes? }`); return; }
          for (const p of roam.gate || []) if (!spotOk(p)) errors.push(`${w} step ${i + 1}: roam gate ${JSON.stringify(p)} is off the map or rock`);
        });
      }
    }
  }
  if (pack.veteran !== undefined) {
    const v = pack.veteran;
    if (!v || typeof v !== 'object' || Array.isArray(v)) errors.push('veteran must be { hello, praise }');
    else {
      if (v.hello !== undefined && typeof v.hello !== 'string' && !(v.hello && typeof v.hello === 'object')) errors.push('veteran.hello must be text, or { crawlerId: text, "*": text }');
      if (v.praise !== undefined && (!Array.isArray(v.praise) || v.praise.some((x) => typeof x !== 'string'))) errors.push('veteran.praise must be a list of lines');
    }
  }
  for (const a of pack.achievements || []) {
    if (a.lootBoxId !== undefined && !idx.lootBoxes.has(a.lootBoxId)) errors.push(`achievement "${a.id}": unknown loot box "${a.lootBoxId}"`);
    if (a.favor !== undefined && !(Number.isInteger(a.favor) && a.favor >= 0)) errors.push(`achievement "${a.id}": favor must be a whole number`);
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

/**
 * A campaign pack: everything a classic pack checks, with its ready-made crawlers (campaign.pregens)
 * standing in for the crawler list, plus the campaign's own parts (builder tables, the opening).
 */
function validateCampaignPack(pack) {
  const c = pack.campaign;
  if (!c || typeof c !== 'object') return { ok: false, errors: ['a campaign pack needs a "campaign" section'], warnings: [] };
  if (pack.crawlers?.length) return { ok: false, errors: ['a campaign pack’s crawlers are made at the table: leave "crawlers" empty and put ready-made ones in campaign.pregens'], warnings: [] };
  const pregens = c.pregens || [];
  const base = validatePack({ ...pack, format: PACK_FORMAT, kind: undefined, crawlers: pregens.length ? pregens : [STAND_IN] });
  const errors = base.errors.map((e) => e.replace(/^crawlers/, 'campaign.pregens'));
  const warnings = [...base.warnings];
  if (!base.ok && errors.length) return { ok: false, errors, warnings };
  const idx = indexPack(pack);
  const t = c.builder?.tables;
  if (!t || typeof t !== 'object') errors.push('campaign.builder.tables is missing');
  else {
    for (const kind of ['human']) if (!t.backgrounds?.[kind]?.length) errors.push(`campaign.builder.tables.backgrounds.${kind} needs at least one stage`);
    for (const [kind, stages] of Object.entries(t.backgrounds || {})) {
      for (const st of stages || []) {
        const w = `background ${kind}/${st.id}`;
        if (!st.id || !st.options?.length) { errors.push(`${w}: needs an id and options`); continue; }
        if (!Number.isInteger(st.rank)) errors.push(`${w}: rank must be a whole number`);
        for (const o of st.options) if (!o.id || !o.name || !(o.skills?.length >= (st.pick ?? 2))) errors.push(`${w}: option "${o.id || o.name}" needs an id, a name and at least ${st.pick ?? 2} skills`);
      }
    }
    for (const list of ['weapons', 'styles', 'spells']) {
      for (const w of t[list] || []) {
        if (!w.id || !w.name || !w.skill) errors.push(`${list} "${w.id || w.name}": needs an id, a name and a skill`);
        if (w.die) { try { parseDice(w.die); } catch (e) { errors.push(`${list} "${w.id}": ${e.message}`); } }
        for (const it of w.items || []) if (!idx.items.has(it.itemId)) errors.push(`${list} "${w.id}": unknown item "${it.itemId}"`);
        for (const b of w.loot || []) if (!idx.lootBoxes.has(b)) errors.push(`${list} "${w.id}": unknown loot box "${b}"`);
      }
    }
    for (const g of t.grants || []) if (g.itemId && !idx.items.has(g.itemId)) errors.push(`grants: unknown item "${g.itemId}"`);
    for (const k of t.kits || []) for (const it of k.items || []) if (!idx.items.has(it.itemId)) errors.push(`kit "${k.id}": unknown item "${it.itemId}"`);
  }
  const op = c.opening || {};
  for (const key of ['announceScene', 'stairsScene', 'firstScene']) if (op[key] && !idx.scenes.has(op[key])) errors.push(`campaign.opening.${key}: unknown scene "${op[key]}"`);
  if (c.guildScene && !idx.scenes.has(c.guildScene)) errors.push(`campaign.guildScene: unknown scene "${c.guildScene}"`);
  if (op.countdown !== undefined && !(Number(op.countdown) > 0)) errors.push('campaign.opening.countdown is a number of seconds');
  if (op.door && !(op.door.question && op.door.options?.length >= 2)) errors.push('campaign.opening.door needs a question and at least two options');
  const crIds = new Set();
  for (const cr of c.crossroads || []) {
    if (!cr?.id || !cr.question || !(cr.options?.length >= 2)) { errors.push(`campaign.crossroads "${cr?.id || '?'}": needs id, question and at least two options`); continue; }
    if (crIds.has(cr.id)) errors.push(`campaign.crossroads: id "${cr.id}" is used twice`);
    crIds.add(cr.id);
    for (const o of cr.options) {
      if (!o?.id || !o.label) errors.push(`crossroads "${cr.id}": every option needs id and label`);
      for (const eff of o.effects || []) {
        if (eff?.scene && !idx.scenes.has(eff.scene)) errors.push(`crossroads "${cr.id}" option "${o.id}": unknown scene "${eff.scene}"`);
        if (eff?.loot && !idx.lootBoxes.has(eff.loot)) errors.push(`crossroads "${cr.id}" option "${o.id}": unknown loot box "${eff.loot}"`);
        if (eff?.achievement && !idx.achievements.has(eff.achievement)) errors.push(`crossroads "${cr.id}" option "${o.id}": unknown achievement "${eff.achievement}"`);
        if (eff?.guide && !idx.npcs.has(eff.guide)) errors.push(`crossroads "${cr.id}" option "${o.id}": unknown guide "${eff.guide}"`);
      }
    }
  }
  for (const s of pack.scenes || []) {
    for (const b of s.beats || []) {
      const cid = b.do?.crossroads ?? b.auto?.do?.crossroads;
      if (cid && !crIds.has(cid)) errors.push(`scene "${s.id}": unknown crossroads "${cid}"`);
    }
  }
  for (const q of c.quests || []) {
    if (!q?.id || !q.title) errors.push(`campaign.quests: every quest needs id and title`);
    if (q?.achievement && !idx.achievements.has(q.achievement)) errors.push(`quest "${q.id}": unknown achievement "${q.achievement}"`);
    if (q?.lootBoxId && !idx.lootBoxes.has(q.lootBoxId)) errors.push(`quest "${q.id}": unknown loot box "${q.lootBoxId}"`);
  }
  if (!pregens.length) warnings.push('campaign has no ready-made crawlers: everyone will have to build one');
  return { ok: errors.length === 0, errors, warnings };
}

// so a campaign with no ready-made crawlers still gets the rest of its pack checked
const STAND_IN = { id: '__stand-in', name: 'Stand-in', stats: { str: { enhanced: 3, mod: 2 }, int: { enhanced: 3, mod: 2 }, con: { enhanced: 3, mod: 2 }, dex: { enhanced: 3, mod: 2 }, cha: { enhanced: 3, mod: 2 } }, health: { max: 20, boxes: 10 }, attacks: [], skills: [], inventory: [] };
