import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  inferNicknames,
  inferThemes,
  sanitizeClueText,
  shuffleAnonymousParade,
  buildAnonymousBuckets,
  buildLocalShowPlan,
} from '../src/detective.js';
import {
  compileGeminiShowPlan,
  generateGeminiShowPlan,
} from '../src/gemini-host.js';
import { createDemoState } from '../src/logic.js';

describe('nickname & theme detective engine', () => {
  it('links Hazel and Buttercup via the shared "nut" nickname chain (Hazelnut / Butternut)', () => {
    assert.ok(inferNicknames('Hazel').includes('nut'));
    assert.ok(inferNicknames('Buttercup').includes('nut'));
    assert.ok(inferThemes('Hazel').includes('nutty'));
    assert.ok(inferThemes('Buttercup').includes('nutty'));

    const lists = {
      dad: ['Hazel', 'Scout'],
      mom: ['Buttercup', 'Pearl'],
      boy: ['Mochi'],
      girl: ['Luna'],
    };
    const plan = buildLocalShowPlan(lists, { seed: 42 });
    const nutConn = plan.connections.find((c) => c.kind === 'nickname' && c.id === 'nick-nut');
    assert.ok(nutConn, 'expected a nickname connection for "nut"');
    const names = nutConn.nodes.map((n) => n.name).sort();
    assert.deepEqual(names, ['Buttercup', 'Hazel']);
    assert.ok(nutConn.nodes.some((n) => /Hazelnut/i.test(n.hop)));
    assert.ok(nutConn.nodes.some((n) => /Butternut/i.test(n.hop)));
  });

  it('never leaks any real entered name into Act 1 mystery clues', () => {
    const demo = createDemoState();
    const allEntered = Object.values(demo.lists).flat();
    const plan = buildLocalShowPlan(demo.lists, { seed: 99 });

    assert.ok(plan.clueSlides.length >= 4);
    for (const slide of plan.clueSlides) {
      const combined = `${slide.title} ${slide.narration} ${slide.bridgeLabel}`.toLowerCase();
      for (const realName of allEntered) {
        const re = new RegExp(`\\b${realName.toLowerCase()}\\b`);
        assert.equal(re.test(combined), false, `Act 1 slide "${slide.id}" leaked real name "${realName}"`);
      }
    }
  });

  it('scrubs accidental spoilers cleanly via sanitizeClueText', () => {
    const scrubbed = sanitizeClueText(
      'Both Hazel and Buttercup share a nutty nickname!',
      ['Hazel', 'Buttercup'],
    );
    assert.equal(/hazel/i.test(scrubbed), false);
    assert.equal(/buttercup/i.test(scrubbed), false);
    assert.match(scrubbed, /nutty nickname/i);
  });

  it('shuffles all 40 names anonymously without exposing any list owners', () => {
    const demo = createDemoState();
    const deck = shuffleAnonymousParade(demo.lists, { seed: 7 });
    assert.equal(deck.length, 40);
    // No owner field on any card
    for (const item of deck) {
      assert.equal('owner' in item, false);
      assert.equal('memberId' in item, false);
      assert.equal('listId' in item, false);
    }
    // Sunny appears 4 times across the 4 lists, with occurrence 1..4
    const sunnies = deck.filter((d) => d.key === 'sunny');
    assert.equal(sunnies.length, 4);
    assert.deepEqual(sunnies.map((s) => s.occurrence), [1, 2, 3, 4]);
    assert.equal(sunnies[0].totalMatches, 4);
  });

  it('builds anonymous buckets labeled List A..List D without Dad/Mom/Boy/Girl', () => {
    const demo = createDemoState();
    const buckets = buildAnonymousBuckets(demo.lists, { seed: 12 });
    assert.deepEqual(buckets.map((b) => b.bucket), ['List A', 'List B', 'List C', 'List D']);
    assert.equal(buckets.flatMap((b) => b.names).length, 40);
  });
});

describe('Gemini host show compilation & spoiler guardrails', () => {
  it('compiles Gemini JSON show responses and scrubs any accidental Act 1 spoilers', async () => {
    const lists = {
      dad: ['Hazel', 'Maple'],
      mom: ['Buttercup', 'Daisy'],
      boy: ['Waffles'],
      girl: ['Poppy'],
    };

    const fakeResponse = {
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                welcomeNarration: 'Welcome to the couch! Even Hazel cannot spoil this!',
                intermissionPrompt: 'Ready for the scrambled anonymous names?',
                paradeIntro: 'Here come all the jumbled names!',
                paradeOutro: 'Now let us map the connections!',
                connections: [
                  {
                    kind: 'nickname',
                    emoji: '🥜',
                    bridgeLabel: 'Little Nut',
                    clueTitle: 'A Nutty Link for Buttercup!',
                    clueNarration: 'Two lists share a hilarious nutty nickname!',
                    walkthroughNarration: 'Hazel becomes Hazelnut and Buttercup becomes Butternut—both Little Nut!',
                    nodes: [
                      { name: 'Hazel', hop: 'Hazelnut → Nut' },
                      { name: 'Buttercup', hop: 'Butternut → Nut' },
                      { name: 'HallucinatedFakeDog', hop: 'Should be dropped' },
                    ],
                  },
                ],
              }),
            },
          ],
        },
      ],
    };

    const res = await generateGeminiShowPlan({
      apiKey: 'test-key-not-real',
      listsMap: lists,
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify(fakeResponse) }),
    });

    assert.equal(res.ok, true);
    assert.equal(res.plan.source, 'gemini');
    // Act 1 clues had "Hazel" and "Buttercup" scrubbed!
    assert.equal(/hazel/i.test(res.plan.clueSlides[0].narration), false);
    assert.equal(/buttercup/i.test(res.plan.clueSlides[1].title), false);
    // Act 3 walkthrough KEEPS real names and DROPS hallucinated names not in the lists!
    assert.deepEqual(
      res.plan.connections[0].nodes.map((n) => n.name),
      ['Hazel', 'Buttercup'],
    );
    assert.match(res.plan.connections[0].walkthroughNarration, /Hazelnut/);
  });

  it('falls back cleanly to local plan if Gemini payload is empty', () => {
    const demo = createDemoState();
    const fallback = compileGeminiShowPlan({}, demo.lists, { seed: 5 });
    assert.equal(fallback.source, 'local');
    assert.equal(fallback.paradeDeck.length, 40);
  });
});
