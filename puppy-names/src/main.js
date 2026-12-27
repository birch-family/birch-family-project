import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { registerPageCleanup } from '../../shared/page-nav.js';
import { applyVersionPills } from '../../shared/version.js';
import {
  LISTS,
  MIN_NAMES,
  MAX_NAMES,
  STORAGE_KEY,
  createEmptyState,
  createDemoState,
  addName,
  removeName,
  toggleFavorite,
  createObscuredHint,
  getListProgress,
  analyzeOverlaps,
  buildShareText,
  encodeStoragePayload,
  decodeStoragePayload,
  normalizeKey,
} from './logic.js';
import {
  HOST_MODELS,
  HOST_VOICES,
  loadSavedGeminiKey,
  saveGeminiKey,
  loadHostSettings,
  saveHostSettings,
  testGeminiHostKey,
} from './gemini-host.js';
import { createGoldenMeadow } from './meadow.js';
import { createCouchShow } from './show-ui.js';

applyVersionPills();

// DOM references
const canvas = document.getElementById('puppyCanvas');
const hostSetupBtn = document.getElementById('hostSetupBtn');
const hostSetupLabel = document.getElementById('hostSetupLabel');
const motionToggle = document.getElementById('motionToggle');
const motionLabel = document.getElementById('motionLabel');
const resetBtn = document.getElementById('resetBtn');
const readinessStrip = document.getElementById('readinessStrip');
const overallFill = document.getElementById('overallFill');
const overallText = document.getElementById('overallText');
const statusBanner = document.getElementById('statusBanner');
const bannerMsg = document.getElementById('bannerMsg');
const startShowBtn = document.getElementById('startShowBtn');
const revealAllBtn = document.getElementById('revealAllBtn');
const revealEarlyBtn = document.getElementById('revealEarlyBtn');
const demoBtn = document.getElementById('demoBtn');
const vaultView = document.getElementById('vaultView');
const revealView = document.getElementById('revealView');
const replayShowFromBoardBtn = document.getElementById('replayShowFromBoardBtn');
const hideAgainBtn = document.getElementById('hideAgainBtn');
const copyResultsBtn = document.getElementById('copyResultsBtn');
const overlapStats = document.getElementById('overlapStats');
const overlapsBody = document.getElementById('overlapsBody');
const shortlistCard = document.getElementById('shortlistCard');
const shortlistChips = document.getElementById('shortlistChips');
const revealedGrid = document.getElementById('revealedGrid');

// Show backdrop
const showBackdrop = document.getElementById('showBackdrop');

// Host setup modal
const hostSetupBackdrop = document.getElementById('hostSetupBackdrop');
const hostSetupCloseBtn = document.getElementById('hostSetupCloseBtn');
const geminiKeyInput = document.getElementById('geminiKeyInput');
const toggleKeyVisBtn = document.getElementById('toggleKeyVisBtn');
const hostModelSelect = document.getElementById('hostModelSelect');
const hostVoiceSelect = document.getElementById('hostVoiceSelect');
const hostMusicCheck = document.getElementById('hostMusicCheck');
const hostTestStatus = document.getElementById('hostTestStatus');
const hostTestBtn = document.getElementById('hostTestBtn');
const hostSaveBtn = document.getElementById('hostSaveBtn');

// Entry modal
const entryBackdrop = document.getElementById('entryBackdrop');
const entryKicker = document.getElementById('entryKicker');
const entryTitle = document.getElementById('entryTitle');
const entryCloseBtn = document.getElementById('entryCloseBtn');
const pawMeter = document.getElementById('pawMeter');
const entryCounter = document.getElementById('entryCounter');
const entryForm = document.getElementById('entryForm');
const nameInput = document.getElementById('nameInput');
const nameInputLabel = document.getElementById('nameInputLabel');
const addNameBtn = document.getElementById('addNameBtn');
const entryError = document.getElementById('entryError');
const entryShieldToggle = document.getElementById('entryShieldToggle');
const entryList = document.getElementById('entryList');
const lockHideBtn = document.getElementById('lockHideBtn');

// Confirm modal
const confirmBackdrop = document.getElementById('confirmBackdrop');
const confirmKicker = document.getElementById('confirmKicker');
const confirmTitle = document.getElementById('confirmTitle');
const confirmCopy = document.getElementById('confirmCopy');
const confirmOkBtn = document.getElementById('confirmOkBtn');
const confirmCancelBtn = document.getElementById('confirmCancelBtn');
const liveAnnounce = document.getElementById('liveAnnounce');

const params = new URLSearchParams(location.search);
const isDemoQuery = params.has('demo');

// Start animated Golden Retriever meadow background
const meadow = createGoldenMeadow(canvas);
registerPageCleanup(() => meadow.destroy());

window.__puppyNames = {
  renderMeadowAt: (sec) => meadow.renderAt(sec),
};

function syncMotionBtn() {
  const paused = meadow.isPaused();
  motionToggle.setAttribute('aria-pressed', String(paused));
  motionLabel.textContent = paused ? 'Meadow Calm' : 'Meadow On';
}
syncMotionBtn();

motionToggle.addEventListener('click', () => {
  meadow.setPaused(!meadow.isPaused());
  syncMotionBtn();
});

// Gemini Host config state (strictly local to this browser)
let hostApiKey = loadSavedGeminiKey();
let hostSettings = loadHostSettings();

function populateHostSelects() {
  hostModelSelect.textContent = '';
  for (const m of HOST_MODELS) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.label;
    hostModelSelect.appendChild(opt);
  }
  hostVoiceSelect.textContent = '';
  for (const v of HOST_VOICES) {
    const opt = document.createElement('option');
    opt.value = v.id;
    opt.textContent = v.label;
    hostVoiceSelect.appendChild(opt);
  }
}
populateHostSelects();

function syncHostBadge() {
  hostSetupLabel.textContent = hostApiKey ? 'Gemini Ready ✓' : 'Gemini Host';
}
syncHostBadge();

// State management
let state = loadState();
let activeListId = null;
let entryShielded = false;
let lastLockedMember = null;
let confirmAction = null;
let turnCounter = 0;
let closeZoomTimer = null;

function loadState() {
  if (isDemoQuery) {
    const demo = createDemoState();
    if (params.get('demo') === 'reveal') demo.revealed = true;
    return demo;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const decoded = decodeStoragePayload(raw);
      if (decoded) return decoded;
    }
  } catch { /* storage unavailable */ }
  return createEmptyState();
}

function saveState() {
  if (isDemoQuery) return;
  try {
    localStorage.setItem(STORAGE_KEY, encodeStoragePayload(state));
  } catch { /* ignore quota/private mode */ }
}

function announce(msg) {
  if (liveAnnounce) liveAnnounce.textContent = msg;
}

function memberById(id) {
  return LISTS.find((m) => m.id === id) || LISTS[0];
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// 3-Act Couch Reveal Show controller
const couchShow = createCouchShow({
  backdrop: showBackdrop,
  getLists: () => state.lists,
  getHostConfig: () => ({
    apiKey: hostApiKey,
    model: hostSettings.model,
    voice: hostSettings.voice,
    music: hostSettings.music,
  }),
  onExitToVault: () => {
    render();
  },
  onOpenFullBoard: () => {
    state = { ...state, revealed: true };
    saveState();
    render();
    announce('All four family lists are now revealed.');
    nav.refresh(true);
  },
  onRefreshNav: () => nav.refresh(true),
});
registerPageCleanup(() => couchShow.destroy());

// Host Setup modal
function openHostSetup() {
  geminiKeyInput.value = hostApiKey;
  geminiKeyInput.type = 'password';
  toggleKeyVisBtn.textContent = 'Show';
  hostModelSelect.value = hostSettings.model;
  hostVoiceSelect.value = hostSettings.voice;
  hostMusicCheck.checked = hostSettings.music !== false;
  hostTestStatus.hidden = true;
  hostTestStatus.textContent = '';
  hostSetupBackdrop.hidden = false;
  nav.refresh(true);
}

function closeHostSetup() {
  hostSetupBackdrop.hidden = true;
  nav.refresh(true);
}

hostSetupBtn.addEventListener('click', openHostSetup);
hostSetupCloseBtn.addEventListener('click', closeHostSetup);
hostSetupBackdrop.addEventListener('click', (e) => {
  if (e.target === hostSetupBackdrop) closeHostSetup();
});

toggleKeyVisBtn.addEventListener('click', () => {
  const show = geminiKeyInput.type === 'password';
  geminiKeyInput.type = show ? 'text' : 'password';
  toggleKeyVisBtn.textContent = show ? 'Hide' : 'Show';
});

hostTestBtn.addEventListener('click', async () => {
  const key = geminiKeyInput.value.trim();
  const model = hostModelSelect.value;
  hostTestStatus.hidden = false;
  hostTestStatus.className = 'setup-status';
  hostTestStatus.textContent = 'Testing Gemini connection…';
  hostTestBtn.disabled = true;
  try {
    const res = await testGeminiHostKey({ apiKey: key, model });
    hostTestStatus.className = res.ok ? 'setup-status is-ok' : 'setup-status is-err';
    hostTestStatus.textContent = res.ok
      ? `✓ Connected (${res.model}): "${res.reply}"`
      : `✗ ${res.error}`;
  } finally {
    hostTestBtn.disabled = false;
  }
});

hostSaveBtn.addEventListener('click', () => {
  hostApiKey = geminiKeyInput.value.trim();
  hostSettings = {
    model: hostModelSelect.value,
    voice: hostVoiceSelect.value,
    music: hostMusicCheck.checked,
  };
  saveGeminiKey(hostApiKey);
  saveHostSettings(hostSettings);
  syncHostBadge();
  closeHostSetup();
  announce('Gemini Host settings saved.');
});

// Private Entry modal (Honor system: click any blurred list to zoom right in!)
function openEntryModal(listId) {
  if (closeZoomTimer !== null) {
    clearTimeout(closeZoomTimer);
    closeZoomTimer = null;
  }
  activeListId = listId;
  entryShielded = false;
  turnCounter += 1;
  entryBackdrop.classList.remove('is-closing');
  entryBackdrop.hidden = false;
  entryError.hidden = true;
  entryError.textContent = '';
  nameInput.name = `puppy-idea-${listId}-${turnCounter}`;
  nameInput.value = '';
  renderEntryModal();
  setTimeout(() => {
    if (!nameInput.disabled) nameInput.focus();
    else lockHideBtn.focus();
  }, 40);
  nav.refresh(true);
}

function closeEntryModal(submitted = false) {
  if (!activeListId) return;
  const member = memberById(activeListId);
  const count = state.lists[activeListId].length;
  activeListId = null;
  entryShielded = false;
  nameInput.value = '';
  // Purge real names from entry DOM immediately before zooming back out!
  entryList.textContent = '';
  if (submitted && count > 0) {
    lastLockedMember = { label: member.label, count, ready: count >= MIN_NAMES };
    announce(`${member.label}'s list is re-blurred.`);
  }
  entryBackdrop.classList.add('is-closing');
  render();
  closeZoomTimer = window.setTimeout(() => {
    closeZoomTimer = null;
    entryBackdrop.hidden = true;
    entryBackdrop.classList.remove('is-closing');
    nav.refresh(true);
  }, 170);
}

function openConfirm({ kicker, title, copy, okLabel, onOk }) {
  confirmKicker.textContent = kicker;
  confirmTitle.textContent = title;
  confirmCopy.textContent = copy;
  confirmOkBtn.textContent = okLabel;
  confirmAction = onOk;
  confirmBackdrop.hidden = false;
  nav.refresh(true);
}

function closeConfirm() {
  confirmAction = null;
  confirmBackdrop.hidden = true;
  nav.refresh(true);
}

function handleMemberOpen(listId) {
  openEntryModal(listId);
}

function renderEntryModal() {
  if (!activeListId) return;
  const member = memberById(activeListId);
  const names = state.lists[activeListId] || [];
  const count = names.length;
  const ready = count >= MIN_NAMES;
  const capped = count >= MAX_NAMES;

  entryKicker.textContent = ready
    ? '🟢 Ready for Act 1! Add more if you like, or submit to re-blur'
    : `🔴 Honor System · Need ${MIN_NAMES - count} more to turn green`;
  entryTitle.textContent = `${member.label}’s Secret List`;

  pawMeter.textContent = '';
  for (let i = 0; i < MIN_NAMES; i += 1) {
    pawMeter.appendChild(el('span', i < count ? (ready ? 'paw-dot is-ready' : 'paw-dot is-filled') : 'paw-dot'));
  }

  entryCounter.textContent = ready
    ? `${count} names entered (Green ✓) — add extras anytime or submit to blur!`
    : `${count} of ${MIN_NAMES} minimum names · ${MIN_NAMES - count} more to turn green`;

  nameInput.disabled = capped;
  addNameBtn.disabled = capped;
  nameInputLabel.textContent = capped ? 'Max names reached' : `Enter name #${count + 1}`;
  nameInput.placeholder = capped
    ? `Maximum ${MAX_NAMES} names reached — submit to re-blur!`
    : ready
      ? `Optional bonus name #${count + 1}…`
      : `Type name #${count + 1} of ${MIN_NAMES}…`;

  entryShieldToggle.setAttribute('aria-pressed', String(entryShielded));
  entryShieldToggle.textContent = entryShielded ? '👁 Show my list' : '🙈 Shield my list';
  entryShieldToggle.hidden = count === 0;

  entryList.textContent = '';
  if (!count) {
    entryList.appendChild(el('li', 'entry-empty', `Type ${member.label}’s first girl dog name above and press Add Name.`));
  } else {
    names.forEach((name, idx) => {
      const li = el('li', 'entry-item');
      li.appendChild(el('span', 'slot-num', `${idx + 1}.`));
      if (entryShielded) {
        const hint = createObscuredHint(name, idx);
        const cap = el('span', 'blur-capsule');
        cap.style.width = `${hint.widthCh + 1.4}ch`;
        const glyphs = el('span', 'blur-glyphs', hint.text);
        glyphs.setAttribute('aria-hidden', 'true');
        cap.appendChild(glyphs);
        li.appendChild(cap);
        li.appendChild(el('span', 'sr-only', 'Hidden name'));
      } else {
        li.appendChild(el('span', 'entry-item-text', name));
      }
      const rm = el('button', 'entry-remove', '✕');
      rm.type = 'button';
      rm.setAttribute('aria-label', entryShielded ? `Remove name ${idx + 1}` : `Remove ${name}`);
      rm.addEventListener('click', () => {
        state = removeName(state, activeListId, idx);
        saveState();
        entryError.hidden = true;
        renderEntryModal();
        if (!nameInput.disabled) nameInput.focus();
      });
      li.appendChild(rm);
      entryList.appendChild(li);
    });
  }

  if (ready) {
    lockHideBtn.textContent = `✓ Submit & Blur ${member.label}’s ${count} Names`;
    lockHideBtn.className = 'btn btn-primary btn-wide';
  } else if (count > 0) {
    lockHideBtn.textContent = `✓ Submit & Blur ${member.label}’s List (${count}/${MIN_NAMES})`;
    lockHideBtn.className = 'btn btn-primary btn-wide';
  } else {
    lockHideBtn.textContent = 'Back to All 4 Lists';
    lockHideBtn.className = 'btn btn-secondary btn-wide';
  }
}

function renderVaultCards(prog) {
  vaultView.textContent = '';
  for (const member of LISTS) {
    const names = state.lists[member.id] || [];
    const info = prog.perList[member.id];
    const card = el('article', `member-card is-selectable ${info.complete ? 'is-ready-green' : 'is-needs-red'}`);
    card.dataset.accent = member.accent;
    card.dataset.member = member.id;
    card.dataset.ready = info.complete ? 'green' : 'red';

    // Clicking anywhere on the blurred list card zooms right into that person's list!
    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      handleMemberOpen(member.id);
    });

    const head = el('div', 'member-head');
    const titleWrap = el('div', 'member-title-wrap');
    const dot = el('span', `ready-dot ${info.complete ? 'is-green' : 'is-red'}`);
    dot.setAttribute('aria-hidden', 'true');
    titleWrap.appendChild(dot);
    titleWrap.appendChild(el('h2', 'member-name', member.label));
    head.appendChild(titleWrap);

    const pill = el(
      'span',
      `status-pill ${info.complete ? 'is-green' : 'is-red'}`,
      info.complete ? `${info.count} Ready ✓` : `${info.count}/${MIN_NAMES}`,
    );
    head.appendChild(pill);
    card.appendChild(head);

    // Always show blurred rows on the starting page so all 4 blurred lists are visible & selectable!
    const rowsToShow = Math.max(MIN_NAMES, names.length);
    const list = el('ol', 'blurred-list');
    list.setAttribute('aria-label', `${member.label}’s blurred list (${names.length} entered)`);
    for (let i = 0; i < rowsToShow; i += 1) {
      const li = el('li', 'blurred-row');
      li.appendChild(el('span', 'slot-num', `${i + 1}.`));
      if (i < names.length) {
        const hint = createObscuredHint(names[i], i);
        const cap = el('span', 'blur-capsule');
        cap.style.width = `${hint.widthCh + 1.5}ch`;
        const glyphs = el('span', 'blur-glyphs', hint.text);
        glyphs.setAttribute('aria-hidden', 'true');
        cap.appendChild(glyphs);
        li.appendChild(cap);
        li.appendChild(el('span', 'sr-only', 'Hidden name'));
      } else {
        // Subtle blurred empty placeholder slot hinting where names go
        const emptyBar = el('span', 'empty-slot-bar');
        emptyBar.style.width = `${4.4 + ((i * 7 + member.label.length * 3) % 5) * 0.9}ch`;
        li.appendChild(emptyBar);
        li.appendChild(el('span', 'sr-only', 'Empty slot'));
      }
      list.appendChild(li);
    }
    card.appendChild(list);

    const foot = el('div', 'card-foot');
    const actionBtn = el(
      'button',
      info.complete ? 'btn btn-secondary btn-wide' : 'btn btn-primary btn-wide',
      info.complete
        ? `Add / Edit ${member.label}’s List (${info.count})`
        : info.started
          ? `Add Names (${info.remaining} more for green)`
          : `Click to Add ${member.label}’s Names`,
    );
    actionBtn.type = 'button';
    actionBtn.addEventListener('click', () => handleMemberOpen(member.id));
    foot.appendChild(actionBtn);
    card.appendChild(foot);

    vaultView.appendChild(card);
  }
}

function renderRevealView() {
  const analysis = analyzeOverlaps(state.lists);
  const favSet = new Set(state.favorites);

  overlapStats.textContent = '';
  overlapStats.appendChild(el('span', 'stat-chip is-gold', `${analysis.exact.length} Exact ${analysis.exact.length === 1 ? 'Overlap' : 'Overlaps'}`));
  overlapStats.appendChild(el('span', 'stat-chip', `${analysis.uniqueCount} Unique Names`));

  overlapsBody.textContent = '';
  if (!analysis.exact.length) {
    overlapsBody.appendChild(
      el('p', 'modal-copy', 'No exact overlaps yet! Try Play Couch Show above to explore sneaky nickname & theme links, or tap the heart on favorite names below to build your shortlist.'),
    );
  } else {
    const grid = el('div', 'overlap-list');
    for (const item of analysis.exact) {
      const card = el('div', item.count === LISTS.length ? 'overlap-item is-unanimous' : 'overlap-item');
      const top = el('div', 'overlap-item-top');
      top.appendChild(el('span', 'overlap-name', item.display));

      const right = el('div', 'who-pills');
      const tierText = item.count === LISTS.length
        ? '🏆 All 4!'
        : item.count === 3
          ? '⭐ 3 of 4'
          : '💛 2 of 4';
      right.appendChild(el('span', 'match-tier', tierText));

      const isFav = favSet.has(item.key);
      const fav = el('button', isFav ? 'fav-btn is-fav' : 'fav-btn', isFav ? '♥' : '♡');
      fav.type = 'button';
      fav.setAttribute('aria-label', isFav ? `Remove ${item.display} from shortlist` : `Add ${item.display} to shortlist`);
      fav.addEventListener('click', () => {
        state = toggleFavorite(state, item.key);
        saveState();
        renderRevealView();
      });
      right.appendChild(fav);
      top.appendChild(right);
      card.appendChild(top);

      const who = el('div', 'who-pills');
      for (const id of item.pickedBy) {
        const m = memberById(id);
        const pill = el('span', 'who-pill', m.label);
        pill.dataset.accent = m.accent;
        who.appendChild(pill);
      }
      card.appendChild(who);
      grid.appendChild(card);
    }
    overlapsBody.appendChild(grid);
  }

  if (analysis.closeMatches.length) {
    const box = el('div', 'close-box');
    box.appendChild(el('p', 'close-title', 'Close Sound-Alikes'));
    const chips = el('div', 'close-chips');
    for (const pair of analysis.closeMatches) {
      const namesA = pair.a.pickedBy.map((id) => memberById(id).label).join('/');
      const namesB = pair.b.pickedBy.map((id) => memberById(id).label).join('/');
      chips.appendChild(el('span', 'close-chip', `${pair.a.display} (${namesA}) ↔ ${pair.b.display} (${namesB})`));
    }
    box.appendChild(chips);
    overlapsBody.appendChild(box);
  }

  const favEntries = state.favorites
    .map((k) => analysis.byKey[k])
    .filter(Boolean);
  shortlistCard.hidden = favEntries.length === 0;
  shortlistChips.textContent = '';
  for (const entry of favEntries) {
    const btn = el('button', 'shortlist-pill', `♥ ${entry.display} ✕`);
    btn.type = 'button';
    btn.setAttribute('aria-label', `Remove ${entry.display} from shortlist`);
    btn.addEventListener('click', () => {
      state = toggleFavorite(state, entry.key);
      saveState();
      renderRevealView();
    });
    shortlistChips.appendChild(btn);
  }

  revealedGrid.textContent = '';
  for (const member of LISTS) {
    const names = state.lists[member.id] || [];
    const card = el('article', 'member-card');
    card.dataset.accent = member.accent;

    const head = el('div', 'member-head');
    head.appendChild(el('h2', 'member-name', member.label));
    head.appendChild(el('span', `status-pill ${names.length >= MIN_NAMES ? 'is-green' : 'is-red'}`, `${names.length} names`));
    card.appendChild(head);

    if (!names.length) {
      card.appendChild(el('div', 'empty-card-copy', 'No names entered.'));
    } else {
      const list = el('ol', 'revealed-list');
      names.forEach((name, idx) => {
        const key = normalizeKey(name);
        const match = analysis.byKey[key];
        const isOverlap = match && match.count >= 2;
        const li = el('li', isOverlap ? 'revealed-row is-overlap' : 'revealed-row');
        li.appendChild(el('span', 'slot-num', `${idx + 1}.`));
        li.appendChild(el('span', 'revealed-name', name));
        if (isOverlap) {
          li.appendChild(el('span', 'overlap-badge', match.count === LISTS.length ? 'All 4!' : `${match.count}×`));
        }
        const isFav = favSet.has(key);
        const fav = el('button', isFav ? 'fav-btn is-fav' : 'fav-btn', isFav ? '♥' : '♡');
        fav.type = 'button';
        fav.setAttribute('aria-label', isFav ? `Remove ${name} from shortlist` : `Add ${name} to shortlist`);
        fav.addEventListener('click', () => {
          state = toggleFavorite(state, key);
          saveState();
          renderRevealView();
        });
        li.appendChild(fav);
        list.appendChild(li);
      });
      card.appendChild(list);
    }

    revealedGrid.appendChild(card);
  }
}

function render() {
  const prog = getListProgress(state);
  const pct = Math.min(100, Math.round((prog.listsComplete / LISTS.length) * 100));
  overallFill.style.width = `${Math.max(pct, Math.min(100, Math.round((prog.totalEntered / prog.totalTarget) * 100)))}%`;
  overallText.textContent = prog.allComplete
    ? `All 4 lights GREEN! (${prog.totalEntered} names ready for Act 1)`
    : `${prog.listsComplete} of ${LISTS.length} lists green (${prog.totalEntered} total names entered)`;

  // 4-light Red/Green Couch Readiness Strip right in the header!
  readinessStrip.textContent = '';
  for (const member of LISTS) {
    const info = prog.perList[member.id];
    const chip = el('button', `readiness-pill ${info.complete ? 'is-green' : 'is-red'}`);
    chip.type = 'button';
    chip.title = info.complete
      ? `${member.label} has ${info.count} names (ready!)`
      : `${member.label} has ${info.count}/${MIN_NAMES} names`;
    const dot = el('span', `ready-dot ${info.complete ? 'is-green' : 'is-red'}`);
    dot.setAttribute('aria-hidden', 'true');
    chip.appendChild(dot);
    chip.appendChild(el('span', 'readiness-name', member.label));
    chip.appendChild(el('span', 'readiness-count', info.complete ? `${info.count} ✓` : `${info.count}/${MIN_NAMES}`));
    chip.addEventListener('click', () => {
      if (!state.revealed) handleMemberOpen(member.id);
    });
    readinessStrip.appendChild(chip);
  }

  resetBtn.hidden = prog.totalEntered === 0;

  vaultView.hidden = state.revealed;
  revealView.hidden = !state.revealed;
  statusBanner.hidden = state.revealed;

  if (state.revealed) {
    renderRevealView();
    return;
  }

  // Purge revealed DOM nodes while hidden so no real names linger in the DOM.
  overlapsBody.textContent = '';
  shortlistChips.textContent = '';
  revealedGrid.textContent = '';

  statusBanner.classList.toggle('is-ready', prog.allComplete);
  startShowBtn.hidden = !prog.allComplete;
  revealAllBtn.hidden = !prog.allComplete;
  revealEarlyBtn.hidden = prog.allComplete || prog.listsStarted < 2;
  demoBtn.hidden = prog.totalEntered > 0;

  if (prog.allComplete) {
    bannerMsg.textContent = `All 4 lights are GREEN (${prog.totalEntered} names locked & blurred)! Gather on the couch and start Act 1!`;
  } else if (lastLockedMember) {
    const nextWaiting = LISTS.find((m) => !prog.perList[m.id].complete);
    bannerMsg.textContent = nextWaiting
      ? `${lastLockedMember.label}’s list is re-blurred! Click ${nextWaiting.label}’s card next (still red until 10 names).`
      : `${lastLockedMember.label}’s list is re-blurred!`;
  } else if (prog.totalEntered === 0) {
    bannerMsg.textContent = 'Click Dad, Mom, Boy, or Girl below to zoom in and add 10+ girl dog names. All 4 lights turn green when ready for Act 1!';
  } else {
    const redLists = LISTS.filter((m) => !prog.perList[m.id].complete).map((m) => m.label);
    bannerMsg.textContent = `Still red (under 10 names): ${redLists.join(', ')}. Click any blurred list to add more!`;
  }

  renderVaultCards(prog);
}

// Form & button event handlers
entryForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!activeListId) return;
  const res = addName(state, activeListId, nameInput.value);
  if (!res.ok) {
    entryError.textContent = res.error;
    entryError.hidden = false;
    nameInput.focus();
    return;
  }
  state = res.state;
  saveState();
  entryError.hidden = true;
  nameInput.value = '';
  renderEntryModal();
  if (state.lists[activeListId].length === MIN_NAMES) {
    announce('10 names reached! This list is now green. Add more or submit to re-blur.');
  }
  if (!nameInput.disabled) nameInput.focus();
  else lockHideBtn.focus();
});

nameInput.addEventListener('input', () => {
  if (!entryError.hidden) entryError.hidden = true;
});

entryShieldToggle.addEventListener('click', () => {
  entryShielded = !entryShielded;
  renderEntryModal();
});

lockHideBtn.addEventListener('click', () => closeEntryModal(true));
entryCloseBtn.addEventListener('click', () => closeEntryModal(true));

confirmOkBtn.addEventListener('click', () => {
  const fn = confirmAction;
  closeConfirm();
  if (fn) fn();
});
confirmCancelBtn.addEventListener('click', closeConfirm);
confirmBackdrop.addEventListener('click', (e) => {
  if (e.target === confirmBackdrop) closeConfirm();
});

startShowBtn.addEventListener('click', () => {
  couchShow.start();
});

replayShowFromBoardBtn.addEventListener('click', () => {
  couchShow.start();
});

revealAllBtn.addEventListener('click', () => {
  state = { ...state, revealed: true };
  saveState();
  render();
  announce('All four family lists are now revealed.');
  nav.refresh(true);
});

revealEarlyBtn.addEventListener('click', () => {
  const prog = getListProgress(state);
  openConfirm({
    kicker: 'Start Couch Show Early?',
    title: 'Not all 40 names are in yet',
    copy: `You have ${prog.totalEntered} of ${prog.totalTarget} names entered so far. Start the mystery reveal show now anyway?`,
    okLabel: '🎬 Yes, Start Show!',
    onOk: () => {
      couchShow.start();
    },
  });
});

hideAgainBtn.addEventListener('click', () => {
  state = { ...state, revealed: false };
  saveState();
  render();
  announce('All lists are hidden and blurred again.');
  nav.refresh(true);
});

demoBtn.addEventListener('click', () => {
  state = createDemoState();
  lastLockedMember = null;
  saveState();
  render();
  announce('Sample lists loaded and blurred. Tap Start the Couch Reveal Show!');
  nav.refresh(true);
});

resetBtn.addEventListener('click', () => {
  openConfirm({
    kicker: 'Start Fresh',
    title: 'Clear all four family lists?',
    copy: 'This erases Dad, Mom, Boy, and Girl’s saved dog names on this device so you can start a brand-new round.',
    okLabel: 'Clear All Lists',
    onOk: () => {
      state = createEmptyState();
      lastLockedMember = null;
      saveState();
      render();
      announce('All four lists have been cleared.');
      nav.refresh(true);
    },
  });
});

copyResultsBtn.addEventListener('click', async () => {
  const text = buildShareText(state);
  try {
    await navigator.clipboard.writeText(text);
    copyResultsBtn.textContent = '✓ Copied!';
    setTimeout(() => { copyResultsBtn.textContent = '📋 Copy Results'; }, 2000);
  } catch {
    copyResultsBtn.textContent = 'Copy unavailable';
    setTimeout(() => { copyResultsBtn.textContent = '📋 Copy Results'; }, 2000);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (couchShow.isOpen()) return;
  if (!hostSetupBackdrop.hidden) closeHostSetup();
  else if (!confirmBackdrop.hidden) closeConfirm();
  else if (!entryBackdrop.hidden) closeEntryModal(true);
});

// Controller navigation (shared/gamepad-nav.js)
const nav = createGamepadMenuNav({
  getItems: () => {
    if (!confirmBackdrop.hidden) {
      return Array.from(confirmBackdrop.querySelectorAll('button:not(:disabled)'));
    }
    if (!hostSetupBackdrop.hidden) {
      return Array.from(hostSetupBackdrop.querySelectorAll('button:not([hidden]):not(:disabled)'));
    }
    if (!showBackdrop.hidden) {
      return Array.from(showBackdrop.querySelectorAll('button:not([hidden]):not(:disabled)'));
    }
    if (!entryBackdrop.hidden) {
      return Array.from(entryBackdrop.querySelectorAll('button:not([hidden]):not(:disabled)'));
    }
    return Array.from(document.querySelectorAll('header a, header button:not([hidden]), main button:not([hidden]):not(:disabled)'));
  },
  getInitialItem: (items) => {
    const primary = items.find((node) => node.classList.contains('btn-primary'));
    return primary || items[0] || null;
  },
  onBack: () => {
    if (!confirmBackdrop.hidden) closeConfirm();
    else if (!hostSetupBackdrop.hidden) closeHostSetup();
    else if (!showBackdrop.hidden) couchShow.close();
    else if (!entryBackdrop.hidden) closeEntryModal(true);
  },
  wrapRow: true,
  wrapColumn: true,
});
registerPageCleanup(() => nav.destroy());

render();
