import { CHARACTERS, LEVELS } from './data.js';

export const PHASES = {
  CHARACTER_SELECT: 'character_select',
  LEVEL_CHOICE: 'level_choice',
  MUTATION_REVEAL: 'mutation_reveal',
  BATTLE: 'battle',
  LEVEL_VICTORY: 'level_victory',
  DEFEAT: 'defeat',
  GAME_WON: 'game_won',
};

export function getCharacterById(characterId) {
  return CHARACTERS.find((c) => c.id === characterId) || null;
}

export function getLevelByIndex(index) {
  return LEVELS[index] || null;
}

export function computePlayerStats(character, mutations) {
  const mutationAtk = mutations.reduce((sum, m) => sum + m.atkBonus, 0);
  const mutationDef = mutations.reduce((sum, m) => sum + m.defBonus, 0);
  const mutationWeird = mutations.reduce((sum, m) => sum + m.weirdBonus, 0);
  const maxHp = character.baseHp + mutations.length * 8;

  return {
    maxHp,
    atk: character.baseAtk + mutationAtk,
    def: character.baseDef + mutationDef,
    weird: character.baseWeird + mutationWeird,
  };
}

export function createInitialState() {
  return {
    phase: PHASES.CHARACTER_SELECT,
    character: null,
    levelIndex: 0,
    hp: 0,
    maxHp: 0,
    frogs: 0,
    mutations: [],
    latestMutation: null,
    defeatedMonsters: [],
    battle: null,
    lastRunResult: null,
  };
}

export function startGame(characterId) {
  const character = getCharacterById(characterId);
  if (!character) {
    throw new Error(`Unknown character: ${characterId}`);
  }
  const stats = computePlayerStats(character, []);
  return {
    phase: PHASES.LEVEL_CHOICE,
    character,
    levelIndex: 0,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    frogs: character.startingFrogs,
    mutations: [],
    latestMutation: null,
    defeatedMonsters: [],
    battle: null,
    lastRunResult: null,
  };
}

export function applyLevelChoice(state, optionId) {
  if (state.phase !== PHASES.LEVEL_CHOICE) {
    throw new Error(`Cannot choose option during phase: ${state.phase}`);
  }
  const level = getLevelByIndex(state.levelIndex);
  if (!level) {
    throw new Error(`Invalid level index: ${state.levelIndex}`);
  }
  const option = level.options.find((o) => o.id === optionId);
  if (!option) {
    throw new Error(`Unknown option "${optionId}" for level ${level.levelNumber}`);
  }

  const nextMutations = [...state.mutations, option.mutation];
  const prevStats = computePlayerStats(state.character, state.mutations);
  const nextStats = computePlayerStats(state.character, nextMutations);
  const hpGain = Math.max(0, nextStats.maxHp - prevStats.maxHp);

  return {
    ...state,
    phase: PHASES.MUTATION_REVEAL,
    mutations: nextMutations,
    latestMutation: option.mutation,
    maxHp: nextStats.maxHp,
    hp: Math.min(nextStats.maxHp, state.hp + hpGain),
    battle: null,
  };
}

export function startLevelBattle(state) {
  if (state.phase !== PHASES.MUTATION_REVEAL) {
    throw new Error(`Cannot start battle during phase: ${state.phase}`);
  }
  const level = getLevelByIndex(state.levelIndex);
  const monster = level.monster;

  return {
    ...state,
    phase: PHASES.BATTLE,
    battle: {
      levelNumber: level.levelNumber,
      monsterName: monster.name,
      monsterHp: monster.maxHp,
      monsterMaxHp: monster.maxHp,
      monsterAtk: monster.atk,
      monsterIntent: 'normal',
      enraged: false,
      turn: 1,
      comboCooldown: 0,
      counterBoost: false,
      lastPlayerDamage: 0,
      lastMonsterDamage: 0,
      lastActionWasWeakness: false,
      log: [
        {
          actor: 'monster',
          text: monster.introLine,
        },
      ],
    },
  };
}

function shouldTelegraphNextTurn(levelNumber, turnAfterAction) {
  const cadence = levelNumber >= 4 ? 2 : 3;
  return turnAfterAction % cadence === 0;
}

export function buildComboMoveDescription(mutations) {
  if (mutations.length <= 1) {
    return mutations[0]?.moveText || 'You unleash pure chaotic energy!';
  }
  const latest = mutations[mutations.length - 1];
  const earlier = mutations[mutations.length - 2];
  return `You combine ${earlier.name} AND ${latest.name} in an unstoppable tornado of weirdness!`;
}

export function executeBattleAction(state, actionType, rng = Math.random) {
  if (state.phase !== PHASES.BATTLE || !state.battle) {
    throw new Error(`Cannot execute battle action during phase: ${state.phase}`);
  }

  const level = getLevelByIndex(state.levelIndex);
  const monster = level.monster;
  const stats = computePlayerStats(state.character, state.mutations);
  const battle = { ...state.battle };
  const logEntries = [...battle.log];
  const latestMutation = state.latestMutation;

  let hp = state.hp;
  let frogs = state.frogs;
  let monsterHp = battle.monsterHp;
  let comboCooldown = Math.max(0, battle.comboCooldown - 1);
  let counterBoost = battle.counterBoost;
  let enraged = battle.enraged;
  let playerDamage = 0;
  let monsterDamage = 0;
  let isDefending = false;
  let weaknessHit = false;

  const rollVariance = () => Math.floor(rng() * 3) - 1; // -1, 0, or +1

  if (actionType === 'feature') {
    let base = Math.round(stats.atk * 1.18) + rollVariance();
    if (counterBoost) {
      base = Math.round(base * 1.4);
      counterBoost = false;
    }
    if (latestMutation.tag === monster.weaknessTag) {
      base = Math.round(base * 1.3);
      weaknessHit = true;
    }
    playerDamage = Math.max(4, base);
    monsterHp = Math.max(0, monsterHp - playerDamage);

    logEntries.push({
      actor: 'player',
      text: `${latestMutation.moveName}! ${latestMutation.moveText} (-${playerDamage} HP)`,
    });
    if (weaknessHit) {
      logEntries.push({
        actor: 'bonus',
        text: `SUPER WEIRD BONUS! ${monster.weaknessQuip}`,
      });
    }
  } else if (actionType === 'combo') {
    if (state.mutations.length < 2) {
      throw new Error('Combo requires at least 2 mutations.');
    }
    if (battle.comboCooldown > 0) {
      throw new Error('Combo is still on cooldown.');
    }

    const chaoticBonus = state.character.id === 'pickles' ? 3 : 0;
    let base = Math.round(stats.atk * 1.48 + stats.weird * 0.45) + chaoticBonus + rollVariance();
    if (counterBoost) {
      base = Math.round(base * 1.35);
      counterBoost = false;
    }
    const anyWeakness = state.mutations.some((m) => m.tag === monster.weaknessTag);
    if (anyWeakness) {
      base = Math.round(base * 1.25);
      weaknessHit = true;
    }
    playerDamage = Math.max(8, base);
    monsterHp = Math.max(0, monsterHp - playerDamage);
    comboCooldown = 2;

    logEntries.push({
      actor: 'player',
      text: `MEGA MUTATION COMBO! ${buildComboMoveDescription(state.mutations)} (-${playerDamage} HP)`,
    });
    if (weaknessHit) {
      logEntries.push({
        actor: 'bonus',
        text: `WEIRD SYNERGY! ${monster.weaknessQuip}`,
      });
    }
  } else if (actionType === 'defend') {
    isDefending = true;
    counterBoost = true;
    const catchBreath = 4;
    hp = Math.min(state.maxHp, hp + catchBreath);
    logEntries.push({
      actor: 'player',
      text: `${latestMutation.defendText} (+${catchBreath} HP & Next Attack +40%!)`,
    });
  } else if (actionType === 'heal') {
    if (frogs <= 0) {
      throw new Error('No Chocolate Frogs remaining.');
    }
    frogs -= 1;
    const healAmount = Math.max(18, Math.round(state.maxHp * 0.45));
    hp = Math.min(state.maxHp, hp + healAmount);
    logEntries.push({
      actor: 'player',
      text: `You gobble a Chocolate Frog! (+${healAmount} HP, ${frogs} left)`,
    });
  } else {
    throw new Error(`Unknown action type: ${actionType}`);
  }

  // Check if monster was defeated by player's action
  if (monsterHp <= 0) {
    logEntries.push({
      actor: 'victory',
      text: monster.defeatLine,
    });

    const isEndLevel = Boolean(level.isEndLevel);
    const defeatedMonsters = [
      ...state.defeatedMonsters,
      {
        levelNumber: level.levelNumber,
        name: monster.name,
        movie: monster.movie,
        svgKey: monster.svgKey,
        beatWith: latestMutation.name,
      },
    ];

    if (isEndLevel) {
      return {
        ...state,
        phase: PHASES.GAME_WON,
        hp,
        frogs,
        defeatedMonsters,
        battle: {
          ...battle,
          monsterHp: 0,
          lastPlayerDamage: playerDamage,
          lastMonsterDamage: 0,
          lastActionWasWeakness: weaknessHit,
          log: logEntries.slice(-8),
        },
        lastRunResult: {
          won: true,
          characterName: state.character.name,
          levelsCleared: LEVELS.length,
          mutationsCount: state.mutations.length,
        },
      };
    }

    const postHealBase = 16 + (state.character.id === 'barnaby' ? 5 : 0);
    const bonusFrog = level.levelNumber === 2 || level.levelNumber === 4 ? 1 : 0;
    const recoveredHp = Math.min(state.maxHp, hp + postHealBase);

    return {
      ...state,
      phase: PHASES.LEVEL_VICTORY,
      hp: recoveredHp,
      frogs: frogs + bonusFrog,
      defeatedMonsters,
      battle: {
        ...battle,
        monsterHp: 0,
        lastPlayerDamage: playerDamage,
        lastMonsterDamage: 0,
        lastActionWasWeakness: weaknessHit,
        postBattleHeal: recoveredHp - hp,
        bonusFrog,
        log: logEntries.slice(-8),
      },
    };
  }

  // Boss Phase 2 enrage check on End Level (or tough monsters below 50% HP)
  let currentMonsterAtk = battle.monsterAtk;
  if (level.isEndLevel && !enraged && monsterHp <= Math.floor(monster.maxHp * 0.5)) {
    enraged = true;
    currentMonsterAtk += 4;
    logEntries.push({
      actor: 'warning',
      text: 'SERPENT FURY! The Great Basilisk thrashes wildly—its attacks hit harder now!',
    });
  }

  // Monster takes its turn
  const wasHeavy = battle.monsterIntent === 'heavy';
  const rawIncoming = wasHeavy
    ? Math.round(currentMonsterAtk * monster.heavyMultiplier)
    : currentMonsterAtk + rollVariance();

  const mitigated = Math.max(2, rawIncoming - Math.floor(stats.def * 0.42));
  if (isDefending) {
    const blockFactor = state.character.id === 'noodle' ? 0.15 : 0.3;
    monsterDamage = Math.max(1, Math.round(mitigated * blockFactor));
  } else if (actionType === 'heal') {
    // Eating a Chocolate Frog gives a hasty duck-and-dodge (25% lighter hit)
    monsterDamage = Math.max(2, Math.round(mitigated * 0.75));
  } else {
    monsterDamage = mitigated;
  }

  hp = Math.max(0, hp - monsterDamage);
  const atkLabel = wasHeavy ? monster.heavyAttackName : monster.normalAttackName;
  logEntries.push({
    actor: 'monster',
    text: `${monster.name} uses ${atkLabel}! (-${monsterDamage} HP${isDefending ? ', BLOCKED!' : ''})`,
  });

  if (hp <= 0) {
    logEntries.push({
      actor: 'defeat',
      text: `Whoa! ${monster.name} knocked you dizzy! Catch your breath and try this level again!`,
    });
    return {
      ...state,
      phase: PHASES.DEFEAT,
      hp: 0,
      frogs,
      battle: {
        ...battle,
        monsterHp,
        monsterAtk: currentMonsterAtk,
        enraged,
        comboCooldown,
        counterBoost: false,
        lastPlayerDamage: playerDamage,
        lastMonsterDamage: monsterDamage,
        lastActionWasWeakness: weaknessHit,
        log: logEntries.slice(-8),
      },
    };
  }

  const nextTurn = battle.turn + 1;
  const nextIntent = shouldTelegraphNextTurn(level.levelNumber, nextTurn) ? 'heavy' : 'normal';
  if (nextIntent === 'heavy') {
    logEntries.push({
      actor: 'warning',
      text: monster.telegraphLine,
    });
  }

  return {
    ...state,
    hp,
    frogs,
    battle: {
      ...battle,
      monsterHp,
      monsterAtk: currentMonsterAtk,
      monsterIntent: nextIntent,
      enraged,
      turn: nextTurn,
      comboCooldown,
      counterBoost,
      lastPlayerDamage: playerDamage,
      lastMonsterDamage: monsterDamage,
      lastActionWasWeakness: weaknessHit,
      log: logEntries.slice(-8),
    },
  };
}

export function advanceToNextLevel(state) {
  if (state.phase !== PHASES.LEVEL_VICTORY) {
    throw new Error(`Cannot advance level during phase: ${state.phase}`);
  }
  const nextIndex = state.levelIndex + 1;
  if (nextIndex >= LEVELS.length) {
    return {
      ...state,
      phase: PHASES.GAME_WON,
    };
  }
  return {
    ...state,
    phase: PHASES.LEVEL_CHOICE,
    levelIndex: nextIndex,
    battle: null,
  };
}

export function retryCurrentLevel(state) {
  if (state.phase !== PHASES.DEFEAT) {
    throw new Error(`Can only retry current level from defeat phase, got: ${state.phase}`);
  }
  const level = getLevelByIndex(state.levelIndex);
  // Restore HP to full and ensure at least 1 Chocolate Frog, keeping mutations from prior levels
  const priorMutations = state.mutations.slice(0, state.levelIndex);
  const stats = computePlayerStats(state.character, priorMutations);
  return {
    ...state,
    phase: PHASES.LEVEL_CHOICE,
    mutations: priorMutations,
    latestMutation: priorMutations[priorMutations.length - 1] || null,
    maxHp: stats.maxHp,
    hp: stats.maxHp,
    frogs: Math.max(1, state.frogs),
    battle: null,
  };
}

export function formatMutationStory(mutations) {
  if (!mutations || mutations.length === 0) {
    return 'Completely normal... for now.';
  }
  return mutations
    .map((m) => {
      const s = m.sentence.trim();
      const cap = s.charAt(0).toUpperCase() + s.slice(1);
      return cap.endsWith('!') || cap.endsWith('.') ? cap : `${cap}.`;
    })
    .join(' ');
}

export function formatDifficultyStars(difficulty, max = 6) {
  const filled = Math.max(0, Math.min(max, difficulty));
  return '★'.repeat(filled) + '☆'.repeat(max - filled);
}
