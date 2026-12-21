import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame, reduce, indexPack } from '../src/state.js';
import { createCampaign, reduceCampaign, withRoster } from '../src/campaign/session.js';
import { nextMove } from '../src/autopilot.js';
import {
  cleanAiSettings,
  aiTarget,
  buildAiContext,
  buildAiRequest,
  compileAiRuling,
  aiVoiceFor,
  parseInteractionsText,
  parseInteractionsAudio,
  callGeminiAiGm,
  callGeminiLiveTts,
} from '../src/aigm.js';

const demoPack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const floorOneDemo = JSON.parse(readFileSync(new URL('../demo/floor-one.json', import.meta.url), 'utf8'));

function setupDemo() {
  const idx = indexPack(demoPack);
  let state = createGame(demoPack);
  state = reduce(state, idx, { type: 'claim', crawlerId: 'theo', by: 'p1' }).state;
  state = reduce(state, idx, { type: 'set-scene', sceneId: 'food-court' }).state;
  return { state, idx, pack: demoPack };
}

test('cleanAiSettings enforces valid defaults and modes', () => {
  assert.deepEqual(cleanAiSettings(null), { enabled: false, mode: 'copilot', model: 'gemini-3.8-flash', liveVoice: true });
  assert.deepEqual(cleanAiSettings({ enabled: 1, mode: 'auto', model: 'gemini-4-carbon', liveVoice: false }), {
    enabled: true, mode: 'auto', model: 'gemini-4-carbon', liveVoice: false,
  });
  assert.equal(cleanAiSettings({ model: 'bogus-model' }).model, 'gemini-3.8-flash');
});

test('aiTarget finds pending freeform prompts and settled AI rolls in priority order', () => {
  const { state: s0, idx } = setupDemo();
  assert.equal(aiTarget(s0, idx), null);

  let s = reduce(s0, idx, { type: 'submit', by: 'p1', crawlerId: 'theo', action: { kind: 'other', text: 'I throw a hot pretzel at the vent' } }).state;
  const t1 = aiTarget(s, idx);
  assert.equal(t1.kind, 'prompt');
  assert.equal(t1.crawlerId, 'theo');
  assert.match(t1.text, /hot pretzel/i);

  // Compile a roll ruling and dispatch it
  const compiled = compileAiRuling({
    decision: 'roll',
    speaker: 'system',
    title: 'Pretzel Toss!',
    narration: 'Bold move, crawler. Let us see if your aim is as sharp as your mouth.',
    gmNote: 'Tinkering/DEX check to jam the vent.',
    roll: { stat: 'dex', difficulty: 12, label: 'DEX: Toss pretzel into vent', onSuccess: 'Vent jams shut', onFail: 'Bounces back in your face' },
  }, t1, s, idx);
  assert.equal(compiled.ok, true);
  assert.equal(compiled.decision, 'roll');
  for (const act of compiled.actions) {
    const res = reduce(s, idx, act);
    assert.equal(res.error, undefined, res.error);
    s = res.state;
  }

  // While roll is waiting, aiTarget is null
  assert.equal(aiTarget(s, idx), null);
  const roll = s.rolls.find((r) => r.status === 'waiting');
  assert.ok(roll?.aiPlan);

  // Finish and announce the roll
  s = reduce(s, idx, { type: 'roll-result', by: 'p1', rollId: roll.id, values: [16] }).state;
  s = reduce(s, idx, { type: 'announce-roll', rollId: roll.id, degree: 'amazing' }).state;

  // Now aiTarget returns the outcome target
  const t2 = aiTarget(s, idx);
  assert.equal(t2.kind, 'outcome');
  assert.equal(t2.rollId, roll.id);
  assert.equal(t2.degree, 'amazing');
  assert.equal(aiTarget(s, idx, { handledRolls: new Set([roll.id]) }), null);
});

test('compileAiRuling enforces Floor 1 safety caps and validates IDs', () => {
  const raw = structuredClone(floorOneDemo);
  raw.items.push({ id: 'god-sword', name: 'Celestial God Sword', kind: 'weapon', rarity: 'legendary' });
  let s = { ...createGame(raw), campaign: createCampaign(raw, { seed: 7 }) };
  const go = (a) => {
    const r = reduceCampaign(s, indexPack(withRoster(raw, s.campaign)), a);
    assert.equal(r.error, null, r.error);
    s = r.state;
  };
  go({ type: 'campaign/join', by: 'p1', name: 'JB' });
  go({ type: 'campaign/pick-pregen', by: 'p1', pregenId: raw.campaign.pregens[0].id });
  go({ type: 'campaign/phase', phase: 'play' });

  const pack = withRoster(raw, s.campaign);
  const idx = indexPack(pack);
  const cid = Object.keys(s.crawlers)[0];
  go({ type: 'submit', by: 'p1', crawlerId: cid, action: { kind: 'other', text: 'I kick the mop bucket' } });

  const target = aiTarget(s, idx);
  const ctx = buildAiContext(s, idx, pack, target);
  assert.equal(ctx.adventure.floor, 1);
  assert.ok(!ctx.validIds.itemIds.includes('god-sword'));

  const req = buildAiRequest(s, idx, pack, target);
  assert.ok(req.systemInstruction.includes('Floor One'));
  assert.ok(req.userPrompt.includes('mop bucket'));

  const compiled = compileAiRuling({
    decision: 'resolve',
    speaker: 'system',
    title: 'Bucket Disaster',
    narration: 'The mop bucket explodes in soapy foam!',
    gmNote: 'Minor hazard + time cost + flag.',
    effects: [
      { type: 'hp', targetId: `c:${cid}`, delta: -999 }, // should cap & never drop to 0
      { type: 'favor', crawlerId: cid, delta: 5 }, // should clamp to +1
      { type: 'give-item', crawlerId: cid, itemId: 'god-sword', qty: 1 }, // blocked legendary
      { type: 'give-item', crawlerId: cid, itemId: 'granola-bar', qty: 9 }, // clamped qty 2
      { type: 'spend-hours', delta: 40 }, // clamped to 1h
      { type: 'flag', flag: 'kicked.bucket' },
    ],
  }, target, s, idx);

  assert.equal(compiled.ok, true);
  const hpAct = compiled.actions.find((a) => a.type === 'hp');
  assert.ok(hpAct && hpAct.delta < 0 && s.crawlers[cid].hp + hpAct.delta >= 1);
  assert.equal(compiled.actions.find((a) => a.type === 'favor')?.delta, 1);
  assert.equal(compiled.actions.find((a) => a.type === 'give-item')?.itemId, 'granola-bar');
  assert.equal(compiled.actions.find((a) => a.type === 'give-item')?.qty, 2);
  assert.equal(compiled.actions.find((a) => a.type === 'campaign/spend-hours')?.hours, 1);
  assert.equal(compiled.actions.find((a) => a.type === 'campaign/set-flag')?.flag, 'kicked.bucket');
  assert.ok(compiled.actions.some((a) => a.type === 'finish-queue' && a.queueId === target.queueId));

  // Execute every compiled action against reduceCampaign cleanly
  for (const act of compiled.actions) go(act);
  assert.equal(s.campaign.world.flags['kicked.bucket'], true);
  assert.equal(s.queue.length, 0);
});

test('autopilot holds on freeform actions and AI rolls when aiGm is true', () => {
  const { state: s0, idx } = setupDemo();
  let s = reduce(s0, idx, { type: 'autopilot', on: true }).state;
  s = reduce(s, idx, { type: 'submit', by: 'p1', crawlerId: 'theo', action: { kind: 'other', text: 'I juggle three mugs' } }).state;

  const mWithoutAi = nextMove(s, idx, { aiGm: false });
  assert.equal(mWithoutAi.acts?.[0]?.type, 'finish-queue');

  const mWithAi = nextMove(s, idx, { aiGm: true });
  assert.equal(mWithAi.at, null);
  assert.match(mWithAi.why, /AI GM/i);
});

test('Gemini REST parsers, model fallback, and Live TTS extraction work cleanly', async () => {
  assert.equal(parseInteractionsText({ steps: [{ type: 'model_output', content: [{ type: 'text', text: '{"ok":true}' }] }] }), '{"ok":true}');

  // Valid 44-byte RIFF header
  const fakeWav = new Uint8Array(48);
  fakeWav.set([0x52, 0x49, 0x46, 0x46]); // RIFF
  const b64 = Buffer.from(fakeWav).toString('base64');
  assert.equal(parseInteractionsAudio({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: b64 }] }] })?.length, 48);
  assert.equal(parseInteractionsAudio({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: Buffer.from('nope').toString('base64') }] }] }), null);

  // Model fallback: 429 on gemini-4-carbon -> succeeds on gemini-4-hydrogen (first resilient fallback)
  const seen = [];
  const res = await callGeminiAiGm({
    apiKey: 'test-key',
    model: 'gemini-4-carbon',
    systemInstruction: 'sys',
    userPrompt: 'hi',
    schema: { type: 'object' },
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      seen.push(body.model);
      if (body.model === 'gemini-4-carbon') {
        return { ok: false, status: 429, text: async () => JSON.stringify({ error: { message: 'Free tier limit 0' } }) };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'text', text: '{"decision":"resolve"}' }] }] }),
      };
    },
  });
  assert.deepEqual(seen, ['gemini-4-carbon', 'gemini-4-hydrogen']);
  assert.equal(res.ok, true);
  assert.equal(res.fallback, true);
  assert.equal(res.data.decision, 'resolve');

  // Live TTS fallback to lite model + automatic Prepotente pronunciation lexicon
  const ttsSeen = [];
  let sentText = '';
  let sentStyle = '';
  const tts = await callGeminiLiveTts({
    apiKey: 'test-key',
    text: 'Welcome to Floor One, Prepotente!',
    voice: aiVoiceFor(demoPack, { speaker: 'system' }).voice,
    style: 'Gleeful host.',
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      ttsSeen.push(body.model);
      const part = body.input?.[0]?.content?.[0];
      sentText = part?.text || '';
      sentStyle = part?.annotations?.[0]?.style || '';
      if (body.model === 'gemini-3.8-flash-tts') {
        return { ok: false, status: 429, text: async () => JSON.stringify({ error: { message: 'daily quota' } }) };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: b64 }] }] }),
      };
    },
  });
  assert.deepEqual(ttsSeen, ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']);
  assert.equal(sentText, 'Welcome to Floor One, Prep-oh-ten-tay!');
  assert.match(sentStyle, /PREH-poh-TEN-tay/);
  assert.equal(tts.ok, true);
  assert.equal(tts.bytes.length, 48);
});
