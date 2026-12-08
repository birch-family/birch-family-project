// Player phone: pick a crawler, then it's their HUD. Act on your turn, roll (on screen or with
// real dice, chosen each time), manage gear, open loot boxes, see achievements.

import { connect, deviceId } from './net.js';
import { STAT_NAMES } from './pack.js';
import { h, btn, fill, portrait, healthBar, manaPips, scheduler, modText } from './ui.js';
import { createRollPad, prettyDice } from './rollpad.js';
import { unlock, play } from './sound.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';

const $ = (id) => document.getElementById(id);
const mainEl = $('main');
const topEl = $('top');
const tabsEl = $('tabs');
const me = deviceId();

let view = null;
let online = false;
let tab = 'turn';
let builder = { kind: null, attack: null, itemId: null, targetId: null, text: '' };
let seenAch = Number(localStorage.getItem('crawl-seen-ach') || 0);
let rollSheet = null; // { id, pad, el, sent }
let pendingMain = false;

const net = connect({
  role: 'player',
  onMessage(msg) {
    if (msg.type === 'view') { view = msg.view; render(); }
    else if (msg.type === 'fx') msg.fx.forEach(onFx);
    else if (msg.type === 'refused' && msg.to === me) toast(msg.error);
  },
  onStatus(s) { online = s === 'online'; render(); },
});

const send = (action) => net.send({ type: 'intent', by: me, action }).catch((e) => { toast(`Not sent: ${e.message}`); throw e; });
const mine = () => view?.crawlers.find((c) => c.claimedBy === me) || null;

// ------------------------------------------------------------------ effects aimed at me
function onFx(f) {
  const c = mine();
  if (!c) return;
  if (f.kind === 'achievement' && f.crawlerIds.includes(c.id)) { pop('★ New achievement!', f.title, f.text + (f.reward ? ` · Reward: ${f.reward}` : '')); play('achievement'); buzz([80, 60, 160]); }
  else if (f.kind === 'loot-given' && f.crawlerId === c.id) { pop('🎁 Loot box!', f.box, 'Open it from your Gear tab.'); play('loot'); buzz([60, 40, 60]); }
  else if (f.kind === 'loot-open' && f.crawlerId === c.id) { pop(`🎁 ${f.box}`, f.items.map((x) => `${x.qty > 1 ? `${x.qty}× ` : ''}${x.name}`).join(', ') || 'Empty!', 'Added to your Gear.'); play('reveal'); }
  else if ((f.kind === 'damage' || f.kind === 'down') && f.targetId === `c:${c.id}`) { pop(f.kind === 'down' ? '☠ You are down!' : `💥 −${f.amount}`, f.kind === 'down' ? 'Hope someone has a potion.' : 'Ouch.', '', true); document.body.classList.remove('flash-hurt'); void document.body.offsetWidth; document.body.classList.add('flash-hurt'); play('hit'); buzz([200]); }
  else if (f.kind === 'turn' && f.targetId === `c:${c.id}`) { pop('Your turn!', `Round ${f.round}`, 'Pick what you do.'); play('turn'); buzz([100, 50, 100]); }
  else if (f.kind === 'roll-request' && f.crawlerId === c.id) { play('ping'); buzz([60]); }
}
const buzz = (p) => { try { navigator.vibrate?.(p); } catch { /* iPhone has no vibrate */ } };

let popTimer = null;
function pop(kicker, title, text, hurt = false) {
  document.querySelector('.phone-pop')?.remove();
  const el = h('div', { class: `phone-pop${hurt ? ' hurt' : ''}`, role: 'alert', onclick: () => el.remove() }, h('div', { class: 'small' }, kicker), h('h3', null, title), text ? h('p', null, text) : null);
  document.body.append(el);
  clearTimeout(popTimer);
  popTimer = setTimeout(() => el.remove(), 5000);
}
function toast(text) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast', role: 'status' }, text);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

// ------------------------------------------------------------------ rendering
const render = scheduler(renderAll);

function renderAll() {
  $('dot').classList.toggle('online', online);
  const c = mine();
  renderTop(c);
  tabsEl.hidden = !c;
  if (c) renderTabs(c);
  renderRollSheet(c);
  const a = document.activeElement;
  if (a && mainEl.contains(a) && a.matches('textarea, input')) { pendingMain = true; return; }
  if (!view) { fill(mainEl, h('div', { class: 'empty' }, h('p', null, online ? 'Waiting for the Game Master to open the console…' : 'Connecting…'), btn('↻ Try again', () => location.reload()))); return; }
  if (!c) { fill(mainEl, pickScreen()); return; }
  const screens = { turn: turnTab, sheet: sheetTab, gear: gearTab, feed: feedTab };
  fill(mainEl, screens[tab](c));
}
mainEl.addEventListener('focusout', () => setTimeout(() => { if (pendingMain) { pendingMain = false; renderAll(); } }, 0));

function renderTop(c) {
  if (!c) {
    fill(topEl, h('span', { class: `status-dot${online ? ' online' : ''}`, id: 'dot' }), h('div', { class: 'who' }, h('b', null, view?.packTitle || 'Crawl Night'), h('span', { class: 'muted small' }, online ? 'Pick your crawler' : 'Connecting…')));
    return;
  }
  fill(topEl,
    portrait(view.assetBase, c.portrait, c.name),
    h('div', { class: 'who' }, h('b', null, c.name), h('div', { class: 'row' }, healthBar(c.maxHp ? c.hp / c.maxHp : 0, c.boxes, 'Your health'), h('span', { class: 'small' }, `${c.hp}/${c.maxHp}`), manaPips(c.mana, c.maxMana))),
    h('span', { class: `status-dot${online ? ' online' : ''}`, id: 'dot', title: online ? 'Connected' : 'Reconnecting' }),
  );
}

function renderTabs(c) {
  const myTurn = view.encounter?.turnId === `c:${c.id}`;
  const badges = { turn: myTurn, gear: c.pendingLoot.length > 0, feed: c.achievements.length > seenAch };
  tabsEl.querySelectorAll('button').forEach((b) => {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    b.querySelector('.badge-dot')?.remove();
    if (badges[b.dataset.tab]) b.append(h('i', { class: 'badge-dot', 'aria-label': 'new' }));
  });
}

// ---------------- pick a crawler
function pickScreen() {
  return [
    h('h2', { class: 'display', style: { fontSize: '2rem' } }, 'Who are you playing?'),
    h('div', { class: 'pick-list' }, view.crawlers.map((c) => btn([
      portrait(view.assetBase, c.portrait, c.name),
      h('span', { style: { flex: '1', minWidth: '0' } }, h('b', null, c.name), h('div', { class: 'muted small' }, [c.race, c.pronouns].filter(Boolean).join(' · ')), c.blurb ? h('div', { class: 'small' }, c.blurb) : null),
      c.claimed ? h('span', { class: 'pill' }, 'taken') : h('span', { class: 'pill ok' }, 'free'),
    ], () => {
      unlock();
      if (c.claimed && !confirm(`${c.name} is already on someone's phone. Take over?`)) return;
      send({ type: 'claim', crawlerId: c.id }).catch(() => {});
    }, { class: `card pick${c.claimed ? ' taken' : ''}` }))),
  ];
}

// ---------------- turn
function turnTab(c) {
  const enc = view.encounter;
  const out = [];
  if (enc) {
    const myTurn = enc.turnId === `c:${c.id}`;
    const up = enc.order.find((o) => o.id === enc.turnId);
    out.push(myTurn
      ? h('div', { class: 'turn-banner' }, h('h2', null, 'Your turn!'), h('div', null, `${enc.label} · Round ${enc.round}`))
      : h('div', { class: 'card' }, h('b', null, `${enc.label} · Round ${enc.round}`), h('div', { class: 'muted' }, `Up now: ${up?.name ?? '…'}`)));
  }
  if (c.down) out.push(h('div', { class: 'card' }, h('b', null, '☠ You are down.'), h('p', { class: 'muted' }, 'You can still tell the GM what you try.')));

  const queued = view.queue.find((q) => q.crawlerId === c.id);
  if (queued) {
    out.push(h('div', { class: 'card waiting' },
      h('div', { class: 'muted small' }, queued.status === 'rolling' ? 'The GM is resolving it…' : 'Sent to the GM'),
      h('h3', { class: 'display', style: { fontSize: '1.5rem' } }, queued.summary),
      queued.status === 'pending' ? btn('Take it back', () => send({ type: 'cancel-submit', crawlerId: c.id }).catch(() => {}), { class: 'ghost' }) : null));
    return out;
  }

  out.push(h('h2', { class: 'display', style: { fontSize: '1.8rem' } }, 'What do you do?'));
  const foes = enc ? enc.monsters.filter((m) => !m.down) : [];
  out.push(h('div', { class: 'big-choice' },
    btn([h('span', { 'aria-hidden': 'true' }, '⚔️'), 'Attack'], () => { builder = { ...builder, kind: 'attack', attack: null, targetId: null }; render(); }, { class: builder.kind === 'attack' ? 'on' : '', disabled: !foes.length || !c.attacks.length, title: foes.length ? '' : 'Nothing to attack right now' }),
    btn([h('span', { 'aria-hidden': 'true' }, '🧪'), 'Use item'], () => { builder = { ...builder, kind: 'item', itemId: null, targetId: null }; render(); }, { class: builder.kind === 'item' ? 'on' : '', disabled: !c.inventory.length }),
    btn([h('span', { 'aria-hidden': 'true' }, '💬'), 'Other'], () => { builder = { ...builder, kind: 'other' }; render(); }, { class: builder.kind === 'other' ? 'on' : '' }),
  ));
  if (!foes.length && builder.kind === 'attack') builder.kind = null;

  if (builder.kind === 'attack') {
    out.push(h('div', { class: 'opt-list' }, h('b', null, '1. With what?'), c.attacks.map((a) => btn([h('span', { style: { flex: '1' } }, h('b', null, a.name), h('div', { class: 'muted small' }, `To hit ${prettyDice(a.toHit)} · Damage ${prettyDice(a.damage)}`))], () => { builder.attack = a.index; render(); }, { class: `opt${builder.attack === a.index ? ' chosen' : ''}`, 'aria-pressed': String(builder.attack === a.index) }))));
    if (builder.attack !== null) {
      out.push(h('div', { class: 'opt-list' }, h('b', null, '2. At who?'), foes.map((m) => btn([portrait(view.assetBase, m.portrait, m.name), h('span', { style: { flex: '1' } }, h('b', null, m.name), h('div', null, healthBar(m.hpPct, 10, `${m.name} health`)))], () => { builder.targetId = m.id; render(); }, { class: `opt${builder.targetId === m.id ? ' chosen' : ''}`, 'aria-pressed': String(builder.targetId === m.id) }))));
    }
    out.push(sendBtn(builder.attack !== null && builder.targetId, () => ({ kind: 'attack', attack: builder.attack, targetId: builder.targetId })));
  } else if (builder.kind === 'item') {
    const items = [...c.inventory].sort((a, b) => Number(b.usable) - Number(a.usable));
    out.push(h('div', { class: 'opt-list' }, h('b', null, '1. Which item?'), items.map((it) => btn([h('span', { class: 'ico', style: { fontSize: '1.5rem' }, 'aria-hidden': 'true' }, it.icon || '•'), h('span', { style: { flex: '1' } }, h('b', null, `${it.name}${it.qty > 1 ? ` ×${it.qty}` : ''}`), h('div', { class: 'muted small' }, it.text))], () => { builder.itemId = it.itemId; render(); }, { class: `opt${builder.itemId === it.itemId ? ' chosen' : ''}`, 'aria-pressed': String(builder.itemId === it.itemId) }))));
    if (builder.itemId) {
      const allies = view.crawlers.filter((x) => !x.absent).map((x) => ({ id: `c:${x.id}`, name: x.id === c.id ? `${x.name} (me)` : x.name, portrait: x.portrait }));
      const targets = [{ id: null, name: 'No one in particular' }, ...allies, ...foes.map((m) => ({ id: m.id, name: m.name, portrait: m.portrait }))];
      out.push(h('div', { class: 'opt-list' }, h('b', null, '2. On who?'), targets.map((t) => btn([t.id ? portrait(view.assetBase, t.portrait, t.name) : null, h('b', null, t.name)], () => { builder.targetId = t.id; render(); }, { class: `opt${builder.targetId === t.id ? ' chosen' : ''}`, 'aria-pressed': String(builder.targetId === t.id) }))));
    }
    out.push(sendBtn(!!builder.itemId, () => ({ kind: 'item', itemId: builder.itemId, targetId: builder.targetId || undefined })));
  } else if (builder.kind === 'other') {
    const ta = h('textarea', { placeholder: 'I sneak behind the counter and grab the cash register…', 'aria-label': 'What you do', maxlength: '280', oninput: (e) => { builder.text = e.target.value; } }, builder.text);
    out.push(ta, sendBtn(true, () => ({ kind: 'other', text: ta.value })));
  }
  return out;
}

function sendBtn(ready, make) {
  return btn('Send to GM ➜', () => {
    const action = make();
    send({ type: 'submit', crawlerId: mine().id, action }).then(() => { builder = { kind: null, attack: null, itemId: null, targetId: null, text: '' }; play('ping'); }, () => {});
  }, { class: 'primary', disabled: !ready, style: { minHeight: '56px', fontSize: '1.2rem' } });
}

// ---------------- sheet
function sheetTab(c) {
  return [
    h('div', { class: 'card' },
      h('div', { class: 'row' }, portrait(view.assetBase, c.portrait, c.name, 'portrait'), h('div', null, h('h2', null, c.name), h('div', { class: 'muted small' }, [c.race, c.pronouns, c.class].filter(Boolean).join(' · ')))),
      h('div', { class: 'muted small', style: { marginTop: '6px' } }, `Level ${c.level} · Floor ${c.floor}${c.crawlerNumber ? ` · Crawler #${c.crawlerNumber}` : ''}`),
      c.blurb ? h('p', null, c.blurb) : null,
    ),
    h('div', { class: 'stat-grid' }, c.stats.map((s) => h('div', { class: 'stat', title: STAT_NAMES[s.key] },
      h('div', { class: 'k' }, s.key.toUpperCase()), h('div', { class: 'v' }, String(s.enhanced ?? '?')), h('div', { class: 'm' }, modText(s.mod ?? 0)),
      s.unenhanced !== undefined && s.unenhanced !== s.enhanced ? h('div', { class: 'k' }, `base ${s.unenhanced}`) : null))),
    h('div', { class: 'kv' },
      kv('Evade', `d20 ${modText(c.evade)}`), kv('Armor (DR)', c.armor), kv('Mana', `${c.mana}/${c.maxMana}`),
      kv('Move', c.move), kv('Step', c.step), kv('AI Favor', c.aiFavor), kv('Size', c.size)),
    h('div', { class: 'card' }, h('h3', { class: 'display' }, 'Attacks'),
      c.attacks.map((a) => h('div', { class: 'attack-row' }, h('div', null, h('b', null, a.name), a.effects ? h('div', { class: 'muted small' }, a.effects) : null), h('div', { style: { textAlign: 'right' } }, h('div', null, `Hit ${prettyDice(a.toHit)}`), h('div', { class: 'muted small' }, `Dmg ${prettyDice(a.damage)}`))))),
    c.buffs.length || c.debuffs.length ? h('div', { class: 'card' }, h('h3', { class: 'display' }, 'Effects'), h('div', { class: 'effects' }, c.buffs.map((b) => h('span', { class: 'pill tag-buff' }, `▲ ${b}`)), c.debuffs.map((b) => h('span', { class: 'pill tag-debuff' }, `▼ ${b}`)))) : null,
    btn('Switch crawler', () => { if (confirm(`Leave ${c.name}? You can pick again.`)) send({ type: 'release', crawlerId: c.id }).catch(() => {}); }, { class: 'ghost' }),
  ];
}
const kv = (k, v) => h('div', null, h('small', null, k), h('b', null, String(v ?? '')));

// ---------------- gear
function gearTab(c) {
  return [
    c.pendingLoot.map((p) => btn([h('span', { class: 'box-ico', 'aria-hidden': 'true' }, '🎁'), h('span', null, h('b', null, p.name), h('div', { class: 'small' }, 'Tap to open! Everyone will see.'))], () => { unlock(); send({ type: 'open-loot', crawlerId: c.id, pendingId: p.id }).catch(() => {}); }, { class: 'loot-pending', style: { '--tier': view.tiers?.[p.tier]?.color } })),
    h('div', { class: 'card' }, h('h3', { class: 'display' }, `Inventory (${c.inventory.length})`),
      c.inventory.length ? c.inventory.map((it) => h('div', { class: 'inv-item' },
        h('span', { class: 'ico', 'aria-hidden': 'true' }, it.icon || '•'),
        h('div', { class: 'body' }, h('b', null, `${it.name}${it.qty > 1 ? ` ×${it.qty}` : ''}`), it.rarity ? h('span', { class: 'pill', style: { marginLeft: '6px' } }, it.rarity) : null, h('div', { class: 'muted small' }, it.text)),
        it.equippable ? btn(it.equipped ? 'Equipped' : 'Equip', () => send({ type: 'equip', crawlerId: c.id, itemId: it.itemId, equipped: !it.equipped }).catch(() => {}), { 'aria-pressed': String(it.equipped), class: 'small' }) : null,
      )) : h('p', { class: 'muted' }, 'Empty. Go loot something.')),
  ];
}

// ---------------- feed
function feedTab(c) {
  if (c.achievements.length > seenAch) { seenAch = c.achievements.length; localStorage.setItem('crawl-seen-ach', String(seenAch)); setTimeout(() => renderTabs(c), 0); }
  return [
    h('div', { class: 'card' }, h('h3', { class: 'display' }, `🏆 Your achievements (${c.achievements.length})`),
      c.achievements.length ? [...c.achievements].reverse().map((a) => h('div', { class: 'feed-item' }, h('b', null, a.title), a.text, a.reward ? h('div', { class: 'small', style: { color: 'var(--ok)' } }, `Reward: ${a.reward}`) : null)) : h('p', { class: 'muted' }, 'None yet. The audience is waiting.')),
    view.feed.length ? h('div', { class: 'card' }, h('h3', { class: 'display' }, '📢 System messages'), [...view.feed].reverse().map((m) => h('div', { class: 'feed-item' }, h('b', null, m.title), m.text))) : null,
  ];
}

// ---------------- roll sheet (pops over everything when the GM needs a roll)
function renderRollSheet(c) {
  const want = c ? view.rolls.find((r) => r.crawlerId === c.id) : null;
  if (rollSheet && (!want || want.id !== rollSheet.id)) {
    if (rollSheet.sent) {
      const done = rollSheet;
      if (!done.closing) { done.closing = true; setTimeout(() => closeRollSheet(done), 2200); }
      return;
    }
    closeRollSheet(rollSheet);
    if (!want) toast('The GM cancelled that roll');
  }
  if (!want || rollSheet) return;
  const entry = { id: want.id, sent: false, closing: false };
  entry.pad = createRollPad({
    label: want.label,
    expr: want.expr,
    onSend: (values, physical) => send({ type: 'roll-result', rollId: want.id, values, physical }).then(() => { entry.sent = true; }),
  });
  entry.el = h('div', { class: 'roll-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Roll the dice' }, h('div', { class: 'inner' }, h('h2', null, 'Roll!'), entry.pad.el));
  document.body.append(entry.el);
  rollSheet = entry;
  buzz([60, 40, 60]);
}
function closeRollSheet(entry) {
  entry.pad.destroy();
  entry.el.remove();
  if (rollSheet === entry) { rollSheet = null; render(); }
}

// ------------------------------------------------------------------ wiring
tabsEl.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; window.scrollTo(0, 0); renderAll(); }));
window.addEventListener('pointerdown', unlock, { once: true });

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll(rollSheet ? '.roll-sheet button' : '#main button, #tabs:not([hidden]) button')),
  getInitialItem: (items) => items[0] || null,
});
