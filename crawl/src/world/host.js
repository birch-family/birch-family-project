// 24/7 GM Laptop Host Dashboard for Floor One Persistent World (crawl/world-host.html).
// Keeps the world alive, auto-renews the Firebase relay every 45 min (0 download bytes),
// persists to localStorage (+ JSON backup/restore & schema migration), collects Host + Player
// debug logs (downloadable & shipped via nightlog.js for `node crawl/logs.mjs fetch`),
// detects newly deployed versions on GitHub Pages, and runs the 24/7 Gemini AI GM queue.

import { createGamepadMenuNav } from '../../../shared/gamepad-nav.js';
import { REPO_VERSION, applyVersionPills } from '../../../shared/version.js';
import { h, btn, fill, keepAwake } from '../ui.js';
import { AI_GM_MODELS, AI_GM_DEFAULTS, callGeminiAiGm } from '../aigm.js';
import { createNightLog } from '../nightlog.js';
import { formatCollapseCountdown, getRoom } from './map.js';
import {
  createWorld,
  migrateWorld,
  reduceWorld,
  buildWorldCatalog,
  buildWorldAiRequest,
  worldRosterSummary,
  applyWorldTimeTick,
} from './state.js';
import { takeKeysFromAddress } from '../cloud-config.js';
import {
  worldIsCloud,
  VERSION_POLL_MS,
  loadWorldPack,
  loadSavedHostWorld,
  saveHostWorld,
  startWorldHostTransport,
  fetchLatestRepoVersion,
} from './net.js';
import { renderWorldMap } from './map-ui.js';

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

let catalog = buildWorldCatalog();
let assetBase = 'demo/';
let world = migrateWorld(loadSavedHostWorld() || createWorld());
let transport = null;
let nightLog = null;
let netStatus = { state: 'starting', closed: false, mode: worldIsCloud() ? 'cloud' : 'demo', code: '…', inviteUrl: '', expires: 0, nextRenewAt: 0 };
let latestVersion = REPO_VERSION;
let selectedRoomId = 'hallway';
let aiBusy = false;
let lastAiError = '';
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
    if (saved) return { enabled: !!saved.enabled, model: AI_GM_MODELS.some((m) => m.id === saved.model) ? saved.model : DEFAULT_WORLD_AI_MODEL };
  } catch { /* */ }
  const hasKey = !!getAiKey();
  return { enabled: hasKey, model: DEFAULT_WORLD_AI_MODEL };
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

function broadcastSnapshot() {
  saveHostWorld(world);
  if (!transport || netStatus.closed) return;
  transport.publish({
    world,
    packTitle: catalog.packTitle,
    packLogo: catalog.packLogo,
    sceneImages: catalog.sceneImages || {},
    assetBase,
    pregens: catalog.pregens,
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
      broadcastSnapshot();
      render();
      pumpAiQueue();
    }
  } else {
    hostLog('action', { type: action?.type, playerId: action?.playerId || null, refused: res.error || 'refused' }, 'warn');
  }
  return res;
}

/** Process the next pending player prompt or settled roll via Gemini (or leave queued if disabled). */
async function pumpAiQueue() {
  if (aiBusy || !aiCfg.enabled) return;
  const apiKey = getAiKey();
  if (!apiKey) return;
  const next = (world.aiQueue || []).find((q) => q.status === 'pending');
  if (!next) return;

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
      recordAiUsage(res.usage, res.costUsd);
      hostLog('ai-gm', { model: res.model, ms: Date.now() - t0, decision: res.data.decision, crawlerId: next.crawlerId, costUsd: res.costUsd || 0, tokens: res.usage?.totalTokens || 0 });
      dispatchHost({
        type: 'world/ai-apply',
        queueId: next.id,
        crawlerId: next.crawlerId,
        ruling: res.data,
      });
    } else {
      lastAiError = res.error || 'Gemini AI GM call failed.';
      hostLog('ai-gm-error', { error: lastAiError, ms: Date.now() - t0, crawlerId: next.crawlerId }, 'error');
    }
  } catch (e) {
    lastAiError = e?.message || String(e);
    hostLog('ai-gm-error', { error: lastAiError, ms: Date.now() - t0, crawlerId: next.crawlerId }, 'error');
  } finally {
    aiBusy = false;
    render();
    if (!lastAiError && (world.aiQueue || []).some((q) => q.status === 'pending')) {
      setTimeout(pumpAiQueue, 400);
    }
  }
}

/** Fallback local ruling when testing without a Gemini API key. */
function resolveFallbackPrompt(qItem) {
  const txt = String(qItem.text || '').toLowerCase();
  const isSearch = /search|check|look|bookcase|inspect|loot|open/.test(txt);
  const ruling = qItem.kind === 'outcome'
    ? {
        decision: 'resolve',
        title: qItem.total >= qItem.difficulty ? 'Success!' : 'Close Call',
        narration: qItem.total >= qItem.difficulty
          ? `Your roll (${qItem.total} vs DC ${qItem.difficulty}) pays off! You uncover a hidden dungeon stash.`
          : `You rolled ${qItem.total} vs DC ${qItem.difficulty} — nothing turns up this time, though the dungeon cameras zoom in appreciatively.`,
        effects: qItem.total >= qItem.difficulty ? [{ type: 'give-item', itemId: 'healing-potion' }] : [],
      }
    : isSearch
      ? {
          decision: 'ask-roll',
          title: 'Dungeon AI Check',
          narration: 'Roll Perception to see what’s tucked out of sight!',
          roll: { label: 'Perception Search', stat: 'int', skill: 'Perception', difficulty: 12, onSuccess: 'You spot a hidden cache.', onFail: 'Only dust and cobwebs.' },
        }
      : {
          decision: 'resolve',
          title: 'Dungeon AI',
          narration: `The System logs "${qItem.text}" for the highlight reel. Viewers approve (+1 AI Favor).`,
          effects: [{ type: 'favor', delta: 1 }],
        };
  dispatchHost({ type: 'world/ai-apply', queueId: qItem.id, crawlerId: qItem.crawlerId, ruling });
}

function updateClockOnly() {
  const now = Date.now();
  const cd = formatCollapseCountdown(world.collapseAt, now);
  clockEl.textContent = cd.collapsed ? '💥 FLOOR COLLAPSED' : `⏳ Floor 1 Collapse: ${cd.text}`;
  clockEl.className = `world-clock-pill${cd.collapsed ? ' collapsed' : ''}`;

  const roster = worldRosterSummary(world, null, now);
  const onlineCount = roster.filter((r) => r.online).length;
  onlinePill.textContent = `${onlineCount} / ${roster.length} online`;
}

function downloadBackup() {
  const blob = new Blob([JSON.stringify(world, null, 2)], { type: 'application/json' });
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
      world = migrateWorld(parsed, { now: Date.now() });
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
  updateClockOnly();
  const now = Date.now();
  const roster = worldRosterSummary(world, null, now);
  const pendingAi = (world.aiQueue || []).filter((q) => q.status === 'pending');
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
          location.reload();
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
      btn('🔁 Reset 6-Day World', () => {
        if (confirm('Start a brand-new 6-day Floor One world? All current crawlers and parties will reset.')) {
          dispatchHost({ type: 'world/reset' });
          flash('Fresh 6-day Floor One world created!');
        }
      }, { class: 'ghost small' })),
    statusFlash ? h('p', { class: 'small', style: { color: '#22c55e', margin: '8px 0 0', fontWeight: '700' } }, statusFlash) : null);

  // Card 2: 24/7 AI Game Master
  const keyVal = getAiKey();
  const keyInput = h('input', {
    type: 'password',
    value: keyVal,
    placeholder: 'Paste Gemini API key (shared with Crawl Night)',
    'aria-label': 'Gemini API key',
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
      h('span', { class: `pill${aiCfg.enabled && keyVal ? ' ok' : ''}` }, aiBusy ? 'Thinking…' : (aiCfg.enabled && keyVal ? 'Auto 24/7 ON' : `${pendingAi.length} queued`))),
    h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center', marginBottom: '8px' } },
      keyInput,
      btn('Save Key', () => {
        saveAiKey(keyInput.value);
        if (keyInput.value.trim()) { aiCfg.enabled = true; saveAiCfg(); }
        flash(keyInput.value.trim() ? 'Gemini key saved — 24/7 AI GM ready!' : 'Key cleared.');
        pumpAiQueue();
      }, { class: 'ghost small' })),
    h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center', marginBottom: '8px' } },
      modelSel,
      btn(aiCfg.enabled ? '⏸ Pause Auto AI' : '▶ Enable 24/7 Auto AI', () => {
        aiCfg.enabled = !aiCfg.enabled;
        saveAiCfg();
        render();
        if (aiCfg.enabled) pumpAiQueue();
      }, { class: aiCfg.enabled ? 'primary small' : 'ghost small' })),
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
      ? h('div', { class: 'world-action-list' }, pendingAi.slice(0, 5).map((q) => h('div', { class: 'world-poi-row' },
          h('div', null,
            h('b', null, q.crawlerName),
            ' ',
            h('span', { class: 'muted small' }, `(${getRoom(q.roomId)?.title || q.roomId})`),
            h('div', { class: 'small' }, q.kind === 'outcome' ? `🎲 Rolled ${q.total} vs DC ${q.difficulty} for ${q.label}` : `“${q.text}”`)),
          btn('✨ Resolve Now', () => resolveFallbackPrompt(q), { class: 'ghost small' }))))
      : h('p', { class: 'muted small', style: { margin: 0 } }, 'No pending player prompts. Incoming typed & voice actions appear here and resolve automatically when Auto AI is ON.'));

  // Map + Live Roster/Parties/Ticker
  const mapCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' },
      '🗺️ Floor One Live World Map (Host View)',
      selRoom ? h('span', { class: 'muted small' }, `Selected: ${selRoom.title}`) : null),
    renderWorldMap({
      world,
      viewerId: null,
      selectedRoomId,
      now,
      onRoomClick: (rid) => { selectedRoomId = rid; render(); },
    }),
    selRoom ? h('div', { class: 'world-poi-row', style: { marginTop: '10px' } },
      h('div', null,
        h('b', null, selRoom.title),
        ' — ',
        h('span', { class: 'muted small' }, selRoom.description)),
      h('span', { class: 'pill small' },
        selRoom.saferoom ? '🛡️ Safe Room' : (selMobs.some((m) => !m.down) ? `⚔️ ${selMobs.filter((m) => !m.down).map((m) => `${m.name} (${m.hp}/${m.maxHp})`).join(', ')}` : 'Cleared'))) : null);

  const rosterCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' }, `👥 Crawlers (${roster.length}) & Parties (${parties.length})`),
    roster.length
      ? h('div', { class: 'world-action-list', style: { marginBottom: '12px' } }, roster.map((c) => h('div', { class: 'world-roster-row' },
          h('div', null,
            h('span', { class: `wdot${c.online ? ' on' : ''}`, style: { marginRight: '6px' } }),
            h('b', null, c.name),
            ' ',
            h('span', { class: 'muted small' }, `· ${c.roomTitle}`),
            h('div', { class: 'muted small' }, `HP ${c.hp}/${c.maxHp} · ${c.kills} kills · ${c.discoveredCount}/10 rooms mapped`)),
          c.partyId && world.parties[c.partyId]
            ? h('span', { class: 'pill small' }, `🤝 ${world.parties[c.partyId].name}`)
            : h('span', { class: 'muted small' }, 'Solo'))))
      : h('p', { class: 'muted small' }, 'Waiting for invited crawlers to enter Floor One…'),
    h('h3', { class: 'world-section-title', style: { marginTop: '10px', fontSize: '0.95rem' } }, '📢 Server-Wide Dungeon AI Ticker'),
    h('div', { class: 'world-ticker-log' }, [...(world.ticker || [])].reverse().slice(0, 12).map((t) => h('div', { class: `world-feed-item kind-${t.kind || 'system'}` }, t.text))));

  fill(appEl,
    updateBanner,
    h('div', { class: 'world-grid-equal' }, serverCard, aiCard),
    h('div', { class: 'world-grid' }, mapCard, rosterCard));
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
  render();
  const loaded = await loadWorldPack();
  catalog = buildWorldCatalog(loaded.pack);
  assetBase = loaded.assetBase || 'demo/';
  try {
    transport = await startWorldHostTransport({
      firebaseApiKey: loaded.firebaseApiKey,
      playersKey: loaded.playersKey,
      getCollapseAt: () => world.collapseAt,
      onAction(action) {
        dispatchHost(action);
      },
      onLogs(entries) {
        recordLogs(entries, { fromScreen: true });
      },
      onStatus(st) {
        netStatus = { ...netStatus, ...st };
        render();
      },
    });
    if (worldIsCloud() && loaded.gmKey) {
      nightLog = createNightLog({ night: transport, gmKey: loaded.gmKey, onChange: () => render() });
    }
    hostLog('page-load', { mode: netStatus.mode, worldId: world.id, crawlers: Object.keys(world.crawlers || {}).length });
    broadcastSnapshot();
  } catch (e) {
    netStatus = { ...netStatus, state: 'error' };
    lastAiError = `Relay startup error: ${e?.message || e}`;
    hostLog('relay-error', { error: lastAiError }, 'error');
  }
  render();

  // Lightweight 1s real-world countdown tick (textContent only, zero layout reads!)
  setInterval(updateClockOnly, 1000);
  // Every 60s apply passive Safe Room heals & mob respawns — broadcast ONLY when state actually changed!
  setInterval(() => {
    const changed = applyWorldTimeTick(world, Date.now());
    if (changed) {
      broadcastSnapshot();
      render();
    }
  }, 60 * 1000);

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
