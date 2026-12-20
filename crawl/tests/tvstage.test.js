import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { publicView } from '../src/view.js';
import { tvStage } from '../src/tvstage.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

// The demo pack with art: a cover, scene pictures and crawler figures (paths only; nothing loads them).
function artPack() {
  const p = structuredClone(pack);
  p.cover = 'img/cover.jpg';
  for (const c of p.crawlers) c.art = `img/art/${c.id}.webp`;
  p.scenes[0].image = 'img/scene0.jpg';
  return p;
}

function game(p) {
  const idx = indexPack(p);
  let s = createGame(p);
  const run = (...actions) => {
    for (const a of actions) {
      const r = reduce(s, idx, a, 1000);
      assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
      s = r.state;
    }
    return publicView(s, idx, p);
  };
  return { idx, run, scene: p.scenes.find((x) => x.grid) };
}

test('tvStage: the lobby until the game moves on from it, then the TV follows the game', () => {
  const p = artPack();
  const { run } = game(p);
  let v = run();
  assert.equal(tvStage(v).mode, 'lobby');
  v = run({ type: 'tv', mode: 'scene' });
  assert.equal(tvStage(v).mode, 'story', 'nothing to read and nobody on a map: the scene art');
  assert.equal(tvStage(v).art, 'img/scene0.jpg');
  assert.equal(tvStage(v, { narrating: true }).mode, 'story', 'the narrator is reading: the story stage');
});

test('tvStage: a story card shows the art with the party and a minimap; a fight shows the map', () => {
  const p = artPack();
  const { run, scene } = game(p);
  assert.ok(scene, 'the demo pack has a scene with a battle map');
  // the game starts on a scene with a map: the party stands on it, and the TV shows it big
  let v = run({ type: 'set-scene', sceneId: scene.id }, { type: 'tv', mode: 'scene' });
  let st = tvStage(v);
  assert.equal(st.mode, 'map', 'the party walks onto the map when the game starts');
  v = run({ type: 'clear-board', sceneId: scene.id });
  st = tvStage(v);
  assert.equal(st.mode, 'story', 'nobody stands on the map: it waits in the corner');
  assert.equal(st.minimap, true);
  v = run({ type: 'place-party', sceneId: scene.id });
  st = tvStage(v);
  assert.equal(st.mode, 'map', 'the party is on the map and nothing to read: the map, big');
  assert.equal(st.minimap, false, 'the map is already big');
  v = run({ type: 'prompt', sceneId: scene.id, index: 0, title: 'A door', text: 'It creaks.' });
  st = tvStage(v);
  assert.equal(st.mode, 'story');
  assert.equal(st.minimap, true, 'the map shrinks to the side while the story is up');
  assert.deepEqual(st.cast.sort(), p.crawlers.map((c) => c.id).sort(), 'everyone with a picture stands on the stage');
  assert.equal(st.art, scene.image || 'img/cover.jpg', 'a scene without its own art falls back to the cover');
  const enc = p.scenes.flatMap((x) => (x.encounters || []).map((e) => ({ sceneId: x.id, encounterId: e.id }))).find((e) => e.sceneId === scene.id);
  if (enc) {
    v = run({ type: 'prompt-clear' }, { type: 'encounter-start', ...enc });
    st = tvStage(v);
    assert.equal(st.mode, 'fight');
    assert.deepEqual(st.cast, [], 'the fight is on the map, not the stage');
  }
});

test('tvStage: crawlers sitting out leave the stage; whoever is rolling steps forward', () => {
  const p = artPack();
  const { run } = game(p);
  const [a, b] = p.crawlers;
  let v = run({ type: 'tv', mode: 'scene' }, { type: 'absent', crawlerId: b.id, absent: true });
  v = { ...v, prompt: { title: 'Roll', text: '', rolling: [a.name], results: [] } };
  const st = tvStage(v);
  assert.ok(!st.cast.includes(b.id));
  assert.deepEqual(st.focus, [a.id]);
});

test('a campaign in Session Zero gets its own stage, over the cover and then the stairs', () => {
  const view = { tv: { mode: 'lobby' }, cover: 'img/cover.svg', crawlers: [], campaign: { phase: 'gather', stairs: null } };
  assert.equal(tvStage(view).mode, 'session');
  assert.equal(tvStage(view).art, 'img/cover.svg');
  const door = { ...view, campaign: { phase: 'door', stairs: { image: 'img/stairs.svg' } } };
  assert.equal(tvStage(door).art, 'img/stairs.svg');
  assert.equal(tvStage({ ...view, campaign: { phase: 'play' } }).mode, 'lobby');
});

test('tvStage: spotlighting an NPC switches the TV to story mode and exposes st.npc', () => {
  const p = artPack();
  const { run, scene } = game(p);
  const npcId = p.npcs[0].id;
  let v = run({ type: 'set-scene', sceneId: scene.id }, { type: 'tv', mode: 'scene' });
  assert.equal(tvStage(v).mode, 'map');
  assert.equal(tvStage(v).npc, null);

  v = run({ type: 'table', mode: 'npc', npcId, line: 'Watch your step!' });
  const st = tvStage(v);
  assert.equal(st.mode, 'story');
  assert.equal(st.npc?.id, npcId);
});
