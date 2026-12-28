// Checklist rules: reset times, what counts as done, and reading the addon's saved file.
// Pure module (no DOM, no network) so it runs and is tested under node.

const DAY = 864e5;

/** US realms reset at 15:00 UTC: 7 AM Pacific in winter, 8 AM in summer. */
export function lastDaily(now) {
  const d = new Date(now);
  d.setUTCHours(15, 0, 0, 0);
  if (d.getTime() > now) d.setUTCDate(d.getUTCDate() - 1);
  return d.getTime();
}

/** Weekly reset: Tuesday 15:00 UTC. */
export function lastWeekly(now) {
  const d = new Date(lastDaily(now));
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() - 1);
  return d.getTime();
}

export const nextDaily = (now) => lastDaily(now) + DAY;
export const nextWeekly = (now) => lastWeekly(now) + 7 * DAY;

/** YYYY-MM-DD key for the WoW server day (starting at 15:00 UTC daily reset). Matches Rules.lua dailyKey. */
export function dailyKey(now) {
  return new Date(lastDaily(now)).toISOString().slice(0, 10);
}

/** Start of the period an item belongs to: today, this week, or forever (0). */
export function since(item, now) {
  if (item.s === 'daily') return lastDaily(now);
  if (item.s === 'weekly') return lastWeekly(now);
  return 0;
}

/** When the game recorded `key` (ms), if that was inside the period starting `from`; else 0. */
export function evAt(ev, key, from) {
  const t = (Number(ev && ev[key]) || 0) * 1000;
  return t && t >= from ? t : 0;
}

/** When the game says the item was finished this period (ms), or 0. Every ev key must be done. */
export function autoAt(item, ev, now) {
  if (!item.ev || !ev) return 0;
  const from = since(item, now);
  let latest = 0;
  for (const k of item.ev) {
    const t = evAt(ev, k, from);
    if (!t) return 0;
    if (t > latest) latest = t;
  }
  return latest;
}

/**
 * Is the item done? A manual tick or untick made after the game's record wins; otherwise the
 * game's record counts. rec = { d: done, a: when (ms) } or undefined.
 */
export function isDone(item, rec, ev, now) {
  const auto = autoAt(item, ev, now);
  if (rec && (rec.a || 0) >= auto) return !!rec.d && (rec.a || 0) >= since(item, now);
  return auto > 0;
}

export function untilText(ms) {
  const m = Math.max(0, Math.round(ms / 6e4));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d) return `${d}d ${h}h`;
  return h ? `${h}h ${m % 60}m` : `${m % 60}m`;
}

/**
 * Parse a WoW SavedVariables file (a Lua table literal) and return the table assigned to `name`.
 * Handles what WoW writes: nested tables, ["key"] and [1] keys, strings with escapes, numbers,
 * booleans and nil. Throws on anything else.
 */
export function parseSavedVariables(src, name = 'WarlockSixtyDB') {
  const at = new RegExp(`(^|\\n)\\s*${name}\\s*=`).exec(src);
  if (!at) throw new Error(`no ${name} in file`);
  let p = at.index + at[0].length;
  const ws = () => {
    for (;;) {
      while (p < src.length && /\s/.test(src[p])) p++;
      if (src.startsWith('--', p)) while (p < src.length && src[p] !== '\n') p++;
      else return;
    }
  };
  // \ddd escapes are bytes: a run of them is UTF-8 (how Lua writes an en dash, say).
  const utf8 = new TextDecoder();
  const str = () => {
    const q = src[p++];
    let out = '';
    let bytes = [];
    const flush = () => { if (bytes.length) { out += utf8.decode(new Uint8Array(bytes)); bytes = []; } };
    while (p < src.length && src[p] !== q) {
      let c = src[p++];
      if (c === '\\') {
        c = src[p++];
        if (/\d/.test(c)) {
          let digits = c;
          while (digits.length < 3 && /\d/.test(src[p])) digits += src[p++];
          bytes.push(Number(digits) & 255);
          continue;
        }
        if (c === 'n') c = '\n';
        else if (c === 't') c = '\t';
      }
      flush();
      out += c;
    }
    if (p >= src.length) throw new Error('unterminated string');
    flush();
    p++;
    return out;
  };
  const val = () => {
    ws();
    const c = src[p];
    if (c === '{') {
      p++;
      const t = {};
      let n = 1;
      for (;;) {
        ws();
        if (p >= src.length) throw new Error('unterminated table');
        if (src[p] === '}') { p++; return t; }
        let k;
        if (src[p] === '[') {
          p++;
          k = val();
          ws();
          if (src[p] !== ']') throw new Error(`expected ] at ${p}`);
          p++;
          ws();
          if (src[p] !== '=') throw new Error(`expected = at ${p}`);
          p++;
        } else {
          const m = /^([A-Za-z_]\w*)\s*=(?!=)/.exec(src.slice(p, p + 80));
          if (m) { k = m[1]; p += m[0].length; } else k = n++;
        }
        t[k] = val();
        ws();
        if (src[p] === ',' || src[p] === ';') p++;
      }
    }
    if (c === '"' || c === "'") return str();
    const m = /^(true|false|nil|-?0x[\da-f]+|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i.exec(src.slice(p, p + 40));
    if (!m) throw new Error(`unexpected value at ${p}`);
    p += m[0].length;
    if (m[0] === 'true') return true;
    if (m[0] === 'false') return false;
    if (m[0] === 'nil') return null;
    return Number(m[0]);
  };
  return val();
}

/** A well-formed tick record { d, a }, or undefined. */
export function validRec(r) {
  return r && typeof r === 'object' && typeof r.d === 'boolean' && typeof r.a === 'number' && r.a > 0 ? r : undefined;
}

/**
 * The tick that counts for an item: the newest of the page's and the in-game window's, else the
 * starting default. Wherever a tick was made, the latest one wins.
 */
export function pickRec(page, game, deflt) {
  const a = validRec(page);
  const b = validRec(game);
  if (a && b) return b.a > a.a ? b : a;
  return a || b || (deflt ? { d: true, a: 1 } : undefined);
}

/**
 * The character the checklist follows, from the addon's saved data: the most recently played
 * Warlock (or most recent character if there's no Warlock). Returns null if there is none.
 * { name, updated (s), ev: { key: seconds }, log: [...], diag: {...}, checks: { id: { d, a } } }
 * checks are the ticks made in the in-game window (account-wide, like the page's).
 */
export function readGame(db) {
  const chars = Object.entries((db && db.chars) || {}).filter(([, c]) => c && typeof c === 'object');
  if (!chars.length) return null;
  const locks = chars.filter(([, c]) => c.class === 'WARLOCK');
  const [key, c] = (locks.length ? locks : chars).sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0))[0];
  const ev = {};
  for (const [k, v] of Object.entries(c.ev || {})) if (typeof v === 'number' && v > 0) ev[String(k)] = v;
  const log = Object.values(c.log || {}).filter((e) => e && typeof e === 'object').slice(0, 40);
  const checks = {};
  for (const [id, r] of Object.entries((db && db.checks) || {})) if (validRec(r)) checks[id] = { d: r.d, a: r.a };
  const mc = c.mooncloth && typeof c.mooncloth === 'object' && c.mooncloth.known
    ? { known: true, readyAt: Number(c.mooncloth.readyAt) || 0, checkedAt: Number(c.mooncloth.checkedAt) || 0 }
    : null;
  const profits = Object.values(c.profits || {})
    .filter((p) => p && typeof p === 'object' && typeof p.name === 'string' && p.name)
    .slice(0, 20)
    .map((p, idx) => ({
      id: typeof p.id === 'string' && /^[a-z0-9-]{1,40}$/.test(p.id)
        ? p.id
        : (Number(p.itemId) ? `profit-${Number(p.itemId)}` : `profit-${idx + 1}`),
      itemId: Number(p.itemId) || 0,
      yield: Math.max(1, Number(p.yield) || 1),
      name: String(p.name),
      prof: String(p.prof || 'Craft'),
      profit: Number(p.profit) || 0,
      sell: Number(p.sell) || 0,
      cost: Number(p.cost) || 0,
      demand: typeof p.demand === 'string' ? p.demand : '',
      ah: Object.values(p.ah || {}).filter((x) => typeof x === 'string' && x),
      mats: Object.values(p.mats || {}).filter((x) => typeof x === 'string' && x),
    }));
  const ahItems = {};
  for (const [k, v] of Object.entries(c.ahItems || {})) {
    if (!v || typeof v !== 'object') continue;
    ahItems[String(k)] = {
      active: Math.max(0, Number(v.a) || 0),
      sold: Math.max(0, Number(v.s) || 0),
      rev: Math.max(0, Number(v.r) || 0),
      cost: Math.max(0, Number(v.c) || 0),
      myPrice: Math.max(0, Number(v.p) || 0),
      undercutQty: Math.max(0, Number(v.uq) || 0),
      undercutBy: Math.max(0, Number(v.ub) || 0),
      day: typeof v.d === 'string' ? v.d : '',
      name: typeof v.n === 'string' ? v.n : '',
    };
  }
  const ahDays = Object.entries(c.ahDays || {})
    .filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(String(k)) && v && typeof v === 'object')
    .map(([day, v]) => {
      const spent = Math.max(0, Number(v.s) || 0);
      const made = Math.max(0, Number(v.m) || 0);
      const sold = Math.max(0, Number(v.n) || 0);
      let topName = typeof v.tn === 'string' && v.tn ? v.tn : '';
      let topProfit = Number(v.tp) || 0;
      if (!topName && v.by && typeof v.by === 'object') {
        for (const [nm, val] of Object.entries(v.by)) {
          const p = Number(val) || 0;
          if (nm && (!topName || p > topProfit || (p === topProfit && nm < topName))) {
            topName = nm;
            topProfit = p;
          }
        }
      }
      if (!topName) {
        for (const [id, e] of Object.entries(ahItems)) {
          if (e.day === String(day) && e.sold > 0) {
            const p = e.rev - e.cost;
            const nm = e.name || `Item ${id}`;
            if (!topName || p > topProfit || (p === topProfit && nm < topName)) {
              topName = nm;
              topProfit = p;
            }
          }
        }
      }
      return { day: String(day), spent, made, profit: made - spent, sold, topName, topProfit };
    })
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-30);
  return { name: String(key).split(' - ')[0], updated: Number(c.updated) || 0, ev, log, diag: (db && db.diag) || {}, checks, mooncloth: mc, profits, ahItems, ahDays };
}

/** Per-item AH metrics for today (active listings & undercut status persist across reset; sold/rev/cost/profit reset daily). */
export function itemAhMetrics(ahItems, itemId, nowMs) {
  const e = ahItems && itemId ? ahItems[String(itemId)] : null;
  if (!e) return { active: 0, sold: 0, rev: 0, cost: 0, profit: 0, myPrice: 0, undercutQty: 0, undercutBy: 0 };
  const active = Math.max(0, Number(e.active) || 0);
  const myPrice = Math.max(0, Number(e.myPrice) || 0);
  const undercutQty = active > 0 ? Math.max(0, Number(e.undercutQty) || 0) : 0;
  const undercutBy = active > 0 ? Math.max(0, Number(e.undercutBy) || 0) : 0;
  if (e.day !== dailyKey(nowMs)) return { active, sold: 0, rev: 0, cost: 0, profit: 0, myPrice, undercutQty, undercutBy };
  const sold = Math.max(0, Number(e.sold) || 0);
  const rev = Math.max(0, Number(e.rev) || 0);
  const cost = Math.max(0, Number(e.cost) || 0);
  return { active, sold, rev, cost, profit: rev - cost, myPrice, undercutQty, undercutBy };
}

/** All active auctions currently flagged as undercut after the latest Full Scan, sorted by undercut impact. */
export function undercutItems(ahItems, excludeItemIds = null) {
  if (!ahItems || typeof ahItems !== 'object') return [];
  const skip = excludeItemIds ? new Set(Array.from(excludeItemIds, (x) => Number(x))) : null;
  return Object.entries(ahItems)
    .filter(([id, e]) => e && e.active > 0 && e.undercutBy > 0 && !(skip && skip.has(Number(id))))
    .map(([id, e]) => ({
      itemId: Number(id) || 0,
      name: e.name || `Item ${id}`,
      active: e.active,
      myPrice: e.myPrice || 0,
      lowestPrice: Math.max(0, (e.myPrice || 0) - e.undercutBy),
      undercutQty: e.undercutQty || 0,
      undercutBy: e.undercutBy,
    }))
    .sort((a, b) => (b.undercutBy * Math.max(1, b.undercutQty)) - (a.undercutBy * Math.max(1, a.undercutQty)) || a.name.localeCompare(b.name));
}

/** Format an undercut badge like "20 items (-1g)", "1 item (-1c)", or "-1g" when exact count is unknown. */
export function formatUndercut(qty, byCopper) {
  const by = Math.max(0, Number(byCopper) || 0);
  if (!by) return '';
  const q = Math.max(0, Number(qty) || 0);
  if (q > 0) return `${q} ${q === 1 ? 'item' : 'items'} (-${formatCopper(by)})`;
  return `-${formatCopper(by)}`;
}

/** Aggregate daily AH profit history into today, last 7 days, all tracked totals, and recent chart days. */
export function profitSummary(ahDays, nowMs, maxChartDays = 14) {
  const list = Array.isArray(ahDays) ? ahDays : [];
  const today = dailyKey(nowMs);
  const sum = (arr) => arr.reduce((acc, d) => ({
    spent: acc.spent + (Number(d.spent) || 0),
    made: acc.made + (Number(d.made) || 0),
    profit: acc.profit + ((Number(d.made) || 0) - (Number(d.spent) || 0)),
    sold: acc.sold + (Number(d.sold) || 0),
  }), { spent: 0, made: 0, profit: 0, sold: 0 });
  const todayRow = list.find((d) => d.day === today) || { day: today, spent: 0, made: 0, profit: 0, sold: 0, topName: '', topProfit: 0 };
  return {
    todayKey: today,
    today: todayRow,
    last7: sum(list.slice(-7)),
    all: sum(list),
    days: list.slice(-maxChartDays),
  };
}

/** Format copper as compact WoW gold/silver/copper text (e.g. 48500 -> "4g 85s"). */
export function formatCopper(copper) {
  const n = Math.round(Math.abs(Number(copper) || 0));
  const sign = Number(copper) < 0 ? '-' : '';
  const g = Math.floor(n / 10000);
  const s = Math.floor((n % 10000) / 100);
  const c = n % 100;
  if (g > 0) return `${sign}${g}g${s > 0 ? ` ${s}s` : ''}`;
  if (s > 0) return `${sign}${s}s`;
  return `${sign}${c}c`;
}

export const MOONCLOTH_HEADSUP_MS = 4 * 3600 * 1000;

/**
 * Evaluate the Tailoring Mooncloth 4-day cooldown from saved addon state.
 * - > 4h left: `on-cd` (counts as done so it stays tucked away under Hide done)
 * - <= 4h left: `soon` (pops back up as undone with a heads-up badge)
 * - <= 0s left: `ready` (pops up as undone & ready to craft)
 */
export function moonclothState(mc, nowMs) {
  if (!mc || !mc.known) return { status: 'unknown', remMs: 0, done: false, label: '' };
  const readyMs = (Number(mc.readyAt) || 0) * 1000;
  const remMs = Math.max(0, readyMs - nowMs);
  if (remMs > MOONCLOTH_HEADSUP_MS) {
    return { status: 'on-cd', remMs, done: true, label: `On CD: ${untilText(remMs)} left` };
  }
  if (remMs > 0) {
    return { status: 'soon', remMs, done: false, label: `Heads up: ready in ${untilText(remMs)}` };
  }
  return { status: 'ready', remMs: 0, done: false, label: 'Ready to craft!' };
}

/** Compare two dotted numeric versions ("1.6.4" vs "1.6.10"). Returns -1, 0, 1, or null if invalid. */
export function compareSemver(a, b) {
  const parse = (s) => {
    const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(String(s || '').trim());
    return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

/** Extract the addon version the Deck's sync script confirmed is installed on disk, or ''. */
export function deckReportedAddon(deckAnswer) {
  const msg = deckAnswer && typeof deckAnswer.msg === 'string' ? deckAnswer.msg : '';
  const m = /(?:Installed addon|Already up to date:\s*addon|Deck addon)\s+v?(\d+\.\d+(?:\.\d+)?)/i.exec(msg);
  return m ? m[1] : '';
}

/** True when the Deck's answer is only its "Got it" (it heard the button and is still updating). */
export function deckBusy(deckAnswer) {
  return Boolean(deckAnswer && typeof deckAnswer.msg === 'string' && /^Got it:/.test(deckAnswer.msg));
}

/**
 * Where an "Update the Deck now" press stands, from when it was pressed (`ask`, ms) and the
 * Deck's last answer. The Deck says "Got it" the moment it hears the press, then its result.
 *  - asking: no word from the Deck yet (for up to 90 seconds)
 *  - working: the Deck heard it and is updating (for up to 2 minutes after its "Got it")
 *  - done: the Deck sent its result
 *  - stalled: it said "Got it" but no result came within 2 minutes
 *  - silent: no word at all within 90 seconds
 */
export function deckRequestState({ ask, deckAnswer, now }) {
  if (!ask) return '';
  const answered = Boolean(deckAnswer && deckAnswer.at >= ask);
  if (!answered) return now - ask < 90000 ? 'asking' : 'silent';
  if (!deckBusy(deckAnswer)) return 'done';
  return now - deckAnswer.at < 120000 ? 'working' : 'stalled';
}

/**
 * Determine the Steam Deck's real installed addon version by combining:
 *  - `deckAnswer` (written by sync.sh right when files are installed/verified on disk), and
 *  - `game.diag.addon` (written by WoW when it saves SavedVariables on /reload or logout —
 *    which during a /reload still holds the unloading session's previous version).
 */
export function deckVersionState({ latest, game, deckAnswer } = {}) {
  const pub = latest ? String(latest).replace(/^v/i, '').trim() : '';
  const savedAddon = game && game.diag && game.diag.addon ? String(game.diag.addon).replace(/^v/i, '').trim() : '';
  const diskAddon = deckReportedAddon(deckAnswer);
  let installed = '';
  if (diskAddon && savedAddon) {
    const cmp = compareSemver(diskAddon, savedAddon);
    installed = (cmp === null || cmp >= 0) ? diskAddon : savedAddon;
  } else {
    installed = diskAddon || savedAddon;
  }
  const cmpLatest = pub && installed ? compareSemver(installed, pub) : null;
  const needsUpdate = cmpLatest !== null ? cmpLatest < 0 : Boolean(pub && installed && installed !== pub);
  const upToDate = cmpLatest !== null ? cmpLatest >= 0 : Boolean(pub && installed && installed === pub);
  const cmpSaved = installed && savedAddon ? compareSemver(savedAddon, installed) : null;
  const reloadPending = Boolean(upToDate && savedAddon && cmpSaved !== null && cmpSaved < 0);
  return { latest: pub, installed, diskAddon, savedAddon, needsUpdate, upToDate, reloadPending };
}

/** Plain-text diagnostics to paste into a chat when something stops ticking. */
export function diagnosticsText({ game, upload, latest, deckAnswer, now }) {
  const d = (game && game.diag) || {};
  const dv = deckVersionState({ latest, game, deckAnswer });
  const addonLine = dv.installed
    ? (dv.savedAddon && dv.savedAddon !== dv.installed
      ? `${dv.installed} (last WoW save: ${dv.savedAddon})`
      : dv.installed)
    : 'unknown';
  const lines = [
    `Checklist build: addon ${latest || '?'} published`,
    `Addon on Steam Deck: ${addonLine}`,
    `Game build: ${d.build || '?'} (interface ${d.iface || '?'}, addon TOC ${d.toc || '?'})`,
    `Addon features: ${d.features || 'unknown'}`,
    `Gamepad mode: ${{ 1: 'on', 0: 'off' }[d.gamepad] || 'unknown'}`,
    `Spellbook reader: ${d.spellbook || 'not opened yet'}`,
    `Craft profits: ${d.profit || 'not scanned yet'}`,
    `Full scan gate: ${d.fullScan || 'waiting for full scan'}`,
    `Owned auctions: ${d.owned || 'not read yet'}`,
    `Undercut check: ${d.undercut || 'not checked yet'}`,
    `Profession UI: ${d.profUI || 'not opened yet'}`,
    `Spellstone button: ${d.spellstone || 'not checked yet'}`,
    `Food box: ${d.food || 'not checked yet'}`,
    `Rank Points: ${d.rankcap || 'not checked yet'}`,
    `Main-hand enchant: ${d.mainhand || 'none seen yet'}`,
    ...(d.stones ? [`Healthstones: ${d.stones}`] : []),
    ...(d.hunterBar ? [`Hunter buffs bar: ${d.hunterBar}`] : []),
    ...(d.mageBar ? [`Mage buffs bar: ${d.mageBar}`] : []),
    ...(d.camp ? [`Camp buffs: ${d.camp}`] : []),
    ...(d.minimap ? [`Minimap quest tooltip: ${d.minimap}`] : []),
    ...(d.questRead ? [`Quest log read: ${d.questRead}`] : []),
    ...(d.questLoot ? [`Last quest item looted: ${d.questLoot}`] : []),
    ...(d.nearby ? [`Nearby quest mobs: ${d.nearby}`] : []),
    ...(d.hunt ? [`Hunt: ${d.hunt}`] : []),
    ...(d.interact ? [`Interact target: ${d.interact}`] : []),
    ...(d.aim ? [`Loot arrow, degrees off when looted: ${d.aim}`] : []),
    ...(d.groupLoot ? [`Loot in a group: ${d.groupLoot}`] : []),
    ...(d.plates ? [`Nameplate range: ${d.plates}`] : []),
    ...(d.disenchant ? [`Disenchant bag fade: ${d.disenchant}`] : []),
    ...(d.pointer ? [`Disenchant pointer, last tries: ${d.pointer}`] : []),
    ...(d.dots ? [`Dot beacons: ${d.dots}`] : []),
    ...(d.rumble ? [`Rumble: ${d.rumble}`] : []),
    ...(d.roll ? [`Last loot roll: ${d.roll}`] : []),
    ...(d.junk ? [`Grey items: ${d.junk}`] : []),
    ...(d.sold ? [`Sold at a vendor: ${d.sold}`] : []),
    ...(d.step ? [`Vendor pointer: ${d.step}`] : []),
    ...(d.petProbe ? [`Pet happiness sources: ${d.petProbe}`] : []),
    ...(d.portalsFit ? [`Mage Portals button: ${d.portalsFit}`] : []),
    `Deck sync script: ${(upload && upload.dv) || '?'}`,
    `Ticks made in game: ${Object.keys((game && game.checks) || {}).length}`,
    `Last upload: ${upload && upload.up ? new Date(upload.up).toISOString() : 'never'}`,
    `Character: ${game ? game.name : 'none'}, last saved ${game && game.updated ? new Date(game.updated * 1000).toISOString() : 'never'}`,
    `Now: ${new Date(now).toISOString()}`,
  ];
  const errs = Object.values(d.errs || {});
  lines.push(errs.length ? 'Addon errors:' : 'Addon errors: none');
  for (const e of errs.slice(0, 10)) lines.push(`  - ${e.n || 1}x ${e.msg || e}`);
  const seen = (title, list) => {
    const l = Object.values(list || {});
    if (l.length) lines.push(title, ...l.map((e) => `  - ${e.n || 1}x ${e.msg || e}${e.s ? `\n      at ${e.s}` : ''}`));
  };
  seen('Lua errors seen in game (any addon, or WoW itself):', d.luaErrs);
  seen('Red messages seen in game:', d.redErrs);
  const flags = Object.values(d.flags || {});
  if (flags.length) lines.push('Flagged in game (newest first):');
  for (const f of flags) {
    lines.push(`  - ${f.t ? new Date(f.t * 1000).toISOString() : '?'} (addon ${f.v || '?'})`, ...String(f.s || '').split('\n').map((l) => `      ${l}`));
  }
  if (d.portals) lines.push('Mage Portals:', ...String(d.portals).split('\n').map((l) => `  ${l}`));
  const old = d.before || {};
  seen(`Addon errors in ${old.v}, before this update:`, old.errs);
  seen(`Lua errors in ${old.v}:`, old.luaErrs);
  seen(`Red messages in ${old.v}:`, old.redErrs);
  const log = (game && game.log) || [];
  lines.push(log.length ? 'Recent quest turn-ins:' : 'Recent quest turn-ins: none');
  for (const e of log.slice(0, 10)) lines.push(`  - ${e.q} ${e.title || ''}`);
  const keys = Object.keys((game && game.ev) || {}).sort();
  lines.push(`Recorded keys: ${keys.join(', ') || 'none'}`);
  return lines.join('\n');
}

/** The Healthstone reviews the addon kept (diag.reviews, written by Stones.lua), newest first; null without any. */
export function reviewView(reviews) {
  const all = list(reviews && reviews.list).map((r) => ({
    t: amount(r.t) * 1000,
    name: String(r.name || 'Someone'),
    stars: typeof r.stars === 'number' ? Math.min(5, amount(r.stars)) : null,
    text: String(r.text || ''),
    zone: String(r.zone || ''),
  })).sort((a, b) => b.t - a.t);
  const rated = amount(reviews && reviews.n);
  if (!all.length && !rated) return null;
  return { rated, average: rated ? Math.min(5, amount(reviews.sum) / rated) : null, list: all };
}

const list = (v) => Object.values(v || {}).filter((x) => x && typeof x === 'object');
const amount = (v) => Math.max(0, Number(v) || 0);

/** "2h 05m" or "40m". */
export function playedText(seconds) {
  const m = Math.round(amount(seconds) / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
}

/**
 * The play sessions the addon saved (diag.recap, written by Recap.lua), ready to show: one entry per
 * character, last played first, each with its sessions newest first. Sessions under a minute are left out.
 */
export function recapView(recap) {
  return Object.entries(recap || {}).map(([key, sessions]) => ({
    name: String(key).split(' - ')[0],
    sessions: list(sessions).filter((s) => amount(s.a) >= 60).map((s) => {
      const hours = amount(s.a) / 3600;
      const dead = list(s.dead);
      return {
        end: amount(s.e) * 1000,
        played: amount(s.a),
        gold: amount(s.g),
        goldHour: amount(s.g) / hours,
        xp: amount(s.x),
        xpHour: amount(s.x) / hours,
        from: amount(s.l0),
        to: amount(s.l1),
        deaths: Math.max(amount(s.deaths), dead.length),
        killers: dead.map((d) => ({ name: d.n && d.n !== '?' ? String(d.n) : 'something the addon couldn\'t see', where: String(d.w || '') })),
        drops: list(s.drops).map((d) => ({ name: String(d.n || '?'), quality: amount(d.q), count: amount(d.c) || 1, worth: amount(d.g) })),
        // an hourly rate from under five minutes says nothing
        spots: list(s.spots).map((p) => ({
          name: String(p.n || '?'), played: amount(p.s), xp: amount(p.x),
          goldHour: amount(p.s) >= 300 ? amount(p.g) / (amount(p.s) / 3600) : null,
        })),
      };
    }).sort((a, b) => b.end - a.end),
  })).filter((c) => c.sessions.length).sort((a, b) => b.sessions[0].end - a.sessions[0].end);
}
