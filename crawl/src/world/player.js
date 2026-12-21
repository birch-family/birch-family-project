// Invite-Only Persistent Floor One World Player Client (crawl/world.html).
// Independent exploration, real-world 6-day Floor Collapse countdown, interactive Fog-of-War
// World Map with automatic Party Map Sharing, live online teammate presence & Party Chat,
// embedded 6-page official Paper Character Sheet, typed + voice 24/7 AI GM prompts,
// zero-poll version update banner, and encrypted player debug logging (`🐞 Bug`).

import { createGamepadMenuNav } from '../../../shared/gamepad-nav.js';
import { REPO_VERSION, applyVersionPills } from '../../../shared/version.js';
import { h, btn, fill, healthBar, asset, portrait } from '../ui.js';
import { qrSvg } from '../qr.js';
import { unlock as unlockSound, play as playSfx, setSound } from '../sound.js';
import { unpackWavFromRelayChunks, base64ToBytes } from '../aigm.js';
import { renderPaperSheet } from '../sheet.js';
import { createVoiceListener, voiceSupported } from '../voice-input.js';
import {
  getRoom,
  adjacentRooms,
  directionLabel,
  shortestNextStep,
  effectiveFog,
  formatCollapseCountdown,
  isCrawlerOnline,
} from './map.js';
import {
  AI_PROMPT_COOLDOWN_MS,
  remainingCooldownMs,
  formatCooldown,
  activeCooldownList,
} from './cooldowns.js';
import {
  BOPCA_MEAL_COST,
  createWorld,
  reduceWorld,
  buildWorldCatalog,
  sheetCrawlerFromWorld,
  worldRosterSummary,
  safeRoomHealStatus,
} from './state.js';
import {
  worldIsCloud,
  takeWorldSecretFromHash,
  savedWorldSecret,
  getOrCreatePlayerId,
  setSavedPlayerId,
  resetToNewPlayerId,
  redeemWorldCode,
  connectWorldPlayer,
  forgetWorldSecret,
} from './net.js';
import { renderWorldMap } from './map-ui.js';
import { createWorldBuilder } from './builder-ui.js';
import { createOptimisticTracker, PENDING_TIMEOUT_MS } from './optimistic.js';
import { createWorldFightStage } from './fight-ui.js';

window.__crawlWorldBooted = true;
applyVersionPills();

const appEl = document.getElementById('worldApp');
const clockEl = document.getElementById('worldClock');
const mePill = document.getElementById('worldMePill');
const connPill = document.getElementById('worldConnPill');
const xpEl = document.getElementById('worldXp');
const switchBtn = document.getElementById('worldSwitchBtn');
const autoRollBtn = document.getElementById('worldAutoRollBtn');
const sfxBtn = document.getElementById('worldSfxBtn');
const voiceBtn = document.getElementById('worldVoiceBtn');
const bugBtn = document.getElementById('worldBugBtn');

let autoRollEnabled = (() => { try { return localStorage.getItem('crawl-world-autoroll') !== '0'; } catch { return true; } })();
let sfxEnabled = (() => { try { return localStorage.getItem('crawl-world-sfx') !== '0'; } catch { return true; } })();
let readVoiceEnabled = (() => { try { return localStorage.getItem('crawl-world-voice') !== '0'; } catch { return true; } })();
let lastFeedIdSeen = null;
let lastChatIdSeen = null;
let lastTtsIdSeen = null;
let lastOptimisticMoveAt = 0;
let lastAutoRolledId = null;
let voiceCtx = null;
let activeTtsSource = null;
let activeTtsAudio = null;
let activeTtsUrl = '';
let lastTtsWavBytes = null;
let ttsAutoplayBlocked = false;
let physicalTargetMobId = null;
const optimistic = createOptimisticTracker();

function ensureVoiceCtx() {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!voiceCtx) {
    try { voiceCtx = new AC(); } catch { return null; }
  }
  if (voiceCtx.state === 'suspended') {
    voiceCtx.resume().catch(() => {});
  }
  return voiceCtx;
}

function syncAudioBtns() {
  setSound(sfxEnabled);
  if (autoRollBtn) {
    autoRollBtn.textContent = autoRollEnabled ? '🎲 Auto-Roll: ON' : '🎲 Physical Dice';
    autoRollBtn.className = autoRollEnabled ? 'small on' : 'ghost small';
    autoRollBtn.setAttribute('aria-pressed', String(autoRollEnabled));
  }
  if (sfxBtn) {
    sfxBtn.textContent = sfxEnabled ? '🔊 SFX: ON' : '🔇 SFX: OFF';
    sfxBtn.className = sfxEnabled ? 'small on' : 'ghost small';
    sfxBtn.setAttribute('aria-pressed', String(sfxEnabled));
  }
  if (voiceBtn) {
    voiceBtn.textContent = readVoiceEnabled ? '🎙️ AI Voice: ON' : '🔇 AI Voice: OFF';
    voiceBtn.className = readVoiceEnabled ? 'small on' : 'ghost small';
    voiceBtn.setAttribute('aria-pressed', String(readVoiceEnabled));
  }
}

function stopActiveTts() {
  try { activeTtsSource?.stop?.(); } catch { /* */ }
  activeTtsSource = null;
  try { activeTtsAudio?.pause?.(); } catch { /* */ }
  activeTtsAudio = null;
  if (activeTtsUrl) {
    try { URL.revokeObjectURL(activeTtsUrl); } catch { /* */ }
    activeTtsUrl = '';
  }
}

async function playWavBytes(wavBytes) {
  if (!wavBytes || wavBytes.length < 44) return;
  lastTtsWavBytes = wavBytes;
  stopActiveTts();
  // Prefer unlocked Web Audio API AudioContext so async SSE voice clips NEVER get blocked by Chrome autoplay policy!
  const ctx = ensureVoiceCtx();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') await ctx.resume();
      if (ctx.state === 'running') {
        const copy = wavBytes.slice().buffer;
        const decoded = await ctx.decodeAudioData(copy);
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.playbackRate.value = 1.0;
        src.connect(ctx.destination);
        src.onended = () => { if (activeTtsSource === src) activeTtsSource = null; };
        activeTtsSource = src;
        src.start(0);
        ttsAutoplayBlocked = false;
        return;
      }
    } catch { /* fall through to HTML Audio */ }
  }
  try {
    const blob = new Blob([wavBytes], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    activeTtsUrl = url;
    const audio = new Audio(url);
    audio.playbackRate = 1.0;
    audio.onended = () => { if (activeTtsUrl === url) stopActiveTts(); };
    activeTtsAudio = audio;
    await audio.play();
    ttsAutoplayBlocked = false;
  } catch {
    ttsAutoplayBlocked = true;
    render();
  }
}

function playGeminiTtsClip(clip) {
  if (!readVoiceEnabled || !clip) return;
  if (clip.crawlerId && clip.crawlerId !== playerId) return;
  if (clip.id && clip.id === lastTtsIdSeen) return;
  const wavBytes = Array.isArray(clip.chunks) && clip.chunks.length
    ? unpackWavFromRelayChunks(clip.chunks, clip.sampleRate || 16000)
    : (clip.b64 ? base64ToBytes(clip.b64) : null);
  if (!wavBytes || wavBytes.length < 44) return;
  lastTtsIdSeen = clip.id || String(Date.now());
  playWavBytes(wavBytes);
}

function playNewWorldAudio(w) {
  const me = w?.crawlers?.[playerId];
  if (!me) return;
  const feed = me.feed || [];
  const newestFeed = feed.at(-1);
  if (newestFeed) {
    if (lastFeedIdSeen === null) {
      lastFeedIdSeen = newestFeed.id;
    } else if (newestFeed.id !== lastFeedIdSeen) {
      lastFeedIdSeen = newestFeed.id;
      const txt = String(newestFeed.text || '');
      // Combat & roll SFX are timed to the 3D dice landing inside fightStage.observeRollEvent()
      if (newestFeed.kind === 'combat' || newestFeed.kind === 'roll') { /* timed by 3D dice stage */ }
      else if (newestFeed.kind === 'move') {
        if (Date.now() - lastOptimisticMoveAt > 2500) playSfx('step');
      }
      else if (newestFeed.kind === 'loot' || newestFeed.kind === 'gear' || newestFeed.kind === 'heal') playSfx('loot');
      else if (newestFeed.kind === 'ai') playSfx('announce');
      else if (newestFeed.kind === 'party') playSfx('ping');
    }
  }
  const party = me.partyId ? w.parties?.[me.partyId] : null;
  const newestChat = party?.chat?.at(-1);
  if (newestChat) {
    if (lastChatIdSeen === null) {
      lastChatIdSeen = newestChat.id;
    } else if (newestChat.id !== lastChatIdSeen) {
      lastChatIdSeen = newestChat.id;
      if (newestChat.fromId !== playerId) playSfx('ping');
    }
  }
}

syncAudioBtns();
window.addEventListener('pointerdown', () => {
  if (sfxEnabled) unlockSound();
  if (readVoiceEnabled) ensureVoiceCtx();
}, { once: true });
autoRollBtn?.addEventListener('click', () => {
  autoRollEnabled = !autoRollEnabled;
  physicalTargetMobId = null;
  try { localStorage.setItem('crawl-world-autoroll', autoRollEnabled ? '1' : '0'); } catch { /* */ }
  syncAudioBtns();
  // If a pending roll is already waiting and player just switched Auto-Roll ON, roll it right away!
  const pr = world?.crawlers?.[playerId]?.pendingRoll;
  if (autoRollEnabled && pr?.id && pr.id !== lastAutoRolledId) {
    lastAutoRolledId = pr.id;
    send({ type: 'world/roll-resolve' });
  }
  render();
});
sfxBtn?.addEventListener('click', () => {
  sfxEnabled = !sfxEnabled;
  try { localStorage.setItem('crawl-world-sfx', sfxEnabled ? '1' : '0'); } catch { /* */ }
  syncAudioBtns();
  if (sfxEnabled) { unlockSound(); playSfx('ping'); }
});
voiceBtn?.addEventListener('click', () => {
  readVoiceEnabled = !readVoiceEnabled;
  try { localStorage.setItem('crawl-world-voice', readVoiceEnabled ? '1' : '0'); } catch { /* */ }
  syncAudioBtns();
  if (!readVoiceEnabled) {
    stopActiveTts();
  } else {
    ensureVoiceCtx();
    if (lastTtsWavBytes) playWavBytes(lastTtsWavBytes);
  }
});

let playerId = getOrCreatePlayerId();
const prefWepKey = () => `crawl-world-pref-weapon:${playerId}`;
let preferredWeaponName = (() => { try { return localStorage.getItem(prefWepKey()) || ''; } catch { return ''; } })();
let activeSecret = savedWorldSecret() || '';
let showSwitchDrawer = false;
let resumePinForId = null;
let resumePinDraft = '';
let resumePinErr = '';
let blueprintPlayId = null;
let blueprintNameDraft = '';
let switchPinDraft = '';

function switchActivePlayerId(nextId, { resetToNew = false } = {}) {
  playerId = resetToNew ? resetToNewPlayerId() : (setSavedPlayerId(nextId) || playerId);
  try { preferredWeaponName = localStorage.getItem(prefWepKey()) || ''; } catch { preferredWeaponName = ''; }
  lastFeedIdSeen = null;
  lastChatIdSeen = null;
  physicalTargetMobId = null;
  showSwitchDrawer = false;
  resumePinForId = null;
  resumePinDraft = '';
  resumePinErr = '';
  blueprintPlayId = null;
  blueprintNameDraft = '';
  optimistic.clear();
  if (world?.crawlers?.[playerId]) {
    send({ type: 'world/heartbeat' });
  }
  render();
}

switchBtn?.addEventListener('click', () => {
  showSwitchDrawer = !showSwitchDrawer;
  switchPinDraft = '';
  render();
});
let catalog = buildWorldCatalog();
let assetBase = 'demo/';
let sceneImages = {};
let world = null;
let lastServerWorldId = '';
let lastServerSeq = 0;
let lastRenderSig = '';
let firstSnapshotSeen = false;
let client = null;
let localSandboxMode = false;
let connState = 'connecting';
let remoteVersion = REPO_VERSION;
let activeTab = 'dungeon'; // 'dungeon' | 'sheet' | 'party'
let sheetPage = 'combat';
let selectedAttackIdx = 0;

function resolvePreferredAttackIndex(attacks) {
  if (!Array.isArray(attacks) || !attacks.length) return 0;
  if (preferredWeaponName) {
    const idx = attacks.findIndex((a) => a.name === preferredWeaponName);
    if (idx >= 0) return idx;
  }
  // Default to the first real weapon/spell rather than Unarmed Strike when no weapon preference is saved yet
  const nonUnarmed = attacks.findIndex((a) => !/^unarmed/i.test(a.name || ''));
  return nonUnarmed >= 0 ? nonUnarmed : 0;
}

function savePreferredWeapon(idx, name) {
  selectedAttackIdx = idx;
  if (name) {
    preferredWeaponName = name;
    try { localStorage.setItem(prefWepKey(), name); } catch { /* */ }
  }
}

const fightStage = createWorldFightStage({
  onRerender: () => render(),
  sfxEnabled: () => sfxEnabled,
});
let joinErr = '';
let promptDraft = '';
let chatDraft = '';
let voiceActive = false;
let voiceStop = null;
let toastMsg = '';
let creatingCustom = false;

const worldBuilder = createWorldBuilder({
  onSubmit(draft) {
    creatingCustom = false;
    send({ type: 'world/register', draft });
  },
  onCancel() {
    creatingCustom = false;
    render();
  },
  rerender: () => render(),
  sfxEnabled: () => sfxEnabled,
});

// Lightweight player debug log batcher (flushed every 60s or immediately on error / 🐞 Bug)
let playerLogQueue = [];

function flashToast(msg) {
  toastMsg = msg;
  render();
  setTimeout(() => { if (toastMsg === msg) { toastMsg = ''; render(); } }, 3500);
}

function flushPlayerLogs() {
  if (!playerLogQueue.length || !client || localSandboxMode) return;
  const batch = playerLogQueue.splice(0, 40);
  client.sendLogs(batch).catch(() => {
    playerLogQueue = [...batch, ...playerLogQueue].slice(-80);
  });
}

function logPlayer(ev, data = {}, lvl = 'info') {
  const me = world?.crawlers?.[playerId];
  playerLogQueue.push({
    t: new Date().toISOString(),
    page: 'world-play',
    dev: playerId,
    lvl,
    ev,
    ver: REPO_VERSION,
    crawler: me?.name || null,
    room: me?.roomId || null,
    ...data,
  });
  if (playerLogQueue.length > 80) playerLogQueue = playerLogQueue.slice(-80);
  if (lvl === 'bug' || lvl === 'error') flushPlayerLogs();
}

function send(action, { attackName = '' } = {}) {
  const full = { ...action, playerId };
  if (action.type !== 'world/heartbeat') {
    logPlayer('intent', { action: action.type });
  }
  if (localSandboxMode && world) {
    const res = reduceWorld(world, full, { catalog, now: Date.now() });
    if (res.ok) {
      world = res.world;
      if (full.type === 'world/prompt') {
        const q = world.aiQueue.at(-1);
        if (q?.status === 'pending') {
          const r2 = reduceWorld(world, {
            type: 'world/ai-apply',
            queueId: q.id,
            crawlerId: playerId,
            ruling: {
              decision: 'resolve',
              title: 'Dungeon AI (Local Preview)',
              narration: `The System notes "${q.text}". Open 24/7 World Host with a Gemini API key for live improvised rulings!`,
              effects: [{ type: 'favor', delta: 1 }],
            },
          }, { catalog, now: Date.now() });
          if (r2.ok) world = r2.world;
        }
      }
      const meAfter = world.crawlers?.[playerId];
      if (meAfter?.lastRollEvent) fightStage.observeRollEvent(meAfter.lastRollEvent, { initial: false });
      if (autoRollEnabled && meAfter?.pendingRoll?.id && meAfter.pendingRoll.id !== lastAutoRolledId) {
        lastAutoRolledId = meAfter.pendingRoll.id;
        setTimeout(() => {
          if (world?.crawlers?.[playerId]?.pendingRoll?.id === lastAutoRolledId) {
            send({ type: 'world/roll-resolve' });
          }
        }, 120);
      }
      playNewWorldAudio(world);
      render();
    } else if (res.error) {
      flashToast(res.error);
    }
    return Promise.resolve(res);
  }

  // Client-side pre-validation for cooldowns & full-HP/Mana potion guards so clicks give instant feedback!
  if (world && (action.type === 'world/use-skill' || action.type === 'world/use-item' || action.type === 'world/search' || action.type === 'world/prompt')) {
    const pre = reduceWorld(world, full, { catalog, now: Date.now() });
    if (!pre.ok && pre.error) {
      flashToast(pre.error);
      return Promise.resolve(pre);
    }
  }

  if (action.type === 'world/heartbeat') {
    return client?.sendAction(full).catch(() => {}) || Promise.resolve();
  }

  // Immediate optimistic UI update (for deterministic actions) + live in-flight busy feedback!
  const { reqId, action: taggedAction, displayWorld } = optimistic.submit(full, { catalog, now: Date.now(), attackName });
  if (displayWorld) world = displayWorld;
  if (action.type === 'world/move') {
    lastOptimisticMoveAt = Date.now();
    if (sfxEnabled) playSfx('step');
  } else if (action.type === 'world/equip' && sfxEnabled) {
    playSfx('loot');
  } else if (action.type === 'world/roll-resolve' && sfxEnabled) {
    playSfx('dice');
  }
  render();

  setTimeout(() => {
    const sw = optimistic.sweep({ catalog, now: Date.now() });
    if (sw.changed) {
      if (sw.displayWorld) world = sw.displayWorld;
      render();
    }
  }, PENDING_TIMEOUT_MS + 120);

  if (!client) return Promise.resolve();
  return client.sendAction(taggedAction).catch(() => {
    const reverted = optimistic.fail(reqId, { catalog, now: Date.now() });
    if (reverted) world = reverted;
    flashToast('Connection hiccup — please try that again.');
    render();
  });
}

function updateClockOnly() {
  if (!world) {
    clockEl.textContent = '⏳ Floor 1 · 6-Day World';
    return;
  }
  const now = Date.now();
  const cd = formatCollapseCountdown(world.collapseAt, now);
  clockEl.textContent = cd.collapsed ? '💥 FLOOR COLLAPSED' : `⏳ Collapse: ${cd.text}`;
  clockEl.className = `world-clock-pill${cd.collapsed ? ' collapsed' : ''}`;

  const me = world.crawlers?.[playerId];
  if (me) {
    const hs = safeRoomHealStatus(me, now);
    const hpEl = document.getElementById('worldSafeHpTick');
    const mpEl = document.getElementById('worldSafeManaTick');
    if (hpEl && hs.inSafeRoom) {
      hpEl.textContent = hs.hpNeed > 0
        ? `💚 Next +${hs.hpPerTick} HP in ${hs.hpCountdown}`
        : `✓ Health Full (${me.hp}/${me.maxHp})`;
    }
    if (mpEl && hs.inSafeRoom) {
      mpEl.textContent = hs.manaNeed > 0
        ? `🔷 Next +${hs.manaPerTick} Mana in ${hs.manaCountdown}`
        : `✓ Mana Full (${me.mana}/${me.maxMana})`;
    }
    // Live 1s countdown updates for active skill/POI/prompt cooldown pills (textContent only, 0 layout reads!)
    const cdEls = appEl.querySelectorAll('[data-cd-until]');
    let anyExpired = false;
    for (const el of cdEls) {
      const until = Number(el.dataset.cdUntil) || 0;
      const rem = until - now;
      if (rem <= 0) {
        anyExpired = true;
      } else {
        const prefix = el.dataset.cdPrefix || '⏳ ';
        el.textContent = `${prefix}${formatCooldown(rem)}`;
      }
    }
    if (anyExpired) render();
  }
}

function applyCatalog(cat) {
  if (!cat || typeof cat !== 'object') return;
  if (cat.assetBase) assetBase = cat.assetBase;
  if (cat.sceneImages && typeof cat.sceneImages === 'object') sceneImages = cat.sceneImages;
  catalog = buildWorldCatalog({
    title: cat.packTitle || catalog.packTitle,
    logo: cat.packLogo || catalog.packLogo,
    cover: sceneImages.cover || null,
    items: Array.isArray(cat.items) ? cat.items : [...catalog.items.values()],
    campaign: {
      pregens: Array.isArray(cat.pregens) && cat.pregens.length ? cat.pregens : catalog.pregens,
      builder: cat.builder || catalog.builder,
    },
  });
  render();
}

/** Lightweight visible-state signature so confirming an already-rendered optimistic move never tears down the DOM mid-click! */
function computeRenderSignature(w) {
  if (!w) return `empty:${connState}`;
  const me = w.crawlers?.[playerId];
  if (!me) return `picker:${creatingCustom}:${w.id}:${remoteVersion}:${toastMsg}`;
  const rt = w.rooms?.[me.roomId];
  const mobs = (rt?.mobs || []).map((m) => `${m.id}:${m.hp}:${m.down ? 1 : 0}`).join(',');
  const notes = (rt?.storyNotes || []).length;
  const party = me.partyId ? w.parties?.[me.partyId] : null;
  const partySig = party ? `${party.id}:${(party.members || []).length}:${party.chat?.at(-1)?.id || ''}` : '';
  const invSig = (me.inventory || []).map((x) => `${x.itemId}:${x.qty}:${x.equipped ? 1 : 0}`).join(',');
  const pendingNonOpt = optimistic.list().filter((p) => !p.optimistic).map((p) => `${p.type}:${p.key}`).join(',');
  const feedTail = me.feed?.at(-1);
  const cdSig = [
    ...Object.entries(me.skillCooldowns || {}).filter(([, v]) => v > Date.now()).map(([k, v]) => `${k}=${v}`),
    ...Object.entries(me.poiCooldowns || {}).filter(([, v]) => v > Date.now()).map(([k, v]) => `p:${k}=${v}`),
  ].sort().join(',');
  const hasQueuedPrompt = (w.aiQueue || []).some((q) => q.crawlerId === playerId && q.status === 'pending') ? 1 : 0;
  return [
    w.id,
    activeTab,
    sheetPage,
    remoteVersion,
    toastMsg,
    showSwitchDrawer ? 1 : 0,
    physicalTargetMobId || '',
    me.roomId,
    (me.discovered || []).length,
    me.hp,
    me.maxHp,
    me.mana,
    me.maxMana,
    me.gold,
    me.favor,
    me.xp,
    me.kills,
    me.pin ? 1 : 0,
    me.hudUnlocked ? 1 : 0,
    me.combatActions,
    me.combatRound,
    me.combatGuard ? 1 : 0,
    me.quickItemUsedThisRound ? 1 : 0,
    me.favorUsedThisRound ? 1 : 0,
    (me.searchedPois || []).length,
    (me.loot || []).length,
    (me.pendingInvites || []).length,
    me.pendingRoll?.id || '',
    me.lastRollEvent?.id || '',
    hasQueuedPrompt,
    me.lastPromptAt || 0,
    cdSig,
    feedTail ? `${feedTail.kind}:${String(feedTail.text || '').slice(0, 48)}` : '',
    mobs,
    notes,
    invSig,
    partySig,
    pendingNonOpt,
  ].join('|');
}

function applySnapshot(snap) {
  if (!snap?.world) return;
  localSandboxMode = false;
  const incomingId = String(snap.world.id || '');
  const incomingSeq = Number(snap.world.seq) || 0;
  // Drop stale out-of-order snapshots for the same world run
  if (lastServerWorldId && incomingId === lastServerWorldId && incomingSeq < lastServerSeq) {
    return;
  }
  lastServerWorldId = incomingId;
  lastServerSeq = incomingSeq;
  if (snap.assetBase) assetBase = snap.assetBase;
  if (snap.sceneImages && typeof snap.sceneImages === 'object') sceneImages = snap.sceneImages;
  const newest = snap.latestVersion || snap.hostVersion || '';
  if (newest && newest !== REPO_VERSION) remoteVersion = newest;
  if (Array.isArray(snap.pregens) && snap.pregens.length) {
    catalog = buildWorldCatalog({
      title: snap.packTitle || catalog.packTitle,
      logo: snap.packLogo || catalog.packLogo,
      cover: sceneImages.cover || null,
      items: [...catalog.items.values()],
      campaign: {
        pregens: snap.pregens,
        builder: catalog.builder,
      },
    });
  }
  const wasFirst = !firstSnapshotSeen;
  firstSnapshotSeen = true;
  world = optimistic.reconcile(snap.world, { catalog, now: Date.now() }) || snap.world;
  const meLive = snap.world.crawlers?.[playerId];
  if (meLive?.lastRollEvent) {
    fightStage.observeRollEvent(meLive.lastRollEvent, { initial: wasFirst });
  }
  // True Auto-Roll: when Auto-Roll is ON, any newly requested POI or AI GM check auto-rolls & throws 3D dice immediately!
  if (autoRollEnabled && meLive?.pendingRoll?.id && meLive.pendingRoll.id !== lastAutoRolledId && !wasFirst) {
    lastAutoRolledId = meLive.pendingRoll.id;
    setTimeout(() => {
      if (world?.crawlers?.[playerId]?.pendingRoll?.id === lastAutoRolledId) {
        send({ type: 'world/roll-resolve' });
      }
    }, 120);
  }
  playNewWorldAudio(snap.world);
  const nextSig = computeRenderSignature(world);
  if (wasFirst || nextSig !== lastRenderSig) {
    render();
  } else {
    updateClockOnly();
  }
}

const ROOM_ART_FALLBACK = {
  staircase: ['staircase', 'announcement', 'cover'],
  hallway: ['hallway', 'staircase', 'cover'],
  'tutorial-guild': ['tutorial-guild', 'hallway', 'cover'],
  bookstore: ['hallway', 'announcement', 'cover'],
  'food-stall': ['hallway', 'cover'],
  'bounty-alcove': ['tutorial-guild', 'cover'],
  maintenance: ['staircase', 'hallway', 'cover'],
  'saferoom-14': ['tutorial-guild', 'cover'],
  'baboon-den': ['hallway', 'announcement', 'cover'],
  'floor1-stairs': ['staircase', 'announcement', 'cover'],
};

function roomHeroImage(roomId) {
  const keys = ROOM_ART_FALLBACK[roomId] || [roomId, 'cover'];
  for (const k of keys) {
    const path = sceneImages[k];
    if (path) {
      const url = asset(assetBase, path);
      if (url) return url;
    }
  }
  return '';
}

function renderUpdateBanner() {
  if (!remoteVersion || remoteVersion === REPO_VERSION) return null;
  return h('div', { class: 'world-update-banner', role: 'status' },
    h('span', null,
      h('b', null, `✨ New version live (${remoteVersion})`),
      ' — Reload to get the latest fixes. Your character, items, and map progress stay safely saved on the server!'),
    btn('🔄 Update Now', () => {
      const u = new URL(location.href);
      u.searchParams.set('v', remoteVersion);
      location.replace(u.toString());
    }, { class: 'primary small' }));
}

function renderCloudJoinGate() {
  const input = h('input', {
    type: 'text',
    class: 'code-input',
    maxlength: '4',
    autocomplete: 'off',
    autocapitalize: 'characters',
    spellcheck: 'false',
    placeholder: 'K7MP',
    'aria-label': '4-character World Code',
  });
  const form = h('form', {
    class: 'row wrap',
    style: { gap: '8px', alignItems: 'center', marginTop: '10px' },
    onsubmit: async (e) => {
      e.preventDefault();
      joinErr = '';
      render();
      const res = await redeemWorldCode(input.value);
      if (!res.ok) {
        joinErr = res.error || 'Could not find that World Code.';
        render();
        return;
      }
      await connectWithSecret(res.secret);
    },
  },
    input,
    h('button', { type: 'submit', class: 'primary' }, 'Enter World'));

  return h('section', { class: 'card', style: { maxWidth: '560px', margin: '24px auto' } },
    h('h1', { style: { marginTop: 0 } }, '🌍 Enter Floor One Persistent World'),
    h('p', { class: 'muted' }, 'This is an invite-only multi-player dungeon running on a shared 6-day real-world collapse timer. Open your invite link or enter the 4-character World Code from the GM Host screen.'),
    form,
    joinErr ? h('p', { class: 'small', style: { color: 'var(--accent)', marginTop: '8px' }, role: 'alert' }, joinErr) : null);
}

function renderCharacterPicker() {
  if (creatingCustom) {
    return worldBuilder.render(catalog.builder);
  }
  const hasDraft = worldBuilder.hasSavedDraft();
  const now = Date.now();
  const existing = Object.values(world?.crawlers || {});
  const blueprints = Array.isArray(world?.blueprints) ? world.blueprints : [];

  const resumeSection = existing.length
    ? h('div', { class: 'wresume-box' },
        h('div', { class: 'row wrap', style: { alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '8px' } },
          h('h2', { class: 'world-section-title', style: { margin: 0 } }, `🔄 Resume an Existing Crawler (${existing.length})`),
          h('span', { class: 'muted small' }, 'Play seamlessly across your phone & laptop')),
        h('div', { class: 'wresume-grid' }, existing.map((c) => {
          const online = isCrawlerOnline(c, now);
          const askingPin = resumePinForId === c.id;
          const pinInput = askingPin
            ? h('input', {
                type: 'text',
                inputmode: 'numeric',
                maxlength: '4',
                autocomplete: 'off',
                value: resumePinDraft,
                placeholder: '4-digit PIN',
                'aria-label': `4-digit PIN for ${c.name}`,
                oninput: (e) => {
                  resumePinDraft = e.target.value.replace(/\D/g, '').slice(0, 4);
                  e.target.value = resumePinDraft;
                  resumePinErr = '';
                },
                style: { width: '104px', minHeight: '34px', padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', textAlign: 'center', fontWeight: '700', letterSpacing: '0.12em' },
              })
            : null;
          return h('div', { class: 'wresume-card' },
            h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } },
              portrait(assetBase, c.portrait, c.name, 'world-pregen-ava'),
              h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
                h('div', { class: 'row', style: { gap: '6px', alignItems: 'center' } },
                  h('span', { class: `wdot${online ? ' on' : ''}`, title: online ? 'Recently active' : 'Offline' }),
                  h('b', null, c.name),
                  c.pin ? h('span', { class: 'pill small', title: 'Protected by 4-digit PIN' }, '🔐 PIN') : null),
                h('div', { class: 'muted small' }, `${c.race || 'Human'} · ${getRoom(c.roomId)?.title || 'Floor One'}`),
                h('div', { class: 'muted small' }, `HP ${c.hp}/${c.maxHp} · Mana ${c.mana}/${c.maxMana} · ${c.kills || 0} kills`))),
            askingPin
              ? h('form', {
                  class: 'row wrap',
                  style: { gap: '6px', alignItems: 'center', marginTop: '8px' },
                  onsubmit: (e) => {
                    e.preventDefault();
                    if (resumePinDraft === c.pin) {
                      switchActivePlayerId(c.id);
                    } else {
                      resumePinErr = 'Incorrect 4-digit PIN — try again.';
                      render();
                    }
                  },
                },
                  pinInput,
                  h('button', { type: 'submit', class: 'primary small' }, 'Unlock & Resume'),
                  btn('Cancel', () => { resumePinForId = null; resumePinDraft = ''; resumePinErr = ''; render(); }, { class: 'ghost small' }),
                  resumePinErr ? h('div', { class: 'small', style: { color: 'var(--accent)', width: '100%' } }, resumePinErr) : null)
              : h('div', { class: 'row', style: { marginTop: '8px', justifyContent: 'flex-end' } },
                  btn(c.pin ? '🔐 Enter PIN to Resume →' : '▶ Resume Crawler →', () => {
                    if (c.pin) {
                      resumePinForId = c.id;
                      resumePinDraft = '';
                      resumePinErr = '';
                      render();
                    } else {
                      switchActivePlayerId(c.id);
                    }
                  }, { class: 'primary small' })));
        })))
    : null;

  const blueprintSection = blueprints.length
    ? h('div', { style: { marginTop: '18px' } },
        h('div', { class: 'row wrap', style: { alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '8px' } },
          h('h2', { class: 'world-section-title', style: { margin: 0 } }, `🧬 Custom Crawler Blueprints (${blueprints.length})`),
          h('span', { class: 'muted small' }, 'Play a family-built crawler as-is, or clone & tweak it in the wizard')),
        h('div', { class: 'wbp-grid' }, blueprints.map((bp) => {
          const playingNow = blueprintPlayId === bp.id;
          const nameIn = playingNow
            ? h('input', {
                type: 'text',
                maxlength: '40',
                value: blueprintNameDraft,
                placeholder: bp.name,
                'aria-label': `Crawler name for ${bp.name} blueprint`,
                oninput: (e) => { blueprintNameDraft = e.target.value; },
                style: { flex: '1 1 130px', minHeight: '34px', padding: '5px 8px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)' },
              })
            : null;
          return h('div', { class: 'wbp-card' },
            h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } },
              h('span', { class: 'wbp-ava', style: { background: bp.avatarColor || '#7c3aed' }, 'aria-hidden': 'true' },
                String(bp.name || '?').slice(0, 2).toUpperCase()),
              h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
                h('b', null, bp.name),
                h('div', { class: 'muted small' }, `${bp.race || 'Human'}${bp.class && !/not yet/i.test(bp.class) ? ` · ${bp.class}` : ''}`),
                h('div', { class: 'muted small' }, `⚔️ ${bp.weaponName || 'Custom'} · HP ${bp.maxHp || 20} · Mana ${bp.maxMana ?? 3}`))),
            (bp.topSkills || []).length
              ? h('div', { class: 'row wrap', style: { gap: '4px', marginTop: '6px' } },
                  bp.topSkills.map((sk) => h('span', { class: 'pill small' }, sk)))
              : null,
            bp.blurb ? h('div', { class: 'muted small', style: { marginTop: '4px' } }, bp.blurb) : null,
            playingNow
              ? h('form', {
                  class: 'row wrap',
                  style: { gap: '6px', marginTop: '8px', alignItems: 'center' },
                  onsubmit: (e) => {
                    e.preventDefault();
                    const chosenName = blueprintNameDraft.trim() || bp.name;
                    blueprintPlayId = null;
                    blueprintNameDraft = '';
                    send({ type: 'world/register', blueprintId: bp.id, name: chosenName });
                  },
                },
                  nameIn,
                  h('button', { type: 'submit', class: 'primary small' }, 'Enter Floor One →'),
                  btn('Cancel', () => { blueprintPlayId = null; render(); }, { class: 'ghost small' }))
              : h('div', { class: 'row wrap', style: { gap: '6px', marginTop: 'auto', paddingTop: '8px' } },
                  btn('▶ Play As-Is', () => {
                    blueprintPlayId = bp.id;
                    blueprintNameDraft = bp.name;
                    render();
                  }, { class: 'primary small' }),
                  btn('✏️ Clone & Tweak', () => {
                    worldBuilder.loadDraft(bp.draft, { fromName: bp.name });
                    creatingCustom = true;
                    render();
                  }, { class: 'ghost small' })));
        })))
    : null;

  return h('section', { class: 'card' },
    h('h1', { style: { marginTop: 0 } }, '🗝️ Enter Floor One — Create, Resume, or Pick Your Crawler'),
    h('p', { class: 'muted' }, 'Your crawler, backstory, gear, kills, cooldowns, and mapped rooms persist on the server across the entire 6-day Floor Collapse—and you can juggle seamlessly between your phone and laptop anytime.'),

    resumeSection,

    h('div', { class: 'wb-entry-banner' },
      h('div', { style: { flex: '1 1 280px' } },
        h('h2', { style: { margin: '0 0 4px', fontSize: '1.12rem' } }, '🛠️ Build Your Own Level 1 Crawler (Full 7-Step Book Wizard)'),
        h('p', { class: 'muted small', style: { margin: 0 } }, 'Choose Human or Enhanced Earth Animal, optional early Floor 1–2 Class, 4 Life Background tables with (STAT) skills & Rank 5 previews, Table 9 Stats (Array or Roll 1d6), Weapons / Hand-to-Hand Styles / Starting Spells, Personal Hooks, and Starting Kit. Finished custom builds also save as reusable Blueprints!')),
      btn(hasDraft ? '✏️ Continue Saved Character Draft →' : '🛠️ Start 7-Step Character Creation →', () => {
        creatingCustom = true;
        render();
      }, { class: 'primary', style: { minHeight: '44px', padding: '10px 18px', fontSize: '0.98rem' } })),

    blueprintSection,

    h('h2', { class: 'world-section-title', style: { marginTop: '18px' } }, '🎭 Or Jump In with a Ready-Made Floor One Crawler'),
    h('div', { class: 'world-pregen-grid' }, catalog.pregens.slice(0, 8).map((p) => h('button', {
      type: 'button',
      class: 'world-pregen-card',
      onclick: () => send({ type: 'world/register', pregenId: p.id }),
    },
      h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } },
        portrait(assetBase, p.portrait, p.name, 'world-pregen-ava'),
        h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
          h('b', null, p.name),
          h('div', { class: 'muted small' }, p.race || 'Human'))),
      h('div', { class: 'muted small' }, p.blurb || 'Level 1 Floor One Crawler'),
      h('div', { class: 'small', style: { marginTop: 'auto', fontWeight: '700', color: 'var(--accent)' } }, 'Enter Floor One →')))));
}

function renderSwitchDevicePanel(me) {
  if (!showSwitchDrawer || !me) return null;
  const sec = activeSecret || savedWorldSecret();
  const baseUrl = `${location.origin}${location.pathname}?pid=${encodeURIComponent(playerId)}`;
  const resumeUrl = worldIsCloud() && sec ? `${baseUrl}#w=${encodeURIComponent(sec)}` : baseUrl;
  const qr = qrSvg(resumeUrl, `Scan to resume ${me.name} on another device`);
  const pinInput = h('input', {
    type: 'text',
    inputmode: 'numeric',
    maxlength: '4',
    autocomplete: 'off',
    value: switchPinDraft,
    placeholder: me.pin ? '•••• (PIN set)' : '4-digit PIN',
    'aria-label': 'Set 4-digit cross-device resume PIN',
    oninput: (e) => {
      switchPinDraft = e.target.value.replace(/\D/g, '').slice(0, 4);
      e.target.value = switchPinDraft;
    },
    style: { width: '148px', minHeight: '36px', padding: '6px 9px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', textAlign: 'center', fontWeight: '700', letterSpacing: '0.12em' },
  });

  return h('section', { class: 'card wswitch-panel', role: 'region', 'aria-label': 'Switch Device & Cross-Device Resume' },
    h('div', { class: 'row wrap', style: { alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px' } },
      h('h2', { style: { margin: 0, fontSize: '1.05rem' } }, `📱 Play ${me.name} on Your Phone or Laptop`),
      btn('✕ Close', () => { showSwitchDrawer = false; render(); }, { class: 'ghost small' })),
    h('div', { class: 'wswitch-grid' },
      h('div', { class: 'wswitch-qr-wrap' },
        qr,
        h('div', { class: 'muted small', style: { textAlign: 'center', marginTop: '6px' } }, 'Scan with phone camera to pick up right where you left off!')),
      h('div', { class: 'wswitch-info' },
        h('p', { class: 'small', style: { marginTop: 0 } },
          'Your progress lives on the 24/7 Host server. Scan the QR code, copy your personal resume link, or open Crawl World on any device and tap ',
          h('b', null, `Resume ${me.name}`),
          '.'),
        h('div', { class: 'row wrap', style: { gap: '8px', marginBottom: '12px' } },
          btn('📋 Copy Personal Resume Link', async () => {
            try {
              await navigator.clipboard.writeText(resumeUrl);
              flashToast('📋 Personal resume link copied — open it on your phone or laptop!');
            } catch {
              flashToast('Copy failed — scan the QR code or use Resume on the join screen.');
            }
          }, { class: 'primary small' }),
          btn('🚪 Switch / Create Another Crawler', () => {
            switchActivePlayerId('', { resetToNew: true });
          }, { class: 'ghost small' })),
        h('form', {
          class: 'row wrap',
          style: { gap: '6px', alignItems: 'center', paddingTop: '10px', borderTop: '1px dashed var(--border)' },
          onsubmit: (e) => {
            e.preventDefault();
            if (switchPinDraft && switchPinDraft.length !== 4) {
              flashToast('PIN must be exactly 4 digits.');
              return;
            }
            const nextPin = switchPinDraft;
            switchPinDraft = '';
            send({ type: 'world/set-pin', pin: nextPin });
          },
        },
          h('span', { class: 'small', style: { fontWeight: '700' } }, me.pin ? '🔐 PIN active:' : '🔓 Optional 4-digit PIN:'),
          pinInput,
          h('button', { type: 'submit', class: 'ghost small' }, me.pin ? 'Update PIN' : 'Save PIN'),
          me.pin
            ? btn('Clear PIN', () => { switchPinDraft = ''; send({ type: 'world/set-pin', pin: '' }); }, { class: 'ghost small' })
            : null))));
}

function renderDungeonTab(me, sheet) {
  const now = Date.now();
  const room = getRoom(me.roomId);
  const exits = adjacentRooms(me.roomId);
  const rtMobs = (world.rooms?.[me.roomId]?.mobs || []).filter((m) => !m.down);
  const storyNotes = world.rooms?.[me.roomId]?.storyNotes || [];
  const fog = effectiveFog(world, playerId);
  const party = me.partyId ? world.parties?.[me.partyId] : null;
  const matesHere = (party?.members || [])
    .filter((id) => id !== playerId && world.crawlers?.[id]?.roomId === me.roomId)
    .map((id) => ({ ...world.crawlers[id], online: isCrawlerOnline(world.crawlers[id], now) }));

  const inviteBanners = (me.pendingInvites || []).map((inv) => h('div', { class: 'world-invite-banner' },
    h('span', null, h('b', null, `🤝 ${inv.fromName}`), ` invited you to join `, h('b', null, inv.partyName), ' (shares all discovered map rooms & party chat!)'),
    h('div', { class: 'row', style: { gap: '6px' } },
      btn('Accept & Sync Maps', () => send({ type: 'world/party-accept', partyId: inv.partyId }), { class: 'primary small' }),
      btn('Decline', () => send({ type: 'world/party-decline', partyId: inv.partyId }), { class: 'ghost small' }))));

  let rollBanner = null;
  if (me.pendingRoll) {
    const pr = me.pendingRoll;
    const rollingNow = optimistic.isPending('world/roll-resolve');
    const faceInput = h('input', {
      type: 'number',
      min: '1',
      max: '20',
      placeholder: 'd20',
      'aria-label': 'Physical d20 die face',
      style: { width: '68px', minHeight: '36px', padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)' },
    });
    rollBanner = h('div', { class: 'world-roll-banner' },
      h('div', null,
        h('b', null, `🎲 Roll Requested: ${pr.label}`),
        ' ',
        h('span', { class: 'pill small' }, `${pr.expr} vs DC ${pr.difficulty}`)),
      h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center' } },
        btn(rollingNow ? '🎲 Rolling…' : `🎲 Roll ${pr.expr}`, () => send({ type: 'world/roll-resolve' }), { class: 'primary', disabled: rollingNow }),
        h('span', { class: 'muted small' }, 'or physical d20:'),
        faceInput,
        btn('Submit Die', () => {
          const v = Number(faceInput.value);
          if (Number.isInteger(v) && v >= 1 && v <= 20) send({ type: 'world/roll-resolve', faces: [v] });
        }, { class: 'ghost small', disabled: rollingNow })));
  }

  const mapCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' },
      `🗺️ Floor One Map (${fog.discovered.size}/10 Mapped)`,
      party ? h('span', { class: 'pill ok small' }, `🤝 ${party.name} Synced`) : h('span', { class: 'muted small' }, 'Tap gold rooms to walk')),
    renderWorldMap({
      world,
      viewerId: playerId,
      now,
      onRoomClick: (rid, info) => {
        if (info.canMove) {
          physicalTargetMobId = null;
          send({ type: 'world/move', roomId: rid });
        } else if (info.isHere) {
          flashToast(`You are already in ${room?.title || 'this room'}.`);
        } else {
          const hop = shortestNextStep(me.roomId, rid);
          flashToast(hop
            ? `🧭 You’re in ${room?.title} — walk to ${hop.title} first to head that way!`
            : 'Tap an adjacent gold-bordered room to walk there.');
        }
      },
    }));

  selectedAttackIdx = resolvePreferredAttackIndex(sheet.attacks);

  const promptInput = h('input', {
    type: 'text',
    value: promptDraft,
    placeholder: 'Ask or try anything in this room (AI GM)…',
    'aria-label': 'Action prompt for AI Game Master',
    oninput: (e) => { promptDraft = e.target.value; },
  });

  const micBtn = voiceSupported()
    ? btn(voiceActive ? '⏹️' : '🎙️', () => {
        if (voiceActive) {
          voiceStop?.();
          voiceActive = false;
          render();
          return;
        }
        voiceActive = true;
        render();
        voiceStop = createVoiceListener({
          onTranscript: (t) => { promptDraft = t; promptInput.value = t; },
          onFinal: (t) => {
            voiceActive = false;
            promptDraft = '';
            if (t.trim()) send({ type: 'world/prompt', text: t.trim() });
            render();
          },
          onEnd: () => { voiceActive = false; render(); },
        });
      }, { class: voiceActive ? 'primary' : 'ghost', 'aria-label': 'Speak action to AI Game Master', title: 'Speak action to AI GM' })
    : null;

  const heroImg = roomHeroImage(me.roomId);
  const heroAvatars = [
    h('span', { class: 'world-hero-ava me', title: `${me.name} (You)` }, portrait(assetBase, me.portrait, me.name, 'world-hero-pic')),
    ...matesHere.map((m) => h('span', { class: `world-hero-ava${m.online ? ' online' : ''}`, title: `${m.name} (${m.online ? 'Online' : 'Offline'})` },
      portrait(assetBase, m.portrait, m.name, 'world-hero-pic'))),
  ];

  const roomHero = h('div', {
    class: `world-room-hero kind-${room?.kind || 'corridor'}`,
    style: heroImg ? { backgroundImage: `linear-gradient(180deg, rgba(10,14,22,0.22) 0%, rgba(10,14,22,0.88) 100%), url("${heroImg}")` } : null,
  },
    h('div', { class: 'world-room-hero-top' },
      room?.saferoom
        ? h('span', { class: 'pill ok small' }, '🛡️ Safe Room · Healing')
        : h('span', { class: 'pill small' }, room?.subtitle || 'Floor 1'),
      h('div', { class: 'world-hero-avas' }, heroAvatars)),
    h('div', { class: 'world-room-hero-title' }, room?.title || me.roomId));

  const safeHeal = safeRoomHealStatus(me, now);
  const canBopca = safeHeal.inSafeRoom && (safeHeal.hpNeed > 0 || safeHeal.manaNeed > 0) && (sheet.gold || 0) >= BOPCA_MEAL_COST;
  const safeRoomCard = safeHeal.inSafeRoom
    ? h('div', { class: 'wb-saferoom-card' },
        h('div', { class: 'row wrap', style: { alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
          h('b', { class: 'small' }, '🛡️ Safe Room Passive Recovery'),
          h('span', { class: 'muted small' }, `+10% HP (+${safeHeal.hpPerTick} HP) / ${safeHeal.hpIntervalMin} min · +1 Mana / ${safeHeal.manaIntervalMin} min`)),
        h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '6px', alignItems: 'center' } },
          h('span', { id: 'worldSafeHpTick', class: `pill small${safeHeal.hpNeed === 0 ? ' ok' : ''}` },
            safeHeal.hpNeed > 0 ? `💚 Next +${safeHeal.hpPerTick} HP in ${safeHeal.hpCountdown}` : `✓ Health Full (${me.hp}/${me.maxHp})`),
          h('span', { id: 'worldSafeManaTick', class: `pill small${safeHeal.manaNeed === 0 ? ' ok' : ''}` },
            safeHeal.manaNeed > 0 ? `🔷 Next +${safeHeal.manaPerTick} Mana in ${safeHeal.manaCountdown}` : `✓ Mana Full (${me.mana}/${me.maxMana})`),
          h('span', { class: 'pill small' }, `🪙 ${sheet.gold} Gold`)),
        h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '8px', alignItems: 'center' } },
          btn(
            optimistic.isPending('world/bopca-heal')
              ? '🍲 Serving…'
              : `🍲 Bopca Hot Meal & Mana Toast (${BOPCA_MEAL_COST}g → +50% HP & Mana)`,
            () => send({ type: 'world/bopca-heal' }),
            { class: canBopca ? 'primary small' : 'ghost small', disabled: !canBopca || optimistic.isPending('world/bopca-heal') },
          ),
          h('span', { class: 'muted small' }, 'Or use Potions / Heal (2 Mana) from your Sheet.')))
    : null;

  const combatBusy = optimistic.isPending('world/attack') || optimistic.isPending('world/guard') || optimistic.isPending('world/end-round') || optimistic.isPending('world/flee');
  const fightStageEl = fightStage.renderFightStage({
    me,
    sheet,
    rtMobs,
    selectedAttackIdx,
    autoRoll: autoRollEnabled,
    physicalTargetMobId,
    combatBusy,
    optimistic,
    onSelectAttack: (idx, name) => { savePreferredWeapon(idx, name); render(); },
    onAttack: (mobId, atkIdx, atkName, hitFace) => {
      physicalTargetMobId = null;
      send({ type: 'world/attack', mobId, attackIndex: atkIdx, ...(hitFace ? { hitFace } : {}) }, { attackName: atkName });
    },
    onOpenPhysicalPad: (mobId) => { physicalTargetMobId = mobId; render(); },
    onCancelPhysicalPad: () => { physicalTargetMobId = null; render(); },
    onGuard: () => send({ type: 'world/guard' }),
    onEndRound: () => send({ type: 'world/end-round' }),
    onUseItem: (itemId) => send({ type: 'world/use-item', itemId }),
    onSpendFavor: () => send({ type: 'world/spend-favor' }),
    onFlee: () => { physicalTargetMobId = null; send({ type: 'world/flee' }); },
  });

  const activeCds = activeCooldownList(me, now, { roomPois: room?.pois || [] });
  const cooldownStrip = activeCds.length
    ? h('div', { class: 'wcd-strip', role: 'status', 'aria-label': 'Active skill and check cooldowns' },
        h('span', { class: 'wcd-head' }, '⏱️ Cooldowns:'),
        activeCds.map((cd) => h('span', {
          class: `wcd-pill kind-${cd.kind}`,
          title: `${cd.label} — ready in ${cd.text}`,
        },
          h('span', { class: 'wcd-name' }, cd.label),
          h('span', {
            class: 'wcd-timer',
            'data-cd-until': String(cd.readyAt),
            'data-cd-prefix': '⏳ ',
          }, `⏳ ${cd.text}`))))
    : null;

  const engagedInCombat = rtMobs.length > 0 && (me.firstStrikeUsed || (Number.isFinite(me.combatActions) && me.combatActions < 2) || (me.combatRound || 1) > 1);
  const hasQueuedPrompt = (world.aiQueue || []).some((q) => q.crawlerId === playerId && q.status === 'pending');
  const promptCdRem = Math.max(0, (Number(me.lastPromptAt) || 0) + AI_PROMPT_COOLDOWN_MS - now);
  const promptCdUntil = promptCdRem > 0 ? (Number(me.lastPromptAt) + AI_PROMPT_COOLDOWN_MS) : 0;
  const promptLocked = optimistic.isPending('world/prompt') || hasQueuedPrompt || !!me.pendingRoll || promptCdRem > 0;
  const promptBtnLabel = optimistic.isPending('world/prompt')
    ? 'Sending…'
    : hasQueuedPrompt
      ? '🤖 Judging…'
      : me.pendingRoll
        ? '🎲 Roll First'
        : promptCdRem > 0
          ? `⏳ ${formatCooldown(promptCdRem)}`
          : 'Send';

  const stageCard = h('section', { class: 'card' },
    roomHero,
    h('p', { class: 'small', style: { marginTop: '10px' } }, room?.description || ''),
    cooldownStrip,
    safeRoomCard,
    fightStageEl || fightStage.renderOutOfCombatRoll(),

    storyNotes.length
      ? h('div', { class: 'world-action-list', style: { marginBottom: '10px' } },
          storyNotes.map((n) => h('div', { class: 'world-feed-item kind-ai' }, `📌 ${n}`)))
      : null,

    matesHere.length
      ? h('div', { class: 'row wrap', style: { gap: '6px', marginBottom: '10px' } },
          h('span', { class: 'small muted' }, 'Teammates here:'),
          matesHere.map((m) => h('span', { class: 'pill small' }, h('span', { class: `wdot${m.online ? ' on' : ''}`, style: { marginRight: '5px' } }), m.name)))
      : null,

    h('div', { class: 'row wrap', style: { gap: '6px', marginBottom: '12px' } },
      exits.map((ex) => {
        const known = fog.discovered.has(ex.id);
        const dir = directionLabel(room, ex);
        const targetText = known ? ex.title : `❓ Unexplored${dir ? ` (${dir})` : ''}`;
        const lbl = engagedInCombat
          ? `🏃 Disengage → ${targetText}`
          : `Walk → ${targetText}`;
        return btn(lbl, () => { physicalTargetMobId = null; send({ type: 'world/move', roomId: ex.id }); }, {
          class: 'ghost small',
          title: engagedInCombat
            ? (me.combatGuard ? 'Guarded — safe disengage!' : 'In active combat — walking out triggers a parting strike unless you Guard first!')
            : `Walk to ${targetText}`,
        });
      })),

    (room?.pois || []).length
      ? h('div', { class: 'world-action-list', style: { marginBottom: '12px' } },
          room.pois.map((poi) => {
            const done = (me.searchedPois || []).includes(poi.id);
            const searchingThis = optimistic.isPending('world/search', poi.id);
            const poiRem = remainingCooldownMs(me.poiCooldowns, poi.id, now);
            const poiReadyAt = poiRem > 0 ? Number(me.poiCooldowns[poi.id]) : 0;
            return h('div', { class: 'world-poi-row' },
              h('span', { class: 'small' }, `${poi.icon} `, h('b', null, poi.label)),
              h('div', { class: 'row wrap', style: { gap: '6px', alignItems: 'center' } },
                poiRem > 0 && !done
                  ? [
                      h('button', {
                        type: 'button',
                        class: 'ghost small',
                        disabled: true,
                        'data-cd-until': String(poiReadyAt),
                        'data-cd-prefix': '⏳ Retry in ',
                        title: `Failed check cooldown — ready again in ${formatCooldown(poiRem)}`,
                      }, `⏳ Retry in ${formatCooldown(poiRem)}`),
                      (me.favor || 0) >= 1
                        ? btn('⭐ Retry Now (1 Favor)', () => send({ type: 'world/search', poiId: poi.id, spendFavor: true }), {
                            class: 'primary small',
                            disabled: searchingThis,
                            title: 'Spend 1 AI Favor to bypass the 30-min re-search cooldown',
                          })
                        : null,
                    ]
                  : btn(
                      done ? '✓ Checked' : (searchingThis ? '🔍 Inspecting…' : (poi.check ? '🔍 Inspect / Roll' : '🔍 Inspect')),
                      () => send({ type: 'world/search', poiId: poi.id }),
                      { class: 'ghost small', disabled: done || searchingThis },
                    )));
          }))
      : null,

    room?.saferoom && (me.loot || []).length
      ? h('div', { class: 'world-action-list', style: { marginBottom: '12px' } },
          me.loot.map((box) => {
            const openingThis = optimistic.isPending('world/open-loot', box.id);
            return h('div', { class: 'world-poi-row' },
              h('span', { class: 'small' }, `🎁 ${box.label}`),
              btn(openingThis ? '🎁 Opening…' : 'Open Box', () => send({ type: 'world/open-loot', boxId: box.id }), { class: 'primary small', disabled: openingThis }));
          }))
      : null,

    h('form', {
      class: 'world-prompt-bar',
      onsubmit: (e) => {
        e.preventDefault();
        if (promptLocked) return;
        const text = promptInput.value.trim();
        if (!text) return;
        promptDraft = '';
        promptInput.value = '';
        send({ type: 'world/prompt', text });
      },
    },
      promptInput,
      micBtn,
      h('button', {
        type: 'submit',
        class: 'primary',
        disabled: promptLocked,
        ...(promptCdUntil ? { 'data-cd-until': String(promptCdUntil), 'data-cd-prefix': '⏳ ' } : {}),
      }, promptBtnLabel)),

    h('h3', { class: 'world-section-title', style: { marginTop: '14px', fontSize: '0.95rem' } }, '📜 Your Dungeon Feed'),
    h('div', { class: 'world-feed' },
      [...(me.feed || [])].reverse().slice(0, 15).map((f) => h('div', { class: `world-feed-item kind-${f.kind || 'info'}` }, f.text))));

  const hudBanner = !me.hudUnlocked
    ? h('div', { class: 'wb-hud-banner', role: 'status' },
        h('div', null,
          h('b', null, me.roomId === 'tutorial-guild' ? '🎓 Mordecai is Ready to Initialize Your HUD!' : '📡 Crawler Interface Offline'),
          h('div', { class: 'muted small' }, me.roomId === 'tutorial-guild'
            ? 'Initialize your Crawler HUD to unlock exact HP/Mana readouts, Heal (Rank 1), and Safe Room Loot Boxes!'
            : 'Per Floor One rules, exact HP/Mana numbers & Loot Box opening stay frosted until you survive The Lichen-Lit Hallway and reach The Tutorial Guild.')),
        me.roomId === 'tutorial-guild'
          ? btn('🎓 Unlock Crawler HUD', () => send({ type: 'world/unlock-hud' }), { class: 'primary small' })
          : null)
    : null;

  const voiceReplayBanner = ttsAutoplayBlocked && lastTtsWavBytes && readVoiceEnabled
    ? h('div', { class: 'world-invite-banner', role: 'status' },
        h('span', null, '🎙️ New Dungeon AI voice narration ready (browser paused autoplay before your first tap).'),
        btn('🔊 Play Voice Now', () => { ttsAutoplayBlocked = false; playWavBytes(lastTtsWavBytes); render(); }, { class: 'primary small' }))
    : null;

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
    voiceReplayBanner,
    hudBanner,
    ...inviteBanners,
    rollBanner,
    h('div', { class: 'world-grid' }, mapCard, stageCard));
}

function renderSheetTab(me, sheet) {
  const rtMobs = (world.rooms?.[me.roomId]?.mobs || []).filter((m) => !m.down);
  const paperView = {
    assetBase,
    packTitle: catalog.packTitle,
    packLogo: catalog.packLogo,
    scene: { title: getRoom(me.roomId)?.title || 'Floor One', saferoom: !!getRoom(me.roomId)?.saferoom },
    lootOpens: !!getRoom(me.roomId)?.saferoom && !!me.hudUnlocked,
    campaign: { hudLocked: !me.hudUnlocked },
    encounter: rtMobs.length ? { phase: 'act', monsters: rtMobs } : null,
  };
  return renderPaperSheet({
    view: paperView,
    crawler: sheet,
    page: sheetPage,
    incoming: [],
    rerollable: null,
    cooldowns: me.skillCooldowns || {},
    usedSkills: me.usedSkills || [],
    now: Date.now(),
    callbacks: {
      onPage: (p) => { sheetPage = p; render(); },
      onRerender: () => render(),
      onAttack: (atkIdx) => {
        savePreferredWeapon(atkIdx, sheet.attacks[atkIdx]?.name || '');
        if (rtMobs.length) send({ type: 'world/attack', mobId: rtMobs[0].id, attackIndex: atkIdx }, { attackName: sheet.attacks[atkIdx]?.name || '' });
        else { activeTab = 'dungeon'; render(); }
      },
      onEquip: (itemId, equipped) => send({ type: 'world/equip', itemId, equipped }),
      onUseItem: (itemId) => send({ type: 'world/use-item', itemId }),
      onOpenLoot: (boxId) => send({ type: 'world/open-loot', boxId }),
      onStatRoll: (statKey) => send({ type: 'world/use-skill', statKey }),
      onSkillRoll: (sk) => send({ type: 'world/use-skill', skillName: sk.name }),
    },
  });
}

/** Level and progress to the next one, in the header so it stays in view while you fight. */
function renderXpBar({ level, into, need, left, pct }) {
  xpEl.hidden = false;
  xpEl.title = `${left} XP to Level ${level + 1}. Defeat monsters to earn XP.`;
  fill(xpEl,
    h('b', { class: 'world-xp-level' }, `Level ${level}`),
    h('div', { class: 'world-xp-track', role: 'progressbar', 'aria-label': `XP to Level ${level + 1}`, 'aria-valuemin': '0', 'aria-valuemax': String(need), 'aria-valuenow': String(into) },
      h('div', { class: 'world-xp-fill', style: { width: `${pct}%` } })),
    h('span', { class: 'world-xp-text' }, `${into} / ${need} XP to Level ${level + 1}`));
}

function renderPartyTab(me) {
  const now = Date.now();
  const roster = worldRosterSummary(world, playerId, now);
  const party = me.partyId ? world.parties?.[me.partyId] : null;
  const fog = effectiveFog(world, playerId);
  const sharedRooms = [...fog.discovered.entries()].filter(([, v]) => v.shared);

  const chatInput = h('input', {
    type: 'text',
    value: chatDraft,
    placeholder: party ? `Message ${party.name}…` : 'Join or create a party to chat',
    disabled: !party,
    'aria-label': 'Party chat message',
    oninput: (e) => { chatDraft = e.target.value; },
  });

  const partyCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' },
      party ? `🤝 ${party.name}` : '🤝 Party & Shared Fog-of-War',
      party
        ? btn('Leave Party', () => send({ type: 'world/party-leave' }), { class: 'ghost small' })
        : btn('✨ Form Party', () => send({ type: 'world/party-create' }), { class: 'primary small' })),
    h('p', { class: 'muted small' },
      party
        ? `Party Map Sync Active: ${fog.discovered.size}/10 rooms mapped (${sharedRooms.length} revealed by teammates). Online teammates appear live on your Dungeon Map.`
        : 'Form or join a party to automatically share newly discovered rooms on each other’s World Map, see teammates’ live room pins, and use Party Chat!'),
    party
      ? h('div', { style: { marginTop: '10px' } },
          h('div', { class: 'world-chat-log' },
            (party.chat || []).slice(-25).map((m) => h('div', { class: `world-feed-item kind-${m.kind || 'party'}` },
              m.fromName && m.kind === 'chat' ? [h('b', null, `${m.fromName}: `), m.text] : m.text))),
          h('form', {
            class: 'world-prompt-bar',
            onsubmit: (e) => {
              e.preventDefault();
              const text = chatInput.value.trim();
              if (!text) return;
              chatDraft = '';
              chatInput.value = '';
              send({ type: 'world/party-chat', text });
            },
          },
            chatInput,
            h('button', { type: 'submit', class: 'primary' }, 'Send')))
      : null);

  const rosterCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' }, `🧭 Floor One Crawlers (${roster.length})`),
    h('div', { class: 'world-action-list', style: { marginBottom: '14px' } },
      roster.map((c) => h('div', { class: 'world-roster-row' },
        h('div', null,
          h('span', { class: `wdot${c.online ? ' on' : ''}`, style: { marginRight: '6px' } }),
          h('b', null, c.name),
          c.id === playerId ? h('span', { class: 'pill small', style: { marginLeft: '6px' } }, 'You') : null,
          h('div', { class: 'muted small' }, `Level ${c.level} · ${c.online ? 'Online' : 'Offline'} · ${c.roomTitle} · ${c.kills} kills`)),
        c.id !== playerId && !c.sameParty
          ? btn('Invite to Party', () => send({ type: 'world/party-invite', targetId: c.id }), { class: 'ghost small' })
          : (c.sameParty && c.id !== playerId ? h('span', { class: 'pill ok small' }, 'In Your Party') : null)))),
    h('h3', { class: 'world-section-title', style: { fontSize: '0.95rem' } }, '📢 Server-Wide Dungeon AI Ticker'),
    h('div', { class: 'world-ticker-log' },
      [...(world.ticker || [])].reverse().slice(0, 12).map((t) => h('div', { class: `world-feed-item kind-${t.kind || 'system'}` }, t.text))));

  return h('div', { class: 'world-grid-equal' }, partyCard, rosterCard);
}

function render() {
  xpEl.hidden = true; // shown again below once there is a crawler to show it for
  lastRenderSig = computeRenderSignature(world);
  updateClockOnly();
  connPill.textContent = localSandboxMode
    ? 'Sample Preview'
    : (connState === 'online' ? '● Live World' : connState);

  const updateBanner = renderUpdateBanner();
  const toastEl = toastMsg ? h('div', { class: 'world-invite-banner', role: 'status' }, toastMsg) : null;

  if (worldIsCloud() && !world && !client) {
    mePill.hidden = true;
    if (switchBtn) switchBtn.hidden = true;
    fill(appEl, updateBanner, toastEl, renderCloudJoinGate());
    return;
  }

  if (!world) {
    mePill.hidden = true;
    if (switchBtn) switchBtn.hidden = true;
    fill(appEl, updateBanner, toastEl, h('section', { class: 'card' },
      h('h2', null, connState === 'closed' ? 'World is Currently Closed' : 'Connecting to Floor One Persistent World…'),
      h('p', { class: 'muted' }, connState === 'closed'
        ? 'The GM closed this world temporarily. Your progress is safe—refresh once the GM reopens it.'
        : 'Waiting for the 24/7 World Host snapshot.'),
      worldIsCloud()
        ? btn('Switch World Code', () => { forgetWorldSecret(); client?.close?.(); client = null; render(); }, { class: 'ghost small' })
        : null));
    return;
  }

  const me = world.crawlers?.[playerId];
  if (!me) {
    mePill.hidden = true;
    if (switchBtn) switchBtn.hidden = true;
    fill(appEl, updateBanner, toastEl, renderCharacterPicker());
    return;
  }

  const sheet = sheetCrawlerFromWorld(world, playerId, catalog);
  renderXpBar(sheet.xpProgress);
  mePill.hidden = false;
  if (switchBtn) {
    switchBtn.hidden = false;
    switchBtn.className = showSwitchDrawer ? 'primary small' : 'ghost small';
  }
  mePill.textContent = me.hudUnlocked
    ? `${me.name} · HP ${me.hp}/${me.maxHp} · Mana ${me.mana}/${me.maxMana} · 🪙 ${sheet.gold}g`
    : `${me.name} · 🔒 HUD Offline (Find Tutorial Guild)`;

  const switchPanel = renderSwitchDevicePanel(me);
  const inviteCount = (me.pendingInvites || []).length;
  const tabs = h('nav', { class: 'world-tabs', 'aria-label': 'Persistent World views' },
    btn('🗺️ Dungeon & Map', () => { activeTab = 'dungeon'; render(); }, { class: `world-tab${activeTab === 'dungeon' ? ' on' : ''}` }),
    btn('📄 Character Sheet', () => { activeTab = 'sheet'; render(); }, { class: `world-tab${activeTab === 'sheet' ? ' on' : ''}` }),
    btn(`👥 Party & Chat${inviteCount ? ` (${inviteCount})` : ''}`, () => { activeTab = 'party'; render(); }, { class: `world-tab${activeTab === 'party' ? ' on' : ''}` }));

  let body;
  if (activeTab === 'sheet') body = renderSheetTab(me, sheet);
  else if (activeTab === 'party') body = renderPartyTab(me);
  else body = renderDungeonTab(me, sheet);

  fill(appEl, updateBanner, toastEl, switchPanel, tabs, body);
}

bugBtn?.addEventListener('click', () => {
  const note = prompt('What went wrong? (Sent straight to the GM Host debug logs)');
  if (note === null) return;
  const me = world?.crawlers?.[playerId];
  logPlayer('bug', {
    note: note.trim() || 'Player bug report',
    hp: me?.hp ?? null,
    mana: me?.mana ?? null,
    screen: `${window.innerWidth}×${window.innerHeight}`,
  }, 'bug');
  flashToast('🐞 Bug report sent to the GM Host logs — thank you!');
});

window.addEventListener('error', (e) => {
  logPlayer('page-error', { message: e.message || String(e.error || 'error') }, 'error');
});
window.addEventListener('unhandledrejection', (e) => {
  logPlayer('promise-error', { reason: String(e.reason?.message || e.reason || 'rejection') }, 'error');
});

async function connectWithSecret(secret) {
  activeSecret = secret || savedWorldSecret() || '';
  client?.close?.();
  connState = 'connecting';
  render();
  client = await connectWorldPlayer({
    secret,
    onCatalog: applyCatalog,
    onSnapshot: applySnapshot,
    onTts: playGeminiTtsClip,
    onAssetsReady: () => {
      // Refresh room & portrait art once pictures.bin decrypts without replaying stale state
      render();
    },
    onStatus(st) {
      const next = st.state || 'online';
      if (next === connState) return; // Never tear down the DOM on keep-alive or duplicate 'online' ticks!
      connState = next;
      connPill.textContent = localSandboxMode
        ? 'Sample Preview'
        : (connState === 'online' ? '● Live World' : connState);
      if (!world || connState === 'closed') render();
    },
  });
  logPlayer('page-load', { mode: worldIsCloud() ? 'cloud' : 'demo', screen: `${window.innerWidth}×${window.innerHeight}` });
}

async function boot() {
  const secret = takeWorldSecretFromHash();
  if (!worldIsCloud()) {
    await connectWithSecret('demo-world');
    setTimeout(() => {
      if (!world) {
        localSandboxMode = true;
        world = createWorld();
        render();
      }
    }, 300);
  } else if (secret) {
    await connectWithSecret(secret);
  } else {
    connState = 'code-required';
    render();
  }

  setInterval(updateClockOnly, 1000);

  // Bandwidth-friendly 60s heartbeat: ONLY fires while this tab is visible (0 traffic when backgrounded!)
  const sendHeartbeat = () => {
    if (document.visibilityState === 'visible' && world?.crawlers?.[playerId]) {
      send({ type: 'world/heartbeat' });
    }
  };
  setInterval(sendHeartbeat, 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sendHeartbeat();
    else flushPlayerLogs();
  });

  // Flush batched player debug logs once per minute when entries exist
  setInterval(flushPlayerLogs, 60 * 1000);
}

boot();

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('#worldApp button:not(:disabled), #worldApp a, .world-bar a, .world-bar button')),
  getInitialItem: (items) => items[0] || null,
});
