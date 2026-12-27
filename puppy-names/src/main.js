import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { registerPageCleanup } from '../../shared/page-nav.js';
import { applyVersionPills } from '../../shared/version.js';
import {
  MIN_NAMES,
  MAX_NAMES,
  MAX_GUESTS,
  STORAGE_KEY,
  createEmptyState,
  createDemoState,
  getAllMembers,
  addGuest,
  removeGuest,
  setReadyOverride,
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
  loadSavedCustomScript,
  saveCustomScript,
  buildChatHandoffPrompt,
  parseImportedShowScript,
  testGeminiHostKey,
} from './gemini-host.js';
import {
  createPuppyCloud,
  isCloudEligible,
  loadFamilyCloudConfig,
  saveFamilyCloudConfig,
  takeFamilyCloudFromHash,
  buildFamilyCloudLink,
} from './cloud-sync.js';
import { buildVersions, describeDevice, sameNames } from './history.js';
import { describeUpdate } from './activity.js';
import { createVaultSync } from './vault-sync.js';
import { describeListStatus, describeSaveStatus } from './save-status.js';
import { createGoldenMeadow } from './meadow.js';
import { createCouchShow } from './show-ui.js';

applyVersionPills();
takeFamilyCloudFromHash();

// DOM references
const canvas = document.getElementById('puppyCanvas');
const handoffBtn = document.getElementById('handoffBtn');
const handoffBtnLabel = document.getElementById('handoffBtnLabel');
const hostSetupBtn = document.getElementById('hostSetupBtn');
const hostSetupLabel = document.getElementById('hostSetupLabel');
const syncNowBtn = document.getElementById('syncNowBtn');
const historyBtn = document.getElementById('historyBtn');
const motionToggle = document.getElementById('motionToggle');
const motionLabel = document.getElementById('motionLabel');
const resetBtn = document.getElementById('resetBtn');
const readinessStrip = document.getElementById('readinessStrip');
const overallFill = document.getElementById('overallFill');
const overallText = document.getElementById('overallText');
const statusBanner = document.getElementById('statusBanner');
const bannerMsg = document.getElementById('bannerMsg');
const startShowBtn = document.getElementById('startShowBtn');
const openHandoffBannerBtn = document.getElementById('openHandoffBannerBtn');
const addGuestBtn = document.getElementById('addGuestBtn');
const revealAllBtn = document.getElementById('revealAllBtn');
const revealEarlyBtn = document.getElementById('revealEarlyBtn');
const demoBtn = document.getElementById('demoBtn');
const saveStatus = document.getElementById('saveStatus');
const saveStatusTitle = document.getElementById('saveStatusTitle');
const saveStatusDetail = document.getElementById('saveStatusDetail');
const saveStatusBtn = document.getElementById('saveStatusBtn');
const activityBox = document.getElementById('activityBox');
const activityList = document.getElementById('activityList');
const activityCloseBtn = document.getElementById('activityCloseBtn');
const entrySaveNote = document.getElementById('entrySaveNote');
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

// Host setup & Family Cloud modal
const hostSetupBackdrop = document.getElementById('hostSetupBackdrop');
const hostSetupCloseBtn = document.getElementById('hostSetupCloseBtn');
const cloudUrlInput = document.getElementById('cloudUrlInput');
const cloudCodeInput = document.getElementById('cloudCodeInput');
const toggleCodeVisBtn = document.getElementById('toggleCodeVisBtn');
const cloudSyncStatus = document.getElementById('cloudSyncStatus');
const copyFamilyLinkBtn = document.getElementById('copyFamilyLinkBtn');
const geminiKeyInput = document.getElementById('geminiKeyInput');
const toggleKeyVisBtn = document.getElementById('toggleKeyVisBtn');
const hostModelSelect = document.getElementById('hostModelSelect');
const hostVoiceSelect = document.getElementById('hostVoiceSelect');
const hostNarrateCheck = document.getElementById('hostNarrateCheck');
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
const overrideBar = document.getElementById('overrideBar');
const readyOverrideBtn = document.getElementById('readyOverrideBtn');
const lockHideBtn = document.getElementById('lockHideBtn');
const entryHistoryBtn = document.getElementById('entryHistoryBtn');

// Version history modal
const historyBackdrop = document.getElementById('historyBackdrop');
const historyTitle = document.getElementById('historyTitle');
const historyCloseBtn = document.getElementById('historyCloseBtn');
const historyStatus = document.getElementById('historyStatus');
const historyList = document.getElementById('historyList');

// Special Guest modal
const guestBackdrop = document.getElementById('guestBackdrop');
const guestCloseBtn = document.getElementById('guestCloseBtn');
const guestForm = document.getElementById('guestForm');
const guestNameInput = document.getElementById('guestNameInput');
const guestError = document.getElementById('guestError');

// Chat AI Handoff Studio modal
const handoffBackdrop = document.getElementById('handoffBackdrop');
const handoffCloseBtn = document.getElementById('handoffCloseBtn');
const pathwayACopy = document.getElementById('pathwayACopy');
const handoffRunLiveBtn = document.getElementById('handoffRunLiveBtn');
const handoffOpenKeyBtn = document.getElementById('handoffOpenKeyBtn');
const copyPromptBtn = document.getElementById('copyPromptBtn');
const copyPromptStatus = document.getElementById('copyPromptStatus');
const customScriptInput = document.getElementById('customScriptInput');
const clearScriptBtn = document.getElementById('clearScriptBtn');
const scriptParseStatus = document.getElementById('scriptParseStatus');
const launchImportedBtn = document.getElementById('launchImportedBtn');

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

// Birch Family Cloud + Gemini Host config state
let cloudConfig = loadFamilyCloudConfig();
let cloudConnected = false;
let cloudHasGemini = false;
let cloudAuthRequired = false;
let cloudLastError = '';
let syncsInFlight = 0;
let hostApiKey = loadSavedGeminiKey();
let hostSettings = loadHostSettings();
let customScriptRaw = loadSavedCustomScript();
let parsedCustomPlan = null;

const puppyCloud = createPuppyCloud({ getConfig: () => cloudConfig });
const canUseCloud = () => !isDemoQuery && Boolean(cloudConfig.url) && isCloudEligible();
const hasAnyGemini = () => Boolean(cloudHasGemini || hostApiKey);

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

function modelDisplayName(modelId) {
  const m = HOST_MODELS.find((x) => x.id === modelId);
  if (!m) return modelId || 'Gemini 4 Carbon';
  return m.label.split(' (')[0];
}

function syncHostBadge() {
  // Only a settings button: whether names are saved is reported by renderSaveStatus().
  hostSetupLabel.textContent = cloudAuthRequired ? 'Unlock Sync' : 'Cloud & AI Settings';
  syncNowBtn.hidden = !canUseCloud();
}

function updateCloudStatusEl() {
  if (!cloudConfig.url) {
    cloudSyncStatus.hidden = true;
    return;
  }
  cloudSyncStatus.hidden = false;
  if (cloudConnected) {
    cloudSyncStatus.className = 'setup-status is-ok';
    cloudSyncStatus.textContent = cloudHasGemini
      ? '✓ Synced across devices · Server-side Gemini API key active (no browser key needed!)'
      : '✓ Synced across devices! Add GEMINI_API_KEY in Apps Script Properties to enable server-side Gemini.';
  } else if (cloudAuthRequired) {
    cloudSyncStatus.className = 'setup-status is-err';
    cloudSyncStatus.textContent = '🔒 Enter your Family Passcode above to unlock cross-device sync.';
  } else if (cloudLastError) {
    cloudSyncStatus.className = 'setup-status is-err';
    cloudSyncStatus.textContent = `✗ ${cloudLastError}`;
  } else {
    cloudSyncStatus.className = 'setup-status';
    cloudSyncStatus.textContent = 'Ready to sync — click Save & Sync Now.';
  }
}

// Saves this device's changes and picks up everyone else's (see vault-sync.js).
async function syncWithCloud({ silent = false } = {}) {
  if (!canUseCloud()) return false;
  if (!silent) syncNowBtn.disabled = true;
  syncsInFlight += 1;
  renderSaveStatus();
  try {
    const res = await vaultSync.sync();
    cloudConnected = Boolean(res.ok);
    cloudAuthRequired = Boolean(res.authRequired);
    cloudLastError = res.ok ? '' : res.error || 'Sync failed.';
    cloudHasGemini = Boolean(res.ok && res.hasGeminiKey);
    syncHostBadge();
    updateCloudStatusEl();
    if (res.ok) render();
    return cloudConnected;
  } finally {
    syncsInFlight -= 1;
    syncNowBtn.disabled = false;
    renderSaveStatus();
  }
}

const SAVE_ACTION_TEXT = { passcode: 'Enter passcode', retry: 'Try again', save: 'Save now' };

function currentSaveStatus() {
  const { confirmedAt, unsaved, otherUnsaved } = vaultSync.savedState();
  const status = describeSaveStatus({
    mode: isDemoQuery ? 'demo' : canUseCloud() ? 'cloud' : 'device',
    unsaved,
    otherUnsaved,
    busy: syncsInFlight > 0,
    authRequired: cloudAuthRequired,
    failed: Boolean(cloudLastError),
    confirmedAt,
    time: confirmedAt ? new Date(confirmedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '',
  });
  return { status, unsaved, confirmed: confirmedAt > 0 };
}

function renderSaveStatus() {
  const { status, unsaved, confirmed } = currentSaveStatus();
  saveStatus.dataset.tone = status.tone;
  if (saveStatusTitle.textContent !== status.title) saveStatusTitle.textContent = status.title; // announced once, not every check
  saveStatusDetail.textContent = status.detail;
  saveStatusBtn.hidden = !status.action;
  saveStatusBtn.dataset.action = status.action || '';
  saveStatusBtn.textContent = SAVE_ACTION_TEXT[status.action] || '';

  for (const line of vaultView.querySelectorAll('.card-save')) {
    const id = line.dataset.list;
    const info = describeListStatus(status, unsaved[id] || 0, (state.lists[id] || []).length, confirmed);
    line.hidden = !info;
    line.dataset.tone = info?.tone || '';
    line.textContent = info?.text || '';
  }

  const waiting = activeListId ? unsaved[activeListId] || 0 : 0;
  entrySaveNote.hidden = !waiting || status.tone === 'muted';
  entrySaveNote.textContent = `${waiting} ${waiting === 1 ? 'change' : 'changes'} not saved yet. Tap Submit to save to Family Cloud.`;
}

saveStatusBtn.addEventListener('click', () => {
  if (saveStatusBtn.dataset.action === 'passcode') openHostSetup();
  else syncWithCloud({ silent: false });
});

// Syncs a list edit; when the cloud can't be reached, logs the edit here so History still has it.
async function syncListChange(listId, before, kind = 'saved') {
  const member = getAllMembers(state).find((m) => m.id === listId);
  const after = [...(state.lists[listId] || [])];
  if (kind !== 'saved') vaultSync.tag(listId, kind);
  const synced = await syncWithCloud({ silent: true });
  if (!synced && member && !sameNames(before, after)) vaultSync.record({ member, before, after, kind });
  if (synced && vaultSync.needsRecheck()) scheduleRecheck();
}

// Looks again shortly after a save, in case someone saved the same list at the same moment.
let recheckTimer = null;
function scheduleRecheck() {
  clearTimeout(recheckTimer);
  recheckTimer = window.setTimeout(autoSync, 5000);
}

function autoSync() {
  if (!document.hidden && !activeListId && !couchShow.isOpen()) syncWithCloud({ silent: true });
}

// ---- Notes about other devices' changes (counts only, so nothing is spoiled)
const MAX_ACTIVITY = 4;
let activityNotes = [];

function addActivity(updates) {
  const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  activityNotes = [...updates.map((u) => ({ text: describeUpdate(u, deviceName), time })), ...activityNotes].slice(0, MAX_ACTIVITY);
  renderActivity();
}

function renderActivity() {
  const refocus = activityBox.contains(document.activeElement);
  activityBox.hidden = !activityNotes.length;
  activityList.textContent = '';
  for (const note of activityNotes) {
    const li = el('li', '', note.text);
    li.appendChild(el('span', 'activity-time', ` ${note.time}`));
    activityList.appendChild(li);
  }
  if (refocus && activityBox.hidden) historyBtn.focus();
  nav.refresh();
}

activityCloseBtn.addEventListener('click', () => {
  activityNotes = [];
  renderActivity();
});

// State management
let hadSavedState = false;
let state = loadState();
let activeListId = null;
let entryStartNames = [];
let historyListId = null;
let historyOpenRows = new Set();
let historyEntries = [];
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
      if (decoded) {
        hadSavedState = true;
        return decoded;
      }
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

const deviceName = describeDevice({
  userAgent: navigator.userAgent,
  touchPoints: navigator.maxTouchPoints,
  standalone: Boolean(navigator.standalone) || window.matchMedia('(display-mode: standalone)').matches,
});

const vaultSync = createVaultSync({
  cloud: puppyCloud,
  getState: () => state,
  setState: (next) => {
    state = next;
    saveState();
    if (activeListId && !(activeListId in state.lists)) closeEntryModal();
    else if (activeListId) renderEntryModal();
  },
  storage: isDemoQuery ? null : safeStorage(),
  isExisting: hadSavedState,
  device: deviceName,
  onRemoteChange: addActivity,
});

function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}

function announce(msg) {
  if (liveAnnounce) liveAnnounce.textContent = msg;
}

function memberById(id) {
  const all = getAllMembers(state);
  return all.find((m) => m.id === id) || all[0];
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function refreshParsedCustomScript() {
  if (!customScriptRaw.trim()) {
    parsedCustomPlan = null;
    handoffBtnLabel.textContent = 'Chat AI Studio';
    return null;
  }
  const res = parseImportedShowScript(customScriptRaw, state.lists);
  parsedCustomPlan = res.ok ? res.plan : null;
  handoffBtnLabel.textContent = parsedCustomPlan ? 'Chat Script Ready ✓' : 'Chat AI Studio';
  return res;
}

syncHostBadge();
refreshParsedCustomScript();

// 3-Act Couch Reveal Show controller
let meadowWasPaused = false;
const couchShow = createCouchShow({
  backdrop: showBackdrop,
  getLists: () => state.lists,
  getHostConfig: () => ({
    apiKey: hostApiKey,
    cloudClient: cloudConnected ? puppyCloud : null,
    cloudHasGemini: cloudConnected && cloudHasGemini,
    model: hostSettings.model,
    voice: hostSettings.voice,
    narrate: hostSettings.narrate,
    music: hostSettings.music,
  }),
  onNarrateChange: (narrate) => {
    hostSettings = { ...hostSettings, narrate };
    saveHostSettings(hostSettings);
  },
  onEnterShow: () => {
    meadowWasPaused = meadow.isPaused();
    meadow.setPaused(true); // hidden behind the show, so don't spend frames on it
  },
  onExitToVault: () => {
    meadow.setPaused(meadowWasPaused);
    render();
  },
  onOpenFullBoard: () => {
    state = { ...state, revealed: true };
    saveState();
    syncWithCloud({ silent: true });
    render();
    announce('All lists are now revealed.');
    nav.refresh(true);
  },
  onRefreshNav: () => nav.refresh(true),
});
registerPageCleanup(() => couchShow.destroy());

// ---- Birch Family Cloud & Gemini Host Setup modal
function openHostSetup() {
  cloudUrlInput.value = cloudConfig.url || '';
  cloudCodeInput.value = cloudConfig.passcode || '';
  cloudCodeInput.type = 'password';
  toggleCodeVisBtn.textContent = 'Show';
  geminiKeyInput.value = hostApiKey;
  geminiKeyInput.type = 'password';
  toggleKeyVisBtn.textContent = 'Show';
  hostModelSelect.value = hostSettings.model;
  hostVoiceSelect.value = hostSettings.voice;
  hostNarrateCheck.checked = hostSettings.narrate !== false;
  hostMusicCheck.checked = hostSettings.music !== false;
  hostTestStatus.hidden = true;
  hostTestStatus.textContent = '';
  updateCloudStatusEl();
  hostSetupBackdrop.hidden = false;
  nav.refresh(true);
}

function closeHostSetup() {
  hostSetupBackdrop.hidden = true;
  nav.refresh(true);
}

hostSetupBtn.addEventListener('click', openHostSetup);
syncNowBtn.addEventListener('click', () => { syncWithCloud({ silent: false }); });
hostSetupCloseBtn.addEventListener('click', closeHostSetup);
hostSetupBackdrop.addEventListener('click', (e) => {
  if (e.target === hostSetupBackdrop) closeHostSetup();
});

toggleCodeVisBtn.addEventListener('click', () => {
  const show = cloudCodeInput.type === 'password';
  cloudCodeInput.type = show ? 'text' : 'password';
  toggleCodeVisBtn.textContent = show ? 'Hide' : 'Show';
});

toggleKeyVisBtn.addEventListener('click', () => {
  const show = geminiKeyInput.type === 'password';
  geminiKeyInput.type = show ? 'text' : 'password';
  toggleKeyVisBtn.textContent = show ? 'Hide' : 'Show';
});

copyFamilyLinkBtn.addEventListener('click', async () => {
  const link = buildFamilyCloudLink({
    origin: location.origin,
    pathname: location.pathname,
    passcode: cloudCodeInput.value.trim(),
    url: cloudUrlInput.value.trim(),
  });
  try {
    await navigator.clipboard.writeText(link);
    copyFamilyLinkBtn.textContent = '✓ Family Link Copied!';
    setTimeout(() => { copyFamilyLinkBtn.textContent = '🔗 Copy 1-Tap Device Link'; }, 2200);
  } catch {
    copyFamilyLinkBtn.textContent = 'Copy unavailable';
    setTimeout(() => { copyFamilyLinkBtn.textContent = '🔗 Copy 1-Tap Device Link'; }, 2200);
  }
});

hostTestBtn.addEventListener('click', async () => {
  const url = cloudUrlInput.value.trim();
  const passcode = cloudCodeInput.value.trim();
  const key = geminiKeyInput.value.trim();
  const model = hostModelSelect.value;
  hostTestStatus.hidden = false;
  hostTestStatus.className = 'setup-status';
  hostTestStatus.textContent = `Testing ${modelDisplayName(model)}…`;
  hostTestBtn.disabled = true;
  try {
    let res;
    if (url) {
      const tempCloud = createPuppyCloud({ getConfig: () => ({ url, passcode }) });
      res = await tempCloud.testGemini({ model });
    } else {
      res = await testGeminiHostKey({ apiKey: key, model });
    }
    hostTestStatus.className = res.ok ? 'setup-status is-ok' : 'setup-status is-err';
    hostTestStatus.textContent = res.ok
      ? `✓ Connected (${res.model}): "${res.reply}"`
      : `✗ ${res.error}`;
  } finally {
    hostTestBtn.disabled = false;
  }
});

hostSaveBtn.addEventListener('click', async () => {
  const previousUrl = cloudConfig.url;
  cloudConfig = {
    url: cloudUrlInput.value.trim(),
    passcode: cloudCodeInput.value.trim(),
  };
  saveFamilyCloudConfig(cloudConfig);
  // A different backend has never seen this device's names, so treat them all as new to it.
  if (previousUrl && cloudConfig.url && cloudConfig.url !== previousUrl) vaultSync.markSynced(createEmptyState());
  hostApiKey = geminiKeyInput.value.trim();
  hostSettings = {
    model: hostModelSelect.value,
    voice: hostVoiceSelect.value,
    narrate: hostNarrateCheck.checked,
    music: hostMusicCheck.checked,
  };
  saveGeminiKey(hostApiKey);
  saveHostSettings(hostSettings);
  if (cloudConfig.url && !isDemoQuery) {
    cloudConnected = false;
    await syncWithCloud({ silent: false });
    if (cloudAuthRequired) return;
  } else {
    cloudConnected = false;
    cloudHasGemini = false;
    cloudAuthRequired = false;
  }
  syncHostBadge();
  closeHostSetup();
  render();
  announce('Birch Family Cloud & Host settings saved.');
});

// ---- Chat AI Show Studio modal (Pathway A & Pathway B side by side!)
function syncHandoffModalState() {
  const prog = getListProgress(state);
  const modelLabel = modelDisplayName(hostSettings.model);
  pathwayACopy.textContent = cloudHasGemini
    ? `Birch Family Cloud active! Runs live with server-side ${modelLabel} + Gemini TTS voice (no browser key needed!).`
    : hostApiKey
      ? `Browser API key connected! Runs live right now using ${modelLabel} + expressive Gemini TTS voice.`
      : `Connect Birch Family Cloud (or add a Gemini key) for live ${modelLabel} + Gemini TTS, or run immediately with the built-in detective.`;
  handoffRunLiveBtn.textContent = hasAnyGemini()
    ? `🎬 Run Live ${modelLabel}`
    : '🎬 Run Built-in Detective Show';
  handoffRunLiveBtn.disabled = prog.totalEntered < 2;

  copyPromptBtn.disabled = prog.totalEntered < 1;
  clearScriptBtn.hidden = !customScriptInput.value.trim();

  if (!customScriptInput.value.trim()) {
    scriptParseStatus.hidden = true;
    launchImportedBtn.disabled = true;
    return;
  }

  const res = refreshParsedCustomScript();
  scriptParseStatus.hidden = false;
  if (res?.ok) {
    scriptParseStatus.className = 'setup-status is-ok';
    scriptParseStatus.textContent = `✓ Script verified! ${res.connectionCount} connection webs & spoiler-free Act 1 clues ready.`;
    launchImportedBtn.disabled = false;
  } else {
    scriptParseStatus.className = 'setup-status is-err';
    scriptParseStatus.textContent = `✗ ${res?.error || 'Invalid script JSON.'}`;
    launchImportedBtn.disabled = true;
  }
}

function openHandoffModal() {
  customScriptInput.value = customScriptRaw;
  copyPromptStatus.textContent = '';
  handoffBackdrop.hidden = false;
  syncHandoffModalState();
  nav.refresh(true);
}

function closeHandoffModal() {
  handoffBackdrop.hidden = true;
  render();
  nav.refresh(true);
}

handoffBtn.addEventListener('click', openHandoffModal);
openHandoffBannerBtn.addEventListener('click', openHandoffModal);
handoffCloseBtn.addEventListener('click', closeHandoffModal);
handoffBackdrop.addEventListener('click', (e) => {
  if (e.target === handoffBackdrop) closeHandoffModal();
});

handoffRunLiveBtn.addEventListener('click', () => {
  closeHandoffModal();
  couchShow.start();
});

handoffOpenKeyBtn.addEventListener('click', () => {
  closeHandoffModal();
  openHostSetup();
});

copyPromptBtn.addEventListener('click', async () => {
  const promptText = buildChatHandoffPrompt(state.lists);
  try {
    await navigator.clipboard.writeText(promptText);
    copyPromptStatus.textContent = '✓ Anonymous prompt copied! Paste straight into chat.';
  } catch {
    // Fallback if clipboard API unavailable: copy via temporary textarea
    const ta = document.createElement('textarea');
    ta.value = promptText;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      copyPromptStatus.textContent = '✓ Anonymous prompt copied! Paste straight into chat.';
    } catch {
      copyPromptStatus.textContent = 'Clipboard blocked—try HTTPS or desktop browser.';
    }
    document.body.removeChild(ta);
  }
});

customScriptInput.addEventListener('input', () => {
  customScriptRaw = customScriptInput.value;
  saveCustomScript(customScriptRaw);
  syncHandoffModalState();
});

clearScriptBtn.addEventListener('click', () => {
  customScriptRaw = '';
  customScriptInput.value = '';
  saveCustomScript('');
  parsedCustomPlan = null;
  syncHandoffModalState();
});

launchImportedBtn.addEventListener('click', () => {
  const res = refreshParsedCustomScript();
  if (!res?.ok || !res.plan) {
    syncHandoffModalState();
    return;
  }
  closeHandoffModal();
  couchShow.start({ customPlan: res.plan });
});

// ---- Special Guest modal
function openGuestModal() {
  guestNameInput.value = '';
  guestError.hidden = true;
  guestError.textContent = '';
  guestBackdrop.hidden = false;
  setTimeout(() => guestNameInput.focus(), 30);
  nav.refresh(true);
}

function closeGuestModal() {
  guestBackdrop.hidden = true;
  nav.refresh(true);
}

addGuestBtn.addEventListener('click', openGuestModal);
guestCloseBtn.addEventListener('click', closeGuestModal);
guestBackdrop.addEventListener('click', (e) => {
  if (e.target === guestBackdrop) closeGuestModal();
});

guestForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const res = addGuest(state, guestNameInput.value);
  if (!res.ok) {
    guestError.textContent = res.error;
    guestError.hidden = false;
    guestNameInput.focus();
    return;
  }
  state = res.state;
  saveState();
  syncWithCloud({ silent: true });
  closeGuestModal();
  render();
  announce(`Added special guest list for ${res.guest.label}.`);
});

guestNameInput.addEventListener('input', () => {
  if (!guestError.hidden) guestError.hidden = true;
});

function promptRemoveGuest(guest) {
  const count = (state.lists[guest.id] || []).length;
  if (count === 0) {
    state = removeGuest(state, guest.id);
    saveState();
    syncWithCloud({ silent: true });
    render();
    announce(`Removed special guest ${guest.label}.`);
    return;
  }
  openConfirm({
    kicker: 'Remove Special Guest',
    title: `Remove ${guest.label}’s list?`,
    copy: `${guest.label} has ${count} ${count === 1 ? 'name' : 'names'} saved. You can bring the list back from History.`,
    okLabel: `Remove ${guest.label}`,
    onOk: () => {
      const before = state.lists[guest.id] || [];
      state = removeGuest(state, guest.id);
      saveState();
      syncWithCloud({ silent: true }).then((synced) => {
        if (!synced) vaultSync.record({ member: guest, before, after: [], kind: 'removed' });
      });
      render();
      announce(`Removed special guest ${guest.label}.`);
    },
  });
}

// ---- Private Entry modal (Honor system: click any blurred list to zoom right in!)
function openEntryModal(listId) {
  if (closeZoomTimer !== null) {
    clearTimeout(closeZoomTimer);
    closeZoomTimer = null;
  }
  activeListId = listId;
  entryStartNames = [...(state.lists[listId] || [])];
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
  const closedListId = activeListId;
  const member = memberById(closedListId);
  const prog = getListProgress(state);
  const info = prog.perList[closedListId];
  activeListId = null;
  entryShielded = false;
  nameInput.value = '';
  // Purge real names from entry DOM immediately before zooming back out!
  entryList.textContent = '';
  if (submitted && info && info.count > 0) {
    lastLockedMember = { label: member.label, count: info.count, ready: info.complete };
    announce(`${member.label}'s list is re-blurred.`);
  }
  syncListChange(closedListId, entryStartNames);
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
  renderSaveStatus();
  const member = memberById(activeListId);
  const names = state.lists[activeListId] || [];
  const count = names.length;
  const overridden = count >= 1 && count < MIN_NAMES && Boolean(state.readyOverrides?.[activeListId]);
  const ready = count >= MIN_NAMES || overridden;
  const capped = count >= MAX_NAMES;

  entryKicker.textContent = ready
    ? (overridden ? '🟢 Marked Ready Early! Add more anytime or submit to re-blur' : '🟢 Ready for Act 1! Add extras if you like, or submit to re-blur')
    : `🔴 Honor System · Need ${MIN_NAMES - count} more (or call ready early below)`;
  entryTitle.textContent = `${member.label}’s Secret List`;

  pawMeter.textContent = '';
  for (let i = 0; i < MIN_NAMES; i += 1) {
    const filled = i < count;
    pawMeter.appendChild(el('span', ready && (filled || overridden) ? 'paw-dot is-ready' : filled ? 'paw-dot is-filled' : 'paw-dot'));
  }

  entryCounter.textContent = ready
    ? (overridden
      ? `${count} ${count === 1 ? 'name' : 'names'} · Marked Ready Early (Green ✓)`
      : `${count} names entered (Green ✓) — add extras anytime or submit to blur!`)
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

  // Per-list Ready Early override button (shown when 1..9 names entered)
  const showOverride = count >= 1 && count < MIN_NAMES;
  overrideBar.hidden = !showOverride;
  if (showOverride) {
    readyOverrideBtn.setAttribute('aria-pressed', String(overridden));
    readyOverrideBtn.classList.toggle('is-active', overridden);
    readyOverrideBtn.textContent = overridden
      ? `🟢 Marked Ready Early with ${count} ${count === 1 ? 'name' : 'names'} ✓ (Click to undo)`
      : `🟢 Call My List Ready Early (${count} ${count === 1 ? 'name' : 'names'})`;
  }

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
    lockHideBtn.textContent = `✓ Submit & Blur ${member.label}’s ${count} ${count === 1 ? 'Name' : 'Names'}`;
    lockHideBtn.className = 'btn btn-primary btn-wide';
  } else if (count > 0) {
    lockHideBtn.textContent = `✓ Submit & Blur ${member.label}’s List (${count}/${MIN_NAMES})`;
    lockHideBtn.className = 'btn btn-primary btn-wide';
  } else {
    lockHideBtn.textContent = 'Back to All Lists';
    lockHideBtn.className = 'btn btn-secondary btn-wide';
  }
}

// ---- Version history modal
const HISTORY_KIND_TEXT = {
  saved: 'Saved',
  restored: 'Restored from history',
  cleared: 'Cleared with Reset',
  removed: 'Guest list removed',
  before: 'Before that change',
  device: 'This device’s names before they were combined',
  rechecked: 'Combined after two devices saved at once',
  replaced: 'Kept from this device before an update',
};

async function openHistory(listId = null) {
  historyListId = listId;
  // Names stay hidden until asked for, so opening History never spoils someone's list.
  historyOpenRows = new Set();
  historyEntries = vaultSync.localEntries();
  historyTitle.textContent = listId ? `${memberById(listId).label}’s List History` : 'List History';
  historyStatus.textContent = canUseCloud() ? 'Loading history from every device…' : 'Showing changes made on this device.';
  historyBackdrop.hidden = false;
  renderHistory();
  nav.refresh(true);
  if (!canUseCloud()) return;
  const res = await vaultSync.loadHistory();
  if (historyBackdrop.hidden || historyListId !== listId) return;
  historyEntries = res.entries;
  historyStatus.textContent = res.ok
    ? 'Changes from every synced device, newest first.'
    : 'Couldn’t reach Family Cloud, so this only shows changes made on this device.';
  renderHistory();
  nav.refresh(true);
}

function closeHistory() {
  historyBackdrop.hidden = true;
  historyListId = null;
  historyEntries = [];
  historyList.textContent = ''; // purge real names from the DOM
  nav.refresh(true);
}

function renderHistory() {
  historyList.textContent = '';
  const versions = buildVersions(historyEntries, historyListId);
  if (!versions.length) {
    historyList.appendChild(el('li', 'entry-empty', 'No changes recorded yet. Every change from now on will show up here.'));
    return;
  }
  for (const v of versions) {
    const count = `${v.names.length} ${v.names.length === 1 ? 'name' : 'names'}`;
    const when = new Date(v.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const isCurrent = v.names.length > 0 && sameNames(state.lists[v.listId] || [], v.names);
    const li = el('li', 'history-item');
    const head = el('div', 'history-head');
    head.appendChild(el('strong', '', `${v.label} · ${count}`));
    if (isCurrent) head.appendChild(el('span', 'status-pill is-green', 'Current'));
    li.appendChild(head);
    li.appendChild(el('p', 'history-meta', `${HISTORY_KIND_TEXT[v.kind] || 'Changed'} · ${when}${v.device ? ` · ${v.device}` : ''}`));

    if (v.names.length) {
      const open = historyOpenRows.has(v.key);
      if (open) li.appendChild(el('p', 'history-names', v.names.join(', ')));
      const actions = el('div', 'history-actions');
      const show = el('button', 'btn btn-ghost', open ? 'Hide names' : 'Show names');
      show.type = 'button';
      show.setAttribute('aria-expanded', String(open));
      show.addEventListener('click', () => {
        if (open) historyOpenRows.delete(v.key);
        else historyOpenRows.add(v.key);
        renderHistory();
        nav.refresh(true);
      });
      actions.appendChild(show);
      if (!isCurrent) {
        const restore = el('button', 'btn btn-secondary', 'Restore');
        restore.type = 'button';
        restore.setAttribute('aria-label', `Restore ${v.label}’s ${count} from ${when}`);
        restore.addEventListener('click', () => promptRestore(v, count, when));
        actions.appendChild(restore);
      }
      li.appendChild(actions);
    }
    historyList.appendChild(li);
  }
}

function promptRestore(version, count, when) {
  const current = (state.lists[version.listId] || []).length;
  openConfirm({
    kicker: 'Restore from History',
    title: `Restore ${version.label}’s ${count}?`,
    copy: `${version.label}’s list will go back to the ${count} from ${when}. ${current ? `The ${current} there now will stay in History, so you can undo this.` : ''}`.trim(),
    okLabel: 'Restore',
    onOk: () => restoreVersion(version),
  });
}

function restoreVersion({ listId, label, guest, names }) {
  const before = [...(state.lists[listId] || [])];
  let guests = state.guests;
  if (guest && !guests.some((g) => g.id === listId)) {
    if (guests.length >= MAX_GUESTS) {
      historyStatus.textContent = `Remove a guest list first; you can have up to ${MAX_GUESTS}.`;
      return;
    }
    guests = [...guests, guest];
  }
  state = { ...state, guests, lists: { ...state.lists, [listId]: [...names] } };
  saveState();
  closeHistory();
  if (activeListId === listId) {
    entryStartNames = [...names];
    renderEntryModal();
  }
  render();
  announce(`${label}’s list was restored.`);
  syncListChange(listId, before, 'restored');
}

historyBtn.addEventListener('click', () => openHistory());
entryHistoryBtn.addEventListener('click', () => { if (activeListId) openHistory(activeListId); });
historyCloseBtn.addEventListener('click', closeHistory);
historyBackdrop.addEventListener('click', (e) => {
  if (e.target === historyBackdrop) closeHistory();
});

function renderVaultCards(prog) {
  vaultView.textContent = '';
  for (const member of prog.members) {
    const names = state.lists[member.id] || [];
    const info = prog.perList[member.id];
    const card = el('article', `member-card is-selectable ${info.complete ? 'is-ready-green' : 'is-needs-red'}`);
    card.dataset.accent = member.accent;
    card.dataset.member = member.id;
    card.dataset.ready = info.complete ? 'green' : 'red';
    if (member.isGuest) card.dataset.guest = 'true';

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
    if (member.isGuest) {
      titleWrap.appendChild(el('span', 'guest-badge', 'Guest'));
    }
    head.appendChild(titleWrap);

    const headRight = el('div', 'member-head-right');
    const pill = el(
      'span',
      `status-pill ${info.complete ? 'is-green' : 'is-red'}`,
      info.complete ? `${info.count} Ready ✓` : `${info.count}/${MIN_NAMES}`,
    );
    headRight.appendChild(pill);

    if (member.isGuest) {
      const rmGuest = el('button', 'guest-remove-btn', '✕');
      rmGuest.type = 'button';
      rmGuest.title = `Remove ${member.label}’s guest list`;
      rmGuest.setAttribute('aria-label', `Remove special guest ${member.label}`);
      rmGuest.addEventListener('click', (e) => {
        e.stopPropagation();
        promptRemoveGuest(member);
      });
      headRight.appendChild(rmGuest);
    }

    head.appendChild(headRight);
    card.appendChild(head);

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
    const saveLine = el('p', 'card-save');
    saveLine.dataset.list = member.id;
    foot.appendChild(saveLine);
    card.appendChild(foot);

    vaultView.appendChild(card);
  }
}

function renderRevealView() {
  const members = getAllMembers(state);
  const analysis = analyzeOverlaps(state);
  const favSet = new Set(state.favorites);
  const totalLists = analysis.totalLists;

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
      const unanimous = item.count >= totalLists && totalLists >= 2;
      const card = el('div', unanimous ? 'overlap-item is-unanimous' : 'overlap-item');
      const top = el('div', 'overlap-item-top');
      top.appendChild(el('span', 'overlap-name', item.display));

      const right = el('div', 'who-pills');
      const tierText = unanimous
        ? `🏆 All ${totalLists}!`
        : item.count >= 3
          ? `⭐ ${item.count} of ${totalLists}`
          : `💛 ${item.count} of ${totalLists}`;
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
  for (const member of members) {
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
          li.appendChild(el('span', 'overlap-badge', match.count >= totalLists ? `All ${totalLists}!` : `${match.count}×`));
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
  const totalLists = prog.members.length;
  const pct = Math.min(100, Math.round((prog.listsComplete / Math.max(1, totalLists)) * 100));
  overallFill.style.width = `${Math.max(pct, Math.min(100, Math.round((prog.totalEntered / Math.max(1, prog.totalTarget)) * 100)))}%`;
  overallText.textContent = prog.allComplete
    ? `All ${totalLists} lights GREEN! (${prog.totalEntered} names ready for Act 1)`
    : `${prog.listsComplete} of ${totalLists} lists green (${prog.totalEntered} total names entered)`;

  // Red/Green Couch Readiness Strip right in the header!
  readinessStrip.textContent = '';
  for (const member of prog.members) {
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

  // Inline "+ Guest" pill right in the readiness strip when under cap
  if (!state.revealed && (state.guests || []).length < MAX_GUESTS) {
    const addPill = el('button', 'readiness-pill is-add-guest', '+ Special Guest');
    addPill.type = 'button';
    addPill.addEventListener('click', openGuestModal);
    readinessStrip.appendChild(addPill);
  }

  resetBtn.hidden = prog.totalEntered === 0 && (state.guests || []).length === 0;
  addGuestBtn.hidden = (state.guests || []).length >= MAX_GUESTS;

  vaultView.hidden = state.revealed;
  revealView.hidden = !state.revealed;
  statusBanner.hidden = state.revealed;

  if (state.revealed) {
    renderRevealView();
    renderSaveStatus();
    return;
  }

  overlapsBody.textContent = '';
  shortlistChips.textContent = '';
  revealedGrid.textContent = '';

  const modelLabel = modelDisplayName(hostSettings.model);
  refreshParsedCustomScript();

  statusBanner.classList.toggle('is-ready', prog.allComplete);
  startShowBtn.hidden = !prog.allComplete;
  startShowBtn.textContent = parsedCustomPlan
    ? '✨ Play Imported Chat Script!'
    : hasAnyGemini()
      ? `🎬 Start Show (${modelDisplayName(hostSettings.model)})`
      : '🎬 Start Couch Reveal Show!';
  openHandoffBannerBtn.hidden = !prog.allComplete;
  openHandoffBannerBtn.textContent = parsedCustomPlan
    ? '🔄 Switch AI Pathway / Script'
    : '📋 Copy Prompt / Chat AI Studio';
  revealAllBtn.hidden = !prog.allComplete;
  revealEarlyBtn.hidden = prog.allComplete || prog.listsStarted < 2;
  demoBtn.hidden = prog.totalEntered > 0;

  if (prog.allComplete) {
    bannerMsg.textContent = parsedCustomPlan
      ? `All ${totalLists} lights GREEN (${prog.totalEntered} names) & your custom Chat AI script is loaded! Ready for Act 1!`
      : `All ${totalLists} lights are GREEN (${prog.totalEntered} names blurred)! Run live ${modelLabel} or copy the anonymous prompt to Chat AI!`;
  } else if (lastLockedMember) {
    const nextWaiting = prog.members.find((m) => !prog.perList[m.id].complete);
    bannerMsg.textContent = nextWaiting
      ? `${lastLockedMember.label}’s list is re-blurred! Click ${nextWaiting.label}’s card next (still red until 10 names or ready override).`
      : `${lastLockedMember.label}’s list is re-blurred!`;
  } else if (prog.totalEntered === 0) {
    bannerMsg.textContent = 'Click any blurred list below to zoom in and add 10+ girl dog names—or add a Special Guest! All lights turn green when ready for Act 1.';
  } else {
    const redLists = prog.members.filter((m) => !prog.perList[m.id].complete).map((m) => m.label);
    bannerMsg.textContent = `Still red: ${redLists.join(', ')}. Click any blurred list to add more (or call ready early)!`;
  }

  renderVaultCards(prog);
  renderSaveStatus();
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

readyOverrideBtn.addEventListener('click', () => {
  if (!activeListId) return;
  const currentlyOverridden = Boolean(state.readyOverrides?.[activeListId]);
  const res = setReadyOverride(state, activeListId, !currentlyOverridden);
  if (!res.ok) {
    entryError.textContent = res.error;
    entryError.hidden = false;
    return;
  }
  state = res.state;
  saveState();
  renderEntryModal();
  announce(!currentlyOverridden ? 'List marked ready early.' : 'Ready early override removed.');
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
  if (parsedCustomPlan) {
    couchShow.start({ customPlan: parsedCustomPlan });
  } else {
    couchShow.start();
  }
});

replayShowFromBoardBtn.addEventListener('click', () => {
  if (parsedCustomPlan) {
    couchShow.start({ customPlan: parsedCustomPlan });
  } else {
    couchShow.start();
  }
});

revealAllBtn.addEventListener('click', () => {
  state = { ...state, revealed: true };
  saveState();
  syncWithCloud({ silent: true });
  render();
  announce('All lists are now revealed.');
  nav.refresh(true);
});

revealEarlyBtn.addEventListener('click', () => {
  const prog = getListProgress(state);
  openConfirm({
    kicker: 'Start Couch Show Early?',
    title: 'Not every light is green yet',
    copy: `You have ${prog.totalEntered} names entered (${prog.listsComplete} of ${prog.members.length} lists green). Start the mystery reveal show anyway?`,
    okLabel: '🎬 Yes, Start Show!',
    onOk: () => {
      if (parsedCustomPlan) couchShow.start({ customPlan: parsedCustomPlan });
      else couchShow.start();
    },
  });
});

hideAgainBtn.addEventListener('click', () => {
  state = { ...state, revealed: false };
  saveState();
  syncWithCloud({ silent: true });
  render();
  announce('All lists are hidden and blurred again.');
  nav.refresh(true);
});

demoBtn.addEventListener('click', () => {
  state = createDemoState();
  lastLockedMember = null;
  saveState();
  vaultSync.markSynced(state); // sample names must never be uploaded as real ones
  render();
  announce('Sample lists loaded and blurred. All 4 lights are green!');
  nav.refresh(true);
});

resetBtn.addEventListener('click', () => {
  openConfirm({
    kicker: 'Start Fresh',
    title: 'Clear all saved lists & guests?',
    copy: 'This clears Dad, Mom, Boy, Girl, and any Special Guest lists on every synced device so you can start a brand-new round. You can bring lists back from History.',
    okLabel: 'Clear Everything',
    onOk: () => {
      const cleared = state;
      state = createEmptyState();
      for (const m of getAllMembers(cleared)) if (cleared.lists[m.id]?.length) vaultSync.tag(m.id, 'cleared');
      lastLockedMember = null;
      customScriptRaw = '';
      parsedCustomPlan = null;
      saveCustomScript('');
      saveState();
      syncWithCloud({ silent: true }).then((synced) => {
        if (synced) return;
        for (const member of getAllMembers(cleared)) {
          const before = cleared.lists[member.id] || [];
          if (before.length) vaultSync.record({ member, before, after: [], kind: 'cleared' });
        }
        // Clearing while offline only affects this device, so don't delete the shared lists later.
        vaultSync.markSynced(createEmptyState());
      });
      render();
      announce('All lists have been cleared.');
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
  if (!handoffBackdrop.hidden) closeHandoffModal();
  else if (!guestBackdrop.hidden) closeGuestModal();
  else if (!hostSetupBackdrop.hidden) closeHostSetup();
  else if (!confirmBackdrop.hidden) closeConfirm();
  else if (!historyBackdrop.hidden) closeHistory();
  else if (!entryBackdrop.hidden) closeEntryModal(true);
});

// Controller navigation (shared/gamepad-nav.js)
const nav = createGamepadMenuNav({
  getItems: () => {
    if (!confirmBackdrop.hidden) {
      return Array.from(confirmBackdrop.querySelectorAll('button:not(:disabled)'));
    }
    if (!historyBackdrop.hidden) {
      return Array.from(historyBackdrop.querySelectorAll('button'));
    }
    if (!handoffBackdrop.hidden) {
      return Array.from(handoffBackdrop.querySelectorAll('button:not([hidden]):not(:disabled)'));
    }
    if (!guestBackdrop.hidden) {
      return Array.from(guestBackdrop.querySelectorAll('button:not([hidden]):not(:disabled)'));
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
    else if (!handoffBackdrop.hidden) closeHandoffModal();
    else if (!guestBackdrop.hidden) closeGuestModal();
    else if (!hostSetupBackdrop.hidden) closeHostSetup();
    else if (!historyBackdrop.hidden) closeHistory();
    else if (!showBackdrop.hidden) couchShow.close();
    else if (!entryBackdrop.hidden) closeEntryModal(true);
  },
  wrapRow: true,
  wrapColumn: true,
});
registerPageCleanup(() => nav.destroy());

render();

// Auto-connect to Birch Family Cloud when running on GitHub Pages or ?cloud
if (canUseCloud()) {
  syncWithCloud({ silent: true });
  const syncTimer = window.setInterval(autoSync, 30000);
  window.addEventListener('focus', autoSync);
  document.addEventListener('visibilitychange', autoSync);
  registerPageCleanup(() => {
    clearInterval(syncTimer);
    clearTimeout(recheckTimer);
    window.removeEventListener('focus', autoSync);
    document.removeEventListener('visibilitychange', autoSync);
  });
}
