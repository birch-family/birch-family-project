// Player phone: pick a crawler, then it's their HUD. Act on your turn, roll (on screen or with
// real dice, chosen each time), manage gear, open loot boxes, see achievements.

import { connect, deviceId } from './net.js';
import { STAT_NAMES } from './pack.js';
import { h, btn, fill, portrait, healthBar, manaPips, scheduler, modText, keepAwake } from './ui.js';
import { createRollPad, prettyDice, autoRoll, setAutoRoll, preloadDice } from './rollpad.js';
import { unlock, play } from './sound.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { createBoardView, CRAWLER_COLORS } from './boardview.js';
import { showMs, showsInFight, paceSpeed } from './showtime.js';
import { attackRange, rangeText, howToReach } from './range.js';
import { distance, center } from './board.js';
import { startLog, logBug } from './log.js';
import { createTour } from './tour.js';
import { clockText } from './tutorial.js';
import { myStatus, toneOf, stillToAct, names, visiblePois, searchable, roamText } from './status.js';
import { attackLook, skillIcon, STAT_ICON } from './icons.js';
import { healHint } from './advice.js';
import { mergeHeard } from './transcript.js';

startLog('play');
keepAwake(); // the screen stays on while the game is open (awake.js)

const $ = (id) => document.getElementById(id);
const mainEl = $('main');
const topEl = $('top');
const nowEl = $('now');
const tabsEl = $('tabs');
const me = deviceId();

let view = null;
let online = false;
let tab = 'turn';
let builder = { kind: null, attack: null, itemId: null, targetId: null, text: '', roll: '' };
const restUi = { open: false };
let giveItem = null; // the Gear item being handed to someone
let answerEdit = null; // the card whose answer this phone is fixing
let seenAch = Number(localStorage.getItem('crawl-seen-ach') || 0);
// The Chat tab: everything said tonight (transcript.js), kept on this phone for scrolling back.
// sessionStorage: a reload keeps it, tomorrow's game starts clean.
let heard = (() => { try { return JSON.parse(sessionStorage.getItem('crawl-heard') || '[]'); } catch { return []; } })();
let seenSaid = Number(sessionStorage.getItem('crawl-seen-said') || 0); // the newest line's time when Chat was last open
let chatOpened = false; // just switched to Chat: start at the newest line
let rollSheet = null; // { id, pad, el, sent }
let pendingMain = false;
let pressing = false; // a finger is down on the screen: don't redraw under it (the tap would be lost)
let scrollNext = null; // after picking an option: bring the next step (or Send) into view
const answerPick = { id: null, ids: new Set() }; // ticks on the card's question, kept across redraws

const net = connect({
  role: 'player',
  onMessage(msg) {
    if (msg.type === 'view') {
      view = msg.view;
      if (view.encounter || view.rolls.length) preloadDice(); // the 3D dice, fetched before the first roll
      const more = mergeHeard(heard, view.said);
      if (more !== heard) { heard = more; try { sessionStorage.setItem('crawl-heard', JSON.stringify(heard.slice(-150))); } catch { /* full: keep it in memory */ } }
      render();
    }
    else if (msg.type === 'fx') msg.fx.forEach(fxInStep);
    else if (msg.type === 'refused' && msg.to === me) toast(msg.error);
  },
  onStatus(s) { online = s === 'online'; render(); },
});

// The phone tour (tutorial.js): offered when a player joins, and on the ❓ button any time.
const tour = createTour({
  context: () => {
    const c = mine();
    return {
      name: c?.name, hasMap: !!view?.board, actions: view?.actionsPerRound, favor: c?.favor ?? 0,
      autopilot: !!view?.autopilot?.on, rests: view?.rest?.options || [], hoursLeft: view?.clock?.hoursLeft ?? null, dayHours: view?.clock?.dayHours,
    };
  },
  showTab: (t) => { if (t === 'map' && !view?.board) return; tab = t; window.scrollTo(0, 0); renderAll(); },
});

const send = (action) => net.send({ type: 'intent', by: me, action }).catch((e) => { toast(`Not sent: ${e.message}`); throw e; });
const mine = () => view?.crawlers.find((c) => c.claimedBy === me) || null;

// ------------------------------------------------------------------ effects aimed at me
/** "Rolled 9: armor soaked 3", when less got through than was rolled. */
const myKills = new Set(); // mobs my hit just put down (the 'down' arrives before its 'damage')
const soaked = (f) => (f.rolled > f.amount ? `Rolled ${f.rolled}: armor and health slots soaked ${f.rolled - f.amount}.` : '');

// In a fight the TV plays every moment one after another (fightshow.js). The phone keeps the same
// clock (showtime.js), so "Hit!", "−6" or "Your move!" pops up when the TV shows it, not before
// the dice there have landed.
let showCursor = 0;
const LATE_MS = 12000;
function fxInStep(f) {
  if (!showsInFight(f) || !(view?.encounter || f.kind === 'encounter')) { onFx(f); return; }
  const now = Date.now();
  const start = Math.max(now, showCursor);
  const pace = view?.fight?.pace;
  showCursor = start + showMs([f], pace);
  // a blow lands a moment into its swing
  const inside = f.kind === 'hit' || f.kind === 'miss' || f.kind === 'evaded' ? 700 / paceSpeed(pace) : 0;
  const delay = start - now + inside;
  // far behind the TV (a burst of moments): show it now rather than as a stale pop-up later
  if (delay < 50 || delay > LATE_MS) { if (delay > LATE_MS) showCursor = now; onFx(f); } else setTimeout(() => onFx(f), delay);
}

function onFx(f) {
  if (f.kind === 'takeover-refused' && f.to === me) { toast(`📱 ${f.name}'s player wants to keep playing them.`); return; }
  if (f.kind === 'takeover-done' && f.to === me) { toast(`📱 You're playing ${f.name} now.`); return; }
  const c = mine();
  if (!c) return;
  const meT = `c:${c.id}`;
  if (f.kind === 'achievement' && f.crawlerIds.includes(c.id)) { pop('★ New achievement!', f.title, f.text + (f.reward ? ` · Reward: ${f.reward}` : '')); play('achievement'); buzz([80, 60, 160]); }
  else if (f.kind === 'loot-given' && f.crawlerId === c.id) { pop('🎁 Loot box!', f.box, 'Open it from your Gear tab.'); play('loot'); buzz([60, 40, 60]); }
  else if (f.kind === 'loot-open' && f.crawlerId === c.id) { pop(`🎁 ${f.box}`, f.items.map((x) => `${x.qty > 1 ? `${x.qty}× ` : ''}${x.name}`).join(', ') || 'Empty!', 'Added to your Gear.'); play('reveal'); }
  else if (f.kind === 'damage' && f.attacker === c.name && f.targetId !== meT) {
    const kill = myKills.delete(f.targetId);
    pop(kill ? '☠️ Down!' : `${attackLook(f.attack || {}).icon} Hit!`, `${f.name} −${f.amount}`, kill ? `Your hit took it out of the fight.${soaked(f) ? ` ${soaked(f)}` : ''}` : soaked(f) || 'Nice.');
    play('hit'); buzz(kill ? [60, 40, 60, 40, 120] : [40, 30, 40]);
  }
  else if (f.kind === 'down' && f.monster && f.byId === meT) { myKills.add(f.targetId); }
  else if (f.kind === 'miss' && f.attacker === c.name) { pop('💨 Missed', `${f.target} got out of the way.`, ''); play('miss'); }
  else if ((f.kind === 'damage' || f.kind === 'down') && f.targetId === meT) { pop(f.kind === 'down' ? '☠ You are dying!' : `💥 −${f.amount}`, f.kind === 'down' ? `${f.rounds} round${f.rounds === 1 ? '' : 's'} for someone to heal you.` : 'Ouch.', f.kind === 'down' ? '' : soaked(f), true); hurtFlash(); play('hit'); buzz([200]); }
  else if (f.kind === 'dead' && f.targetId === meT) { pop('☠', 'You died.', 'Talk to the GM. Maybe there’s a way back.', true); hurtFlash(); }
  else if (f.kind === 'declare' && f.targetId === meT) { tab = 'turn'; pop('⚔️ Incoming!', `${f.attacker}: ${f.attack}`, 'Evade it or take it, on your Turn tab.', true); play('turn'); buzz([120, 60, 120]); render(); }
  else if (f.kind === 'phase' && (f.phase === 'act' || f.phase === 'surprise') && !c.absent && !c.down) { pop(f.phase === 'surprise' ? 'Ambush!' : 'Your move!', `${c.actions} action${c.actions === 1 ? '' : 's'}`, 'Attack, use an item, or try something.'); play('turn'); buzz([100, 50, 100]); }
  else if (f.kind === 'degree' && f.crawlerId === c.id) { pop(f.success ? '✓' : '✗', f.name, f.label, !f.success); play(f.degree === 'crit' ? 'nat20' : f.degree === 'fumble' ? 'nat1' : f.success ? 'achievement' : 'miss'); }
  else if (f.kind === 'evaded' && f.targetId === meT) { pop('🛡️', f.half ? 'Half damage!' : 'Evaded!', `${f.attacker} misses you.`); }
  else if (f.kind === 'target-gone' && f.crawlerId === c.id) { toast(`${f.target} was already down. You get that action back.`); }
  else if (f.kind === 'move-accepted' && f.crawlerId === c.id) { toast('✓ The GM moved you.'); buzz([40]); }
  else if (f.kind === 'move-declined' && f.crawlerId === c.id) { toast('✗ The GM said no to that move.'); }
  else if (f.kind === 'roll-request' && f.crawlerId === c.id) { play('ping'); buzz([60]); }
  else if (f.kind === 'rest-vote' && f.crawlerId !== c.id && !c.away) { tab = 'turn'; pop('😴 Rest vote', `${f.name} wants a ${f.label}`, 'Vote on your Turn tab. Everyone has to say yes.'); play('ping'); buzz([60, 40, 60]); render(); }
  else if (f.kind === 'rest-vote-failed') toast(`😴 No rest: ${f.reason}`);
  else if (f.kind === 'rest-asks-gm') toast('😴 Everyone said yes. The GM decides…');
  else if (f.kind === 'rest-denied') pop('😴 No rest', 'Keep moving', f.text);
  else if (f.kind === 'rest-start') pop('😴 Resting', f.label, `${f.hours} hour${f.hours === 1 ? '' : 's'}. Zzz…`);
  else if (f.kind === 'rest-interrupted') { pop('⏰ Rest over!', f.reason, f.done ? `You got ${f.done} hour${f.done === 1 ? '' : 's'} of rest.` : 'No rest at all.', true); buzz([200]); }
  else if (f.kind === 'rest') toast(`😴 ${f.label} done. You feel better.`);
  else if (f.kind === 'announce' && (f.nudge || /^⏳/.test(f.title))) { pop(f.title, '', f.text); play('ping'); }
  else if (f.kind === 'takeover-asked' && f.crawlerId === c.id) { tab = 'turn'; pop('📱 Another phone', `Someone wants to play ${f.name}`, 'Answer on your Turn tab.'); buzz([100, 50, 100]); render(); }
  else if (f.kind === 'gave' && f.toId === c.id) { pop('🤝 For you', f.item, `From ${f.from}. It’s in your Gear.`); play('loot'); }
  else if (f.kind === 'chat' && f.tone === 'vet') {
    // the lead card on the Turn tab already shows what it's beckoning at: no second copy on top
    play('ping'); buzz([40]);
    setTimeout(() => { if (!(tab === 'turn' && view?.veteran?.lead?.text === f.text)) pop(`🎓 ${f.name}`, '', f.text, false, 'feed'); }, 120);
  }
  else if (f.kind === 'chat' && f.tone === 'act' && f.from !== c.id) toast(`🔍 ${f.text}`);
  else if (f.kind === 'find' && f.crawlerId === c.id) { tab = 'turn'; pop(f.ok ? '🔍 You found something' : '🔍 Nothing… this time', '', f.ok ? 'Only you can see it. It’s on your Turn tab: keep it to yourself, or tell the party.' : 'See your Turn tab.'); play(f.ok ? 'reveal' : 'miss'); buzz(f.ok ? [60, 40, 120] : [40]); render(); }
  else if (f.kind === 'roam') { pop('🧭 Free roam', f.title || '', 'Go where you like on the map. 🔍 marks something worth a look.'); play('ping'); }
  else if (f.kind === 'answer-changed') toast('✎ The answer to the card was changed');
  else if (f.kind === 'autopilot') { pop(f.on ? '🤖 Autopilot' : '🧑 The GM is back', f.on ? 'The game runs itself' : 'A person is running the game now', f.on ? 'Cards show up on your Turn tab. Take your time: it waits until everyone taps ✓ I’m ready.' : ''); }
}
function hurtFlash() { document.body.classList.remove('flash-hurt'); void document.body.offsetWidth; document.body.classList.add('flash-hurt'); }
const buzz = (p) => { try { navigator.vibrate?.(p); } catch { /* iPhone has no vibrate */ } };

let popTimer = null;
function pop(kicker, title, text, hurt = false, openTab = null) {
  if (rollSheet) { toast(`${kicker} ${title}`); return; } // never cover the dice
  document.querySelector('.phone-pop')?.remove();
  // openTab: a tap takes you there (a chat line: the Chat tab, to read it again or what came before)
  const tap = () => { el.remove(); if (openTab && mine()) { tab = openTab; chatOpened = openTab === 'feed'; window.scrollTo(0, 0); renderAll(); } };
  const el = h('div', { class: `phone-pop${hurt ? ' hurt' : ''}`, role: 'alert', onclick: tap }, h('div', { class: 'small' }, kicker), title ? h('h3', null, title) : null, text ? h('p', null, text) : null, openTab === 'feed' ? h('div', { class: 'small pop-more' }, '💬 Tap to see the whole chat') : null);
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
  if (pressing) { pendingMain = true; return; }
  $('dot').classList.toggle('online', online);
  const c = mine();
  renderTop(c);
  tabsEl.hidden = !c;
  if (c) renderTabs(c);
  renderRollSheet(c);
  renderNow(c);
  const a = document.activeElement;
  if (a && mainEl.contains(a) && a.matches('textarea, input, select')) { pendingMain = true; return; }
  if (!view) { fill(mainEl, h('div', { class: 'empty' }, h('p', null, online ? 'Waiting for the Game Master to open the console…' : 'Connecting…'), btn('↻ Try again', () => location.reload()))); return; }
  if (!c) { fill(mainEl, pickScreen()); return; }
  if (tab === 'map' && !view.board) tab = 'turn';
  const screens = { turn: turnTab, map: mapTab, sheet: sheetTab, gear: gearTab, feed: feedTab };
  // Chat reads like a messaging app: the newest line at the bottom. Reading at the bottom: follow
  // new lines down. Scrolled up to read back: stay put, and say there's more below.
  const chat = tab === 'feed' ? { atEnd: chatOpened || window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 120, shown: mainEl.querySelectorAll('.chat-line').length } : null;
  fill(mainEl, screens[tab](c));
  if (chat) {
    const lines = mainEl.querySelectorAll('.chat-line').length;
    if (chat.atEnd) window.scrollTo(0, document.documentElement.scrollHeight);
    else if (lines > chat.shown && chat.shown) mainEl.append(btn('↓ New messages', () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }), { class: 'chat-more primary' }));
    chatOpened = false;
  }
  if (scrollNext) {
    const el = mainEl.querySelector(scrollNext);
    scrollNext = null;
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  // just joined: offer the tour (not while a roll is waiting for them)
  tour.offer(!!rollSheet || view.rolls.some((r) => r.crawlerId === c.id));
  tour.apply();
}
mainEl.addEventListener('focusout', () => setTimeout(() => { if (pendingMain) { pendingMain = false; renderAll(); } }, 0));
// Taps: a redraw between finger-down and finger-up replaces the button, and the tap goes nowhere.
// Hold redraws while a finger is down; catch up just after the tap's click has fired.
let pressSafety = null;
document.addEventListener('pointerdown', () => { pressing = true; clearTimeout(pressSafety); pressSafety = setTimeout(released, 4000); }, true);
const released = () => {
  if (!pressing) return;
  pressing = false;
  setTimeout(() => { if (!pressing && pendingMain) { pendingMain = false; renderAll(); } }, 150);
};
window.addEventListener('pointerup', released, true);
window.addEventListener('pointercancel', released, true);

/** The one line under the header: what's happening, and what (if anything) is on you. */
let lastNow = '';
function renderNow(c) {
  const st = c && view ? myStatus(view, c) : null;
  const key = st ? `${st.icon}${st.text}${st.hot}${tab}` : '';
  if (key === lastNow) return;
  lastNow = key;
  nowEl.hidden = !st;
  if (!st) return;
  nowEl.className = `now-strip${st.hot ? ' hot' : ''}`;
  fill(nowEl, h('span', { class: 'ico', 'aria-hidden': 'true' }, st.icon), h('span', null, st.text), st.tab && st.tab !== tab ? h('span', { class: 'go' }, 'Open ➜') : null);
}
nowEl.addEventListener('click', () => { const c = mine(); const st = c && myStatus(view, c); if (st?.tab && st.tab !== tab) { tab = st.tab; window.scrollTo(0, 0); renderAll(); } });

function renderTop(c) {
  if (!c) {
    fill(topEl, h('span', { class: `status-dot${online ? ' online' : ''}`, id: 'dot' }), h('div', { class: 'who' }, h('b', null, view?.packTitle || 'Crawl Night'), h('span', { class: 'muted small' }, online ? 'Pick your crawler' : 'Connecting…')));
    return;
  }
  fill(topEl,
    portrait(view.assetBase, c.portrait, c.name),
    h('div', { class: 'who' }, h('b', null, c.name), h('div', { class: 'row' }, healthBar({ hp: c.hp, max: c.maxHp, label: 'Your health' }), manaPips(c.mana, c.maxMana), view.encounter ? actionPips(c.actions) : null)),
    btn('❓', () => tour.start(), { class: 'tour-btn', 'aria-label': 'Phone tour: how to play', title: 'How to play' }),
    h('span', { class: `status-dot${online ? ' online' : ''}`, id: 'dot', title: online ? 'Connected' : 'Reconnecting' }),
    nowEl, // the "what's happening" line rides along under the header
  );
  lastNow = '';
}

function renderTabs(c) {
  const badges = { turn: needsMe(c), gear: c.pendingLoot.length > 0, feed: c.achievements.length > seenAch || (tab !== 'feed' && heard.some((e) => e.t > seenSaid && e.who !== c.id)) };
  tabsEl.querySelectorAll('button').forEach((b) => {
    if (b.dataset.tab === 'map') b.hidden = !view.board;
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    b.querySelector('.badge-dot')?.remove();
    if (badges[b.dataset.tab]) b.append(h('i', { class: 'badge-dot', 'aria-label': 'new' }));
  });
}

// ---------------- map: where everyone stands; move your own token
const mapUi = { target: null, whole: false };
const boardWrap = h('div', { class: 'play-board' });
const phoneBoard = createBoardView(boardWrap, {
  label: 'Battle map. Tap a space to move there.',
  canDrag: (t) => t.crawlerId && t.crawlerId === mine()?.id,
  onDrop: (tokenId, cell) => { mapUi.target = null; send({ type: 'move-token', tokenId, col: cell.col, row: cell.row }).catch(() => {}); },
  onToken: (tokenId) => { if (tokenId === `c:${mine()?.id}`) { mapUi.target = null; render(); } },
  onCell: (cell) => { mapUi.target = cell; render(); },
});

function mapTab(c) {
  const b = view.board;
  const meTok = b.tokens.find((t) => t.id === `c:${c.id}`);
  const near = searchable(view, c);
  // in a fight a Move Action covers Move + Step (range.js); exploring, the sheet's Move
  const move = view.encounter ? c.moveFt : Number.parseInt(c.move, 10);
  const steps = move > 0 ? Math.floor(move / b.grid.feet) : 0;
  const t = mapUi.target;
  // Stay centred on your own token (or, before you're placed, on the spot you picked).
  const focus = meTok ? { x: meTok.x, y: meTok.y } : t ? center(b.grid, t) : null;
  phoneBoard.update(b, view.scene.map, view.assetBase, {
    mine: c.id,
    reach: meTok && steps ? { from: meTok, steps } : null,
    target: t,
    focus: mapUi.whole || !focus ? null : focus,
    span: 11,
    hint: view.veteran?.lead?.spot || null,
    exits: [...(view.explore?.exits.flatMap((e) => e.cells) || []), ...(view.roam?.gate || [])],
    // points of interest: a hidden one shows once you're close; green when you can search it
    pois: visiblePois(view, c).map((x) => ({ ...x, near: near.some((n) => n.id === x.id) })),
  });
  const unit = b.grid.type === 'hex' ? 'hex' : 'square';
  const units = (n) => `${n} ${unit}${n === 1 ? '' : unit === 'hex' ? 'es' : 's'}`;
  const asked = b.proposals.find((p) => p.crawlerId === c.id);
  // free roam, or exploring once the story's done: your moves are yours (no asking the GM)
  const asks = (!view.encounter && !view.roam && !view.explore) || b.approval === 'always';
  const far = t && meTok ? distance(b.grid, meTok, t) : null;
  return [
    boardWrap,
    h('div', { class: 'card map-help' },
      asked && !t
        ? [h('b', null, '⏳ Waiting for the GM to OK your move.'), h('div', { class: 'row' }, btn('Cancel my request', () => send({ type: 'cancel-move', crawlerId: c.id }).catch(() => {})))]
        : t
        ? [h('b', null, meTok ? `Move here? ${units(far)} (${far * b.grid.feet} ft)` : 'Start here?'),
          far !== null && steps && far > steps ? h('p', { class: 'small muted' }, `That's more than one Move (${units(steps)}).`) : null,
          h('div', { class: 'row' },
            btn(asks ? '✓ Ask the GM' : view.encounter ? '🏃 Move (1 action)' : '✓ Move', () => { const cell = mapUi.target; mapUi.target = null; send({ type: 'move-token', tokenId: `c:${c.id}`, col: cell.col, row: cell.row }).catch(() => {}); render(); }, { class: 'primary' }),
            btn('Cancel', () => { mapUi.target = null; render(); }))]
        : h('p', { class: 'small' }, meTok
          ? view.encounter && !asks
            ? `Tap a ${unit} to move there, or drag your token. A Move is 1 action and goes up to ${c.moveFt} ft (shaded), around enemies, not through them.`
            : `Tap a ${unit} to ${asks ? 'ask to move' : 'move'} there${asks ? '' : ', or drag your token'}. Shaded = one Move (${c.move || '?'} ft).${asks ? ' The GM OKs moves while you explore.' : ''}`
          : `You're not on the map yet. Tap where you are.`),
      near.length ? h('div', { class: 'row' }, near.map((x) => searchBtn(c, x))) : null,
      h('div', { class: 'row' }, btn(mapUi.whole ? '🔍 Zoom in' : '🗺️ Whole map', () => { mapUi.whole = !mapUi.whole; render(); })),
    ),
  ];
}

// ---------------- your own spot on the map (roam.js): searching, what you found, free roam
const searchBtn = (c, x) => btn(x.button, () => send({ type: 'poi-search', crawlerId: c.id, poiId: x.id }).catch(() => {}), { class: 'primary big-btn', disabled: c.down });
/** What you found: yours alone until you tell the party. */
function findCards(c) {
  return (view.finds || []).filter((f) => f.crawlerId === c.id && f.sceneId === view.scene?.id).slice(0, 3).map((f) => h('div', { class: `card find-card${f.status === 'done' && !f.shared ? ' attn' : ''}` },
    h('div', { class: 'muted small' }, `🔍 ${f.label} · only you can see this`),
    f.status !== 'done' ? h('p', null, '🎲 Searching… roll your dice.') : [
      h('b', null, f.ok ? f.title : 'Nothing… this time'),
      h('p', { class: 'prompt-text' }, f.text),
      f.items.length ? h('p', { class: 'find-items' }, `Added to your Gear: ${f.items.join(', ')}`) : null,
      f.shared ? h('p', { class: 'muted small' }, '✓ You told the party.') : h('div', { class: 'row' }, btn('📣 Tell the party', () => send({ type: 'poi-share', searchId: f.id }).catch(() => {}), { class: 'ghost' }), h('span', { class: 'muted small' }, 'or keep it to yourself')),
    ]));
}
/** Free roam: go where you like; where to meet; "Let's move on". */
function roamCard(c) {
  const r = view.roam;
  const mineLeft = r.leave.some((x) => x.id === c.id);
  return h('div', { class: 'card roam-card' },
    h('div', { class: 'muted small' }, `🧭 ${r.title || 'Free roam'}`),
    r.text ? h('p', { class: 'prompt-text' }, r.text) : null,
    h('p', { class: 'small' }, `${r.label ? `Go where you like, then meet at ${r.label} (it glows on the map).` : 'Go where you like.'} 🔍 on the map marks something worth a look: walk next to it to search it.`),
    r.leave.length ? h('p', { class: 'roam-ready muted' }, `✓ Ready to move on: ${names(r.leave.map((x) => x.name))}`) : null,
    h('div', { class: 'row' },
      view.board ? btn('🗺️ Map', () => { tab = 'map'; window.scrollTo(0, 0); renderAll(); }, { class: 'ghost' }) : null,
      mineLeft ? btn('Wait, not yet', () => send({ type: 'roam-leave', crawlerId: c.id, cancel: true }).catch(() => {}), { class: 'ghost' })
        : btn('✓ Let’s move on', () => send({ type: 'roam-leave', crawlerId: c.id }).catch(() => {}), { class: 'primary' })),
    h('p', { class: 'muted small' }, 'Once someone says “Let’s move on”, the others have a moment to finish up.'),
  );
}

// ---------------- pick a crawler
function pickScreen() {
  return [
    h('h2', { class: 'display', style: { fontSize: '2rem' } }, 'Who are you playing?'),
    h('div', { class: 'pick-list' }, view.crawlers.map((c) => btn([
      portrait(view.assetBase, c.portrait, c.name),
      h('span', { style: { flex: '1', minWidth: '0' } }, h('b', null, c.name), h('div', { class: 'muted small' }, [c.race, c.pronouns].filter(Boolean).join(' · ')), c.blurb ? h('div', { class: 'small' }, c.blurb) : null),
      (view.takeovers || []).some((t) => t.crawlerId === c.id && t.by === me) ? h('span', { class: 'pill' }, 'asking…') : c.claimed ? h('span', { class: 'pill' }, 'taken') : h('span', { class: 'pill ok' }, 'free'),
    ], () => {
      unlock();
      if (c.claimed && !confirm(`${c.name} is already on someone's phone. Ask to take over? Their phone gets asked first.`)) return;
      send({ type: 'claim', crawlerId: c.id }).catch(() => {});
    }, { class: `card pick${c.claimed ? ' taken' : ''}` }))),
  ];
}

// ---------------- turn
const actionPips = (n) => h('span', { class: 'pips act', 'aria-label': `${n} action${n === 1 ? '' : 's'} left`, title: 'Actions left this round' }, Array.from({ length: Math.max(n, 2) }, (_, i) => h('span', { class: `pip${i < n ? ' on' : ''}` })));
const myAttacks = (c) => view.encounter?.attacks.filter((a) => a.targetId === `c:${c.id}`) ?? [];
const canReact = (a) => a.status === 'declared' || a.retry;
// under autopilot a companion's miss isn't offered for Intervene (it closes straight away)
const helpable = (c) => view.openRolls.filter((r) => r.window && r.crawlerId !== c.id && !r.intervening && !(view.autopilot?.on && r.crawlerId && !view.crawlers.find((x) => x.id === r.crawlerId)?.claimed));
/** Something on the Turn tab is waiting for this player. */
function needsMe(c) {
  const enc = view.encounter;
  const p = view.prompt;
  const v = view.rest?.vote;
  return (!!p && ((p.question && !p.answer) || (p.canContinue && !(p.readyIds || []).includes(c.id))))
    || (v?.status === 'voting' && v.votes.some((x) => x.id === c.id && !x.yes))
    || (view.takeovers || []).some((t) => t.crawlerId === c.id)
    || myAttacks(c).some(canReact)
    || view.openRolls.some((r) => r.crawlerId === c.id && r.canFavor && c.favor > 0)
    || (helpable(c).length > 0 && (!enc || c.actions > 0))
    || (!!enc && (enc.phase === 'act' || enc.phase === 'surprise') && c.actions > 0 && !c.down);
}

const PHASE_TEXT = {
  surprise: ['Ambush!', 'You got the drop on them: one free action.'],
  declare: ['Mobs declare', 'The monsters are picking targets…'],
  react: ['React!', 'Evade what’s coming at you, or take it.'],
  resolve: ['Mobs strike', 'Hold on to something.'],
  act: ['Your move!', 'Attack, use an item, or try something.'],
  cleanup: ['Clean up', 'End of the round.'],
};

function turnTab(c) {
  const enc = view.encounter;
  const out = [];
  if (view.prompt) out.push(promptCard(c));
  out.push(...groupCards(c));
  if (!enc && view.veteran?.lead) out.push(vetCard(c, view.veteran));
  if (!enc && view.roam) out.push(roamCard(c));
  const near = searchable(view, c);
  if (near.length) out.push(h('div', { class: 'card attn' }, h('div', { class: 'muted small' }, '🔍 Something worth a look'), h('div', { class: 'row' }, near.map((x) => searchBtn(c, x)))));
  out.push(...findCards(c));
  const due = myDeadline(c);
  if (due) out.push(h('p', { class: 'ap-line' }, countdownEl(due)));
  if (autoRoll()) out.push(autoRollChip());
  if (enc) {
    let [title, sub] = PHASE_TEXT[enc.phase] || [enc.phaseName, ''];
    const moving = enc.phase === 'act' || enc.phase === 'surprise';
    // used your actions: say so, and who the round is waiting on, instead of a red "Your move!"
    if (c.down) {
      // a dying crawler can't act; the hurt card below says how long they have
      title = enc.phaseName;
      sub = 'You’re out of it until someone heals you.';
    } else if (moving && c.actions < 1) {
      const left = stillToAct(view).filter((x) => x.id !== c.id).map((x) => x.name);
      title = '✓ Done this round';
      sub = left.length ? `Waiting on ${names(left)}.` : 'The round is wrapping up.';
    }
    const hot = !c.down && ((moving && c.actions > 0) || (enc.phase === 'react' && myAttacks(c).some(canReact)));
    out.push(h('div', { class: hot ? 'turn-banner' : 'card' },
      h(hot ? 'h2' : 'b', null, enc.phase === 'react' && !myAttacks(c).some(canReact) ? enc.phaseName : title),
      h('div', { class: hot ? '' : 'muted' }, `${enc.label} · ${enc.round ? `Round ${enc.round}` : 'Surprise'} · ${hot || enc.phase !== 'react' ? sub : 'Nothing is aimed at you.'}`),
      h('div', { class: 'phase-dots', 'aria-hidden': 'true' }, enc.phases.map((p) => h('span', { class: p.key === enc.phase ? 'on' : '' }, p.name))),
      c.down ? null : h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '6px' } }, h('span', { class: 'small' }, 'Actions'), actionPips(c.actions)),
    ));
  }
  if (c.down) out.push(h('div', { class: 'card hurt-card' }, h('b', null, c.dying === 0 ? '☠ You died.' : '☠ You are dying.'), h('p', { class: 'muted' }, c.dying ? `${c.dying} round${c.dying === 1 ? '' : 's'} left for someone to heal you. No actions until then.` : 'Talk to the GM.')));

  // attacks coming at me
  for (const a of myAttacks(c)) {
    const settled = { evaded: '🛡️ Evaded!', done: '💥 It landed.', rolling: '💥 It hits…', evading: '🎲 Evading…' }[a.status] || (a.status === 'hit' ? (a.result === 'evaded' && a.area ? '🛡️ Half damage' : '💥 It hits') : '');
    out.push(h('div', { class: `card incoming-card${canReact(a) ? ' attn' : ''}` },
      h('div', { class: 'muted small' }, a.area ? 'Area attack!' : 'Coming at you'),
      h('h3', { class: 'display', style: { fontSize: '1.4rem', margin: '2px 0' } }, `⚔️ ${a.attacker}: ${a.attack}`),
      canReact(a) && !c.down ? h('div', { class: 'row' },
        // the advised choice is the big button
        btn(a.free ? '🛡️ Free Evade!' : `🛡️ Evade (1 action)`, () => send({ type: 'evade', incomingId: a.id }).catch(() => {}), { class: a.advice?.pick === 'take' && a.status === 'declared' ? 'ghost' : 'primary big-btn', disabled: !a.free && c.actions < 1 }),
        a.status === 'declared' ? btn('💪 Take it', () => send({ type: 'take-hit', incomingId: a.id }).catch(() => {}), { class: a.advice?.pick === 'take' ? 'primary big-btn' : 'ghost' }) : null,
      ) : h('b', null, settled),
      canReact(a) && !c.down && a.advice?.text && (a.free || c.actions >= 1) ? h('p', { class: `evade-tip ${a.advice.pick}` }, `${a.advice.pick === 'evade' ? '🛡️' : '💪'} ${a.advice.text}`) : null,
      canReact(a) && !a.free && c.actions < 1 ? h('p', { class: 'muted small' }, 'No actions left to Evade with.') : null,
    ));
  }

  // my finished rolls waiting on the GM
  for (const r of view.openRolls.filter((x) => x.crawlerId === c.id)) {
    out.push(h('div', { class: 'card waiting' },
      h('div', { class: 'muted small' }, r.label),
      h('div', { class: 'row' }, h('span', { class: 'big-num' }, String(r.total)), r.natural === 'max' ? h('span', { class: 'pill hot' }, 'NAT 20') : r.natural === 'min' ? h('span', { class: 'pill' }, 'NAT 1') : null,
        h('span', null, r.announced ? h('b', null, r.degreeName) : h('span', { class: 'muted' }, 'The GM is deciding…'))),
      r.window ? h('p', { class: 'muted small' }, r.intervening ? 'Someone is jumping in to help!' : 'A friend can still Intervene.') : null,
      r.canFavor && c.favor > 0 ? btn(`✨ AI Favor: reroll (${c.favor} left)`, () => { if (confirm('Spend AI Favor to reroll this d20?')) send({ type: 'reroll', rollId: r.id }).catch(() => {}); }, { class: 'favor-btn' }) : null,
    ));
  }

  // friends who could use a hand
  for (const r of helpable(c)) {
    const who = view.crawlers.find((x) => x.id === r.crawlerId)?.name ?? 'Someone';
    out.push(h('div', { class: 'card attn' },
      h('b', null, `${who}: ${r.degreeName || 'missed'}`), h('div', { class: 'muted small' }, r.label),
      btn('🤝 Intervene: add a d6 (1 action)', () => send({ type: 'intervene', rollId: r.id, crawlerId: c.id }).catch(() => {}), { class: 'primary', disabled: !!enc && c.actions < 1 || c.down })));
  }

  const queued = view.queue.filter((q) => q.crawlerId === c.id);
  for (const q of queued) {
    out.push(h('div', { class: 'card waiting' },
      h('div', { class: 'muted small' }, q.status === 'rolling' ? 'The GM is resolving it…' : q.inFight && view.autopilot?.on ? 'Locked in. Once everyone has picked, the picks play out, quickest (DEX) first.' : 'Sent to the GM'),
      h('h3', { class: 'display', style: { fontSize: '1.4rem' } }, q.summary),
      q.status === 'pending' ? btn('Take it back', () => send({ type: 'cancel-submit', crawlerId: c.id, queueId: q.id }).catch(() => {}), { class: 'ghost' }) : null));
  }

  if (c.down) return out;
  if (view.rest?.resting) return out;
  // nothing to decide yet: before the first scene, or while a card waits for Ready / an answer
  if (!view.scene && !enc) return out;
  // a card is waiting for Ready / an answer: the action menu folds away behind one small button
  if (view.prompt && !view.prompt.continued && (view.prompt.canContinue || view.prompt.question) && !enc && builder.openFor !== view.prompt.id && !builder.kind && !queued.length) {
    out.push(btn('💬 Do something before moving on…', () => { builder.openFor = view.prompt.id; render(); }, { class: 'ghost fold-btn' }));
    return out;
  }
  if (enc && c.actions < 1) {
    out.push(h('p', { class: 'muted', style: { textAlign: 'center' } }, 'No actions left this round.'));
    return out;
  }
  const attackPhase = !enc || enc.phase === 'act' || enc.phase === 'surprise';
  out.push(h('h2', { class: 'display', style: { fontSize: '1.8rem' } }, queued.length ? 'Anything else?' : 'What do you do?'));
  // hurt and carrying a heal: one tap to use it (in a playtest a crawler went down with three potions unused)
  const heal = !queued.length && healHint(c);
  if (heal) {
    out.push(h('div', { class: 'card heal-hint' },
      h('b', null, `❤️‍🩹 You’re hurt (${c.hp}/${c.maxHp}).`),
      btn(`Use ${heal.name} on me${enc ? ' (1 action)' : ''}`, () => send({ type: 'submit', crawlerId: c.id, action: { kind: 'item', itemId: heal.itemId, targetId: `c:${c.id}` } }).then(() => play('ping'), () => {}), { class: 'primary' })));
  }
  const foes = enc ? enc.monsters.filter((m) => !m.down) : [];
  out.push(h('div', { class: 'big-choice' },
    btn([h('span', { 'aria-hidden': 'true' }, '⚔️'), 'Attack'], () => { builder = { ...builder, kind: 'attack', attack: null, targetId: null }; scrollNext = '.opt-list'; render(); }, { class: builder.kind === 'attack' ? 'on' : '', disabled: !foes.length || !c.attacks.length || !attackPhase, title: !foes.length ? 'Nothing to attack right now' : attackPhase ? '' : 'Attacks happen on your move' }),
    btn([h('span', { 'aria-hidden': 'true' }, '🧪'), 'Use item'], () => { builder = { ...builder, kind: 'item', itemId: null, targetId: null }; scrollNext = '.opt-list'; render(); }, { class: builder.kind === 'item' ? 'on' : '', disabled: !c.inventory.length }),
    btn([h('span', { 'aria-hidden': 'true' }, '💬'), 'Other'], () => { builder = { ...builder, kind: 'other' }; render(); }, { class: builder.kind === 'other' ? 'on' : '' }),
  ));
  if ((!foes.length || !attackPhase) && builder.kind === 'attack') builder.kind = null;

  if (builder.kind === 'attack') {
    out.push(h('div', { class: 'opt-list' }, h('b', null, '1. With what?'), c.attacks.map((a) => btn([h('span', { class: 'opt-ico', 'aria-hidden': 'true' }, attackLook(a).icon), h('span', { style: { flex: '1' } }, h('b', null, a.name), h('div', { class: 'muted small' }, `To hit ${prettyDice(a.toHit)} · Damage ${prettyDice(a.damage)} · Reach ${rangeText(attackRange(a))}`))], () => { builder.attack = a.index; scrollNext = builder.targetId ? '.send-btn' : '.opt-list.targets'; render(); }, { class: `opt${builder.attack === a.index ? ' chosen' : ''}`, 'aria-pressed': String(builder.attack === a.index) }))));
    if (builder.attack !== null) {
      const atk = c.attacks.find((a) => a.index === builder.attack);
      out.push(h('div', { class: 'opt-list targets' }, h('b', null, '2. At who?'), foes.map((m) => targetRow(c, atk, m))));
    }
    out.push(sendBtn(builder.attack !== null && builder.targetId, () => ({ kind: 'attack', attack: builder.attack, targetId: builder.targetId })));
  } else if (builder.kind === 'item') {
    const items = [...c.inventory].sort((a, b) => Number(b.usable) - Number(a.usable));
    out.push(h('div', { class: 'opt-list' }, h('b', null, '1. Which item?'), items.map((it) => btn([h('span', { class: 'ico', style: { fontSize: '1.5rem' }, 'aria-hidden': 'true' }, it.icon || '•'), h('span', { style: { flex: '1' } }, h('b', null, `${it.name}${it.qty > 1 ? ` ×${it.qty}` : ''}`), h('div', { class: 'muted small' }, it.text))], () => { builder.itemId = it.itemId; scrollNext = '.opt-list.targets'; render(); }, { class: `opt${builder.itemId === it.itemId ? ' chosen' : ''}`, 'aria-pressed': String(builder.itemId === it.itemId) }))));
    if (builder.itemId) {
      const allies = view.crawlers.filter((x) => !x.absent).map((x) => ({ id: `c:${x.id}`, name: x.id === c.id ? `${x.name} (me)` : x.name, portrait: x.portrait }));
      const targets = [{ id: null, name: 'No one in particular' }, ...allies, ...foes.map((m) => ({ id: m.id, name: m.name, portrait: m.portrait }))];
      out.push(h('div', { class: 'opt-list targets' }, h('b', null, '2. On who?'), targets.map((t) => btn([t.id ? portrait(view.assetBase, t.portrait, t.name) : null, h('b', null, t.name)], () => { builder.targetId = t.id; scrollNext = '.send-btn'; render(); }, { class: `opt${builder.targetId === t.id ? ' chosen' : ''}`, 'aria-pressed': String(builder.targetId === t.id) }))));
    }
    out.push(sendBtn(!!builder.itemId, () => ({ kind: 'item', itemId: builder.itemId, targetId: builder.targetId || undefined })));
  } else if (builder.kind === 'other') {
    // Send wakes up as soon as there's something to send (typing doesn't re-render the tab)
    let sendOther = null;
    const ta = h('textarea', { placeholder: 'I sneak behind the counter and grab the cash register…', 'aria-label': 'What you do', maxlength: '280', oninput: (e) => { builder.text = e.target.value; if (sendOther) sendOther.disabled = !builder.text.trim(); } }, builder.text);
    // what they'd roll for it (optional): one of their skills, or a plain stat
    const choices = [['', 'Not sure / no roll needed'], ...c.skills.filter((k) => k.check !== null).map((k) => [`skill:${k.name}`, `${skillIcon(k)} ${k.name} (d20${modText(k.check)})`]), ...c.stats.map((st) => [`stat:${st.key}`, `${STAT_ICON[st.key] || ''} ${STAT_NAMES[st.key]} (d20${modText(st.mod ?? 0)})`])];
    const sel = h('select', { 'aria-label': 'What you would roll for it', onchange: (e) => { builder.roll = e.target.value; } }, choices.map(([v, l]) => h('option', { value: v, selected: builder.roll === v }, l)));
    out.push(ta, h('label', { class: 'roll-pick' }, h('span', { class: 'small' }, '🎲 What would you roll for it? (optional)'), sel),
      (sendOther = sendBtn(!!builder.text?.trim(), () => ({ kind: 'other', text: ta.value, roll: rollChoice(builder.roll) }))),
      builder.text?.trim() ? null : h('p', { class: 'muted small', style: { textAlign: 'center' } }, 'Type what you do, then send it.'));
  }
  // with no time limit the round waits for everyone: say when you're done
  if (enc && attackPhase && c.actions > 0) out.push(btn(`✓ I’m done this round (skip ${c.actions} action${c.actions === 1 ? '' : 's'})`, () => { builder = { ...builder, kind: null }; send({ type: 'pass', crawlerId: c.id }).catch(() => {}); }, { class: 'ghost pass-btn' }));
  if (!enc) { const ask = restAsk(c); if (ask) out.push(ask); }
  return out;
}
const rollChoice = (v) => (v?.startsWith('skill:') ? { skill: v.slice(6) } : v?.startsWith('stat:') ? { stat: v.slice(5) } : undefined);

// ---------------- the group: rest votes, resting, a takeover request, stepping away
const countEl = (until) => h('span', { class: 'count-secs', 'data-until': String(until) }, String(secsLeft(until)));
/** The veteran beckoning: what it said, and the button that takes its lead (or who already did). */
function vetCard(c, v) {
  const L = v.lead;
  return h('div', { class: `card vet-card${L.by ? '' : ' attn'}` },
    h('div', { class: 'row' }, portrait(view.assetBase, v.portrait, v.name), h('div', null, h('div', { class: 'muted small' }, `🎓 ${v.name} · the veteran`), L.title ? h('b', null, L.title) : null)),
    h('p', { class: 'vet-says' }, `“${L.text}”`),
    L.by
      ? h('p', { class: 'muted' }, L.byId === c.id ? '🔍 You’re on it…' : `🔍 ${L.by} is on it…`)
      : h('div', { class: 'row' },
        btn(L.button, () => send({ type: 'vet-follow', key: L.key, crawlerId: c.id }).catch(() => {}), { class: 'primary big-btn', disabled: c.down }),
        L.spot && view.board ? btn('🗺️ Show me', () => { tab = 'map'; window.scrollTo(0, 0); renderAll(); }, { class: 'ghost' }) : null),
    !L.by ? h('p', { class: 'muted small' }, L.spot && view.board ? 'Tap the button, or walk your token over to the glowing spot on the map.' : 'Tap the button to follow their lead, or let them show you.') : null,
  );
}

function groupCards(c) {
  const out = [];
  const t = (view.takeovers || []).find((x) => x.crawlerId === c.id);
  if (t) {
    out.push(h('div', { class: 'card attn' },
      h('b', null, `📱 Another phone wants to play ${c.name}`),
      h('p', { class: 'muted small' }, 'If you don’t answer in ', countEl(t.until), ' s, it’s theirs.'),
      h('div', { class: 'row' },
        btn('No, I’m playing', () => send({ type: 'takeover-answer', crawlerId: c.id, ok: false }).catch(() => {}), { class: 'primary' }),
        btn('Let them', () => send({ type: 'takeover-answer', crawlerId: c.id, ok: true }).catch(() => {}), { class: 'ghost' }))));
  }
  if (c.away) {
    out.push(h('div', { class: 'card attn' }, h('b', null, '💤 You’ve stepped away'),
      h('p', { class: 'muted small' }, view.autopilot?.on ? 'The game won’t wait for you: autopilot rolls and dodges for you.' : 'The GM knows you’re away.'),
      btn('👋 I’m back', () => send({ type: 'away', crawlerId: c.id, away: false }).catch(() => {}), { class: 'primary' })));
  }
  const v = view.rest?.vote;
  if (v) {
    const me4 = v.votes.find((x) => x.id === c.id);
    const opt = view.rest.options.find((o) => o.kind === v.kind);
    const left = view.clock?.hoursLeft;
    out.push(h('div', { class: `card rest-card${me4 && !me4.yes && v.status === 'voting' ? ' attn' : ''}` },
      h('div', { class: 'muted small' }, '😴 Rest vote'),
      h('h3', { class: 'display', style: { fontSize: '1.35rem', margin: '2px 0' } }, `${v.byName === c.name ? 'You want' : `${v.byName} wants`} a ${v.label}`),
      h('p', { class: 'small' }, `${v.hours} hour${v.hours === 1 ? '' : 's'}${opt?.what ? `: ${opt.what}` : ''}.${left !== null && left !== undefined ? ` It costs ${v.hours} of the ${left} hours left on this floor.` : ''}`),
      h('div', { class: 'votes-row' }, v.votes.map((x) => h('span', { class: `pill${x.yes ? ' ok' : ''}` }, `${x.yes ? '✓' : '…'} ${x.name}`))),
      v.status === 'gm' ? h('p', null, h('b', null, 'Everyone said yes. Waiting for the GM to decide…'))
        : me4 && !me4.yes ? h('div', { class: 'row' },
          btn('✓ Yes, rest', () => send({ type: 'rest-vote', crawlerId: c.id, voteId: v.id, yes: true }).catch(() => {}), { class: 'primary' }),
          btn('✗ No, keep going', () => send({ type: 'rest-vote', crawlerId: c.id, voteId: v.id, yes: false }).catch(() => {}), { class: 'ghost' }))
          : h('p', { class: 'muted small' }, 'Waiting for the others… The vote closes in ', countEl(v.until), ' s.'),
      v.by === c.id && v.status === 'voting' ? btn('Call it off', () => send({ type: 'rest-cancel', crawlerId: c.id }).catch(() => {}), { class: 'ghost small' }) : null));
  }
  const z = view.rest?.resting;
  if (z) {
    out.push(h('div', { class: 'card rest-card' },
      h('div', { class: 'muted small' }, '😴 Resting'),
      h('h3', { class: 'display', style: { fontSize: '1.35rem', margin: '2px 0' } }, `${z.label}: hour ${Math.min(z.done + 1, z.hours)} of ${z.hours}`),
      h('div', { class: 'rest-bar', role: 'progressbar', 'aria-label': 'Rest so far', 'aria-valuemin': '0', 'aria-valuemax': String(z.hours), 'aria-valuenow': String(z.done) }, h('span', { style: { width: `${Math.round((z.done / z.hours) * 100)}%` } })),
      h('p', { class: 'muted small' }, 'Every hour comes off the floor clock. If something finds you, the rest ends early and you keep the hours you slept.'),
      btn('⏰ Get up early', () => { if (confirm(`Get everyone up now? You only get the ${z.done} hour${z.done === 1 ? '' : 's'} you've slept.`)) send({ type: 'rest-wake', crawlerId: c.id }).catch(() => {}); }, { class: 'ghost' })));
  }
  return out;
}

/** "😴 Ask the party to rest": pick how long; everyone votes, then the GM decides. */
function restAsk(c) {
  const r = view.rest;
  if (!r || r.vote || r.resting || !r.options.length || c.away) return null;
  if (!restUi.open) return h('div', { class: 'row rest-ask' }, btn('😴 Ask the party to rest', () => { restUi.open = true; render(); }, { class: 'ghost' }));
  const wait = (r.cooldownUntil || 0) - Date.now();
  const left = view.clock?.hoursLeft;
  return h('div', { class: 'card rest-pick' },
    h('h3', { class: 'display' }, '😴 Rest for how long?'),
    h('p', { class: 'muted small' }, `Every hour comes off the floor clock${left !== null && left !== undefined ? ` (${clockText(left, view.clock.dayHours)} left)` : ''}. Everyone has to say yes, then the GM decides. Outside a safe room, something might find you.`),
    wait > 0 ? h('p', { class: 'small' }, `The GM just said no. You can ask again in ${Math.ceil(wait / 60000)} min.`) : null,
    h('div', { class: 'opt-list' }, r.options.map((o) => btn([h('span', { style: { flex: '1' } }, h('b', null, `${o.label} · ${o.hours} h`), h('div', { class: 'muted small' }, o.what))],
      () => { restUi.open = false; send({ type: 'rest-propose', crawlerId: c.id, kind: o.kind }).catch(() => {}); }, { class: 'opt', disabled: wait > 0 }))),
    btn('Never mind', () => { restUi.open = false; render(); }, { class: 'ghost' }));
}

/** Who a mob went after this round, for the target list: "⚔️ went for you" / "went for Rosa". */
/** How far a foe is and what it takes to hit it with attack `a` (range.js); null off the map. */
function reachFor(c, a, foeId) {
  const b = view.board;
  if (!b || !view.encounter || !a) return null;
  const board = Object.fromEntries(b.tokens.map((t) => [t.id, { col: t.col, row: t.row }]));
  const gone = new Set(b.tokens.filter((t) => t.kind === 'monster' && t.down).map((t) => t.id));
  return howToReach(b.grid, board, `c:${c.id}`, foeId, { reachFt: attackRange(a), stepFeet: c.stepFt, moveFeet: c.moveFt, gone });
}

const REACH_TEXT = { reach: 'in reach', step: 'you’ll step in to swing', move: 'too far: move closer first' };

/** One foe in the "At who?" list: its distance, and a Move toward it when it's out of reach. */
function targetRow(c, a, m) {
  const r = reachFor(c, a, m.id);
  const far = r?.how === 'move';
  const pick = btn([portrait(view.assetBase, m.portrait, m.name), h('span', { style: { flex: '1' } },
    h('b', null, m.name),
    r ? h('div', { class: `small dist dist-${r.how}` }, `📏 ${r.ft} ft · ${REACH_TEXT[r.how]}`) : null,
    aimText(m, c) ? h('div', { class: 'small aim' }, aimText(m, c)) : null,
    h('div', null, healthBar({ pct: m.hpPct, text: 'percent', label: `${m.name} health` })))],
  () => { builder.targetId = m.id; scrollNext = '.send-btn'; render(); },
  { class: `opt${builder.targetId === m.id ? ' chosen' : ''}${far ? ' out-of-reach' : ''}`, 'aria-pressed': String(builder.targetId === m.id), disabled: far });
  if (!far) return pick;
  if (builder.targetId === m.id) builder.targetId = null;
  return h('div', { class: 'far-target' }, pick,
    btn(`🏃 Move toward ${m.name} (1 action)${r.then ? '' : ', still not close enough after'}`, () => {
      send({ type: 'fight-move', crawlerId: c.id, col: r.moveTo.col, row: r.moveTo.row }).then(() => play('ping'), () => {});
    }, { class: 'small move-toward', disabled: c.actions < 1 }));
}

function aimText(m, c) {
  const at = (view.encounter?.attacks || []).filter((a) => a.attackerId === m.id).map((a) => (a.targetId === `c:${c.id}` ? 'you' : a.target));
  return at.length ? `⚔️ went for ${[...new Set(at)].join(', ')}` : '';
}

function sendBtn(ready, make) {
  const atk = builder.kind === 'attack' && builder.targetId ? mine().attacks.find((a) => a.index === builder.attack) : null;
  const stepIn = atk && reachFor(mine(), atk, builder.targetId)?.how === 'step';
  return btn(view.encounter ? `${stepIn ? 'Step in and attack' : 'Send to GM'} ➜ (1 action)` : 'Send to GM ➜', () => {
    const action = make();
    send({ type: 'submit', crawlerId: mine().id, action }).then(() => { builder = { kind: null, attack: null, itemId: null, targetId: null, text: '', roll: '' }; play('ping'); }, () => {});
  }, { class: 'primary send-btn', disabled: !ready, style: { minHeight: '56px', fontSize: '1.2rem' } });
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
      kv('Evade', prettyDice(c.evadeExpr)), kv('Armor (DR)', c.armor), kv('Mana', `${c.mana}/${c.maxMana}`),
      kv('Move', c.move), kv('Step', c.step), kv('AI Favor', `${c.favor} left`), kv('Size', c.size)),
    h('div', { class: 'card' }, h('h3', { class: 'display' }, 'Attacks'),
      c.attacks.map((a) => h('div', { class: 'attack-row' }, h('div', null, h('b', null, `${attackLook(a).icon} ${a.name}`), a.effects ? h('div', { class: 'muted small' }, a.effects) : null), h('div', { style: { textAlign: 'right' } }, h('div', null, `Hit ${prettyDice(a.toHit)}`), h('div', { class: 'muted small' }, `Dmg ${prettyDice(a.damage)}`))))),
    c.skills.length ? h('div', { class: 'card' }, h('h3', { class: 'display' }, 'Skills'),
      h('p', { class: 'muted small' }, 'Your GM asks for a skill roll: d20 plus the number shown. No rank in it? Roll the stat with disadvantage.'),
      c.skills.map((k) => h('div', { class: 'skill-row' },
        h('div', null, h('b', null, `${skillIcon(k)} ${k.name}`), h('span', { class: 'muted small' }, ` rank ${k.rank}${k.stat ? ` · ${k.stat.toUpperCase()} ${modText(k.mod)}` : ''}${k.type ? ` · ${k.type}` : ''}`), k.notes ? h('div', { class: 'muted small' }, k.notes) : null),
        h('b', { class: 'skill-check' }, k.check === null ? '—' : `d20${modText(k.check)}`)))) : null,
    c.effects.length ? h('div', { class: 'card' }, h('h3', { class: 'display' }, 'Effects'), c.effects.map((e) => h('div', { class: 'feed-item' }, h('b', { class: `tag-${e.kind}` }, `${e.kind === 'buff' ? '▲' : '▼'} ${e.name}${e.rounds !== null ? ` (${e.rounds})` : ''}`), e.text)), c.penalty ? h('p', { class: 'muted small' }, `Your rolls above already include ${c.penalty}.`) : null) : null,
    c.notes.length ? h('div', { class: 'card' }, h('h3', { class: 'display' }, 'About you'), c.notes.map((n) => h('details', null, h('summary', null, n.title), h('p', null, n.text)))) : null,
    view.reference?.length ? h('div', { class: 'card' }, h('h3', { class: 'display' }, '📖 Rules'), view.reference.map((r) => h('details', null, h('summary', null, r.title), r.body.map((p) => h('p', null, p))))) : null,
    autoRollSwitch(),
    btn(c.away ? '👋 I’m back' : '🚶 Step away for a bit', () => send({ type: 'away', crawlerId: c.id, away: !c.away }).catch(() => {}), { class: 'ghost', title: 'The game won’t wait on you while you’re away' }),
    btn('📘 Phone tour: how to play', () => tour.start(), { class: 'ghost' }),
    btn('Switch crawler', () => { if (confirm(`Leave ${c.name}? You can pick again.`)) send({ type: 'release', crawlerId: c.id }).catch(() => {}); }, { class: 'ghost' }),
    btn('🐞 Something’s wrong? Mark it', () => markBug(c), { class: 'ghost small bug-mark' }),
  ];
}

/** While auto-roll is on, the Turn tab says so, with the way to turn it off right there. */
function autoRollChip() {
  return h('p', { class: 'auto-roll-chip' }, h('span', null, '🎲 ', h('b', null, 'Auto-roll is on:'), ' your dice roll themselves.'),
    btn('Turn off', () => { setAutoRoll(false); toast('Auto-roll is off. You’ll choose each roll.'); render(); }, { class: 'ghost small', role: 'switch', 'aria-checked': 'true', 'aria-label': 'Turn off auto-roll' }));
}
/** The Sheet tab's switch: on or off any time. */
function autoRollSwitch() {
  const on = autoRoll();
  return btn([h('span', { class: `rp-box${on ? ' on' : ''}`, 'aria-hidden': 'true' }), h('span', null, h('b', null, '🎲 Always roll my dice for me'), h('small', { class: 'muted' }, on ? ' On: every roll rolls itself. Tap to turn off.' : ' Off: you choose screen or real dice each roll.'))],
    () => { setAutoRoll(!on); toast(on ? 'Auto-roll is off. You’ll choose each roll.' : '🎲 Auto-roll is on. Turn it off here or on any roll.'); render(); },
    { class: 'ghost auto-roll-switch', role: 'switch', 'aria-checked': String(on) });
}

/** A 🐞 mark in the debug log, with this phone's view of things, and a game snapshot from the GM. */
function markBug(c) {
  const note = prompt('What went wrong? (A few words is plenty. It goes in the game log for fixing later.)');
  if (note === null) return;
  logBug(note, { crawler: c?.id, tab, online, scene: view?.scene?.id, fight: view?.encounter ? `${view.encounter.round}/${view.encounter.phase}` : null, me: view?.crawlers?.find((x) => x.claimedBy === me) || null });
  net.send({ type: 'bug', by: me, note: note.slice(0, 200) }).catch(() => {});
  toast('🐞 Marked. Thanks!');
}
const kv = (k, v) => h('div', null, h('small', null, k), h('b', null, String(v ?? '')));

// ---------------- gear
function gearTab(c) {
  return [
    // the rules: a loot box only opens in a saferoom (view.lootOpens), so elsewhere it waits, locked
    c.pendingLoot.map((p) => btn([h('span', { class: 'box-ico', 'aria-hidden': 'true' }, view.lootOpens ? '🎁' : '🔒'), h('span', null, h('b', null, p.name), h('div', { class: 'small' }, view.lootOpens ? 'Tap to open! Everyone will see.' : 'Loot boxes only open in a saferoom. It’ll keep until then.'))], () => { unlock(); send({ type: 'open-loot', crawlerId: c.id, pendingId: p.id }).catch(() => {}); }, { class: 'loot-pending', disabled: !view.lootOpens, style: { '--tier': view.tiers?.[p.tier]?.color } })),
    h('div', { class: 'card' }, h('h3', { class: 'display' }, `Inventory (${c.inventory.length})`),
      c.inventory.length ? c.inventory.map((it) => h('div', { class: 'inv-item' },
        h('span', { class: 'ico', 'aria-hidden': 'true' }, it.icon || '•'),
        h('div', { class: 'body' }, h('b', null, `${it.name}${it.qty > 1 ? ` ×${it.qty}` : ''}`), it.rarity ? h('span', { class: 'pill', style: { marginLeft: '6px' } }, it.rarity) : null, h('div', { class: 'muted small' }, it.text)),
        h('div', { class: 'inv-btns' },
          it.equippable ? btn(it.equipped ? 'Equipped' : 'Equip', () => send({ type: 'equip', crawlerId: c.id, itemId: it.itemId, equipped: !it.equipped }).catch(() => {}), { 'aria-pressed': String(it.equipped), class: 'small' }) : null,
          friends(c).length ? btn('🤝 Give', () => { giveItem = giveItem === it.itemId ? null : it.itemId; render(); }, { class: 'small ghost', 'aria-expanded': String(giveItem === it.itemId) }) : null),
        giveItem === it.itemId ? h('div', { class: 'give-to' }, h('span', { class: 'small' }, `Give ${it.name} to${view.encounter ? ' (1 action)' : ''}:`),
          friends(c).map((f) => btn(f.name, () => { giveItem = null; send({ type: 'give', crawlerId: c.id, itemId: it.itemId, toId: f.id }).catch(() => {}); }, { class: 'small' }))) : null,
      )) : h('p', { class: 'muted' }, 'Empty. Go loot something.')),
  ];
}

const friends = (c) => view.crawlers.filter((x) => x.id !== c.id && !x.absent);

// ---------------- chat: what's been said tonight, oldest first (and your achievements)
const timeOf = (t) => { try { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
function chatLine(e, c) {
  const when = h('span', { class: 'chat-time' }, timeOf(e.t));
  if (e.kind === 'act') return h('div', { class: 'chat-line chat-act' }, `🔍 ${e.text}`, when);
  if (e.kind === 'npc' || e.kind === 'vet') {
    const name = e.kind === 'vet' ? `🎓 ${e.name}` : e.name;
    return h('div', { class: `chat-line chat-say chat-${e.kind}${e.who === c.id ? ' chat-me' : ''}` },
      portrait(view.assetBase, e.portrait, e.name),
      h('div', { class: 'chat-bubble' }, h('b', null, name, when), h('p', null, e.text)));
  }
  const icon = e.kind === 'system' ? '📢' : e.tone === 'narrator' ? '📖' : '📜';
  const title = e.title || (e.kind === 'system' ? 'The System' : 'The story');
  return h('div', { class: `chat-line chat-${e.kind}` }, h('b', null, /^\p{Extended_Pictographic}/u.test(title) ? title : `${icon} ${title}`, when), h('p', null, e.text));
}
function feedTab(c) {
  const newAch = c.achievements.length > seenAch;
  if (newAch) { seenAch = c.achievements.length; localStorage.setItem('crawl-seen-ach', String(seenAch)); }
  const newest = heard.length ? heard[heard.length - 1].t : 0;
  if (newest > seenSaid) { seenSaid = newest; sessionStorage.setItem('crawl-seen-said', String(seenSaid)); }
  if (newAch || newest) setTimeout(() => renderTabs(c), 0);
  return [
    h('details', { class: 'card ach-card', open: newAch || undefined },
      h('summary', null, h('span', { class: 'display' }, `🏆 Your achievements (${c.achievements.length})`)),
      c.achievements.length ? [...c.achievements].reverse().map((a) => h('div', { class: 'feed-item' }, h('b', null, a.title), a.text, a.reward ? h('div', { class: 'small', style: { color: 'var(--ok)' } }, `Reward: ${a.reward}`) : null)) : h('p', { class: 'muted' }, 'None yet. The audience is waiting.')),
    h('div', { class: 'card chat-box' },
      h('h3', { class: 'display' }, '💬 What’s been said'),
      heard.length
        ? h('div', { class: 'chat-log', role: 'log', 'aria-label': 'Everything said tonight, newest at the bottom' }, heard.map((e) => chatLine(e, c)))
        : h('p', { class: 'muted' }, 'Nothing yet. What the characters, the System and your party say shows up here, so you can scroll back if you miss something.')),
  ];
}

// ---------------- roll sheet (pops over everything when the GM needs a roll)
function renderRollSheet(c) {
  const want = c ? view.rolls.find((r) => r.crawlerId === c.id) : null;
  if (rollSheet && (!want || want.id !== rollSheet.id)) {
    if (rollSheet.sent) {
      const done = rollSheet;
      // an auto roll stays up longer, so its "Auto-roll is on · Turn off" bar can be read and tapped
      // (and the 3D dice finish counting up first)
      if (!done.closing) { done.closing = true; setTimeout(() => closeRollSheet(done), Math.max(done.pad.auto() ? 4000 : 2200, done.pad.showing() + 1800)); }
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
    autoOption: true,
    onAutoChange: () => render(),
    purpose: want.purpose,
    color: CRAWLER_COLORS[Math.max(0, view.crawlers.findIndex((x) => x.id === c.id)) % CRAWLER_COLORS.length],
  });
  const due = view.autopilot?.deadlines.find((d) => d.crawlerId === c.id && d.what === 'roll');
  entry.el = h('div', { class: 'roll-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Roll the dice' }, h('div', { class: 'inner' }, h('h2', null, `${want.purpose === 'to-hit' || want.purpose === 'damage' ? attackLook({ name: want.label }).icon : want.purpose === 'evade' ? '🛡️' : skillIcon({ name: want.label })} ${want.purpose === 'damage' && want.crawlerId ? 'It hits! Roll damage' : 'Roll!'}`), due ? h('p', { class: 'ap-line' }, countdownEl(due)) : null, entry.pad.el));
  document.body.append(entry.el);
  rollSheet = entry;
  buzz([60, 40, 60]);
}
function closeRollSheet(entry) {
  entry.pad.destroy();
  entry.el.remove();
  if (rollSheet === entry) { rollSheet = null; render(); }
}

// ---------------- autopilot: its cards, and how long it waits for you
/** The card autopilot (or the GM) put up: read it, answer its question, Continue. */
function promptCard(c) {
  const p = view.prompt;
  const tone = toneOf(p);
  const out = [h('div', { class: 'muted small' }, `${tone.icon} ${tone.label}`), h('h3', { class: 'display', style: { fontSize: '1.35rem', margin: '2px 0' } }, p.title)];
  if (p.text) out.push(h('p', { class: 'prompt-text' }, p.text));
  if (p.question) {
    out.push(h('p', null, h('b', null, p.question)));
    const changing = answerEdit === p.id && p.changeable;
    if (!p.answer || changing) {
      if (answerPick.id !== `${p.id}:${changing}`) { answerPick.id = `${p.id}:${changing}`; answerPick.ids = new Set(changing ? p.answer.map((x) => x.id) : []); }
      const chosen = answerPick.ids;
      const here = view.crawlers.filter((x) => !x.absent);
      out.push(h('div', { class: 'check-list' }, here.map((x) => h('label', { class: 'check-opt' }, h('input', { type: 'checkbox', checked: chosen.has(x.id), onchange: (e) => { if (e.target.checked) chosen.add(x.id); else chosen.delete(x.id); e.target.blur(); } }), h('span', null, x.id === c.id ? `${x.name} (me)` : x.name)))));
      const answer = (ids) => { answerEdit = null; send({ type: 'answer', promptId: p.id, crawlerIds: ids, change: changing }).catch(() => {}); };
      out.push(h('div', { class: 'row' },
        btn(changing ? 'Fix the answer' : 'Send answer', () => answer([...chosen]), { class: 'primary' }),
        btn('Nobody', () => answer([]), { class: 'ghost' }),
        changing ? btn('Cancel', () => { answerEdit = null; render(); }, { class: 'ghost' }) : null));
    } else {
      out.push(h('p', { class: 'muted small' }, `${p.answeredBy ? `${p.answeredBy}: ` : ''}${p.answer.map((x) => x.name).join(', ') || 'nobody'}`));
      if (p.changeable) out.push(btn('✎ That’s wrong: change it', () => { answerEdit = p.id; render(); }, { class: 'ghost small' }));
    }
  }
  if (p.stations) {
    // a chase leg's roles: pick yours (the companions take what's left), then roll its check
    const mineOn = p.stations.find((x) => x.crew.some((m) => m.id === c.id));
    if (p.picking) out.push(h('p', null, h('b', null, mineOn ? `You’re on ${mineOn.label}. You can still switch.` : 'Pick your role for this leg:')));
    out.push(h('div', { class: 'roles-pick', role: 'group', 'aria-label': 'Roles for this leg' }, p.stations.map((x) => {
      const on = mineOn?.id === x.id;
      const crew = x.crew.map((m) => (m.id === c.id ? 'you' : m.name)).join(', ');
      const res = x.result ? ({ success: ' ✓', fail: ' ✗', empty: ' ∅' })[x.result] : '';
      return btn([h('b', null, `${x.label}${res}`), h('small', null, [x.check ? `${x.check} check` : '', x.text].filter(Boolean).join(' · ')), h('span', { class: 'crew' }, crew || (p.picking ? 'open' : 'nobody'))],
        () => send({ type: 'station-pick', promptId: p.id, crawlerId: c.id, stationId: on ? null : x.id }).catch(() => {}),
        { class: `role-btn${on ? ' primary' : ''}`, disabled: !p.picking || c.down, 'aria-pressed': on ? 'true' : 'false' });
    })));
  }
  if (p.results.length) out.push(h('div', { class: 'prompt-results' }, p.results.map((x) => h('span', { class: `pill ${x.success ? 'ok' : 'hot'}` }, `${x.name} ${x.total}: ${x.degreeName}`))));
  if (p.rolling.length) out.push(h('p', { class: 'muted small' }, `Rolling: ${p.rolling.join(', ')}`));
  const iReady = (p.readyIds || []).includes(c.id);
  if (p.continued) out.push(h('p', { class: 'muted small' }, '✓ On we go…'));
  else if (p.canContinue && iReady) out.push(h('p', { class: 'ready-line' }, `✓ You’re ready${p.waiting?.length ? ` · waiting on ${p.waiting.join(', ')}` : ''}`));
  else if (p.canContinue) {
    out.push(btn('✓ I’m ready', () => send({ type: 'continue', promptId: p.id }).catch(() => {}), { class: 'primary big-btn' }));
    if (p.ready?.length) out.push(h('p', { class: 'muted small' }, `Ready: ${p.ready.join(', ')}`));
  }
  return h('div', { class: `card prompt-card attn tone-${p.tone || 'system'}`, role: 'region', 'aria-label': tone.label }, out);
}

const DEADLINE_TEXT = { react: 'Autopilot takes the hit for you', roll: 'Autopilot rolls for you', act: 'The round moves on' };
function myDeadline(c) {
  const mineNow = (view.autopilot?.deadlines || []).filter((d) => d.crawlerId === c.id);
  return mineNow.length ? mineNow.reduce((a, b) => (b.until < a.until ? b : a)) : null;
}
const secsLeft = (until) => Math.max(0, Math.ceil((until - Date.now()) / 1000));
function countdownEl(d) {
  return h('span', { class: 'ap-count', 'data-until': String(d.until), 'data-what': d.what }, `🤖 ${DEADLINE_TEXT[d.what] || 'Autopilot moves on'} in ${secsLeft(d.until)} s`);
}
// One light timer while a countdown is on screen: it only rewrites those few words.
setInterval(() => {
  for (const el of document.querySelectorAll('.count-secs')) el.textContent = String(secsLeft(Number(el.dataset.until)));
  if (!view?.autopilot?.on) return;
  for (const el of document.querySelectorAll('.ap-count')) el.textContent = `🤖 ${DEADLINE_TEXT[el.dataset.what] || 'Autopilot moves on'} in ${secsLeft(Number(el.dataset.until))} s`;
}, 1000);

// ------------------------------------------------------------------ wiring
tabsEl.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; chatOpened = tab === 'feed'; window.scrollTo(0, 0); renderAll(); }));
window.addEventListener('pointerdown', unlock, { once: true });

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll(rollSheet ? '.roll-sheet button' : tour.active() ? '.tour button' : '#main button, #tabs:not([hidden]) button')),
  getInitialItem: (items) => items[0] || null,
});
