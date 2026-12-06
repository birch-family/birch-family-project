import test from 'node:test';
import assert from 'node:assert/strict';

import { CHARACTERS, LEVELS, MUTATION_SLOTS } from '../src/data.js';
import {
  PHASES,
  advanceToNextLevel,
  applyLevelChoice,
  computePlayerStats,
  createInitialState,
  executeBattleAction,
  formatDifficultyStars,
  formatMutationStory,
  retryCurrentLevel,
  startGame,
  startLevelBattle,
} from '../src/engine.js';
import { renderHeroSvg, renderMonsterSvg } from '../src/svg.js';

const fixedRng = () => 0.5; // rollVariance() => 0

test('characters and escalating levels meet all structural requirements', () => {
  assert.equal(CHARACTERS.length, 4);
  assert.equal(LEVELS.length, 6);

  for (let i = 0; i < LEVELS.length; i += 1) {
    const level = LEVELS[i];
    assert.equal(level.levelNumber, i + 1);
    assert.equal(level.options.length, 3, `Level ${level.levelNumber} must have 3 options`);
    assert.equal(level.slot, MUTATION_SLOTS[i]);

    for (const opt of level.options) {
      assert.equal(opt.mutation.slot, level.slot);
      assert.ok(opt.mutation.sentence.length > 10);
      assert.ok(opt.mutation.moveName.length > 3);
    }

    if (i > 0) {
      const prev = LEVELS[i - 1];
      assert.ok(level.difficulty > prev.difficulty, 'Difficulty must increase each level');
      assert.ok(level.monster.maxHp > prev.monster.maxHp, 'Monster HP must increase each level');
      assert.ok(level.monster.atk > prev.monster.atk, 'Monster ATK must increase each level');
    }
  }

  assert.equal(LEVELS[LEVELS.length - 1].isEndLevel, true);
  assert.ok(
    LEVELS[0].options.some((o) => o.mutation.sentence.includes('tentacles instead of hands')),
    'Includes tentacles instead of hands mutation option',
  );
});

test('initial state and character selection initialize properly', () => {
  const initial = createInitialState();
  assert.equal(initial.phase, PHASES.CHARACTER_SELECT);

  for (const char of CHARACTERS) {
    const started = startGame(char.id);
    assert.equal(started.phase, PHASES.LEVEL_CHOICE);
    assert.equal(started.character.id, char.id);
    assert.equal(started.hp, char.baseHp);
    assert.equal(started.maxHp, char.baseHp);
    assert.equal(started.frogs, char.startingFrogs);
    assert.equal(started.mutations.length, 0);
  }
});

test('full playthrough across all 6 levels beats the End Level', () => {
  for (const char of CHARACTERS) {
    let state = startGame(char.id);

    for (let lvlIdx = 0; lvlIdx < LEVELS.length; lvlIdx += 1) {
      assert.equal(state.phase, PHASES.LEVEL_CHOICE);
      const level = LEVELS[lvlIdx];
      // Pick different option index per character for coverage
      const option = level.options[(CHARACTERS.indexOf(char) + lvlIdx) % 3];
      state = applyLevelChoice(state, option.id);
      assert.equal(state.phase, PHASES.MUTATION_REVEAL);
      assert.equal(state.mutations.length, lvlIdx + 1);
      assert.equal(state.latestMutation.id, option.mutation.id);

      state = startLevelBattle(state);
      assert.equal(state.phase, PHASES.BATTLE);

      let safetyTurns = 0;
      while (state.phase === PHASES.BATTLE && safetyTurns < 30) {
        safetyTurns += 1;
        if (state.hp <= Math.round(state.maxHp * 0.35) && state.frogs > 0) {
          state = executeBattleAction(state, 'heal', fixedRng);
        } else if (state.battle.monsterIntent === 'heavy') {
          state = executeBattleAction(state, 'defend', fixedRng);
        } else if (state.mutations.length >= 2 && state.battle.comboCooldown === 0) {
          state = executeBattleAction(state, 'combo', fixedRng);
        } else {
          state = executeBattleAction(state, 'feature', fixedRng);
        }
      }

      if (level.isEndLevel) {
        assert.equal(
          state.phase,
          PHASES.GAME_WON,
          `${char.name} should beat End Level (ended in ${state.phase} at ${state.hp} HP, monster ${state.battle?.monsterHp})`,
        );
      } else {
        assert.equal(
          state.phase,
          PHASES.LEVEL_VICTORY,
          `${char.name} should clear level ${level.levelNumber}`,
        );
        state = advanceToNextLevel(state);
      }
    }

    assert.equal(state.defeatedMonsters.length, LEVELS.length);
    assert.equal(state.mutations.length, LEVELS.length);
  }
});

test('defeat and retryCurrentLevel restores HP and lets player pick a fresh option for that level', () => {
  let state = startGame('pickles');
  state = applyLevelChoice(state, 'tentacles');
  state = startLevelBattle(state);
  while (state.phase === PHASES.BATTLE) {
    state = executeBattleAction(state, 'feature', fixedRng);
  }
  assert.equal(state.phase, PHASES.LEVEL_VICTORY);

  state = advanceToNextLevel(state);
  state = applyLevelChoice(state, 'frog_legs');
  state = startLevelBattle(state);

  // Force defeat by dropping HP very low on state copy for deterministic test
  state = { ...state, hp: 1 };
  state = executeBattleAction(state, 'feature', fixedRng);
  assert.equal(state.phase, PHASES.DEFEAT);
  assert.equal(state.hp, 0);

  const retried = retryCurrentLevel(state);
  assert.equal(retried.phase, PHASES.LEVEL_CHOICE);
  assert.equal(retried.levelIndex, 1);
  assert.equal(retried.mutations.length, 1); // Keeps Level 1 mutation, resets Level 2 choice
  assert.equal(retried.hp, retried.maxHp);
  assert.ok(retried.frogs >= 1);
});

test('SVG renderers and formatting helpers produce valid output for all characters and mutations', () => {
  const allMutations = LEVELS.flatMap((l) => l.options.map((o) => o.mutation));
  for (const char of CHARACTERS) {
    const baseSvg = renderHeroSvg(char, []);
    assert.ok(baseSvg.startsWith('<svg') && baseSvg.includes('</svg>'));

    // One representative stack of all 6 slots
    const sampleStack = LEVELS.map((l) => l.options[0].mutation);
    const fullSvg = renderHeroSvg(char, sampleStack);
    assert.ok(fullSvg.startsWith('<svg') && fullSvg.includes('</svg>'));
    assert.ok(computePlayerStats(char, sampleStack).atk > char.baseAtk);
  }

  for (const mut of allMutations) {
    const svg = renderHeroSvg(CHARACTERS[0], [mut]);
    assert.ok(svg.includes('<svg'));
  }

  for (const level of LEVELS) {
    const mSvg = renderMonsterSvg(level.monster.svgKey, level.monster.name);
    assert.ok(mSvg.startsWith('<svg') && mSvg.includes('</svg>'));
  }

  assert.equal(formatDifficultyStars(3), '★★★☆☆☆');
  assert.ok(formatMutationStory([LEVELS[0].options[0].mutation]).includes('tentacles instead of hands'));
});
