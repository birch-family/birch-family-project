// 24/7 GM Laptop Host Dashboard for Crawl World (crawl/world-host.html).
// Keeps the world alive, auto-renews the Firebase relay every 45 min (0 download bytes),
// persists to localStorage (+ JSON backup/restore & schema migration), collects Host + Player
// debug logs (downloadable & shipped via nightlog.js for `node crawl/logs.mjs fetch`),
// detects newly deployed versions on GitHub Pages, and runs the 24/7 Gemini AI GM queue.

import { createGamepadMenuNav } from '../../../shared/gamepad-nav.js';
import { REPO_VERSION, applyVersionPills } from '../../../shared/version.js';
import { h, btn, fill, keepAwake } from '../ui.js';
import { AI_GM_MODELS, callGeminiAiGm, callGeminiLiveTts, packWavForRelayChunks, testGeminiKey } from '../aigm.js';
import { createNightLog } from '../nightlog.js';
import { FLOORS, floorClosesAt, formatCollapseCountdown, getRoom, openFloor } from './map.js';
import { musterFor } from './descent.js';
import { crowd } from './fame.js';
import {
  createWorld,
  migrateWorld,
  slimWorld,
  reduceWorld,
  buildWorldCatalog,
  buildWorldAiRequest,
  worldRosterSummary,
  applyWorldTimeTick,
  enforceLoadouts,
  recordRefusal,
  fallbackOutcomeRuling,
  PLAYER_ACTIONS,
} from './state.js';
import { takeKeysFromAddress } from '../cloud-config.js';
import {
  worldIsCloud,
  VERSION_POLL_MS,
  loadWorldPack,
  loadSavedHostWorld,
  saveHostWorld,
  loadSavedBlueprints,
  saveBlueprints,
  startWorldHostTransport,
  fetchLatestRepoVersion,
} from './net.js';
import { createWorldMap } from './map-view.js';
import { guardPresses } from './press-guard.js';
import { createStoryStore } from './story-store.js';
import { createStory } from './story-ui.js';
import { storyPage } from './story.js';

window.__crawlWorldBooted = true;
applyVersionPills();
takeKeysFromAddress();
keepAwake();

const AI_KEY_STORAGE = 'crawl-ai-gm-key';
const AI_CFG_STORAGE = 'crawl-world-ai-cfg-v1';
const AI_USAGE_STORAGE = 'crawl-world-ai-usage-v1';
const DEFAULT_WORLD_AI_MODEL = 'gemini-4-hydrogen';
const LOG_RING_KEY = 'crawl-world-logs-v1';
const MAX_LOCAL_LOGS = 1200;

const appEl = document.getElementById('hostApp');
const clockEl = document.getElementById('hostClock');
const onlinePill = document.getElementById('hostOnlinePill');
const modePill = document.getElementById('hostModePill');
const bugBtn = document.getElementById('hostBugBtn');

const drawSoon = guardPresses(() => draw());
let catalog = buildWorldCatalog();
let assetBase = 'demo/';
let world = (() => {
  const w = migrateWorld(loadSavedHostWorld() || createWorld());
  const savedBps = loadSavedBlueprints();
  if (savedBps.length) {
    const ids = new Set((w.blueprints || []).map((b) => b.id));
    for (const bp of savedBps) {
      if (bp?.id && bp?.draft && !ids.has(bp.id)) w.blueprints.push(bp);
    }
    w.blueprints = w.blueprints.slice(0, 24);
  }
  return w;
})();
// Everyone's story, whole, kept on this computer. The world only remembers the newest lines.
const stories = createStoryStore();
const keepStories = () => stories.sync(world).catch(() => {});
const storyView = createStory({
  fetchPage: async ({ who, before }) => { await stories.ready(); return storyPage(stories.entries(who), { before }); },
  recent: (who) => (who ? stories.entries(who).slice(-30) : []),
  roomName: (id) => getRoom(id)?.title || 'Somewhere',
  redraw: () => render(),
});
let transport = null;
let nightLog = null;
let netStatus = { state: 'starting', closed: false, mode: worldIsCloud() ? 'cloud' : 'demo', code: '…', inviteUrl: '', expires: 0, nextRenewAt: 0 };
let latestVersion = REPO_VERSION;
let selectedRoomId = 'hallway';
const worldMap = createWorldMap({ onPick: (id) => { selectedRoomId = id; render(); } });
let mapFloor = 1; // the floor the host's map is showing
let aiBusy = false;
let aiTestBusy = false;
let aiTestMsg = '';
let ttsTestBusy = false;
let lastTtsStatus = '';
let aiRetryCount = 0;
let aiRetryTimer = null;
let lastAiError = '';
let gmReplyForId = null;
let gmReplyDraft = '';
let statusFlash = '';

let localLogs = (() => {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOG_RING_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.slice(-MAX_LOCAL_LOGS) : [];
  } catch {
    return [];
  }
})();

function recordLogs(entries, { fromScreen = false } = {}) {
  const list = Array.isArray(entries) ? entries : [entries];
  if (!list.length) return;
  let hasBugOrErr = false;
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const clean = { t: e.t || new Date().toISOString(), page: e.page || 'world-host', ...e };
    localLogs.push(clean);
    if (clean.lvl === 'bug' || clean.lvl === 'error') hasBugOrErr = true;
  }
  if (localLogs.length > MAX_LOCAL_LOGS) localLogs = localLogs.slice(-MAX_LOCAL_LOGS);
  try { localStorage.setItem(LOG_RING_KEY, JSON.stringify(localLogs)); } catch { /* quota */ }
  nightLog?.add(list, { fromScreen });
  if (hasBugOrErr && nightLog) nightLog.save();
}

function hostLog(ev, data = {}, lvl = 'info') {
  recordLogs([{ t: new Date().toISOString(), page: 'world-host', lvl, ev, ver: REPO_VERSION, ...data }]);
}

let aiCfg = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(AI_CFG_STORAGE) || 'null');
    if (saved) {
      return {
        enabled: !!saved.enabled,
        model: AI_GM_MODELS.some((m) => m.id === saved.model) ? saved.model : DEFAULT_WORLD_AI_MODEL,
        liveVoice: saved.liveVoice !== undefined ? !!saved.liveVoice : true,
      };
    }
  } catch { /* */ }
  const hasKey = !!getAiKey();
  return { enabled: hasKey, model: DEFAULT_WORLD_AI_MODEL, liveVoice: true };
})();

let aiUsage = (() => {
  try {
    const u = JSON.parse(localStorage.getItem(AI_USAGE_STORAGE) || 'null');
    if (u && typeof u === 'object') return { calls: Number(u.calls) || 0, inputTokens: Number(u.inputTokens) || 0, outputTokens: Number(u.outputTokens) || 0, costUsd: Number(u.costUsd) || 0 };
  } catch { /* */ }
  return { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
})();

function recordAiUsage(usage, costUsd) {
  aiUsage.calls += 1;
  aiUsage.inputTokens += Number(usage?.inputTokens) || 0;
  aiUsage.outputTokens += Number(usage?.outputTokens) || 0;
  aiUsage.costUsd = Number((aiUsage.costUsd + (Number(costUsd) || 0)).toFixed(6));
  try { localStorage.setItem(AI_USAGE_STORAGE, JSON.stringify(aiUsage)); } catch { /* */ }
}

function getAiKey() {
  try { return localStorage.getItem(AI_KEY_STORAGE) || ''; } catch { return ''; }
}

function saveAiKey(k) {
  try {
    if (k) localStorage.setItem(AI_KEY_STORAGE, k.trim());
    else localStorage.removeItem(AI_KEY_STORAGE);
  } catch { /* */ }
}

function saveAiCfg() {
  try { localStorage.setItem(AI_CFG_STORAGE, JSON.stringify(aiCfg)); } catch { /* */ }
}

function flash(msg) {
  statusFlash = msg;
  render();
  setTimeout(() => { if (statusFlash === msg) { statusFlash = ''; render(); } }, 3800);
}

function broadcastCatalog() {
  if (!transport || netStatus.closed) return;
  transport.publishCatalog?.({
    packTitle: catalog.packTitle,
    packLogo: catalog.packLogo,
    sceneImages: catalog.sceneImages || {},
    assetBase,
    pregens: catalog.pregens,
    items: [...catalog.items.values()],
    builder: catalog.builder || null,
    at: Date.now(),
  }).catch(() => {});
}

function broadcastSnapshot() {
  saveHostWorld(world);
  if (Array.isArray(world.blueprints)) saveBlueprints(world.blueprints);
  if (!transport || netStatus.closed) return;
  transport.publish({
    world: slimWorld(world),
    packTitle: catalog.packTitle,
    packLogo: catalog.packLogo,
    assetBase,
    hostVersion: REPO_VERSION,
    latestVersion,
    at: Date.now(),
  }).catch(() => {});
}

function dispatchHost(action) {
  const res = reduceWorld(world, action, { catalog, now: Date.now() });
  if (res.ok) {
    world = res.world;
    if (action?.type !== 'world/heartbeat') {
      hostLog('action', { type: action?.type, playerId: action?.playerId || null, note: res.note || '' });
    }
    if (res.silent) {
      // Quiet heartbeat (player already online, nothing healed): save locally without Firebase egress!
      saveHostWorld(world);
    } else {
      keepStories();
      broadcastSnapshot();
      render();
      pumpAiQueue();
    }
  } else {
    hostLog('action', { type: action?.type, playerId: action?.playerId || null, refused: res.error || 'refused' }, 'warn');
  }
  return res;
}

/** Send a crawler a page of their own story. */
async function sendStory({ playerId, before, reqId }) {
  if (!world.crawlers?.[playerId]) return;
  await stories.ready();
  transport?.publishStory?.({ crawlerId: playerId, reqId: String(reqId || '').slice(0, 40), ...storyPage(stories.entries(playerId), { before: String(before || '') }) });
}

/** A request from a player's device: only the things players may do, and a refusal goes back to them. */
function onPlayerAction(action) {
  const type = String(action?.type || '');
  if (type === 'world/story') { sendStory(action); return; }
  if (!PLAYER_ACTIONS.has(type)) {
    hostLog('action', { type: type.slice(0, 40), playerId: action?.playerId || null, refused: 'not a player action' }, 'warn');
    return;
  }
  const res = dispatchHost(action);
  if (res.ok) return;
  const told = recordRefusal(world, action, res.error);
  if (told !== world) { world = told; broadcastSnapshot(); }
}

// One clip at a time: two rulings close together must reach players whole and in order.
let voiceLine = Promise.resolve();
const queueGeminiVoice = (clip) => { voiceLine = voiceLine.then(() => streamGeminiVoice(clip)).catch(() => {}); return voiceLine; };

/** Synthesize and stream a real Gemini Live TTS voice clip to the player's browser (API key never leaves Host). */
async function streamGeminiVoice({ apiKey, queueId, crawlerId, title = '', text = '' }) {
  if (!aiCfg.liveVoice || !apiKey || !text || !transport?.publishTts) return;
  const isMordecai = /mordecai|guide/i.test(title);
  const voice = isMordecai ? 'charon' : 'laomedeia';
  const style = isMordecai
    ? 'Weathered, gruff, practical alien Game Guide speaking warmly to a crawler.'
    : 'Sardonic, gleeful, darkly funny sci-fi Dungeon AI reality-TV showrunner voice.';
  const t0 = Date.now();
  try {
    const tts = await callGeminiLiveTts({ apiKey, text, voice, style });
    if (!tts.ok || !tts.bytes) {
      lastTtsStatus = `⚠️ Voice error: ${tts.error || 'TTS failed'}`;
      hostLog('ai-tts-error', { error: tts.error || 'TTS failed', ms: Date.now() - t0, crawlerId }, 'warn');
      render();
      return { ok: false, error: tts.error || 'TTS failed' };
    }
    const packed = packWavForRelayChunks(tts.bytes, { targetRate: 16000, maxChunkBytes: 120000, maxChunks: 12 });
    if (!packed || !packed.chunks.length) return { ok: false, error: 'Could not pack WAV audio' };
    await transport.publishTts({
      id: `${queueId}-${Date.now()}`,
      crawlerId,
      title,
      mime: packed.mime,
      sampleRate: packed.sampleRate,
      bits: packed.bits,
      chunks: packed.chunks,
      at: Date.now(),
    });
    lastTtsStatus = `✓ Streamed ${packed.durationSec}s ${voice} voice (${packed.chunks.length} chunk${packed.chunks.length === 1 ? '' : 's'}, ${packed.sampleRate} Hz 16-bit)`;
    hostLog('ai-tts', { model: tts.model, ms: Date.now() - t0, bytes: packed.totalBytes, chunks: packed.chunks.length, dur: packed.durationSec, rate: packed.sampleRate, crawlerId });
    render();
    return { ok: true, durationSec: packed.durationSec };
  } catch (e) {
    const err = e?.message || String(e);
    lastTtsStatus = `⚠️ Voice error: ${err}`;
    hostLog('ai-tts-error', { error: err, ms: Date.now() - t0, crawlerId }, 'warn');
    render();
    return { ok: false, error: err };
  }
}

/** Process the next (or a specific) pending player prompt or settled roll via Gemini (with auto-retry on 503 spikes). */
async function pumpAiQueue({ manual = false, queueId = null } = {}) {
  if (aiBusy) return;
  if (!manual && !aiCfg.enabled) return;
  const apiKey = getAiKey();
  if (!apiKey) {
    if (manual) {
      lastAiError = 'Paste and save your AIza… Gemini API key above first (or use Reply as GM).';
      render();
    }
    return;
  }
  // Auto-dismiss orphan prompts whose crawler no longer exists so stale entries never block the queue
  const orphan = (world.aiQueue || []).find((q) => q.status === 'pending' && !world.crawlers?.[q.crawlerId]);
  if (orphan) {
    dispatchHost({ type: 'world/ai-dismiss', queueId: orphan.id });
    return;
  }
  const next = queueId
    ? (world.aiQueue || []).find((q) => q.id === queueId && q.status === 'pending')
    : (world.aiQueue || []).find((q) => q.status === 'pending');
  if (!next) { aiRetryCount = 0; return; }

  clearTimeout(aiRetryTimer);
  aiBusy = true;
  lastAiError = '';
  render();
  const t0 = Date.now();
  try {
    const req = buildWorldAiRequest(world, next, catalog);
    const res = await callGeminiAiGm({
      apiKey,
      model: aiCfg.model,
      ...req,
    });
    if (res.ok && res.data) {
      aiRetryCount = 0;
      recordAiUsage(res.usage, res.costUsd);
      hostLog('ai-gm', { model: res.model, ms: Date.now() - t0, decision: res.data.decision, crawlerId: next.crawlerId, costUsd: res.costUsd || 0, tokens: res.usage?.totalTokens || 0 });
      const applied = dispatchHost({
        type: 'world/ai-apply',
        queueId: next.id,
        crawlerId: next.crawlerId,
        ruling: res.data,
        meta: { source: 'gemini', model: res.model },
      });
      // Speak what was ruled, which isn't always what the model said.
      if (aiCfg.liveVoice && applied.ok && applied.narration) {
        queueGeminiVoice({ apiKey, queueId: next.id, crawlerId: next.crawlerId, title: applied.title, text: applied.narration });
      }
    } else {
      lastAiError = res.error || 'Gemini AI GM call failed.';
      hostLog('ai-gm-error', { error: lastAiError, ms: Date.now() - t0, crawlerId: next.crawlerId }, 'error');
      if (res.retryable && aiCfg.enabled && aiRetryCount < 3) {
        const waitSec = [6, 15, 30][aiRetryCount] || 30;
        aiRetryCount += 1;
        lastAiError += ` (auto-retrying in ${waitSec}s…)`;
        aiRetryTimer = setTimeout(() => pumpAiQueue(), waitSec * 1000);
      } else if (next.kind === 'outcome' && !manual) {
        // The dice have been rolled, so don't leave the player waiting on a GM that isn't answering.
        aiRetryCount = 0;
        dispatchHost({ type: 'world/ai-apply', queueId: next.id, crawlerId: next.crawlerId, ruling: fallbackOutcomeRuling(next), meta: { source: 'gemini', model: 'offline' } });
      }
    }
  } catch (e) {
    lastAiError = e?.message || String(e);
    hostLog('ai-gm-error', { error: lastAiError, ms: Date.now() - t0, crawlerId: next.crawlerId }, 'error');
  } finally {
    aiBusy = false;
    render();
    if (!lastAiError && (world.aiQueue || []).some((q) => q.status === 'pending')) {
      setTimeout(() => pumpAiQueue(), 400);
    }
  }
}

/** Send a direct custom narration/ruling written by the human GM for a queued prompt. */
function sendHumanGmReply(qItem, text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  gmReplyForId = null;
  gmReplyDraft = '';
  lastAiError = '';
  dispatchHost({
    type: 'world/ai-apply',
    queueId: qItem.id,
    crawlerId: qItem.crawlerId,
    ruling: {
      decision: 'resolve',
      title: 'Game Master',
      narration: clean,
      effects: [],
    },
    meta: { source: 'gm' },
  });
}

function formatShortTime(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

/** Whatever time has done: heals, respawns, floors closing. Sent out only when something really changed. */
function tickWorld() {
  const changed = applyWorldTimeTick(world, Date.now());
  if (changed) {
    keepStories();
    broadcastSnapshot();
    render();
  }
}

function updateClockOnly() {
  const now = Date.now();
  const open = openFloor(world, now); // the next one to go
  const cd = formatCollapseCountdown(floorClosesAt(world, open), now);
  clockEl.textContent = cd.collapsed ? '💥 EVERY FLOOR HAS CLOSED' : `⏳ Floor ${open} closes: ${cd.text}`;
  clockEl.className = `world-clock-pill${cd.collapsed ? ' collapsed' : ''}`;

  const roster = worldRosterSummary(world, null, now);
  const onlineCount = roster.filter((r) => r.online).length;
  onlinePill.textContent = `${onlineCount} / ${roster.length} online`;
}

function downloadBackup() {
  const blob = new Blob([JSON.stringify({ ...world, stories: stories.dump() }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `crawl-world-${world.id}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function downloadLogs() {
  const body = localLogs.map((e) => JSON.stringify(e)).join('\n') + (localLogs.length ? '\n' : '');
  const blob = new Blob([body], { type: 'application/x-ndjson' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `crawl-world-logs-${world.id}.jsonl`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function triggerRestoreBackup() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || !parsed.crawlers) {
        flash('Invalid backup file (missing crawlers).');
        return;
      }
      const { stories: savedStories, ...savedWorld } = parsed;
      world = migrateWorld(savedWorld, { now: Date.now() });
      enforceLoadouts(world, catalog);
      await stories.restore(world, savedStories);
      hostLog('restore-backup', { worldId: world.id, crawlers: Object.keys(world.crawlers).length });
      broadcastSnapshot();
      render();
      flash(`Restored world backup (${Object.keys(world.crawlers).length} crawlers)!`);
    } catch (e) {
      flash(`Restore failed: ${e?.message || e}`);
    }
  };
  input.click();
}

async function checkForUpdate() {
  if (!worldIsCloud()) return;
  const v = await fetchLatestRepoVersion();
  if (v && v !== latestVersion) {
    latestVersion = v;
    hostLog('update-detected', { current: REPO_VERSION, latest: v });
    broadcastSnapshot();
    render();
  }
}

function render() {
  drawSoon();
}

function draw() {
  updateClockOnly();
  const now = Date.now();
  const roster = worldRosterSummary(world, null, now);
  const pendingAi = (world.aiQueue || []).filter((q) => q.status === 'pending');
  const resolvedAi = (world.aiQueue || []).filter((q) => q.status === 'done').slice(-8).reverse();
  const parties = Object.values(world.parties || {});
  const selRoom = getRoom(selectedRoomId);
  const selMobs = world.rooms?.[selectedRoomId]?.mobs || [];
  const logSt = nightLog?.status?.();

  modePill.textContent = netStatus.closed
    ? '⏹ World Closed'
    : netStatus.mode === 'cloud'
      ? (netStatus.state === 'online' ? '● 24/7 Cloud Live' : `Cloud (${netStatus.state})`)
      : 'Sample Mode (Local Tabs)';

  const updateBanner = latestVersion && latestVersion !== REPO_VERSION
    ? h('div', { class: 'world-update-banner', role: 'status' },
        h('span', null,
          h('b', null, `✨ Update ready (${REPO_VERSION} → ${latestVersion})`),
          ' — Reloading patches the host without losing player progress, map rooms, or your invite code.'),
        btn('🔄 Reload Host to Patch', () => {
          saveHostWorld(world);
          nightLog?.save?.();
          const u = new URL(location.href);
          u.searchParams.set('v', latestVersion);
          location.replace(u.toString());
        }, { class: 'primary small' }))
    : null;

  // Card 1: 24/7 Server Controls, Backup/Restore & Debug Logs
  const serverCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' },
      '🖥️ 24/7 Server & Invites',
      h('span', { class: `pill${netStatus.closed ? '' : ' ok'}` }, netStatus.closed ? 'Closed' : (netStatus.state === 'online' ? 'Live' : netStatus.state))),
    h('p', { class: 'muted small' },
      netStatus.mode === 'cloud'
        ? 'No need to add hours: the relay auto-renews every 45 min (0 download bytes) until you click Close World or the 6-day Floor Collapse finishes. Safe Room extraction (1 HP) is active.'
        : 'Running locally via BroadcastChannel (zero network calls). Open Player Client in another tab to test multi-player parties, shared fog-of-war & logs!'),
    h('div', { class: 'row wrap', style: { alignItems: 'center', gap: '12px', margin: '10px 0' } },
      h('div', null,
        h('div', { class: 'muted small' }, '4-Char World Code'),
        h('div', { class: 'world-code-badge', id: 'hostWorldCode' }, netStatus.code || '----')),
      h('div', { class: 'row wrap', style: { gap: '8px' } },
        btn('📋 Copy Invite Link', async () => {
          try { await navigator.clipboard.writeText(netStatus.inviteUrl || location.href); flash('Invite link copied!'); } catch { flash(netStatus.inviteUrl || 'Ready'); }
        }, { class: 'primary' }),
        netStatus.closed
          ? btn('▶ Reopen World', async () => {
              await transport?.reopenWorld?.();
              hostLog('world-reopened');
              broadcastSnapshot();
              flash('World reopened with the same invite link & code!');
            }, { class: 'primary' })
          : btn('⏹ Close World', async () => {
              if (!confirm('Close this world for now? Progress and your invite code stay saved so you can Reopen anytime.')) return;
              hostLog('world-closed');
              await nightLog?.save?.();
              await transport?.closeWorld?.();
              flash('World closed. Progress saved — click Reopen World anytime.');
            }, { class: 'ghost' }))),
    h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '8px' } },
      btn('⬇️ Download Backup', downloadBackup, { class: 'ghost small' }),
      btn('⬆️ Restore Backup', triggerRestoreBackup, { class: 'ghost small' }),
      btn(`📋 Download Logs (${localLogs.length})`, downloadLogs, { class: 'ghost small' }),
      nightLog
        ? btn(`📤 Ship Logs${logSt?.waiting ? ` (${logSt.waiting})` : ''}`, async () => {
            const r = await nightLog.save();
            flash(r?.message || 'Logs shipped.');
          }, { class: 'ghost small' })
        : null,
      btn('🔁 Reset World', () => {
        if (confirm('Start a brand-new world from Floor One? Active crawlers & parties reset, while your saved Custom Crawler Blueprints are preserved!')) {
          clearTimeout(aiRetryTimer);
          aiRetryCount = 0;
          lastAiError = '';
          gmReplyForId = null;
          gmReplyDraft = '';
          dispatchHost({ type: 'world/reset', keepBlueprints: world.blueprints || loadSavedBlueprints() });
          flash('Fresh world created (blueprints preserved)!');
        }
      }, { class: 'ghost small' })),
    statusFlash ? h('p', { class: 'small', style: { color: '#22c55e', margin: '8px 0 0', fontWeight: '700' } }, statusFlash) : null);

  // Card 2: 24/7 AI Game Master (uses non-password paste input so Chrome never autofills `••••`!)
  const keyVal = getAiKey();
  const keyValidFormat = keyVal.length >= 20 && keyVal.startsWith('AIza');
  const maskedKey = keyVal ? `${keyVal.slice(0, 6)}…${keyVal.slice(-4)} (${keyVal.length} chars)` : '';
  const keyInput = h('input', {
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    name: 'gemini-api-key-paste',
    value: '',
    placeholder: keyVal ? `Key saved (${maskedKey}) — paste new AIza… key to replace` : 'Paste your AIza… Gemini API key',
    'aria-label': 'Paste Gemini API key',
    style: { flex: '1 1 200px', minHeight: '36px', padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)' },
  });
  const modelSel = h('select', {
    'aria-label': 'Gemini AI GM model',
    onchange: (e) => { aiCfg.model = e.target.value; saveAiCfg(); },
    style: { minHeight: '36px', padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)' },
  }, AI_GM_MODELS.map((m) => h('option', { value: m.id, selected: aiCfg.model === m.id }, m.label)));

  const aiCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' },
      '🤖 24/7 AI Game Master',
      h('span', { class: `pill${aiCfg.enabled && keyValidFormat ? ' ok' : ''}` }, aiBusy ? 'Thinking…' : (aiCfg.enabled && keyVal ? 'Auto 24/7 ON' : `${pendingAi.length} queued`))),
    h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center', marginBottom: '6px' } },
      keyInput,
      btn('Save Key', () => {
        const nextK = keyInput.value.trim();
        if (!nextK) { flash('Paste an AIza… key first (or click Clear to remove).'); return; }
        saveAiKey(nextK);
        keyInput.value = '';
        aiRetryCount = 0;
        lastAiError = '';
        aiCfg.enabled = true;
        saveAiCfg();
        flash(nextK.startsWith('AIza') ? 'Gemini API key saved — 24/7 AI GM ready!' : 'Saved key (note: Gemini keys usually start with AIza…).');
        pumpAiQueue();
      }, { class: 'ghost small' }),
      keyVal
        ? btn(aiTestBusy ? 'Testing…' : '🧪 Test Key', async () => {
            aiTestBusy = true;
            aiTestMsg = '';
            render();
            const r = await testGeminiKey({ apiKey: getAiKey(), model: aiCfg.model });
            aiTestBusy = false;
            aiTestMsg = r.ok ? `✓ Connected (${r.model}): “${r.reply}”` : `✗ ${r.error}`;
            render();
          }, { class: 'ghost small', disabled: aiTestBusy })
        : null,
      keyVal
        ? btn('Clear', () => {
            saveAiKey('');
            aiTestMsg = '';
            lastAiError = '';
            flash('Gemini key cleared.');
          }, { class: 'ghost small' })
        : null),
    keyVal
      ? h('div', { class: 'small', style: { marginBottom: '8px', color: keyValidFormat ? '#22c55e' : '#f59e0b' } },
          keyValidFormat ? `✓ Saved key: ${maskedKey}` : `⚠️ Saved key looks unusual (${maskedKey}) — Gemini keys start with AIza…`)
      : null,
    aiTestMsg ? h('div', { class: 'small', style: { marginBottom: '8px', color: aiTestMsg.startsWith('✓') ? '#22c55e' : 'var(--accent)' } }, aiTestMsg) : null,
    h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center', marginBottom: '8px' } },
      modelSel,
      btn(aiCfg.enabled ? '⏸ Pause Auto AI' : '▶ Enable 24/7 Auto AI', () => {
        aiCfg.enabled = !aiCfg.enabled;
        saveAiCfg();
        render();
        if (aiCfg.enabled) pumpAiQueue();
      }, { class: aiCfg.enabled ? 'primary small' : 'ghost small' }),
      btn(aiCfg.liveVoice ? '🎙️ Gemini Voice ON' : '🔇 Gemini Voice OFF', () => {
        aiCfg.liveVoice = !aiCfg.liveVoice;
        saveAiCfg();
        render();
      }, { class: aiCfg.liveVoice ? 'small on' : 'ghost small', 'aria-pressed': String(!!aiCfg.liveVoice), title: 'Stream real Gemini Live TTS narration to player browsers (API key stays on Host)' }),
      keyVal && aiCfg.liveVoice
        ? btn(ttsTestBusy ? '🔊 Testing…' : '🔊 Test Voice', async () => {
            ttsTestBusy = true;
            lastTtsStatus = 'Synthesizing live Gemini test voice…';
            render();
            await queueGeminiVoice({
              apiKey: getAiKey(),
              queueId: 'test',
              crawlerId: null,
              title: 'Dungeon AI',
              text: 'Welcome to Floor One, crawlers. Try not to die immediately.',
            });
            ttsTestBusy = false;
            render();
          }, { class: 'ghost small', disabled: ttsTestBusy, title: 'Send a short live Gemini voice test to connected player screens' })
        : null),
    lastTtsStatus ? h('div', { class: 'small', style: { marginBottom: '8px', color: lastTtsStatus.startsWith('✓') ? '#22c55e' : 'var(--accent)' } }, lastTtsStatus) : null,
    h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' } },
      h('span', { class: 'muted small' }, `💰 Est. Spend: $${aiUsage.costUsd.toFixed(2)} / $10.00 (${aiUsage.calls} call${aiUsage.calls === 1 ? '' : 's'})`),
      aiUsage.calls > 0
        ? btn('Reset Meter', () => {
            aiUsage = { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
            try { localStorage.setItem(AI_USAGE_STORAGE, JSON.stringify(aiUsage)); } catch { /* */ }
            render();
          }, { class: 'ghost small' })
        : null),
    lastAiError ? h('p', { class: 'small', style: { color: 'var(--accent)', margin: '0 0 8px' } }, `⚠️ ${lastAiError}`) : null,
    pendingAi.length
      ? h('div', { class: 'world-action-list' }, pendingAi.slice(0, 6).map((q) => {
          const isReplying = gmReplyForId === q.id;
          const replyIn = isReplying
            ? h('input', {
                type: 'text',
                value: gmReplyDraft,
                placeholder: `Write Dungeon AI / GM reply to ${q.crawlerName}…`,
                'aria-label': `Reply to ${q.crawlerName}`,
                oninput: (e) => { gmReplyDraft = e.target.value; },
                style: { flex: '1 1 180px', minHeight: '34px', padding: '5px 9px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)' },
              })
            : null;
          return h('div', { class: 'world-ai-pending-wrap' },
            h('div', { class: 'world-poi-row' },
              h('div', null,
                h('b', null, q.crawlerName),
                ' ',
                h('span', { class: 'muted small' }, `(${getRoom(q.roomId)?.title || q.roomId}${q.createdAt ? ` · ${formatShortTime(q.createdAt)}` : ''})`),
                h('div', { class: 'small' }, q.kind === 'outcome' ? `🎲 Rolled ${q.total} vs DC ${q.difficulty} for ${q.label}` : `“${q.text}”`)),
              h('div', { class: 'row wrap', style: { gap: '6px' } },
                btn(aiBusy ? 'Thinking…' : '🤖 Run AI GM', () => { aiRetryCount = 0; pumpAiQueue({ manual: true, queueId: q.id }); }, { class: 'primary small', disabled: aiBusy }),
                btn(isReplying ? 'Cancel' : '✍️ Reply as GM', () => {
                  gmReplyForId = isReplying ? null : q.id;
                  gmReplyDraft = '';
                  render();
                }, { class: 'ghost small' }),
                btn('✕', () => {
                  lastAiError = '';
                  if (gmReplyForId === q.id) { gmReplyForId = null; gmReplyDraft = ''; }
                  dispatchHost({ type: 'world/ai-dismiss', queueId: q.id });
                }, { class: 'ghost small', 'aria-label': 'Dismiss prompt', title: 'Dismiss prompt' }))),
            isReplying
              ? h('form', {
                  class: 'world-ai-reply-box',
                  onsubmit: (e) => {
                    e.preventDefault();
                    sendHumanGmReply(q, replyIn.value);
                  },
                },
                  replyIn,
                  h('button', { type: 'submit', class: 'primary small' }, 'Send Reply'))
              : null);
        }))
      : h('p', { class: 'muted small', style: { margin: 0 } }, 'No pending player prompts. Incoming typed & voice actions appear here and resolve automatically when Auto AI is ON.'),
    resolvedAi.length
      ? h('div', { class: 'world-ai-history' },
          h('div', { class: 'world-ai-history-head' },
            h('b', { class: 'small' }, `📜 Recent AI GM Resolutions (${resolvedAi.length})`)),
          resolvedAi.map((q) => {
            const r = q.resolution || {};
            const srcLabel = r.source === 'gm'
              ? '✍️ Human GM'
              : `🤖 ${r.model || 'Gemini AI'}`;
            const decLabel = r.decision === 'ask-roll' ? '🎲 Asked Roll' : '✓ Resolved';
            return h('div', { class: 'world-ai-res-card' },
              h('div', { class: 'world-ai-res-meta' },
                h('span', null,
                  h('b', null, q.crawlerName),
                  ' ',
                  h('span', { class: 'muted' }, `(${getRoom(q.roomId)?.title || q.roomId}${r.at ? ` · ${formatShortTime(r.at)}` : ''})`)),
                h('div', { class: 'row', style: { gap: '4px' } },
                  h('span', { class: 'pill small' }, srcLabel),
                  h('span', { class: `pill small${r.decision === 'ask-roll' ? '' : ' ok'}` }, decLabel))),
              h('div', { class: 'world-ai-res-quote' },
                q.kind === 'outcome'
                  ? `🎲 Rolled ${q.total} vs DC ${q.difficulty} (${q.label})`
                  : `💬 “${q.text}”`),
              h('div', { class: 'world-ai-res-reply' },
                h('b', null, `${r.title || 'Dungeon AI'}: `),
                r.narration || '(Resolved prior to resolution tracking)'),
              (r.effectsSummary || []).length
                ? h('div', { class: 'row wrap', style: { gap: '4px', marginTop: '4px' } },
                    r.effectsSummary.map((ef) => h('span', { class: 'pill small' }, ef)))
                : null);
          }))
      : null);

  // Map + Live Roster/Parties/Ticker
  worldMap.update({ world, selectedId: selectedRoomId, floor: mapFloor, now });
  const mapCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' },
      `🗺️ ${FLOORS[mapFloor].name}, Live (Host View)`,
      selRoom ? h('span', { class: 'muted small' }, `Selected: ${selRoom.title}`) : null),
    h('div', { class: 'row wrap', style: { gap: '6px', marginBottom: '8px' } }, Object.values(FLOORS).map((f) => btn(`${f.name} · ${roster.filter((c) => c.floor === f.n).length} here`, () => { mapFloor = f.n; selectedRoomId = f.start; render(); }, { class: f.n === mapFloor ? 'primary small' : 'ghost small', 'aria-pressed': String(f.n === mapFloor) }))),
    worldMap.el,
    selRoom ? h('div', { class: 'world-poi-row', style: { marginTop: '10px' } },
      h('div', null,
        h('b', null, selRoom.title),
        ' — ',
        h('span', { class: 'muted small' }, selRoom.description)),
      h('span', { class: 'pill small' },
        selRoom.saferoom ? '🛡️ Safe Room' : (selMobs.some((m) => !m.down) ? `⚔️ ${selMobs.filter((m) => !m.down).map((m) => `${m.name} (${m.hp}/${m.maxHp})`).join(', ')}` : 'Cleared'))) : null);

  // Only worth asking about when somebody else is already at the stairs, waiting.
  const muster = musterFor(world); const waitingFor = new Set(muster?.ready.length ? muster.missing.map((c) => c.id) : []);
  const rosterCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' }, `👥 Crawlers (${roster.length}) & Parties (${parties.length})`),
    muster && (muster.ready.length || world.muster) ? h('p', { class: 'small', role: 'status' }, world.muster ? `🚨 Everyone is at the stairs. ${FLOORS[muster.floor].name} is about to close.` : `🚪 ${muster.ready.length} of ${muster.total} are at the stairs. ${FLOORS[muster.floor].name} closes early when everybody is.`) : null,
    roster.length
      ? h('div', { class: 'world-action-list', style: { marginBottom: '12px' } }, roster.map((c) => h('div', { class: 'world-roster-row' },
          h('div', null,
            h('span', { class: `wdot${c.online ? ' on' : ''}`, style: { marginRight: '6px' } }),
            h('b', null, c.name),
            ' ',
            h('span', { class: 'muted small' }, `· ${c.roomTitle}`),
            h('div', { class: 'muted small' }, `Level ${c.level} · HP ${c.hp}/${c.maxHp} · ${c.kills} kills · Floor ${c.floor}: ${c.discoveredCount} of ${FLOORS[c.floor].rooms.length} places found${world.crawlers[c.id]?.fame ? ` · 👁 ${crowd(world.crawlers[c.id].fame.followers)} followers` : ''}`)),
          waitingFor.has(c.id) || world.crawlers[c.id]?.excused
            ? btn(world.crawlers[c.id].excused ? 'Wait for them again' : 'Don’t wait for them', () => dispatchHost({ type: 'world/excuse', playerId: c.id, on: !world.crawlers[c.id].excused }), { class: 'ghost small', title: 'When every crawler is at a stairwell, the floor closes early. Somebody who has stopped playing doesn’t have to hold the rest up.' })
            : null,
          c.partyId && world.parties[c.partyId]
            ? h('span', { class: 'pill small' }, `🤝 ${world.parties[c.partyId].name}`)
            : h('span', { class: 'muted small' }, 'Solo'))))
      : h('p', { class: 'muted small' }, 'Waiting for invited crawlers to enter…'),
    (world.blueprints || []).length
      ? h('div', { style: { marginBottom: '12px' } },
          h('h3', { class: 'world-section-title', style: { fontSize: '0.95rem' } }, `🧬 Saved Custom Blueprints (${world.blueprints.length})`),
          h('div', { class: 'world-action-list' }, world.blueprints.slice(0, 8).map((bp) => h('div', { class: 'world-roster-row' },
            h('div', null,
              h('b', null, bp.name),
              ' ',
              h('span', { class: 'muted small' }, `· ${bp.race || 'Human'} · ${bp.weaponName || 'Custom'}`)),
            btn('🗑️', () => {
              if (confirm(`Delete blueprint "${bp.name}"?`)) {
                dispatchHost({ type: 'world/delete-blueprint', blueprintId: bp.id });
              }
            }, { class: 'ghost small', 'aria-label': `Delete ${bp.name} blueprint`, title: 'Delete blueprint' })))))
      : null,
    h('h3', { class: 'world-section-title', style: { marginTop: '10px', fontSize: '0.95rem' } }, '📢 Server-Wide Dungeon AI Ticker'),
    h('div', { class: 'world-ticker-log' }, [...(world.ticker || [])].reverse().slice(0, 12).map((t) => h('div', { class: `world-feed-item kind-${t.kind || 'system'}` }, t.text))));

  const reader = roster.some((c) => c.id === storyView.who);
  const storyCard = h('div', { class: 'wstory-host' },
    h('section', { class: 'card' },
      h('h2', { class: 'world-section-title' }, '📖 Stories'),
      h('p', { class: 'muted small' }, 'Every exchange with the AI GM, kept whole on this computer and included in Download Backup.'),
      stories.ok ? null : h('p', { class: 'small', role: 'status' }, '⚠️ This browser wouldn’t save the stories, so they will be lost when this page closes. Download a backup to keep them.'),
      h('div', { class: 'row wrap', style: { gap: '6px' } },
        roster.map((c) => btn(`${c.name} (${stories.count(c.id)})`, () => { storyView.open(reader && storyView.who === c.id ? '' : c.id); render(); }, { class: storyView.who === c.id ? 'primary small' : 'ghost small', 'aria-pressed': String(storyView.who === c.id) })))),
    reader ? storyView.render(world.crawlers[storyView.who].name) : null);

  fill(appEl,
    updateBanner,
    h('div', { class: 'world-grid-equal' }, serverCard, aiCard),
    h('div', { class: 'world-grid' }, mapCard, rosterCard),
    roster.length ? storyCard : null);
}

bugBtn?.addEventListener('click', () => {
  const note = prompt('Describe the bug to mark in the debug logs:');
  if (note === null) return;
  hostLog('bug', { note: note.trim() || 'Host bug mark', crawlers: Object.keys(world.crawlers || {}).length }, 'bug');
  flash('🐞 Marked in debug logs (and queued for `node crawl/logs.mjs fetch`).');
});

window.addEventListener('error', (e) => {
  hostLog('page-error', { message: e.message || String(e.error || 'error') }, 'error');
});
window.addEventListener('unhandledrejection', (e) => {
  hostLog('promise-error', { reason: String(e.reason?.message || e.reason || 'rejection') }, 'error');
});

async function boot() {
  keepStories().then(render);
  render();
  const loaded = await loadWorldPack();
  catalog = buildWorldCatalog(loaded.pack);
  assetBase = loaded.assetBase || 'demo/';
  enforceLoadouts(world, catalog); // needs the opened pack, so not part of migrateWorld
  try {
    transport = await startWorldHostTransport({
      firebaseApiKey: loaded.firebaseApiKey,
      playersKey: loaded.playersKey,
      getCollapseAt: () => floorClosesAt(world, openFloor(world, Date.now())),
      onAction: onPlayerAction,
      onLogs(entries) {
        recordLogs(entries, { fromScreen: true });
      },
      onStatus(st) {
        const changed = st.state !== netStatus.state || st.closed !== netStatus.closed || st.code !== netStatus.code || st.mode !== netStatus.mode;
        netStatus = { ...netStatus, ...st };
        if (changed) render();
      },
    });
    if (worldIsCloud() && loaded.gmKey) {
      nightLog = createNightLog({ night: transport, gmKey: loaded.gmKey, onChange: () => render() });
    }
    hostLog('page-load', { mode: netStatus.mode, worldId: world.id, crawlers: Object.keys(world.crawlers || {}).length });
    broadcastCatalog();
    broadcastSnapshot();
  } catch (e) {
    netStatus = { ...netStatus, state: 'error' };
    lastAiError = `Relay startup error: ${e?.message || e}`;
    hostLog('relay-error', { error: lastAiError }, 'error');
  }
  render();

  // Lightweight 1s real-world countdown tick (textContent only, zero layout reads!)
  setInterval(() => {
    if (Number(world.muster?.at) && Date.now() >= world.muster.at) tickWorld(); // everyone's at the stairs: don't keep them waiting
    updateClockOnly();
  }, 1000);
  // Every 15s apply passive Safe Room heals & mob respawns — broadcast ONLY when state actually changed (0 idle traffic!)
  setInterval(tickWorld, 15 * 1000);

  // Host-only 10-min GitHub Pages version check (~500B static file, 0 Firebase usage)
  if (worldIsCloud()) {
    setInterval(checkForUpdate, VERSION_POLL_MS);
    window.addEventListener('focus', () => { checkForUpdate().catch(() => {}); });
  }
}

boot();

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('#hostApp button:not(:disabled), #hostApp a, .world-bar a, .world-bar button')),
  getInitialItem: (items) => items[0] || null,
});
