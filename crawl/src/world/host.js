// 24/7 GM Laptop Host Dashboard for Floor One Persistent World (crawl/world-host.html).
// Keeps the world alive, auto-renews the Firebase relay every 2 hours, persists to localStorage,
// runs the 24/7 Gemini AI Game Master queue, and renders a live god-view map of all crawlers.

import { createGamepadMenuNav } from '../../../shared/gamepad-nav.js';
import { applyVersionPills } from '../../../shared/version.js';
import { h, btn, fill, keepAwake } from '../ui.js';
import { AI_GM_MODELS, AI_GM_DEFAULTS, callGeminiAiGm } from '../aigm.js';
import { formatCollapseCountdown, getRoom } from './map.js';
import {
  createWorld,
  reduceWorld,
  buildWorldCatalog,
  buildWorldAiRequest,
  worldRosterSummary,
  applyWorldTimeTick,
} from './state.js';
import {
  worldIsCloud,
  loadWorldPack,
  loadSavedHostWorld,
  saveHostWorld,
  startWorldHostTransport,
} from './net.js';
import { renderWorldMap } from './map-ui.js';

applyVersionPills();
keepAwake();

const AI_KEY_STORAGE = 'crawl-ai-gm-key';
const AI_CFG_STORAGE = 'crawl-world-ai-cfg-v1';

const appEl = document.getElementById('hostApp');
const clockEl = document.getElementById('hostClock');
const onlinePill = document.getElementById('hostOnlinePill');
const modePill = document.getElementById('hostModePill');

let catalog = buildWorldCatalog();
let assetBase = 'demo/';
let world = loadSavedHostWorld() || createWorld();
let transport = null;
let netStatus = { state: 'starting', mode: worldIsCloud() ? 'cloud' : 'demo', code: '…', inviteUrl: '', expires: 0, nextRenewAt: 0 };
let selectedRoomId = 'hallway';
let aiBusy = false;
let lastAiError = '';
let statusFlash = '';

let aiCfg = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(AI_CFG_STORAGE) || 'null');
    if (saved) return { enabled: !!saved.enabled, model: saved.model || AI_GM_DEFAULTS.model };
  } catch { /* */ }
  const hasKey = !!getAiKey();
  return { enabled: hasKey, model: AI_GM_DEFAULTS.model };
})();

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
  setTimeout(() => { if (statusFlash === msg) { statusFlash = ''; render(); } }, 3500);
}

function broadcastSnapshot() {
  saveHostWorld(world);
  if (!transport) return;
  transport.publish({
    world,
    packTitle: catalog.packTitle,
    packLogo: catalog.packLogo,
    assetBase,
    pregens: catalog.pregens,
    at: Date.now(),
  }).catch(() => {});
}

function dispatchHost(action) {
  const res = reduceWorld(world, action, { catalog, now: Date.now() });
  if (res.ok) {
    world = res.world;
    broadcastSnapshot();
    render();
    pumpAiQueue();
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
  try {
    const req = buildWorldAiRequest(world, next, catalog);
    const res = await callGeminiAiGm({
      apiKey,
      model: aiCfg.model,
      ...req,
    });
    if (res.ok && res.data) {
      dispatchHost({
        type: 'world/ai-apply',
        queueId: next.id,
        crawlerId: next.crawlerId,
        ruling: res.data,
      });
    } else {
      lastAiError = res.error || 'Gemini AI GM call failed.';
    }
  } catch (e) {
    lastAiError = e?.message || String(e);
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

function render() {
  updateClockOnly();
  const now = Date.now();
  const roster = worldRosterSummary(world, null, now);
  const pendingAi = (world.aiQueue || []).filter((q) => q.status === 'pending');
  const parties = Object.values(world.parties || {});
  const selRoom = getRoom(selectedRoomId);
  const selMobs = world.rooms?.[selectedRoomId]?.mobs || [];

  modePill.textContent = netStatus.mode === 'cloud'
    ? (netStatus.state === 'online' ? '● 24/7 Cloud Live' : `Cloud (${netStatus.state})`)
    : 'Sample Mode (Local Tabs)';

  // Card 1: 24/7 Server Controls & Invite
  const serverCard = h('section', { class: 'card' },
    h('h2', { class: 'world-section-title' },
      '🖥️ 24/7 Server & Invites',
      h('span', { class: 'pill ok' }, netStatus.state === 'online' ? 'Live' : netStatus.state)),
    h('p', { class: 'muted small' },
      netStatus.mode === 'cloud'
        ? 'Keep this laptop plugged in with this tab open. The Firebase relay automatically renews every 2 hours across the full 6-day Floor Collapse.'
        : 'Running locally via BroadcastChannel (zero network calls). Open Player Client in another tab to test multi-player parties & shared fog-of-war!'),
    h('div', { class: 'row wrap', style: { alignItems: 'center', gap: '12px', margin: '10px 0' } },
      h('div', null,
        h('div', { class: 'muted small' }, '4-Char World Code'),
        h('div', { class: 'world-code-badge', id: 'hostWorldCode' }, netStatus.code || '----')),
      h('div', { class: 'row wrap', style: { gap: '8px' } },
        btn('📋 Copy Invite Link', async () => {
          try { await navigator.clipboard.writeText(netStatus.inviteUrl || location.href); flash('Invite link copied!'); } catch { flash(netStatus.inviteUrl || 'Ready'); }
        }, { class: 'primary' }),
        netStatus.mode === 'cloud'
          ? btn('🔄 Renew Relay Now', async () => {
              const r = await transport?.renewNow?.();
              if (r?.ok) flash('Relay extended +5.5 hours!');
            }, { class: 'ghost' })
          : null)),
    h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '8px' } },
      btn('⬇️ Download Backup', downloadBackup, { class: 'ghost small' }),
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
    h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center', marginBottom: '10px' } },
      modelSel,
      btn(aiCfg.enabled ? '⏸ Pause Auto AI' : '▶ Enable 24/7 Auto AI', () => {
        aiCfg.enabled = !aiCfg.enabled;
        saveAiCfg();
        render();
        if (aiCfg.enabled) pumpAiQueue();
      }, { class: aiCfg.enabled ? 'primary small' : 'ghost small' })),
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
    h('div', { class: 'world-grid-equal' }, serverCard, aiCard),
    h('div', { class: 'world-grid' }, mapCard, rosterCard));
}

async function boot() {
  render();
  const loaded = await loadWorldPack();
  catalog = buildWorldCatalog(loaded.pack);
  assetBase = loaded.assetBase || 'demo/';
  try {
    transport = await startWorldHostTransport({
      firebaseApiKey: loaded.firebaseApiKey,
      playersKey: loaded.playersKey,
      onAction(action) {
        dispatchHost(action);
      },
      onStatus(st) {
        netStatus = { ...netStatus, ...st };
        render();
      },
    });
    broadcastSnapshot();
  } catch (e) {
    netStatus = { ...netStatus, state: 'error' };
    lastAiError = `Relay startup error: ${e?.message || e}`;
  }
  render();

  // Lightweight 1s real-world countdown tick (textContent only, zero layout reads!)
  setInterval(updateClockOnly, 1000);
  // Every 60s apply passive Safe Room heals & mob respawns
  setInterval(() => {
    applyWorldTimeTick(world, Date.now());
    broadcastSnapshot();
    render();
  }, 60 * 1000);
}

boot();

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('#hostApp button:not(:disabled), #hostApp a, .world-bar a')),
  getInitialItem: (items) => items[0] || null,
});
