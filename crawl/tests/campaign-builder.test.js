import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCrawler, draftProblems, draftReady, backgroundSkills, rollStats, statProblems, rankDie, attackFor, combatChoices, combatLabel, combatFormula, kitsFor, customKitSlotsFor, rollCrawlerNumber, formatNumber, previewSheet, takenSkills, skillLabel, skillDetail } from '../src/campaign/builder.js';
import { createRng } from '../src/campaign/rng.js';
import { validatePack } from '../src/pack.js';
import { TABLES, draft } from './campaign-fixture.js';

test('a finished draft builds a sheet the fight engine already reads', () => {
  const c = buildCrawler(draft(), TABLES);
  assert.equal(c.id, 'pat-example');
  assert.equal(c.level, 1);
  assert.equal(c.crawlerNumber, '1,234,567');
  assert.deepEqual(c.stats.con, { enhanced: 6, unenhanced: 6, mod: 3 });
  assert.equal(c.stats.cha.mod, 1, 'a 2 is +1');
  assert.deepEqual(c.health, { max: 30, boxes: 10 }, 'ten slots of the CON mod');
  assert.equal(c.mana.max, 3, 'max mana is the INT score');
  assert.equal(c.evade, 2, 'evade is the DEX mod');
  assert.equal(c.aiFavor, 1);
  assert.equal(c.size, 'Medium (4)');
  // A one-crawler pack made of it passes the same validator Par's sheets do.
  const pack = { format: 'crawl-pack/1', id: 't', title: 't', rules: { statMods: true, healthSlotIsConMod: true }, crawlers: [c], items: c.inventory.map((i) => ({ id: i.itemId, name: i.itemId })), monsters: [], scenes: [{ id: 's', title: 's' }] };
  const { errors } = validatePack(pack);
  assert.deepEqual(errors.filter((e) => /crawler/.test(e)), []);
});

test('attacks: to-hit is rank + stat mod, damage is base dice + damage stat mod (no rank die)', () => {
  const c = buildCrawler(draft(), TABLES);
  const [unarmed, pan] = c.attacks;
  assert.equal(unarmed.name, 'Scrapping');
  assert.equal(unarmed.rank, 3);
  assert.equal(unarmed.statMod, 2, 'STR 5 is +2');
  assert.equal(unarmed.damage, '1d4+2', 'the printed Level 1 sheets add no rank die (only effects like that do)');
  assert.equal(pan.damage, '1d6+2');
  assert.equal(pan.baseDamage, '1d6');
  assert.deepEqual(c.inventory.find((i) => i.itemId === 'frying-pan'), { itemId: 'frying-pan', qty: 1, equipped: true });
  // the rank damage die, for effects that add one
  assert.equal(rankDie(0), '');
  assert.equal(rankDie(1), '1');
  assert.equal(rankDie(3), '1d2');
  assert.equal(rankDie(5), '1d4');
  assert.equal(rankDie(11), '1d10');
  // to-hit and damage can use different stats, and some damage adds no stat at all
  const bow = attackFor({ name: 'Bow', die: '1d6', hit: 'dex', dmg: 'str', range: 100 }, 3, { str: 2, dex: 6 });
  assert.equal(bow.statMod, 3, 'DEX 6 to hit');
  assert.equal(bow.damage, '1d6+1', 'STR 2 on damage');
  assert.equal(attackFor({ name: 'Gun', die: '1d8', hit: 'dex', dmg: null, range: 150 }, 3, { dex: 5 }).damage, '1d8');
  assert.equal(attackFor({ name: 'Rock', die: '1d4', range: 40 }, 3, { str: 2, dex: 6 }).hitStat, 'dex', 'ranged defaults to DEX');
});

test('the same skill from two backgrounds does not stack; the higher rank wins', () => {
  const { skills, wasted } = backgroundSkills(draft(), TABLES);
  const end = skills.find((s) => s.name === 'Endurance');
  assert.equal(end.rank, 3, 'job rank 3 beats teen rank 1');
  assert.deepEqual(wasted, [{ name: 'Endurance', stage: 'job', rank: 1 }]);
  assert.equal(skills.find((s) => s.name === 'Swimming').rank, 2);
  assert.equal(skills.find((s) => s.name === 'Perception').type, 'Unopposed');
});

test('a background weapon skill picked again as the weapon is not doubled', () => {
  const d = draft({ backgrounds: { ...draft().backgrounds, job: { option: 'night-guard', skills: ['Sling', 'Perception'] } }, combat: { id: 'sling' } });
  const c = buildCrawler(d, TABLES);
  const sling = c.attacks.find((a) => a.skill === 'Sling');
  assert.equal(sling.rank, 3);
  assert.equal(sling.range, 60);
  assert.ok(!c.skills.some((s) => s.name === 'Sling'), 'it lives on the attack line, not twice');
  assert.ok(c.built.wasted.some((w) => w.name === 'Sling' && w.stage === 'combat'));
  assert.equal(c.skills.find((s) => s.name === 'Perception').rank, 3);
});

test('starting spells need the stat; granted skills and kits are added', () => {
  const low = draft({ combat: { id: 'zap' } });
  assert.match(draftProblems(low, TABLES).combat[0], /needs INT 4\+/);
  assert.equal(combatChoices(low, TABLES).find((c) => c.id === 'zap').ok, false);
  const ok = draft({ combat: { id: 'zap' }, stats: { method: 'array', values: { str: 2, int: 6, con: 5, dex: 4, cha: 3 } } });
  const c = buildCrawler(ok, TABLES);
  const zap = c.attacks.find((a) => a.name === 'Static Zap');
  assert.equal(zap.damage, '1d6+3');
  assert.equal(zap.mana, 1);
  assert.equal(c.mana.max, 6);
  assert.ok(c.skills.some((s) => s.name === 'Patch Up' && s.type === 'Passive'));
  assert.deepEqual(c.inventory.map((i) => i.itemId), ['blue-soda', 'patch-up-spell', 'flashlight', 'trail-mix']);
  assert.equal(c.inventory.find((i) => i.itemId === 'trail-mix').qty, 2);
});

test('personal hooks and backgrounds become sheet notes', () => {
  const c = buildCrawler(draft(), TABLES);
  assert.deepEqual(c.notes.map((n) => n.title), ['Before the dungeon', 'Past trauma', 'Loose end', 'Regret']);
  const told = buildCrawler(draft({ story: { outside: 'Walking the dog', party: '' }, personal: { ...draft().personal, secret: { regret: true } } }), TABLES);
  assert.deepEqual(told.notes.map((n) => n.title), ['Before the dungeon', 'Past trauma', 'Loose end', 'Regret', 'Why I was outside']);
  assert.equal(told.notes.find((n) => n.title === 'Regret').secret, true, 'a hook kept private is marked');
  assert.equal(c.notes[0].text, 'Paper Route Kid · Band Camp · Baker · Kayaking');
});

test('unfinished drafts list what is missing, step by step', () => {
  const p = draftProblems({ kind: 'human', stats: {} }, TABLES);
  assert.deepEqual(p.identity, ['give your crawler a name', 'pick or roll a crawler number']);
  assert.deepEqual(p.story, [], 'the session-zero questions are optional');
  assert.equal(p.backgrounds.length, 4);
  assert.deepEqual(p.stats, ['set every stat (missing str, int, con, dex, cha)']);
  assert.equal(p.combat.length, 1);
  assert.equal(p.personal.length, 3);
  assert.equal(p.kit.length, 1);
  assert.equal(draftReady(draft(), TABLES), true);
  assert.throws(() => buildCrawler({ ...draft(), name: '' }, TABLES), /identity: give your crawler a name/);
  const twice = draft({ backgrounds: { ...draft().backgrounds, early: { option: 'paper-route', skills: ['Running', 'Running'] } } });
  assert.match(draftProblems(twice, TABLES).backgrounds[0], /pick 2 different skills/);
  const wrong = draft({ backgrounds: { ...draft().backgrounds, early: { option: 'paper-route', skills: ['Running', 'Haggling'] } } });
  assert.match(draftProblems(wrong, TABLES).backgrounds.join(' '), /Haggling isn't one of Paper Route Kid's skills/);
  assert.match(draftProblems(draft({ crawlerNumber: '12' }), TABLES).identity[0], /crawler number runs 500,000/);
});

test('stats: the standard array once each, or rolled dice rerolling 1s', () => {
  assert.deepEqual(statProblems({ method: 'array', values: { str: 2, int: 3, con: 4, dex: 5, cha: 6 } }), []);
  assert.match(statProblems({ method: 'array', values: { str: 6, int: 6, con: 4, dex: 5, cha: 2 } })[0], /use each of 2, 3, 4, 5, 6 once/);
  assert.match(statProblems({ method: 'roll', values: { str: 1, int: 6, con: 4, dex: 5, cha: 2 } })[0], /2 to 6/);
  assert.match(statProblems({ values: {} })[0], /set every stat/);
  const rolled = rollStats(createRng('stats'));
  assert.deepEqual(Object.keys(rolled), ['str', 'int', 'con', 'dex', 'cha']);
  assert.ok(Object.values(rolled).every((v) => v >= 2 && v <= 6));
  assert.deepEqual(rollStats(createRng('stats')), rolled, 'same seed, same stats');
  let ones = 0;
  const fake = () => (ones++ < 3 ? 1 : 4);
  assert.deepEqual(rollStats(fake), { str: 4, int: 4, con: 4, dex: 4, cha: 4 }, '1s are rerolled');
});

test('animal crawlers use their own tables and start with no AI Favor', () => {
  assert.deepEqual(draftProblems({ ...draft(), kind: 'animal', backgrounds: {} }, TABLES).identity, ['say what kind of animal you are']);
  const d = { ...draft(), kind: 'animal', species: 'Goat', size: 'Petite (3)', backgrounds: { pup: { option: 'barn', skills: ['Sniffing', 'Hiding'] } } };
  const c = buildCrawler(d, TABLES);
  assert.equal(c.race, 'Goat');
  assert.equal(c.aiFavor, 0);
  assert.equal(c.size, 'Petite (3)');
  assert.equal(c.attacks[0].name, 'Nip');
});

test('a hand-to-hand style brings its damage effect and a weapon box', () => {
  const c = buildCrawler(draft({ combat: { id: 'slap' } }), TABLES);
  const slap = c.attacks.find((a) => a.skill === 'Slapfighting');
  assert.equal(slap.rank, 3);
  assert.equal(slap.statMod, 2, 'DEX 4 to hit');
  assert.equal(slap.damage, '1d2+2', 'STR 5 on damage');
  assert.deepEqual(c.skills.find((s) => s.name === 'Big Slap'), { name: 'Big Slap', rank: 3, type: 'Passive', notes: 'Add a rank damage die.' });
  assert.deepEqual(c.startLoot, ['bronze-weapon-box']);
});

test('a combat choice is required, and unknown ones are refused', () => {
  assert.match(draftProblems(draft({ combat: null }), TABLES).combat[0], /choose a weapon, a fighting style or a starting spell/);
  assert.match(draftProblems(draft({ combat: { id: 'laser' } }), TABLES).combat[0], /choose/);
});

test('custom starting stuff becomes items of its own', () => {
  const d = draft({ kit: 'custom', custom: { clothes: 'Pajamas', useful: 'A road flare', weird: '' } });
  assert.deepEqual(draftProblems(d, TABLES).kit, ['write your weird stuff']);
  const c = buildCrawler({ ...d, custom: { ...d.custom, weird: 'A rubber duck' } }, TABLES);
  assert.deepEqual(c.newItems.map((i) => [i.id, i.name]), [['pat-example-clothes', 'Pajamas'], ['pat-example-useful', 'A road flare'], ['pat-example-weird', 'A rubber duck']]);
  assert.equal(c.inventory.find((i) => i.itemId === 'pat-example-clothes').equipped, true);
});

test('crawler numbers: rolled in range and written with commas', () => {
  const rng = createRng('number');
  for (let i = 0; i < 50; i += 1) {
    const n = rollCrawlerNumber(rng);
    assert.ok(n >= 500000 && n <= 12900000);
  }
  assert.equal(formatNumber('4102577'), '4,102,577');
  assert.equal(formatNumber(''), '');
});

test('the live preview works on a half-made draft', () => {
  const p = previewSheet({ name: 'Pat', stats: {} }, TABLES);
  assert.equal(p.stats, null);
  assert.equal(p.health, null);
  const full = previewSheet(draft(), TABLES);
  assert.deepEqual(full.health, { max: 30, slots: 10, perSlot: 3 });
  assert.equal(full.mana, 3);
  assert.deepEqual(full.attacks.map((a) => [a.name, a.toHit, a.damage]), [['Scrapping', 5, '1d4+2'], ['Frying Pan (Pan)', 5, '1d6+2']]);
  assert.equal(takenSkills(draft(), TABLES, 'job').Endurance, 'teens');
});

test('skillLabel and skillDetail format stat tags, passive skills, and rules notes', () => {
  const tables = {
    skills: {
      Streetwise: { type: 'Unopposed', notes: 'Rumors and who is in charge.' },
      Stealth: { type: 'INT-Opposed', notes: 'Go unnoticed out of sight.' },
      Catcher: { type: 'Passive', notes: 'Take a hit meant for an adjacent ally.' },
    },
  };
  assert.equal(skillLabel({ name: 'Streetwise', stat: 'cha' }, tables), 'Streetwise (CHA)');
  assert.equal(skillLabel({ name: 'Catcher', stat: null }, tables), 'Catcher (Passive)');
  assert.equal(skillLabel({ name: 'Mystery', stat: null }, tables), 'Mystery (Passive)');
  assert.equal(skillDetail({ name: 'Streetwise', stat: 'cha' }, tables), 'Rumors and who is in charge.');
  assert.equal(skillDetail({ name: 'Stealth', stat: 'dex' }, tables), 'INT-Opposed · Go unnoticed out of sight.');
  assert.equal(skillDetail({ name: 'Catcher', stat: null }, tables), 'Take a hit meant for an adjacent ally.');
  assert.equal(skillDetail({ name: 'Unknown', stat: 'str' }, tables), '');
});

test('combatLabel and combatFormula always show the to-hit stat and damage formula', () => {
  const crossbow = { name: 'Crossbow', die: '1d8', hit: 'dex', dmg: null, range: 50 };
  const bow = { name: 'Bow', die: '1d6', hit: 'dex', dmg: 'str', range: 100 };
  const club = { name: 'Club', die: '1d6', hit: 'str', dmg: 'str' };
  const spell = { name: 'Dirt Clod', die: '1d2', hit: 'int', dmg: 'int', range: 100, mana: 1 };
  assert.equal(combatLabel(crossbow), 'Crossbow (DEX)');
  assert.equal(combatLabel(bow), 'Bow (DEX)');
  assert.equal(combatLabel(club), 'Club (STR)');
  assert.equal(combatLabel(spell), 'Dirt Clod (INT)');
  assert.equal(combatFormula(crossbow), 'DEX to hit · 1d8 · 50 ft');
  assert.equal(combatFormula(bow), 'DEX to hit · 1d6+STR · 100 ft');
  assert.equal(combatFormula(spell), 'INT to hit · 1d2+INT · 100 ft · 1 mana');
});

test('kitsFor and customKitSlotsFor separate human and animal starting stuff', () => {
  const tables = {
    ...TABLES,
    kits: [
      { id: 'athlete', name: 'Athlete', kinds: ['human'], items: [{ itemId: 'flashlight', qty: 1 }] },
      { id: 'house-pet', name: 'House Pet', kinds: ['animal'], items: [{ itemId: 'trail-mix', qty: 1 }] },
      { id: 'either', name: 'Either', items: [] },
    ],
  };
  assert.deepEqual(kitsFor({ kind: 'human' }, tables).map((k) => k.id), ['athlete', 'either']);
  assert.deepEqual(kitsFor({ kind: 'animal' }, tables).map((k) => k.id), ['house-pet', 'either']);
  assert.equal(customKitSlotsFor({ kind: 'human' })[0].label, 'Clothes');
  assert.match(customKitSlotsFor({ kind: 'animal' })[0].label, /Collar/i);
  const badAnimal = { ...draft({ kind: 'animal', species: 'Cat', size: 'Small (2)', kit: 'athlete' }), backgrounds: { pup: { option: 'barn', skills: ['Sniffing', 'Hiding'] } } };
  assert.deepEqual(draftProblems(badAnimal, tables).kit, ['choose your starting stuff']);
});
