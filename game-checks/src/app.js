// Game checks: the page. Wires the checklist (items.js, model.js) to the family database (sync.js).
// The board streams live, so a tick on the phone or an upload from the Steam Deck shows up on
// every open device within a second or two.

import { applyVersionPills, REPO_VERSION } from '../../shared/version.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { createPullTracker } from '../../shared/pull-refresh-core.js';
import { SECS, GROUPS, ITEMS, DEFAULT_DONE } from './items.js';
import { nextDaily, nextWeekly, since, evAt, autoAt, isDone, untilText, parseSavedVariables, readGame, diagnosticsText, pickRec } from './model.js';
import { checklistKey, createStore, createDemoStore, isKey, makeCustomId, SECTIONS } from './sync.js';
import { CHECKLIST_DB } from './config.js';
import { demoTree } from './demo.js';
import { downloadDesktopShortcut, buildDesktopInstallCommand } from './shortcut.js';
import { hardRefresh, checkLiveVersion } from './refresh.js';
import { UPDATE_LINK, deckNeedsUpdate, deckSyncVersion, updateRoute } from './deck.js';

applyVersionPills();

// Controller support (Steam Deck browser, Fire TV pads): move between every visible
// control; A/✕ presses it, which ticks a checkbox or opens a section. The shared
// helper skips hidden ones and only polls while a controller is connected.
createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('header a, header button, header input, main summary, main input, main button, main a')),
  getInitialItem: (items) => items.find((el) => el.matches('#pass, .ck')) || items[0] || null,
  wrapRow: true,
  wrapColumn: false,
});

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get: (k) => { try { return localStorage.getItem(`gamechecks-${k}`); } catch { return null; } },
  set: (k, v) => { try { if (v == null) localStorage.removeItem(`gamechecks-${k}`); else localStorage.setItem(`gamechecks-${k}`, v); } catch { /* private mode */ } },
};
const demo = new URLSearchParams(location.search).has('demo');
const INSTALL = 'bash <(curl -fsSL https://birch-family.github.io/birch-family-project/game-checks/addon/install-steamdeck.sh)';
// Once the Deck is set up, this is all an update needs: no passcode, no game folder.
const UPDATE = '~/.config/warlocksixty/sync.sh update; ~/.config/warlocksixty/sync.sh status';

let store = null;
let checks = {};
let custom = [];
let game = null;
let gameErr = '';
let upload = null;
let deckAsk = 0; // when "Update the Deck now" was last pressed (server ms)
let localAsk = 0; // a press on this device that the database may not show (the Deck link)
let askBaseline = null; // the Deck's last answer time when this device pressed: anything newer answers it
let deckAnswer = null; // { at, msg, v }: the Deck's last answer
let lastSv = null;
let latest = null;
let link = '';
let last = null;
let nextReset = 0;
const pending = {};
let closed = new Set();
try { closed = new Set(JSON.parse(ls.get('closed') || '[]')); } catch { /* ignore */ }

// ---------- state from the database ----------
function applyTree(tree) {
  const t = tree || {};
  checks = {};
  for (const [id, v] of Object.entries(t.checks || {})) if (v && typeof v === 'object') checks[id] = { d: !!v.d, a: Number(v.a) || 0 };
  Object.assign(checks, pending);
  custom = Object.entries(t.custom || {})
    .filter(([, v]) => v && typeof v === 'object')
    .map(([id, v]) => ({ id, t: String(v.t || ''), s: SECTIONS.includes(v.s) ? v.s : 'once', a: Number(v.a) || 0, mine: true }))
    .sort((a, b) => a.a - b.a);
  deckAsk = Math.max(Number(t.cmd && t.cmd.update) || 0, localAsk);
  deckAnswer = t.deck && typeof t.deck === 'object' ? { at: Number(t.deck.at) || 0, msg: String(t.deck.msg || ''), v: String(t.deck.v || '') } : null;
  const g = t.game;
  upload = g && typeof g === 'object' ? { up: Number(g.up) || 0, dv: String(g.dv || '') } : null;
  if (g && typeof g.sv === 'string' && g.sv !== lastSv) {
    lastSv = g.sv;
    try { game = readGame(parseSavedVariables(g.sv)); gameErr = ''; } catch (e) { gameErr = e.message; }
  }
  if (!demo) ls.set('cache', JSON.stringify(t));
  render();
}

// A tick made on any device or in the in-game window: the newest one counts.
const recFor = (id) => pickRec(checks[id], game && game.checks && game.checks[id], DEFAULT_DONE[id]);
const allItems = () => ITEMS.concat(custom);
const done = (i, now) => isDone(i, recFor(i.id), game && game.ev, now);

// ---------- rendering ----------
function row(i, now) {
  const d = done(i, now);
  const id = esc(i.id);
  const ev = game && game.ev;
  const from = since(i, now);
  const tags = (i.v ? '<span class="tag v">verify</span>' : '') + (i.h ? '<span class="tag h">habit</span>' : '') + (autoAt(i, ev, now) ? '<span class="tag g">from game</span>' : '');
  const list = i.w ? `<span class="wl">${i.w.map((x, k) => `<span${i.ev && evAt(ev, i.ev[k], from) ? ' class="got"' : ''}>${esc(x)}</span>`).join('')}</span>` : '';
  const del = i.mine ? `<button type="button" class="del" data-del="${id}" aria-label="Delete ${esc(i.t)}">×</button>` : '<span></span>';
  return `<li class="${d ? 'done' : ''}"><input class="ck" type="checkbox" id="c-${id}" data-id="${id}"${d ? ' checked' : ''}><label for="c-${id}"><span class="t">${esc(i.t)}</span>${tags}${i.n ? `<span class="n">${esc(i.n)}</span>` : ''}${list}</label>${del}</li>`;
}

function render() {
  const now = Date.now();
  const items = allItems();
  const counts = {};
  $('list').innerHTML = SECS.map((sec) => {
    const its = items.filter((i) => i.s === sec.id);
    const d = its.filter((i) => done(i, now)).length;
    counts[sec.id] = [d, its.length];
    let body;
    if (sec.id === 'once') {
      const groups = GROUPS.map((g, k) => {
        const gi = its.filter((i) => !i.mine && i.g === k);
        return gi.length ? `<div class="grp"><h4>${esc(g)}</h4><ul>${gi.map((i) => row(i, now)).join('')}</ul></div>` : '';
      });
      const mine = its.filter((i) => i.mine);
      if (mine.length) groups.push(`<div class="grp"><h4>My tasks</h4><ul>${mine.map((i) => row(i, now)).join('')}</ul></div>`);
      body = `<div class="groups">${groups.join('')}</div>`;
    } else body = `<ul>${its.map((i) => row(i, now)).join('')}</ul>`;
    return `<section id="${sec.id}" class="${sec.id}"><details data-sec="${sec.id}"${closed.has(sec.id) ? '' : ' open'}><summary><h2>${esc(sec.name)}<span>${d}/${its.length}</span></h2></summary><p class="sub">${esc(sec.sub)}</p>${body}</details></section>`;
  }).join('');
  for (const [k, el, bar] of [['daily', 'sDaily', 'bDaily'], ['weekly', 'sWeekly', 'bWeekly'], ['once', 'sOnce', 'bOnce']]) {
    const [d, t] = counts[k];
    $(el).innerHTML = `${d}<small>/${t}</small>`;
    $(bar).style.width = `${t ? (d / t) * 100 : 0}%`;
  }
  renderGame(now);
  renderDeck(now);
  tick();
}

const when = (ms) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
};

function renderGame(now) {
  let text;
  if (!upload) text = 'Steam Deck: not linked yet. Open "Steam Deck: update the addon" below, then "First-time setup".';
  else text = `Steam Deck: ${game ? `${game.name}, saved in game ${when(game.updated * 1000)}` : 'no character yet'} · uploaded ${when(upload.up)}`;
  if (demo) text = `Sample progress, nothing here is saved. ${text}`;
  else if (link) text += ` · ${link}`;
  $('gstat').textContent = text;

  const warn = [];
  const diag = (game && game.diag) || {};
  // The Deck addon pill: the version published here (what the JB button in game should show),
  // with a tick once the Deck reports that same version, or the Deck's version while it catches up.
  const pill = $('addonPill');
  const onDeck = diag.addon ? String(diag.addon) : '';
  pill.classList.toggle('ok', !!(latest && onDeck === latest));
  pill.classList.toggle('behind', !!(latest && onDeck && onDeck !== latest));
  $('addonVer').textContent = `v${latest || $('addonVer').textContent.replace(/^v/, '')}${latest && onDeck === latest ? ' ✓' : ''}`;
  pill.title = `Latest Steam Deck addon published here: v${latest || '?'}. ${onDeck ? `Your Deck reports v${onDeck}.` : 'Your Deck hasn\'t reported a version yet.'} The JB minimap button in game shows the version installed.`;
  if (gameErr) warn.push(`Couldn't read the game data the Deck uploaded (${gameErr}).`);
  // The Deck is behind: say so at the top, with the update button, instead of only in the panel below.
  const behind = deckNeedsUpdate({ latest, onDeck });
  $('deckBanner').hidden = !behind;
  if (behind) $('deckBannerText').textContent = `Addon ${latest} is out; your Deck has ${onDeck}. It updates itself within a few hours of being on, or update it now.`;
  if (diag.iface && diag.toc && Number(diag.iface) !== Number(diag.toc)) warn.push(`WoW is now on interface ${diag.iface}, but the addon was built for ${diag.toc}. Tick "Load out of date AddOns" in game, and ask Claude to update it.`);
  if (/^checklist off/.test(diag.features || '')) warn.push('Checklist recording is switched off in the JB minimap menu in game, so nothing new will tick from the game.');
  const errs = Object.keys(diag.errs || {}).length;
  if (errs) warn.push(`The addon reported ${errs} error${errs > 1 ? 's' : ''}. Open Diagnostics at the bottom and tap Copy diagnostics, then paste it into your Claude chat.`);
  $('gwarn').hidden = !warn.length;
  $('gwarn').textContent = warn.join(' ');
  $('diagText').textContent = diagnosticsText({ game, upload, latest, now });
}

// ---------- "Update the Deck now" (the panel's button and the banner's) ----------
// Pressed on the Deck itself, once its sync script handles warlocksixty:// links, the page opens
// that link and the Deck updates at once. Anywhere else it asks through the family database and
// the Deck's listener answers. Either way the Deck's answer arrives in /deck.
let deckErr = '';
let deckNote = '';
const LINK_FALLBACK_MS = 20000;

function renderDeck(now = Date.now()) {
  const answered = !!(deckAnswer && deckAsk && (deckAnswer.at >= deckAsk || (askBaseline !== null && deckAnswer.at > askBaseline)));
  const waiting = deckAsk && !answered && now - deckAsk < 90000;
  let msg = deckErr;
  if (!msg && answered) msg = `The Deck answered ${when(deckAnswer.at)}: ${deckAnswer.msg}`;
  else if (!msg && waiting) msg = `Asked ${when(deckAsk)}. Waiting for the Deck…${deckNote ? ` ${deckNote}` : ''}`;
  else if (!msg && deckAsk) {
    const old = upload && deckSyncVersion(upload, deckAnswer) < 2;
    msg = `Asked ${when(deckAsk)}; no answer yet. The Deck picks it up as soon as it's on and online.${old ? ' Its sync script is older than this button: it updates itself within a few hours, or run the Konsole command below once.' : ''}`;
  }
  for (const [btnId, msgId, label] of [['updateNow', 'deckMsg', 'Update the Deck now'], ['deckBannerBtn', 'deckBannerMsg', 'Update the Deck']]) {
    $(btnId).disabled = !!waiting;
    $(btnId).textContent = waiting ? 'Asking the Deck…' : label;
    $(msgId).textContent = msg;
    $(msgId).hidden = !msg;
  }
}

async function askRemote() {
  try {
    await store.requestUpdate();
  } catch (err) {
    deckAsk = 0;
    localAsk = 0;
    deckErr = err.message === 'denied'
      ? "The family database doesn't allow this button yet: its rules need publishing again (see game-checks/README.md)."
      : "Couldn't reach the family database. Check your connection and try again.";
    renderDeck();
  }
}

// Open the Deck's link without leaving the page: a hidden frame, so the checklist stays open even
// if the browser can't open it.
function openDeckLink() {
  const f = document.createElement('iframe');
  f.hidden = true;
  f.src = UPDATE_LINK;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 5000);
}

async function askDeckUpdate() {
  deckErr = '';
  deckNote = '';
  askBaseline = deckAnswer ? deckAnswer.at : 0;
  deckAsk = Date.now();
  const route = demo ? 'remote' : updateRoute({ ua: navigator.userAgent, syncVersion: deckSyncVersion(upload, deckAnswer) });
  if (route === 'link') {
    localAsk = deckAsk;
    deckNote = 'Updating on this Deck. If the browser asks, allow it to open the Warlock Sixty link.';
    renderDeck();
    openDeckLink();
    // No answer from the link (blocked, or not handled yet): ask through the family database too.
    // The Deck runs one update at a time, so both arriving is harmless.
    setTimeout(() => {
      const answered = deckAnswer && deckAnswer.at > askBaseline;
      if (!answered && deckAsk === localAsk) { deckNote = 'Asking through the family database as well.'; renderDeck(); askRemote(); }
    }, LINK_FALLBACK_MS);
  } else {
    localAsk = 0;
    renderDeck();
    await askRemote();
  }
  // Show "no answer yet" once the wait is over, even if nothing else changes.
  setTimeout(() => renderDeck(), 91000);
}

$('updateNow').addEventListener('click', askDeckUpdate);
$('deckBannerBtn').addEventListener('click', askDeckUpdate);

function tick() {
  const now = Date.now();
  const nd = nextDaily(now);
  const nw = nextWeekly(now);
  if (nextReset && now >= nextReset) { nextReset = nd; render(); return; }
  nextReset = nd;
  const tf = { hour: 'numeric', minute: '2-digit' };
  $('rDaily').innerHTML = `Resets <strong>${esc(new Date(nd).toLocaleTimeString([], tf))}</strong> · in ${untilText(nd - now)}`;
  $('rWeekly').innerHTML = `Resets <strong>${esc(new Date(nw).toLocaleDateString([], { weekday: 'short' }))} ${esc(new Date(nw).toLocaleTimeString([], tf))}</strong> · in ${untilText(nw - now)}`;
}
setInterval(tick, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && store) render(); });

// ---------- writes ----------
const setStatus = (t) => { $('status').textContent = t; };

async function saveCheck(id, rec) {
  if (rec) checks[id] = rec; else delete checks[id];
  render();
  if (!rec) return;
  try {
    await store.setCheck(id, rec);
    delete pending[id];
  } catch {
    pending[id] = rec;
    setStatus("Couldn't save; it'll retry when you're back online.");
  }
}

async function flushPending() {
  for (const [id, rec] of Object.entries(pending)) {
    try { await store.setCheck(id, rec); delete pending[id]; } catch { return; }
  }
  setStatus('');
}
window.addEventListener('online', () => { if (store) flushPending(); });

function remember(entry) { last = entry; $('undo').disabled = false; }

$('list').addEventListener('change', (e) => {
  const id = e.target.dataset && e.target.dataset.id;
  if (!id) return;
  const item = allItems().find((i) => i.id === id);
  remember({ kind: 'check', id, was: !!(item && done(item, Date.now())) });
  saveCheck(id, { d: e.target.checked, a: Date.now() });
});

$('list').addEventListener('click', async (e) => {
  const id = e.target.dataset && e.target.dataset.del;
  if (!id) return;
  const c = custom.find((x) => x.id === id);
  if (!c) return;
  remember({ kind: 'del', c: { ...c }, prev: checks[id] ? { ...checks[id] } : null });
  custom = custom.filter((x) => x.id !== id);
  render();
  try { await store.deleteCustom(id); } catch { setStatus("Couldn't delete; try again."); }
});

$('list').addEventListener('toggle', (e) => {
  const k = e.target.dataset && e.target.dataset.sec;
  if (!k) return;
  if (e.target.open) closed.delete(k); else closed.add(k);
  ls.set('closed', JSON.stringify([...closed]));
}, true);

document.querySelectorAll('.stat').forEach((a) => a.addEventListener('click', () => {
  const dt = document.querySelector(`details[data-sec="${a.getAttribute('href').slice(1)}"]`);
  if (dt) dt.open = true;
}));

$('hide').addEventListener('click', (e) => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(on));
  document.body.classList.toggle('hide', on);
  ls.set('hide', on ? '1' : null);
});
if (ls.get('hide')) { $('hide').setAttribute('aria-pressed', 'true'); document.body.classList.add('hide'); }

$('undo').addEventListener('click', async () => {
  if (!last) return;
  const l = last;
  last = null;
  $('undo').disabled = true;
  if (l.kind === 'check') {
    // Put back what was showing, as a new manual record so it outranks the game's record either way.
    await saveCheck(l.id, { d: l.was, a: Date.now() });
  } else {
    custom.push(l.c);
    render();
    try { await store.setCustom(l.c.id, l.c); if (l.prev) await store.setCheck(l.c.id, l.prev); } catch { setStatus("Couldn't restore; try again."); }
  }
});

$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = $('addText').value.trim();
  if (!t) return;
  const c = { id: makeCustomId(), t, s: $('addSec').value, a: Date.now(), mine: true };
  custom.push(c);
  render();
  $('addText').value = '';
  $('addText').focus();
  try { await store.setCustom(c.id, c); } catch { setStatus("Couldn't save that task; try again."); }
});

async function copy(text, btn) {
  const label = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Select and copy it above'; }
  setTimeout(() => { btn.textContent = label; }, 2000);
}
$('cmd').textContent = UPDATE;
$('copyCmd').addEventListener('click', (e) => copy(UPDATE, e.currentTarget));
$('installCmd').textContent = INSTALL;
$('copyInstall').addEventListener('click', (e) => copy(INSTALL, e.currentTarget));
const SHORTCUT_CMD = buildDesktopInstallCommand({ url: location.href });
$('shortcutCmd').textContent = SHORTCUT_CMD;
$('copyShortcutCmd').addEventListener('click', (e) => copy(SHORTCUT_CMD, e.currentTarget));
$('saveShortcut').addEventListener('click', () => {
  const { filename } = downloadDesktopShortcut({ url: location.href });
  const msg = $('shortcutMsg');
  msg.textContent = `Downloaded ${filename}. Move it to your Desktop if needed, right-click it, and pick Add to Steam.`;
  msg.hidden = false;
});
$('copyDiag').addEventListener('click', (e) => copy($('diagText').textContent, e.currentTarget));

// ---------- hard refresh (Steam Deck kiosk & Home Screen app) & pull-to-refresh ----------
const refreshBtn = $('refreshBtn');
const pullIndicator = $('pullIndicator');
const pullText = $('pullText');
let refreshing = false;

function showPull(state, text, distance = 0) {
  if (!pullIndicator) return;
  pullIndicator.classList.toggle('pulling', state === 'pulling' || state === 'armed');
  pullIndicator.classList.toggle('armed', state === 'armed');
  pullIndicator.classList.toggle('refreshing', state === 'refreshing');
  pullIndicator.style.transform = state === 'pulling' || state === 'armed' ? `translate(-50%, ${distance - 40}px)` : '';
  if (text && pullText) pullText.textContent = text;
}

async function doHardRefresh() {
  if (refreshing) return;
  refreshing = true;
  const label = refreshBtn.textContent;
  refreshBtn.disabled = true;
  refreshBtn.textContent = '↻ Refreshing…';
  showPull('refreshing', 'Getting the latest…');
  try {
    await hardRefresh({ here: location.href });
  } catch {
    showPull('refreshing', 'No connection. Try again in a moment');
    setStatus("Couldn't reach the hub to refresh. Check your connection.");
    setTimeout(() => {
      showPull('idle', 'Pull to refresh');
      refreshBtn.disabled = false;
      refreshBtn.textContent = label;
      refreshing = false;
    }, 2500);
  }
}

refreshBtn.addEventListener('click', doHardRefresh);

if (pullIndicator) {
  const pull = createPullTracker({ trigger: 70, max: 110 });
  window.addEventListener('touchstart', (e) => {
    if (refreshing || e.touches.length !== 1) { pull.cancel(); return; }
    pull.start(e.touches[0].clientY, window.scrollY <= 0);
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 1) { pull.cancel(); showPull('idle'); return; }
    const r = pull.move(e.touches[0].clientY);
    if (!r.pulling) { if (!refreshing) showPull('idle'); return; }
    e.preventDefault();
    showPull(r.armed ? 'armed' : 'pulling', r.armed ? 'Release to refresh' : 'Pull to refresh', r.distance);
  }, { passive: false });
  const endPull = () => {
    if (pull.end()) doHardRefresh();
    else if (!refreshing) showPull('idle', 'Pull to refresh');
  };
  window.addEventListener('touchend', endPull);
  window.addEventListener('touchcancel', () => { pull.cancel(); if (!refreshing) showPull('idle', 'Pull to refresh'); });
}

$('leave').addEventListener('click', () => {
  ls.set('key', null);
  ls.set('cache', null);
  location.href = './';
});

// ---------- joining and starting ----------
function start() {
  $('setup').hidden = true;
  $('board').hidden = false;
  $('main').hidden = false;
  if (!demo) {
    try { const cached = JSON.parse(ls.get('cache') || 'null'); if (cached) applyTree(cached); else render(); } catch { render(); }
  }
  store.watch(applyTree, (s) => {
    link = { live: 'live', reconnecting: 'reconnecting…', denied: "database rules aren't published yet", 'no-stream': 'refresh to update' }[s] || '';
    if (s === 'live') flushPending();
    renderGame(Date.now());
  });
  fetch('addon/version.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
    if (j && j.addon) { latest = String(j.addon); renderGame(Date.now()); }
  }).catch(() => {});
  checkLiveVersion({ current: REPO_VERSION }).then((live) => {
    if (live && !refreshing) {
      refreshBtn.textContent = `↻ Update to ${live}`;
      refreshBtn.classList.add('update-ready');
    }
  }).catch(() => {});
}

function showSetup(msg) {
  $('setup').hidden = false;
  $('board').hidden = true;
  $('main').hidden = true;
  if (msg) $('joinMsg').textContent = msg;
}

let candidate = null;
$('join').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('startBtn').hidden = true;
  $('joinBtn').disabled = true;
  $('joinMsg').textContent = 'Checking…';
  try {
    const key = await checklistKey($('pass').value);
    const s = createStore({ db: CHECKLIST_DB, key });
    if (await s.exists()) {
      ls.set('key', key);
      store = s;
      start();
    } else {
      candidate = { key, s };
      $('joinMsg').textContent = 'No checklist uses this passcode yet. Check the spelling, or start a new one.';
      $('startBtn').hidden = false;
    }
  } catch (err) {
    $('joinMsg').textContent = err.message === 'denied'
      ? "The checklist isn't switched on yet: its database rules need publishing (see game-checks/README.md)."
      : "Couldn't reach the family database. Check your connection and try again.";
  } finally {
    $('joinBtn').disabled = false;
  }
});

$('startBtn').addEventListener('click', async () => {
  if (!candidate) return;
  try {
    await candidate.s.create();
    ls.set('key', candidate.key);
    store = candidate.s;
    start();
  } catch (err) {
    $('joinMsg').textContent = err.message === 'denied'
      ? "The checklist isn't switched on yet: its database rules need publishing (see game-checks/README.md)."
      : "Couldn't start it. Check your connection and try again.";
  }
});

if (demo) {
  store = createDemoStore(demoTree());
  $('leave').textContent = 'Leave the preview';
  start();
} else {
  const key = ls.get('key');
  if (isKey(key)) {
    store = createStore({ db: CHECKLIST_DB, key });
    start();
  } else showSetup();
}
