// Interactive 3-Act Couch Reveal Show Stage for Golden Puppy Names:
//  - Act 1: Spoiler-free Mystery Clues (nicknames, themes, wordplay, overlap teases — zero real names!)
//  - Checkpoint: Asks the family if they're ready to hear all 40+ names anonymously
//  - Act 2: Anonymous Scrambled Parade (all 40+ names jumbled up in random order, owners kept secret!)
//  - Act 3: Graphical Connection Walkthrough (animated SVG connection web showing how Act 1 links were drawn)

import { buildLocalShowPlan } from './detective.js';
import { generateGeminiShowPlan } from './gemini-host.js';
import { createShowAudio } from './show-audio.js';
import { renderMysteryDiagram, renderConnectionGraph } from './show-graph.js';

const PARADE_BATCH_SIZE = 5;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createCouchShow({
  backdrop,
  getLists,
  getHostConfig,
  onExitToVault,
  onOpenFullBoard,
  onRefreshNav,
}) {
  const audio = createShowAudio({ getConfig: getHostConfig });

  // Stage DOM references inside #showBackdrop
  const phasePills = backdrop.querySelectorAll('[data-show-act]');
  const sourceBadge = backdrop.querySelector('#showSourceBadge');
  const rerollBtn = backdrop.querySelector('#showRerollBtn');
  const musicBtn = backdrop.querySelector('#showMusicBtn');
  const exitBtn = backdrop.querySelector('#showExitBtn');
  const stageBody = backdrop.querySelector('#showStageBody');
  const voiceBar = backdrop.querySelector('#showVoiceBar');
  const voiceStatus = backdrop.querySelector('#showVoiceStatus');
  const voiceCaption = backdrop.querySelector('#showVoiceCaption');
  const prevBtn = backdrop.querySelector('#showPrevBtn');
  const replayBtn = backdrop.querySelector('#showReplayBtn');
  const autoBtn = backdrop.querySelector('#showAutoBtn');
  const nextBtn = backdrop.querySelector('#showNextBtn');
  const navBar = backdrop.querySelector('#showNavBar');

  let open = false;
  let plan = null;
  let phase = 'loading'; // 'loading' | 'act1' | 'checkpoint' | 'act2' | 'act3'
  let slideIdx = 0;
  let paradeBatchIdx = 0;
  let graphIdx = 0;
  let autoPlay = true;
  let autoTimer = null;
  let spotlightTimer = null;
  let lastSpokenLine = '';

  function clearTimers() {
    if (autoTimer !== null) { clearTimeout(autoTimer); autoTimer = null; }
    if (spotlightTimer !== null) { clearInterval(spotlightTimer); spotlightTimer = null; }
  }

  function syncTopControls() {
    const on = audio.isMusicEnabled();
    musicBtn.setAttribute('aria-pressed', String(on));
    musicBtn.textContent = on ? '🎵 Music On' : '🔇 Music Off';
    autoBtn.setAttribute('aria-pressed', String(autoPlay));
    autoBtn.textContent = autoPlay ? '⏸ Auto-Play' : '▶ Auto-Play';

    const actMap = { loading: '1', act1: '1', checkpoint: '1', act2: '2', act3: '3' };
    const activeAct = actMap[phase] || '1';
    for (const pill of phasePills) {
      const a = pill.dataset.showAct;
      pill.classList.toggle('is-active', a === activeAct);
      pill.classList.toggle('is-done', Number(a) < Number(activeAct));
    }
  }

  function setVoiceUi(state, caption, modeLabel = '') {
    voiceBar.dataset.state = state; // 'idle' | 'loading' | 'speaking'
    voiceCaption.textContent = caption || '';
    if (state === 'loading') {
      voiceStatus.textContent = '🎙 Preparing Gemini voice…';
    } else if (state === 'speaking') {
      voiceStatus.textContent = modeLabel === 'gemini' ? '🎙 Gemini Host Speaking' : '🔊 Host Speaking';
    } else {
      voiceStatus.textContent = modeLabel === 'gemini' ? '🎙 Gemini Host Ready' : '🎙 Show Host';
    }
  }

  function speakCurrent(line, { prefetchNext = null, onFinished = null } = {}) {
    clearTimers();
    lastSpokenLine = line || '';
    if (prefetchNext) audio.prefetch(prefetchNext);
    setVoiceUi('idle', lastSpokenLine);

    if (!lastSpokenLine) {
      onFinished?.();
      return;
    }

    audio.speak(lastSpokenLine, {
      onLoading: (busy) => {
        if (busy) setVoiceUi('loading', lastSpokenLine);
      },
      onStart: (mode) => {
        setVoiceUi('speaking', lastSpokenLine, mode);
      },
      onEnd: () => {
        setVoiceUi('idle', lastSpokenLine);
        onFinished?.();
      },
    });
  }

  function scheduleAutoAdvance(fn, delayMs = 1500) {
    clearTimers();
    if (!autoPlay || !open) return;
    autoTimer = window.setTimeout(() => {
      autoTimer = null;
      if (autoPlay && open) fn();
    }, delayMs);
  }

  // ---- Renderers for each phase ----
  function renderLoading(usingGemini, modelLabel = 'Gemini 4 Carbon') {
    phase = 'loading';
    clearTimers();
    audio.stopVoice();
    navBar.hidden = true;
    voiceBar.hidden = true;
    if (rerollBtn) rerollBtn.hidden = true;
    syncTopControls();

    stageBody.textContent = '';
    const box = el('div', 'show-loading');
    box.appendChild(el('div', 'show-spinner', '🐾'));
    box.appendChild(el('h2', 'show-title', usingGemini ? `${modelLabel} is Studying Your Secret Lists…` : 'Brewing Your Mystery Puppy Name Show…'));
    box.appendChild(el(
      'p',
      'show-sub',
      usingGemini
        ? 'Digging deep for sneaky multi-hop nicknames, hidden themes, and hilarious wordplay—keeping every list 100% anonymous!'
        : 'Scanning for sneaky nicknames, shared themes, and playful word links—keeping every list 100% anonymous!',
    ));
    stageBody.appendChild(box);
  }

  function renderAct1Slide() {
    phase = 'act1';
    clearTimers();
    navBar.hidden = false;
    voiceBar.hidden = false;
    syncTopControls();

    const slides = plan.clueSlides;
    const slide = slides[slideIdx];
    prevBtn.disabled = slideIdx === 0;
    nextBtn.disabled = false;
    nextBtn.textContent = slideIdx >= slides.length - 1 ? 'To Name Reveal? ⏭' : 'Next Clue ⏭';

    audio.playChime('clue');

    stageBody.textContent = '';
    const wrap = el('div', 'show-slide');
    wrap.appendChild(el('p', 'show-kicker', slide.kicker));
    wrap.appendChild(el('h2', 'show-title', slide.title));

    const diagramBox = el('div', 'show-diagram-box');
    diagramBox.appendChild(renderMysteryDiagram(slide));
    wrap.appendChild(diagramBox);

    const dots = el('div', 'show-dots');
    slides.forEach((_, idx) => {
      dots.appendChild(el('span', idx === slideIdx ? 'show-dot is-now' : idx < slideIdx ? 'show-dot is-past' : 'show-dot'));
    });
    wrap.appendChild(dots);
    stageBody.appendChild(wrap);

    const nextNarration = slideIdx + 1 < slides.length
      ? slides[slideIdx + 1].narration
      : plan.intermissionPrompt;

    speakCurrent(slide.narration, {
      prefetchNext: nextNarration,
      onFinished: () => {
        scheduleAutoAdvance(() => goNext(), 1600);
      },
    });
    onRefreshNav?.();
  }

  function renderCheckpoint() {
    phase = 'checkpoint';
    clearTimers();
    navBar.hidden = true;
    voiceBar.hidden = false;
    syncTopControls();

    audio.playChime('reveal');

    stageBody.textContent = '';
    const box = el('div', 'show-checkpoint');
    box.appendChild(el('div', 'show-big-emoji', '🎉🐾'));
    box.appendChild(el('p', 'show-kicker', 'Intermission · Couch Check-In'));
    box.appendChild(el('h2', 'show-title', 'Ready for the Actual Names?'));
    box.appendChild(el(
      'p',
      'show-sub',
      `We’ll mix all ${plan.totalEntries} picks together in random order—keeping every family member and special guest completely anonymous—and then walk through our graphical map of every nickname & theme connection!`,
    ));

    const actions = el('div', 'show-cta-row');
    const goBtn = el('button', 'btn btn-primary btn-lg', `✨ Yes! Start the Anonymous ${plan.totalEntries}-Name Parade`);
    goBtn.type = 'button';
    goBtn.id = 'startParadeBtn';
    goBtn.addEventListener('click', () => {
      paradeBatchIdx = 0;
      renderAct2Parade();
    });

    const againBtn = el('button', 'btn btn-secondary', '🔁 Replay Mystery Clues');
    againBtn.type = 'button';
    againBtn.addEventListener('click', () => {
      slideIdx = 0;
      renderAct1Slide();
    });

    actions.appendChild(goBtn);
    actions.appendChild(againBtn);
    box.appendChild(actions);
    stageBody.appendChild(box);

    const firstBatchLine = buildParadeBatchLine(0);
    speakCurrent(plan.intermissionPrompt, { prefetchNext: firstBatchLine });
    onRefreshNav?.();
  }

  function totalParadeBatches() {
    return Math.max(1, Math.ceil(plan.paradeDeck.length / PARADE_BATCH_SIZE));
  }

  function buildParadeBatchLine(batchIdx) {
    const start = batchIdx * PARADE_BATCH_SIZE;
    const slice = plan.paradeDeck.slice(start, start + PARADE_BATCH_SIZE);
    if (!slice.length) return plan.paradeOutro;
    const spoken = slice.map((item) => {
      if (item.occurrence === 2) return `${item.name} — ooh, we heard that one already!`;
      if (item.occurrence === 3) return `${item.name} — a third time!`;
      if (item.occurrence >= 4) return `${item.name} — FOUR times, unanimous!!`;
      return item.name;
    }).join('... ');
    if (batchIdx === 0) return `${plan.paradeIntro} ${spoken}.`;
    return spoken;
  }

  function renderAct2Parade() {
    phase = 'act2';
    clearTimers();
    navBar.hidden = false;
    voiceBar.hidden = false;
    syncTopControls();

    const batches = totalParadeBatches();
    const isOutro = paradeBatchIdx >= batches;
    prevBtn.disabled = false;
    nextBtn.disabled = false;
    nextBtn.textContent = isOutro ? 'Connection Map ⏭' : (paradeBatchIdx === batches - 1 ? 'Finish Parade ⏭' : 'Next Names ⏭');

    const start = paradeBatchIdx * PARADE_BATCH_SIZE;
    const currentBatch = isOutro ? [] : plan.paradeDeck.slice(start, start + PARADE_BATCH_SIZE);
    const revealedSoFar = isOutro
      ? plan.paradeDeck
      : plan.paradeDeck.slice(0, start + currentBatch.length);

    stageBody.textContent = '';
    const wrap = el('div', 'show-parade');

    if (isOutro) {
      audio.playChime('fanfare');
      wrap.appendChild(el('p', 'show-kicker', 'Act 2 Complete · All Owners Still Secret!'));
      wrap.appendChild(el('h2', 'show-title', `All ${plan.totalEntries} Scrambled Names Heard!`));

      const wall = el('div', 'parade-wall');
      for (const item of plan.paradeDeck) {
        const chip = el('span', item.occurrence >= 2 ? 'parade-chip is-repeat' : 'parade-chip', item.name);
        if (item.occurrence >= 2) {
          chip.appendChild(el('em', 'parade-mult', ` ×${item.occurrence}`));
        }
        wall.appendChild(chip);
      }
      wrap.appendChild(wall);

      const ctaRow = el('div', 'show-cta-row');
      const graphBtn = el('button', 'btn btn-primary btn-lg', '🕸️ Show Graphical Connection Walkthrough!');
      graphBtn.type = 'button';
      graphBtn.id = 'startGraphBtn';
      graphBtn.addEventListener('click', () => {
        graphIdx = 0;
        renderAct3Graph();
      });
      ctaRow.appendChild(graphBtn);
      wrap.appendChild(ctaRow);

      stageBody.appendChild(wrap);
      const firstWalk = plan.connections[0]?.walkthroughNarration || '';
      speakCurrent(plan.paradeOutro, { prefetchNext: firstWalk });
      onRefreshNav?.();
      return;
    }

    audio.playChime('reveal');
    wrap.appendChild(el(
      'p',
      'show-kicker',
      `Act 2 · Anonymous Scrambled Parade (${start + 1}–${start + currentBatch.length} of ${plan.totalEntries})`,
    ));

    // Spotlight row for the current batch of 5 jumbled names
    const spotGrid = el('div', 'parade-spotlight-grid');
    const spotCards = currentBatch.map((item, i) => {
      const card = el('div', item.occurrence >= 2 ? 'parade-card is-repeat' : 'parade-card');
      if (i === 0) card.classList.add('is-lit');
      card.appendChild(el('span', 'parade-num', `#${item.index + 1}`));
      card.appendChild(el('strong', 'parade-name', item.name));
      if (item.occurrence >= 2) {
        card.appendChild(el(
          'span',
          'parade-repeat-tag',
          item.occurrence >= 4 ? '🏆 4th Time!!' : `✨ Repeat ×${item.occurrence}!`,
        ));
      }
      spotGrid.appendChild(card);
      return card;
    });
    wrap.appendChild(spotGrid);

    // Gently highlight each card in the batch as the voice reads them
    let litIdx = 0;
    spotlightTimer = window.setInterval(() => {
      litIdx = (litIdx + 1) % spotCards.length;
      spotCards.forEach((c, idx) => c.classList.toggle('is-lit', idx === litIdx));
    }, 1150);

    // Compact anonymous wall of names already heard
    if (revealedSoFar.length > currentBatch.length) {
      const earlier = revealedSoFar.slice(0, start);
      const wallHead = el('p', 'parade-wall-label', `Heard so far (${earlier.length} anonymous picks):`);
      const wall = el('div', 'parade-wall is-compact');
      for (const item of earlier) {
        wall.appendChild(el('span', item.occurrence >= 2 ? 'parade-chip is-repeat' : 'parade-chip', item.name));
      }
      wrap.appendChild(wallHead);
      wrap.appendChild(wall);
    }

    const skipRow = el('div', 'parade-skip-row');
    const skipBtn = el('button', 'text-btn', 'Skip straight to Connection Map ⏭');
    skipBtn.type = 'button';
    skipBtn.addEventListener('click', () => {
      graphIdx = 0;
      renderAct3Graph();
    });
    skipRow.appendChild(skipBtn);
    wrap.appendChild(skipRow);

    stageBody.appendChild(wrap);

    const line = buildParadeBatchLine(paradeBatchIdx);
    const nextLine = paradeBatchIdx + 1 < batches
      ? buildParadeBatchLine(paradeBatchIdx + 1)
      : plan.paradeOutro;

    speakCurrent(line, {
      prefetchNext: nextLine,
      onFinished: () => {
        scheduleAutoAdvance(() => goNext(), 1300);
      },
    });
    onRefreshNav?.();
  }

  function renderAct3Graph() {
    phase = 'act3';
    clearTimers();
    navBar.hidden = false;
    voiceBar.hidden = false;
    syncTopControls();

    const conns = plan.connections;
    const conn = conns[graphIdx] || conns[0];
    const isLast = graphIdx >= conns.length - 1;

    prevBtn.disabled = false;
    nextBtn.disabled = isLast;
    nextBtn.textContent = isLast ? 'Finale ✓' : 'Next Connection ⏭';

    audio.playChime(isLast ? 'fanfare' : 'reveal');

    stageBody.textContent = '';
    const wrap = el('div', 'show-graph-stage');

    // Clickable pills to hop between every connection from Act 1
    const tabs = el('div', 'graph-tabs');
    conns.forEach((c, idx) => {
      const btn = el('button', idx === graphIdx ? 'graph-tab is-active' : 'graph-tab', `${c.emoji} ${c.bridgeLabel}`);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        graphIdx = idx;
        renderAct3Graph();
      });
      tabs.appendChild(btn);
    });
    wrap.appendChild(tabs);

    wrap.appendChild(el(
      'p',
      'show-kicker',
      `Act 3 · Connection ${graphIdx + 1} of ${conns.length} (${conn.kind === 'nickname' ? 'Nickname Bridge' : conn.kind === 'theme' ? 'Shared Theme' : conn.kind === 'wordplay' ? 'Wordplay Link' : 'Exact Overlaps'})`,
    ));
    wrap.appendChild(el('h2', 'show-title', `${conn.emoji} ${conn.bridgeLabel}`));

    const diagramBox = el('div', 'show-diagram-box is-revealed');
    diagramBox.appendChild(renderConnectionGraph(conn));
    wrap.appendChild(diagramBox);

    // Finale action row (always available on Act 3, highlighted on last slide)
    const finaleRow = el('div', 'show-cta-row');
    const boardBtn = el(
      'button',
      isLast ? 'btn btn-primary btn-lg' : 'btn btn-secondary',
      '📋 Reveal Who Picked What & Build Shortlist',
    );
    boardBtn.type = 'button';
    boardBtn.id = 'showOpenBoardBtn';
    boardBtn.addEventListener('click', () => {
      close();
      onOpenFullBoard?.();
    });

    const replayShowBtn = el('button', 'btn btn-ghost', '🔁 Replay Show');
    replayShowBtn.type = 'button';
    replayShowBtn.addEventListener('click', () => {
      slideIdx = 0;
      renderAct1Slide();
    });

    finaleRow.appendChild(boardBtn);
    finaleRow.appendChild(replayShowBtn);
    wrap.appendChild(finaleRow);

    stageBody.appendChild(wrap);

    const nextWalk = graphIdx + 1 < conns.length ? conns[graphIdx + 1].walkthroughNarration : null;
    speakCurrent(conn.walkthroughNarration, {
      prefetchNext: nextWalk,
      onFinished: () => {
        if (!isLast) scheduleAutoAdvance(() => goNext(), 1900);
      },
    });
    onRefreshNav?.();
  }

  // ---- Navigation helpers ----
  function goNext() {
    if (!plan) return;
    if (phase === 'act1') {
      if (slideIdx + 1 < plan.clueSlides.length) {
        slideIdx += 1;
        renderAct1Slide();
      } else {
        renderCheckpoint();
      }
    } else if (phase === 'act2') {
      const batches = totalParadeBatches();
      if (paradeBatchIdx < batches) {
        paradeBatchIdx += 1;
        renderAct2Parade();
      } else {
        graphIdx = 0;
        renderAct3Graph();
      }
    } else if (phase === 'act3') {
      if (graphIdx + 1 < plan.connections.length) {
        graphIdx += 1;
        renderAct3Graph();
      }
    }
  }

  function goPrev() {
    if (!plan) return;
    if (phase === 'act1') {
      if (slideIdx > 0) {
        slideIdx -= 1;
        renderAct1Slide();
      }
    } else if (phase === 'act2') {
      if (paradeBatchIdx > 0) {
        paradeBatchIdx -= 1;
        renderAct2Parade();
      } else {
        renderCheckpoint();
      }
    } else if (phase === 'act3') {
      if (graphIdx > 0) {
        graphIdx -= 1;
        renderAct3Graph();
      } else {
        paradeBatchIdx = totalParadeBatches();
        renderAct2Parade();
      }
    }
  }

  async function start({ customPlan = null } = {}) {
    open = true;
    backdrop.hidden = false;
    const cfg = getHostConfig();
    audio.setMusicEnabled(cfg.music !== false);
    audio.startMusic();
    onRefreshNav?.();

    const listsMap = getLists();
    let built = null;

    if (customPlan) {
      built = customPlan;
      sourceBadge.textContent = '✨ Custom Chat AI Script';
      if (rerollBtn) rerollBtn.hidden = true;
    } else {
      const canCallGemini = Boolean(cfg.apiKey || cfg.cloudHasGemini);
      renderLoading(canCallGemini, cfg.model || 'gemini-4-carbon');
      if (canCallGemini) {
        const res = await generateGeminiShowPlan({
          apiKey: cfg.apiKey,
          cloudClient: cfg.cloudHasGemini ? cfg.cloudClient : null,
          model: cfg.model,
          listsMap,
        });
        if (!open) return;
        if (res.ok && res.plan) {
          built = res.plan;
          sourceBadge.textContent = res.viaCloud
            ? `☁️ Live ${res.model} (Family Cloud)`
            : `✨ Live ${res.model}`;
          if (rerollBtn) rerollBtn.hidden = false;
        }
      }

      if (!built) {
        built = buildLocalShowPlan(listsMap);
        sourceBadge.textContent = canCallGemini
          ? '🐾 Built-in Detective (Gemini fallback)'
          : '🐾 Built-in Detective · Connect Family Cloud or paste Chat script!';
        if (rerollBtn) rerollBtn.hidden = true;
      }
    }

    if (!open) return;
    plan = built;
    slideIdx = 0;
    paradeBatchIdx = 0;
    graphIdx = 0;
    renderAct1Slide();
  }

  function close() {
    if (!open) return;
    open = false;
    clearTimers();
    audio.stopVoice();
    audio.stopMusic();
    backdrop.hidden = true;
    stageBody.textContent = '';
    voiceCaption.textContent = '';
    onExitToVault?.();
    onRefreshNav?.();
  }

  // Event wiring
  prevBtn.addEventListener('click', goPrev);
  nextBtn.addEventListener('click', goNext);
  replayBtn.addEventListener('click', () => {
    if (lastSpokenLine) speakCurrent(lastSpokenLine);
  });
  autoBtn.addEventListener('click', () => {
    autoPlay = !autoPlay;
    if (!autoPlay) clearTimers();
    syncTopControls();
  });
  musicBtn.addEventListener('click', () => {
    audio.setMusicEnabled(!audio.isMusicEnabled());
    syncTopControls();
  });
  if (rerollBtn) {
    rerollBtn.addEventListener('click', () => {
      if (open) start();
    });
  }
  exitBtn.addEventListener('click', close);

  window.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') goNext();
    else if (e.key === 'ArrowLeft') goPrev();
  });

  return {
    start,
    close,
    isOpen: () => open,
    destroy: () => {
      close();
      audio.destroy();
    },
  };
}
