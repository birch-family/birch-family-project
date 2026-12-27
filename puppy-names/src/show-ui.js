// The Couch Reveal Show, played as one calm run of scenes over photographs of real puppies:
//  - Act 1: clues, with no real names anywhere on the page
//  - Act 2: every name on its own, in random order, owners kept secret
//  - Act 3: how the names connect, drawn as the host explains it
// What happens in each scene is in scenes.js; how long everything takes is in pacing.js.

import { buildLocalShowPlan } from './detective.js';
import { generateGeminiShowPlan } from './gemini-host.js';
import { createTimeline, nodeCues, repeatRemark, PACE } from './pacing.js';
import { createPhotoDeck, loadSeenPhotos, markPhotoSeen } from './photos.js';
import { ACT_LABELS, WAITS_FOR_TAP, buildScenes } from './scenes.js';
import { createShowAudio } from './show-audio.js';
import { renderConnectionGraph } from './show-graph.js';

const HOLD_MS = {
  welcome: PACE.welcomeHoldMs,
  clue: PACE.clueHoldMs,
  'names-intro': PACE.welcomeHoldMs / 2,
  connection: PACE.connectionHoldMs,
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export function createCouchShow({
  backdrop,
  getLists,
  getHostConfig,
  onEnterShow,
  onExitToVault,
  onOpenFullBoard,
  onNarrateChange,
  onRefreshNav,
}) {
  const audio = createShowAudio({ getConfig: getHostConfig });
  const $ = (id) => backdrop.querySelector(`#${id}`);
  const shell = $('showShell');
  const actLabel = $('showActLabel');
  const photoBox = $('showPhoto');
  const stageBody = $('showStageBody');
  const holdBar = $('showHoldBar');
  const navBar = $('showNavBar');
  const voiceBtn = $('showVoiceBtn');
  const musicBtn = $('showMusicBtn');
  const prevBtn = $('showPrevBtn');
  const replayBtn = $('showReplayBtn');
  const pauseBtn = $('showAutoBtn');
  const nextBtn = $('showNextBtn');

  let open = false;
  let scenes = [];
  let index = 0;
  let paused = false;
  let timeline = createTimeline();
  let sourceNote = '';
  let canReroll = false;
  let speaking = false;
  let sayAgain = false;
  let cueTimer = null;
  let wakeLock = null;

  // ---- Photo: two stacked images cross-fade, and the next one loads ahead of time
  const layers = [el('img', 'photo-layer'), el('img', 'photo-layer')];
  for (const img of layers) {
    img.alt = '';
    photoBox.appendChild(img);
  }
  let front = 0;
  let shownPhoto = null;

  async function showPhoto(photo) {
    if (!photo || photo === shownPhoto) return;
    shownPhoto = photo;
    markPhotoSeen(photo);
    const next = layers[1 - front];
    next.src = photo.src;
    next.style.objectPosition = `${photo.focus[0]}% ${photo.focus[1]}%`;
    try { await next.decode(); } catch { /* a missing photo must not stop the show */ }
    if (shownPhoto !== photo) return;
    layers[front].classList.remove('is-in');
    layers[front].alt = '';
    next.classList.add('is-in');
    next.alt = photo.alt;
    front = 1 - front;
  }

  function preload(photo) {
    if (photo) new Image().src = photo.src;
  }

  // ---- Controls
  function syncControls() {
    const on = audio.isMusicEnabled();
    musicBtn.setAttribute('aria-pressed', String(on));
    musicBtn.textContent = on ? 'Guitar On' : 'Guitar Off';
    const narrating = getHostConfig().narrate !== false;
    voiceBtn.setAttribute('aria-pressed', String(narrating));
    voiceBtn.textContent = narrating ? 'Voice On' : 'Voice Off';
    replayBtn.hidden = !narrating;
    pauseBtn.textContent = paused ? '▶ Resume' : '❚❚ Pause';
    shell.dataset.paused = String(paused);
  }

  function setPaused(on) {
    paused = on;
    if (on) {
      timeline.pause();
      audio.pauseVoice();
    } else {
      audio.resumeVoice();
      timeline.resume();
    }
    syncControls();
  }

  function stopScene() {
    timeline.cancel();
    clearInterval(cueTimer);
    cueTimer = null;
    speaking = false;
    sayAgain = false;
    audio.stopVoice();
    holdBar.classList.remove('is-filling');
  }

  const appear = (...nodes) => { for (const n of nodes) n?.classList.add('is-in'); };

  // Speaks a line, and starts it over if someone taps Say It Again halfway through.
  async function say(t, speak) {
    do {
      sayAgain = false;
      await t.wait(0); // stays here while the show is paused
      speaking = true;
      await speak();
      speaking = false;
    } while (sayAgain && t.alive());
  }

  async function replayLine() {
    const scene = scenes[index];
    if (!scene) return;
    if (paused) setPaused(false);
    if (speaking) {
      sayAgain = true;
      audio.stopVoice();
      return;
    }
    // Between lines: hold the scene while the host repeats, then carry on.
    const t = timeline;
    t.pause();
    shell.dataset.paused = 'true';
    if (scene.type === 'name') await audio.speakName(scene.group);
    else await audio.speak(scene.line);
    if (t.alive() && !paused) {
      t.resume();
      shell.dataset.paused = 'false';
    }
  }

  // Voice off plays the whole show as pictures, words and guitar. Mid-line, the line starts over
  // the new way, so nobody misses it.
  function toggleVoice() {
    onNarrateChange?.(getHostConfig().narrate === false);
    syncControls();
    if (speaking) {
      sayAgain = true;
      audio.stopVoice();
    }
    onRefreshNav?.();
  }

  async function hold(t, ms) {
    holdBar.style.animationDuration = `${ms}ms`;
    holdBar.classList.add('is-filling');
    await t.wait(ms);
    holdBar.classList.remove('is-filling');
  }

  // ---- What each scene puts on the page. Parts tagged `soak` fade in later, on cue.
  function drawScene(scene) {
    stageBody.textContent = '';
    const parts = {};
    const box = el('div', `scene scene-${scene.type}`);
    if (scene.type === 'name') {
      parts.title = el('h2', 'pup-name soak', scene.name);
      parts.title.style.setProperty('--letters', Math.max(4, scene.name.length));
      parts.note = el('p', 'scene-note soak', repeatRemark(scene.occurrence));
      box.append(parts.title, parts.note, el('p', 'scene-count', `${scene.number} of ${scene.total}`));
      if (scene.number === 1) box.append(button('text-btn', 'Skip to the connections', () => play(scenes.findIndex((s) => s.type === 'connection'))));
      stageBody.append(box);
      return parts;
    }

    parts.title = el('div', 'scene-heading soak');
    parts.title.append(el('p', 'show-kicker', scene.kicker), el('h2', 'show-title', scene.title));
    parts.caption = el('p', 'scene-caption soak', scene.line);
    box.append(parts.title);

    if (scene.type === 'connection') {
      parts.graph = renderConnectionGraph(scene.connection);
      parts.web = el('div', 'scene-web soak');
      parts.web.append(parts.graph.svg);
      box.append(parts.web, parts.caption, connectionDots(scene));
    } else if (scene.type === 'names-wall') {
      parts.web = el('div', 'parade-wall soak');
      for (const item of scene.deck) {
        const chip = el('span', item.occurrence >= 2 ? 'parade-chip is-repeat' : 'parade-chip', item.name);
        parts.web.append(chip);
      }
      box.append(parts.caption, parts.web);
    } else {
      box.append(parts.caption);
    }

    if (scene.type === 'clue') {
      parts.extra = el('div', 'scene-question soak');
      const paws = el('p', 'mystery-paws', `${scene.emoji} ${scene.count} hidden ${scene.count === 1 ? 'name' : 'names'}`);
      parts.extra.append(el('p', 'scene-question-text', scene.question), paws);
    } else if (scene.type === 'welcome') {
      parts.extra = el('div', 'scene-source soak');
      parts.extra.append(el('span', 'show-source-badge', sourceNote));
      if (canReroll) parts.extra.append(button('text-btn', 'Ask for fresh clues', () => start()));
    } else if (scene.type === 'intermission') {
      parts.extra = ctaRow([['btn-primary', 'We’re Ready', 'startParadeBtn', goNext], ['btn-ghost', 'Hear the clues again', '', () => play(1)]]);
    } else if (scene.type === 'names-wall') {
      parts.extra = ctaRow([['btn-primary', 'Show Us the Connections', 'startGraphBtn', goNext]]);
    } else if (scene.type === 'finale') {
      parts.extra = ctaRow([
        ['btn-primary', 'See Who Picked What', 'showOpenBoardBtn', () => { close(); onOpenFullBoard?.(); }],
        ['btn-ghost', 'Watch it again', '', () => play(0)],
      ]);
    }
    if (parts.extra) box.append(parts.extra);
    stageBody.append(box);
    return parts;
  }

  function ctaRow(buttons) {
    const row = el('div', 'show-cta-row soak');
    for (const [style, text, id, onClick] of buttons) {
      const b = button(`btn ${style}`, text, onClick);
      if (id) b.id = id;
      row.append(b);
    }
    return row;
  }

  function connectionDots(scene) {
    const row = el('div', 'show-dots');
    const first = index - scene.index;
    scenes.filter((s) => s.type === 'connection').forEach((s, i) => {
      const dot = button(i === scene.index ? 'show-dot is-now' : 'show-dot', '', () => play(first + i));
      dot.setAttribute('aria-label', `Connection ${i + 1}: ${s.title}`);
      if (i === scene.index) dot.setAttribute('aria-current', 'true');
      row.append(dot);
    });
    return row;
  }

  function prefetchAhead(scene) {
    const next = scenes[index + 1];
    if (!next) return;
    preload(next.photo);
    if (next.type !== 'name') {
      audio.prefetch(next.line);
    } else if (scene.type !== 'name') {
      audio.prefetchNames(next.group.names);
    } else if (scene.group.position === 0) {
      const later = scenes[index + scene.group.names.length];
      if (later?.type === 'name') audio.prefetchNames(later.group.names);
      else if (later) audio.prefetch(later.line);
    }
  }

  // Draws connections in step with the host's words.
  function followVoice(scene, graph) {
    const cues = nodeCues(scene.line, scene.connection.nodes.map((n) => n.name));
    let shown = 0;
    clearInterval(cueTimer);
    cueTimer = setInterval(() => {
      const at = audio.voiceProgress();
      while (shown < cues.length && at >= cues[shown]) graph.reveal(shown++);
      if (shown >= cues.length) clearInterval(cueTimer);
    }, 150);
  }

  async function playName(t, scene, parts, quick) {
    await t.wait(quick ? 350 : PACE.nameArrivesMs);
    await say(t, () => audio.speakName(scene.group, { onStart: () => appear(parts.title) }));
    if (!t.alive()) return;
    appear(parts.title);
    const remark = repeatRemark(scene.occurrence);
    if (remark) {
      await t.wait(500);
      await audio.speak(remark, { onStart: () => appear(parts.note) });
      if (!t.alive()) return;
      appear(parts.note);
    }
    await t.wait(remark ? PACE.repeatHoldMs : PACE.nameHoldMs);
    goNext();
  }

  async function play(at, { quick = false } = {}) {
    stopScene();
    index = Math.max(0, Math.min(scenes.length - 1, at));
    const scene = scenes[index];
    const t = createTimeline();
    timeline = t;
    if (paused) setPaused(false);

    shell.dataset.scene = scene.type;
    actLabel.textContent = ACT_LABELS[scene.act];
    navBar.hidden = false;
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index === scenes.length - 1;
    audio.setDuringNames(scene.type === 'name');
    const parts = drawScene(scene);
    onRefreshNav?.();
    prefetchAhead(scene);
    if (scene.type === 'names-intro') [2, 3].forEach((n) => audio.prefetch(repeatRemark(n)));

    await Promise.race([showPhoto(scene.photo), new Promise((r) => { setTimeout(r, 2500); })]);
    if (!t.alive()) return;
    if (scene.type === 'name') {
      await playName(t, scene, parts, quick);
      return;
    }

    await t.wait(quick ? 350 : PACE.photoFirstMs);
    appear(parts.title);
    await t.wait(quick ? 700 : PACE.titleSettleMs);
    appear(parts.web);
    // Someone who has already seen enough can tap straight away.
    if (WAITS_FOR_TAP.has(scene.type)) appear(parts.extra);
    await say(t, () => audio.speak(scene.line, {
      onStart: () => {
        appear(parts.caption);
        if (parts.graph) followVoice(scene, parts.graph);
      },
    }));
    if (!t.alive()) return;
    appear(parts.caption);
    if (parts.graph) scene.connection.nodes.forEach((_, i) => parts.graph.reveal(i));

    await t.wait(PACE.afterVoiceMs);
    appear(parts.extra);
    if (WAITS_FOR_TAP.has(scene.type)) return;
    await hold(t, HOLD_MS[scene.type]);
    goNext();
  }

  function goNext(options) {
    if (open && index < scenes.length - 1) play(index + 1, options);
  }

  function goPrev(options) {
    if (open && index > 0) play(index - 1, options);
  }

  // ---- Opening and closing
  async function keepScreenOn() {
    try {
      wakeLock = await navigator.wakeLock?.request('screen');
    } catch { /* low battery or unsupported: the screen may dim */ }
  }

  function showLoading(photo) {
    stopScene();
    shell.dataset.scene = 'loading';
    actLabel.textContent = '';
    navBar.hidden = true;
    showPhoto(photo);
    stageBody.textContent = '';
    const box = el('div', 'scene scene-loading');
    box.append(el('p', 'show-kicker', 'One moment'), el('h2', 'show-title', 'Reading Your Lists'), el('p', 'scene-caption is-in', 'Looking for the nicknames, themes and small coincidences that tie them together.'));
    stageBody.append(box);
  }

  async function start({ customPlan = null } = {}) {
    open = true;
    backdrop.hidden = false;
    onEnterShow?.();
    keepScreenOn();
    const cfg = getHostConfig();
    audio.setMusicEnabled(cfg.music !== false);
    audio.startMusic();
    paused = false;
    syncControls();

    const photos = createPhotoDeck({ seen: loadSeenPhotos() });
    const listsMap = getLists();
    let plan = customPlan;
    canReroll = false;
    sourceNote = 'Written with your chat AI';

    if (!plan) {
      const canCallGemini = Boolean(cfg.apiKey || cfg.cloudHasGemini);
      sourceNote = canCallGemini ? 'Built-in clues (Gemini wasn’t available)' : 'Built-in clues';
      if (canCallGemini) {
        showLoading(photos.next('curious'));
        onRefreshNav?.();
        const res = await generateGeminiShowPlan({
          apiKey: cfg.apiKey,
          cloudClient: cfg.cloudHasGemini ? cfg.cloudClient : null,
          model: cfg.model,
          listsMap,
        });
        if (!open) return;
        if (res.ok && res.plan) {
          plan = res.plan;
          sourceNote = `Written by ${res.model}`;
          canReroll = true;
        }
      }
      plan ||= buildLocalShowPlan(listsMap);
    }

    scenes = buildScenes(plan, photos);
    play(0);
  }

  function close() {
    if (!open) return;
    open = false;
    stopScene();
    scenes = [];
    audio.stopMusic();
    wakeLock?.release().catch(() => {});
    wakeLock = null;
    backdrop.hidden = true;
    stageBody.textContent = '';
    onExitToVault?.();
    onRefreshNav?.();
  }

  prevBtn.addEventListener('click', () => goPrev({ quick: true }));
  nextBtn.addEventListener('click', () => goNext({ quick: true }));
  replayBtn.addEventListener('click', replayLine);
  pauseBtn.addEventListener('click', () => setPaused(!paused));
  voiceBtn.addEventListener('click', toggleVoice);
  musicBtn.addEventListener('click', () => {
    audio.setMusicEnabled(!audio.isMusicEnabled());
    syncControls();
  });
  $('showExitBtn').addEventListener('click', close);

  window.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') goNext({ quick: true });
    else if (e.key === 'ArrowLeft') goPrev({ quick: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (!open) return;
    if (document.hidden) setPaused(true);
    else keepScreenOn(); // the browser drops the lock whenever the page is hidden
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
