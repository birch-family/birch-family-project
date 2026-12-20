// Pure data helpers for the 6-page official-style Desktop Paper Character Sheet and dynamic
// crawler poses. No DOM — fully unit-tested in crawl/tests/sheet-core.test.js.

export const SHEET_PAGES = [
  { id: 'combat', num: 1, label: 'Combat & Vitals' },
  { id: 'hotlist', num: 2, label: 'Hotlist & Story' },
  { id: 'skills', num: 3, label: 'Skills' },
  { id: 'inventory', num: 4, label: 'Inventory' },
  { id: 'dossier', num: 5, label: 'Kills & Guilds' },
  { id: 'abilities', num: 6, label: 'Class & Sponsors' },
];

export const GEAR_SLOT_ROWS = [
  { id: 'head', label: 'Head' },
  { id: 'torso', label: 'Torso' },
  { id: 'arms', label: 'Arms' },
  { id: 'hands', label: 'Hands/Holding' },
  { id: 'legs', label: 'Legs' },
  { id: 'feet', label: 'Feet' },
  { id: 'accessories', label: 'Accessories (Max 10)' },
];

/**
 * Choose 'sheet' (desktop paper sheet) vs 'phone' (compact mobile HUD).
 * Explicit URL ?view= wins, then saved user preference, then automatic screen width (>= 960px).
 */
export function detectSheetMode({ search = '', stored = '', width = 390 } = {}) {
  const q = new URLSearchParams(search).get('view');
  if (q === 'sheet' || q === 'phone') return q;
  if (stored === 'sheet' || stored === 'phone') return stored;
  return Number(width) >= 960 ? 'sheet' : 'phone';
}

/**
 * Split a crawler's Health Bar into the official 10-segment gradient boxes (10% red -> 100% green).
 * Each box shows its per-slot HP value and whether it is full, partial, or depleted.
 */
export function healthSlots(hp, maxHp, boxes = 10) {
  const count = Math.max(1, Math.min(20, Math.round(Number(boxes) || 10)));
  const max = Math.max(1, Number(maxHp) || count);
  const cur = Math.max(0, Math.min(max, Number(hp) || 0));
  const per = max / count;
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const start = i * per;
    const end = (i + 1) * per;
    const inside = Math.max(0, Math.min(per, cur - start));
    const state = inside >= per - 1e-6 ? 'full' : inside > 0 ? 'partial' : 'empty';
    out.push({
      index: i,
      pct: Math.round(((i + 1) / count) * 100),
      slotMax: Number.isInteger(per) ? per : Number(per.toFixed(1)),
      slotCur: Number.isInteger(inside) ? inside : Number(inside.toFixed(1)),
      state,
    });
  }
  return out;
}

/** Split an attack's to-hit and damage expressions into the official paper-sheet formula cells. */
export function attackFormula(atk) {
  const dmgStr = String(atk?.damage || '').trim();
  const dm = dmgStr.match(/^(\d*d\d+)\s*([+-]\s*\d+)?/i);
  const dice = dm ? dm[1] : dmgStr || '—';
  const dmgMod = dm && dm[2] ? Number(dm[2].replace(/\s+/g, '')) : null;
  const hitMatch = String(atk?.toHit || '').match(/1d20\s*([+-]\s*\d+)?/i);
  const hitTotal = hitMatch && hitMatch[1] ? Number(hitMatch[1].replace(/\s+/g, '')) : 0;
  const hasRank = Number.isFinite(atk?.rank);
  const hasStatMod = Number.isFinite(atk?.statMod);
  return {
    rank: hasRank ? atk.rank : null,
    statMod: hasStatMod ? atk.statMod : null,
    hitTotal,
    dice,
    dmgMod,
  };
}

/**
 * Build the 10-card Page 2 HOTLIST grid (2x5): uses explicit crawler.hotlist when authored
 * (syncing live inventory quantities), else fills from spells + usable consumables/potions.
 */
export function hotlistOf(crawler) {
  const inv = crawler?.inventory || [];
  const byItem = new Map(inv.map((x) => [x.itemId, x]));
  const cards = [];
  if (Array.isArray(crawler?.hotlist) && crawler.hotlist.length) {
    for (const entry of crawler.hotlist.slice(0, 10)) {
      const slot = entry.itemId ? byItem.get(entry.itemId) : null;
      cards.push({
        name: entry.name || slot?.name || 'Item',
        text: entry.text || slot?.text || '',
        itemId: entry.itemId || null,
        attackIndex: Number.isInteger(entry.attackIndex) ? entry.attackIndex : null,
        qty: slot ? slot.qty : null,
        usable: !!(slot?.usable || slot?.heal || Number.isInteger(entry.attackIndex)),
        missing: !!(entry.itemId && !slot && !Number.isInteger(entry.attackIndex)),
      });
    }
  } else {
    for (const it of inv) {
      if (cards.length >= 10) break;
      if (it.kind === 'spell' || it.usable || it.heal) {
        cards.push({
          name: it.name,
          text: it.text || '',
          itemId: it.itemId,
          attackIndex: null,
          qty: it.qty,
          usable: !!(it.usable || it.heal),
          missing: false,
        });
      }
    }
  }
  while (cards.length < 10) cards.push(null);
  return cards;
}

/** Map equipped gear items onto the official Page 2 GEAR SLOTS/TATTOOS/PATCHES table. */
export function gearSlotsOf(crawler) {
  const buckets = Object.fromEntries(GEAR_SLOT_ROWS.map((r) => [r.id, []]));
  const equipped = (crawler?.inventory || []).filter((it) => it.equipped);
  for (const it of equipped) {
    const explicit = String(it.slot || '').toLowerCase();
    let target = buckets[explicit] ? explicit : null;
    if (!target) {
      const nm = `${it.name || ''} ${it.kind || ''}`.toLowerCase();
      if (it.kind === 'weapon') target = 'hands';
      else if (/helmet|hat|crown|glasses|tiara|hood\b|bandana/.test(nm)) target = 'head';
      else if (/gloves|gauntlet|bracer|sleeve/.test(nm)) target = 'arms';
      else if (/boots|shoes|socks|sandals|slippers/.test(nm)) target = 'feet';
      else if (/pants|jeans|shorts|boxers|leggings|skirt/.test(nm)) target = 'legs';
      else if (/collar|bell|ring|necklace|ribbon|patch|charm|amulet|harness/.test(nm)) target = 'accessories';
      else if (it.kind === 'armor' || it.kind === 'apparel') target = 'torso';
      else target = 'accessories';
    }
    buckets[target].push(it);
  }
  return GEAR_SLOT_ROWS.map((r) => ({ ...r, items: buckets[r.id] }));
}

/** Map crawler.notes into the official Page 2 right-column story boxes. */
export function notesBySection(crawler) {
  const sections = { popularity: '', trauma: '', looseEnds: '', regrets: '', notes: [] };
  for (const n of crawler?.notes || []) {
    const t = String(n.title || '').toLowerCase();
    const txt = String(n.text || '').trim();
    if (!txt) continue;
    if (t.includes('popularity')) sections.popularity = txt;
    else if (t.includes('trauma')) sections.trauma = txt;
    else if (t.includes('loose')) sections.looseEnds = txt;
    else if (t.includes('regret')) sections.regrets = txt;
    else sections.notes.push({ title: n.title || 'Note', text: txt });
  }
  return sections;
}

/**
 * Dynamic pose art resolver for TV Story Stage, Fight cards, and Character Sheet portrait frame.
 * Supports optional `crawler.poses` (e.g. { bubble, cast, attack, scream, hurt }) while falling
 * back cleanly to `crawler.art` (or `crawler.portrait` when `preferPortrait` is true).
 */
export function poseArtFor(crawler, { fxKind = null, preferPortrait = false } = {}) {
  const fallback = preferPortrait ? (crawler?.portrait || crawler?.art || '') : (crawler?.art || crawler?.portrait || '');
  const poses = crawler?.poses;
  if (!poses || typeof poses !== 'object') return fallback;
  const effects = (crawler?.effects || []).map((e) => String(e.name || e.effectId || '').toLowerCase());
  // Specific iconic spell/buff poses (e.g. Carl's Protective Bubble from p. 39)
  for (const [key, img] of Object.entries(poses)) {
    if (!img || key === 'default' || key === 'hurt' || key === 'attack' || key === 'cast') continue;
    const k = key.toLowerCase();
    if (effects.some((ef) => ef.includes(k))) return img;
  }
  if ((crawler?.down || (crawler?.maxHp > 0 && crawler.hp / crawler.maxHp <= 0.3)) && poses.hurt) return poses.hurt;
  if (fxKind === 'cast' && poses.cast) return poses.cast;
  if (fxKind === 'attack' && poses.attack) return poses.attack;
  return poses.default || fallback;
}
