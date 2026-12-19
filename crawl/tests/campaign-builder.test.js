import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCrawler, draftProblems, draftReady, backgroundSkills, rollStats, statProblems, rankDie, attackFor, combatChoices } from '../src/campaign/builder.js';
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

test('attacks: base die + rank die + stat mod, unarmed always included', () => {
  const c = buildCrawler(draft(), TABLES);
  const [unarmed, pan] = c.attacks;
  assert.equal(unarmed.name, 'Scrapping');
  assert.equal(unarmed.rank, 3);
  assert.equal(unarmed.damage, '1d4+1d2+2', 'rank 3 adds 1d2; STR 5 is +2');
  assert.equal(pan.damage, '1d6+1d2+2');
  assert.equal(pan.baseDamage, '1d6');
  assert.equal(pan.rankDie, '1d2', 'kept apart so a critical can double only the base dice later');
  assert.deepEqual(c.inventory.find((i) => i.itemId === 'frying-pan'), { itemId: 'frying-pan', qty: 1, equipped: true });
  assert.equal(rankDie(0), '');
  assert.equal(rankDie(1), '1');
  assert.equal(rankDie(5), '1d4');
  assert.equal(rankDie(11), '1d10');
  assert.equal(attackFor({ name: 'x', die: '1d4', stat: 'str' }, 1, { str: 5 }).damage, '1d4+3', 'a flat rank bonus folds into the mod');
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
  assert.equal(zap.damage, '1d6+1d2+3');
  assert.equal(zap.mana, 1);
  assert.equal(c.mana.max, 6);
  assert.ok(c.skills.some((s) => s.name === 'Patch Up' && s.type === 'Passive'));
  assert.deepEqual(c.inventory.map((i) => i.itemId), ['blue-soda', 'flashlight', 'trail-mix']);
  assert.equal(c.inventory.find((i) => i.itemId === 'trail-mix').qty, 2);
});

test('personal hooks and backgrounds become sheet notes', () => {
  const c = buildCrawler(draft(), TABLES);
  assert.deepEqual(c.notes.map((n) => n.title), ['Before the dungeon', 'Past trauma', 'Loose end', 'Regret']);
  assert.equal(c.notes[0].text, 'Paper Route Kid · Band Camp · Baker · Kayaking');
});

test('unfinished drafts list what is missing, step by step', () => {
  const p = draftProblems({ kind: 'human', stats: {} }, TABLES);
  assert.deepEqual(p.identity, ['give your crawler a name']);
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
  const d = { ...draft(), kind: 'animal', species: 'Goat', size: 'Petite (3)', backgrounds: { pup: { option: 'barn', skills: ['Sniffing', 'Hiding'] } } };
  const c = buildCrawler(d, TABLES);
  assert.equal(c.race, 'Goat');
  assert.equal(c.aiFavor, 0);
  assert.equal(c.size, 'Petite (3)');
  assert.equal(c.attacks[0].name, 'Nip');
});
