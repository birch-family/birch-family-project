// Rewards under autopilot: boxes handed out in back-to-back steps go out on one card (two cards
// sounded like getting the same box twice), and an achievement with its own card doesn't also pop
// up on the TV on top of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack, validatePack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove } from '../src/autopilot.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
// the boss scene ends with the killer's box, then everyone else's (as the book's first fight does)
const boss = pack.scenes.find((s) => s.id === 'boss');
boss.beats.splice(5, 1,
  { text: 'The killer gets the silver box.', do: { loot: 'silver-kiosk', pick: true }, auto: { who: { killed: 'any' } } },
  { text: 'Everyone else gets the bronze one.', do: { loot: 'bronze-snack', pick: true }, auto: { who: { notKilled: 'any' } } },
  { text: 'On we go.', auto: { title: 'Onwards', text: 'Off you go.' } });
const idx = indexPack(pack);

function run(state, actions, now = 1000) {
  let s = state;
  const fx = [];
  for (const a of actions) {
    const r = reduce(s, idx, a, now);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
    fx.push(...r.fx);
  }
  return { s, fx };
}

/** Rosa and Theo on phones, autopilot on, at the boss scene with steps before `from` done. */
function at(from) {
  let { s } = run(createGame(pack), [
    { type: 'claim', crawlerId: 'rosa', by: 'p1' },
    { type: 'claim', crawlerId: 'theo', by: 'p2' },
    { type: 'absent', crawlerId: 'lou', absent: true },
    { type: 'absent', crawlerId: 'wren', absent: true },
    { type: 'autopilot', on: true },
    { type: 'set-scene', sceneId: 'boss' },
    ...Array.from({ length: from }, (_, index) => ({ type: 'beat', sceneId: 'boss', index })),
  ]);
  s = structuredClone(s);
  s.lastFight = { downs: [{ monsterId: 'escalator-king', by: 'c:rosa' }] };
  return s;
}

test('the pack with the two box steps is valid', () => {
  assert.deepEqual(validatePack(pack).errors, []);
});

test('boxes in back-to-back steps go out together, on one card with one voice line', () => {
  let s = at(5);
  const m = nextMove(s, idx, { now: 5000, voice: false });
  const gives = m.acts.filter((a) => a.type === 'give-loot');
  assert.deepEqual(gives.map((a) => [a.crawlerId, a.lootBoxId]), [['rosa', 'silver-kiosk'], ['theo', 'bronze-snack']]);
  const cards = m.acts.filter((a) => a.type === 'prompt');
  assert.equal(cards.length, 1, 'one card');
  assert.match(cards[0].text, /Rosa Vega: .*\nTheo Park: /);
  assert.equal(cards[0].title, '🎁 Loot boxes for everyone');
  assert.ok(cards[0].clip, 'one voice line');
  ({ s } = run(s, m.acts, 5000));
  assert.equal(s.crawlers.rosa.pendingLoot.length, 1, 'Rosa: one box');
  assert.equal(s.crawlers.theo.pendingLoot.length, 1, 'Theo: one box');
  // everyone reads it, then the story moves past both steps: nobody gets a second box
  ({ s } = run(s, [{ type: 'continue', promptId: s.prompt.id, by: 'p1' }, { type: 'continue', promptId: s.prompt.id, by: 'p2' }], 6000));
  let now = 7000;
  for (let k = 0; k < 4; k += 1) {
    const n = nextMove(s, idx, { now, voice: false });
    if (!n?.acts) break;
    assert.ok(!n.acts.some((a) => a.type === 'give-loot'), 'no second hand-out');
    ({ s } = run(s, n.acts, now));
    now += 3000;
    if (s.prompt?.title === 'Onwards') break;
  }
  assert.equal(s.prompt?.title, 'Onwards');
  assert.equal(s.crawlers.rosa.pendingLoot.length + s.crawlers.theo.pendingLoot.length, 2);
});

test('an achievement on its own card is marked, so the TV skips its pop-up', () => {
  const s = at(3);
  const m = nextMove(s, idx, { now: 5000, voice: false });
  const award = m.acts.find((a) => a.type === 'award-achievement');
  assert.ok(award, m.why);
  assert.equal(award.carded, true);
  assert.ok(m.acts.some((a) => a.type === 'prompt'), 'with its card');
  const { fx } = run(s, m.acts, 5000);
  assert.equal(fx.find((f) => f.kind === 'achievement').carded, true);
  // the GM's own button (no card) still gets the big pop-up
  const { fx: gm } = run(s, [{ type: 'award-achievement', crawlerIds: ['rosa'], achievementId: 'boss-slayer' }], 5000);
  assert.equal(gm.find((f) => f.kind === 'achievement').carded, undefined);
});
