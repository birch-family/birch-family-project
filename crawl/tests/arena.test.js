import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASES, ELEMENTS, PARTS, PROPS } from '../src/kit/parts.js';
import { heldItem, HELD_MODELS, PART_MODELS } from '../src/arena/models.js';
import { WORN_MODELS } from '../src/arena/wear.js';
import { makeFigure, pose, REST } from '../src/arena/people.js';
import { PROP_MODELS, propSculpt } from '../src/arena/scene.js';
import { actFor, beatsFor, cleanLook, crawlerBody, crawlerLook, foeBody, foeWeapon, gearOf, planFight, themeOf, LOOKS } from '../src/arena/plan.js';
import { WORLD_ROOMS } from '../src/world/map.js';

const held = Object.values(BASES).filter((b) => b.slot === 'hands');
const worn = Object.values(BASES).filter((b) => b.slot && b.slot !== 'hands');
const item = (base, x = {}) => ({ id: base, name: base, custom: true, equippable: true, kind: BASES[base].slot === 'hands' ? 'weapon' : 'armor', base, ...x });
const verts = (fig, joint) => { let n = 0; for (const o of fig.userData.j[joint]?.children || []) if (o.isMesh) n += o.geometry.attributes.position.count; return n; };
const finite = (g) => g.attributes.position.array.every(Number.isFinite) && g.attributes.normal.array.every(Number.isFinite);

test('everything on the parts list has a model, and nothing is missing', () => {
  assert.deepEqual(held.map((b) => b.id).filter((id) => !HELD_MODELS.includes(id)), []);
  assert.deepEqual(Object.keys(PARTS).filter((p) => !PART_MODELS.includes(p)), []);
  assert.deepEqual((Array.isArray(PROPS) ? PROPS : Object.keys(PROPS)).filter((p) => !PROP_MODELS.includes(p)), []);
  for (const kind of ['human', 'animal']) assert.deepEqual(worn.map((b) => b.id).filter((id) => !WORN_MODELS[kind].includes(id)), [], kind);
});

test('every held item draws with every part that fits it, every element, and anything strapped on', () => {
  for (const b of held) {
    const plain = heldItem({ base: b.id, parts: [], name: '' }).sculpt.parts.length;
    for (const p of Object.keys(PARTS).filter((x) => b.mounts.includes(PARTS[x].mount))) assert.ok(heldItem({ base: b.id, parts: [p], name: '' }).sculpt.parts.length > plain, `${p} shows on ${b.id}`);
    for (const e of Object.keys(ELEMENTS)) assert.ok(heldItem({ base: b.id, parts: [], element: e, name: '' }).sculpt.parts.length > plain, `${e} shows on ${b.id}`);
    const all = heldItem({ base: b.id, parts: [], name: '', strapped: { base: 'gadget', name: 'Toaster' } });
    assert.ok(all.sculpt.parts.length > plain && finite(all.sculpt.geometry()) && all.tip.every(Number.isFinite), b.id);
  }
});

test('a shield is on the arm and never on the torso, on every body, whatever it claims', () => {
  for (const body of ['human', 'cat', 'goat-folk', 'goblin', 'ape', 'blob', 'flyer', 'bug']) {
    for (const slot of ['torso', 'head', 'accessories', 'hands', undefined]) {
      const gear = gearOf([item('shield', { name: 'Dented Buckler', kind: 'armor', slot })]);
      assert.deepEqual(gear.map((g) => g.joint), ['hold2']);
      const bare = makeFigure({ body, look: {}, gear: [], seed: 1 }); const fig = makeFigure({ body, look: {}, gear, seed: 1 });
      assert.ok(verts(fig, 'hold2') > 0, `${body} holds it`);
      assert.equal(verts(fig, 'body'), verts(bare, 'body'), `${body}'s torso is untouched`);
    }
  }
});

test('held things only ever go in hands, worn things only ever on the body, on every body', () => {
  for (const body of ['human', 'cat', 'goat-folk']) {
    for (const b of held) {
      const gear = gearOf([item(b.id)]); assert.ok(['hold', 'hold2'].includes(gear[0].joint), b.id);
    }
    for (const b of worn) {
      const gear = gearOf([item(b.id)]); assert.equal(gear[0].joint, 'worn', b.id);
      const fig = makeFigure({ body, look: {}, gear, seed: 1 });
      assert.equal(verts(fig, 'hold') + verts(fig, 'hold2'), 0, `${b.id} isn’t in ${body}'s hand`);
      assert.ok(Object.values(fig.userData.j).some((g) => g.children.some((o) => o.isMesh && !finite(o.geometry))) === false);
      pose(fig, 1, { ...REST(), swing: 1 });
    }
  }
});

test('two hands: a two-hander fills both, a weapon and shield take one each, a third thing isn’t drawn', () => {
  assert.deepEqual(gearOf([item('maul'), item('shield')]).map((g) => [g.joint, !!g.both]), [['hold', true]]);
  assert.deepEqual(gearOf([item('shield'), item('sword')]).map((g) => [g.build.base, g.joint]), [['sword', 'hold'], ['shield', 'hold2']]);
  assert.deepEqual(gearOf([item('knife'), item('axe'), item('bat')]).map((g) => g.joint), ['hold', 'hold2']);
});

test('names become the right bodies and weapons', () => {
  for (const [race, body] of [['Human', 'human'], ['Feline (Tortoiseshell)', 'cat'], ['Caprid (Enhanced Goat)', 'goat-folk'], ['Cocker Spaniel dog', 'dog'], ['', 'human'], ['Ratkin', 'human']]) assert.equal(crawlerBody(race), body, race);
  for (const [name, body] of [['Goblin Chopper', 'goblin'], ['Dungeon Baboon', 'ape'], ['Blighted Sewer Rat', 'rat'], ['Giant Spider', 'bug'], ['Slime', 'blob'], ['Skeleton Guard', 'human'], ['Vampire Bat', 'flyer']]) assert.equal(foeBody({ name }), body, name);
  for (const [attack, base] of [['Rusty Shiv', 'knife'], ['Cleaver Swing', 'machete'], ['Gnawing Bite', undefined], ['Frenzied Mauling', undefined], ['', undefined]]) assert.equal(foeWeapon(attack)?.base, base, attack);
  assert.equal(actFor(item('shotgun')), 'shoot'); assert.equal(actFor(item('spear')), 'thrust'); assert.equal(actFor(null, 'Magic Missile', 1), 'cast'); assert.equal(actFor(null, 'Heavy Punch'), 'punch');
});

test('a plan shows the living, the mates who are here, and what’s lying about', () => {
  const me = { id: 'p', name: 'A', race: 'Human', hp: 5, maxHp: 10, inventory: [{ itemId: 'shield', qty: 1, equipped: true }, { itemId: 'bat', qty: 1, equipped: false }] };
  const plan = planFight({ me, crawlers: [{ id: 'q', name: 'B', race: 'Cat', hp: 3, maxHp: 3 }], mobs: [{ id: 'm', name: 'Goblin', hp: 4, maxHp: 8, attackName: 'Rusty Shiv', status: { burning: 2 } }, { id: 'd', name: 'Rat', hp: 0, down: true }], room: { title: 'The Bookstore' }, props: [{ prop: 'fire' }], resolve: (id) => item(id) });
  assert.deepEqual(plan.fighters.map((f) => [f.id, f.side, f.body]), [['p', 'hero', 'human'], ['q', 'hero', 'cat'], ['m', 'foe', 'goblin']]);
  assert.deepEqual(plan.fighters[0].gear.map((g) => g.build.base), ['shield']);
  assert.deepEqual(plan.fighters[2].status, ['burning']);
  assert.equal(plan.theme, 'books'); assert.deepEqual(plan.props, ['fire']);
  for (const r of WORLD_ROOMS) assert.ok(themeOf(r));
  for (const id of PROP_MODELS) assert.ok(finite(propSculpt(id).geometry()), id);
});

test('every roll the rules can produce acts out as something', () => {
  const ret = [{ mobId: 'm', attackName: 'Rusty Shiv', hit: true, dealt: 2 }, { mobId: 'm', skipped: true, dot: 1 }, { mobId: 'm', felled: true, dot: 3 }];
  assert.deepEqual(beatsFor({ kind: 'attack', weaponName: 'Bat', mobId: 'm', hit: true, dealt: 3, mobHpAfter: 5 }, 'p', { item: item('bat') }).map((b) => [b.act, b.from, b.to, b.after]), [['swing', 'p', 'm', 5]]);
  assert.deepEqual(beatsFor({ retaliation: ret }, 'p', { phase: 'retaliation' }).map((b) => b.act), ['swing', 'dazed', 'dot']);
  for (const kind of ['stunt', 'check', 'guard', 'flee']) assert.equal(beatsFor({ kind }, 'p')[0].act, kind);
  assert.deepEqual(beatsFor({ kind: 'retaliation', retaliation: [] }, 'p'), []);
});

test('looks: only real choices are kept, and nobody is left without one', () => {
  assert.equal(cleanLook({ skin: 'url(x)', nope: 1 }), null); assert.equal(cleanLook(null), null);
  assert.deepEqual(cleanLook({ skin: 'Tan', hair: 'Teal', extra: 'x', style: 'constructor' }), { skin: 'Tan', hair: 'Teal' });
  const l = crawlerLook({ id: 'p', race: 'Human' }); assert.ok(l.skin && l.hair && l.style);
  assert.equal(crawlerLook({ id: 'p', race: 'Human', look: { hair: 'Teal' } }).hair, LOOKS.hair.Teal);
});
