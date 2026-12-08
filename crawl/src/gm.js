// GM console: owns the game. Loads the content pack, runs every change through reduce(),
// saves to this browser, and broadcasts the public view + show effects to the other screens.

import { connect, serverInfo, MODE } from './net.js';
import { validatePack, indexPack, STAT_KEYS, STAT_NAMES } from './pack.js';
import { createGame, reduce, describeTarget, damageSuggestion, currentTurnId, crawlerTarget } from './state.js';
import { publicView } from './view.js';
import { parseDice, rollDice } from './dice.js';
import { createRollPad, prettyDice } from './rollpad.js';
import { h, btn, fill, asset, portrait, healthBar, manaPips, scheduler, modText } from './ui.js';
import { qrSvg } from './qr.js';
import { unlock, play, setSound } from './sound.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';

const $ = (id) => document.getElementById(id);
const paneEl = $('pane');
const liveEl = $('live');
const dialogEl = $('dialog');

let pack = null;
let idx = null;
let base = 'demo/';
let state = null;
let info = null;
let packProblems = { errors: [], warnings: [] };
let packSource = 'demo';
let online = false;
const ui = { tab: 'scene', achTargets: new Set(), giveItem: {}, lootTo: '', monsterTarget: {}, amount: {}, customFight: { monsterId: '', count: 1 }, announceTitle: '', announceText: '', npcLine: '' };
const rollPads = new Map();

const net = connect({ role: 'gm', onMessage, onStatus: (s) => { online = s === 'online'; renderTop(); } });

// ------------------------------------------------------------------ loading
async function loadPack() {
  info = await serverInfo();
  if (MODE === 'party' && info && !info.gm) {
    // A phone opened gm.html: the server won't take GM messages from it, so don't pretend.
    $('packTitle').textContent = 'GM only';
    fill(paneEl, h('div', { class: 'card' }, h('h2', null, 'This is the Game Master’s screen'), h('p', null, 'It runs on the GM’s Mac. Players: '), h('p', null, h('a', { href: 'play.html' }, 'Go to the player screen →'))));
    return;
  }
  if (MODE === 'party' && info?.content?.found) {
    try {
      const r = await fetch('/content/pack.json', { cache: 'no-store' });
      if (!r.ok) throw new Error(`the server said ${r.status}`);
      pack = await r.json();
      base = '/content/';
      packSource = 'private';
    } catch (e) {
      packProblems.errors.push(`Couldn't read your private pack.json (${e.message}). Using the demo.`);
    }
  }
  if (!pack) {
    pack = await (await fetch('demo/pack.json', { cache: 'no-cache' })).json();
    base = 'demo/';
    packSource = 'demo';
  }
  const v = validatePack(pack);
  packProblems = { errors: [...packProblems.errors, ...v.errors], warnings: v.warnings };
  if (!v.ok) {
    ui.tab = 'setup';
    $('packTitle').textContent = `${pack.title || 'Pack'}: has problems, see Setup`;
    renderPane();
    return;
  }
  idx = indexPack(pack);
  state = loadSave() || createGame(pack);
  $('packTitle').textContent = pack.title;
  broadcastView();
  renderAll();
}

const saveKey = () => `crawl-game:${pack.id}`;
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(saveKey()) || 'null');
    if (s?.v === 1 && s.packId === pack.id && pack.crawlers.every((c) => s.crawlers[c.id])) return s;
  } catch { /* corrupt save: start fresh */ }
  return null;
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(saveKey(), JSON.stringify(state)); } catch { /* storage full */ } }, 250);
}

// ------------------------------------------------------------------ changes
function dispatch(action) {
  if (!state) return false;
  const r = reduce(state, idx, action);
  if (r.error) {
    if (action.by && action.by !== 'gm') net.send({ type: 'refused', to: action.by, error: r.error }).catch(() => {});
    else toast(r.error);
    return false;
  }
  state = r.state;
  save();
  broadcastView();
  if (r.fx.length) {
    net.send({ type: 'fx', fx: r.fx }).catch(() => {});
    for (const f of r.fx) gmFx(f);
  }
  render();
  return true;
}

function broadcastView() {
  if (!state) return;
  const view = publicView(state, idx, pack);
  view.assetBase = base;
  view.mode = MODE;
  view.joinUrl = info?.joinUrl || '';
  net.send({ type: 'view', view }).catch(() => {});
}

function onMessage(msg) {
  if (!msg || !state) return;
  if (msg.type === 'hello') broadcastView();
  else if (msg.type === 'intent' && msg.by && msg.action) dispatch({ ...msg.action, by: msg.by });
}

function gmFx(f) {
  if (f.kind === 'submitted' || f.kind === 'joined') { play('ping'); toast(f.kind === 'joined' ? `${f.name} joined` : `${f.name}: ${f.summary}`); }
  if (f.kind === 'roll' && f.crawlerId) play('ping');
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
  $('netText').textContent = `${MODE === 'party' ? 'Party' : 'Demo'} · ${online ? `${joined} phone${joined === 1 ? '' : 's'}` : 'offline'}`;
  document.querySelectorAll('[data-tv]').forEach((b) => b.setAttribute('aria-pressed', String(state?.tv.mode === b.dataset.tv)));
  document.querySelectorAll('[data-table]').forEach((b) => b.setAttribute('aria-pressed', String(state?.table.mode === b.dataset.table)));
  document.querySelectorAll('[data-tab]').forEach((b) => (b.dataset.tab === ui.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
}

function typing() {
  const a = document.activeElement;
  return a && paneEl.contains(a) && a.matches('input:not([type=checkbox]), textarea');
}
paneEl.addEventListener('focusout', () => setTimeout(() => { if (panePending && !typing()) { panePending = false; renderPane(); } }, 0));

function renderPane() {
  if (typing()) { panePending = true; return; }
  const scroll = window.scrollY;
  if (!state) { fill(paneEl, ui.tab === 'setup' ? setupTab() : h('p', { class: 'empty' }, 'Loading…')); return; }
  const tabs = { scene: sceneTab, fight: fightTab, crawlers: crawlersTab, show: showTab, setup: setupTab };
  fill(paneEl, tabs[ui.tab]());
  window.scrollTo(0, scroll);
}

const crawlerName = (cid) => idx.crawlers.get(cid)?.name ?? cid;
const presentCrawlers = () => pack.crawlers.filter((c) => !state.crawlers[c.id].absent);

// ---------------- Scene
function sceneTab() {
  const scene = idx.scenes.get(state.sceneId) || pack.scenes?.[0];
  const list = h('div', { class: 'scene-list' }, (pack.scenes || []).map((s) => btn(s.title, () => dispatch({ type: 'set-scene', sceneId: s.id }), { class: s.id === state.sceneId ? 'on' : '' })));
  if (!scene) return [list, h('p', { class: 'empty' }, 'This pack has no scenes yet.')];
  return [
    list,
    h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('div', null, h('h2', null, scene.title), scene.subtitle ? h('p', { class: 'muted' }, scene.subtitle) : null),
        h('span', { class: 'spacer' }),
        btn('📺 Scene on TV', () => { if (scene.id !== state.sceneId) dispatch({ type: 'set-scene', sceneId: scene.id }); dispatch({ type: 'tv', mode: 'scene' }); }),
        scene.map ? btn('🗺️ Map on TV', () => { if (scene.id !== state.sceneId) dispatch({ type: 'set-scene', sceneId: scene.id }); dispatch({ type: 'tv', mode: 'map' }); }) : null,
      ),
    ),
    scene.readAloud?.length ? h('section', null, h('h3', null, 'Read aloud'), h('div', { class: 'read-aloud' }, scene.readAloud.map((p) => h('p', null, p)))) : null,
    scene.gmNotes?.length ? h('section', null, h('h3', null, 'GM notes'), h('ul', { class: 'gm-notes' }, scene.gmNotes.map((n) => h('li', null, n)))) : null,
    scene.npcs?.length ? h('section', null, h('h3', null, 'People here'), scene.npcs.map((id) => npcCard(idx.npcs.get(id)))) : null,
    scene.encounters?.length ? h('section', null, h('h3', null, 'Fights'), h('div', { class: 'bank' }, scene.encounters.map((e) => h('div', { class: 'bank-item' },
      h('div', null, h('div', { class: 't' }, e.label || e.id), h('div', { class: 'x' }, e.monsters.map((g) => `${g.count ?? 1}× ${idx.monsters.get(g.monsterId)?.name}`).join(', '))),
      btn('⚔️ Start fight', () => { if (dispatch({ type: 'encounter-start', sceneId: scene.id, encounterId: e.id })) { ui.tab = 'fight'; render(); } }, { class: 'primary' }),
    )))) : null,
  ];
}

function npcCard(npc) {
  if (!npc) return null;
  const onTable = state.table.mode === 'npc' && state.table.npcId === npc.id;
  const lineInput = h('input', { type: 'text', placeholder: 'Type a line for the table…', value: '', 'aria-label': `Line for ${npc.name}` });
  return h('div', { class: 'card', style: { marginBottom: '8px' } },
    h('div', { class: 'row' },
      portrait(base, npc.portrait, npc.name),
      h('div', { style: { flex: '1', minWidth: '0' } }, h('b', null, npc.name), h('div', { class: 'muted small' }, npc.description || '')),
      btn(onTable ? '✓ On table' : '👤 Show on table', () => dispatch({ type: 'table', mode: 'npc', npcId: npc.id, line: '' }), { class: onTable ? 'on' : '' }),
    ),
    npc.gmNotes ? h('p', { class: 'gm-notes small' }, npc.gmNotes) : null,
    npc.lines?.length ? h('div', { class: 'bank' }, npc.lines.map((line) => h('div', { class: 'bank-item' }, h('span', null, `“${line}”`), btn('💬 Say', () => dispatch({ type: 'table', mode: 'npc', npcId: npc.id, line }))))) : null,
    h('div', { class: 'row', style: { marginTop: '6px' } }, lineInput, btn('💬 Say', () => { if (lineInput.value.trim()) { dispatch({ type: 'table', mode: 'npc', npcId: npc.id, line: lineInput.value.trim() }); lineInput.value = ''; } })),
  );
}

// ---------------- Fight
function fightTab() {
  const enc = state.encounter;
  if (!enc) {
    const sel = h('select', { 'aria-label': 'Monster', onchange: (e) => { ui.customFight.monsterId = e.target.value; } }, (pack.monsters || []).map((m) => h('option', { value: m.id, selected: ui.customFight.monsterId === m.id }, m.name)));
    const count = h('input', { type: 'number', min: '1', max: '12', value: String(ui.customFight.count), style: { width: '64px' }, 'aria-label': 'How many', onchange: (e) => { ui.customFight.count = Math.max(1, Number(e.target.value) || 1); } });
    return [
      h('p', { class: 'empty' }, 'No fight running. Start one from the Scene tab, or build one here.'),
      pack.monsters?.length ? h('div', { class: 'card row' }, h('b', null, 'Quick fight:'), sel, count, btn('⚔️ Start', () => dispatch({ type: 'encounter-start', label: 'Fight!', monsters: [{ monsterId: sel.value, count: Number(count.value) || 1 }] }), { class: 'primary' })) : null,
    ];
  }
  const turnId = currentTurnId(state);
  const addSel = h('select', { 'aria-label': 'Add a monster' }, (pack.monsters || []).map((m) => h('option', { value: m.id }, m.name)));
  return [
    h('div', { class: 'card row' },
      h('div', null, h('h2', null, enc.label), h('span', { class: 'muted' }, `Round ${enc.round}`)),
      h('span', { class: 'spacer' }),
      btn('◀ Back', () => dispatch({ type: 'turn-prev' })),
      btn('Next turn ▶', () => dispatch({ type: 'turn-next' }), { class: 'primary' }),
      btn('End fight', () => { if (confirm('End this fight?')) dispatch({ type: 'encounter-end' }); }, { class: 'danger' }),
    ),
    h('div', { class: 'gm-section' }, enc.order.map((tid, i) => combatantRow(tid, i, tid === turnId))),
    h('div', { class: 'card row' }, h('b', null, 'Reinforcements:'), addSel, btn('+ Add', () => dispatch({ type: 'encounter-add', monsterId: addSel.value }))),
  ];
}

function combatantRow(tid, i, isNow) {
  const t = describeTarget(state, idx, tid);
  if (!t) return null;
  const isMonster = t.kind === 'monster';
  const mDef = isMonster ? idx.monsters.get(t.monsterId) : null;
  const cDef = !isMonster ? idx.crawlers.get(t.crawlerId) : null;
  const live = isMonster ? state.encounter.monsters[tid] : state.crawlers[t.crawlerId];
  const amount = h('input', { type: 'number', min: '0', value: String(ui.amount[tid] ?? ''), placeholder: '#', 'aria-label': `Amount for ${t.name}`, onchange: (e) => { ui.amount[tid] = e.target.value; } });
  const hpAdj = (sign) => { const n = Math.abs(Number(amount.value) || 1); ui.amount[tid] = ''; dispatch({ type: 'hp', targetId: tid, delta: sign * n }); };
  let attackCtl = null;
  if (isMonster && mDef?.attacks?.length) {
    const targets = presentCrawlers();
    const sel = h('select', { 'aria-label': `${t.name} attacks`, onchange: (e) => { ui.monsterTarget[tid] = e.target.value; } }, targets.map((c) => h('option', { value: crawlerTarget(c.id), selected: ui.monsterTarget[tid] === crawlerTarget(c.id) }, c.name)));
    attackCtl = h('div', { class: 'row small' }, h('span', { class: 'muted' }, 'Attack'), sel, mDef.attacks.map((a, ai) => btn(`⚔️ ${a.name}`, () => dispatch({ type: 'monster-attack', attackerId: tid, attack: ai, targetId: sel.value }), { title: `${modText(a.toHit)} to hit, ${a.damage}${a.effects ? ` · ${a.effects}` : ''}` })));
  }
  const statLine = isMonster
    ? `Evade ${t.evade} · DR ${t.dr}${mDef?.attacks?.length ? ` · ${mDef.attacks.map((a) => `${a.name} ${modText(a.toHit)}/${a.damage}`).join(', ')}` : ''}`
    : `Evade ${t.evade} · DR ${t.dr} · ${state.crawlers[t.crawlerId].claimedBy ? '📱 on phone' : 'no phone'}`;
  return h('div', { class: `combatant${isNow ? ' now' : ''}${t.down ? ' down' : ''}` },
    h('div', { class: 'order' }, btn('▲', () => dispatch({ type: 'order-move', targetId: tid, dir: -1 }), { 'aria-label': `Move ${t.name} earlier` }), btn('▼', () => dispatch({ type: 'order-move', targetId: tid, dir: 1 }), { 'aria-label': `Move ${t.name} later` })),
    portrait(base, isMonster ? mDef?.portrait : cDef?.portrait, t.name),
    h('div', { style: { minWidth: '0' } },
      h('div', { class: 'row' }, h('span', { class: 'name' }, `${isNow ? '▶ ' : ''}${t.name}`), healthBar(t.hp / t.maxHp, 10, `${t.name} health`), t.down ? h('span', { class: 'pill hot' }, 'DOWN') : null),
      h('div', { class: 'stats' }, statLine),
      mDef?.gmNotes ? h('div', { class: 'stats' }, `📝 ${mDef.gmNotes}`) : null,
      effectsRow(tid, live),
      attackCtl,
    ),
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
      h('div', { class: 'hp-ctl' }, btn('−', () => hpAdj(-1), { 'aria-label': `Hurt ${t.name}` }), amount, btn('+', () => hpAdj(1), { 'aria-label': `Heal ${t.name}` }), h('span', { class: 'hp-num' }, `${t.hp}/${t.maxHp}`)),
      isNow ? null : btn('Turn', () => dispatch({ type: 'turn-set', targetId: tid }), { title: 'Make it their turn' }),
      mDef?.boss ? btn('👑 Intro', () => dispatch({ type: 'boss-intro', monsterId: mDef.id })) : null,
      isMonster ? btn('✕', () => dispatch({ type: 'encounter-remove', targetId: tid }), { 'aria-label': `Remove ${t.name}`, class: 'ghost' }) : null,
    ),
  );
}

function effectsRow(tid, live) {
  const pills = [];
  for (const kind of ['buff', 'debuff']) {
    (live[`${kind}s`] || []).forEach((text, i) => pills.push(h('span', { class: `pill tag-${kind}` }, `${kind === 'buff' ? '▲' : '▼'} ${text}`, btn('×', () => dispatch({ type: 'effect-remove', targetId: tid, kind, index: i }), { 'aria-label': `Remove ${text}` }))));
  }
  return h('div', { class: 'effects' }, pills, btn('+ effect', () => askEffect(tid), { class: 'ghost small' }));
}

function askEffect(tid) {
  const input = h('input', { type: 'text', placeholder: 'e.g. Blinded (1 round)', 'aria-label': 'Effect' });
  openDialog('Add a buff or debuff', [
    input,
    h('div', { class: 'row', style: { marginTop: '10px' } },
      btn('▲ Buff', () => { dispatch({ type: 'effect-add', targetId: tid, kind: 'buff', text: input.value }); dialogEl.close(); }),
      btn('▼ Debuff', () => { dispatch({ type: 'effect-add', targetId: tid, kind: 'debuff', text: input.value }); dialogEl.close(); }),
      btn('Cancel', () => dialogEl.close(), { class: 'ghost' }),
    ),
  ]);
  setTimeout(() => input.focus(), 30);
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
    const itemSel = h('select', { 'aria-label': `Give ${def.name} an item`, onchange: (e) => { ui.giveItem[def.id] = e.target.value; } }, (pack.items || []).map((it) => h('option', { value: it.id, selected: ui.giveItem[def.id] === it.id }, it.name)));
    const rollLabel = h('input', { type: 'text', placeholder: 'What for?', 'aria-label': 'Roll label', style: { flex: '1' } });
    const rollExpr = h('input', { type: 'text', value: '1d20', 'aria-label': 'Dice', style: { width: '90px' } });
    const request = (label, expr) => dispatch({ type: 'request-roll', crawlerId: def.id, label: label || 'Roll', expr });
    return h('div', { class: `card crawler-card${c.absent ? ' absent' : ''}` },
      h('header', null,
        portrait(base, def.portrait, def.name),
        h('div', { style: { flex: '1', minWidth: '0' } }, h('b', null, def.name), h('div', { class: 'muted small' }, [def.race, def.class, `Lvl ${def.level ?? 1}`].filter(Boolean).join(' · '))),
        c.claimedBy ? h('span', { class: 'pill ok' }, '📱 joined') : h('span', { class: 'pill' }, 'no phone'),
      ),
      h('div', { class: 'row' },
        healthBar(c.hp / def.health.max, def.health.boxes ?? 10, `${def.name} health`),
        h('span', { class: 'hp-ctl' }, btn('−', () => dispatch({ type: 'hp', targetId: tid, delta: -1 }), { 'aria-label': `Hurt ${def.name} 1` }), h('span', { class: 'hp-num' }, `${c.hp}/${def.health.max}`), btn('+', () => dispatch({ type: 'hp', targetId: tid, delta: 1 }), { 'aria-label': `Heal ${def.name} 1` })),
      ),
      def.mana?.max ? h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Mana'), manaPips(c.mana, def.mana.max), btn('−', () => dispatch({ type: 'mana', crawlerId: def.id, delta: -1 }), { 'aria-label': 'Spend mana' }), btn('+', () => dispatch({ type: 'mana', crawlerId: def.id, delta: 1 }), { 'aria-label': 'Restore mana' })) : null,
      h('div', { class: 'small muted' }, STAT_KEYS.map((k) => `${k.toUpperCase()} ${def.stats?.[k]?.enhanced ?? '?'} (${modText(def.stats?.[k]?.mod ?? 0)})`).join(' · '), ` · Evade ${def.evade ?? 0} · DR ${def.armor ?? 0}`),
      effectsRow(tid, c),
      h('details', null, h('summary', null, `Inventory (${c.inventory.length})${c.pendingLoot.length ? ` · ${c.pendingLoot.length} unopened box` : ''}`),
        c.inventory.map((s) => {
          const it = idx.items.get(s.itemId);
          return h('div', { class: 'row small' }, h('span', null, `${it?.icon || '•'} ${it?.name || s.itemId} ×${s.qty}${s.equipped ? ' (equipped)' : ''}`), h('span', { class: 'spacer' }), btn('−1', () => dispatch({ type: 'remove-item', crawlerId: def.id, itemId: s.itemId }), { class: 'ghost', 'aria-label': `Take one ${it?.name}` }));
        }),
        c.pendingLoot.map((p) => h('div', { class: 'row small' }, `🎁 ${idx.lootBoxes.get(p.lootBoxId)?.name} (unopened)`, btn('Open for them', () => dispatch({ type: 'open-loot', crawlerId: def.id, pendingId: p.id }), { class: 'ghost' }))),
        h('div', { class: 'row', style: { marginTop: '6px' } }, itemSel, btn('Give', () => dispatch({ type: 'give-item', crawlerId: def.id, itemId: itemSel.value }))),
      ),
      h('details', null, h('summary', null, 'Ask for a roll'),
        h('div', { class: 'row small', style: { margin: '6px 0' } }, STAT_KEYS.map((k) => btn(`${k.toUpperCase()} ${modText(def.stats?.[k]?.mod ?? 0)}`, () => request(`${STAT_NAMES[k]} check`, `1d20${modText(def.stats?.[k]?.mod ?? 0)}`), { title: `d20 + ${STAT_NAMES[k]} modifier` }))),
        h('div', { class: 'row' }, rollLabel, rollExpr, btn('Ask', () => request(rollLabel.value.trim(), rollExpr.value.trim()))),
      ),
      h('div', { class: 'row' },
        btn(c.absent ? '🙋 Back in' : '💤 Sitting out', () => dispatch({ type: 'absent', crawlerId: def.id, absent: !c.absent }), { title: 'Hide from the TV and skip in fights' }),
        c.claimedBy ? btn('Release phone', () => dispatch({ type: 'release', crawlerId: def.id }), { class: 'ghost' }) : null,
        h('span', { class: 'muted small' }, `🏆 ${c.achievements.length}`),
      ),
    );
  }));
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
  return [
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

// ---------------- Setup
function setupTab() {
  const out = [];
  if (MODE === 'party' && info) {
    out.push(h('section', { class: 'card' },
      h('h3', null, '📶 Party mode'),
      h('div', { class: 'row', style: { alignItems: 'flex-start' } },
        h('div', { class: 'qr-small' }, qrSvg(info.joinUrl)),
        h('div', null,
          h('p', null, 'Phones and the table tablet join at:'),
          h('p', null, h('b', null, info.joinUrl)),
          h('p', { class: 'muted small' }, 'Everyone must be on the same Wi-Fi as this Mac. The TV shows this QR code in Lobby mode.'),
          h('p', null, h('a', { href: 'tv.html', target: '_blank' }, 'Open the TV screen ↗'), ' · ', h('a', { href: 'table.html', target: '_blank' }, 'Table ↗')),
        ),
      ),
    ));
  } else {
    out.push(h('section', { class: 'card' },
      h('h3', null, '🧪 Demo mode'),
      h('p', null, 'Everything runs inside this browser. Open the other screens as tabs or windows:'),
      h('p', { class: 'row' }, h('a', { href: 'tv.html', target: '_blank' }, '📺 TV ↗'), h('a', { href: 'table.html', target: '_blank' }, '👹 Table ↗'), h('a', { href: 'play.html', target: '_blank' }, '📱 Player ↗ (open one per crawler)')),
      h('p', { class: 'muted small' }, 'For a real game night, run "node crawl/server.mjs" on the Mac (see crawl/README.md).'),
    ));
  }
  out.push(h('section', { class: 'card' },
    h('h3', null, '📦 Content'),
    h('p', null, h('b', null, pack?.title || 'No pack'), ' ', h('span', { class: `pill ${packSource === 'private' ? 'ok' : ''}` }, packSource === 'private' ? 'private folder' : 'demo')),
    pack ? h('p', { class: 'muted small' }, ['crawlers', 'scenes', 'monsters', 'npcs', 'items', 'achievements', 'lootBoxes'].map((k) => `${(pack[k] || []).length} ${k}`).join(' · ')) : null,
    MODE === 'party' && info && !info.content?.found ? h('p', { class: 'muted small' }, `No pack.json found in ${info.content?.folder || 'the content folder'}.`) : null,
    packProblems.errors.length ? [h('p', null, h('b', null, 'Problems (fix these):')), h('ul', { class: 'problems' }, packProblems.errors.map((e) => h('li', null, e)))] : null,
    packProblems.warnings.length ? [h('p', null, h('b', null, 'To check:')), h('ul', { class: 'problems warn' }, packProblems.warnings.map((e) => h('li', null, e)))] : null,
    pack?.rules?.notes ? h('p', { class: 'muted small' }, `Rules notes: ${pack.rules.notes}`) : null,
  ));
  if (state) {
    const file = h('input', { type: 'file', accept: 'application/json', 'aria-label': 'Load a saved game', onchange: async (e) => {
      try {
        const s = JSON.parse(await e.target.files[0].text());
        if (s?.v !== 1 || s.packId !== pack.id) throw new Error('that save is for a different adventure');
        state = s;
        save();
        broadcastView();
        renderAll();
        toast('Game loaded');
      } catch (err) { toast(`Couldn't load: ${err.message}`); }
    } });
    out.push(h('section', { class: 'card' },
      h('h3', null, '💾 This game'),
      h('p', { class: 'muted small' }, 'The game saves itself in this browser after every change. Download a copy before the party ends if you want to continue another night.'),
      h('div', { class: 'row' },
        btn('⬇️ Download save', () => {
          const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' })), download: `crawl-save-${pack.id}-${new Date().toISOString().slice(0, 10)}.json` });
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }),
        file,
        btn('🔄 Reset game', () => { if (confirm('Start over? Health, loot, achievements and phones all reset.')) { state = createGame(pack); save(); broadcastView(); renderAll(); } }, { class: 'danger' }),
      ),
    ));
  }
  return out;
}

// ---------------- Live panel (right)
function renderLive() {
  if (!state) { fill(liveEl); return; }
  const enc = state.encounter;
  const turn = enc ? describeTarget(state, idx, currentTurnId(state)) : null;
  const gmRolls = state.rolls.filter((r) => r.status === 'waiting' && !r.crawlerId);
  const playerRolls = state.rolls.filter((r) => r.status === 'waiting' && r.crawlerId);
  const decisions = state.rolls.filter((r) => r.status === 'done' && !r.decided);

  for (const id of rollPads.keys()) if (!gmRolls.some((r) => r.id === id)) { rollPads.get(id).destroy(); rollPads.delete(id); }

  fill(liveEl,
    enc ? h('div', { class: 'live-item attn' },
      h('div', { class: 'row' }, h('span', { class: 'muted' }, `Round ${enc.round} · up now`), h('span', { class: 'spacer' }), btn('Next ▶', () => dispatch({ type: 'turn-next' }), { class: 'primary' })),
      h('div', { class: 'big' }, turn?.name ?? '…'),
    ) : null,

    decisions.length ? h('section', { class: 'live-section' }, h('h3', null, '🎯 Decide'), decisions.map(decisionCard)) : null,

    gmRolls.length ? h('section', { class: 'live-section' }, h('h3', null, '🎲 Your rolls'), gmRolls.map((r) => {
      if (!rollPads.has(r.id)) {
        rollPads.set(r.id, createRollPad({ label: r.label, expr: r.expr, who: r.rollerName || 'GM', compact: true, onSend: (values, physical) => (dispatch({ type: 'roll-result', rollId: r.id, values, physical }) ? Promise.resolve() : Promise.reject(new Error('refused'))) }));
      }
      return h('div', { class: 'live-item' }, rollPads.get(r.id).el, btn('Cancel roll', () => dispatch({ type: 'cancel-roll', rollId: r.id }), { class: 'ghost small' }));
    })) : null,

    playerRolls.length ? h('section', { class: 'live-section' }, h('h3', null, '⏳ Waiting on players'), playerRolls.map((r) => h('div', { class: 'live-item' },
      h('div', null, h('b', null, crawlerName(r.crawlerId)), ` · ${r.label}`),
      h('div', { class: 'row' }, h('span', { class: 'pill' }, prettyDice(r.expr)), h('span', { class: 'spacer' }),
        btn('🎲 Roll for them', () => dispatch({ type: 'roll-result', rollId: r.id, values: rollDice(parseDice(r.expr)).faces.map((f) => f.value), physical: false }), { class: 'ghost' }),
        btn('Cancel', () => dispatch({ type: 'cancel-roll', rollId: r.id }), { class: 'ghost' })),
    ))) : null,

    h('section', { class: 'live-section' }, h('h3', null, '📥 Player actions'),
      state.queue.length ? state.queue.map(queueCard) : h('p', { class: 'muted small' }, 'When players send an action from their phones, it shows up here.')),

    h('section', { class: 'live-section' }, h('h3', null, '📜 Log'), h('div', { class: 'log' }, [...state.log].reverse().slice(0, 30).map((l) => h('div', null, l.text)))),
  );
}

function decisionCard(r) {
  const res = r.result;
  const who = r.crawlerId ? crawlerName(r.crawlerId) : r.rollerName || 'GM';
  const target = describeTarget(state, idx, r.targetId);
  const head = h('div', null, h('b', null, who), ` · ${r.label}`, res.physical ? ' ✋' : ' 🎲');
  const total = h('div', { class: 'row' }, h('span', { class: 'big' }, String(res.total)), h('span', { class: 'muted' }, `${res.faces.map((f) => f.value).join('+')}${res.mod ? modText(res.mod) : ''}`), res.natural === 'max' ? h('span', { class: 'pill hot' }, 'NAT 20') : res.natural === 'min' ? h('span', { class: 'pill' }, 'NAT 1') : null);
  if (r.purpose === 'to-hit') {
    return h('div', { class: 'live-item attn' }, head, total,
      target ? h('div', { class: 'muted small' }, `${target.name}: Evade ${target.evade} · DR ${target.dr} · ${target.hp}/${target.maxHp} HP`) : null,
      h('div', { class: 'row' }, btn('💥 Hit', () => dispatch({ type: 'decide-hit', rollId: r.id, hit: true }), { class: 'primary' }), btn('💨 Miss', () => dispatch({ type: 'decide-hit', rollId: r.id, hit: false }))));
  }
  if (r.purpose === 'damage') {
    const suggested = damageSuggestion(state, idx, r);
    const amt = h('input', { type: 'number', min: '0', value: String(suggested), style: { width: '70px' }, 'aria-label': 'Damage to apply' });
    return h('div', { class: 'live-item attn' }, head, total,
      h('div', { class: 'muted small' }, idx.rules.subtractDR && target ? `${res.total} − DR ${target.dr} = ${suggested}` : ''),
      h('div', { class: 'row' }, amt, btn(`Apply to ${target?.name ?? 'target'}`, () => dispatch({ type: 'apply-damage', rollId: r.id, amount: amt.value }), { class: 'primary' }), btn('Skip', () => dispatch({ type: 'dismiss-roll', rollId: r.id }), { class: 'ghost' })));
  }
  return h('div', { class: 'live-item attn' }, head, total, h('div', { class: 'row' }, btn('OK', () => dispatch({ type: 'dismiss-roll', rollId: r.id }))));
}

function queueCard(q) {
  const a = q.action;
  let buttons;
  if (q.status === 'rolling') buttons = [h('span', { class: 'muted small' }, 'rolling…'), btn('Cancel', () => dispatch({ type: 'finish-queue', queueId: q.id, note: 'cancelled' }), { class: 'ghost' })];
  else if (a.kind === 'attack') buttons = [btn('🎲 Roll to hit', () => dispatch({ type: 'resolve-queue', queueId: q.id }), { class: 'primary' }), btn('Skip', () => dispatch({ type: 'finish-queue', queueId: q.id, note: 'skipped' }), { class: 'ghost' })];
  else if (a.kind === 'item') buttons = [btn('Used (−1)', () => dispatch({ type: 'finish-queue', queueId: q.id, consume: true }), { class: 'primary' }), btn('Done', () => dispatch({ type: 'finish-queue', queueId: q.id })), btn('Ask a roll', () => askRollFor(q.crawlerId, q.summary), { class: 'ghost' })];
  else buttons = [btn('Done', () => dispatch({ type: 'finish-queue', queueId: q.id }), { class: 'primary' }), btn('Ask a roll', () => askRollFor(q.crawlerId, q.summary), { class: 'ghost' })];
  return h('div', { class: `live-item${q.status === 'pending' ? ' attn' : ''}` }, h('div', null, h('b', null, crawlerName(q.crawlerId)), ` · ${a.kind === 'attack' ? '⚔️' : a.kind === 'item' ? '🧪' : '💬'} ${q.summary}`), h('div', { class: 'row' }, buttons));
}

function askRollFor(crawlerId, label) {
  const def = idx.crawlers.get(crawlerId);
  const lbl = h('input', { type: 'text', value: label, 'aria-label': 'What the roll is for' });
  const expr = h('input', { type: 'text', value: '1d20', 'aria-label': 'Dice' });
  openDialog(`Ask ${def.name} to roll`, [
    h('div', { class: 'form-grid' }, h('label', null, 'For', lbl), h('label', null, 'Dice (e.g. 1d20+3, 2d6)', expr)),
    h('div', { class: 'row small', style: { margin: '8px 0' } }, STAT_KEYS.map((k) => btn(`${k.toUpperCase()} ${modText(def.stats?.[k]?.mod ?? 0)}`, () => { expr.value = `1d20${modText(def.stats?.[k]?.mod ?? 0)}`; }))),
    h('div', { class: 'row' }, btn('Ask', () => { if (dispatch({ type: 'request-roll', crawlerId, label: lbl.value, expr: expr.value })) dialogEl.close(); }, { class: 'primary' }), btn('Cancel', () => dialogEl.close(), { class: 'ghost' })),
  ]);
}

// ------------------------------------------------------------------ wiring
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; renderTop(); renderPane(); }));
document.querySelectorAll('[data-tv]').forEach((b) => b.addEventListener('click', () => dispatch({ type: 'tv', mode: b.dataset.tv })));
document.querySelectorAll('[data-table]').forEach((b) => b.addEventListener('click', () => {
  const mode = b.dataset.table;
  if (mode === 'npc') {
    const npcId = state.table.npcId || idx.scenes.get(state.sceneId)?.npcs?.[0] || pack.npcs?.[0]?.id;
    if (!npcId) { toast('No NPC to show. Pick one from the Scene tab'); return; }
    dispatch({ type: 'table', mode, npcId, line: state.table.line });
  } else dispatch({ type: 'table', mode });
}));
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
  getItems: () => Array.from(document.querySelectorAll('.gm-top button, .gm-nav button, #pane button, #live button')),
  getInitialItem: (items) => items.find((el) => el.closest('.gm-nav')) || items[0] || null,
  isActive: () => !dialogEl.open,
});

loadPack().catch((e) => {
  packProblems.errors.push(`Couldn't start: ${e.message}`);
  ui.tab = 'setup';
  renderPane();
});
