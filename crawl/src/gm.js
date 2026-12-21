// GM console: owns the game. Loads the content pack, runs every change through reduce(),
// saves to this browser, and broadcasts the public view + show effects to the other screens.

import { connect, serverInfo, gmKey, sendLogsNow, MODE } from './net.js';
import { validatePack, indexPack, applySheetSet, sheetSetsOf, DEFAULT_SHEETS, STAT_KEYS, STAT_NAMES, isCampaignPack } from './pack.js';
import { createGame, reduce, describeTarget, damagePreview, crawlerTarget, effectPenalty, SAVE_VERSION, lootOpensHere } from './state.js';
import { publicView } from './view.js';
import { createBoardView } from './boardview.js';
import { gridOf, distance } from './board.js';
import { parseDice, rollDice, hasD20 } from './dice.js';
import { DEGREES, PHASES, degreeName, phaseName, difficultyFor, isSuccess, encounterSize } from './rules.js';
import { createRollPad, prettyDice } from './rollpad.js';
import { h, btn, fill, asset, portrait, healthBar, manaPips, scheduler, modText, keepAwake } from './ui.js';
import { qrSvg } from './qr.js';
import { SEALED, openGmList, openSealedJson, loadPictures, loadClips } from './vault.js';
import { gmSealKey, forgetGmSealKey, relayConfig } from './cloud-config.js';
import { unlock, play, setSound } from './sound.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { applyVersionPills } from '../../shared/version.js';

applyVersionPills();
import { startLog, log, logError, logBug, setLogSink, flushLog } from './log.js';
import { createNightLog } from './nightlog.js';
import { summarizeChange } from './logcore.js';
import { createNarrator } from './narrator.js';
import { NARRATION_DEFAULTS, isMaleVoice, audioFileFor, npcAudioFileFor, matchAudioStem } from './narration.js';
import { lineStem } from './voices.js';
import { sceneGuide, fightGuide, readAloudPlan } from './guide.js';
import { FIGHT_PACES } from './showtime.js';
import { nextMove, handoffNote, rollRequest, WAIT_CHOICES, approachGap, repeatCount, REPEAT_LIMIT, closeIn } from './autopilot.js';
import { vetLine, VET_HELLO } from './veteran.js';
import { chores, restDecision, restPolicy, nudgeDue, readyState } from './group.js';
import { createCampaign, reduceCampaign, sessionMove, publicCampaign, withRoster, playersOf, everyoneReady, notSeen, PHASES as SESSION_PHASES, PHASE_TITLES } from './campaign/session.js';
import { STEP_TITLES } from './campaign/builder.js';
import {
  AI_GM_MODELS, AI_GM_DEFAULTS, cleanAiSettings, aiTarget, buildAiRequest,
  compileAiRuling, aiVoiceFor, callGeminiAiGm, callGeminiLiveTts, testGeminiKey,
} from './aigm.js';
import { createVoiceListener, matchCrawlerFromSpeech } from './voice-input.js';

startLog('gm');
keepAwake(); // the screen stays on while the game is open (awake.js)

const $ = (id) => document.getElementById(id);
const paneEl = $('pane');
const liveEl = $('live');
const dialogEl = $('dialog');

let rawPack = null; // the pack as loaded
let pack = null; // the pack with the game's chosen crawler sheets swapped in (applySheetSet)
let idx = null;
let base = 'demo/';
let state = null;
let info = null;
let packProblems = { errors: [], warnings: [] };
let packSource = 'demo';
// Which campaign tonight is (index.html's "Host tonight" buttons pass ?campaign=): 'classic' is the
// original one-shot (pack.json), anything else a campaign pack beside it (src/campaign/session.js).
const CAMPAIGNS = ['classic', 'floor-one'];
const CAMPAIGN = (() => {
  const q = new URLSearchParams(location.search).get('campaign');
  try {
    if (q && CAMPAIGNS.includes(q)) { localStorage.setItem('crawl-campaign', q); return q; }
    const kept = localStorage.getItem('crawl-campaign');
    return CAMPAIGNS.includes(kept) ? kept : 'classic';
  } catch { return CAMPAIGNS.includes(q) ? q : 'classic'; }
})();
let campaignNote = ''; // why the chosen campaign couldn't load (and the original one did)
let online = false;
const ui = { restSay: null, nudgeText: '', tab: 'play', playSub: 'scene', tableMicWho: 'auto', tableMicText: '', tableMicListening: false, achTargets: new Set(), giveItem: {}, lootTo: '', monsterTarget: {}, monsterAdv: {}, attackAdv: {}, amount: {}, customFight: { monsterId: '', count: 1, ambush: false }, announceTitle: '', announceText: '', npcLine: '' };
const rollPads = new Map();
// autopilot (see the autopilot section below)
const AP_WAIT = (Number(new URLSearchParams(location.search).get('autopilotWait')) || 0) * 1000 || undefined; // ?autopilotWait=3 for testing; otherwise the Setup tab's choice
let apTimer = null;
let apMove = null; // the last thing autopilot decided: shown on this screen
let apSame = { sig: '', n: 0 };
const apStatusEl = h('div', { class: 'live-item ap-status', role: 'status' });
const autoBtn = $('autoBtn');
const handoffEl = $('handoff');
let handoffShown = null;

// ---- AI Game Master (Hybrid Autopilot with Gemini)
// Settings and API key stay strictly in this GM browser's localStorage — never in state or sent to phones.
const AI_SETTINGS_KEY = 'crawl-ai-gm';
const AI_KEY_STORAGE = 'crawl-ai-gm-key';
const ai = {
  settings: cleanAiSettings((() => { try { return JSON.parse(localStorage.getItem(AI_SETTINGS_KEY) || 'null'); } catch { return null; } })()),
  key: (() => { try { return localStorage.getItem(AI_KEY_STORAGE) || ''; } catch { return ''; } })(),
  showKey: false,
  busy: null,       // { key, note } while waiting on Gemini
  draft: null,      // { target, ruling, model, fallback } in Co-Pilot mode
  error: null,      // { key, text, target } on API error
  undo: null,       // { state, label } snapshot before last applied AI ruling
  test: null,       // { busy, ok, text } for Setup "Test key"
  handledRolls: new Set(),
  dismissedKeys: new Set(),
  blobUrls: [],
};
const aiGmActive = () => !!(ai.settings.enabled && ai.key.trim());
function saveAiSettings() {
  try { localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(ai.settings)); } catch { /* private mode */ }
}
function saveAiKey(v) {
  ai.key = String(v || '').trim();
  try {
    if (ai.key) localStorage.setItem(AI_KEY_STORAGE, ai.key);
    else localStorage.removeItem(AI_KEY_STORAGE);
  } catch { /* private mode */ }
}
function revokeAiBlobs() {
  while (ai.blobUrls.length > 4) { try { URL.revokeObjectURL(ai.blobUrls.shift()); } catch { /* ignore */ } }
}

const net = connect({ role: 'gm', onMessage, onStatus: (s) => { online = s === 'online'; renderTop(); } });
// on the website: tonight's room (cloud.js), started from Setup
const night = net.night || null;
let nightProblem = null; // { text, uid? } from the last Start
let nightBusy = false;
night?.onChange(() => { broadcastView(); renderAll(); });
// website: the night's debug log (this console's and every screen's) is kept here and left on the
// relay, sealed with a key from the GM key, every few minutes and when game night ends (nightlog.js)
const nightLog = night ? createNightLog({ night, gmKey: gmSealKey(), onChange: () => { if (ui.tab === 'setup') renderPane(); } }) : null;
if (nightLog) {
  setLogSink((entries) => nightLog.add(entries));
  window.addEventListener('pagehide', () => { flushLog().then(() => nightLog.save()); });
}
if (night) setInterval(() => { renderTop(); if (ui.tab === 'setup') renderPane(); }, 30000);

// ------------------------------------------------------------------ loading
async function loadPack() {
  info = await serverInfo();
  if (MODE === 'party' && info && !info.gm) {
    // A phone opened gm.html: the server won't take GM messages from it, so don't pretend.
    $('packTitle').textContent = 'GM only';
    fill(paneEl, h('div', { class: 'card' }, h('h2', null, 'This is the Game Master’s screen'), h('p', null, 'It runs on the GM’s Mac. Players: '), h('p', null, h('a', { href: 'play.html' }, 'Go to the player screen →'))));
    return;
  }
  if (MODE === 'cloud') {
    // the sealed adventure on the website, opened with the key from the GM link
    try {
      const key = gmSealKey();
      const list = await openGmList(key);
      const sealedCampaign = CAMPAIGN !== 'classic' ? list.packs?.[CAMPAIGN] : null;
      if (CAMPAIGN !== 'classic' && !sealedCampaign) campaignNote = 'That campaign isn’t in the sealed copy yet (run crawl/seal.mjs again and publish). Here’s the original.';
      pack = await openSealedJson(key, sealedCampaign || list.pack);
      await loadPictures(list.players);
      base = SEALED;
      packSource = 'private';
      info = { audio: [], sealKey: list.players };
      if (list.firebase?.apiKey) night.setApiKey(list.firebase.apiKey);
      else if (!relayConfig().apiKey) nightProblem = { text: 'The sealed adventure has no Firebase web key yet: run crawl/seal.mjs with --firebase-key, then publish crawl/sealed/.' };
      // the clips open in the background; each plays once it's ready
      loadClips(key, list.audio, (name) => { info.audio.push(name); }).then(() => { log('clips', { ready: info.audio.length }); render(); });
    } catch (e) {
      packProblems.errors.push(`Couldn't open the sealed adventure: ${e.message}. Using the demo.`);
      if (/doesn’t open/.test(e.message)) forgetGmSealKey();
    }
    night.resume().catch((e) => log('night', { resume: e.message }, 'warn'));
  }
  if (MODE === 'party' && info?.content?.found) {
    try {
      const wanted = CAMPAIGN !== 'classic' && (info.content.campaigns || []).includes(CAMPAIGN) ? `${CAMPAIGN}.json` : 'pack.json';
      if (CAMPAIGN !== 'classic' && wanted === 'pack.json') campaignNote = `There’s no ${CAMPAIGN}.json in your content folder yet. Here’s the original.`;
      const r = await fetch(`/content/${wanted}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`the server said ${r.status}`);
      pack = await r.json();
      base = '/content/';
      packSource = 'private';
    } catch (e) {
      packProblems.errors.push(`Couldn't read your private pack.json (${e.message}). Using the demo.`);
    }
  }
  if (!pack) {
    pack = await (await fetch(CAMPAIGN !== 'classic' ? `demo/${CAMPAIGN}.json` : 'demo/pack.json', { cache: 'no-cache' })).json();
    base = 'demo/';
    packSource = 'demo';
  }
  const v = validatePack(pack);
  packProblems = { errors: [...packProblems.errors, ...v.errors], warnings: v.warnings };
  log('pack', { id: pack.id, title: pack.title, source: packSource, ok: v.ok, errors: packProblems.errors, warnings: v.warnings.length, scenes: (pack.scenes || []).length, crawlers: (pack.crawlers || []).length }, v.ok ? 'info' : 'error');
  if (!v.ok) {
    ui.tab = 'setup';
    $('packTitle').textContent = `${pack.title || 'Pack'}: has problems, see Setup`;
    renderPane();
    return;
  }
  rawPack = pack;
  let saved;
  if (isCampaignPack(rawPack)) {
    // a campaign: no crawlers yet; Session Zero makes them (src/campaign/session.js)
    saved = loadCampaignSave();
    state = saved || newCampaignGame();
    useCampaign();
  } else {
    saved = loadSave();
    useSheets(saved?.sheets);
    state = saved || createGame(pack, { sheets: DEFAULT_SHEETS });
  }
  snapshot(saved ? 'loaded the saved game' : 'new game');
  $('packTitle').textContent = pack.title;
  broadcastView();
  renderAll();
  autopilotSoon(1500); // a reload mid-game picks up where autopilot was
}

/** Swap in a sheet set's crawlers (see Setup → Crawler sheets) and re-index the pack. */
function useSheets(sheets) {
  pack = applySheetSet(rawPack, sheets || DEFAULT_SHEETS);
  idx = indexPack(pack);
}

/** A campaign's pack as the game sees it: the crawlers made in Session Zero, and their made-up items. */
function useCampaign() {
  pack = withRoster(rawPack, state.campaign);
  idx = indexPack(pack);
}
function newCampaignGame() {
  const s = createGame(withRoster(rawPack, { roster: [], items: [] }));
  s.sceneId = null; // no scene until the announcement
  s.campaign = createCampaign(rawPack);
  return s;
}
function loadCampaignSave() {
  try {
    const s = JSON.parse(localStorage.getItem(`crawl-game:${rawPack.id}`) || 'null');
    if (s?.v === SAVE_VERSION && s.packId === rawPack.id && s.campaign?.roster?.every((c) => s.crawlers[c.id])) return s;
  } catch { /* corrupt save: start fresh */ }
  return null;
}
const inSession = () => !!(state?.campaign && state.campaign.phase !== 'play');

const saveKey = () => `crawl-game:${pack.id}`;
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(saveKey()) || 'null');
    if (s?.v === SAVE_VERSION && s.packId === pack.id && pack.crawlers.every((c) => s.crawlers[c.id])) return s;
  } catch { /* corrupt save: start fresh */ }
  return null;
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(saveKey(), JSON.stringify(state)); } catch { /* storage full */ } }, 250);
}

// ------------------------------------------------------------------ changes
// Every action goes in the debug log with what it changed; the whole game state goes in as a
// snapshot at the big moments (and every SNAPSHOT_EVERY actions), so a bug can be replayed.
const SNAPSHOT_ON = new Set(['set-scene', 'encounter-start', 'encounter-end', 'rest']);
const SNAPSHOT_EVERY = 40;
let actionCount = 0;

function snapshot(why) {
  if (state) log('snapshot', { why, actions: actionCount, state }, 'info', { raw: true });
}

let lastRefusal = '';
function dispatch(action) {
  if (!state) return false;
  let r;
  try {
    r = state.campaign ? reduceCampaign(state, idx, action) : reduce(state, idx, action);
  } catch (err) {
    // a bug in the rules code: keep the game as it was, and say so
    logError('action-crashed', { action, error: err });
    snapshot('an action crashed');
    toast(`That broke something (${err.message}). Nothing changed; it's in the log.`);
    return false;
  }
  if (r.error) {
    lastRefusal = r.error;
    log('action', { type: action.type, action, refused: r.error }, 'warn');
    if (action.by && action.by !== 'gm') net.send({ type: 'refused', to: action.by, error: r.error }).catch(() => {});
    else toast(r.error);
    return false;
  }
  const before = state;
  state = r.state;
  if (state.campaign && String(action.type).startsWith('campaign/')) useCampaign(); // the roster may have changed
  actionCount += 1;
  log('action', { type: action.type, action, fx: r.fx.map((f) => f.kind), changed: summarizeChange(before, state) });
  if (SNAPSHOT_ON.has(action.type) || actionCount % SNAPSHOT_EVERY === 0) snapshot(action.type);
  save();
  broadcastView();
  if (r.fx.length) {
    net.send({ type: 'fx', fx: r.fx }).catch(() => {});
    for (const f of r.fx) gmFx(f);
  }
  render();
  // When all players click Continue during a dialogue (regular play or Session Zero), skip narration and move forward right away.
  if (action.type === 'continue' && state.prompt?.continued) {
    if (narrator.current && narrator.current.key !== 'test') {
      narrator.stop();
      log('narration-skipped', { why: 'everyone clicked Continue' });
    }
    if (!state.autopilot?.on) queueMicrotask(() => { if (state?.prompt?.continued) dispatch({ type: 'prompt-clear' }); });
  }
  if (action.type === 'campaign/seen' && inSession() && playersOf(state.campaign).length > 0 && notSeen(state.campaign).length === 0) {
    queueMicrotask(sessionStep);
  }
  if (state.autopilot?.on && !action.auto) autopilotSoon(0);
  if (aiGmActive() && !inSession()) queueMicrotask(aiGmTick);
  return true;
}

function broadcastView() {
  if (!state) return;
  const view = publicView(state, idx, pack);
  view.assetBase = base;
  view.mode = MODE;
  view.joinUrl = info?.joinUrl || '';
  if (state.campaign) view.campaign = publicCampaign(state, idx, rawPack);
  view.aiGm = aiGmActive()
    ? { on: true, mode: ai.settings.mode, busy: !!ai.busy, note: ai.busy?.note || '' }
    : { on: false, mode: 'copilot', busy: false, note: '' };
  view.joinAnywhere = !!info?.tunnel; // the web tunnel: any network, private link
  if (night) {
    const ns = night.status();
    view.joinUrl = ns.joinUrl;
    view.roomCode = ns.code || '';
    view.joinAnywhere = true;
    if (base === SEALED) view.sealKey = info.sealKey; // the players' key: opens the pictures (the view itself is sealed)
  }
  net.send({ type: 'view', view }).catch(() => {});
}

function onMessage(msg) {
  if (msg?.type === 'log') { if (Array.isArray(msg.entries)) nightLog?.add(msg.entries, { fromScreen: true }); return; }
  if (!msg || !state) return;
  if (msg.type === 'hello') broadcastView();
  else if (msg.type === 'bug') {
    // a phone marked a problem: put the whole game next to it in the log
    snapshot(`🐞 from a phone: ${String(msg.note || '').slice(0, 200)}`);
    toast('🐞 A phone marked a problem. It’s in the log.');
  }
  else if (msg.type === 'intent' && msg.by && msg.action) dispatch({ ...msg.action, by: msg.by });
}

function gmFx(f) {
  // the fight caller's stingers (recorded clips in the content folder, when there are any)
  if (f.kind === 'encounter') playClip(f.surprise ? 'sys-ambush' : 'sys-fight', f.surprise ? 'Ambush!' : 'Fight!', '⚔️ Fight');
  if (f.kind === 'down' && f.monster && idx.monsters.get(state?.encounter?.monsters?.[f.targetId]?.monsterId)?.boss) playClip('sys-boss-down', `${f.name} is down!`, '⚔️ Fight');
  else if (f.kind === 'down' && !f.monster) playClip('sys-crawler-down', `${f.name} is down!`, '⚔️ Fight');
  // the scene's own answer to a rest, if it's recorded; else the stock "no"
  if (f.kind === 'rest-denied' && !f.npcId && !playLines('system', [f.text])) playClip('sys-rest-denied', f.text || 'No rest.', '📣 The System');
  if (f.kind === 'submitted' || f.kind === 'joined') { play('ping'); toast(f.kind === 'joined' ? `${f.name} joined` : `${f.name}: ${f.summary}`); }
  if (f.kind === 'roll' && f.crawlerId) play('ping');
  if (f.kind === 'move-proposed') { play('ping'); toast(`${f.name} wants to move. Accept it on the board.`); }
  if (f.kind === 'session-joined') { play('ping'); toast(`${f.name || 'A phone'} joined`); }
  if (f.kind === 'session-ready') { play('ping'); toast(`${f.name} is ready${f.how === 'pregen' ? ' (ready-made)' : ''}`); }
  if (f.kind === 'favor') toast(`${f.name} spends AI Favor to reroll`);
  if (f.kind === 'intervening') toast(`${f.name} intervenes for ${f.for}`);
}

let toastTimer = null;
function toast(text) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast', role: 'status' }, text);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 3200);
}

// ------------------------------------------------------------------ rendering
const render = scheduler(renderAll);
let panePending = false;

function renderAll() {
  renderTop();
  renderPane();
  renderLive();
}

function renderTop() {
  $('netDot').classList.toggle('online', online);
  const joined = state ? Object.values(state.crawlers).filter((c) => c.claimedBy).length : 0;
  if (night) {
    const n = night.status();
    $('netText').textContent = n.live ? `Website · ${joined} phone${joined === 1 ? '' : 's'} · ${minutesLeft(n.expires)} left` : 'Website · game night not started (Setup)';
    $('netDot').classList.toggle('online', n.live && online);
  } else $('netText').textContent = `${MODE === 'party' ? 'Party' : 'Sample'} · ${online ? `${joined} phone${joined === 1 ? '' : 's'}` : 'offline'}`;
  // The TV and the table follow the game by themselves; the one thing the GM picks is the lobby.
  $('lobbyBtn').setAttribute('aria-pressed', String(state?.tv.mode === 'lobby'));
  document.querySelectorAll('[data-tab]').forEach((b) => (b.dataset.tab === ui.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  const ap = !!state?.autopilot?.on;
  autoBtn.setAttribute('aria-pressed', String(ap));
  autoBtn.textContent = ap ? '🤖 Autopilot is on' : '🤖 Autopilot';
  autoBtn.classList.toggle('ap-on', ap);
  document.body.classList.toggle('autopilot-on', ap);
  renderHandoff();
}

function typing() {
  const a = document.activeElement;
  return a && paneEl.contains(a) && a.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]), textarea');
}
paneEl.addEventListener('focusout', () => setTimeout(() => { if (panePending && !typing()) { panePending = false; renderPane(); } }, 0));

function playTab() {
  if (inSession()) return sessionTab();
  const hasFight = !!state?.encounter;
  const sub = ui.playSub === 'fight' || ui.playSub === 'map' ? ui.playSub : 'scene';
  const switcher = h('div', { class: 'play-subnav', role: 'tablist', 'aria-label': 'Play view' },
    btn('📜 Scene', () => { ui.playSub = 'scene'; renderAll(); }, { class: sub === 'scene' ? 'on' : 'ghost', role: 'tab', 'aria-selected': String(sub === 'scene') }),
    btn('🗺️ Map', () => { ui.playSub = 'map'; renderAll(); }, { class: sub === 'map' ? 'on' : 'ghost', role: 'tab', 'aria-selected': String(sub === 'map') }),
    btn(hasFight ? '⚔️ Fight (live)' : '⚔️ Fight', () => { ui.playSub = 'fight'; renderAll(); }, { class: sub === 'fight' ? 'on' : hasFight ? 'primary' : 'ghost', role: 'tab', 'aria-selected': String(sub === 'fight') }),
  );
  const body = sub === 'fight' ? fightTab() : sub === 'map' ? boardTab() : sceneTab();
  return [switcher, ...(Array.isArray(body) ? body : [body])];
}

function stageTab() {
  const show = showTab();
  const rules = rulesTab();
  return [
    ...(Array.isArray(show) ? show : [show]),
    h('details', { class: 'card gm-drawer' },
      h('summary', null, '📖 Quick Rules Reference'),
      h('div', { class: 'gm-drawer-body' }, ...(Array.isArray(rules) ? rules : [rules]))),
  ];
}

function renderPane() {
  if (typing()) { panePending = true; return; }
  const scroll = window.scrollY;
  if (!state) { fill(paneEl, ui.tab === 'setup' ? setupTab() : h('p', { class: 'empty' }, 'Loading…')); return; }
  const tabs = { play: playTab, party: crawlersTab, stage: stageTab, setup: setupTab };
  fill(paneEl, (tabs[ui.tab] || playTab)());
  window.scrollTo(0, scroll);
}

const crawlerName = (cid) => idx.crawlers.get(cid)?.name ?? cid;
const presentCrawlers = () => pack.crawlers.filter((c) => !state.crawlers[c.id].absent);

// ---------------- Board (battle map with tokens)
// One board element for the whole session, moved between the Board and Fight tabs, so tokens
// keep their elements and slide when they move.
const boardWrap = h('div', { class: 'gm-board' });
const gmBoard = createBoardView(boardWrap, {
  label: 'Battle map: drag a token to move it',
  onDrop: (tokenId, cell) => { ui.boardSel = null; dispatch({ type: 'move-token', tokenId, col: cell.col, row: cell.row }); },
  onToken: (tokenId) => { ui.boardSel = ui.boardSel === tokenId ? null : tokenId; render(); },
  onCell: (cell) => {
    if (!ui.boardSel) return;
    const tokenId = ui.boardSel;
    ui.boardSel = null;
    dispatch({ type: 'move-token', tokenId, col: cell.col, row: cell.row });
  },
  onGhost: (crawlerId) => dispatch({ type: 'accept-move', crawlerId }),
});

function boardPanel() {
  const scene = idx.scenes.get(state.sceneId);
  const view = publicView(state, idx, pack);
  const board = view.board;
  if (!board) return h('p', { class: 'empty' }, 'This scene has no battle map with a grid.');
  if (ui.boardSel && !board.tokens.some((t) => t.id === ui.boardSel) && !trayPieces(board).some((p) => p.id === ui.boardSel)) ui.boardSel = null;
  const sel = board.tokens.find((t) => t.id === ui.boardSel);
  gmBoard.update(board, scene.map, base, sel ? { reach: reachOf(sel, board), target: null } : {});
  gmBoard.select(ui.boardSel);
  const tray = trayPieces(board);
  return [
    boardWrap,
    h('div', { class: 'row board-help' },
      sel
        ? [h('b', null, `${sel.name}:`), ` tap a ${board.grid.type === 'hex' ? 'hex' : 'square'} to move. ${sel.kind === 'crawler' ? 'Shaded = one Move.' : ''}`, btn('Take off the map', () => { ui.boardSel = null; dispatch({ type: 'remove-token', tokenId: sel.id }); }), btn('Cancel', () => { ui.boardSel = null; render(); })]
        : ui.boardSel ? [h('b', null, `${tray.find((p) => p.id === ui.boardSel)?.name ?? 'Piece'}:`), ' tap where it goes.', btn('Cancel', () => { ui.boardSel = null; render(); })]
          : h('span', { class: 'muted small' }, `Drag a token, or tap it and then a ${board.grid.type === 'hex' ? 'hex' : 'square'}. 1 ${board.grid.type === 'hex' ? 'hex' : 'square'} = ${board.grid.feet} ft. Players can move their own token from their phone.`),
    ),
    board.proposals.length ? h('div', { class: 'board-asks' },
      board.proposals.map((p) => {
        const from = board.tokens.find((t) => t.id === p.tokenId);
        const steps = from ? distance(board.grid, from, p) : null;
        return h('div', { class: 'bank-item' }, h('b', null, `${p.name} wants to move`), h('span', { class: 'muted small' }, steps === null ? 'onto the map' : `${steps} ${board.grid.type === 'hex' ? (steps === 1 ? 'hex' : 'hexes') : (steps === 1 ? 'square' : 'squares')} (${steps * board.grid.feet} ft)`), h('span', { class: 'spacer' }),
          btn('✓ OK', () => dispatch({ type: 'accept-move', crawlerId: p.crawlerId }), { class: 'primary' }),
          btn('✗ No', () => dispatch({ type: 'decline-move', crawlerId: p.crawlerId })));
      }),
      board.proposals.length > 1 ? btn(`✓ OK all ${board.proposals.length}`, () => dispatch({ type: 'accept-move' }), { class: 'primary' }) : null,
    ) : null,
    tray.length ? h('div', { class: 'row board-tray' }, h('span', { class: 'muted small' }, 'Not on the map:'), tray.map((p) => btn(p.name, () => { ui.boardSel = ui.boardSel === p.id ? null : p.id; render(); }, { class: ui.boardSel === p.id ? 'on' : '', title: 'Tap, then tap the map' }))) : null,
  ];
}

/** Pieces that could go on the board but aren't there: the party, the fight's mobs, the scene's people. */
function trayPieces(board) {
  const on = new Set(board.tokens.map((t) => t.id));
  const scene = idx.scenes.get(state.sceneId);
  const out = [];
  for (const c of presentCrawlers()) if (!on.has(`c:${c.id}`)) out.push({ id: `c:${c.id}`, name: c.name });
  for (const m of Object.values(state.encounter?.monsters || {})) if (!m.hidden && !on.has(m.id)) out.push({ id: m.id, name: m.name });
  for (const nid of scene?.npcs || []) if (!on.has(`n:${nid}`) && idx.npcs.has(nid)) out.push({ id: `n:${nid}`, name: idx.npcs.get(nid).name });
  return out;
}

function reachOf(t, board) {
  if (t.kind !== 'crawler') return null;
  const move = Number.parseInt(idx.crawlers.get(t.crawlerId)?.move, 10);
  return move > 0 ? { from: { col: t.col, row: t.row }, steps: Math.floor(move / board.grid.feet) } : null;
}

function boardTab() {
  const scene = idx.scenes.get(state.sceneId);
  const g = gridOf(scene);
  return [
    h('div', { class: 'card row' },
      h('div', null, h('h2', null, scene?.title ?? 'No scene'), h('span', { class: 'muted' }, g ? `${g.cols}×${g.rows} ${g.type === 'hex' ? 'hexes' : 'squares'}, ${g.feet} ft each` : 'No battle map')),
      h('span', { class: 'spacer' }),
      g ? btn('🧑‍🤝‍🧑 Party to the start', () => dispatch({ type: 'place-party' })) : null,
      g ? h('label', { class: 'row small', title: 'Exploring, phones always ask first. In a fight they move straight away unless this is on.' }, h('input', { type: 'checkbox', checked: state.moveApproval === 'always', onchange: (e) => dispatch({ type: 'move-approval', value: e.target.checked ? 'always' : 'auto' }) }), 'Approve every move (fights too)') : null,
      g ? btn('Clear the board', () => { if (confirm('Take every token off this map?')) dispatch({ type: 'clear-board' }); }, { class: 'danger' }) : null,
    ),
    g ? boardPanel() : h('p', { class: 'empty' }, scene?.map ? 'This scene has a map but no grid, so there are no tokens. Add "grid" to the scene in the pack (see the README).' : 'This scene has no map. Pick another scene on the Scene tab.'),
  ];
}

// ---------------- Narrator: reads the Read aloud boxes in a voice installed on this Mac
// While it speaks, the words go to the TV (a chat bubble where they fade in as they're said).
const narrator = createNarrator({ onChange: () => { render(); autopilotSoon(300); }, onCue: (cue) => net.send({ type: 'narration', ...cue }).catch(() => {}) });
const NARRATOR_SAMPLE = 'Welcome, crawlers. The stairwell is behind you, the dungeon is ahead, and the audience is watching. Try to make it entertaining.';

/** Resolve `/content/audio/…` URLs for each paragraph of a scene's Read aloud box. */
function sceneAudioUrls(scene) {
  if (!scene?.readAloud?.length) return null;
  const key = MODE === 'party' ? gmKey() : '';
  const suffix = key ? `?key=${encodeURIComponent(key)}` : '';
  const urls = scene.readAloud.map((_, i) => {
    const rel = audioFileFor(scene.id, i, info?.audio, scene.readAloudAudio);
    return rel ? `${asset(base, rel)}${suffix}` : null;
  });
  return urls.some(Boolean) ? urls : null;
}

/**
 * A Read aloud box with 🎙️ Narrate (or ⏹ Stop) and ▶ on each paragraph. Narrate reads only what's
 * due (guide.js readAloudPlan): the current step's paragraphs, or the ones no step reads later, so
 * no paragraph is read twice or ahead of its moment. Each paragraph says which step reads it.
 */
function readAloudBlock(scene) {
  const paras = scene.readAloud;
  const plan = scene.id === state.sceneId ? readAloudPlan(state, idx, scene.id) : { now: paras.map((_, i) => i), read: [], owner: paras.map(() => null), again: false };
  const playing = (narrator.current?.key === `scene:${scene.id}` || narrator.current?.key?.startsWith(`scene:${scene.id}:`)) ? narrator.current : null;
  const read = new Set(plan.read);
  const voice = narrator.voice();
  const audio = sceneAudioUrls(scene);
  const clipCount = audio ? audio.filter(Boolean).length : 0;
  const label = clipCount === paras.length
    ? 'recorded voice'
    : clipCount > 0
      ? `recorded (${clipCount}/${paras.length}) + ${voice ? voice.name : 'browser voice'}`
      : (voice ? voice.name : 'default voice');
  return h('section', null,
    h('div', { class: 'row read-head' },
      h('h3', null, 'Read aloud'),
      narrator.available ? (playing
        ? btn('⏹ Stop', () => narrator.stop(), { class: 'narrate-btn on' })
        : btn(plan.again ? '🎙️ Read it all again' : `🎙️ Narrate${plan.now.length < paras.length ? ` (${plan.now.length === 1 ? `paragraph ${plan.now[0] + 1}` : `${plan.now.length} paragraphs`})` : ''}`,
          () => narrateParas(scene, plan.now), { class: 'narrate-btn', title: 'Read aloud what’s due now, in the narrator voice (Setup tab to change it)' })) : null,
      narrator.available ? h('span', { class: 'muted small' }, label) : null,
    ),
    h('div', { class: 'read-aloud' }, paras.map((p, i) => h('p', { class: playing && speakingIds?.[playing.para] === i ? 'speaking' : read.has(i) ? 'was-read' : null },
      narrator.available ? btn('▶', () => narrateParas(scene, [i]), { class: 'para-play', 'aria-label': `Narrate paragraph ${i + 1}`, title: 'Read just this paragraph' }) : null,
      p,
      read.has(i) || plan.owner[i] !== null ? h('span', { class: 'muted small para-tag' }, read.has(i) ? ' ✓ read' : ` · step ${plan.owner[i] + 1} reads this`) : null))),
  );
}

let speakingIds = null; // which Read aloud paragraphs the narrator is reading, in order
/** Narrate some paragraphs of a scene's Read aloud box (with its recorded clips) and note them as read. */
function narrateParas(scene, list) {
  const n = scene.readAloud?.length || 0;
  const ids = list.filter((i) => i >= 0 && i < n);
  if (!ids.length) return false;
  const all = sceneAudioUrls(scene);
  const key = ids.length === n ? `scene:${scene.id}` : `scene:${scene.id}:${ids.join(',')}`;
  speakingIds = ids;
  narrator.speak(key, ids.map((i) => scene.readAloud[i]), 0, { show: true, audio: all && ids.map((i) => all[i] ?? null) });
  if (scene.id === state.sceneId) dispatch({ type: 'read-aloud', sceneId: scene.id, paras: ids });
  return true;
}

function narratorCard() {
  if (!narrator.available) return h('section', { class: 'card' }, h('h3', null, '🎙️ Fallback Computer Voice'), h('p', { class: 'muted' }, 'This browser can’t speak. Try Safari or Chrome on the Mac.'));
  const list = narrator.voices();
  const voice = narrator.voice();
  const s = narrator.settings;
  const slider = (label, key, min, max, hint) => h('label', { class: 'narr-slider' },
    h('span', null, label),
    h('input', { type: 'range', min, max, step: '0.05', value: s[key], onchange: (e) => narrator.setSettings({ [key]: Number(e.target.value) }) }),
    h('span', { class: 'muted small' }, `${s[key].toFixed(2)} ${hint}`));
  const plain = !voice || !isMaleVoice(voice) || !/enhanced|premium|natural|neural/i.test(voice.name);
  return h('section', { class: 'card' },
    h('h3', null, '🎙️ Fallback Computer Voice'),
    h('p', { class: 'muted small' }, 'Offline fallback only — used when no Gemini pre-recorded clip or Live Gemini TTS audio is available. Recorded & Live Gemini voices always play at native studio speed (1.0×).'),
    list.length
      ? h('label', { class: 'narr-slider' }, h('span', null, 'Voice'), h('select', { 'aria-label': 'Fallback narrator voice', onchange: (e) => narrator.setSettings({ voiceURI: e.target.value }) },
        list.map((v, i) => h('option', { value: v.voiceURI, selected: v.voiceURI === voice?.voiceURI }, `${i === 0 ? '★ ' : ''}${v.name} (${v.lang})`))))
      : h('p', { class: 'muted' }, 'No English voices found yet. They can take a moment to load; if none appear, see the tip below.'),
    slider('Fallback speed', 'rate', '0.6', '1.3', '(1 = normal)'),
    slider('Fallback pitch', 'pitch', '0.5', '1.2', '(lower = deeper)'),
    h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: s.showOnTv, onchange: (e) => narrator.setSettings({ showOnTv: e.target.checked }) }), 'Show the words on the TV as they’re spoken'),
    h('div', { class: 'row' },
      narrator.current?.key === 'test' ? btn('⏹ Stop', () => narrator.stop()) : btn('▶ Test computer fallback', () => narrator.speak('test', [NARRATOR_SAMPLE], 0, { pronunciations: pack?.pronunciations }), { class: 'ghost' }),
      btn('Reset speed and pitch', () => narrator.setSettings({ rate: NARRATION_DEFAULTS.rate, pitch: NARRATION_DEFAULTS.pitch }), { class: 'ghost' })),
    plain ? h('p', { class: 'small' }, '💡 Tip: For the best voice, use Gemini pre-recorded clips + Live Gemini TTS above (instead of the computer fallback).') : null,
    info?.audio?.length ? h('p', { class: 'small' }, `🎧 Found ${info.audio.length} studio Gemini clip${info.audio.length === 1 ? '' : 's'} in audio/ — matching Read aloud & System lines play those automatically at native 1.0× speed.`) : null,
  );
}

// ---------------- Scene
function sceneTab() {
  if (inSession()) return sessionTab();
  const scene = idx.scenes.get(state.sceneId) || pack.scenes?.[0];
  const list = h('div', { class: 'scene-list' }, (pack.scenes || []).map((s) => btn(s.title, () => dispatch({ type: 'set-scene', sceneId: s.id }), { class: s.id === state.sceneId ? 'on' : '' })));
  if (!scene) return [list, h('p', { class: 'empty' }, 'This pack has no scenes yet.')];
  const ro = state.roam;
  return [
    list,
    // free roam is on: who's ready to move on, and the button that ends it
    ro ? h('div', { class: 'card attn' }, h('div', { class: 'row' },
      h('div', null, h('b', null, `🧭 ${ro.title || 'Free roam'} is on`), h('p', { class: 'muted small' }, `The phones move without asking.${ro.label ? ` They meet at ${ro.label}.` : ''}${Object.keys(ro.leave || {}).length ? ` Ready to move on: ${Object.keys(ro.leave).map((cid) => idx.crawlers.get(cid)?.name ?? cid).join(', ')}.` : ''}`)),
      h('span', { class: 'spacer' }),
      btn('End free roam', () => dispatch({ type: 'roam-end', why: 'the GM' }), { class: 'primary' }))) : null,
    h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('div', null, h('h2', null, scene.title), scene.subtitle ? h('p', { class: 'muted' }, scene.subtitle) : null),
        h('span', { class: 'spacer' }),
        scene.id !== state.sceneId ? btn('▶ Play this scene', () => { if (dispatch({ type: 'set-scene', sceneId: scene.id }) && state.tv.mode === 'lobby') dispatch({ type: 'tv', mode: 'scene' }); }) : h('span', { class: 'pill' }, '▶ Now playing'),
      ),
    ),
    scene.id === state.sceneId ? nextUpCard(scene) : h('p', { class: 'muted small' }, 'You’re looking at another scene. Press ▶ Play this scene to make it the current one.'),
    tipBoxes(scene),
    scene.id === state.sceneId ? movingCard(scene) : null,
    scene.readAloud?.length ? readAloudBlock(scene) : null,
    scene.gmNotes?.length ? h('section', null, h('h3', null, 'GM notes'), h('ul', { class: 'gm-notes' }, scene.gmNotes.map((n) => h('li', null, n)))) : null,
    scene.npcs?.length ? h('section', null, h('h3', null, 'People here'), scene.npcs.map((id) => npcCard(idx.npcs.get(id)))) : null,
    scene.encounters?.length ? h('section', null, h('h3', null, 'Fights'), h('div', { class: 'bank' }, scene.encounters.map((e) => h('div', { class: 'bank-item' },
      h('div', null, h('div', { class: 't' }, e.label || e.id), h('div', { class: 'x' }, e.monsters.map((g) => `${g.perCrawler ? `${encounterSize(g, playingNow())} (${g.perCrawler} per crawler${g.count ? ` + ${g.count}` : ''})` : `${g.count ?? 1}×`} ${idx.monsters.get(g.monsterId)?.name}`).join(', '))),
      h('div', { class: 'row' },
        btn('⚔️ Start fight', () => { if (dispatch({ type: 'encounter-start', sceneId: scene.id, encounterId: e.id })) { ui.tab = 'play'; ui.playSub = 'fight'; render(); } }, { class: 'primary', title: 'The mobs act first' }),
        btn('🗡️ Ambush', () => { if (dispatch({ type: 'encounter-start', sceneId: scene.id, encounterId: e.id, surprise: 'crawlers' })) { ui.tab = 'play'; ui.playSub = 'fight'; render(); } }, { title: 'The crawlers got the drop on them: one free action each first' })),
    )))) : null,
  ];
}

function npcAudioUrl(npc, lineIndex) {
  const rel = npcAudioFileFor(npc?.id, lineIndex, info?.audio, npc?.lineAudio);
  if (!rel) return null;
  const key = MODE === 'party' ? gmKey() : '';
  return `${asset(base, rel)}${key ? `?key=${encodeURIComponent(key)}` : ''}`;
}

/** Play an NPC's recorded clip for a scripted line, if the content folder has one. */
/**
 * A recorded clip from the content folder's audio/ (crawl/voices.mjs makes them): the System's
 * messages, rewards, a boss, the fight caller. Nothing plays when there's no clip, and a clip never
 * talks over the narrator or an NPC.
 */
function playClip(stem, text, who) {
  if (!stem || narrator.current || !narrator.available) return;
  const rel = matchAudioStem(stem, info?.audio);
  if (!rel) return;
  const key = MODE === 'party' ? gmKey() : '';
  narrator.speak(`clip:${stem}`, [String(text || '')], 0, { show: false, audio: [`${asset(base, rel)}${key ? `?key=${encodeURIComponent(key)}` : ''}`], who });
}

function sayRecorded(npcId, line) {
  const npc = idx.npcs.get(npcId);
  const i = line ? (npc?.lines || []).indexOf(line) : -1;
  const url = i >= 0 ? npcAudioUrl(npc, i) : null;
  if (url) narrator.speak(`npc:${npcId}:${i}`, [line], 0, { show: true, audio: [url], who: `💬 ${npc.name}` });
  // a line that isn't one of the NPC's scripted ones (a nudge, a rest answer): its own clip
  else if (npc && line) playLines(npcId, [line]);
}

/**
 * Play the recorded clips of lines the game is showing now (a card, its question, the story the
 * rolls unlocked, a nudge), named from who says them and their words (lineStem; voices.mjs records
 * them). Lines without a clip are skipped; nothing plays over the narrator or an NPC. NPC lines
 * show in the TV's bubble; the System's are on the card already. Returns true if anything played.
 */
function playLines(who, texts) {
  if (narrator.current || !narrator.available) return false;
  const found = [];
  for (const t of texts || []) {
    const rel = t ? matchAudioStem(lineStem(who, t), info?.audio) : null;
    if (rel) found.push([String(t), rel]);
  }
  if (!found.length) return false;
  const key = MODE === 'party' ? gmKey() : '';
  const npc = idx.npcs.get(who);
  narrator.speak(`clip:${lineStem(who, found.map(([t]) => t).join('|'))}`, found.map(([t]) => t), 0, {
    show: !!npc, audio: found.map(([, rel]) => `${asset(base, rel)}${key ? `?key=${encodeURIComponent(key)}` : ''}`), who: npc ? `💬 ${npc.name}` : '📣 The System',
  });
  return true;
}

function npcCard(npc) {
  if (!npc) return null;
  const onTable = state.table.mode === 'npc' && state.table.npcId === npc.id;
  const lineInput = h('input', { type: 'text', placeholder: 'Type a line for the TV…', value: '', 'aria-label': `Line for ${npc.name}` });
  return h('div', { class: 'card', style: { marginBottom: '8px' } },
    h('div', { class: 'row' },
      portrait(base, npc.portrait, npc.name),
      h('div', { style: { flex: '1', minWidth: '0' } }, h('b', null, npc.name), h('div', { class: 'muted small' }, npc.description || '')),
      btn(onTable ? '✓ On TV (tap to clear)' : '👤 Show on TV', () => dispatch(onTable ? { type: 'table', mode: 'idle' } : { type: 'table', mode: 'npc', npcId: npc.id, line: '' }), { class: onTable ? 'on' : '' }),
    ),
    npc.gmNotes ? h('p', { class: 'gm-notes small' }, npc.gmNotes) : null,
    npc.lines?.length ? h('div', { class: 'bank' }, npc.lines.map((line, i) => {
      const url = npcAudioUrl(npc, i);
      const lineKey = `npc:${npc.id}:${i}`;
      const speaking = narrator.current?.key === lineKey;
      return h('div', { class: 'bank-item' },
        h('span', null, `“${line}”`),
        speaking
          ? btn('⏹ Stop', () => narrator.stop(), { class: 'narrate-btn on' })
          : btn(url ? '🔊 Say' : '💬 Say', () => {
              dispatch({ type: 'table', mode: 'npc', npcId: npc.id, line });
              if (url) narrator.speak(lineKey, [line], 0, { show: true, audio: [url], who: `💬 ${npc.name}` });
            }),
      );
    })) : null,
    h('div', { class: 'row', style: { marginTop: '6px' } }, lineInput, btn('💬 Say', () => { if (lineInput.value.trim()) { dispatch({ type: 'table', mode: 'npc', npcId: npc.id, line: lineInput.value.trim() }); lineInput.value = ''; } })),
  );
}

// ---------------- GM coach: the scene checklist, the book's GM Tips and the fight prompts (guide.js)
/** The words on a checklist step's or prompt's button. */
function doLabel(d) {
  if (d.narrate) return '🎙️ Narrate';
  if (d.tv) return d.tv === 'lobby' ? '📺 Lobby on TV' : '📺 Off the lobby (the TV follows the game)';
  if (d.approach) return `🚶 ${idx.npcs.get(d.approach)?.name ?? 'They'} walks up to the party`;
  if (d.npc) return `👤 Show ${idx.npcs.get(d.npc)?.name ?? 'them'}${d.line ? ' saying it' : ''}`;
  if (d.announce) return '📢 Send it';
  if (d.fight) return d.ambush ? '🗡️ Start it as an ambush' : '⚔️ Start the fight';
  if (d.achievement) return `🏆 Award${d.on || d.pick ? '' : ' everyone'}`;
  if (d.loot) return d.pick ? '🎁 Give the box' : '🎁 Give everyone the box';
  if (d.bossIntro) return '👑 Boss intro';
  if (d.clock !== undefined) return d.clock === null ? '⏳ Take the floor clock off' : `⏳ Set the floor clock to ${d.clock} h`;
  if (d.timer === 'off') return '⏱️ Take the countdown off the TV';
  if (d.timer) return d.race ? `⏳ Start the ${d.timer}-minute countdown` : `⏱️ ${d.timer}-minute timer`;
  if (d.rest) return `😴 ${idx.rules.rests?.[d.rest]?.label ?? 'Rest'}`;
  if (d.scene) return `▶ ${idx.scenes.get(d.scene)?.title ?? 'Next scene'}`;
  if (d.heal) return `+${d.amount} health`;
  if (d.effect) return `▼ ${idx.effects.get(d.effect)?.name ?? 'Effect'}${d.on === 'all' ? ' on everyone' : ''}`;
  if (d.endFight) return 'End fight';
  if (d.roam) return `🧭 Start free roam${d.roam.label ? ` (meet at ${d.roam.label})` : ''}`;
  if (d.crossroads) return '🧭 Open Crossroads vote';
  if (d.sitOut) return '💤 Sit out the ones with no phone';
  return 'Do it';
}

/** Do what a checklist step or fight prompt says, then `after()` once it has happened. */
function doIt(d, scene, after = () => {}) {
  if (d.effect && d.on === 'all') {
    // everyone still standing (the floor falls in under all of them)
    const ids = Object.entries(state.crawlers).filter(([, c]) => !c.absent && c.hp > 0).map(([cid]) => cid);
    if (ids.map((cid) => dispatch({ type: 'effect-add', targetId: crawlerTarget(cid), effectId: d.effect })).every(Boolean)) after();
    return;
  }
  if (d.effect && !d.targetId) {
    // the prompt doesn't know who (damage typed in by hand): ask
    pickCrawlers(doLabel(d), idx.effects.get(d.effect)?.text || '', (ids) => {
      if (ids.map((cid) => dispatch({ type: 'effect-add', targetId: crawlerTarget(cid), effectId: d.effect })).every(Boolean)) after();
    });
    return;
  }
  if (d.pick && (d.achievement || d.loot)) {
    // "who earned it?": tick the crawlers, then award / give
    pickCrawlers(doLabel(d).replace(' everyone', '').replace('everyone ', ''), d.achievement ? idx.achievements.get(d.achievement)?.title : idx.lootBoxes.get(d.loot)?.name, (ids) => {
      if (doNow({ ...d, pick: false, ids }, scene)) after();
    });
    return;
  }
  // free roam and Crossroads hold their step open until resolved
  if (d.roam || d.crossroads) return void doNow(d, scene);
  if (doNow(d, scene)) after();
}

/** Tick who: a dialog with a checkbox per crawler at the table. */
function pickCrawlers(title, what, onOk) {
  const chosen = new Set();
  openDialog(title, [
    what ? h('p', null, h('b', null, what)) : null,
    h('p', { class: 'muted small' }, 'Who gets it?'),
    h('div', { class: 'check-row' }, presentCrawlers().map((c) => h('label', null, h('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? chosen.add(c.id) : chosen.delete(c.id)) }), c.name))),
    h('div', { class: 'row', style: { marginTop: '10px' } },
      btn('OK', () => { if (!chosen.size) { toast('Tick who gets it, or Cancel'); return; } dialogEl.close(); onOk([...chosen]); }, { class: 'primary' }),
      btn('Nobody this time', () => dialogEl.close(), { class: 'ghost' })),
  ]);
}

function doNow(d, scene) {
  const everyone = () => presentCrawlers().map((c) => c.id);
  const who = () => (d.ids ? d.ids : d.targetId?.startsWith('c:') ? [d.targetId.slice(2)] : everyone());
  if (d.narrate) {
    const ids = Array.isArray(d.narrate) ? d.narrate : (scene.readAloud || []).map((_, i) => i);
    if (!ids.length || !narrator.available) {
      if (ids.length && scene.id === state.sceneId) dispatch({ type: 'read-aloud', sceneId: scene.id, paras: ids });
      toast('Read it aloud yourself (no narrator voice here).');
      return true;
    }
    narrateParas(scene, ids);
    return true;
  }
  if (d.tv) return dispatch({ type: 'tv', mode: d.tv });
  if (d.approach) {
    // on the map: they appear and walk up, a cell at a time (as autopilot does it)
    if (!scene.grid) return true;
    const walk = () => {
      if (approachGap(state, idx, scene.id, d.approach) <= 1) return;
      if (dispatch({ type: 'npc-walk', sceneId: scene.id, npcId: d.approach })) setTimeout(walk, 600);
    };
    walk();
    return true;
  }
  if (d.npc) {
    const npc = idx.npcs.get(d.npc);
    const line = typeof d.line === 'number' ? npc?.lines?.[d.line] ?? '' : d.line || '';
    const ok = dispatch({ type: 'table', mode: 'npc', npcId: d.npc, line });
    if (ok) sayRecorded(d.npc, line);
    return ok;
  }
  if (d.announce) { const a = idx.announcements.get(d.announce); const ok = dispatch({ type: 'announce', title: a.title, text: a.text }); if (ok) playClip(`announce-${a.id}`, a.text, '📣 The System'); return ok; }
  if (d.fight) { const ok = dispatch({ type: 'encounter-start', sceneId: scene.id, encounterId: d.fight, surprise: d.ambush ? 'crawlers' : null }); if (ok) { ui.tab = 'play'; ui.playSub = 'fight'; render(); } return ok; }
  if (d.achievement) { const ok = dispatch({ type: 'award-achievement', crawlerIds: who(), achievementId: d.achievement }); if (ok) playClip(`ach-${d.achievement}`, '', '📣 The System'); return ok; }
  if (d.loot) return who().map((cid) => dispatch({ type: 'give-loot', crawlerId: cid, lootBoxId: d.loot })).every(Boolean);
  if (d.bossIntro) { const ok = dispatch({ type: 'boss-intro', monsterId: d.bossIntro }); if (ok) playClip(`boss-${d.bossIntro}`, '', '👑 Boss'); return ok; }
  if (d.clock !== undefined) return dispatch({ type: 'clock', hoursLeft: d.clock === null ? null : Number(d.clock) });
  if (d.timer === 'off') return dispatch({ type: 'timer', clear: true });
  if (d.timer) return dispatch({ type: 'timer', minutes: Number(d.timer), label: d.label || (d.race ? 'Time left' : 'Brain break'), ...(d.race ? { race: true, done: d.done } : {}) });
  if (d.rest) { const r = idx.rules.rests[d.rest]; return confirm(`${r.label}: everyone present rests ${r.hours} hour(s)?`) && dispatch({ type: 'rest', kind: d.rest }); }
  if (d.scene) { const ok = dispatch({ type: 'set-scene', sceneId: d.scene }); if (ok) { dispatch({ type: 'tv', mode: 'scene' }); ui.tab = 'play'; ui.playSub = 'scene'; window.scrollTo(0, 0); render(); } return ok; }
  if (d.heal) return dispatch({ type: 'hp', targetId: d.heal, delta: Number(d.amount) || 0 });
  if (d.effect) return dispatch({ type: 'effect-add', targetId: d.targetId, effectId: d.effect });
  if (d.endFight) return confirm('End this fight? Injuries from it land now.') && dispatch({ type: 'encounter-end' });
  // free roam (roam.js): the phones move without asking until you end it (the Scene tab's button)
  if (d.roam) return dispatch({ type: 'roam', sceneId: scene.id, index: (scene.beats || []).findIndex((b) => b.do === d), gate: d.roam.gate || [], label: d.roam.label || '', minutes: Number(d.roam.minutes) || 0, text: d.roam.text || '', title: d.roam.title || 'Free roam' });
  if (d.crossroads) return dispatch({ type: 'campaign/crossroads-open', crossroadsId: d.crossroads, sceneId: scene.id, beatIndex: (scene.beats || []).findIndex((b) => b.do === d) });
  if (d.sitOut) {
    const idle = presentCrawlers().filter((c) => !state.crawlers[c.id].claimedBy);
    if (!idle.length) { toast('Everyone here has a phone'); return true; }
    if (!confirm(`Mark ${idle.map((c) => c.name).join(', ')} as sitting out? They leave the TV and the fights (💤 on the Crawlers tab brings them back).`)) return false;
    return idle.map((c) => dispatch({ type: 'absent', crawlerId: c.id, absent: true })).every(Boolean);
  }
  return false;
}

/** The step that's up now, big, with its button; the whole checklist under it. */
function nextUpCard(scene) {
  const g = sceneGuide(state, idx, scene.id);
  if (!g || (!g.count && !g.goal)) return null;
  const tick = (b, done = true) => dispatch({ type: 'beat', sceneId: scene.id, index: b.index, done });
  const plan = scene.readAloud?.length ? readAloudPlan(state, idx, scene.id) : null;
  const wasRead = (b) => !!(b.do?.narrate && plan?.stepRead(b));
  const stepButtons = (b) => [
    b.do && !wasRead(b) ? btn(doLabel(b.do), () => doIt(b.do, scene, () => tick(b)), { class: 'primary' }) : null,
    wasRead(b) ? h('span', { class: 'muted small' }, '✓ Already read aloud.') : null,
    btn(b.do && !wasRead(b) ? '✓ Done' : '✓ Done, next', () => tick(b), { class: b.do && !wasRead(b) ? 'ghost' : 'primary', title: 'Tick it off' }),
  ];
  let now;
  if (g.current) {
    now = h('div', { class: 'next-step' },
      h('div', { class: 'muted small' }, `Next up · step ${g.current.index + 1} of ${g.count}`),
      h('div', { class: 'next-text' }, g.current.text),
      g.current.tip ? h('p', { class: 'small next-tip' }, `💡 ${g.current.tip}`) : null,
      h('div', { class: 'row' }, stepButtons(g.current)));
  } else if (g.complete) {
    now = h('div', { class: 'next-step done' },
      h('div', { class: 'next-text' }, '✓ Scene done.'),
      g.breakMinutes ? h('p', { class: 'small' }, `The book suggests a ${g.breakMinutes}-minute brain break between scenes.`) : null,
      h('div', { class: 'row' },
        g.breakMinutes ? btn(`⏱️ ${g.breakMinutes}-minute break on the TV`, () => dispatch({ type: 'timer', minutes: g.breakMinutes, label: 'Brain break' })) : null,
        g.next ? btn(`▶ Go to ${g.next.title}`, () => doIt({ scene: g.next.id }, scene), { class: 'primary' }) : h('span', { class: 'muted' }, 'That’s the end of the adventure. 🎉')));
  }
  return h('section', { class: 'card next-up' },
    h('h3', null, '🧭 What to do now'),
    g.goal ? h('p', { class: 'goal' }, h('b', null, 'This scene: '), g.goal) : null,
    now,
    g.count ? h('details', { class: 'beats', open: ui.beatsOpen ?? false, ontoggle: (e) => { ui.beatsOpen = e.target.open; } },
      h('summary', null, `The whole scene, step by step (${g.doneCount}/${g.count} done)`),
      h('ol', null, g.beats.map((b) => h('li', { class: b.done ? 'done' : b === g.current ? 'now' : null },
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: b.done, onchange: (e) => tick(b, e.target.checked) }), h('span', null, b.text)),
        b.do && !b.done ? btn(doLabel(b.do), () => doIt(b.do, scene, () => tick(b)), { class: 'ghost small' }) : null)))) : null,
  );
}

/** The book's brown GM Tip boxes for a scene. */
function tipBoxes(scene) {
  const tips = (scene.tips || []).filter((t) => t?.text);
  if (!tips.length) return null;
  return h('section', { class: 'gm-tips' }, tips.map((t) => h('aside', { class: 'gm-tip' }, h('b', null, `GM Tip${t.title ? `: ${t.title}` : ''}`), h('p', null, t.text))));
}

/** The fight prompts for this step of the round, with buttons where a prompt can be done here. */
function fightCoach(compact = false) {
  const g = fightGuide(state, idx);
  if (!g) return null;
  const scene = idx.scenes.get(state.encounter.sceneId) || idx.scenes.get(state.sceneId);
  const shown = compact ? g.items.filter((i) => i.tone !== 'rule') : g.items;
  return h('ul', { class: `coach${compact ? ' compact' : ''}` }, shown.map((i) => h('li', { class: `tone-${i.tone}` },
    h('span', null, i.text),
    i.do || i.key ? h('span', { class: 'row' },
      i.do ? btn(doLabel(i.do), () => doIt(i.do, scene, () => { if (i.key && state.encounter) dispatch({ type: 'fight-tick', key: i.key }); }), { class: 'small' }) : null,
      i.key ? btn('✓', () => dispatch({ type: 'fight-tick', key: i.key }), { class: 'ghost small', 'aria-label': 'Done, hide this', title: 'Done, hide this' }) : null) : null)));
}

// ---------------- shared bits

/** Three-way Disadvantage / normal / Advantage switch. */
function advSeg(value, onChange, label = 'Advantage') {
  const opt = (v, text, title) => btn(text, () => onChange(v), { 'aria-pressed': String((value || null) === v), title });
  return h('div', { class: 'seg adv-seg', role: 'group', 'aria-label': label }, opt('dis', '▼ Dis', 'Disadvantage'), opt(null, '—', 'Normal'), opt('adv', '▲ Adv', 'Advantage'));
}

/** Health − / amount / + by whole slots. */
function hpCtl(t) {
  const amount = h('input', { type: 'number', min: '0', value: String(ui.amount[t.id] ?? ''), placeholder: String(t.slot), 'aria-label': `Amount for ${t.name}`, onchange: (e) => { ui.amount[t.id] = e.target.value; } });
  const adj = (sign) => { const n = Math.abs(Number(amount.value) || t.slot); ui.amount[t.id] = ''; dispatch({ type: 'hp', targetId: t.id, delta: sign * n }); };
  return h('div', { class: 'hp-ctl' }, h('span', { class: 'small muted' }, 'Health'), btn('−', () => adj(-1), { 'aria-label': `Hurt ${t.name}`, title: `− one slot (${t.slot}) or the amount typed` }), amount, btn('+', () => adj(1), { 'aria-label': `Heal ${t.name}`, title: `+ one slot (${t.slot}) or the amount typed` }));
}

function pips(n, max, label) {
  const el = h('span', { class: 'pips', 'aria-label': `${label}: ${n}` });
  for (let i = 0; i < Math.max(n, max); i += 1) el.append(h('span', { class: `pip${i < n ? ' on' : ''}` }));
  return el;
}

const floorNow = () => state.clock.floor;

// ---------------- Fight
function fightTab() {
  const enc = state.encounter;
  if (!enc) {
    const sel = h('select', { 'aria-label': 'Monster', onchange: (e) => { ui.customFight.monsterId = e.target.value; } }, (pack.monsters || []).map((m) => h('option', { value: m.id, selected: ui.customFight.monsterId === m.id }, m.name)));
    const count = h('input', { type: 'number', min: '1', max: '12', value: String(ui.customFight.count), style: { width: '64px' }, 'aria-label': 'How many', onchange: (e) => { ui.customFight.count = Math.max(1, Number(e.target.value) || 1); } });
    const start = (surprise) => dispatch({ type: 'encounter-start', label: 'Fight!', monsters: [{ monsterId: sel.value, count: Number(count.value) || 1 }], surprise });
    return [
      h('p', { class: 'empty' }, 'No fight running. Start one from the Scene tab, or build one here.'),
      pack.monsters?.length ? h('div', { class: 'card row' }, h('b', null, 'Quick fight:'), sel, count, btn('⚔️ Start', () => start(null), { class: 'primary' }), btn('🗡️ Ambush', () => start('crawlers'))) : null,
    ];
  }
  const addSel = h('select', { 'aria-label': 'Add a monster' }, (pack.monsters || []).map((m) => h('option', { value: m.id }, m.name)));
  const steps = enc.phase === 'surprise' ? ['surprise', ...PHASES] : PHASES;
  const monsters = Object.values(enc.monsters);
  return [
    h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('div', null, h('h2', null, enc.label), h('span', { class: 'muted' }, enc.round ? `Round ${enc.round} · Floor ${floorNow()}` : `Surprise round · Floor ${floorNow()}`)),
        h('span', { class: 'spacer' }),
        btn('Next step ▶', () => dispatch({ type: 'phase-next' }), { class: 'primary' }),
        btn('End fight', () => { if (confirm('End this fight? Injuries from it land now.')) dispatch({ type: 'encounter-end' }); }, { class: 'danger' }),
      ),
      h('div', { class: 'steps', role: 'group', 'aria-label': 'Round steps' }, steps.map((p, i) => btn(`${p === 'surprise' ? '★' : i + (enc.phase === 'surprise' ? 0 : 1)}. ${phaseName(p, idx.rules)}`, () => dispatch({ type: 'phase-set', phase: p }), { 'aria-current': enc.phase === p ? 'step' : null, class: enc.phase === p ? 'on' : '' }))),
      fightCoach(),
    ),
    enc.attacks.length ? h('section', null, h('h3', null, `Mob attacks this round (${enc.attacks.length})`), h('div', { class: 'gm-section' }, enc.attacks.map(incomingRow))) : null,
    gridOf(idx.scenes.get(state.sceneId)) ? h('details', { class: 'card gm-board-fold', open: ui.boardInFight !== false, ontoggle: (e) => { ui.boardInFight = e.target.open; } }, h('summary', null, '🗺️ Board'), boardPanel()) : null,
    h('section', null, h('h3', null, 'Mobs'), h('div', { class: 'gm-section' }, monsters.map(monsterRow))),
    h('div', { class: 'card row' }, h('b', null, 'Reinforcements:'), addSel, btn('+ Add', () => dispatch({ type: 'encounter-add', monsterId: addSel.value }))),
    h('section', null, h('h3', null, 'Crawlers'), h('div', { class: 'gm-section' }, presentCrawlers().map((c) => crawlerFightRow(c)))),
  ];
}

const STATUS_TEXT = { declared: 'coming', evading: 'evading…', evaded: '✓ evaded', hit: 'hits', rolling: 'rolling damage…', done: '✓ done' };
function incomingRow(a) {
  const target = describeTarget(state, idx, a.targetId);
  const attacker = describeTarget(state, idx, a.attackerId);
  const cid = a.targetId.slice(2);
  const retry = a.status === 'hit' && a.freeFailed && a.tries === 1;
  const buttons = [];
  if (a.status === 'declared' || retry) {
    buttons.push(btn(a.free && a.tries === 0 ? '🛡️ Free Evade' : '🛡️ Evade', () => dispatch({ type: 'evade', incomingId: a.id }), { title: `Roll ${target?.name}'s Evade for them` }));
    if (a.status === 'declared') buttons.push(btn('Takes it', () => dispatch({ type: 'take-hit', incomingId: a.id }), { class: 'ghost' }));
  }
  if (a.status === 'hit' || (a.status === 'declared' && state.encounter.phase === 'resolve')) buttons.push(btn('🎲 Roll damage', () => dispatch({ type: 'mob-damage', incomingId: a.id }), { class: 'primary' }));
  buttons.push(btn('✕', () => dispatch({ type: 'undeclare', incomingId: a.id }), { class: 'ghost', 'aria-label': 'Cancel this attack' }));
  const extras = [a.adv === 'adv' ? 'Adv' : a.adv === 'dis' ? 'Dis' : '', a.area ? 'area' : '', a.result === 'evaded' && a.area ? 'half damage' : '', a.extra ? `+${a.extra} dmg` : '', a.double ? '×2 dmg' : '', a.injury ? (idx.effects.get(a.injury)?.name ?? a.injury) : ''].filter(Boolean);
  return h('div', { class: `incoming status-${a.status}` },
    h('div', null, h('b', null, `${attacker?.name ?? '?'} → ${target?.name ?? '?'}`), ` · ${a.attackName}`,
      h('div', { class: 'muted small' }, `Evade Difficulty ${a.difficulty}${extras.length ? ` · ${extras.join(' · ')}` : ''}${state.crawlers[cid]?.claimedBy ? '' : ' · no phone'}`)),
    h('span', { class: `pill ${a.status === 'evaded' || a.status === 'done' ? 'ok' : a.status === 'hit' ? 'hot' : ''}` }, STATUS_TEXT[a.status] || a.status),
    h('div', { class: 'row' }, buttons),
  );
}

function monsterRow(m) {
  const t = describeTarget(state, idx, m.id);
  const def = idx.monsters.get(m.monsterId) || {};
  const targets = presentCrawlers();
  if (!ui.monsterTarget[m.id] || !targets.some((c) => crawlerTarget(c.id) === ui.monsterTarget[m.id])) ui.monsterTarget[m.id] = targets[0] ? crawlerTarget(targets[0].id) : '';
  const sel = h('select', { 'aria-label': `${t.name} targets`, onchange: (e) => { ui.monsterTarget[m.id] = e.target.value; } },
    targets.map((c) => h('option', { value: crawlerTarget(c.id), selected: ui.monsterTarget[m.id] === crawlerTarget(c.id) }, c.name)),
    h('option', { value: '*', selected: ui.monsterTarget[m.id] === '*' }, 'Everyone (area)'));
  const declared = state.encounter.attacks.filter((a) => a.attackerId === m.id).length;
  const declare = (ai) => {
    const v = sel.value;
    const targetIds = v === '*' ? targets.map((c) => crawlerTarget(c.id)) : [v];
    // out of reach: it uses its Move to close in first (as autopilot does), then swings if it can
    const first = v === '*' ? null : closeIn(state, idx, m.id, v, ai);
    if (first) dispatch({ type: 'mob-move', attackerId: m.id, col: first.col, row: first.row, toward: v });
    dispatch({ type: 'declare', attackerId: m.id, attack: ai, targetIds, adv: ui.monsterAdv[m.id] || null });
  };
  return h('div', { class: `combatant${t.down ? ' down' : ''}` },
    portrait(base, def.portrait, t.name),
    h('div', { style: { minWidth: '0' } },
      h('div', { class: 'row' }, h('span', { class: 'name' }, t.name), healthBar({ hp: t.hp, max: t.maxHp, label: `${t.name} health` }), t.down ? h('span', { class: 'pill hot' }, 'DOWN') : null, declared ? h('span', { class: 'pill' }, `${declared} declared`) : null),
      h('div', { class: 'stats' }, `Evade ${t.evade} · DR ${t.dr} · slots of ${t.slot}${def.rank ? ` · ${def.rank}` : ''}`),
      def.gmNotes ? h('div', { class: 'stats' }, `📝 ${def.gmNotes}`) : null,
      effectsRow(m.id, m),
      !t.down && def.attacks?.length ? h('div', { class: 'row small declare' },
        h('span', { class: 'muted' }, 'Attack'), sel,
        advSeg(ui.monsterAdv[m.id], (v) => { ui.monsterAdv[m.id] = v; renderPane(); }, `${t.name} Advantage`),
        def.attacks.map((a, ai) => btn(`⚔️ ${a.name}`, () => declare(ai), { title: `Evade Difficulty ${a.difficulty}, damage ${a.damage}${a.area ? ', area' : ''}${a.effects ? ` · ${a.effects}` : ''}` }))) : null,
    ),
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
      hpCtl(t),
      def.boss ? btn('👑 Intro', () => dispatch({ type: 'boss-intro', monsterId: def.id })) : null,
      btn('✕', () => dispatch({ type: 'encounter-remove', targetId: m.id }), { 'aria-label': `Remove ${t.name}`, class: 'ghost' }),
    ),
  );
}

function crawlerFightRow(def) {
  const tid = crawlerTarget(def.id);
  const t = describeTarget(state, idx, tid);
  const c = state.crawlers[def.id];
  return h('div', { class: `combatant${t.down ? ' down' : ''}` },
    portrait(base, def.portrait, def.name),
    h('div', { style: { minWidth: '0' } },
      h('div', { class: 'row' }, h('span', { class: 'name' }, def.name), healthBar({ hp: t.hp, max: t.maxHp, label: `${def.name} health` }), t.down ? h('span', { class: 'pill hot' }, 'DOWN') : null),
      h('div', { class: 'stats' }, `Evade ${modText(t.evade)} · DR ${t.dr} · slots of ${t.slot} · ${c.claimedBy ? '📱' : 'no phone'}`),
      effectsRow(tid, c),
    ),
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
      h('span', { class: 'small muted' }, 'Actions'), pips(c.actions, idx.rules.actionsPerRound, 'Actions left'),
      btn('−', () => dispatch({ type: 'actions', crawlerId: def.id, delta: -1 }), { 'aria-label': `${def.name}: one action fewer` }),
      btn('+', () => dispatch({ type: 'actions', crawlerId: def.id, delta: 1 }), { 'aria-label': `${def.name}: one more action` }),
      hpCtl(t),
    ),
  );
}

function effectsRow(tid, live) {
  const pills = (live.effects || []).map((e) => h('span', { class: `pill tag-${e.kind}`, title: e.text || '' },
    `${e.kind === 'buff' ? '▲' : '▼'} ${e.name}${e.rounds !== undefined && e.rounds !== null ? ` (${e.rounds})` : ''}`,
    e.roundDamage ? btn('🎲', () => dispatch({ type: 'effect-damage', targetId: tid, effectId: e.id }), { 'aria-label': `Roll ${e.name} damage`, title: `Roll ${e.roundDamage}` }) : null,
    btn('×', () => dispatch({ type: 'effect-remove', targetId: tid, effectId: e.id }), { 'aria-label': `Remove ${e.name}` })));
  return h('div', { class: 'effects' }, pills, btn('+ effect', () => askEffect(tid), { class: 'ghost small' }));
}

function askEffect(tid) {
  const catalog = [...idx.effects.values()].filter((e) => e.id !== 'dying');
  const pick = h('select', { 'aria-label': 'Effect from the list' }, h('option', { value: '' }, '— custom —'), catalog.map((e) => h('option', { value: e.id }, `${e.kind === 'buff' ? '▲' : '▼'} ${e.name}`)));
  const info = h('p', { class: 'muted small' }, '');
  pick.addEventListener('change', () => { info.textContent = idx.effects.get(pick.value)?.text || ''; });
  const name = h('input', { type: 'text', placeholder: 'e.g. Blinded', 'aria-label': 'Custom effect name' });
  const text = h('input', { type: 'text', placeholder: 'What it does (optional)', 'aria-label': 'What it does' });
  const pen = h('input', { type: 'number', placeholder: '0', style: { width: '70px' }, 'aria-label': 'Penalty to checks' });
  let adv = null;
  const advHolder = h('span');
  const paintAdv = () => fill(advHolder, advSeg(adv, (v) => { adv = v; paintAdv(); }, 'Advantage on rolls'));
  paintAdv();
  const add = (kind) => {
    const payload = pick.value ? { effectId: pick.value } : { name: name.value, text: text.value, kind, penalty: pen.value ? Number(pen.value) : undefined, adv };
    if (dispatch({ type: 'effect-add', targetId: tid, ...payload })) dialogEl.close();
  };
  openDialog(`Effect on ${describeTarget(state, idx, tid)?.name ?? ''}`, [
    h('div', { class: 'form-grid' }, h('label', null, 'From the list', pick), info),
    h('details', null, h('summary', null, 'Or make one up'),
      h('div', { class: 'form-grid' }, name, text, h('div', { class: 'row small' }, h('span', null, 'Checks'), pen, advHolder))),
    h('div', { class: 'row', style: { marginTop: '10px' } },
      btn('▲ Add as buff', () => add('buff')),
      btn('▼ Add as debuff', () => add('debuff'), { class: 'primary' }),
      btn('Cancel', () => dialogEl.close(), { class: 'ghost' }),
    ),
  ]);
}

function openDialog(title, body) {
  fill(dialogEl, h('h2', { class: 'display', style: { marginBottom: '10px' } }, title), body);
  dialogEl.showModal();
}

// ---------------- Crawlers
function crawlersTab() {
  return h('div', { class: 'crawler-cards' }, pack.crawlers.map((def) => {
    const c = state.crawlers[def.id];
    const tid = crawlerTarget(def.id);
    const t = describeTarget(state, idx, tid);
    const itemSel = h('select', { 'aria-label': `Give ${def.name} an item`, onchange: (e) => { ui.giveItem[def.id] = e.target.value; } }, (pack.items || []).map((it) => h('option', { value: it.id, selected: ui.giveItem[def.id] === it.id }, it.name)));
    const pen = effectPenalty(c.effects);
    return h('div', { class: `card crawler-card${c.absent ? ' absent' : ''}` },
      h('header', null,
        portrait(base, def.portrait, def.name),
        h('div', { style: { flex: '1', minWidth: '0' } }, h('b', null, def.name), h('div', { class: 'muted small' }, [def.race, def.class, `Lvl ${def.level ?? 1}`].filter(Boolean).join(' · '))),
        c.claimedBy ? h('span', { class: 'pill ok' }, '📱 joined') : h('span', { class: 'pill' }, state.veteran?.crawlerId === def.id ? '🎓 veteran' : '🤝 companion'),
      ),
      h('div', { class: 'row' }, healthBar({ hp: c.hp, max: def.health.max, label: `${def.name} health` }), hpCtl(t)),
      def.mana?.max ? h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Mana'), manaPips(c.mana, def.mana.max), btn('−', () => dispatch({ type: 'mana', crawlerId: def.id, delta: -1 }), { 'aria-label': 'Spend mana' }), btn('+', () => dispatch({ type: 'mana', crawlerId: def.id, delta: 1 }), { 'aria-label': 'Restore mana' })) : null,
      h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'AI Favor'), pips(c.favor, Number(def.aiFavor) || 0, 'AI Favor left'), btn('−', () => dispatch({ type: 'favor', crawlerId: def.id, delta: -1 }), { 'aria-label': 'Use AI Favor' }), btn('+', () => dispatch({ type: 'favor', crawlerId: def.id, delta: 1 }), { 'aria-label': 'Give AI Favor' })),
      h('div', { class: 'small muted' }, STAT_KEYS.map((k) => `${k.toUpperCase()} ${def.stats?.[k]?.enhanced ?? '?'} (${modText(def.stats?.[k]?.mod ?? 0)})`).join(' · '), ` · Evade ${modText(def.evade ?? 0)} · DR ${def.armor ?? 0}${pen ? ` · ${pen} to checks` : ''}`),
      effectsRow(tid, c),
      c.pendingInjuries.length ? h('p', { class: 'small', style: { color: 'var(--warn)' } }, `After this fight: ${c.pendingInjuries.map((x) => idx.effects.get(x)?.name ?? x).join(', ')}`) : null,
      h('details', null, h('summary', null, `Inventory (${c.inventory.length})${c.pendingLoot.length ? ` · ${c.pendingLoot.length} unopened box` : ''}`),
        c.inventory.map((s) => {
          const it = idx.items.get(s.itemId);
          return h('div', { class: 'row small' }, h('span', null, `${it?.icon || '•'} ${it?.name || s.itemId} ×${s.qty}${s.equipped ? ' (equipped)' : ''}`), h('span', { class: 'spacer' }), btn('−1', () => dispatch({ type: 'remove-item', crawlerId: def.id, itemId: s.itemId }), { class: 'ghost', 'aria-label': `Take one ${it?.name}` }));
        }),
        c.pendingLoot.map((p) => h('div', { class: 'row small' }, `🎁 ${idx.lootBoxes.get(p.lootBoxId)?.name} (unopened)`, lootOpensHere(idx, state.sceneId)
          ? btn('Open for them', () => dispatch({ type: 'open-loot', crawlerId: def.id, pendingId: p.id }), { class: 'ghost' })
          // the rules keep boxes shut outside a saferoom; the GM may still bend them
          : btn('Open anyway', () => confirm('Loot boxes only open in a saferoom, and this scene isn’t one. Open it anyway?') && dispatch({ type: 'open-loot', crawlerId: def.id, pendingId: p.id }), { class: 'ghost', title: 'Not a saferoom' }))),
        h('div', { class: 'row', style: { marginTop: '6px' } }, itemSel, btn('Give', () => dispatch({ type: 'give-item', crawlerId: def.id, itemId: itemSel.value }))),
      ),
      h('div', { class: 'row' },
        btn('🎲 Ask for a roll', () => askRollFor(def.id, '')),
        btn(c.absent ? '🙋 Back in' : '💤 Sitting out', () => dispatch({ type: 'absent', crawlerId: def.id, absent: !c.absent }), { title: 'Hide from the TV and leave out of fights' }),
        c.claimedBy ? btn('Release phone', () => dispatch({ type: 'release', crawlerId: def.id }), { class: 'ghost' }) : null,
        h('span', { class: 'muted small' }, `🏆 ${c.achievements.length}`),
      ),
    );
  }));
}

/** Ask a crawler for a check: pick the stat, the Difficulty (with the standard formulas) and Advantage. */
// crawlers in tonight's game, the same count the reducer uses to size a fight
function playingNow() {
  const all = Object.values(state.crawlers).filter((c) => !c.absent);
  return all.filter((c) => c.claimedBy).length || all.length;
}

function askRollFor(crawlerId, label) {
  const def = idx.crawlers.get(crawlerId);
  const f = floorNow();
  const base = idx.rules.difficultyBase;
  let adv = null;
  const lbl = h('input', { type: 'text', value: label, placeholder: 'e.g. Climb the shelf', 'aria-label': 'What the roll is for' });
  const expr = h('input', { type: 'text', value: '1d20', 'aria-label': 'Dice' });
  const diff = h('input', { type: 'number', placeholder: 'none', style: { width: '80px' }, 'aria-label': 'Difficulty' });
  const opposedMod = h('input', { type: 'number', value: '0', style: { width: '60px' }, 'aria-label': 'Their modifier' });
  const statCheck = h('input', { type: 'checkbox', 'aria-label': 'Plain stat check' });
  const advHolder = h('span');
  const paintAdv = () => fill(advHolder, advSeg(adv, (v) => { adv = v; paintAdv(); }));
  paintAdv();
  const pen = effectPenalty(state.crawlers[crawlerId].effects);
  openDialog(`Ask ${def.name} to roll`, [
    h('div', { class: 'form-grid' },
      h('label', null, 'For', lbl),
      h('div', null, h('div', { class: 'muted small' }, 'Stat (d20 + mod)'), h('div', { class: 'row small' }, STAT_KEYS.map((k) => btn(`${k.toUpperCase()} ${modText(def.stats?.[k]?.mod ?? 0)}`, () => { expr.value = `1d20${modText(def.stats?.[k]?.mod ?? 0)}`; if (!lbl.value) lbl.value = `${STAT_NAMES[k]} check`; })))),
      def.skills?.length ? h('label', null, 'Skill', h('select', { 'aria-label': 'Skill', onchange: (e) => {
        const k = def.skills[Number(e.target.value)];
        if (!k) return;
        if (!k.stat) { toast(`${k.name} is passive: no roll, it just applies`); return; }
        expr.value = `1d20+${k.rank}${modText(def.stats?.[k.stat]?.mod ?? 0)}`;
        lbl.value = `${k.name} check`;
        statCheck.checked = false;
        if (/unopposed/i.test(k.type || '')) diff.value = String(difficultyFor('unopposed', f, 0, base));
      } }, h('option', { value: '' }, 'Pick a skill…'), def.skills.map((k, i) => h('option', { value: String(i) }, `${k.name} (rank ${k.rank}${k.stat ? ` ${k.stat.toUpperCase()}` : ', passive'})`)))) : null,
      h('div', null, h('div', { class: 'muted small' }, def.skills?.length ? 'No rank in the skill? Use the stat button and set Disadvantage.' : 'Skill checks: type the rank in, e.g. 1d20+2+3'), h('label', null, 'Dice', expr)),
      h('div', null, h('div', { class: 'muted small' }, `Difficulty (Floor ${f})`), h('div', { class: 'row small' },
        btn(`Stat ${difficultyFor('stat', f, 0, base)}`, () => { diff.value = String(difficultyFor('stat', f, 0, base)); statCheck.checked = true; }, { title: `${base} + Floor` }),
        btn(`Skill ${difficultyFor('unopposed', f, 0, base)}`, () => { diff.value = String(difficultyFor('unopposed', f, 0, base)); statCheck.checked = false; }, { title: `Unopposed: ${base} + 2 × Floor` }),
        btn('Opposed', () => { diff.value = String(difficultyFor('opposed', f, Number(opposedMod.value) || 0, base)); statCheck.checked = false; }, { title: `${base} + their modifier + Floor` }), h('span', null, 'their mod'), opposedMod,
        diff)),
      h('div', { class: 'row small' }, h('span', null, 'Roll with'), advHolder),
      h('label', { class: 'row small' }, statCheck, 'Plain stat check (no Intervene)'),
      pen ? h('p', { class: 'muted small' }, `Their effects add ${pen} automatically.`) : null,
    ),
    h('div', { class: 'row', style: { marginTop: '10px' } }, btn('Ask', () => { if (dispatch({ type: 'request-roll', crawlerId, label: lbl.value || 'Roll', expr: expr.value, difficulty: diff.value, adv, statCheck: statCheck.checked })) dialogEl.close(); }, { class: 'primary' }), btn('Cancel', () => dialogEl.close(), { class: 'ghost' })),
  ]);
}

// ---------------- Show
function showTab() {
  const title = h('input', { type: 'text', value: ui.announceTitle, placeholder: 'Attention, crawlers', 'aria-label': 'Announcement title', oninput: (e) => { ui.announceTitle = e.target.value; } });
  const text = h('textarea', { placeholder: 'What the System says…', 'aria-label': 'Announcement text', oninput: (e) => { ui.announceText = e.target.value; } }, ui.announceText);
  const targets = h('div', { class: 'check-row' }, pack.crawlers.map((c) => h('label', null,
    h('input', { type: 'checkbox', checked: ui.achTargets.has(c.id), onchange: (e) => { e.target.checked ? ui.achTargets.add(c.id) : ui.achTargets.delete(c.id); } }), c.name)));
  const award = (payload) => {
    if (!ui.achTargets.size) { toast('Tick who gets it first'); return; }
    dispatch({ type: 'award-achievement', crawlerIds: [...ui.achTargets], ...payload });
  };
  const cTitle = h('input', { type: 'text', placeholder: 'Achievement title', 'aria-label': 'Custom achievement title' });
  const cText = h('input', { type: 'text', placeholder: 'Snarky description', 'aria-label': 'Custom achievement text' });
  const cReward = h('input', { type: 'text', placeholder: 'Reward (optional)', 'aria-label': 'Custom achievement reward' });
  const lootSel = h('select', { 'aria-label': 'Who gets the box', onchange: (e) => { ui.lootTo = e.target.value; } }, pack.crawlers.map((c) => h('option', { value: c.id, selected: ui.lootTo === c.id }, c.name)));
  const minutes = h('input', { type: 'number', min: '1', value: '30', style: { width: '70px' }, 'aria-label': 'Minutes' });
  const tLabel = h('input', { type: 'text', value: 'Floor collapses in', 'aria-label': 'Timer label' });
  const bosses = (pack.monsters || []).filter((m) => m.boss);
  const clock = state.clock;
  const hours = h('input', { type: 'number', min: '0', value: clock.hoursLeft ?? '', style: { width: '80px' }, 'aria-label': 'Hours left on this floor' });
  return [
    h('section', { class: 'card' },
      h('h3', null, '🕰️ Floor clock'),
      h('div', { class: 'row' },
        h('span', null, 'Floor'), btn('−', () => dispatch({ type: 'clock', floor: clock.floor - 1 }), { 'aria-label': 'Floor down' }), h('b', { class: 'big' }, String(clock.floor)), btn('+', () => dispatch({ type: 'clock', floor: clock.floor + 1 }), { 'aria-label': 'Floor up' }),
        h('span', { class: 'spacer' }),
        h('span', null, 'Hours left'), hours, btn('Set', () => dispatch({ type: 'clock', hoursLeft: hours.value === '' ? null : Number(hours.value) })),
        btn('−1 h', () => dispatch({ type: 'clock', advance: 1 })),
      ),
      h('p', { class: 'muted small' }, clock.hoursLeft === null ? 'No clock on this floor.' : `${clockText(clock.hoursLeft)} until the floor collapses. Floor ${clock.floor} sets every Difficulty and damage bonus.`),
      h('div', { class: 'row' }, Object.entries(idx.rules.rests || {}).map(([k, r]) => btn(`😴 ${r.label || k} (${r.hours} h)`, () => { if (confirm(`${r.label || k}: everyone present rests ${r.hours} hour(s)? The hours tick by on the TV (about half a minute), and you can cut it short with an ambush from the live panel.`)) dispatch({ type: 'rest-start', kind: k }); }, { title: r.full ? 'Full health and mana' : `+${r.slots || 0} health slots`, disabled: !!state.resting || !!state.encounter }))),
    ),
    h('section', { class: 'card' },
      h('h3', null, '📢 System announcement (TV)'),
      h('div', { class: 'form-grid' }, title, text, h('div', { class: 'row' }, btn('📢 Announce', () => { if (dispatch({ type: 'announce', title: title.value.trim(), text: text.value.trim() })) { ui.announceTitle = ''; ui.announceText = ''; render(); } }, { class: 'primary' }))),
      pack.announcements?.length ? h('div', { class: 'bank', style: { marginTop: '10px' } }, pack.announcements.map((a) => h('div', { class: 'bank-item' },
        h('div', null, h('div', { class: 't' }, a.title), h('div', { class: 'x' }, a.text)),
        h('div', { class: 'row' }, btn('Edit', () => { ui.announceTitle = a.title; ui.announceText = a.text; renderPane(); }, { class: 'ghost' }), btn('📢 Now', () => dispatch({ type: 'announce', title: a.title, text: a.text }))),
      ))) : null,
    ),
    h('section', { class: 'card' },
      h('h3', null, '🏆 Achievements'),
      h('p', { class: 'muted small' }, 'Tick who earned it, then award. It pops on the TV and on their phones.'),
      targets,
      h('div', { class: 'bank', style: { marginTop: '8px' } }, (pack.achievements || []).map((a) => h('div', { class: 'bank-item' },
        h('div', null, h('div', { class: 't' }, a.title), h('div', { class: 'x' }, a.text, a.reward ? ` · Reward: ${a.reward}` : '')),
        btn('🏆 Award', () => award({ achievementId: a.id })),
      ))),
      h('div', { class: 'form-grid', style: { marginTop: '8px' } }, cTitle, cText, cReward, h('div', null, btn('🏆 Award custom', () => award({ title: cTitle.value.trim(), text: cText.value.trim(), reward: cReward.value.trim() })))),
    ),
    h('section', { class: 'card' },
      h('h3', null, '🎁 Loot boxes'),
      h('p', { class: 'muted small' }, 'The box waits on their phone until they tap to open it, then the reveal plays on the TV.'),
      h('div', { class: 'row' }, h('span', null, 'Give to'), lootSel),
      h('div', { class: 'bank', style: { marginTop: '8px' } }, (pack.lootBoxes || []).map((b) => h('div', { class: 'bank-item' },
        h('div', null, h('div', { class: 't', style: { color: idx.tiers[b.tier]?.color } }, b.name), h('div', { class: 'x' }, (b.items || []).map((x) => `${x.qty ?? 1}× ${idx.items.get(x.itemId)?.name}`).join(', '))),
        btn('🎁 Give', () => dispatch({ type: 'give-loot', crawlerId: lootSel.value, lootBoxId: b.id })),
      ))),
    ),
    bosses.length ? h('section', { class: 'card' }, h('h3', null, '👑 Boss intros'), h('div', { class: 'row' }, bosses.map((m) => btn(`👑 ${m.name}`, () => dispatch({ type: 'boss-intro', monsterId: m.id }))))) : null,
    h('section', { class: 'card' },
      h('h3', null, '⏱️ Countdown on the TV'),
      h('div', { class: 'row' }, tLabel, minutes, h('span', null, 'min'), btn('Start', () => dispatch({ type: 'timer', minutes: Number(minutes.value) || 1, label: tLabel.value })), state.timer ? btn('Clear', () => dispatch({ type: 'timer', clear: true }), { class: 'danger' }) : null),
    ),
  ];
}

function clockText(hoursLeft) {
  const day = idx.rules.dayHours || 24;
  const d = Math.floor(hoursLeft / day);
  const hrs = hoursLeft % day;
  return `${d ? `${d} day${d === 1 ? '' : 's'} ` : ''}${hrs} h`;
}

// ---------------- Rules
function rulesTab() {
  const f = floorNow();
  const r = idx.rules;
  const base = r.difficultyBase;
  return [
    h('section', { class: 'card' },
      h('h3', null, `Quick numbers · Floor ${f}`),
      h('div', { class: 'kv' },
        h('div', null, h('small', null, 'Stat check'), h('b', null, String(difficultyFor('stat', f, 0, base)))),
        h('div', null, h('small', null, 'Skill check (unopposed)'), h('b', null, String(difficultyFor('unopposed', f, 0, base)))),
        h('div', null, h('small', null, 'Opposed'), h('b', null, `${base} + mod + ${f}`)),
        h('div', null, h('small', null, 'Mob Adv / Dis'), h('b', null, `±${r.mobAdvantage}`)),
        h('div', null, h('small', null, 'Actions a round'), h('b', null, String(r.actionsPerRound))),
        h('div', null, h('small', null, 'Intervene'), h('b', null, r.intervene)),
      ),
      h('table', { class: 'degree-table' }, h('tbody', null, DEGREES.map((d) => h('tr', null,
        h('th', null, degreeName(d, r)),
        h('td', null, { crit: 'Natural 20', amazing: `Beat it by ${r.bigMargin}+`, success: 'Meet or beat it', near: `Miss by 1–${r.nearMiss}`, fail: `Miss by ${r.nearMiss + 1}–${r.bigMargin - 1}`, major: `Miss by ${r.bigMargin}+`, fumble: 'Natural 1' }[d]),
        h('td', { class: 'muted' }, { crit: 'Attack: double damage dice. Evade: Advantage on your next attack vs them.', amazing: `Attack: +${f} damage. Evade: Advantage on your next attack vs them.`, success: 'It works.', near: 'Others may Intervene.', fail: 'Attack misses; Evade gets hit.', major: `Evade: hit for +${f} and an injury after the fight.`, fumble: 'Evade: double damage and a worse injury after the fight.' }[d]),
      )))),
    ),
    (pack.reference || []).length ? (pack.reference || []).map((sec) => h('section', { class: 'card' }, h('h3', null, sec.title, sec.audience === 'gm' ? h('span', { class: 'pill', style: { marginLeft: '6px' } }, 'GM only') : null), (sec.body || []).map((p) => h('p', null, p)))) : h('p', { class: 'empty' }, 'This pack has no rules reference yet.'),
  ];
}

// ---------------- Session Zero (a campaign's start: src/campaign/session.js)
// The Scene tab while a campaign's crawlers are being made and the opening plays: who's joined,
// how far each phone has got, and the button for the next part.

/** Runs every second (and on autopilot's beat): the countdown, and autopilot's Session Zero moves. */
function sessionStep() {
  const read = {};
  for (const [sid, list] of Object.entries(state.readAloud || {})) read[sid] = list.length >= (idx.scenes.get(sid)?.readAloud?.length || 1);
  let m;
  try {
    m = sessionMove(state, idx, { now: Date.now(), auto: !!state.autopilot?.on, narrating: !!narrator.current, read });
  } catch (err) { logError('session-crashed', { error: err }); return; }
  if (state.autopilot?.on) { apMove = m; paintAutopilot(); }
  if (m.skipNarration && narrator.current && narrator.current.key !== 'test') {
    narrator.stop();
    log('narration-skipped', { why: m.why });
  }
  if (m.narrate) doNow({ narrate: m.narrate.paras }, idx.scenes.get(m.narrate.sceneId));
  if (m.at !== null && m.at <= Date.now()) for (const a of m.acts) { log('session', { why: m.why, act: a.type }); dispatch({ ...a, auto: true }); }
  if (state.campaign?.phase === 'countdown' && ui.tab === 'play') renderPane();
}

const sessionWho = (p) => p.summary?.name || p.name || 'New player';
function sessionPlayerRow(p) {
  const cp = state.campaign;
  const status = p.ready && p.crawlerId
    ? `✓ ${idx.crawlers.get(p.crawlerId)?.name || p.crawlerId}${p.mode === 'pregen' ? ' (ready-made)' : ''}`
    : p.mode === 'build' ? `Building: ${STEP_TITLES[p.step] || 'Review'}`
      : p.mode === 'pregen' ? 'Looking at the ready-made crawlers' : 'Just joined';
  const rolled = Object.keys(p.rolls || {}).filter((k) => k !== 'number');
  return h('div', { class: 'bank-item' },
    h('div', null,
      h('div', { class: 't' }, p.name || 'A phone', ' ', p.ready ? h('span', { class: 'pill ok' }, 'ready') : null),
      h('div', { class: 'x' }, status),
      p.summary?.skills?.length && !p.ready ? h('div', { class: 'muted small' }, p.summary.skills.join(' · ')) : null,
      cp.phase !== 'gather' && SESSION_PHASES.includes(cp.phase) && notSeen(cp).includes(p.dev) ? h('div', { class: 'muted small' }, '⏳ hasn’t tapped Continue') : null),
    cp.phase === 'gather' ? h('div', { class: 'row' },
      rolled.length ? btn('Allow a reroll', () => dispatch({ type: 'campaign/reroll-ok', dev: p.dev }), { class: 'small ghost', title: `Clears their rolls (${rolled.join(', ')}) so they can roll again` }) : null,
      btn('Remove', () => { if (confirm(`Remove ${p.name || 'this phone'} from tonight?`)) dispatch({ type: 'campaign/kick', dev: p.dev }); }, { class: 'small ghost' })) : null);
}

function sessionTab() {
  const cp = state.campaign;
  const op = idx.campaign?.opening || {};
  const at = SESSION_PHASES.indexOf(cp.phase);
  const players = playersOf(cp);
  const waiting = players.filter((p) => !p.ready);
  const next = SESSION_PHASES[at + 1];
  const hasPlay = !!(op.firstScene && idx.scenes.has(op.firstScene));
  const nextLabel = { reveal: '🎭 Reveal the party', announce: '📣 The Announcement', countdown: '⏱ Start the countdown', stairs: '🚪 The doors open', door: '⬇️ Down to the door', ...(hasPlay ? { play: '🚪 Step through the door → Floor One' } : {}) }[next];
  const go = () => {
    if (cp.phase === 'gather' && waiting.length) {
      if (!confirm(`Still making crawlers: ${waiting.map(sessionWho).join(', ')}. Go on without them? (They can join in later.)`)) return;
      dispatch({ type: 'campaign/next', force: true });
    } else dispatch({ type: 'campaign/next' });
  };
  const scene = (id) => (id ? idx.scenes.get(id) : null);
  const secs = cp.phase === 'countdown' ? Math.max(0, Math.ceil((cp.countdownUntil - Date.now()) / 1000)) : 0;
  const unseen = ['reveal', 'announce', 'stairs'].includes(cp.phase) ? notSeen(cp).map((dev) => sessionWho(players.find((p) => p.dev === dev) || {})) : [];
  const doorView = cp.phase === 'door' ? publicCampaign(state, idx, rawPack).door : null;
  return [
    h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('div', null, h('h2', null, `🎬 ${rawPack.title}: Session Zero`), h('p', { class: 'muted' }, PHASE_TITLES[cp.phase])),
        h('span', { class: 'spacer' }),
        at > 0 ? btn(`◀ ${PHASE_TITLES[SESSION_PHASES[at - 1]]}`, () => dispatch({ type: 'campaign/phase', phase: SESSION_PHASES[at - 1] }), { class: 'ghost small', title: 'Go back a step' }) : null,
        nextLabel ? btn(nextLabel, go, { class: 'primary', disabled: cp.phase === 'gather' && !cp.roster.length }) : null),
      h('ol', { class: 'session-steps' }, SESSION_PHASES.filter((p) => p !== 'play').map((p, i) => h('li', { class: i < at ? 'done' : i === at ? 'now' : '' }, PHASE_TITLES[p]))),
      cp.phase === 'gather' ? h('p', { class: 'muted small' }, players.length
        ? `${players.length - waiting.length} of ${players.length} ready. ${everyoneReady(cp) ? 'Everyone’s ready: reveal the party when the table is.' : 'Players join from the QR code on the TV.'}`
        : 'Nobody yet. Players scan the QR code on the TV to join.') : null,
      unseen.length ? h('p', { class: 'muted small' }, `Waiting for Continue from: ${unseen.join(', ')}`) : null),
    cp.phase === 'gather' ? [
      h('section', null, h('h3', null, `Players (${players.length})`), players.length ? h('div', { class: 'bank' }, players.map(sessionPlayerRow)) : h('p', { class: 'empty' }, 'No one has joined yet.')),
      h('section', { class: 'card' },
        h('h3', null, 'Table rules'),
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: cp.allowAnimals, onchange: (e) => dispatch({ type: 'campaign/allow-animals', on: e.target.checked }) }), 'Allow an animal crawler (one per party, no AI Favor)'),
        cp.veils.length ? h('p', { class: 'small' }, `Someone asked to keep these off-screen: ${cp.veils.map((v) => (idx.campaign?.safety?.veils || []).find((x) => x.id === v)?.label || v).join(', ')}.`) : h('p', { class: 'muted small' }, 'No one has asked to keep anything off-screen.')),
    ] : null,
    cp.phase === 'reveal' ? h('section', null, h('h3', null, 'The party'), h('div', { class: 'bank' }, pack.crawlers.map((c) => h('div', { class: 'bank-item' },
      h('div', null, h('div', { class: 't' }, c.name), h('div', { class: 'x' }, `${c.race} · #${c.crawlerNumber || '?'} · ${c.health.max} HP · ${c.attacks.map((a) => a.name).join(', ')}`)))))) : null,
    cp.phase === 'announce' && scene(op.announceScene) ? readAloudBlock(scene(op.announceScene)) : null,
    cp.phase === 'countdown' ? h('div', { class: 'card attn' }, h('h2', null, `⏱ ${secs} s`), h('p', { class: 'muted' }, 'The doors open by themselves when it reaches zero.')) : null,
    cp.phase === 'stairs' && scene(op.stairsScene) ? readAloudBlock(scene(op.stairsScene)) : null,
    doorView ? h('div', { class: 'card' },
      h('h2', null, doorView.question),
      doorView.text ? h('p', null, doorView.text) : null,
      h('ul', null, doorView.options.map((o) => h('li', null, `${o.label}: ${doorView.counts[o.id] || 0}`))),
      h('p', { class: 'muted small' }, doorView.result ? 'Everyone has voted.' : `Waiting on: ${doorView.missing.map((cid) => idx.crawlers.get(cid)?.name || cid).join(', ') || 'nobody'}`),
      hasPlay
        ? h('p', { class: 'small' }, doorView.result ? 'Ready to step inside! Press “Step through the door → Floor One” above.' : 'Once everyone votes, step through the door to start Floor One.')
        : h('p', { class: 'small' }, '🚧 This is where the build stops for now: the floor itself comes next.')) : null,
    scene(cp.phase === 'stairs' ? op.stairsScene : op.announceScene)?.gmNotes?.length && ['announce', 'stairs'].includes(cp.phase)
      ? h('section', null, h('h3', null, 'GM notes'), h('ul', { class: 'gm-notes' }, scene(cp.phase === 'stairs' ? op.stairsScene : op.announceScene).gmNotes.map((n) => h('li', null, n)))) : null,
  ];
}

/** Tonight's campaign: the original one-shot, or a campaign that starts with making crawlers. */
function campaignCard() {
  const choices = [
    { id: 'classic', title: 'The original one-shot', note: 'Six ready-made crawlers, straight into the story.' },
    { id: 'floor-one', title: 'Floor One, from Level 1', note: 'Players build a crawler or take a ready-made one, then the first floor, one decision at a time.' },
  ];
  const pick = (id) => {
    if (id === CAMPAIGN) return;
    const u = new URL(location.href);
    u.searchParams.set('campaign', id);
    location.assign(u.toString()); // each campaign keeps its own save
  };
  return h('section', { class: 'card' },
    h('h3', null, '🗺️ Campaign'),
    choices.map((c) => h('label', { class: 'sheet-opt' },
      h('input', { type: 'radio', name: 'campaign', checked: c.id === CAMPAIGN, onchange: () => pick(c.id) }),
      h('span', null, h('b', null, c.title), h('span', { class: 'muted small' }, ` ${c.note}`)))),
    campaignNote ? h('p', { class: 'small' }, `⚠️ ${campaignNote}`) : null,
    h('p', { class: 'muted small' }, 'Each campaign keeps its own saved game in this browser. Switching reloads this screen; the phones and TV follow.'));
}

// ---------------- Setup
/** Which crawler sheets tonight's game uses. Changing them starts the game over. */
function sheetsCard() {
  const sets = sheetSetsOf(rawPack);
  const current = state.sheets || DEFAULT_SHEETS;
  const pick = (id) => {
    if (id === current) return;
    const set = sets.find((x) => x.id === id);
    if (!confirm(`Switch to ${set.label}? This starts the game over: health, loot, achievements and phones all reset.`)) { renderPane(); return; }
    snapshot(`before switching sheets to ${id}`);
    useSheets(id);
    state = createGame(pack, { sheets: id });
    log('sheets', { sheets: id });
    save();
    broadcastView();
    renderAll();
    toast(`Now using ${set.label}`);
  };
  return h('section', { class: 'card' },
    h('h3', null, '🧑‍🤝‍🧑 Crawler sheets'),
    sets.map((x) => h('label', { class: 'sheet-opt' },
      h('input', { type: 'radio', name: 'sheets', checked: x.id === current, onchange: () => pick(x.id) }),
      h('span', null, h('b', null, x.label), x.note ? h('span', { class: 'muted small' }, ` ${x.note}`) : null))),
    h('p', { class: 'muted small' }, `Now: ${pack.crawlers.map((c) => `${c.name} Lvl ${c.level ?? '?'}`).join(' · ')}`),
  );
}

/** How long autopilot waits on a player's move. No limit by default: the table can talk. */
function autopilotCard() {
  const wait = state.autopilot?.wait ?? 0;
  const label = (ms) => (ms ? `${ms / 60000} min` : 'No limit');
  return h('section', { class: 'card' },
    h('h3', null, '🤖 Autopilot: time to decide'),
    h('p', { class: 'muted small' }, 'How long autopilot waits for a player to Evade, roll or take their turn before doing it for them. With no limit the game waits while you talk it over; players tap ✓ I’m done this round when they’ve finished. Crawlers nobody picked always play themselves.'),
    h('div', { class: 'row' }, WAIT_CHOICES.map((ms) => btn(label(ms), () => { dispatch({ type: 'autopilot-wait', wait: ms }); }, { class: ms === wait ? 'primary' : 'ghost', 'aria-pressed': String(ms === wait) }))));
}

/** How slowly the TV plays a fight: every die and bonus one at a time, or quicker (showtime.js). */
function fightPaceCard() {
  const pace = state.fightPace || 'slow';
  const now = FIGHT_PACES.find((p) => p.id === pace) || FIGHT_PACES[0];
  return h('section', { class: 'card' },
    h('h3', null, '🎬 Fight pace on the TV'),
    h('p', { class: 'muted small' }, 'In a fight the TV turns into a battle arena: the dice tumble in 3D and each bonus, total and result lands one at a time. Autopilot waits for the TV to finish each moment.'),
    h('div', { class: 'row' }, FIGHT_PACES.map((p) => btn(p.label, () => dispatch({ type: 'fight-pace', pace: p.id }), { class: p.id === pace ? 'primary' : 'ghost', 'aria-pressed': String(p.id === pace) }))),
    h('p', { class: 'muted small' }, now.text));
}

/** The veteran: one companion who plays like an old hand and leads the party by example (veteran.js). */
function veteranCard() {
  const vet = state.veteran?.crawlerId || null;
  const free = pack.crawlers.filter((c) => !state.crawlers[c.id].claimedBy && !state.crawlers[c.id].absent);
  const hello = (def) => vetLine(idx.veteran?.hello, def.id, def.name) || VET_HELLO;
  const has = (pack.scenes || []).some((sc) => (sc.secrets || []).length || (sc.beats || []).some((b) => b.vet));
  return h('section', { class: 'card' },
    h('h3', null, '🎓 The veteran'),
    h('p', { class: 'muted small' }, 'Pick a companion to play like someone with hundreds of games behind them. Under autopilot, outside fights, they lead by example: they walk over to what’s worth a look, beckon the others in chat, hint if nobody bites, and do it themselves only if the table is stuck. Phones get a button to follow their lead.'),
    has ? null : h('p', { class: 'small', style: { color: 'var(--warn)' } }, 'This adventure has no veteran lines yet, so they’d just be a companion.'),
    h('div', { class: 'row' },
      btn('Nobody', () => dispatch({ type: 'veteran-set', crawlerId: null }), { class: vet ? 'ghost' : 'primary', 'aria-pressed': String(!vet) }),
      free.map((def) => btn(`🎓 ${def.name}`, () => dispatch({ type: 'veteran-set', crawlerId: def.id, text: vet === def.id ? '' : hello(def) }), { class: vet === def.id ? 'primary' : 'ghost', 'aria-pressed': String(vet === def.id) }))),
    !free.length && !vet ? h('p', { class: 'muted small' }, 'Every crawler has a player: there’s nobody left to be the veteran.') : null,
  );
}

/** Where the night's debug log goes, and a button to send it now. */
let logsSending = false;
function logsCard() {
  const l = info?.logs;
  const last = l?.last;
  const when = last ? new Date(last.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const status = !l ? '' : !l.sending ? 'Sending is off (the server was started with --no-send): the log stays on this Mac.'
    : !last ? 'It sends itself to the private repo every 10 minutes and when the server stops.'
    : last.failed ? `Last try at ${when} didn’t send: ${last.message}` : `Last sent at ${when}. ${last.message}`;
  return h('section', { class: 'card' },
    h('h3', null, '📤 Game log'),
    h('p', { class: 'muted small' }, 'Everything that happens tonight is logged on this Mac, so problems can be fixed afterwards. ', status),
    btn(logsSending ? 'Sending…' : '📤 Send the log now', async () => {
      logsSending = true; renderAll();
      const r = await sendLogsNow();
      logsSending = false;
      info = (await serverInfo()) || info;
      toast(r.sent ? '📤 Log sent to the private repo.' : r.message);
      renderAll();
    }, { disabled: logsSending || l?.sending === false }));
}

function minutesLeft(at) {
  const m = Math.max(0, Math.round((at - Date.now()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** End tonight's room, then leave the night's log on the relay so it can be fetched right away. */
async function endNight() {
  try { await night.end(); } finally {
    await flushLog();
    const r = await nightLog.save();
    toast(r.sent ? '📤 Game night is over. Its log is saved, sealed, ready to fetch.' : `Game night is over. The log didn’t save: ${r.message}`);
  }
}

/** Website: where the night's log is, and a button to leave it on the relay now. */
function nightLogCard() {
  const st = nightLog.status();
  const l = st.last;
  const when = l ? new Date(l.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const status = !l ? 'It’s saved every 5 minutes and when you end game night.'
    : l.failed ? `Last try at ${when} didn’t save: ${l.message}`
    : `Last saved at ${when}. ${l.message}`;
  return h('section', { class: 'card' },
    h('h3', null, '📤 Game log'),
    h('p', { class: 'muted small' }, 'Every screen’s log comes to this console. It’s left on the relay sealed with the GM key, so only the private adventure’s keys open it (node crawl/logs.mjs fetch). ', status),
    btn(st.saving ? 'Saving…' : '📤 Save the log now', async () => {
      await flushLog();
      const r = await nightLog.save();
      toast(r.sent ? '📤 Log saved, sealed.' : r.message);
    }, { disabled: st.saving }));
}

/** Website mode: start tonight's room (an hour), add time, end it. The QR code is the way in. */
function nightCard() {
  const n = night.status();
  const doing = (job) => async () => {
    nightBusy = true; nightProblem = null; renderPane();
    try { await job(); } catch (e) {
      nightProblem = e.code === 'not-gm' ? { text: e.message, uid: e.uid } : { text: `That didn’t work: ${e.message}` };
      log('night', { error: e.message, code: e.code }, 'warn');
    }
    nightBusy = false; renderAll();
  };
  const problem = nightProblem ? h('div', { class: 'problems' },
    h('p', null, h('b', null, nightProblem.text)),
    nightProblem.uid ? h('p', { class: 'small' }, 'Once per browser: in the Firebase console open Realtime Database → Data, add a child gms → ', h('code', { style: { userSelect: 'all' } }, nightProblem.uid), ' with the value true, then press Start again.') : null) : null;
  if (!n.live) {
    return h('section', { class: 'card' },
      h('h3', null, '🌐 Game night'),
      h('p', null, 'Start tonight’s room: player phones/computers and the TV join with a QR code that works for one hour (add more time as you go, up to six). When it ends, the code opens nothing.'),
      problem,
      btn(nightBusy ? 'Starting…' : '▶ Start game night (1 hour)', doing(() => night.start()), { class: 'primary', disabled: nightBusy }));
  }
  const ends = new Date(n.expires).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return h('section', { class: 'card' },
    h('h3', null, `🌐 Game night · ends ${ends} (${minutesLeft(n.expires)} left)`),
    n.code ? h('div', { class: 'gm-room-code-bar' },
      h('div', null,
        h('div', { class: 'muted small' }, '4-CHARACTER ROOM CODE (BIRCH FAMILY HUB)'),
        h('div', { class: 'gm-room-code' }, n.code)),
      btn('📋 Copy code', () => { navigator.clipboard?.writeText(n.code).then(() => toast(`Copied room code ${n.code}`), () => {}); }, { class: 'ghost small' })) : null,
    h('div', { class: 'row', style: { alignItems: 'flex-start' } },
      h('div', { class: 'qr-small' }, qrSvg(n.joinUrl)),
      h('div', null,
        h('p', null, n.code ? 'Players & TV can open the Birch Family Hub, tap Crawl Night, and enter the 4-character code — or scan this QR code.' : 'Players scan this on phones or open the link on a computer. The TV shows it in Lobby mode.'),
        h('p', { class: 'muted small' }, 'The Birch Family Hub automatically shows a live Crawl Night card while time is loaded, and hides it when you end or time expires.'),
        h('p', null, h('a', { href: n.tvUrl, target: '_blank' }, '📺 Open the TV screen ↗')),
      ),
    ),
    problem,
    h('div', { class: 'row' },
      btn('➕ One more hour', doing(() => night.extend()), { disabled: nightBusy || n.expires - Date.now() > 5 * 3600e3 }),
      btn('⏹ End game night', doing(endNight), { class: 'ghost', disabled: nightBusy })),
  );
}

function setupTab() {
  const out = [];
  // 1. Connect Screens / Game Night & Room Code
  if (night) out.push(nightCard());
  else if (MODE === 'party' && info) {
    out.push(h('section', { class: 'card' },
      h('h3', null, '📶 Party mode · Connect screens'),
      h('div', { class: 'row', style: { alignItems: 'flex-start' } },
        h('div', { class: 'qr-small' }, qrSvg(info.joinUrl)),
        h('div', null,
          h('p', null, info.tunnel ? 'Player phones and computers join (from any network) at:' : 'Player phones and computers join at:'),
          h('p', { class: info.tunnel ? 'small' : null, style: { wordBreak: 'break-all' } }, h('b', null, info.joinUrl)),
          h('p', { class: 'muted small' }, info.tunnel ? 'Web tunnel: share only with players. The TV shows this QR code in Lobby mode.' : 'Everyone must be on the same Wi-Fi as this Mac. The TV shows this QR code in Lobby mode.'),
          h('p', null, h('a', { href: 'tv.html', target: '_blank' }, '📺 Open the TV screen ↗')),
        ),
      ),
    ));
  } else {
    out.push(h('section', { class: 'card' },
      h('h3', null, '🧪 Sample mode · Connect screens'),
      h('p', null, 'Everything runs inside this browser. Open the other screens as tabs or windows:'),
      h('p', { class: 'row wrap' }, h('a', { href: 'tv.html', target: '_blank' }, '📺 TV ↗'), h('a', { href: 'play.html?view=sheet', target: '_blank' }, '💻 Computer Sheet ↗'), h('a', { href: 'play.html?view=phone', target: '_blank' }, '📱 Phone HUD ↗')),
      h('p', { class: 'muted small' }, 'For a real game night, open from GitHub Pages (Website mode) or run "node crawl/server.mjs" on the Mac.'),
    ));
  }

  // 2. Game Mode, AI GM, Voice & Pacing (unified card)
  if (state) {
    const aiCard = aiGmCard();
    aiCard.append(
      h('details', { class: 'gm-subdrawer' },
        h('summary', null, '⚙️ Pacing, Autopilot Timer & Veteran Companion'),
        h('div', { class: 'gm-drawer-body' }, autopilotCard(), fightPaceCard(), veteranCard())));
    out.push(aiCard);
  }

  // 3. Adventure, Save & Offline Fallback (unified card)
  const advCard = h('section', { class: 'card' },
    h('h3', null, '📦 Adventure, Save & Fallback'),
    h('p', null, h('b', null, pack?.title || 'No pack'), ' ', h('span', { class: `pill ${packSource === 'private' ? 'ok' : ''}` }, packSource !== 'private' ? 'sample' : MODE === 'cloud' ? 'sealed copy' : 'private folder')),
    pack ? h('p', { class: 'muted small' }, ['crawlers', 'scenes', 'monsters', 'npcs', 'items', 'achievements', 'lootBoxes'].map((k) => `${(pack[k] || []).length} ${k}`).join(' · ')) : null,
    packProblems.errors.length ? [h('p', null, h('b', null, 'Problems (fix these):')), h('ul', { class: 'problems' }, packProblems.errors.map((e) => h('li', null, e)))] : null,
    packProblems.warnings.length ? [h('p', null, h('b', null, 'To check:')), h('ul', { class: 'problems warn' }, packProblems.warnings.map((e) => h('li', null, e)))] : null,
    campaignCard(),
    state && sheetSetsOf(rawPack).length > 1 ? sheetsCard() : null,
  );
  if (state) {
    const file = h('input', { type: 'file', accept: 'application/json', 'aria-label': 'Load a saved game', onchange: async (e) => {
      try {
        const s = JSON.parse(await e.target.files[0].text());
        if (s?.v !== SAVE_VERSION || s.packId !== pack.id) throw new Error('that save is for a different adventure');
        state = s;
        if (state.campaign) useCampaign(); else useSheets(s.sheets);
        save();
        broadcastView();
        renderAll();
        toast('Game loaded');
      } catch (err) { toast(`Couldn't load: ${err.message}`); }
    } });
    advCard.append(
      h('div', { class: 'row wrap', style: { marginTop: '10px' } },
        btn('⬇️ Download save', () => {
          const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' })), download: `crawl-save-${pack.id}-${new Date().toISOString().slice(0, 10)}.json` });
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }, { class: 'ghost small' }),
        file,
        btn('🔄 Reset game', () => { if (confirm('Start over? Health, loot, achievements and phones all reset.')) { snapshot('before a reset'); if (state.campaign) { state = newCampaignGame(); useCampaign(); } else state = createGame(pack, { sheets: state.sheets }); log('reset'); save(); broadcastView(); renderAll(); } }, { class: 'danger small' }),
      ),
    );
  }
  advCard.append(
    h('details', { class: 'gm-subdrawer' },
      h('summary', null, '🎙️ Offline Computer Fallback Voice'),
      h('div', { class: 'gm-drawer-body' }, narratorCard())),
  );
  if (night) {
    advCard.append(h('details', { class: 'gm-subdrawer' }, h('summary', null, '📤 Game Night Debug Log'), h('div', { class: 'gm-drawer-body' }, nightLogCard())));
  } else if (MODE === 'party' && info) {
    advCard.append(h('details', { class: 'gm-subdrawer' }, h('summary', null, '📤 Game Night Debug Log'), h('div', { class: 'gm-drawer-body' }, logsCard())));
  }
  out.push(advCard);
  return out;
}

// ---------------- Live panel (right)
function renderLive() {
  if (!state) { fill(liveEl); return; }
  const enc = state.encounter;
  const gmRolls = state.rolls.filter((r) => r.status === 'waiting' && !r.crawlerId);
  const playerRolls = state.rolls.filter((r) => r.status === 'waiting' && r.crawlerId);
  const decisions = state.rolls.filter((r) => r.status === 'done' && !r.decided);

  for (const id of rollPads.keys()) if (!gmRolls.some((r) => r.id === id)) { rollPads.get(id).destroy(); rollPads.delete(id); }

  fill(liveEl,
    state.autopilot?.on ? apStatusEl : null,
    aiGmLive(),
    campaignLive(),
    state.prompt ? promptCard() : null,
    groupLive(),
    enc ? h('div', { class: 'live-item attn' },
      h('div', { class: 'row' }, h('span', { class: 'muted' }, enc.round ? `Round ${enc.round}` : 'Surprise round'), h('span', { class: 'spacer' }), btn('Next step ▶', () => dispatch({ type: 'phase-next' }), { class: `primary${fightGuide(state, idx)?.ready ? ' ready' : ''}` })),
      h('div', { class: 'big' }, phaseName(enc.phase, idx.rules)),
      fightCoach(true),
    ) : (ui.tab === 'play' && ui.playSub === 'scene' ? null : liveNextUp()),

    decisions.length ? h('section', { class: 'live-section' }, h('h3', null, '🎯 Decide'), decisions.map(decisionCard)) : null,

    gmRolls.length ? h('section', { class: 'live-section' }, h('h3', null, '🎲 Your rolls'), gmRolls.map((r) => {
      if (!rollPads.has(r.id)) {
        rollPads.set(r.id, createRollPad({ label: r.label, expr: r.expr, who: r.rollerName || 'GM', compact: true, onSend: (values, physical) => (dispatch({ type: 'roll-result', rollId: r.id, values, physical }) ? Promise.resolve() : Promise.reject(new Error('refused'))) }));
      }
      return h('div', { class: 'live-item' }, rollPads.get(r.id).el, btn('Cancel roll', () => dispatch({ type: 'cancel-roll', rollId: r.id }), { class: 'ghost small' }));
    })) : null,

    playerRolls.length ? h('section', { class: 'live-section' }, h('h3', null, '⏳ Waiting on players'), playerRolls.map((r) => h('div', { class: 'live-item' },
      h('div', null, h('b', null, crawlerName(r.crawlerId)), ` · ${r.label}`, r.rerolled ? ' (AI Favor reroll)' : ''),
      h('div', { class: 'row' }, h('span', { class: 'pill' }, prettyDice(r.expr)), r.difficulty !== null ? h('span', { class: 'pill' }, `vs ${r.difficulty}`) : null, h('span', { class: 'spacer' }),
        btn('🎲 Roll for them', () => dispatch({ type: 'roll-result', rollId: r.id, values: rollDice(parseDice(r.expr)).faces.map((f) => f.value), physical: false }), { class: 'ghost' }),
        btn('Cancel', () => dispatch({ type: 'cancel-roll', rollId: r.id }), { class: 'ghost' })),
    ))) : null,

    h('section', { class: 'live-section' }, h('h3', null, '📥 Player actions'),
      state.queue.length ? state.queue.map(queueCard) : h('p', { class: 'muted small' }, 'When players send an action from their phones, it shows up here.')),

    h('section', { class: 'live-section' }, h('h3', null, '📜 Log'), h('div', { class: 'log' }, [...state.log].reverse().slice(0, 30).map((l) => h('div', null, l.text)))),
  );
}

/** Outside a fight: the scene's next step, so it's on screen whatever tab is open. */
function liveNextUp() {
  const scene = idx.scenes.get(state.sceneId);
  const g = scene && sceneGuide(state, idx, scene.id);
  if (!g?.count) return null;
  const b = g.current;
  return h('div', { class: 'live-item next-live' },
    h('div', { class: 'muted small' }, `🧭 ${scene.title} · ${g.doneCount}/${g.count}`),
    b ? h('div', null, h('b', null, b.text)) : h('div', null, h('b', null, '✓ Scene done.'), g.next ? ` Next: ${g.next.title}` : ''),
    h('div', { class: 'row' },
      b?.do ? btn(doLabel(b.do), () => doIt(b.do, scene, () => dispatch({ type: 'beat', sceneId: scene.id, index: b.index })), { class: 'primary small' }) : null,
      b ? btn('✓ Done', () => dispatch({ type: 'beat', sceneId: scene.id, index: b.index }), { class: 'ghost small' }) : g.next ? btn(`▶ ${g.next.title}`, () => doIt({ scene: g.next.id }, scene), { class: 'primary small' }) : null,
      ui.tab !== 'play' || ui.playSub !== 'scene' ? btn('Open the scene', () => { ui.tab = 'play'; ui.playSub = 'scene'; renderTop(); renderPane(); }, { class: 'ghost small' }) : null));
}

function rollMath(r) {
  const res = r.result;
  const faces = res.faces.map((f, i) => (res.kept !== null && res.kept !== i ? `(${f.value})` : String(f.value)));
  const bonus = r.bonuses.map((b) => ` ${modText(b.value)} ${b.label}`).join('');
  return `${faces.join(res.kept !== null ? ' ' : '+')}${res.mod ? ` ${modText(res.mod)}` : ''}${bonus}`;
}

function decisionCard(r) {
  const res = r.result;
  const who = r.crawlerId ? crawlerName(r.crawlerId) : r.rollerName || 'GM';
  const target = describeTarget(state, idx, r.targetId);
  const head = h('div', null, h('b', null, who), ` · ${r.label}`, res.physical ? ' ✋' : ' 🎲', r.rerolled ? ' · AI Favor' : '');
  const total = h('div', { class: 'row' },
    h('span', { class: 'big' }, String(r.total)),
    h('span', { class: 'muted' }, rollMath(r)),
    r.adv ? h('span', { class: 'pill' }, r.adv === 'adv' ? '▲ Adv' : '▼ Dis') : null,
    res.natural === 'max' ? h('span', { class: 'pill hot' }, 'NAT 20') : res.natural === 'min' ? h('span', { class: 'pill' }, 'NAT 1') : null);

  if (r.purpose === 'damage') {
    const p = damagePreview(state, idx, r);
    const amt = h('input', { type: 'number', min: '0', value: String(p?.loss ?? res.total), style: { width: '70px' }, 'aria-label': 'Health to take off' });
    return h('div', { class: 'live-item attn' }, head, total,
      p ? h('div', { class: 'muted small' }, `${target?.name}: ${p.lines.join(' → ')}`) : null,
      h('div', { class: 'row' }, amt, btn(`Apply to ${target?.name ?? 'target'}`, () => dispatch({ type: 'apply-damage', rollId: r.id, amount: amt.value }), { class: 'primary' }), btn('Skip', () => dispatch({ type: 'dismiss-roll', rollId: r.id }), { class: 'ghost' })));
  }

  if (D20_KINDS.has(r.purpose) && hasD20(r.expr)) {
    const diffText = r.difficulty !== null ? `vs Difficulty ${r.difficulty}` : 'No Difficulty set';
    const targetText = target && r.purpose === 'to-hit' ? ` (${target.name}: ${target.hp}/${target.maxHp}, DR ${target.dr})` : '';
    const adjust = h('input', { type: 'number', placeholder: '±', style: { width: '56px' }, 'aria-label': 'Adjust the total by' });
    const adjustRow = h('div', { class: 'row small' }, h('span', { class: 'muted' }, 'Help / Call a Play'), adjust, btn('Add', () => dispatch({ type: 'roll-adjust', rollId: r.id, value: adjust.value, label: 'bonus' }), { class: 'ghost' }));
    if (r.window) {
      return h('div', { class: 'live-item attn' }, head, total,
        h('div', null, h('span', { class: 'pill hot' }, degreeName(r.degree, idx.rules)), ' announced. ', r.intervening ? h('b', null, 'Someone is intervening…') : h('span', { class: 'muted' }, 'Anyone can Intervene from their phone.')),
        h('div', { class: 'row' }, btn(r.purpose === 'to-hit' ? 'No help: it misses ▶' : r.purpose === 'evade' ? 'No help: it hits ▶' : 'No help: it fails ▶', () => dispatch({ type: 'close-roll', rollId: r.id }), { class: 'primary' })), adjustRow);
    }
    const pickSel = h('select', { 'aria-label': 'Change the result' }, DEGREES.map((d) => h('option', { value: d, selected: d === r.degree }, degreeName(d, idx.rules))));
    const announce = (degree) => dispatch({ type: 'announce-roll', rollId: r.id, degree });
    return h('div', { class: 'live-item attn' }, head, total,
      h('div', { class: 'muted small' }, diffText + targetText),
      r.degree
        ? h('div', { class: 'row' }, btn(`📣 ${degreeName(r.degree, idx.rules)}`, () => announce(r.degree), { class: `primary degree-btn ${isSuccess(r.degree) ? 'good' : 'bad'}` }), h('span', { class: 'muted small' }, 'or'), pickSel, btn('Announce that', () => announce(pickSel.value), { class: 'ghost' }))
        : h('div', { class: 'row' }, btn('📣 Success', () => announce('success'), { class: 'primary' }), btn('📣 Fail', () => announce('fail')), pickSel, btn('Announce', () => announce(pickSel.value), { class: 'ghost' })),
      r.crawlerId && !r.rerolled && res.natural !== 'min' && state.crawlers[r.crawlerId]?.favor > 0 ? h('div', { class: 'muted small' }, `${who} can still spend AI Favor to reroll.`) : null,
      adjustRow);
  }
  return h('div', { class: 'live-item attn' }, head, total, h('div', { class: 'row' }, btn('OK', () => dispatch({ type: 'dismiss-roll', rollId: r.id }))));
}
const D20_KINDS = new Set(['check', 'to-hit', 'evade']);

// ------------------------------------------------------------------ the group (group.js)
/** Send a nudge (and play the NPC's recorded line if it has one). */
function sendNudge(n) {
  if (!dispatch({ type: 'nudge', title: n.title, text: n.text, npcId: n.npcId || undefined, line: n.line || undefined })) return;
  if (n.npcId && n.line) sayRecorded(n.npcId, n.line);
  else playLines('system', [n.text]);
}
/** Scene tab: "keep the action moving" (p. 9 of a good adventure): the scene's nudges and a quick one of your own. */
function movingCard(scene) {
  const pol = restPolicy(idx, scene.id);
  const nudges = scene.nudges || [];
  const input = h('input', { type: 'text', placeholder: '…the only way out is through the kitchen.', 'aria-label': 'It’s obvious that…', value: ui.nudgeText, oninput: (e) => { ui.nudgeText = e.target.value; } });
  return h('details', { class: 'card moving', open: nudges.length ? true : null },
    h('summary', null, h('b', null, '🧭 Keep them moving'), h('span', { class: 'muted small' }, ` · resting here: ${pol.allow === 'safe' ? 'safe' : pol.allow === 'no' ? 'not allowed' : `risky (${Math.round((pol.chance ?? 0) * 100)}% ambush)`}`)),
    h('p', { class: 'muted small' }, 'Lost, stalling, or wandering off? Point them back without stopping the game. It goes on the TV and every phone.'),
    nudges.length ? h('div', { class: 'row wrap' }, nudges.map((n) => btn(`${n.npc ? '🗣️' : '📣'} ${n.title || (n.npc ? idx.npcs.get(n.npc)?.name : 'Nudge')}${n.when ? ` (${[].concat(n.when).join(', ')})` : ''}`, () => sendNudge({ title: n.title || '🧭 Keep moving', text: n.text || '', npcId: n.npc, line: n.line }), { title: n.text || n.line || '' }))) : null,
    h('div', { class: 'row' }, h('span', { class: 'small' }, 'It’s obvious that…'), input,
      btn('📣 Send', () => { const t = ui.nudgeText.trim(); if (!t) return; sendNudge({ title: '🧭 It’s obvious that…', text: t.startsWith('…') ? t : `…${t}` }); ui.nudgeText = ''; renderPane(); }, { class: 'primary' }),
      btn('⏳ No time for that', () => sendNudge({ title: '🧭 There’s no time for that', text: 'Keep moving, crawlers. The floor won’t wait.' }), { class: 'ghost' })));
}

/** Live panel (Floor One campaign play): active Crossroads vote + 150 h clock, HUD, quests & clocks. */
function campaignLive() {
  const cp = state.campaign;
  if (!cp || cp.phase !== 'play') return null;
  const pub = publicCampaign(state, idx, rawPack);
  const out = [];
  const cr = pub?.crossroads;
  if (cr) {
    out.push(h('div', { class: 'live-item attn' },
      h('b', null, `🧭 Crossroads: ${cr.title}`),
      cr.text ? h('div', { class: 'small' }, cr.text) : null,
      h('div', { class: 'bank', style: { marginTop: '6px' } }, cr.options.map((o) => h('div', { class: 'bank-item' },
        h('div', null,
          h('div', { class: 't' }, o.label, o.costText ? h('span', { class: 'pill', style: { marginLeft: '6px' } }, `⏱ ${o.costText}`) : null),
          o.hint ? h('div', { class: 'x' }, o.hint) : null),
        h('div', { class: 'row' },
          h('span', { class: 'pill' }, `${cr.counts[o.id] || 0}`),
          btn('Pick', () => dispatch({ type: 'campaign/crossroads-decide', option: o.id, close: true }), { class: cr.leaders.includes(o.id) ? 'primary small' : 'ghost small', title: 'Commit this choice' }))))),
      h('div', { class: 'muted small' }, cr.missing.length ? `Waiting on: ${cr.missing.map((cid) => crawlerName(cid)).join(', ')}` : cr.tie ? 'Tied! Pick an option above to break the tie.' : 'All votes in.')));
  }
  const clk = pub?.clock;
  const doneQ = (pub?.quests || []).filter((q) => q.done).length;
  out.push(h('details', { class: 'live-item', open: cr ? null : true },
    h('summary', null, h('b', null, `⏳ Floor ${cp.floor}${clk ? ` · Day ${clk.day} · ${clk.text} left` : ''}`)),
    h('div', { class: 'row wrap', style: { marginTop: '6px' } },
      btn('+15 min', () => dispatch({ type: 'campaign/spend-hours', hours: 0.25, why: 'GM clock' }), { class: 'ghost small' }),
      btn('+1 h', () => dispatch({ type: 'campaign/spend-hours', hours: 1, why: 'GM clock' }), { class: 'ghost small' }),
      btn(pub?.hudLocked ? '🔓 Unlock HUD' : '✓ HUD online', () => dispatch({ type: 'campaign/unlock-hud', on: !!pub?.hudLocked }), { class: pub?.hudLocked ? 'primary small' : 'ghost small' })),
    pub?.guide ? h('div', { class: 'small', style: { marginTop: '6px' } }, `🎓 Guide: ${pub.guide.name}`) : null,
    pub?.quests?.length ? h('div', { class: 'small', style: { marginTop: '6px' } },
      h('b', null, `Quests (${doneQ}/${pub.quests.length}): `),
      pub.quests.map((q) => `${q.done ? '✓' : '○'} ${q.title}`).join(' · ')) : null,
    pub?.clocks?.length ? h('div', { class: 'muted small', style: { marginTop: '4px' } },
      pub.clocks.map((c) => `⏱ ${c.label}: ${c.filled}/${c.segments}`).join(' · ')) : null,
    pub?.flags?.length ? h('div', { class: 'muted small', style: { marginTop: '4px' } }, `Flags: ${pub.flags.join(', ')}`) : null));
  return out;
}

/** Live panel: a rest vote, the party's rest request, a rest under way, a takeover, a suggested nudge. */
function groupLive() {
  const out = [];
  const v = state.restVote;
  const rest = (k) => idx.rules.rests[k] || {};
  if (v?.status === 'voting') {
    out.push(h('div', { class: 'live-item' }, h('b', null, `😴 ${crawlerName(v.by)} wants a ${rest(v.kind).label || v.kind}`),
      h('div', { class: 'small' }, Object.keys(state.crawlers).filter((cid) => !state.crawlers[cid].absent && state.crawlers[cid].claimedBy && !state.crawlers[cid].away).map((cid) => `${v.votes[cid] ? '✓' : '…'} ${crawlerName(cid)}`).join(' · ')),
      h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'The players are voting. Everyone has to say yes.'), h('span', { class: 'spacer' }), btn('Cancel the vote', () => dispatch({ type: 'rest-cancel' }), { class: 'ghost small' }))));
  }
  if (v?.status === 'gm') {
    const r = rest(v.kind);
    const pol = restPolicy(idx, state.sceneId);
    const tip = restDecision(state, idx, v.kind, () => 0.99); // what autopilot would say (ignoring the ambush dice)
    const scene = idx.scenes.get(state.sceneId);
    if (ui.restSay === null) ui.restSay = tip.approve ? (pol.say || 'There’s no time for that. Keep moving.') : tip.say;
    const say = h('input', { type: 'text', value: ui.restSay, 'aria-label': 'What the System says', oninput: (e) => { ui.restSay = e.target.value; } });
    const half = Math.max(1, Math.floor((r.hours || 2) / 2));
    out.push(h('div', { class: 'live-item attn rest-decide' },
      h('b', null, `😴 Everyone wants a ${r.label || v.kind} (${r.hours} h)`),
      h('div', { class: 'small' }, `${state.clock.hoursLeft ?? '?'} h left on the floor. Here: ${pol.allow === 'safe' ? 'a safe place' : pol.allow === 'no' ? 'no time to rest' : `risky (${Math.round((pol.chance ?? 0) * 100)}% chance something finds them)`}.`),
      h('div', { class: 'muted small' }, `🤖 Autopilot would ${tip.approve ? 'say yes' : 'say no'}: ${tip.why}.`),
      h('div', { class: 'row wrap' },
        btn('✓ Let them rest', () => { ui.restSay = null; dispatch({ type: 'rest-decide', approve: true }); }, { class: 'primary' }),
        (scene?.encounters || []).map((e) => btn(`✓ …then ambush: ${e.label || e.id}`, () => { ui.restSay = null; dispatch({ type: 'rest-decide', approve: true, plan: { at: half, encounterId: e.id } }); }, { class: 'ghost', title: `They rest, and ${e.label || e.id} finds them after ${half} h` }))),
      h('div', { class: 'row' }, say,
        btn('✗ No time for that', () => { const npcId = pol.npc || tip.npcId; const line = pol.line || tip.line; if (dispatch({ type: 'rest-decide', approve: false, say: ui.restSay, npcId: npcId || undefined, line: line || undefined }) && npcId && line) sayRecorded(npcId, line); ui.restSay = null; }, { class: 'danger' }))));
  }
  const z = state.resting;
  if (z) {
    const scene = idx.scenes.get(state.sceneId);
    out.push(h('div', { class: 'live-item attn' },
      h('b', null, `😴 ${z.label}: hour ${Math.min(z.done + 1, z.hours)} of ${z.hours}`),
      z.plan ? h('div', { class: 'muted small' }, `Planned: ${z.plan.encounterId ? (scene?.encounters?.find((e) => e.id === z.plan.encounterId)?.label || z.plan.encounterId) : 'something'} finds them after ${z.plan.at} h.`) : null,
      h('div', { class: 'row wrap' },
        (scene?.encounters || []).map((e) => btn(`⚔️ Ambush now: ${e.label || e.id}`, () => { if (dispatch({ type: 'encounter-start', sceneId: scene.id, encounterId: e.id, restReason: 'Ambush!' })) { ui.tab = 'play'; ui.playSub = 'fight'; render(); } }, { class: 'primary' })),
        btn('⚠️ Something’s coming (wake them)', () => dispatch({ type: 'rest-interrupt', reason: 'Something’s coming! You pack up and move on.' }), { class: 'ghost' }),
        btn('⏩ Finish now', () => { for (let i = z.done; i < z.hours; i += 1) dispatch({ type: 'rest-hour', force: true }); }, { class: 'ghost' }))));
  }
  for (const [cid, t] of Object.entries(state.takeovers || {})) {
    out.push(h('div', { class: 'live-item' }, h('b', null, `📱 Another phone wants to play ${crawlerName(cid)}`),
      h('div', { class: 'muted small' }, `Their phone is asked first. If nobody answers in ${Math.max(0, Math.ceil((t.at + 30000 - Date.now()) / 1000))} s, it’s handed over.`),
      h('div', { class: 'row' }, btn('Hand over', () => dispatch({ type: 'takeover-answer', crawlerId: cid, ok: true })), btn('Keep', () => dispatch({ type: 'takeover-answer', crawlerId: cid, ok: false }), { class: 'ghost' }))));
  }
  const nd = !state.autopilot?.on && nudgeDue(state, idx, Date.now(), { narrating: !!narrator.current });
  if (nd) {
    out.push(h('div', { class: 'live-item attn' }, h('b', null, `🧭 ${nd.why}`), h('div', { class: 'muted small' }, 'A nudge might help.'),
      h('div', { class: 'row' }, btn(`📣 ${nd.nudge.title}`, () => sendNudge(nd.nudge), { class: 'primary small', title: nd.nudge.text || nd.nudge.line }), btn('More nudges', () => { ui.tab = 'play'; ui.playSub = 'scene'; renderTop(); renderPane(); }, { class: 'ghost small' }))));
  }
  return out;
}

function queueCard(q) {
  const a = q.action;
  let buttons;
  if (q.status === 'rolling') buttons = [h('span', { class: 'muted small' }, 'rolling…'), btn('Cancel', () => dispatch({ type: 'finish-queue', queueId: q.id, note: 'cancelled', refund: true }), { class: 'ghost' })];
  else if (a.kind === 'attack') {
    buttons = [
      advSeg(ui.attackAdv[q.id], (v) => { ui.attackAdv[q.id] = v; renderLive(); }, 'Advantage for this attack'),
      btn('🎲 Roll to hit', () => dispatch({ type: 'resolve-queue', queueId: q.id, adv: ui.attackAdv[q.id] || null }), { class: 'primary', title: 'Cover, size, high ground… set Advantage first if it applies' }),
      btn('Skip', () => dispatch({ type: 'finish-queue', queueId: q.id, note: 'skipped', refund: true }), { class: 'ghost', title: 'Drop it and give the action back' }),
    ];
  } else if (a.kind === 'item') buttons = [btn('Used (−1)', () => dispatch({ type: 'finish-queue', queueId: q.id, consume: true }), { class: 'primary' }), btn('Done', () => dispatch({ type: 'finish-queue', queueId: q.id })), btn('Ask a roll', () => askRollFor(q.crawlerId, q.summary), { class: 'ghost' })];
  else buttons = [
    a.roll ? btn(`🎲 Ask for ${a.roll.skill || STAT_NAMES[a.roll.stat]}`, () => { const rq = rollRequest(state, idx, q.crawlerId, { ...a.roll, label: `${a.roll.skill || STAT_NAMES[a.roll.stat]}: ${a.text}`.slice(0, 90), difficulty: a.roll.skill ? 'skill' : undefined }, null); if (rq) dispatch({ ...rq, queueId: q.id }); }, { class: 'primary', title: 'The roll the player picked, at the usual Difficulty. The result settles the action.' }) : null,
    btn('Done', () => dispatch({ type: 'finish-queue', queueId: q.id }), { class: a.roll ? '' : 'primary' }), btn('Ask a roll', () => askRollFor(q.crawlerId, q.summary), { class: 'ghost' }), btn('Refund', () => dispatch({ type: 'finish-queue', queueId: q.id, note: 'not allowed', refund: true }), { class: 'ghost', title: 'Drop it and give the action back' })];
  return h('div', { class: `live-item${q.status === 'pending' ? ' attn' : ''}` }, h('div', null, h('b', null, crawlerName(q.crawlerId)), ` · ${a.kind === 'attack' ? '⚔️' : a.kind === 'item' ? '🧪' : '💬'} ${q.summary}`), h('div', { class: 'row' }, buttons));
}

// ------------------------------------------------------------------ autopilot
// autopilot.js says what a GM would do next; this runs it when it's due. A worker keeps a
// once-a-second beat going, because browsers slow a page's own timers right down when it's in the
// background (and the GM's window may well be behind the TV's).

const apClock = (() => {
  let worker = null;
  let iv = null;
  return {
    start() {
      if (worker || iv) return;
      try {
        worker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 1000);'], { type: 'text/javascript' })));
        worker.onmessage = onTick;
      } catch { iv = setInterval(onTick, 1000); }
    },
    stop() { worker?.terminate(); worker = null; clearInterval(iv); iv = null; },
  };
})();

// Every second, whoever drives: timed group chores (rest hours, votes running out, unanswered
// takeovers), autopilot's next move, and a redraw when a nudge becomes due.
let nudgeShown = false;
function onTick() {
  if (!state) return;
  if (inSession()) { sessionStep(); return; }
  for (const a of chores(state, idx, Date.now())) dispatch({ ...a, auto: true });
  if (aiGmActive()) aiGmTick();
  if (state.autopilot?.on) { if (!apTimer) autopilotTick(); return; }
  const due = !!nudgeDue(state, idx, Date.now(), { narrating: !!narrator.current });
  const live = !!(state.takeovers && Object.keys(state.takeovers).length) || state.restVote?.status === 'voting';
  if (due !== nudgeShown || live) { nudgeShown = due; renderLive(); }
}

function autopilotSoon(ms = 0) {
  clearTimeout(apTimer);
  apTimer = null;
  if (!state?.autopilot?.on) return;
  apClock.start();
  apTimer = setTimeout(() => { apTimer = null; autopilotTick(); }, Math.max(0, ms));
}

function autopilotTick() {
  if (!state?.autopilot?.on) { apMove = null; return; }
  if (inSession()) { sessionStep(); return; }
  let m;
  try {
    // a voice: the browser's, or this scene's recorded narration
    const voice = !!(narrator.available && (narrator.voice() || sceneAudioUrls(idx.scenes.get(state.sceneId))));
    // everyone has read the card and tapped Ready: don't make them sit through the rest of the voice
    if (narrator.current && narrator.current.key !== 'test' && state.prompt && (state.prompt.continued || readyState(state).all)) { narrator.stop(); log('narration-skipped', { why: 'everyone ready' }); }
    m = nextMove(state, idx, { now: Date.now(), narrating: !!narrator.current, voice, aiGm: aiGmActive(), aiHandledRolls: ai.handledRolls });
  } catch (err) {
    logError('autopilot-crashed', { error: err });
    autopilotOff(`Autopilot hit a bug (${err.message}). It’s in the log.`);
    return;
  }
  apMove = m;
  if (m.stop) { autopilotOff(m.stop); return; }
  const due = m.at === null ? null : m.at - Date.now();
  if (due === null || due > 0) { paintAutopilot(); if (due !== null) autopilotSoon(Math.min(due, 1000)); return; }
  // the same move again and again means it isn't getting anywhere: hand over rather than loop
  apSame = repeatCount(apSame, m);
  if (apSame.n > REPEAT_LIMIT) { autopilotOff(`Autopilot got stuck (${m.why}).`); return; }
  log('autopilot', { why: m.why, acts: (m.acts || []).map((a) => a.type), narrate: !!m.narrate });
  if (m.narrate) doNow({ narrate: m.narrate.paras }, idx.scenes.get(m.narrate.sceneId));
  for (const a of m.acts || []) {
    if (!dispatch({ ...a, auto: true })) { autopilotOff(`Autopilot couldn’t carry on: “${lastRefusal}” (${m.why}).`); return; }
    if (a.type === 'table' && a.mode === 'npc' && a.line) sayRecorded(a.npcId, a.line);
    if ((a.type === 'nudge' || a.type === 'rest-decide') && a.npcId && a.line) sayRecorded(a.npcId, a.line);
    else if (a.type === 'nudge' && a.text) playLines('system', [a.text]);
    if (a.type === 'announce' && a.text) playLines('system', [a.text]); // a mid-fight System message with no phones at the table
    // a card with a recorded clip: the System reads its message, a reward, the boss, a recap stinger
    if (a.type === 'prompt' && a.clip) playClip(a.clip, a.text, a.tone === 'boss' ? '👑 Boss' : '📣 The System');
    // the System's own cards (a story step, a mid-fight message): its words and its question
    else if (a.type === 'prompt' && (!a.tone || a.tone === 'system')) playLines('system', [a.text, a.question]);
    // the story the rolls unlocked, line by line (the score line has no clip and is skipped)
    if (a.type === 'prompt-set' && a.reveal) playLines('system', a.reveal.split('\n'));
  }
  paintAutopilot();
  autopilotSoon(60);
}

function autopilotOff(reason) {
  if (!state?.autopilot?.on) return;
  clearTimeout(apTimer);
  apTimer = null;
  dispatch({ type: 'autopilot', on: false, reason, handoff: handoffNote(state, idx) });
  play('ping');
  apMove = null;
}

/** Autopilot's line in the live panel: what it's doing or waiting for, with a countdown. */
function paintAutopilot() {
  if (!state?.autopilot?.on) return;
  const m = apMove;
  const secs = m?.at ? Math.max(0, Math.ceil((m.at - Date.now()) / 1000)) : null;
  const waitingOn = (m?.waitingOn || []).map((cid) => crawlerName(cid));
  fill(apStatusEl,
    h('div', { class: 'row' }, h('b', null, '🤖 Autopilot is running the game'), h('span', { class: 'spacer' }), btn('🧑 Take over', () => autopilotOff('The GM took over.'), { class: 'primary small' })),
    h('div', { class: 'small' }, m ? `${m.at === null ? '⏳ ' : '▶ '}${m.why}${secs !== null && secs > 1 ? ` · in ${secs} s` : ''}` : 'Starting…'),
    waitingOn.length ? h('div', { class: 'muted small' }, `Waiting on: ${waitingOn.join(', ')}`) : null);
}

/** After autopilot: where it left off, until the GM taps "Got it". */
function renderHandoff() {
  const hand = state && !state.autopilot?.on ? state.autopilot?.handoff : null;
  handoffEl.hidden = !hand;
  if (!hand || handoffShown === hand.at) return;
  handoffShown = hand.at;
  fill(handoffEl,
    h('div', { class: 'handoff-head' },
      h('h2', null, '🧑 You’re the GM now'),
      h('span', { class: 'muted' }, `Autopilot handed over at ${new Date(hand.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${hand.reason ? `: ${hand.reason}` : '.'}`),
      h('span', { class: 'spacer' }),
      btn('▶ Open the scene', () => { ui.tab = 'play'; ui.playSub = state.encounter ? 'fight' : 'scene'; renderTop(); renderPane(); }, { class: 'ghost' }),
      btn('✓ Got it', () => { dispatch({ type: 'autopilot-ack' }); handoffShown = null; }, { class: 'primary' })),
    h('div', { class: 'handoff-cols' },
      h('div', null, h('h3', null, 'Where things stand'), h('ul', null, (hand.lines || []).map((l) => h('li', null, l)))),
      hand.recent?.length ? h('div', null, h('h3', null, 'What just happened'), h('ol', { class: 'muted small' }, hand.recent.map((l) => h('li', null, l)))) : null),
    h('p', { class: 'small' }, 'The 🧭 checklist on the Scene tab and the Fight tab’s prompts carry on from here. 🤖 Autopilot turns it back on.'));
}

/** The card on the TV and phones, with the GM's buttons for it. */
function promptCard() {
  const p = state.prompt;
  const rolling = state.rolls.filter((r) => r.promptId === p.id && (r.status === 'waiting' || !r.decided));
  return h('div', { class: 'live-item prompt-live' },
    h('div', { class: 'muted small' }, '📣 On the TV and phones'),
    h('b', null, p.question || p.title),
    p.text ? h('div', { class: 'small prompt-text' }, p.text) : null,
    p.question ? h('div', { class: 'small' }, p.answer ? `Answer${p.answeredBy ? ` (from ${p.answeredBy === 'gm' ? 'you' : crawlerName(p.answeredBy)})` : ''}: ${p.answer.map(crawlerName).join(', ') || 'nobody'}` : 'Not answered yet.') : null,
    (p.results || []).length ? h('div', { class: 'small' }, p.results.map((x) => `${crawlerName(x.crawlerId)} ${x.total} ${degreeName(x.degree, idx.rules)}`).join(' · ')) : null,
    rolling.length ? h('div', { class: 'muted small' }, `Rolling: ${rolling.map((r) => crawlerName(r.crawlerId)).join(', ')}`) : null,
    p.continued ? h('div', { class: 'muted small' }, '✓ Moved on') : Object.keys(p.ready || {}).length ? h('div', { class: 'small' }, `✓ Ready: ${readyState(state, p).ready.map(crawlerName).join(', ')}${readyState(state, p).waiting.length ? ` · waiting on ${readyState(state, p).waiting.map(crawlerName).join(', ')}` : ''}`) : null,
    h('div', { class: 'row' },
      p.question && !p.answer ? btn('Answer…', () => pickCrawlers(p.question, '', (ids) => dispatch({ type: 'answer', promptId: p.id, crawlerIds: ids })), { class: 'small' }) : null,
      !p.continued && (!p.question || p.answer) && !rolling.length ? btn('Move on now', () => dispatch({ type: 'continue', promptId: p.id }), { class: 'small', title: 'Moves the card on for everyone, ready or not' }) : null,
      btn('Clear the card', () => dispatch({ type: 'prompt-clear' }), { class: 'ghost small' })));
}

autoBtn.addEventListener('click', () => {
  if (!state) return;
  if (state.autopilot?.on) { autopilotOff('The GM took over.'); return; }
  if (dispatch({ type: 'autopilot', on: true, wait: AP_WAIT })) { handoffShown = null; autopilotSoon(300); toast('🤖 Autopilot is running the game. Tap it again to take over.'); }
});

// ------------------------------------------------------------------ AI Game Master (Gemini)
function aiGmCard() {
  const s = ai.settings;
  const hasKey = !!ai.key.trim();
  const statusLabel = !s.enabled ? 'Off' : !hasKey ? 'Needs API key' : s.mode === 'auto' ? 'Active · Full Auto' : 'Active · Co-Pilot';
  const keyInput = h('input', {
    type: ai.showKey ? 'text' : 'password',
    value: ai.key,
    placeholder: 'AIza… (from Google AI Studio)',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': 'Gemini API key',
    oninput: (e) => { saveAiKey(e.target.value); broadcastView(); },
  });
  const modelSel = h('select', {
    'aria-label': 'Gemini model',
    onchange: (e) => { ai.settings = cleanAiSettings({ ...ai.settings, model: e.target.value }); saveAiSettings(); renderPane(); },
  }, AI_GM_MODELS.map((m) => h('option', { value: m.id, selected: s.model === m.id }, m.label)));
  const setMode = (mode) => {
    if (mode === 'manual') {
      ai.settings = cleanAiSettings({ ...ai.settings, enabled: false });
      if (state?.autopilot?.on) autopilotOff('Switched to Manual GM.');
    } else if (mode === 'copilot') {
      ai.settings = cleanAiSettings({ ...ai.settings, enabled: true, mode: 'copilot' });
    } else {
      ai.settings = cleanAiSettings({ ...ai.settings, enabled: true, mode: 'auto' });
      if (state && !state.autopilot?.on) dispatch({ type: 'autopilot', on: true, wait: AP_WAIT });
    }
    saveAiSettings();
    broadcastView();
    renderAll();
    if (aiGmActive()) aiGmTick();
  };
  const curMode = !s.enabled ? 'manual' : s.mode === 'auto' ? 'auto' : 'copilot';
  return h('section', { class: 'card ai-gm-card' },
    h('div', { class: 'row' },
      h('h3', { style: { margin: 0 } }, '🤖 Game Mode, AI GM & Voice'),
      h('span', { class: 'spacer' }),
      h('span', { class: `pill${aiGmActive() ? ' ok' : ''}` }, statusLabel)),
    h('p', { class: 'muted small' },
      'Pick how hands-on you want to be tonight. In Co-Pilot or Full Auto, Gemini adjudicates unexpected player prompts, calls real DCC rolls, invents bounded loot, and speaks with Live Gemini TTS. Your key stays strictly in this browser’s localStorage.'),
    h('div', { class: 'row wrap', style: { marginTop: '6px' } },
      btn('🧑 Manual GM', () => setMode('manual'), { class: curMode === 'manual' ? 'primary small' : 'ghost small', 'aria-pressed': String(curMode === 'manual') }),
      btn('🧑‍✈️ AI Co-Pilot (draft & Approve)', () => setMode('copilot'), { class: curMode === 'copilot' ? 'primary small' : 'ghost small', 'aria-pressed': String(curMode === 'copilot') }),
      btn('🤖 Full Auto (AI + Autopilot)', () => setMode('auto'), { class: curMode === 'auto' ? 'primary small' : 'ghost small', 'aria-pressed': String(curMode === 'auto') })),
    h('div', { class: 'row wrap', style: { marginTop: '8px' } },
      h('span', { class: 'small', style: { minWidth: '88px' } }, 'Gemini key'),
      keyInput,
      btn(ai.showKey ? 'Hide' : 'Show', () => { ai.showKey = !ai.showKey; renderPane(); }, { class: 'ghost small' }),
      hasKey ? btn('Clear', () => { saveAiKey(''); ai.test = null; broadcastView(); renderAll(); }, { class: 'ghost small' }) : null),
    h('div', { class: 'row wrap', style: { marginTop: '8px' } },
      h('span', { class: 'small', style: { minWidth: '88px' } }, 'Model'),
      modelSel,
      btn(ai.test?.busy ? 'Testing…' : '⚡ Test key', async () => {
        if (!ai.key.trim()) { ai.test = { busy: false, ok: false, text: 'Paste a Gemini API key first.' }; renderPane(); return; }
        ai.test = { busy: true, ok: false, text: 'Checking Gemini API…' };
        renderPane();
        const r = await testGeminiKey({ apiKey: ai.key, model: ai.settings.model });
        ai.test = r.ok
          ? { busy: false, ok: true, text: `Connected (${r.model}${r.fallback ? ' — fell back from paid-tier model; link your Google AI Pro $10/mo credits in AI Studio for Gemini 4' : ''}): “${r.reply}”` }
          : { busy: false, ok: false, text: r.error };
        renderPane();
      }, { class: 'ghost small', disabled: !!ai.test?.busy }),
      btn(ai.voiceTestBusy ? 'Synthesizing…' : '🔊 Audition Gemini Voice', async () => {
        if (!ai.key.trim()) { ai.test = { busy: false, ok: false, text: 'Paste a Gemini API key first to audition the live Gemini TTS voice.' }; renderPane(); return; }
        ai.voiceTestBusy = true;
        ai.test = { busy: true, ok: false, text: 'Generating live Gemini 3.8 Flash TTS sample…' };
        renderPane();
        const v = aiVoiceFor(pack, { speaker: 'narrator' });
        const sample = 'Welcome to Floor One, Prepotente! The Dungeon AI is watching closely—try not to scream at the System.';
        const tts = await callGeminiLiveTts({ apiKey: ai.key, text: sample, voice: v.voice, style: v.style, pronunciations: pack?.pronunciations });
        ai.voiceTestBusy = false;
        if (tts.ok) {
          const url = URL.createObjectURL(new Blob([tts.bytes], { type: 'audio/wav' }));
          ai.blobUrls.push(url);
          revokeAiBlobs();
          narrator.speak(`ai-audition-${Date.now()}`, [sample], 0, { show: false, audio: [url], who: '📖 Narrator', pronunciations: pack?.pronunciations });
          ai.test = { busy: false, ok: true, text: `Playing live Gemini voice (${tts.model} · ${v.voice}) — checking “Prepotente” pronunciation.` };
        } else {
          ai.test = { busy: false, ok: false, text: `Gemini TTS failed: ${tts.error}` };
        }
        renderPane();
      }, { class: 'ghost small', disabled: !!ai.voiceTestBusy })),
    h('label', { class: 'row small', style: { marginTop: '8px' } },
      h('input', {
        type: 'checkbox',
        checked: s.liveVoice,
        onchange: (e) => { ai.settings = cleanAiSettings({ ...ai.settings, liveVoice: e.target.checked }); saveAiSettings(); renderPane(); },
      }),
      '🔊 Live Gemini TTS voice for improvised rulings (adds ~2–3 s, uses the same key)'),
    ai.test ? h('p', { class: `small ${ai.test.ok ? 'ai-ok' : 'ai-err'}`, style: { marginTop: '6px' } }, ai.test.text) : null,
    h('p', { class: 'muted small', style: { marginTop: '6px' } },
      'Get or upgrade your key at ',
      h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noreferrer' }, 'aistudio.google.com/apikey ↗'),
      ' (Google AI Pro includes $10/month in Gemini API credits under AI Studio → Billing, with private prompts and higher limits).'),
  );
}

function summarizeAiAction(a) {
  switch (a.type) {
    case 'request-roll': return `🎲 Roll: ${a.label} (${a.expr}${Number.isFinite(a.difficulty) ? ` vs ${a.difficulty}` : ''}${a.adv ? `, ${a.adv}` : ''})`;
    case 'hp': return `❤️ HP ${a.delta > 0 ? `+${a.delta}` : a.delta} → ${describeTarget(state, idx, a.targetId)?.name || a.targetId}`;
    case 'favor': return `✨ AI Favor ${a.delta > 0 ? `+${a.delta}` : a.delta} → ${crawlerName(a.crawlerId)}`;
    case 'give-item': return `🎒 Give ${a.qty > 1 ? `${a.qty}× ` : ''}${idx.items.get(a.itemId)?.name || state?.customItems?.[a.itemId]?.name || a.itemId} → ${crawlerName(a.crawlerId)}`;
    case 'create-item': return `✨ Create & Give ${a.item?.name || 'Item'} (${a.item?.rarity || 'uncommon'}) → ${crawlerName(a.crawlerId)}`;
    case 'effect-add': return `⚡ Effect: ${a.name} (${a.rounds} rds) → ${describeTarget(state, idx, a.targetId)?.name || a.targetId}`;
    case 'campaign/spend-hours': return `⏳ Spend ${a.hours} h on Floor clock`;
    case 'campaign/set-flag': return `🚩 Set flag: ${a.flag}`;
    case 'encounter-start': return `⚔️ Start fight: ${a.encounterId}`;
    case 'campaign/crossroads-open': return `🧭 Open Crossroads: ${a.id}`;
    case 'set-scene': return `🎬 Move to scene: ${idx.scenes.get(a.sceneId)?.title || a.sceneId}`;
    default: return null;
  }
}

const tableVoice = createVoiceListener({
  onInterim: (txt) => { ui.tableMicText = txt; const inp = document.getElementById('gmTablePrompt'); if (inp) inp.value = txt; },
  onFinal: (txt) => { ui.tableMicText = txt; submitTablePrompt(txt); },
  onError: (msg) => toast(msg),
  onState: (on) => { ui.tableMicListening = on; renderLive(); },
});

function submitTablePrompt(rawText) {
  const text = String(rawText ?? ui.tableMicText ?? '').trim();
  if (!text || !state) return;
  const active = presentCrawlers().map((c) => ({ id: c.id, name: c.name, claimed: !!state.crawlers[c.id]?.claimedBy, absent: false }));
  const chosen = ui.tableMicWho !== 'auto'
    ? active.find((c) => c.id === ui.tableMicWho)
    : matchCrawlerFromSpeech(text, active);
  if (!chosen) { toast('No active crawler in the party yet.'); return; }
  ui.tableMicText = '';
  const ok = dispatch({ type: 'submit', by: 'gm', crawlerId: chosen.id, action: { kind: 'other', text } });
  if (ok) toast(`🎙️ Sent for ${chosen.name}: “${text.slice(0, 60)}”`);
}

function aiGmLive() {
  const out = [];
  if (aiGmActive() && !inSession()) {
    const active = presentCrawlers();
    const whoSel = h('select', {
      class: 'table-mic-who',
      'aria-label': 'Who is acting',
      onchange: (e) => { ui.tableMicWho = e.target.value; },
    }, [
      h('option', { value: 'auto', selected: ui.tableMicWho === 'auto' }, 'Auto-detect crawler'),
      ...active.map((c) => h('option', { value: c.id, selected: ui.tableMicWho === c.id }, c.name)),
    ]);
    const input = h('input', {
      id: 'gmTablePrompt',
      type: 'text',
      class: 'table-mic-input',
      value: ui.tableMicText,
      placeholder: 'Speak or type what a player says (“Prepotente checks the bookcase”)…',
      'aria-label': 'Living-room AI GM prompt',
      oninput: (e) => { ui.tableMicText = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); submitTablePrompt(input.value); } },
    });
    out.push(h('div', { class: 'live-item table-mic-bar' },
      h('div', { class: 'row' },
        h('b', { class: 'small' }, '🎙️ Table Mic / Quick Prompt'),
        h('span', { class: 'spacer' }),
        whoSel),
      h('div', { class: 'row', style: { marginTop: '6px' } },
        tableVoice.supported
          ? btn(ui.tableMicListening ? '🔴 Listening…' : '🎙️ Speak', () => tableVoice.toggle(), { class: ui.tableMicListening ? 'primary small' : 'ghost small', 'aria-pressed': String(ui.tableMicListening) })
          : null,
        input,
        btn('Send', () => submitTablePrompt(input.value), { class: 'primary small' }))));
  }
  if (ai.busy) {
    out.push(h('div', { class: 'live-item ai-live busy', role: 'status' },
      h('b', null, '🤖 AI Game Master thinking…'),
      h('div', { class: 'small muted' }, ai.busy.note)));
  }
  if (ai.draft) {
    const { target, ruling, model, fallback } = ai.draft;
    const who = target.crawlerId ? crawlerName(target.crawlerId) : 'Party';
    const trigger = target.kind === 'prompt'
      ? `💬 ${who}: “${target.text}”`
      : `🎲 ${who} rolled ${target.total} (${target.degreeName || target.degree || 'done'}) on ${target.label}`;
    const spk = ruling.speaker === 'npc' && ruling.npcId ? `💬 ${idx.npcs.get(ruling.npcId)?.name || ruling.npcId}`
      : ruling.speaker === 'narrator' ? '📖 Narrator' : '📣 System AI';
    const mechLines = ruling.actions.map(summarizeAiAction).filter(Boolean);
    out.push(h('div', { class: 'live-item attn ai-live draft' },
      h('div', { class: 'row' },
        h('b', null, '🤖 AI GM Draft (Co-Pilot)'),
        h('span', { class: 'spacer' }),
        h('span', { class: 'pill' }, spk)),
      h('div', { class: 'small muted' }, trigger),
      h('div', { style: { marginTop: '4px' } }, h('b', null, ruling.title)),
      ruling.narration ? h('p', { class: 'small prompt-text', style: { margin: '4px 0' } }, `“${ruling.narration}”`) : null,
      ruling.rollInfo ? h('div', { class: 'small muted' }, `Stakes · ✓ ${ruling.rollInfo.onSuccess} · ✗ ${ruling.rollInfo.onFail}`) : null,
      mechLines.length ? h('ul', { class: 'ai-mech-list small' }, mechLines.map((l) => h('li', null, l))) : null,
      ruling.gmNote ? h('div', { class: 'muted small' }, `Why: ${ruling.gmNote}`) : null,
      ruling.warnings?.length ? h('div', { class: 'small ai-err' }, `Guardrails: ${ruling.warnings.join(' · ')}`) : null,
      fallback ? h('div', { class: 'muted small' }, `Using ${model} (fallback).`) : null,
      h('div', { class: 'row wrap', style: { marginTop: '6px' } },
        btn('✓ Approve & Run', () => { const d = ai.draft; ai.draft = null; applyAiRuling(d.target, d.ruling); }, { class: 'primary small' }),
        btn('🔄 Re-draft', () => { const t = ai.draft.target; ai.draft = null; runAiGm(t); }, { class: 'ghost small' }),
        btn('✗ Dismiss', () => { const t = ai.draft.target; ai.dismissedKeys.add(t.key); if (t.kind === 'outcome') ai.handledRolls.add(t.rollId); ai.draft = null; renderLive(); }, { class: 'ghost small' }))));
  }
  if (ai.error) {
    out.push(h('div', { class: 'live-item ai-live err' },
      h('b', null, '⚠️ AI GM paused'),
      h('div', { class: 'small' }, ai.error.text),
      h('div', { class: 'row', style: { marginTop: '4px' } },
        ai.error.target ? btn('🔄 Retry', () => { const t = ai.error.target; ai.error = null; runAiGm(t); }, { class: 'primary small' }) : null,
        btn('Dismiss', () => { if (ai.error.target) ai.dismissedKeys.add(ai.error.target.key); ai.error = null; renderLive(); }, { class: 'ghost small' }))));
  }
  if (ai.undo) {
    out.push(h('div', { class: 'live-item ai-undo-bar' },
      h('div', { class: 'row' },
        h('span', { class: 'small muted' }, `Last AI ruling: ${ai.undo.label}`),
        h('span', { class: 'spacer' }),
        btn('↩ Undo', undoAiRuling, { class: 'ghost small' }))));
  }
  return out.length ? out : null;
}

function undoAiRuling() {
  if (!ai.undo) return;
  const label = ai.undo.label;
  state = ai.undo.state;
  ai.undo = null;
  if (state.campaign) useCampaign();
  save();
  broadcastView();
  renderAll();
  toast(`↩ Undid AI ruling: ${label}`);
}

function aiGmTick() {
  if (!state || !aiGmActive() || inSession() || ai.busy || ai.draft || ai.error) return;
  const target = aiTarget(state, idx, { handledRolls: ai.handledRolls });
  if (!target || ai.dismissedKeys.has(target.key)) return;
  runAiGm(target);
}

async function runAiGm(target) {
  if (!state || !aiGmActive()) return;
  const who = target.crawlerId ? crawlerName(target.crawlerId) : 'the party';
  ai.busy = {
    key: target.key,
    note: target.kind === 'prompt' ? `Evaluating ${who}’s plan…` : `Narrating ${who}’s roll…`,
  };
  ai.error = null;
  broadcastView();
  renderLive();
  try {
    const req = buildAiRequest(state, idx, pack, target);
    const res = await callGeminiAiGm({
      apiKey: ai.key,
      model: ai.settings.model,
      systemInstruction: req.systemInstruction,
      userPrompt: req.userPrompt,
      schema: req.schema,
    });
    ai.busy = null;
    if (!res.ok) {
      ai.error = { key: target.key, text: res.error, target };
      log('ai-gm', { error: res.error, kind: target.kind }, 'warn');
      broadcastView();
      renderLive();
      return;
    }
    const compiled = compileAiRuling(res.data, target, state, idx);
    if (!compiled.ok) {
      ai.error = { key: target.key, text: compiled.error, target };
      broadcastView();
      renderLive();
      return;
    }
    log('ai-gm', { kind: target.kind, decision: compiled.decision, model: res.model, actions: compiled.actions.map((a) => a.type) });
    if (ai.settings.mode === 'auto') {
      applyAiRuling(target, compiled);
    } else {
      ai.draft = { target, ruling: compiled, model: res.model, fallback: res.fallback };
      play('ping');
      broadcastView();
      renderLive();
    }
  } catch (e) {
    ai.busy = null;
    ai.error = { key: target.key, text: e?.message || String(e), target };
    broadcastView();
    renderLive();
  }
}

function applyAiRuling(target, ruling) {
  ai.undo = { state: structuredClone(state), label: ruling.title };
  if (target.kind === 'outcome') ai.handledRolls.add(target.rollId);
  const auto = ai.settings.mode === 'auto';
  for (const act of ruling.actions) {
    dispatch({ ...act, auto });
  }
  broadcastView();
  renderLive();
  if (ruling.narration) speakAiRuling(ruling);
}

async function speakAiRuling(ruling) {
  const whoLabel = ruling.speaker === 'npc' && ruling.npcId
    ? `💬 ${idx.npcs.get(ruling.npcId)?.name || ruling.npcId}`
    : ruling.speaker === 'narrator' ? '📖 Narrator' : '📣 The System AI';
  if (ai.settings.liveVoice && ai.key.trim()) {
    const v = aiVoiceFor(pack, { speaker: ruling.speaker, npcId: ruling.npcId });
    const tts = await callGeminiLiveTts({ apiKey: ai.key, text: ruling.narration, voice: v.voice, style: v.style, pronunciations: pack?.pronunciations });
    if (tts.ok) {
      const url = URL.createObjectURL(new Blob([tts.bytes], { type: 'audio/wav' }));
      ai.blobUrls.push(url);
      revokeAiBlobs();
      narrator.speak(`ai-${Date.now()}`, [ruling.narration], 0, { show: true, audio: [url], who: whoLabel, pronunciations: pack?.pronunciations });
      return;
    }
    log('ai-tts', { fallback: tts.error }, 'warn');
    toast(`⚠️ Live Gemini voice unavailable (${tts.error}) — using computer fallback voice.`);
  }
  if (narrator.available && narrator.voice()) {
    narrator.speak(`ai-${Date.now()}`, [ruling.narration], 0, { show: true, who: whoLabel, pronunciations: pack?.pronunciations });
  }
}

// ------------------------------------------------------------------ wiring
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; renderTop(); renderPane(); }));
$('lobbyBtn').addEventListener('click', () => dispatch({ type: 'tv', mode: state?.tv.mode === 'lobby' ? 'scene' : 'lobby' }));
// 🐞: the GM marks "something went wrong just now" in the debug log, with a note and the whole game.
$('bugBtn').addEventListener('click', () => {
  const note = prompt('What went wrong? (A few words is plenty. It goes in the game log with everything that just happened.)');
  if (note === null) return;
  logBug(note, { tab: ui.tab, online });
  snapshot(`🐞 ${note.slice(0, 200)}`);
  toast(`🐞 Marked at ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. It’s in the log.`);
});

const soundBtn = $('soundBtn');
soundBtn.addEventListener('click', () => {
  const on = soundBtn.getAttribute('aria-pressed') !== 'true';
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.textContent = on ? '🔊 Sound' : '🔇 Sound';
  setSound(on);
});
window.addEventListener('pointerdown', unlock, { once: true });
window.addEventListener('keydown', unlock, { once: true });

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('.gm-top button, #handoff button, .gm-nav button, #pane button, #live button')),
  getInitialItem: (items) => items.find((el) => el.closest('.gm-nav')) || items[0] || null,
  isActive: () => !dialogEl.open,
});

apClock.start();
loadPack().catch((e) => {
  packProblems.errors.push(`Couldn't start: ${e.message}`);
  ui.tab = 'setup';
  renderPane();
});
