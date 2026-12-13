import { CHARACTERS, LEVELS } from './data.js';
import {
  PHASES,
  advanceToNextLevel,
  applyLevelChoice,
  computePlayerStats,
  createInitialState,
  executeBattleAction,
  formatDifficultyStars,
  formatMutationStory,
  getLevelByIndex,
  retryCurrentLevel,
  startGame,
  startLevelBattle,
} from './engine.js';
import { isMuted, playSound, toggleMute } from './sound.js';
import { renderHeroSvg, renderMonsterSvg } from './svg.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { applyVersionPills } from '../../shared/version.js';

applyVersionPills();

const STORAGE_KEY = 'wizard-mutations-records-v1';

let state = createInitialState();
let lastAnimationTarget = null; // 'monster' | 'hero' | null

const rootEl = document.getElementById('game-root');
const topbarStatusEl = document.getElementById('topbar-status');
const soundToggleEl = document.getElementById('sound-toggle');
const restartBtnEl = document.getElementById('restart-btn');
const padBadgeEl = document.getElementById('pad-badge');
let menuNav = null;

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : { wins: 0, highestLevel: 1 };
  } catch {
    return { wins: 0, highestLevel: 1 };
  }
}

function saveProgress(currentState) {
  try {
    const records = loadRecords();
    const currentLvl = Math.min(LEVELS.length, currentState.levelIndex + 1);
    const updated = {
      wins: currentState.phase === PHASES.GAME_WON ? records.wins + 1 : records.wins,
      highestLevel: Math.max(records.highestLevel || 1, currentLvl),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage failures in private browsing
  }
}

function renderStatusStrip(currentState, level) {
  const stats = computePlayerStats(currentState.character, currentState.mutations);
  const hpPct = Math.round((currentState.hp / currentState.maxHp) * 100);
  const heroSvg = renderHeroSvg(currentState.character, currentState.mutations, {
    label: currentState.character.name,
  });

  return `
    <div class="status-strip">
      <div class="status-avatar">${heroSvg}</div>
      <div>
        <div class="hp-row">
          <span>${currentState.character.name} &middot; Level ${level.levelNumber}/${LEVELS.length}</span>
          <span>${currentState.hp} / ${currentState.maxHp} HP</span>
        </div>
        <div class="hp-bar" role="progressbar" aria-valuenow="${currentState.hp}" aria-valuemin="0" aria-valuemax="${currentState.maxHp}">
          <div class="hp-fill" style="width:${hpPct}%"></div>
        </div>
        <div class="stat-chips" style="margin-top:0.45rem;">
          <span class="chip">ATK ${stats.atk}</span>
          <span class="chip">DEF ${stats.def}</span>
          <span class="chip">WEIRD ${stats.weird}</span>
          <span class="chip chip-gold">Frogs: ${currentState.frogs}</span>
        </div>
        <p class="mutation-summary">
          <strong>Body so far:</strong> ${formatMutationStory(currentState.mutations)}
        </p>
      </div>
    </div>
  `;
}

function renderCharacterSelect() {
  const records = loadRecords();
  const trophyBanner =
    records.wins > 0
      ? `<div class="trophy-strip">End Level Victories: ${records.wins} &middot; Highest Level Reached: ${records.highestLevel}/${LEVELS.length}</div>`
      : records.highestLevel > 1
        ? `<div class="trophy-strip">Best Level Reached: ${records.highestLevel} / ${LEVELS.length}</div>`
        : '';

  const cards = CHARACTERS.map((char) => {
    const preview = renderHeroSvg(char, [], { label: char.name });
    return `
      <article class="char-card">
        <div>
          <div class="char-portrait">${preview}</div>
          <h2 style="margin-top:0.65rem;">${char.name}</h2>
          <div class="char-title">${char.title}</div>
          <p class="char-desc">${char.description}</p>
        </div>
        <div style="display:flex;flex-direction:column;gap:0.55rem;">
          <div class="stat-chips">
            <span class="chip">HP ${char.baseHp}</span>
            <span class="chip">ATK ${char.baseAtk}</span>
            <span class="chip">DEF ${char.baseDef}</span>
            <span class="chip">WEIRD ${char.baseWeird}</span>
          </div>
          <p class="perk-note"><strong>${char.perkName}:</strong> ${char.perkSummary}</p>
          <button type="button" class="btn btn-primary btn-block" data-action="choose-char" data-char-id="${char.id}">
            Play as ${char.name}
          </button>
        </div>
      </article>
    `;
  }).join('');

  return `
    <section class="hero-banner">
      <p class="eyebrow">6 Escalating Levels &middot; 729 Mutation Combos</p>
      <h1>Mutate Hilariously. Beat Iconic Movie Monsters.</h1>
      <p class="lead">
        Choose your character before the adventure starts! On each level, pick <strong>1 of 3 chaotic options</strong>, gain a brand-new ridiculous body feature (like <em>tentacles instead of hands</em>), and use it to defeat a monster from the Harry Potter movies—all the way to the End Level!
      </p>
      ${trophyBanner}
    </section>
    <section class="char-grid" aria-label="Choose your starting character">
      ${cards}
    </section>
  `;
}

function renderLevelChoice() {
  const level = getLevelByIndex(state.levelIndex);
  const stars = formatDifficultyStars(level.difficulty);
  const optionButtons = level.options
    .map(
      (opt, idx) => `
      <button type="button" class="option-card" data-action="choose-option" data-option-id="${opt.id}">
        <span class="option-num">Option ${idx + 1}</span>
        <span class="option-title">${opt.choiceTitle}</span>
        <span class="option-hint">${opt.choiceHint}</span>
      </button>
    `,
    )
    .join('');

  return `
    <section class="panel">
      <div class="level-header">
        <div>
          <p class="eyebrow">${level.location} &middot; ${level.difficultyLabel}</p>
          <h2>Level ${level.levelNumber}${level.isEndLevel ? ' (END LEVEL)' : ''}: What Do You Do?</h2>
        </div>
        <div class="level-badges">
          <span class="chip chip-gold" title="Difficulty ${level.difficulty} of 6">Difficulty ${stars}</span>
          <span class="chip chip-warn">Ahead: ${level.monster.name}</span>
        </div>
      </div>

      ${renderStatusStrip(state, level)}

      <p class="situation-box">${level.situation}</p>
      <div class="options-grid" role="group" aria-label="Level options">
        ${optionButtons}
      </div>
    </section>
  `;
}

function renderMutationReveal() {
  const level = getLevelByIndex(state.levelIndex);
  const mut = state.latestMutation;
  const heroSvg = renderHeroSvg(state.character, state.mutations, {
    label: `${state.character.name} with ${mut.name}`,
  });

  return `
    <section class="panel">
      <div class="level-header">
        <div>
          <p class="eyebrow">Magical Side Effect!</p>
          <h2>New Feature Unlocked: ${mut.name}</h2>
        </div>
        <span class="chip chip-perk">Level ${level.levelNumber} of ${LEVELS.length}</span>
      </div>

      <div class="reveal-layout">
        <div class="reveal-stage">${heroSvg}</div>
        <div>
          <div class="speech-bubble">
            "${state.character.name}: Uh oh... ${mut.sentence}!"
          </div>
          <div class="stat-chips" style="margin-bottom:0.75rem;">
            <span class="chip chip-pine">+${mut.atkBonus} ATK</span>
            <span class="chip chip-pine">+${mut.defBonus} DEF</span>
            <span class="chip chip-perk">+${mut.weirdBonus} WEIRD</span>
            <span class="chip chip-gold">+8 Max HP</span>
          </div>
          <p>
            <strong>New Signature Move &mdash; ${mut.moveName}:</strong> ${mut.moveText}
          </p>
          <p class="lead" style="font-size:0.9rem;">
            <strong>Incoming Monster:</strong> ${level.monster.name} (<em>${level.monster.movie}</em>) &mdash; ${level.monster.weaknessHint}
          </p>
          <div class="btn-row">
            <button type="button" class="btn btn-berry" data-action="start-battle">
              Battle ${level.monster.name}!
            </button>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderBattle() {
  const level = getLevelByIndex(state.levelIndex);
  const monster = level.monster;
  const battle = state.battle;
  const stats = computePlayerStats(state.character, state.mutations);
  const mut = state.latestMutation;

  const monsterHpPct = Math.round((battle.monsterHp / battle.monsterMaxHp) * 100);
  const heroHpPct = Math.round((state.hp / state.maxHp) * 100);
  const comboUnlocked = state.mutations.length >= 2;
  const comboReady = comboUnlocked && battle.comboCooldown === 0;
  const isTelegraphing = battle.monsterIntent === 'heavy';

  const monsterShakeClass = lastAnimationTarget === 'monster' ? 'shake' : '';
  const heroShakeClass = lastAnimationTarget === 'hero' ? 'shake' : '';

  const mutationBadges = state.mutations
    .map((m) => `<span class="chip chip-perk">${m.name}</span>`)
    .join('');

  const logItems = battle.log
    .slice()
    .reverse()
    .map((entry) => `<li class="log-item log-${entry.actor}">${entry.text}</li>`)
    .join('');

  return `
    <div class="level-header">
      <div>
        <p class="eyebrow">Level ${level.levelNumber} of ${LEVELS.length} &middot; ${level.location}</p>
        <h2>${level.isEndLevel ? 'END LEVEL SHOWDOWN!' : `Battle: ${monster.name}`}</h2>
      </div>
      <div class="level-badges">
        <span class="chip chip-gold">Turn ${battle.turn}</span>
        <span class="chip">Difficulty ${formatDifficultyStars(level.difficulty)}</span>
      </div>
    </div>

    ${
      isTelegraphing
        ? `<div class="telegraph-alert" role="alert">DANGER! ${monster.telegraphLine} (Defend to block &amp; gain +40% Counter!)</div>`
        : ''
    }

    <div class="arena-grid">
      <section class="combatant-card combatant-monster">
        <div class="combatant-top">
          <div>
            <h3>${monster.name}</h3>
            <div class="movie-tag">${monster.movie}</div>
          </div>
          <span class="chip chip-warn">ATK ${battle.monsterAtk}${battle.enraged ? ' (FURY!)' : ''}</span>
        </div>
        <div class="stage-box ${monsterShakeClass}">
          ${renderMonsterSvg(monster.svgKey, monster.name)}
        </div>
        <div>
          <div class="hp-row">
            <span>Monster HP</span>
            <span>${battle.monsterHp} / ${battle.monsterMaxHp}</span>
          </div>
          <div class="hp-bar">
            <div class="hp-fill hp-fill-monster" style="width:${monsterHpPct}%"></div>
          </div>
        </div>
        <div class="stat-chips">
          <span class="chip chip-gold">Hint: ${monster.weaknessHint}</span>
        </div>
      </section>

      <section class="combatant-card combatant-hero">
        <div class="combatant-top">
          <div>
            <h3>${state.character.name}</h3>
            <div class="movie-tag">Using: ${mut.name}</div>
          </div>
          ${
            battle.counterBoost
              ? '<span class="chip chip-gold">Counter +40% Ready!</span>'
              : `<span class="chip chip-pine">ATK ${stats.atk} &middot; DEF ${stats.def}</span>`
          }
        </div>
        <div class="stage-box ${heroShakeClass}">
          ${renderHeroSvg(state.character, state.mutations, { label: state.character.name })}
        </div>
        <div>
          <div class="hp-row">
            <span>Your HP</span>
            <span>${state.hp} / ${state.maxHp}</span>
          </div>
          <div class="hp-bar">
            <div class="hp-fill" style="width:${heroHpPct}%"></div>
          </div>
        </div>
        <div class="stat-chips">
          ${mutationBadges}
        </div>
      </section>
    </div>

    <div class="actions-grid" role="group" aria-label="Battle moves">
      <button type="button" class="btn btn-primary action-btn" data-action="battle-move" data-move="feature">
        <span>${mut.moveName}</span>
        <span class="action-sub">Attack with your new feature (${mut.tag} style)</span>
      </button>

      <button
        type="button"
        class="btn btn-accent action-btn"
        data-action="battle-move"
        data-move="combo"
        ${comboReady ? '' : 'disabled'}
      >
        <span>Mega Mutation Combo</span>
        <span class="action-sub">
          ${
            !comboUnlocked
              ? 'Unlocks on Level 2 (needs 2+ mutations)'
              : battle.comboCooldown > 0
                ? `Recharging (${battle.comboCooldown} ${battle.comboCooldown === 1 ? 'turn' : 'turns'} left)`
                : `Combine all ${state.mutations.length} mutations for huge damage!`
          }
        </span>
      </button>

      <button
        type="button"
        class="btn btn-gold action-btn ${isTelegraphing ? 'btn-pulse' : ''}"
        data-action="battle-move"
        data-move="defend"
      >
        <span>Defend w/ ${mut.name}</span>
        <span class="action-sub">Block hit, +4 HP &amp; +40% next attack!</span>
      </button>

      <button
        type="button"
        class="btn btn-ghost action-btn"
        data-action="battle-move"
        data-move="heal"
        ${state.frogs > 0 && state.hp < state.maxHp ? '' : 'disabled'}
      >
        <span>Eat Chocolate Frog (${state.frogs} left)</span>
        <span class="action-sub">Restore 45% Max HP &amp; duck incoming hit</span>
      </button>
    </div>

    <section class="battle-log">
      <h3>Battle Play-by-Play</h3>
      <ul class="log-list">${logItems}</ul>
    </section>
  `;
}

function renderLevelVictory() {
  const level = getLevelByIndex(state.levelIndex);
  const nextLevel = getLevelByIndex(level.levelNumber);
  const heroSvg = renderHeroSvg(state.character, state.mutations, { label: state.character.name });

  return `
    <section class="panel">
      <p class="eyebrow">Level ${level.levelNumber} Cleared!</p>
      <h2>You Beat ${level.monster.name}!</h2>
      <p class="lead">${level.monster.defeatLine}</p>

      <div class="reveal-layout" style="margin-top:1rem;">
        <div class="reveal-stage">${heroSvg}</div>
        <div>
          <div class="stat-chips" style="margin-bottom:0.7rem;">
            <span class="chip chip-pine">HP Restored +${state.battle.postBattleHeal} (${state.hp}/${state.maxHp})</span>
            ${
              state.battle.bonusFrog
                ? '<span class="chip chip-gold">Found +1 Chocolate Frog!</span>'
                : ''
            }
          </div>
          <p><strong>Your ridiculous story so far:</strong> ${formatMutationStory(state.mutations)}</p>
          <p class="lead" style="font-size:0.92rem;">
            <strong>Next Up &mdash; Level ${nextLevel.levelNumber}${nextLevel.isEndLevel ? ' (END LEVEL!)' : ''}:</strong>
            ${nextLevel.location} (${nextLevel.difficultyLabel})
          </p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-action="next-level">
              Continue to Level ${nextLevel.levelNumber} &rarr;
            </button>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderDefeat() {
  const level = getLevelByIndex(state.levelIndex);
  return `
    <section class="panel">
      <p class="eyebrow">Bonked Out on Level ${level.levelNumber}</p>
      <h2>${level.monster.name} Got the Best of You!</h2>
      <p class="lead">
        Tip: Watch for the red <strong>DANGER</strong> warning banner and press <strong>Defend</strong> to block big monster moves and charge a +40% counterattack!
      </p>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="retry-level">
          Retry Level ${level.levelNumber} (Full HP)
        </button>
        <button type="button" class="btn btn-ghost" data-action="new-run">
          Pick a New Character
        </button>
      </div>
    </section>
  `;
}

function renderGameWon() {
  const heroSvg = renderHeroSvg(state.character, state.mutations, {
    label: `Victorious ${state.character.name}`,
  });

  const trophies = state.defeatedMonsters
    .map(
      (entry) => `
      <div class="trophy-card">
        ${renderMonsterSvg(entry.svgKey, entry.name)}
        <strong>Lv.${entry.levelNumber}: ${entry.name}</strong>
        <div class="movie-tag">${entry.movie}</div>
        <div style="margin-top:0.25rem;color:var(--pine);font-weight:700;">Beat with ${entry.beatWith}</div>
      </div>
    `,
    )
    .join('');

  return `
    <section class="hero-banner">
      <p class="eyebrow">END LEVEL CONQUERED &middot; GRAND CHAMPION</p>
      <h1>${state.character.name} Defeated Every Monster!</h1>
      <p class="lead">
        Against all magical common sense, you survived all 6 escalating levels, beat the Great Basilisk in the Chamber of Secrets, and lived to tell the weirdest tale in wizarding history!
      </p>
    </section>

    <section class="panel">
      <div class="reveal-layout">
        <div class="reveal-stage">${heroSvg}</div>
        <div>
          <h2>Final Mutation Confession</h2>
          <div class="speech-bubble">
            "${formatMutationStory(state.mutations)}"
          </div>
          <div class="stat-chips">
            <span class="chip chip-pine">Ending HP: ${state.hp}/${state.maxHp}</span>
            <span class="chip chip-perk">6 / 6 Mutations</span>
            <span class="chip chip-gold">End Level Cleared!</span>
          </div>
        </div>
      </div>

      <h3 style="margin-top:1.35rem;">Defeated Harry Potter Movie Monsters</h3>
      <div class="trophy-grid">${trophies}</div>

      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="new-run">
          Play Again (Try New Mutations!)
        </button>
      </div>
    </section>
  `;
}

function updateTopbar() {
  if (state.phase === PHASES.CHARACTER_SELECT) {
    topbarStatusEl.textContent = 'Choose Your Hero';
    restartBtnEl.hidden = true;
    return;
  }
  const level = getLevelByIndex(state.levelIndex);
  const lvlText = level ? `Level ${level.levelNumber}/${LEVELS.length}` : 'Complete!';
  topbarStatusEl.textContent = `${state.character.name} · ${lvlText}`;
  restartBtnEl.hidden = false;
}

function render(preferredMove = null) {
  updateTopbar();
  let html = '';
  switch (state.phase) {
    case PHASES.CHARACTER_SELECT:
      html = renderCharacterSelect();
      break;
    case PHASES.LEVEL_CHOICE:
      html = renderLevelChoice();
      break;
    case PHASES.MUTATION_REVEAL:
      html = renderMutationReveal();
      break;
    case PHASES.BATTLE:
      html = renderBattle();
      break;
    case PHASES.LEVEL_VICTORY:
      html = renderLevelVictory();
      break;
    case PHASES.DEFEAT:
      html = renderDefeat();
      break;
    case PHASES.GAME_WON:
      html = renderGameWon();
      break;
    default:
      html = renderCharacterSelect();
  }
  rootEl.innerHTML = html;
  lastAnimationTarget = null;

  if (menuNav && menuNav.isConnected()) {
    if (preferredMove && state.phase === PHASES.BATTLE) {
      const sameMoveBtn = rootEl.querySelector(`[data-action="battle-move"][data-move="${preferredMove}"]:not(:disabled)`);
      if (sameMoveBtn) {
        menuNav.focusElement(sameMoveBtn);
        return;
      }
    }
    menuNav.refresh(true);
  }
}

rootEl.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;

  const action = target.dataset.action;

  if (action === 'choose-char') {
    state = startGame(target.dataset.charId);
    playSound('mutate');
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (action === 'choose-option') {
    state = applyLevelChoice(state, target.dataset.optionId);
    playSound('mutate');
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (action === 'start-battle') {
    state = startLevelBattle(state);
    playSound('hit');
    render();
  } else if (action === 'battle-move') {
    const move = target.dataset.move;
    const prevMonsterHp = state.battle.monsterHp;
    state = executeBattleAction(state, move);

    if (state.phase === PHASES.GAME_WON || state.phase === PHASES.LEVEL_VICTORY) {
      playSound('victory');
      saveProgress(state);
    } else if (state.phase === PHASES.DEFEAT) {
      playSound('defeat');
      saveProgress(state);
    } else if (move === 'defend') {
      playSound('defend');
      lastAnimationTarget = 'hero';
    } else if (move === 'heal') {
      playSound('heal');
      lastAnimationTarget = 'hero';
    } else {
      playSound('hit');
      lastAnimationTarget = state.battle && state.battle.monsterHp < prevMonsterHp ? 'monster' : 'hero';
    }
    render(move);
  } else if (action === 'next-level') {
    state = advanceToNextLevel(state);
    saveProgress(state);
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (action === 'retry-level') {
    state = retryCurrentLevel(state);
    playSound('heal');
    render();
  } else if (action === 'new-run') {
    state = createInitialState();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
});

restartBtnEl.addEventListener('click', () => {
  state = createInitialState();
  render();
});

soundToggleEl.addEventListener('click', () => {
  const nowMuted = toggleMute();
  soundToggleEl.textContent = nowMuted ? 'Sound: Off' : 'Sound: On';
  soundToggleEl.setAttribute('aria-pressed', String(nowMuted));
});

menuNav = createGamepadMenuNav({
  getItems: () => {
    const mainItems = Array.from(rootEl.querySelectorAll('[data-action]'));
    const topbarItems = Array.from(document.querySelectorAll('.topbar a.back-link, .topbar button.pill-btn'));
    return [...mainItems, ...topbarItems];
  },
  getInitialItem: (items) => {
    return items.find((el) => rootEl.contains(el)) || items[0] || null;
  },
  wrapRow: true,
  wrapColumn: false,
  onConnectionChange: (info) => {
    if (!padBadgeEl) return;
    if (info) {
      padBadgeEl.textContent = info.isDualSense ? '🎮 PS5' : '🎮 Pad';
      padBadgeEl.hidden = false;
    } else {
      padBadgeEl.hidden = true;
    }
  },
});

render();
