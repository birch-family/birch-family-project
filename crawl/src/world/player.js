// Invite-Only Persistent World Player Client (crawl/world.html).
// Independent exploration, real-world Floor Collapse countdowns, interactive Fog-of-War
// World Map with automatic Party Map Sharing, live online teammate presence & Party Chat,
// embedded 6-page official Paper Character Sheet, typed + voice 24/7 AI GM prompts,
// zero-poll version update banner, and encrypted player debug logging (`🐞 Bug`).

import { createGamepadMenuNav } from '../../../shared/gamepad-nav.js';
import { REPO_VERSION, applyVersionPills } from '../../../shared/version.js';
import { h, btn, fill, asset, portrait, stressed } from '../ui.js';
import { qrSvg } from '../qr.js';
import { unlock as unlockSound, play as playSfx, setSound } from '../sound.js';
import { unpackWavFromRelayChunks, base64ToBytes } from '../aigm.js';
import { renderPaperSheet } from '../sheet.js';
import { createVoiceListener, voiceSupported } from '../voice-input.js';
import {
  FLOORS,
  WORLD_ROOMS,
  floorClosesAt,
  floorOf,
  getRoom,
  directionLabel,
  shortestNextStep,
  planRoute,
  hoodOf,
  effectiveFog,
  formatCollapseCountdown,
  isCrawlerOnline,
  openFloor,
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
  computeItemEffect,
  fallbackOutcomeRuling,
  sceneryIn,
  isEngaged,
  lockedInBy,
  mustSettle,
  fillRooms,
  isCharge,
  PROMPT_WITHDRAW_MS,
} from './state.js';
import { stuntRange } from './referee.js';
import { getItemDef } from '../gear.js';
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
import { createWorldMap } from './map-view.js';
import { createNotes, pinFor, pinText } from './notes-ui.js';
import { createShow } from './show-ui.js';
import { crowd, hasFame, watchingNow } from './fame.js';
import { savedPoints } from './levels.js';
import { createCity } from './city-ui.js';
import { hasBecome, pointsLeft } from './becoming.js';
import { createWorldBuilder } from './builder-ui.js';
import { createOptimisticTracker, PENDING_TIMEOUT_MS } from './optimistic.js';
import { createWorldFightStage } from './fight-ui.js';
import { createLookPanel } from './look-ui.js';
import { createVoiceQueue, VOICE_MAX_AGE_MS } from './voice-queue.js';
import { buildNameIndex, segmentFeedText } from './feed-format.js';
import { createStory } from './story-ui.js';
import { collectStory } from './story.js';
import { createHud } from './hud.js';
import { createItemCard } from './item-card.js';
import { keepPlace } from './keep-place.js';
import { guardPresses } from './press-guard.js';

window.__crawlWorldBooted = true;
applyVersionPills();

const appEl = document.getElementById('worldApp');
const drawSoon = guardPresses(() => redraw());
const clockEl = document.getElementById('worldClock');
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
let lastOptimisticMoveAt = 0;
let lastAutoRolledId = null;
let voiceCtx = null;
let physicalTargetMobId = null;
const optimistic = createOptimisticTracker();
const hud = createHud(document.getElementById('worldHud'));
const itemCard = createItemCard({ describe: describeItem });

// Cooldowns and timers are stamped with the host's clock, which can be minutes away from this device's.
// Every snapshot carries the host's time; the largest gap seen is the one with the least delay in it.
let clockGap = null;
const worldNow = () => Date.now() + (clockGap || 0);
function learnClock(at, first) {
  if (first || !Number.isFinite(Number(at))) return; // the first snapshot may have been stored for hours
  const gap = Number(at) - Date.now();
  clockGap = clockGap === null ? gap : Math.max(clockGap, gap);
}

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

/** Play one clip to its end. voiceQueue decides when, so clips never cut each other off. */
async function startClip({ wavBytes }) {
  // Prefer unlocked Web Audio API AudioContext so async SSE voice clips NEVER get blocked by Chrome autoplay policy!
  const ctx = ensureVoiceCtx();
  if (ctx) {
    try {
      // resume() waits for a tap that may never come, so don't wait for it for long.
      if (ctx.state === 'suspended') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]);
      if (ctx.state === 'running') {
        const copy = wavBytes.slice().buffer;
        const decoded = await ctx.decodeAudioData(copy);
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.playbackRate.value = 1.0;
        src.connect(ctx.destination);
        const done = new Promise((resolve) => {
          src.onended = () => resolve('ended');
          // If the browser never says it finished, move on anyway.
          setTimeout(() => resolve('ended'), decoded.duration * 1000 + 4000);
        });
        src.start(0);
        return { done, stop: () => { try { src.stop(); } catch { /* already over */ } } };
      }
    } catch { /* fall through to HTML Audio */ }
  }
  const url = URL.createObjectURL(new Blob([wavBytes], { type: 'audio/wav' }));
  const audio = new Audio(url);
  const done = new Promise((resolve) => {
    audio.onended = () => resolve('ended');
    audio.onerror = () => resolve('ended');
    audio.play().catch((e) => resolve(e?.name === 'NotAllowedError' ? 'blocked' : 'ended'));
  }).finally(() => URL.revokeObjectURL(url));
  return { done, stop: () => audio.pause() };
}

const voiceQueue = createVoiceQueue({
  play: startClip,
  onChange: () => { if (voiceQueue.state().blocked !== voiceWasBlocked) { voiceWasBlocked = !voiceWasBlocked; render(); } },
});
let voiceWasBlocked = false;

function playGeminiTtsClip(clip) {
  if (!readVoiceEnabled || !clip) return;
  if (clip.crawlerId && clip.crawlerId !== playerId) return;
  if (clip.at && worldNow() - Number(clip.at) > VOICE_MAX_AGE_MS) return; // the relay repeats its last clip to a page that just opened
  const wavBytes = Array.isArray(clip.chunks) && clip.chunks.length
    ? unpackWavFromRelayChunks(clip.chunks, clip.sampleRate || 16000)
    : (clip.b64 ? base64ToBytes(clip.b64) : null);
  if (!wavBytes || wavBytes.length < 44) return;
  voiceQueue.add({ id: clip.id || `clip-${clip.at || Date.now()}`, wavBytes });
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
  if (readVoiceEnabled) { ensureVoiceCtx(); voiceQueue.resume(); }
}, { once: true });
autoRollBtn?.addEventListener('click', () => {
  autoRollEnabled = !autoRollEnabled;
  physicalTargetMobId = null;
  try { localStorage.setItem('crawl-world-autoroll', autoRollEnabled ? '1' : '0'); } catch { /* */ }
  syncAudioBtns();
  // If a pending roll is already waiting and player just switched Auto-Roll ON, roll it right away!
  autoRoll(world?.crawlers?.[playerId]);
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
    voiceQueue.stop();
  } else {
    ensureVoiceCtx();
    voiceQueue.replay();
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
  voiceQueue.stop();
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
let hostVersion = '';
let activeTab = 'dungeon'; // 'dungeon' | 'sheet' | 'story' | 'show' | 'party'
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
let feedOnly = 'all'; // or 'gm': only what was said between the player and the GM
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

/** Throw a roll the crawler owes, once the dice already on the table have finished. */
function autoRoll(me) {
  const id = me?.pendingRoll?.id;
  if (!autoRollEnabled || !id || id === lastAutoRolledId) return;
  lastAutoRolledId = id;
  const go = (wait) => setTimeout(() => {
    if (world?.crawlers?.[playerId]?.pendingRoll?.id !== id || !autoRollEnabled) return;
    if (fightStage.busy()) go(300);
    else send({ type: 'world/roll-resolve' });
  }, wait);
  go(120);
}

/** The sample preview has no host, so the page answers its own prompts and rolls. */
function answerSampleGm() {
  const q = world.aiQueue.at(-1);
  if (q?.status !== 'pending' || q.crawlerId !== playerId) return;
  const ruling = q.kind === 'outcome' ? fallbackOutcomeRuling(q) : {
    decision: 'resolve',
    allowed: false,
    title: 'Dungeon AI (Local Preview)',
    narration: `The System notes “${String(q.text).slice(0, 120)}”. Open 24/7 World Host with a Gemini API key for live improvised rulings!`,
    effects: [],
  };
  const res = reduceWorld(world, { type: 'world/ai-apply', queueId: q.id, crawlerId: playerId, ruling }, { catalog, now: Date.now() });
  if (res.ok) world = res.world;
}

const UNCHECKED = new Set(['world/register', 'world/heartbeat']);
/** What the rules would say to this right now: a reason why not, or ''. */
function whyNot(action) {
  if (!world || UNCHECKED.has(action.type)) return '';
  const pre = reduceWorld(world, { ...action, playerId }, { catalog, now: worldNow() });
  return pre.ok ? '' : (pre.error || 'That can’t be done right now.');
}

/** Send the player's words to the AI GM. They stay in the box unless they really went. */
function submitPrompt(raw) {
  const text = String(raw || '').trim();
  if (!text) return;
  promptDraft = text;
  const no = whyNot({ type: 'world/prompt', text });
  if (no) { flashToast(no); return; }
  promptDraft = '';
  const box = document.getElementById('worldPrompt');
  if (box) box.value = '';
  send({ type: 'world/prompt', text });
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
      answerSampleGm();
      const meAfter = world.crawlers?.[playerId];
      if (meAfter?.lastRollEvent) fightStage.observeRollEvent(meAfter.lastRollEvent, { initial: false });
      autoRoll(meAfter);
      playNewWorldAudio(world);
      render();
    } else if (res.error) {
      flashToast(res.error);
    }
    return Promise.resolve(res);
  }

  // Ask the rules first, so a click that can't work says why instead of quietly doing nothing.
  const no = whyNot(action);
  if (no) {
    flashToast(no);
    return Promise.resolve({ ok: false, error: no });
  }

  if (action.type === 'world/heartbeat') {
    return client?.sendAction(full).catch(() => {}) || Promise.resolve();
  }

  // Immediate optimistic UI update (for deterministic actions) + live in-flight busy feedback!
  const { reqId, action: taggedAction, displayWorld } = optimistic.submit(full, { catalog, now: worldNow(), attackName });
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
    const lost = optimistic.list().some((p) => p.reqId === reqId);
    const sw = optimistic.sweep({ catalog, now: worldNow() });
    if (sw.changed) {
      if (sw.displayWorld) world = sw.displayWorld;
      if (lost) {
        if (action.type === 'world/prompt' && !promptDraft) promptDraft = action.text;
        flashToast('The world host didn’t answer. It may be closed or asleep, so try again in a moment.');
      } else render();
    }
  }, PENDING_TIMEOUT_MS + 120);

  if (!client) return Promise.resolve();
  return client.sendAction(taggedAction).catch(() => {
    const reverted = optimistic.fail(reqId, { catalog, now: worldNow() });
    if (reverted) world = reverted;
    if (action.type === 'world/prompt' && !promptDraft) promptDraft = action.text;
    flashToast('Connection hiccup — please try that again.');
    render();
  });
}

/**
 * Move every countdown on the page along, in place. True if one of them just ran out, which means the
 * page needs drawing again. It must never draw the page itself: render() calls this, and a page that
 * redraws from inside its own redraw never finishes (that is what froze everything on "⏳ 1s").
 */
function updateClockOnly() {
  if (!world) {
    clockEl.textContent = '⏳ Crawl World';
    return false;
  }
  const now = worldNow();
  const mine = world.crawlers?.[playerId]; const onFloor = mine ? floorOf(mine.roomId) : openFloor(world, now);
  const cd = formatCollapseCountdown(floorClosesAt(world, onFloor), now);
  clockEl.textContent = cd.collapsed ? `💥 FLOOR ${onFloor} COLLAPSED` : `⏳ Floor ${onFloor} closes: ${cd.text}`;
  clockEl.className = `world-clock-pill${cd.collapsed ? ' collapsed' : ''}`;
  let anyExpired = false;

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
    for (const el of cdEls) {
      const until = Number(el.dataset.cdUntil) || 0;
      const rem = until - now;
      if (rem <= 0) {
        anyExpired = true;
      } else {
        const prefix = el.dataset.cdPrefix || '⏳ ';
        el.textContent = `${prefix}${formatCooldown(rem)}${el.dataset.cdSuffix || ''}`;
      }
    }
  }
  return anyExpired;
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
  const notes = notesCard.signature(me, rt);
  const party = me.partyId ? w.parties?.[me.partyId] : null;
  const partySig = party ? `${party.id}:${(party.members || []).length}:${party.chat?.at(-1)?.id || ''}` : '';
  const others = Object.values(w.crawlers).filter((c) => c.id !== playerId).map((c) => `${c.id}:${c.roomId}:${c.level || 1}:${c.partyId || ''}:${(c.discovered || []).length}`).join(',');
  const invSig = (me.inventory || []).map((x) => `${x.itemId}:${x.qty}:${x.equipped ? 1 : 0}`).join(',');
  const pendingNonOpt = optimistic.list().filter((p) => !p.optimistic).map((p) => `${p.type}:${p.key}`).join(',');
  const feedTail = me.feed?.at(-1);
  const cdSig = [
    ...Object.entries(me.skillCooldowns || {}).filter(([, v]) => v > worldNow()).map(([k, v]) => `${k}=${v}`),
    ...Object.entries(me.poiCooldowns || {}).filter(([, v]) => v > worldNow()).map(([k, v]) => `p:${k}=${v}`),
  ].sort().join(',');
  const hasQueuedPrompt = (w.aiQueue || []).some((q) => q.crawlerId === playerId && q.status === 'pending') ? 1 : 0;
  return [
    w.id,
    activeTab,
    activeTab === 'story' ? story.signature() : '',
    sheetPage,
    remoteVersion,
    toastMsg,
    showSwitchDrawer ? 1 : 0,
    physicalTargetMobId || '',
    me.roomId,
    (me.discovered || []).length,
    (me.charted || []).length,
    me.trip?.id || '',
    hostVersion,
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
    me.lastHurt?.id || '',
    Object.keys(me.hints || {}).join(','),
    others,
    hasQueuedPrompt,
    show.signature(me),
    city.signature(w, me, worldNow()),
    feedOnly,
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

function applySnapshot(raw) {
  if (!raw?.world) return;
  const snap = { ...raw, world: fillRooms(raw.world) }; // the host leaves out rooms nothing has happened in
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
  hostVersion = snap.hostVersion || '';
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
  learnClock(snap.at, wasFirst);
  // The host said no to something this page asked for: say so, and give a prompt its words back.
  const refusal = snap.world.refusals?.[playerId];
  const refused = refusal && optimistic.list().find((p) => p.reqId === refusal.reqId);
  world = optimistic.reconcile(snap.world, { catalog, now: worldNow() }) || snap.world;
  if (refused) {
    if (refused.type === 'world/prompt' && !promptDraft) promptDraft = refused.action.text;
    flashToast(refusal.error);
  }
  const meLive = snap.world.crawlers?.[playerId];
  const rolled = newestRoll(snap.world, meLive);
  if (rolled) fightStage.observeRollEvent(rolled, { initial: wasFirst });
  // True Auto-Roll: when Auto-Roll is ON, any newly requested POI or AI GM check auto-rolls & throws 3D dice immediately!
  if (!wasFirst) autoRoll(meLive);
  playNewWorldAudio(snap.world);
  const nextSig = computeRenderSignature(world);
  if (wasFirst || nextSig !== lastRenderSig) {
    render();
  } else {
    updateClockOnly();
    syncMap();
  }
}

/** The last thing to act out: this crawler's own roll, or what a rival in a duel just did to them. */
function newestRoll(w, me) {
  if (!me) return null;
  const blow = city.blowFrom(w, me); const mine = me.lastRollEvent;
  return blow && (!mine || Number(blow.at) > Number(mine.at)) ? blow : mine || null;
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
};

/** The picture for a place, if it has one of its own. The rest are drawn from their neighborhood's colour. */
function roomHeroImage(roomId) {
  const keys = ROOM_ART_FALLBACK[roomId] || [roomId];
  for (const k of keys) {
    const path = sceneImages[k];
    if (path) {
      const url = asset(assetBase, path);
      if (url) return url;
    }
  }
  return '';
}

/** True when version a (v1.2.3) came out before version b. */
const olderThan = (a, b) => { const n = (v) => (String(v).match(/\d+/g) || []).map(Number); const [x, y] = [n(a), n(b)]; for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; };

function renderUpdateBanner() {
  // This page is newer than the host's, which is the one that applies the rules.
  if (hostVersion && olderThan(hostVersion, REPO_VERSION)) {
    return h('div', { class: 'world-update-banner', role: 'status' }, h('span', null, h('b', null, `The GM’s host page is still on ${hostVersion}.`), ` Reload it to get ${REPO_VERSION}: until then the new parts of the map won’t open.`));
  }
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
    h('h1', { style: { marginTop: 0 } }, '🌍 Enter Crawl World'),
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
                h('div', { class: 'muted small' }, `${c.race || 'Human'} · ${getRoom(c.roomId)?.title || 'Floor One'}, Floor ${floorOf(c.roomId)}`),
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

// ---------------------------------------------------------------- the feed

let nameIndex = null;
let nameIndexFor = '';
function feedNames() {
  const custom = Object.values(world.customItems || {});
  const key = `${catalog.items.size}|${custom.length}|${Object.keys(world.crawlers).length}`;
  if (key !== nameIndexFor) {
    nameIndexFor = key;
    nameIndex = buildNameIndex([
      ...[...catalog.items.values(), ...custom].map((it) => ({ type: 'item', id: it.id, name: it.name })),
      ...WORLD_ROOMS.map((r) => ({ type: 'place', id: r.id, name: r.title })),
    ]);
  }
  return nameIndex;
}

/** What the item card says about an item: what it is, what it does for you, and whether you have it. */
function describeItem(id) {
  const item = world && getItemDef(world, catalog, id);
  if (!item) return null;
  const me = world.crawlers?.[playerId];
  const mine = (me?.inventory || []).find((x) => x.itemId === id);
  const ef = computeItemEffect(item, me);
  const use = !ef.usable && !isCharge(item) ? '' : [
    ef.healHp > 0 && `Restores ${ef.healHp} HP`, ef.manaFull ? 'Refills your Mana' : (ef.manaGain > 0 && `Restores ${ef.manaGain} Mana`), ef.manaCost > 0 && `costs ${ef.manaCost} Mana`,
    isCharge(item) && `Used once. In a fight, tell the GM how you use it: up to ${stuntRange('risky', { charge: true, floor: floorOf(me?.roomId) }).max} damage or more`,
  ].filter(Boolean).join(', ');
  return { item, use, own: mine ? (mine.equipped ? '✓ You have this equipped' : `🎒 In your bag${mine.qty > 1 ? ` (×${mine.qty})` : ''}`) : 'You don’t have this' };
}

const CHIP_ICON = { fame: '👁️', map: '🗺️', item: '🎒', loot: '🎁', gold: '💰', xp: '✨', favor: '⭐', hp: '❤️', mana: '🔷', edge: '⚡', skill: '📈', rest: '😮‍💨', blocked: '🚫', used: '💣' };

/** Which way to walk for a hint: all the way there if they know how, or else to the first door they haven't opened on the way. */
function hintRoute(roomId) {
  const from = getRoom(world.crawlers[playerId].roomId);
  const dest = getRoom(roomId);
  if (!from || !dest || from.id === dest.id) return null;
  if (planRoute(world, playerId, dest.id)) return { next: dest, dir: directionLabel(from, dest), direct: true };
  const fog = effectiveFog(world, playerId);
  let next = from;
  do { next = shortestNextStep(next.id, dest.id); } while (next && fog.discovered.has(next.id));
  return next && planRoute(world, playerId, next.id) ? { next, dir: directionLabel(from, next), direct: false } : null;
}

let worldMap = null;
/** Tell the map what's going on now. It's made once and kept: see map-view.js. */
function syncMap() {
  const me = world?.crawlers?.[playerId];
  if (!me) return;
  const owed = mustSettle(me);
  worldMap ??= createWorldMap({ onGo: walkTo, onLook: () => (document.querySelector('.wfight') || document.querySelector('.world-room-hero'))?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) });
  worldMap.update({
    world,
    viewerId: playerId,
    now: worldNow(),
    pending: optimistic.isPending('world/move'),
    engaged: isEngaged(world, me) && !me.combatGuard,
    blocked: lockedInBy(world, me) || (owed ? `🎲 Settle your roll first: ${owed.label}.` : ''),
  });
}

function walkTo(roomId) {
  physicalTargetMobId = null;
  send({ type: 'world/move', roomId });
}

function renderFeedEntry(f, { fresh = false, pin = false } = {}) {
  const body = segmentFeedText(f.kind === 'prompt' ? f.text.replace(/\s*\(sent to 24\/7 AI GM…\)$/, '') : f.text, feedNames()).map((s, i) => {
    if (s.t === 'text') return stressed(s.text);
    if (s.t === 'item') return itemCard.link(s.id, s.text, `${f.id}:${i}`, getItemDef(world, catalog, s.id)?.rarity);
    return h('span', { class: `wf-${s.t}` }, s.text);
  });
  const chips = (f.gains || []).filter((g) => g?.text).map((g, i) => h('span', { class: `wf-chip k-${g.k}${g.bad ? ' bad' : ''}` },
    `${CHIP_ICON[g.k] || '•'} `,
    g.k === 'item' && g.itemId ? itemCard.link(g.itemId, g.text, `${f.id}:g${i}`, getItemDef(world, catalog, g.itemId)?.rarity) : g.text));
  // A hint is only advice while the player hasn't been there yet.
  const me = world.crawlers[playerId];
  const route = f.hint && me.hints?.[f.hint.roomId] ? hintRoute(f.hint.roomId) : null;
  const hint = route
    ? h('div', { class: 'wf-hint' },
        h('span', null,
          h('b', null, `🧭 ${route.direct ? 'This points' : 'Head'} ${route.dir.toUpperCase() || 'ONWARD'}`),
          route.direct || me.discovered?.includes(route.next.id) ? `, to ${route.next.title}` : ', into the unexplored',
          f.hint.text ? `. ${f.hint.text}` : ''),
        btn(`Go ${route.dir || 'there'}`, () => walkTo(route.next.id), { class: 'primary small' }))
    : null;
  const kept = pin ? pinFor(me, f.text) : null;
  return h('div', { class: `world-feed-item kind-${f.kind || 'info'}${fresh ? ' fresh' : ''}${pin ? ' can-pin' : ''}` },
    pin ? btn('📌', () => send(kept ? { type: 'world/unpin', pinId: kept.id } : { type: 'world/pin', text: pinText(f.text) }), { class: 'wf-pin', 'aria-pressed': String(!!kept), 'aria-label': kept ? 'Unpin this from your notes' : 'Pin this to your notes', title: kept ? 'In your notes. Press to unpin.' : 'Keep this in your notes' }) : null,
    h('div', null, body),
    chips.length ? h('div', { class: 'wf-chips' }, chips) : null,
    (f.rules || []).map((r) => h('p', { class: 'wf-rule' }, h('b', null, '📖 The rule: '), r)),
    hint);
}

// ---------------------------------------------------------------- waiting on dice or the GM

/** The roll in front of the player, or what the GM is doing: shown on every tab, so a click on the sheet has a visible answer. */
function renderStatus(me) {
  const now = worldNow();
  if (me.pendingRoll) {
    const pr = me.pendingRoll;
    const rollingNow = optimistic.isPending('world/roll-resolve');
    const faceInput = h('input', {
      type: 'number', min: '1', max: '20', placeholder: 'd20', 'aria-label': 'Physical d20 die face', class: 'world-die-input',
    });
    return h('div', { class: `world-roll-banner tier-${pr.tier || 'routine'}`, role: 'status' },
      h('div', null,
        h('b', null, `🎲 Roll: ${pr.label}`),
        ' ',
        h('span', { class: 'pill small' }, pr.needNat20 ? `${pr.expr} · natural 20 only` : `${pr.expr} vs DC ${pr.difficulty}`)),
      pr.using ? h('div', { class: 'small wroll-using' }, `💣 This uses up your ${pr.using.name}. It hits for up to ${pr.using.upTo}, and more on a great roll. If you miss you keep it, unless you roll a natural 1.`) : null,
      pr.aiPlan?.onSuccess || pr.aiPlan?.onFail
        ? h('div', { class: 'small' }, pr.aiPlan.onSuccess && !pr.needNat20 ? `Win: ${pr.aiPlan.onSuccess} ` : '', pr.aiPlan.onFail ? `Lose: ${pr.aiPlan.onFail}` : '')
        : null,
      h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center' } },
        btn(rollingNow ? '🎲 Rolling…' : `🎲 Roll ${pr.expr}`, () => send({ type: 'world/roll-resolve' }), { class: 'primary', disabled: rollingNow }),
        pr.systemRolls
          ? h('span', { class: 'muted small' }, 'The System throws the dice for this one.')
          : [
              h('span', { class: 'muted small' }, 'or physical d20:'),
              faceInput,
              btn('Submit Die', () => {
                const v = Number(faceInput.value);
                if (Number.isInteger(v) && v >= 1 && v <= 20) send({ type: 'world/roll-resolve', faces: [v] });
              }, { class: 'ghost small', disabled: rollingNow }),
            ]));
  }
  const asked = (world.aiQueue || []).find((q) => q.crawlerId === playerId && q.status === 'pending');
  if (asked) {
    const freeAt = (Number(asked.createdAt) || 0) + PROMPT_WITHDRAW_MS;
    const wait = freeAt - now;
    return h('div', { class: 'world-status', role: 'status' },
      h('span', null, h('b', null, asked.kind === 'outcome' ? '🤖 The AI GM is reading your roll' : '🤖 The AI GM is judging'), ` “${String(asked.text || asked.label || '').slice(0, 90)}”…`),
      asked.kind !== 'prompt' ? null : wait > 0
        ? h('button', { type: 'button', class: 'ghost small', disabled: true, 'data-cd-until': String(freeAt), 'data-cd-prefix': 'Take it back in ' }, `Take it back in ${formatCooldown(wait)}`)
        : btn('↩️ Take it back', () => send({ type: 'world/prompt-withdraw' }), { class: 'small' }));
  }
  return null;
}

/** On the other tabs: the last thing that happened, so using a skill or potion there shows its result there. */
function renderLatest(me) {
  const f = (me.feed || []).filter((x) => !fightStage.spoils(x)).at(-1);
  return f && worldNow() - Number(f.at) < 90000 ? h('div', { class: 'world-latest', 'aria-label': 'Latest from the dungeon' }, renderFeedEntry(f)) : null;
}

/** Why the prompt box can't send right now, as the button's label. '' when it can. */
function promptLock(me, now) {
  if (optimistic.isPending('world/prompt')) return 'Sending…';
  if ((world.aiQueue || []).some((q) => q.crawlerId === playerId && q.status === 'pending')) return '🤖 Judging…';
  if (me.pendingRoll) return '🎲 Roll First';
  const rem = (Number(me.lastPromptAt) || 0) + AI_PROMPT_COOLDOWN_MS - now;
  return rem > 0 ? `⏳ ${formatCooldown(rem)}` : '';
}

/** Say which skill the words in the box would use, without redrawing the page under the player's fingers. */
function showSkillHint(el, me) {
  const hint = city.skillHint(promptDraft, me, worldNow());
  el.textContent = hint?.text || ''; el.hidden = !hint; el.classList.toggle('is-resting', !!hint?.rest);
}
function hintSkill() {
  const el = document.getElementById('worldSkillHint'); const me = world?.crawlers?.[playerId];
  if (el && me) showSkillHint(el, me);
}

/** How many places on a floor are known. */
const placesFound = (fog, floor) => floor.rooms.filter((r) => fog.discovered.has(r.id)).length;

/** Put words in the GM's box for the player to finish and send. */
function askGm(text) {
  promptDraft = text;
  activeTab = 'dungeon';
  render();
  const box = document.getElementById('worldPrompt');
  if (!box) return;
  box.value = text;
  box.scrollIntoView({ block: 'center', behavior: calmMotion() ? 'auto' : 'smooth' });
  box.focus({ preventScroll: true });
  box.setSelectionRange(text.length, text.length);
}
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A few things to try here, for when the box is empty and so is your head. */
function promptIdeas(room, mobs) {
  if (mobs.length) return [`I throw something heavy at ${mobs[0].name}`, 'I use the room against them: ', `I try to talk ${mobs[0].name} out of this`];
  const who = (room?.npcs || []).find((n) => !/^Bopca/.test(n)) || room?.npcs?.[0];
  const name = who?.replace(/,.*$/, '').replace(/^[A-Z](?=\w+ [a-z])/, (x) => x.toLowerCase()); // “crawlers asleep on their bags”, but “Ines”
  return [name ? `I talk to ${name}` : 'I stop and listen', 'I look for anything hidden', 'I try to build something from what I have: '];
}

function renderDungeonTab(me, sheet) {
  const now = worldNow();
  const room = getRoom(me.roomId);
  const rtMobs = (world.rooms?.[me.roomId]?.mobs || []).filter((m) => !m.down);
  const floor = FLOORS[room?.floor || 1];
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

  syncMap();
  const mapCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' },
      `🗺️ ${floor.name}`,
      h('span', { class: 'muted small' }, `${placesFound(fog, floor)} of ${floor.rooms.length} places found${party ? ' by your party' : ''}`)),
    worldMap.el,
    h('p', { class: 'muted small wmap-help' }, 'Tap any place you know and you’ll walk there. Drag to look around.'),
    h('a', { class: 'world-lab-link small', href: 'lab/?from=world' }, h('b', null, '🧪 Goblin Tunnel'), ' Try one room in 3D. Your crawler waits here.'));

  selectedAttackIdx = resolvePreferredAttackIndex(sheet.attacks);

  const promptInput = h('input', {
    type: 'text',
    id: 'worldPrompt',
    maxlength: '360',
    enterkeyhint: 'send',
    dataset: { draft: '1' },
    value: promptDraft,
    placeholder: 'What do you do?',
    'aria-label': 'Action prompt for AI Game Master',
    oninput: (e) => { promptDraft = e.target.value; hintSkill(); },
  });
  const skillLine = h('p', { id: 'worldSkillHint', class: 'wskill-hint small', 'aria-live': 'polite' });
  showSkillHint(skillLine, me);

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
          onTranscript: (t) => {
            promptDraft = t;
            const box = document.getElementById('worldPrompt'); // the page may have been redrawn since the mic opened
            if (box) box.value = t;
            hintSkill();
          },
          onFinal: (t) => {
            voiceActive = false;
            submitPrompt(t);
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

  const hood = hoodOf(room);
  const roomHero = h('div', {
    class: `world-room-hero kind-${room?.kind || 'corridor'}${heroImg ? '' : ' plain'}`,
    'data-icon': room?.boss ? '☠️' : hood?.icon || '🏮',
    style: !heroImg ? { '--hue': String(hood?.hue ?? 152) } : { backgroundImage: `linear-gradient(180deg, rgba(10,14,22,0.22) 0%, rgba(10,14,22,0.88) 100%), url("${heroImg}")` },
  },
    h('div', { class: 'world-room-hero-top' },
      room?.saferoom
        ? h('span', { class: 'pill ok small' }, '🛡️ Safe Room · Healing')
        : h('span', { class: 'pill small' }, room?.subtitle || floor.name),
      city.signs(world, me, now),
      h('div', { class: 'world-hero-avas' }, heroAvatars)),
    h('div', { class: 'world-room-hero-title' }, room?.title || me.roomId,
      h('small', null, hood ? hood.name : 'Between neighborhoods')));

  const safeHeal = safeRoomHealStatus(me, now);
  const canBopca = safeHeal.inSafeRoom && (safeHeal.hpNeed > 0 || safeHeal.manaNeed > 0) && (sheet.gold || 0) >= BOPCA_MEAL_COST;
  const safeRoomCard = safeHeal.inSafeRoom
    ? h('div', { class: 'wb-saferoom-card wrest', title: `Resting here: +${safeHeal.hpPerTick} HP every ${safeHeal.hpIntervalMin} min, +1 Mana every ${safeHeal.manaIntervalMin} min` },
        h('span', { id: 'worldSafeHpTick', class: `pill small${safeHeal.hpNeed === 0 ? ' ok' : ''}` },
          safeHeal.hpNeed > 0 ? `💚 Next +${safeHeal.hpPerTick} HP in ${safeHeal.hpCountdown}` : `✓ Health Full (${me.hp}/${me.maxHp})`),
        h('span', { id: 'worldSafeManaTick', class: `pill small${safeHeal.manaNeed === 0 ? ' ok' : ''}` },
          safeHeal.manaNeed > 0 ? `🔷 Next +${safeHeal.manaPerTick} Mana in ${safeHeal.manaCountdown}` : `✓ Mana Full (${me.mana}/${me.maxMana})`),
        safeHeal.hpNeed > 0 || safeHeal.manaNeed > 0
          ? btn(optimistic.isPending('world/bopca-heal') ? '🍲 Serving…' : `🍲 Hot meal, ${BOPCA_MEAL_COST} Gold: +50% HP & Mana`, () => send({ type: 'world/bopca-heal' }), { class: canBopca ? 'primary small' : 'ghost small', disabled: !canBopca || optimistic.isPending('world/bopca-heal') })
          : null)
    : null;

  const combatBusy = optimistic.isPending('world/attack') || optimistic.isPending('world/guard') || optimistic.isPending('world/end-round') || optimistic.isPending('world/flee') || optimistic.isPending('world/duel');
  const roomState = world.rooms?.[me.roomId];
  const duel = city.duelStage(world, me, (id) => sheetCrawlerFromWorld(world, id, catalog));
  const inDuel = (more) => send({ type: 'world/duel', ...more });
  const fightStageEl = fightStage.renderFightStage({
    duel: duel && { ...duel, now, onYield: () => inDuel({ do: 'yield' }), onClaim: () => inDuel({ do: 'claim' }) },
    fight: {
      me: duel ? { ...me, hp: duel.hp, maxHp: duel.maxHp, combatGuard: duel.guard } : me, mobs: duel ? [duel.mob] : rtMobs, room, props: sceneryIn(roomState, now),
      crawlers: Object.values(world.crawlers || {}).filter((c) => c.id !== me.id && c.id !== duel?.them.id && c.roomId === me.roomId && isCrawlerOnline(c, now)),
      resolve: (id) => getItemDef(world, catalog, id),
    },
    me,
    sheet: duel ? { ...sheet, actions: duel.acts, combatRound: duel.d.round, guarded: duel.guard, firstStrikeUsed: true, favor: 0, inventory: [] } : sheet,
    rtMobs: duel ? [duel.mob] : rtMobs,
    selectedAttackIdx,
    autoRoll: autoRollEnabled,
    physicalTargetMobId,
    combatBusy,
    optimistic,
    onSelectAttack: (idx, name) => { savePreferredWeapon(idx, name); render(); },
    onAttack: (mobId, atkIdx, atkName, hitFace) => {
      physicalTargetMobId = null;
      const how = { attackIndex: atkIdx, ...(hitFace ? { hitFace } : {}) };
      if (duel) inDuel({ do: 'attack', ...how }); else send({ type: 'world/attack', mobId, ...how }, { attackName: atkName });
    },
    onOpenPhysicalPad: (mobId) => { physicalTargetMobId = mobId; render(); },
    onCancelPhysicalPad: () => { physicalTargetMobId = null; render(); },
    onGuard: () => (duel ? inDuel({ do: 'guard' }) : send({ type: 'world/guard' })),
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

  const shutIn = lockedInBy(world, me);
  const lock = promptLock(me, now);

  const marks = notesCard.shown(me, roomState);
  const looks = (room?.pois || []).map((poi) => {
    const done = (me.searchedPois || []).includes(poi.id);
    const busyHere = optimistic.isPending('world/search', poi.id);
    const wait = done ? 0 : remainingCooldownMs(me.poiCooldowns, poi.id, now);
    const what = h('b', null, `${poi.icon} ${poi.label}`);
    if (wait > 0) {
      return h('span', { class: 'wroom-act is-waiting' }, what,
        h('small', { 'data-cd-until': String(Number(me.poiCooldowns[poi.id])), 'data-cd-prefix': 'Try again in ' }, `Try again in ${formatCooldown(wait)}`),
        (me.favor || 0) >= 1 ? btn('⭐ Now, for 1 Favor', () => send({ type: 'world/search', poiId: poi.id, spendFavor: true }), { class: 'small', disabled: busyHere, title: 'Spend 1 AI Favor to look again right away' }) : null);
    }
    return btn(h('span', null, what, h('small', null, done ? '✓ Looked' : busyHere ? 'Looking…' : poi.check ? 'Look closer · 🎲 roll' : 'Look closer')), () => send({ type: 'world/search', poiId: poi.id }), { class: `wroom-act${done ? ' is-done' : ''}`, disabled: done || busyHere });
  });
  // One button for all the loot boxes: it opens the next one, and says how many are left.
  const loot = room?.saferoom ? me.loot || [] : [];
  const nextBox = loot.find((box) => !optimistic.isPending('world/open-loot', box.id));
  const boxes = loot.length ? [btn(h('span', null, h('b', null, `🎁 ${loot.length > 1 ? `${loot.length} loot boxes` : loot[0].label}`), h('small', null, !nextBox ? 'Opening…' : loot.length > 1 ? `Open ${nextBox.label}` : 'Open it')), () => send({ type: 'world/open-loot', boxId: nextBox.id }), { class: 'wroom-act is-box', disabled: !nextBox })] : [];
  const markChip = marks ? [btn(h('span', null, h('b', null, `✍️ ${marks} ${marks === 1 ? 'mark' : 'marks'} left here`), h('small', null, 'See what changed')), () => { const el = document.querySelector('.wmarks'); el?.scrollIntoView({ block: 'center', behavior: calmMotion() ? 'auto' : 'smooth' }); el?.querySelector('button')?.focus({ preventScroll: true }); }, { class: 'wroom-act' })] : [];
  const here = show.here(world, me, now);
  const showChips = here.chips.map((c) => btn(h('span', null, h('b', null, c.label), h('small', null, c.small)), c.tab ? openShow : c.go, { class: `wroom-act is-show${c.stairs ? ' is-stairs' : ''}`, 'aria-expanded': c.stairs ? String(!!c.open) : null }));
  const acts = [...showChips, ...looks, ...boxes, ...markChip];

  const stageCard = h('section', { class: 'card wroom', 'aria-label': 'Where you are' },
    roomHero,
    h('p', { class: 'small wroom-text' }, stressed(room?.description)),
    room?.npcs?.length ? h('p', { class: 'small world-npcs' }, h('b', null, '💬 Here: '), room.npcs.join(' · ')) : null,
    cooldownStrip,
    safeRoomCard,
    here.cards,
    city.waiting(world, me),
    city.here(world, me, now),
    city.doors(me),
    fightStageEl ? null : fightStage.renderOutOfCombatRoll(),
    shutIn ? h('p', { class: 'small world-shut' }, shutIn) : null,

    city.company(world, me, now),

    acts.length ? h('div', { class: 'wroom-acts' }, acts) : null);

  // On a wide screen a fight takes the big side of the page and the map waits under it, so the GM stays where it was.
  const fightCard = fightStageEl ? h('section', { class: 'card wfight', 'aria-label': 'The fight' }, fightStageEl) : null;

  const lines = (me.feed || []).filter((f) => !fightStage.spoils(f) && (feedOnly !== 'gm' || f.kind === 'prompt' || f.kind === 'ai')).reverse().slice(0, 25);
  const only = (id, label) => btn(label, () => { feedOnly = id; render(); }, { class: feedOnly === id ? 'on' : '', 'aria-pressed': String(feedOnly === id) });
  const talkCard = h('section', { class: 'card wtalk', 'aria-label': 'The AI Game Master and your feed' },
    h('div', { class: 'wtalk-head' },
      h('h2', { class: 'world-section-title' }, '💬 AI Game Master'),
      btn('📖 Story so far', openStory, { class: 'ghost small' }),
      h('div', { class: 'wtalk-only', role: 'group', 'aria-label': 'What to show' }, only('all', 'Everything'), only('gm', 'Just the GM'))),
    h('form', {
      class: 'world-prompt-bar',
      onsubmit: (e) => {
        e.preventDefault();
        submitPrompt(promptInput.value);
      },
    },
      promptInput,
      micBtn,
      h('button', {
        type: 'submit',
        class: 'primary',
        disabled: !!lock,
        ...(lock.startsWith('⏳') ? { 'data-cd-until': String(Number(me.lastPromptAt) + AI_PROMPT_COOLDOWN_MS), 'data-cd-prefix': '⏳ ' } : {}),
      }, lock || 'Send')),
    skillLine,
    h('div', { class: 'wtalk-ideas', 'aria-label': 'Ideas' }, promptIdeas(room, rtMobs).map((t) => btn(t.trim().replace(/:$/, '…'), () => askGm(t), { class: 'ghost small', title: 'Put this in the box' }))),
    h('div', { class: 'world-feed', tabindex: '0', 'aria-label': 'What has happened, newest first' },
      lines.length ? lines.map((f, i) => renderFeedEntry(f, { fresh: i === 0, pin: true })) : h('p', { class: 'muted small' }, 'You haven’t asked the GM anything yet. Try whatever you like: it decides if it works, and what it’ll take.')));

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

  const voiceReplayBanner = voiceQueue.state().blocked && readVoiceEnabled
    ? h('div', { class: 'world-invite-banner', role: 'status' },
        h('span', null, '🎙️ New Dungeon AI voice narration ready (browser paused autoplay before your first tap).'),
        btn('🔊 Play Voice Now', () => { ensureVoiceCtx(); voiceQueue.resume(); }, { class: 'primary small' }))
    : null;

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
    voiceReplayBanner,
    hudBanner,
    ...inviteBanners,
    city.becoming(me),
    h('div', { class: 'world-grid world-play' },
      h('div', { class: 'world-col' }, fightCard, mapCard, city.jobList(me), notesCard.render(me, roomState, now)),
      h('div', { class: 'world-col' }, stageCard, talkCard)));
}

const notesCard = createNotes({ send, ask: askGm, walkTo: (id) => { walkTo(id); }, redraw: () => render() });
const show = createShow({
  send,
  busy: (type) => optimistic.isPending(type),
  item: (id, key) => itemCard.link(id, getItemDef(world, catalog, id)?.name || id, key, getItemDef(world, catalog, id)?.rarity),
  name: (id) => getItemDef(world, catalog, id)?.name || id,
  stat: (key) => sheetCrawlerFromWorld(world, playerId, catalog).stats.find((s) => s.key === key)?.mod || 0,
  redraw: () => render(),
});

const city = createCity({
  send,
  busy: (type) => optimistic.isPending(type),
  item: (id, key) => itemCard.link(id, getItemDef(world, catalog, id)?.name || id, key, getItemDef(world, catalog, id)?.rarity),
  name: (id) => getItemDef(world, catalog, id)?.name || id,
  walkTo: (id) => { walkTo(id); },
  sheet: () => sheetCrawlerFromWorld(world, playerId, catalog),
  redraw: () => render(),
});

let lookPanel = null;

function renderSheetTab(me, sheet) {
  const rtMobs = (world.rooms?.[me.roomId]?.mobs || []).filter((m) => !m.down);
  const paperView = {
    assetBase,
    packTitle: catalog.packTitle,
    packLogo: catalog.packLogo,
    scene: { title: getRoom(me.roomId)?.title || FLOORS[floorOf(me.roomId)].name, saferoom: !!getRoom(me.roomId)?.saferoom },
    lootOpens: !!getRoom(me.roomId)?.saferoom && !!me.hudUnlocked,
    campaign: { hudLocked: !me.hudUnlocked },
    encounter: rtMobs.length ? { phase: 'act', monsters: rtMobs } : null,
  };
  const busySkill = optimistic.list().find((p) => p.type === 'world/use-skill')?.action.skillName || '';
  const paper = renderPaperSheet({
    view: paperView,
    crawler: sheet,
    page: sheetPage,
    incoming: [],
    rerollable: null,
    cooldowns: me.skillCooldowns || {},
    usedSkills: me.usedSkills || [],
    now: worldNow(),
    skillStatus: { using: busySkill, wait: me.pendingRoll ? 'Roll first' : (world.aiQueue || []).some((q) => q.crawlerId === playerId && q.status === 'pending') ? 'GM is judging' : '' },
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
  lookPanel = lookPanel || createLookPanel({ onChange: (look) => send({ type: 'world/look', look }) });
  return h('div', null, city.growth(me), lookPanel.render({ me, room: getRoom(me.roomId), resolve: (id) => getItemDef(world, catalog, id) }), paper);
}

// The world only carries the newest exchanges. Older pages are asked for one at a time, from the host's own store.
const STORY_WAIT_MS = 7000;
let storyAsk = null; // { reqId, done }
function onStoryPage(page) {
  if (page?.crawlerId !== playerId || !storyAsk || page.reqId !== storyAsk.reqId) return;
  storyAsk.done({ entries: Array.isArray(page.entries) ? page.entries : [], more: !!page.more });
}
const story = createStory({
  fetchPage: ({ who, before }) => new Promise((yes) => {
    if (localSandboxMode || !client) { yes(localSandboxMode ? { entries: collectStory(world, who), more: false } : null); return; }
    const reqId = `st-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const done = (got) => { clearTimeout(timer); if (storyAsk?.reqId === reqId) storyAsk = null; yes(got); };
    const timer = setTimeout(() => done(null), STORY_WAIT_MS);
    storyAsk = { reqId, done };
    client.sendAction({ type: 'world/story', playerId: who, before, reqId }).catch(() => done(null));
  }),
  recent: (who) => (world && who ? collectStory(world, who) : []),
  roomName: (id) => getRoom(id)?.title || 'Somewhere',
  redraw: () => render(),
});
const openStory = () => { activeTab = 'story'; story.open(playerId); render(); };
const openShow = () => { activeTab = 'show'; render(); };

/** Level and progress to the next one, in the header so it stays in view while you fight. */
function renderXpBar(me, { level, into, need, left, pct }) {
  const became = hasBecome(me); const saved = became ? pointsLeft(me) : savedPoints(me);
  xpEl.hidden = false;
  xpEl.title = `${left} XP to Level ${level + 1}. Defeat monsters to earn XP.`;
  fill(xpEl,
    h('b', { class: 'world-xp-level' }, `Level ${level}`),
    h('div', { class: 'world-xp-track', role: 'progressbar', 'aria-label': `XP to Level ${level + 1}`, 'aria-valuemin': '0', 'aria-valuemax': String(need), 'aria-valuenow': String(into) },
      h('div', { class: 'world-xp-fill', style: { width: `${pct}%` } })),
    h('span', { class: 'world-xp-text' }, `${into} / ${need} XP to Level ${level + 1}`),
    saved ? btn(became ? `💪 ${saved} points to spend` : `🔒 ${saved} points saved`, became ? () => { activeTab = 'sheet'; render(); } : openShow, { class: 'world-xp-chip', title: became ? 'Press to choose which stats to raise.' : 'Stat points from your levels. They unlock on the Third Floor. Press to read more.' }) : null,
    hasFame(me) ? btn(`👁 ${crowd(watchingNow(me.fame, worldNow()))} watching`, openShow, { class: 'world-xp-chip is-live', title: `${crowd(me.fame.followers)} followers. Press to see The Show.` }) : null);
}

function renderPartyTab(me) {
  const now = worldNow();
  const roster = worldRosterSummary(world, playerId, now);
  const party = me.partyId ? world.parties?.[me.partyId] : null;
  const fog = effectiveFog(world, playerId);
  const sharedRooms = [...fog.discovered.entries()].filter(([, v]) => v.shared);

  const chatInput = h('input', {
    type: 'text',
    value: chatDraft,
    placeholder: party ? `Message ${party.name}…` : 'Join or create a party to chat',
    disabled: !party,
    dataset: { draft: '1' },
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
        ? `Party Map Sync Active: ${placesFound(fog, FLOORS[floorOf(me.roomId)])} of ${FLOORS[floorOf(me.roomId)].rooms.length} places found on ${FLOORS[floorOf(me.roomId)].name} (${sharedRooms.length} revealed by teammates). Online teammates appear live on your Dungeon Map.`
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
    h('h2', { class: 'world-section-title' }, `🧭 Crawlers (${roster.length})`),
    h('div', { class: 'world-action-list', style: { marginBottom: '14px' } },
      roster.map((c) => h('div', { class: 'world-roster-row' },
        h('div', null,
          h('span', { class: `wdot${c.online ? ' on' : ''}`, style: { marginRight: '6px' } }),
          h('b', null, c.name),
          c.id === playerId ? h('span', { class: 'pill small', style: { marginLeft: '6px' } }, 'You') : null,
          h('div', { class: 'muted small' }, `Level ${c.level} · ${c.online ? 'Online' : 'Offline'} · ${c.roomTitle}, Floor ${c.floor} · ${c.kills} kills`)),
        c.id !== playerId && !c.sameParty
          ? btn('Invite to Party', () => send({ type: 'world/party-invite', targetId: c.id }), { class: 'ghost small' })
          : (c.sameParty && c.id !== playerId ? h('span', { class: 'pill ok small' }, 'In Your Party') : null)))),
    h('h3', { class: 'world-section-title', style: { fontSize: '0.95rem' } }, '📢 Server-Wide Dungeon AI Ticker'),
    h('div', { class: 'world-ticker-log' },
      [...(world.ticker || [])].reverse().slice(0, 12).map((t) => h('div', { class: `world-feed-item kind-${t.kind || 'system'}` }, t.text))));

  return h('div', { class: 'world-grid-equal' }, partyCard, rosterCard);
}

function render() {
  drawSoon(); // now, or right after the button being pressed gets its click
}
function redraw() {
  keepPlace(appEl, draw);
  itemCard.sync(appEl);
}

function draw() {
  xpEl.hidden = true; // shown again below once there is a crawler to show it for
  lastRenderSig = computeRenderSignature(world);
  updateClockOnly();
  connPill.textContent = localSandboxMode
    ? 'Sample Preview'
    : (connState === 'online' ? '● Live World' : connState);

  const updateBanner = renderUpdateBanner();
  const toastEl = toastMsg ? h('div', { class: 'world-toast', role: 'status' }, toastMsg) : null;

  if (worldIsCloud() && !world && !client) {
    hud.hide();
    if (switchBtn) switchBtn.hidden = true;
    fill(appEl, updateBanner, toastEl, renderCloudJoinGate());
    return;
  }

  if (!world) {
    hud.hide();
    if (switchBtn) switchBtn.hidden = true;
    fill(appEl, updateBanner, toastEl, h('section', { class: 'card' },
      h('h2', null, connState === 'closed' ? 'World is Currently Closed' : 'Connecting to Crawl World…'),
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
    hud.hide();
    if (switchBtn) switchBtn.hidden = true;
    fill(appEl, updateBanner, toastEl, renderCharacterPicker());
    return;
  }

  const sheet = sheetCrawlerFromWorld(world, playerId, catalog);
  renderXpBar(me, sheet.xpProgress);
  if (switchBtn) {
    switchBtn.hidden = false;
    switchBtn.className = showSwitchDrawer ? 'primary small' : 'ghost small';
  }
  hud.update({ id: me.id || playerId, me, gold: sheet.gold, hold: fightStage.holdsDamage() });

  const switchPanel = renderSwitchDevicePanel(me);
  const inviteCount = (me.pendingInvites || []).length;
  const calls = show.calls(me, worldNow());
  const tabs = h('nav', { class: 'world-tabs', 'aria-label': 'Persistent World views' },
    btn('🗺️ Dungeon & Map', () => { activeTab = 'dungeon'; render(); }, { class: `world-tab${activeTab === 'dungeon' ? ' on' : ''}` }),
    btn('📄 Character Sheet', () => { activeTab = 'sheet'; render(); }, { class: `world-tab${activeTab === 'sheet' ? ' on' : ''}` }),
    btn('📖 Story', openStory, { class: `world-tab${activeTab === 'story' ? ' on' : ''}` }),
    btn(`📺 The Show${calls ? ` (${calls})` : ''}`, openShow, { class: `world-tab${activeTab === 'show' ? ' on' : ''}` }),
    btn(`👥 Party & Chat${inviteCount ? ` (${inviteCount})` : ''}`, () => { activeTab = 'party'; render(); }, { class: `world-tab${activeTab === 'party' ? ' on' : ''}` }));

  let body;
  if (activeTab === 'sheet') body = renderSheetTab(me, sheet);
  else if (activeTab === 'story') {
    if (story.who === playerId) body = story.render(me.name);
    else { body = h('p', { class: 'muted small' }, 'Opening your story…'); queueMicrotask(() => story.open(playerId)); } // they've just switched crawler
  }
  else if (activeTab === 'show') body = show.tab(me, worldNow());
  else if (activeTab === 'party') body = renderPartyTab(me);
  else body = renderDungeonTab(me, sheet);

  fill(appEl, updateBanner, toastEl, switchPanel, tabs, city.leaving(world, worldNow()), city.challenge(world, me, activeTab === 'dungeon' ? null : () => { activeTab = 'dungeon'; render(); }), renderStatus(me), activeTab === 'dungeon' || activeTab === 'story' ? null : renderLatest(me), body);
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
    onStory: onStoryPage,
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

  setInterval(() => { if (updateClockOnly()) render(); }, 1000);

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
