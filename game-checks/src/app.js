// Game checks: the page. Wires the checklist (items.js, model.js) to the family database (sync.js).
// The board streams live, so a tick on the phone or an upload from the Steam Deck shows up on
// every open device within a second or two.

import { applyVersionPills, REPO_VERSION } from '../../shared/version.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { navigateSafely, registerPageCleanup } from '../../shared/page-nav.js';
import { createPullTracker } from '../../shared/pull-refresh-core.js';
import { SECS, GROUPS, ITEMS, DEFAULT_DONE } from './items.js';
import { nextDaily, nextWeekly, since, evAt, autoAt, isDone, untilText, parseSavedVariables, readGame, diagnosticsText, pickRec, deckVersionState, deckRequestState, moonclothState, formatCopper, itemAhMetrics, profitSummary, undercutItems, formatUndercut, recapView, reviewView, playedText } from './model.js';
import { checklistKey, createStore, createDemoStore, isKey, makeCustomId, cleanCustom, cleanLog, isCustomId, parseAhList, MAX_LOGS, MAX_LOG_CHARS, SECTIONS } from './sync.js';
import { CHECKLIST_DB } from './config.js';
import { demoTree } from './demo.js';
import { downloadDesktopShortcut, buildDesktopInstallCommand, buildLaunchOptions, CRASH_LOG_COMMAND } from './shortcut.js';
import { hardRefresh, refreshInPlace, checkLiveVersion, cacheBustUrl, stripRefreshParam } from './refresh.js';

// Clean any temporary cache-buster param left by a one-tap hard refresh.
const cleanUrl = stripRefreshParam(location.href);
if (cleanUrl && history && history.replaceState) {
  try { history.replaceState(null, '', cleanUrl); } catch { /* ignore */ }
}

applyVersionPills();

// Controller support (Steam Deck browser, Fire TV pads): move between every visible
// control; A/✕ presses it, which ticks a checkbox or opens a section. The shared
// helper skips hidden ones and only polls while a controller is connected. On the Deck this page
// stays open behind WoW, so it doesn't read the controller there (sleepWhenAway).
const nav = createGamepadMenuNav({
  getItems: () => {
    const modal = document.getElementById('profitModal');
    if (modal && !modal.hidden) return Array.from(modal.querySelectorAll('button, a'));
    return Array.from(document.querySelectorAll('header a, header button, header input, main summary, main input, main textarea, main select, main button, main a'));
  },
  getInitialItem: (items) => items.find((el) => el.matches('#pass, .ck')) || items[0] || null,
  wrapRow: true,
  wrapColumn: false,
  sleepWhenAway: true,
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
let stopWatch = null;
let checks = {};
let custom = [];
let sharedLogs = [];
let localLogs = []; // saved on this device, not (yet) in the database
let game = null;
let gameErr = '';
let upload = null;
let deckAsk = 0; // when "Update the Deck now" was last pressed (server ms)
let deckAnswer = null; // { at, msg, v }: the Deck's last answer
let askedThisSession = false;
let lastSv = null;
let latest = ($('addonVer') && $('addonVer').textContent || '').replace(/^v/i, '').replace(/\s*✓$/, '').trim() || null;
let lastVersionFetch = 0;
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
    .map(([id, v]) => {
      const clean = cleanCustom(v);
      return clean ? { id, ...clean, mine: true } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.a - b.a);
  deckAsk = Number(t.cmd && t.cmd.update) || 0;
  deckAnswer = t.deck && typeof t.deck === 'object' ? { at: Number(t.deck.at) || 0, msg: String(t.deck.msg || ''), v: String(t.deck.v || '') } : null;
  const g = t.game;
  upload = g && typeof g === 'object' ? { up: Number(g.up) || 0, dv: String(g.dv || '') } : null;
  if (g && typeof g.sv === 'string' && g.sv !== lastSv) {
    lastSv = g.sv;
    try { game = readGame(parseSavedVariables(g.sv)); gameErr = ''; } catch (e) { gameErr = e.message; }
  }
  sharedLogs = Object.entries(t.logs || {})
    .map(([id, v]) => { const l = isCustomId(id) && cleanLog(v); return l ? { id, ...l } : null; })
    .filter(Boolean);
  renderLogs();
  if (!demo) ls.set('cache', JSON.stringify(t));
  render();
}

// A tick made on any device or in the in-game window: the newest one counts.
const recFor = (id) => pickRec(checks[id], game && game.checks && game.checks[id], DEFAULT_DONE[id]);
const profitItems = () => ((game && game.profits) || []).map((p) => {
  const netRev = (Number(p.cost) || 0) + (Number(p.profit) || 0);
  return {
    id: p.id,
    itemId: p.itemId,
    profitItem: true,
    s: 'daily',
    t: `Craft: ${p.name} (+${formatCopper(p.profit)})`,
    n: `Cost ${formatCopper(p.cost)} · Rev ${formatCopper(netRev)}${p.demand ? ` · ${p.demand}` : ''} · ${p.prof}`,
    ah: p.ah,
  };
});
const allItems = () => ITEMS.concat(profitItems(), custom);
const done = (i, now) => {
  if (i.id === 'mooncloth' && game && game.mooncloth && game.mooncloth.known) {
    const mc = moonclothState(game.mooncloth, now);
    if (mc.status === 'on-cd') {
      const rec = recFor(i.id);
      if (rec && rec.d === false && (rec.a || 0) > (game.mooncloth.checkedAt || 0) * 1000) return false;
      return true;
    }
    return false;
  }
  return isDone(i, recFor(i.id), game && game.ev, now);
};

// ---------- rendering ----------
function row(i, now) {
  const d = done(i, now);
  const id = esc(i.id);
  const ev = game && game.ev;
  const from = since(i, now);
  const mc = i.id === 'mooncloth' && game && game.mooncloth ? moonclothState(game.mooncloth, now) : null;
  const mcTag = mc && mc.status === 'soon' ? `<span class="tag v">${esc(mc.label)}</span>`
    : mc && mc.status === 'ready' ? '<span class="tag g">ready</span>'
    : mc && mc.status === 'on-cd' ? `<span class="tag h">${esc(mc.label)}</span>` : '';
  const tags = (i.ah && i.ah.length ? '<span class="tag ah">AH list</span>' : '') + (i.v ? '<span class="tag v">verify</span>' : '') + (i.h ? '<span class="tag h">habit</span>' : '') + (autoAt(i, ev, now) ? '<span class="tag g">from game</span>' : '') + mcTag;
  const sub = i.profitItem ? null : (i.w && i.w.length ? i.w : (i.ah && i.ah.length ? i.ah : null));
  const list = sub ? `<span class="wl">${sub.map((x, k) => `<span${i.ev && evAt(ev, i.ev[k], from) ? ' class="got"' : ''}>${esc(x)}</span>`).join('')}</span>` : '';
  const del = i.mine ? `<button type="button" class="del" data-del="${id}" aria-label="Delete ${esc(i.t)}">×</button>` : '<span></span>';
  let metrics = '';
  if (i.profitItem) {
    const m = itemAhMetrics(game && game.ahItems, i.itemId, now);
    const pCls = m.profit > 0 ? 'm-pos' : m.profit < 0 ? 'm-neg' : '';
    const pTxt = m.profit > 0 ? `+${formatCopper(m.profit)}` : m.profit < 0 ? formatCopper(m.profit) : '0g';
    const ucPill = m.undercutBy > 0
      ? `<span class="m-pill m-undercut" title="Yours: ${esc(formatCopper(m.myPrice))} · Lowest: ${esc(formatCopper(Math.max(0, m.myPrice - m.undercutBy)))}">Undercut <b>${esc(formatUndercut(m.undercutQty, m.undercutBy))}</b></span>`
      : '';
    metrics = `<span class="ah-metrics" title="My AH today: ${m.active} active, ${m.sold} sold, Made ${esc(formatCopper(m.rev))}, Est. cost ${esc(formatCopper(m.cost))}">`
      + `<span class="m-pill${m.active > 0 ? ' m-active' : ''}">Active <b>${m.active}</b></span>`
      + `<span class="m-pill">Sold today <b>${m.sold}</b></span>`
      + `<span class="m-pill ${pCls}">Profit <b>${esc(pTxt)}</b></span>`
      + ucPill
      + '</span>';
  }
  return `<li class="${d ? 'done' : ''}"><input class="ck" type="checkbox" id="c-${id}" data-id="${id}"${d ? ' checked' : ''}><label for="c-${id}"><span class="t">${esc(i.t)}</span>${tags}${metrics}${i.n ? `<span class="n">${esc(i.n)}</span>` : ''}${list}</label>${del}</li>`;
}

function shortDay(dayKey, todayKey) {
  if (dayKey === todayKey) return 'Today';
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(dayKey);
  return m ? `${Number(m[1])}/${Number(m[2])}` : dayKey.slice(-5);
}

function signedCopper(c) {
  const n = Number(c) || 0;
  if (n > 0) return `+${formatCopper(n)}`;
  if (n < 0) return formatCopper(n);
  return '0g';
}

function shortCalloutName(name, maxLen) {
  const s = String(name || '');
  return s.length <= maxLen ? s : `${s.slice(0, maxLen - 1)}…`;
}

function renderProfitChartSvg(days, todayKey) {
  if (!days.length || days.every((d) => d.spent === 0 && d.made === 0)) {
    return '<p class="profit-empty">No AH activity tracked yet. Buy mats, post auctions, or loot AH sales in game, then /reload to sync your daily profit chart.</p>';
  }
  const W = 720;
  const H = 316;
  const padL = 64;
  const padR = 42;
  const padT = 82;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  let maxPos = 0;
  let maxNeg = 0;
  for (const d of days) {
    if (d.made > maxPos) maxPos = d.made;
    if (d.profit > maxPos) maxPos = d.profit;
    if (d.spent > maxNeg) maxNeg = d.spent;
    if (d.profit < 0 && -d.profit > maxNeg) maxNeg = -d.profit;
  }
  const span = Math.max(10000, maxPos + maxNeg);
  let posH;
  let negH;
  if (maxPos > 0 && maxNeg > 0) {
    posH = Math.max(44, Math.min(plotH - 44, Math.round(plotH * (maxPos / span))));
    negH = plotH - posH;
  } else if (maxPos > 0) {
    posH = plotH;
    negH = 0;
  } else {
    posH = 0;
    negH = plotH;
  }
  const zeroY = padT + posH;
  const slotW = plotW / days.length;
  const barW = Math.max(8, Math.min(22, Math.floor((slotW - 16) / 2)));
  const gap = 4;
  const groupW = barW * 2 + gap;
  const nameMax = days.length <= 7 ? 19 : (days.length <= 10 ? 14 : 11);

  const tierYs = [padT - 12, padT - 42, padT - 68];
  const tierRight = [-Infinity, -Infinity, -Infinity];
  const calloutParts = [];

  const bars = days.map((d, idx) => {
    const sx = padL + idx * slotW;
    const xFlow = sx + (slotW - groupW) / 2;
    const xProf = xFlow + barW + gap;
    const parts = [];

    // Left bar column: Revenue going UP (positive) and Cost going DOWN (negative) on the same vertical line.
    if (d.made > 0 && posH > 0) {
      const h = Math.max(2, Math.round((d.made / Math.max(1, maxPos)) * posH));
      parts.push(`<rect x="${xFlow.toFixed(1)}" y="${(zeroY - h).toFixed(1)}" width="${barW}" height="${h}" rx="2" fill="var(--made)"><title>${esc(d.day)} · Revenue: +${esc(formatCopper(d.made))}</title></rect>`);
    }
    if (d.spent > 0 && negH > 0) {
      const h = Math.max(2, Math.round((d.spent / Math.max(1, maxNeg)) * negH));
      parts.push(`<rect x="${xFlow.toFixed(1)}" y="${zeroY.toFixed(1)}" width="${barW}" height="${h}" rx="2" fill="var(--spent)"><title>${esc(d.day)} · Cost: -${esc(formatCopper(d.spent))}</title></rect>`);
    }

    // Right bar column: Net Profit stacked with top contributor chunk + leader line + callout label.
    if (d.profit > 0 && posH > 0) {
      const totalH = Math.max(3, Math.round((d.profit / Math.max(1, maxPos)) * posH));
      const hasTop = Boolean(d.topName && d.topProfit > 0);
      const topVal = hasTop ? Math.min(d.profit, d.topProfit) : 0;
      const topH = hasTop ? Math.max(3, Math.min(totalH, Math.round((topVal / Math.max(1, d.profit)) * totalH))) : 0;
      const otherH = Math.max(0, totalH - topH);
      const barTopY = zeroY - totalH;
      const topTip = hasTop ? ` · Top: ${d.topName} (+${formatCopper(d.topProfit)})` : '';
      if (otherH > 0) {
        parts.push(`<rect x="${xProf.toFixed(1)}" y="${(zeroY - otherH).toFixed(1)}" width="${barW}" height="${otherH}" rx="2" fill="var(--fel)"><title>${esc(d.day)} · Net Profit: +${esc(formatCopper(d.profit))}${esc(topTip)}</title></rect>`);
      }
      if (topH > 0) {
        parts.push(`<rect x="${xProf.toFixed(1)}" y="${barTopY.toFixed(1)}" width="${barW}" height="${topH}" rx="2" fill="var(--top)"><title>${esc(d.day)} · Top contributor: ${esc(d.topName)} (+${esc(formatCopper(d.topProfit))})</title></rect>`);
        const cx = xProf + barW / 2;
        const shortNm = shortCalloutName(d.topName, nameMax);
        const valTxt = `(+${formatCopper(d.topProfit)})`;
        const estW = Math.max(shortNm.length, valTxt.length) * 5.8 + 10;
        const lx = Math.max(padL + estW / 2, Math.min(W - padR - estW / 2, cx));
        let tier = 0;
        let foundTier = -1;
        for (let t = 0; t < tierYs.length; t += 1) {
          if (tierRight[t] + 6 <= lx - estW / 2) { foundTier = t; break; }
        }
        if (foundTier >= 0) {
          tier = foundTier;
        } else {
          tier = tierRight[0] <= tierRight[1] ? 0 : 1;
          if (tierRight[2] < tierRight[tier]) tier = 2;
        }
        tierRight[tier] = lx + estW / 2;
        const valY = tierYs[tier];
        const nameY = valY - 12;
        const lineEndY = valY + 4;
        const pts = Math.abs(lx - cx) < 2
          ? `${cx.toFixed(1)},${barTopY.toFixed(1)} ${cx.toFixed(1)},${lineEndY.toFixed(1)}`
          : `${cx.toFixed(1)},${barTopY.toFixed(1)} ${cx.toFixed(1)},${(lineEndY + 5).toFixed(1)} ${lx.toFixed(1)},${lineEndY.toFixed(1)}`;
        calloutParts.push(
          `<polyline class="callout-line" points="${pts}" />`
          + `<circle class="callout-dot" cx="${cx.toFixed(1)}" cy="${barTopY.toFixed(1)}" r="2.5" />`
          + `<text class="callout-name" x="${lx.toFixed(1)}" y="${nameY.toFixed(1)}" text-anchor="middle"><title>${esc(d.topName)} (+${esc(formatCopper(d.topProfit))})</title>${esc(shortNm)}</text>`
          + `<text class="callout-val" x="${lx.toFixed(1)}" y="${valY.toFixed(1)}" text-anchor="middle">${esc(valTxt)}</text>`,
        );
      }
    } else if (d.profit < 0 && negH > 0) {
      const h = Math.max(2, Math.round(((-d.profit) / Math.max(1, maxNeg)) * negH));
      const topTip = d.topName && d.topProfit > 0 ? ` · Top seller: ${d.topName} (+${formatCopper(d.topProfit)})` : '';
      parts.push(`<rect x="${xProf.toFixed(1)}" y="${zeroY.toFixed(1)}" width="${barW}" height="${h}" rx="2" fill="var(--red)"><title>${esc(d.day)} · Net Loss: ${esc(formatCopper(d.profit))}${esc(topTip)}</title></rect>`);
    }

    const lbl = shortDay(d.day, todayKey);
    parts.push(`<text x="${(sx + slotW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(lbl)}</text>`);
    return parts.join('');
  }).join('');

  const topLbl = maxPos > 0 ? `<text x="${padL - 8}" y="${padT + 4}" text-anchor="end">+${esc(formatCopper(maxPos))}</text>` : '';
  const minLbl = maxNeg > 0 ? `<text x="${padL - 8}" y="${padT + plotH + 4}" text-anchor="end">-${esc(formatCopper(maxNeg))}</text>` : '';
  return `<svg class="profit-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily AH revenue up, cost down, and net profit bar chart with top profit contributor callouts">`
    + `<line class="axis-line" x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" />`
    + `<line class="zero-line" x1="${padL}" y1="${zeroY}" x2="${W - padR}" y2="${zeroY}" />`
    + topLbl
    + `<text x="${padL - 8}" y="${zeroY + 4}" text-anchor="end">0g</text>`
    + minLbl + bars + calloutParts.join('') + '</svg>';
}

function renderUndercutBanner(ahItems, excludeItemIds = null, heading = 'Undercut active auctions') {
  const list = undercutItems(ahItems, excludeItemIds);
  if (!list.length) return '';
  const rowsHtml = list.map((u) => `<li><span><b>${esc(u.name)}</b> <span class="uc-prices">(${u.active} active · Yours ${esc(formatCopper(u.myPrice))} vs Low ${esc(formatCopper(u.lowestPrice))})</span></span><span class="uc-amt">${esc(formatUndercut(u.undercutQty, u.undercutBy))}</span></li>`).join('');
  return `<div class="undercut-banner" role="status"><div class="undercut-banner-title">${esc(heading)} (${list.length})</div><ul class="undercut-list">${rowsHtml}</ul></div>`;
}

function renderProfitModal(now = Date.now()) {
  const modal = $('profitModal');
  if (!modal || modal.hidden) return;
  const sum = profitSummary(game && game.ahDays, now, 14);
  const kpi = (title, s, extra = '') => {
    const cls = s.profit > 0 ? 'pos' : s.profit < 0 ? 'neg' : '';
    return `<div class="profit-kpi"><h3>${esc(title)}</h3><div class="kpi-net ${cls}">${esc(signedCopper(s.profit))}</div>`
      + `<p class="kpi-sub">Made ${esc(formatCopper(s.made))} · Spent ${esc(formatCopper(s.spent))} · ${s.sold} sold</p>${extra}</div>`;
  };
  const todayTop = sum.today.topName && sum.today.topProfit > 0
    ? `<p class="kpi-top">Top: <b>${esc(sum.today.topName)}</b> (${esc(signedCopper(sum.today.topProfit))})</p>`
    : '';
  $('profitKpis').innerHTML = kpi(`Today (${sum.todayKey})`, sum.today, todayTop)
    + kpi('Last 7 days', sum.last7)
    + kpi(`All tracked (${sum.days.length}d)`, sum.all);
  $('profitChart').innerHTML = renderProfitChartSvg(sum.days, sum.todayKey);
  if (!sum.days.length) {
    $('profitTable').innerHTML = '';
    return;
  }
  const rowsHtml = [...sum.days].reverse().map((d) => {
    const pCls = d.profit > 0 ? 'c-pos' : d.profit < 0 ? 'c-neg' : '';
    const topCell = d.topName
      ? `<td class="c-top"><b>${esc(d.topName)}</b> <span>(${esc(signedCopper(d.topProfit))})</span></td>`
      : '<td class="c-top">—</td>';
    return `<tr><td>${esc(d.day === sum.todayKey ? `${d.day} (Today)` : d.day)}</td>`
      + `<td class="c-made">${esc(formatCopper(d.made))}</td>`
      + `<td class="c-spent">${esc(formatCopper(d.spent))}</td>`
      + `<td class="${pCls}">${esc(signedCopper(d.profit))}</td>`
      + `<td>${d.sold}</td>${topCell}</tr>`;
  }).join('');
  $('profitTable').innerHTML = renderUndercutBanner(game && game.ahItems)
    + `<table class="profit-table"><thead><tr><th>Day</th><th>Rev</th><th>Cost</th><th>Profit</th><th>Sold</th><th>Top item</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
}

function openProfitModal() {
  const modal = $('profitModal');
  if (!modal) return;
  modal.hidden = false;
  renderProfitModal();
  if ($('closeProfitModal')) $('closeProfitModal').focus();
}

function closeProfitModal() {
  const modal = $('profitModal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  const btn = $('profitTrackerBtn');
  if (btn) btn.focus();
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
    } else if (sec.id === 'daily') {
      const regular = its.filter((i) => !i.profitItem);
      const pOpen = its.filter((i) => i.profitItem && !done(i, now));
      const pDone = its.filter((i) => i.profitItem && done(i, now));
      const pTotal = pOpen.length + pDone.length;
      const pCount = pTotal ? `<span>${pOpen.length} open · ${pDone.length} done</span>` : '';
      const pList = pTotal
        ? `<ul>${pOpen.concat(pDone).map((i) => row(i, now)).join('')}</ul>`
        : '<p class="profit-empty">Run an Auctionator Full Scan in game to populate your top 10 crafts.</p>';
      const profitIds = new Set(pOpen.concat(pDone).map((i) => i.itemId).filter(Boolean));
      body = `<ul>${regular.map((i) => row(i, now)).join('')}</ul>`
        + `<div class="profit-head"><h4>AH Craft Profits${pCount}</h4><button type="button" id="profitTrackerBtn" class="profit-btn">Profit tracker</button></div>`
        + renderUndercutBanner(game && game.ahItems, profitIds, 'Other undercut active auctions')
        + pList;
    } else body = `<ul>${its.map((i) => row(i, now)).join('')}</ul>`;
    return `<section id="${sec.id}" class="${sec.id}"><details data-sec="${sec.id}"${closed.has(sec.id) ? '' : ' open'}><summary><h2>${esc(sec.name)}<span>${d}/${its.length}</span></h2></summary><p class="sub">${esc(sec.sub)}</p>${body}</details></section>`;
  }).join('');
  for (const [k, el, bar] of [['daily', 'sDaily', 'bDaily'], ['weekly', 'sWeekly', 'bWeekly'], ['once', 'sOnce', 'bOnce']]) {
    const [d, t] = counts[k];
    $(el).innerHTML = `${d}<small>/${t}</small>`;
    $(bar).style.width = `${t ? (d / t) * 100 : 0}%`;
  }
  renderRecap();
  renderReviews();
  renderGame(now);
  renderDeck(now);
  renderProfitModal(now);
  tick();
}

const when = (ms) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
};

// ---------- play sessions (the addon's Recap.lua) ----------
function renderRecap() {
  const chars = recapView(game && game.diag && game.diag.recap);
  $('recap').hidden = !chars.length;
  if (!chars.length) return;
  const last = chars[0].sessions[0];
  $('recapHead').textContent = `Last session: ${chars[0].name}, ${playedText(last.played)}, ${formatCopper(last.goldHour)} an hour`;
  const perHour = (n) => Math.round(n).toLocaleString();
  $('recapBody').innerHTML = chars.map((c) => {
    const s = c.sessions[0];
    const stats = [
      ['Played', playedText(s.played)],
      ['Earned', `${formatCopper(s.gold)}<small>${formatCopper(s.goldHour)}/h</small>`],
      ...(s.xp ? [['Experience', `${perHour(s.xp)}<small>${perHour(s.xpHour)}/h</small>`]] : []),
      ...(s.to > s.from && s.from ? [['Level', `${s.from} → ${s.to}`]] : []),
      ['Deaths', String(s.deaths)],
    ];
    const part = (title, rows) => (rows.length ? `<div><h4>${title}</h4><ul>${rows.map((r) => `<li>${r}</li>`).join('')}</ul></div>` : '');
    const older = c.sessions.slice(1).map((o) => `${esc(when(o.end))}<span>${playedText(o.played)} · ${formatCopper(o.goldHour)}/h${o.xp ? ` · ${perHour(o.xpHour)} xp/h` : ''}</span>`);
    return `<section class="recap-char"><h3>${esc(c.name)}<span>${esc(when(s.end))}</span></h3>
      <dl>${stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <div class="recap-parts">
        ${part('Best spots', s.spots.map((p) => `${esc(p.name)}<span>${p.goldHour === null ? '' : `${formatCopper(p.goldHour)}/h · `}${playedText(p.played)}</span>`))}
        ${part('Best drops', s.drops.map((d) => `<b>${esc(d.name)}${d.count > 1 ? ` x${d.count}` : ''}</b><span>${formatCopper(d.worth)}</span>`))}
        ${part('What killed you', s.killers.map((k) => `${esc(k.name)}<span>${esc(k.where)}</span>`))}
        ${part('Earlier', older)}
      </div></section>`;
  }).join('');
}

// ---------- Healthstone reviews (the addon's Stones.lua) ----------
function renderReviews() {
  const v = reviewView(game && game.diag && game.diag.reviews);
  $('reviews').hidden = !v;
  if (!v) return;
  $('reviewsHead').textContent = v.rated
    ? `Healthstone reviews: ${v.average.toFixed(1)} out of 5 stars, from ${v.rated}`
    : 'Healthstone reviews: feedback, no stars yet';
  $('reviewsBody').innerHTML = `<ul>${v.list.map((r) => `<li><div><b>${r.stars === null ? 'Feedback' : `${r.stars} / 5 stars`}</b> · ${esc(r.name)}</div><span>${esc([r.zone, when(r.t)].filter(Boolean).join(' · '))}</span><q>${esc(r.text)}</q></li>`).join('')}</ul>`;
}

function renderGame(now) {
  let text;
  if (!upload) text = 'Steam Deck: not linked yet. Open "Steam Deck: update the addon" below, then "First-time setup".';
  else text = `Steam Deck: ${game ? `${game.name}, saved in game ${when(game.updated * 1000)}` : 'no character yet'} · uploaded ${when(upload.up)}`;
  if (demo) text = `Sample progress, nothing here is saved. ${text}`;
  else if (link) text += ` · ${link}`;
  $('gstat').textContent = text;

  const warn = [];
  const diag = (game && game.diag) || {};
  const dv = deckVersionState({ latest, game, deckAnswer });
  // The Deck addon pill: the version published here, green with ✓ once the Deck's installed
  // version (from sync.sh or SavedVariables) matches or exceeds it, gold when an update is ready.
  const pill = $('addonPill');
  pill.classList.toggle('ok', dv.upToDate);
  pill.classList.toggle('behind', dv.needsUpdate);
  $('addonVer').textContent = `v${dv.latest || $('addonVer').textContent.replace(/^v/i, '').replace(/\s*✓$/, '').trim()}${dv.upToDate ? ' ✓' : ''}`;
  const deckNote = dv.installed
    ? `Installed on Deck: v${dv.installed}${dv.reloadPending ? ` (last WoW save: v${dv.savedAddon} — /reload or restart WoW if still running the older copy)` : ''}.`
    : 'Your Deck hasn\'t reported a version yet.';
  pill.title = `Latest Steam Deck addon published here: v${dv.latest || '?'}. ${deckNote} The JB minimap button in game shows the version loaded.`;
  if (gameErr) {
    warn.push(Number(upload && upload.dv) < 8
      ? "The game's save file is too big for the Deck's old sync script, so only part of it arrived. Press \"Update the Deck now\" below: the Deck gets the new script and sends it again."
      : `Couldn't read the game data the Deck uploaded (${gameErr}).`);
  }
  if (diag.iface && diag.toc && Number(diag.iface) !== Number(diag.toc)) warn.push(`WoW is now on interface ${diag.iface}, but the addon was built for ${diag.toc}. Tick "Load out of date AddOns" in game, and ask Claude to update it.`);
  if (/^checklist off/.test(diag.features || '')) warn.push('Checklist recording is switched off in the JB minimap menu in game, so nothing new will tick from the game.');
  const errs = Object.keys(diag.errs || {}).length;
  if (errs) warn.push(`The addon reported ${errs} error${errs > 1 ? 's' : ''}. Open Diagnostics at the bottom and tap Copy diagnostics, then paste it into your Claude chat.`);
  $('gwarn').hidden = !warn.length;
  $('gwarn').textContent = warn.join(' ');
  $('diagText').textContent = diagnosticsText({ game, upload, latest: dv.latest, deckAnswer, now });
}

// ---------- "Update the Deck now" ----------
let deckErr = '';
function renderDeck(now = Date.now()) {
  const dv = deckVersionState({ latest, game, deckAnswer });
  const state = deckRequestState({ ask: deckAsk, deckAnswer, now });
  const answered = state === 'done';
  const waiting = state === 'asking' || state === 'working';
  const recentAsk = deckAsk && (now - deckAsk < 5 * 60 * 1000);
  const label = state === 'working' ? 'Updating the Deck…' : state === 'asking' ? 'Asking the Deck…' : 'Update the Deck now';
  for (const b of [$('updateNow'), $('updateNowTop')]) {
    if (!b) continue;
    b.disabled = !!waiting;
    b.textContent = label;
  }
  let msg = deckErr;
  if (!msg && answered) msg = `The Deck answered ${when(deckAnswer.at)}: ${deckAnswer.msg}`;
  else if (!msg && state === 'working') msg = `The Deck heard it ${when(deckAnswer.at)} and is updating…`;
  else if (!msg && state === 'asking') msg = `Asked ${when(deckAsk)}. Waiting for the Deck…`;
  else if (!msg && state === 'stalled') msg = `The Deck heard it ${when(deckAnswer.at)} but hasn't said how the update went. Try again in a minute.`;
  else if (!msg && deckAsk) {
    const old = upload && Number(upload.dv) < 2;
    msg = `Asked ${when(deckAsk)}; no answer yet. The Deck picks it up as soon as it's on and online.${old ? ' Its sync script is older than this button: it updates itself within a few hours, or run the Konsole command below once.' : ''}`;
  }
  $('deckMsg').textContent = msg;
  $('deckMsg').hidden = !msg;

  // Conditional top update banner: appears right below the Deck status line whenever the Deck
  // actually needs an addon update (or while an update request is in flight / just completed).
  const banner = $('deckBanner');
  if (!banner) return;
  const showBanner = !!(dv.needsUpdate || waiting || deckErr || (askedThisSession && answered));
  banner.hidden = !showBanner;
  if (!showBanner) return;
  const isOk = !dv.needsUpdate && dv.upToDate && !waiting && !deckErr;
  banner.classList.toggle('ok', isOk);
  if (dv.needsUpdate) {
    $('deckBannerText').textContent = `Addon ${dv.latest} is published; your Deck has ${dv.installed}.`;
  } else if (isOk) {
    $('deckBannerText').textContent = `✓ Steam Deck is up to date on addon ${dv.installed}.`;
  } else if (deckErr) {
    $('deckBannerText').textContent = 'Steam Deck update couldn’t be sent.';
  } else {
    $('deckBannerText').textContent = 'Updating the Steam Deck…';
  }
  $('updateNowTop').hidden = isOk;
  const topMsg = (deckErr || waiting || askedThisSession || recentAsk) ? msg : '';
  $('deckBannerMsg').textContent = topMsg;
  $('deckBannerMsg').hidden = !topMsg;
}

async function requestDeckUpdate() {
  deckErr = '';
  askedThisSession = true;
  try {
    deckAsk = Date.now();
    renderDeck();
    await store.requestUpdate();
  } catch (err) {
    deckAsk = 0;
    deckErr = err.message === 'denied'
      ? "The family database doesn't allow this button yet: its rules need publishing again (see game-checks/README.md)."
      : "Couldn't reach the family database. Check your connection and try again.";
    renderDeck();
  }
  // Show "no answer yet" (or "hasn't said how it went") once a wait is over, even if nothing else changes.
  setTimeout(() => renderDeck(), 91000);
  setTimeout(() => renderDeck(), 121000);
}

$('updateNow').addEventListener('click', requestDeckUpdate);
if ($('updateNowTop')) $('updateNowTop').addEventListener('click', requestDeckUpdate);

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
function fetchLatestAddon(force = false) {
  const now = Date.now();
  if (!force && now - lastVersionFetch < 30000) return;
  lastVersionFetch = now;
  fetch(`addon/version.json?t=${now}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
    if (j && j.addon) {
      latest = String(j.addon);
      renderGame(Date.now());
      renderDeck(Date.now());
    }
  }).catch(() => {});
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && store) {
    render();
    fetchLatestAddon();
  }
});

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
  if (e.target && e.target.id === 'profitTrackerBtn') { openProfitModal(); return; }
  const id = e.target.dataset && e.target.dataset.del;
  if (!id) return;
  const c = custom.find((x) => x.id === id);
  if (!c) return;
  remember({ kind: 'del', c: { ...c }, prev: checks[id] ? { ...checks[id] } : null });
  custom = custom.filter((x) => x.id !== id);
  render();
  try { await store.deleteCustom(id); } catch { setStatus("Couldn't delete; try again."); }
});

if ($('closeProfitModal')) $('closeProfitModal').addEventListener('click', closeProfitModal);
if ($('profitModal')) {
  $('profitModal').addEventListener('click', (e) => {
    if (e.target && e.target.hasAttribute('data-close-profit')) closeProfitModal();
  });
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('profitModal') && !$('profitModal').hidden) closeProfitModal();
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
  const ah = parseAhList($('addAh') ? $('addAh').value : '');
  const n = $('addNote') ? $('addNote').value.trim() : '';
  const clean = cleanCustom({ t, s: $('addSec').value, a: Date.now(), n, ah });
  if (!clean) return;
  const c = { id: makeCustomId(), ...clean, mine: true };
  custom.push(c);
  render();
  $('addText').value = '';
  if ($('addAh')) $('addAh').value = '';
  if ($('addNote')) $('addNote').value = '';
  if ($('addMore')) $('addMore').open = false;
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
const LAUNCH_OPTIONS = buildLaunchOptions({ url: location.href });
$('launchOptions').textContent = LAUNCH_OPTIONS;
$('copyLaunchOptions').addEventListener('click', (e) => copy(LAUNCH_OPTIONS, e.currentTarget));
$('saveShortcut').addEventListener('click', () => {
  const { filename } = downloadDesktopShortcut({ url: location.href });
  const msg = $('shortcutMsg');
  msg.textContent = `Downloaded ${filename}. Move it to your Desktop if needed, right-click it, and pick Add to Steam.`;
  msg.hidden = false;
});
$('copyDiag').addEventListener('click', (e) => copy($('diagText').textContent, e.currentTarget));

// ---------- saved logs ----------
// A log is kept on this device first and taken off once the database has it, so a paste is never lost.
const localLogsKey = () => `logs-${(ls.get('key') || '').slice(0, 8)}`;
const keepLocalLogs = () => { if (!demo) ls.set(localLogsKey(), localLogs.length ? JSON.stringify(localLogs) : null); };
function loadLocalLogs() {
  if (demo) return;
  try { localLogs = JSON.parse(ls.get(localLogsKey()) || '[]').filter((l) => l && isCustomId(l.id) && cleanLog(l)); } catch { localLogs = []; }
}
const allLogs = () => {
  const here = new Set(sharedLogs.map((l) => l.id));
  return sharedLogs.concat(localLogs.filter((l) => !here.has(l.id)).map((l) => ({ ...l, local: true }))).sort((a, b) => b.a - a.a);
};
const logTitle = (l) => `${new Date(l.a).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${l.n ? ` · ${l.n}` : ''}`;
let logsShown = null;

function renderLogs() {
  const logs = allLogs();
  const html = logs.map((l) => `<details class="setup"><summary>${esc(logTitle(l))}${l.local ? ' <span class="tag v">this device only</span>' : ''}</summary>
    <pre>${esc(l.t)}</pre>
    <button type="button" data-copylog="${l.id}">Copy log</button>
    <button type="button" data-dellog="${l.id}">Delete</button></details>`).join('');
  if (html === logsShown) return; // keeps an open log open
  logsShown = html;
  const open = new Set(Array.from($('logList').querySelectorAll('details[open] [data-copylog]'), (b) => b.dataset.copylog));
  $('logList').innerHTML = html;
  for (const b of $('logList').querySelectorAll('[data-copylog]')) if (open.has(b.dataset.copylog)) b.closest('details').open = true;
  $('logCount').textContent = logs.length ? ` (${logs.length})` : '';
}

/** Sends the logs only this device has. Returns '' or why it couldn't: 'denied' or 'offline'. */
async function flushLogs() {
  for (const { id, ...l } of [...localLogs]) {
    try { await store.setLog(id, l); } catch (e) { return e.message === 'denied' ? 'denied' : 'offline'; }
    sharedLogs = sharedLogs.filter((x) => x.id !== id).concat({ id, ...l });
    localLogs = localLogs.filter((x) => x.id !== id);
    keepLocalLogs();
  }
  renderLogs();
  return '';
}

$('logForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('logMsg');
  const raw = $('logText').value;
  const clean = cleanLog({ t: raw, n: $('logNote').value, a: Date.now() });
  if (!clean) { msg.textContent = 'Paste a log first.'; return; }
  if (allLogs().length >= MAX_LOGS) { msg.textContent = `There are ${MAX_LOGS} saved logs already. Delete one first.`; return; }
  localLogs.push({ id: makeCustomId(), ...clean });
  keepLocalLogs();
  renderLogs();
  $('logText').value = '';
  $('logNote').value = '';
  msg.textContent = 'Saving…';
  const why = await flushLogs();
  const cut = raw.trim().length > MAX_LOG_CHARS ? ` It was long, so only the last ${MAX_LOG_CHARS.toLocaleString()} characters were kept.` : '';
  msg.textContent = ({
    '': 'Saved. It shows up on every device that uses this checklist.',
    denied: "Saved on this device only. To share logs between devices, the family database's rules need publishing again (see game-checks/README.md). You can still copy it here.",
    offline: "Saved on this device. It'll be shared when you're back online.",
  })[why] + cut;
});

$('logList').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const log = allLogs().find((l) => l.id === (btn.dataset.copylog || btn.dataset.dellog));
  if (!log) return;
  if (btn.dataset.copylog) { copy(`${logTitle(log)}\n${log.t}`, btn); return; }
  if (!btn.dataset.sure) { // a log can't be brought back, so ask once more
    btn.dataset.sure = '1';
    btn.textContent = 'Tap again to delete';
    setTimeout(() => { delete btn.dataset.sure; btn.textContent = 'Delete'; }, 4000);
    return;
  }
  if (!log.local) {
    try { await store.deleteLog(log.id); } catch { $('logMsg').textContent = "Couldn't delete it; try again."; return; }
  }
  sharedLogs = sharedLogs.filter((l) => l.id !== log.id);
  localLogs = localLogs.filter((l) => l.id !== log.id);
  keepLocalLogs();
  renderLogs();
});
$('crashCmd').textContent = CRASH_LOG_COMMAND;
$('copyCrashCmd').addEventListener('click', (e) => copy(CRASH_LOG_COMMAND, e.currentTarget));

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
  const idle = (text) => {
    showPull('idle', 'Pull to refresh');
    refreshBtn.disabled = false;
    refreshBtn.textContent = text;
    refreshing = false;
  };
  try {
    // Already the live version: fetch the latest data and stay on the page. Steam Deck Firefox can freeze in
    // Gaming Mode whenever a page is left, so it's only left for a new version.
    const how = await refreshInPlace({
      current: REPO_VERSION,
      loadData: async () => { if (store) applyTree((await store.load()) || {}); },
    });
    if (how === 'current') {
      fetchLatestAddon(true);
      refreshBtn.textContent = '✓ Up to date';
      showPull('refreshing', 'Up to date');
      setTimeout(() => idle(label), 1500);
      return;
    }
    // Only pre-check the HTML page (JS/CSS are already version-stamped via ?v=), tear down
    // EventSource + gamepad-nav before navigating so Steam Deck Flatpak Firefox never freezes,
    // and navigate with a fresh URL instead of location.reload().
    const nextUrl = cacheBustUrl(location.href);
    await hardRefresh({
      here: location.href,
      files: [],
      timeoutMs: 6000,
      beforeReload: cleanupBeforeLeave,
      reloadDelayMs: 60,
      reload: () => location.replace(nextUrl),
    });
  } catch {
    showPull('refreshing', 'No connection. Try again in a moment');
    setStatus("Couldn't reach the hub to refresh. Check your connection.");
    setTimeout(() => idle(label), 2500);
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
  navigateSafely('./', { replace: true });
});

// ---------- joining and starting ----------
function start() {
  $('setup').hidden = true;
  $('board').hidden = false;
  $('main').hidden = false;
  loadLocalLogs();
  if (!demo) {
    try { const cached = JSON.parse(ls.get('cache') || 'null'); if (cached) applyTree(cached); else render(); } catch { render(); }
  }
  if (stopWatch) stopWatch();
  stopWatch = store.watch(applyTree, (s) => {
    link = { live: 'live', reconnecting: 'reconnecting…', denied: "database rules aren't published yet", 'no-stream': 'refresh to update' }[s] || '';
    if (s === 'live') { flushPending(); flushLogs(); }
    renderGame(Date.now());
  });
  fetchLatestAddon(true);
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

function cleanupBeforeLeave() {
  if (stopWatch) { stopWatch(); stopWatch = null; }
  nav.destroy();
}
registerPageCleanup(cleanupBeforeLeave);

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
