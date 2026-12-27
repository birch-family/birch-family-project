// Pure logic for Golden Puppy Names: list management, non-reversible length hints,
// overlap & sound-alike matching, shortlist favorites, and safe persistence.

export const LISTS = [
  { id: 'dad', label: 'Dad', accent: 'pine', tag: 'Dad’s Top 10' },
  { id: 'mom', label: 'Mom', accent: 'berry', tag: 'Mom’s Top 10' },
  { id: 'boy', label: 'Boy', accent: 'sky', tag: 'Boy’s Top 10' },
  { id: 'girl', label: 'Girl', accent: 'honey', tag: 'Girl’s Top 10' },
];

export const MIN_NAMES = 10;
export const MAX_NAMES = 30;
export const MAX_NAME_LEN = 28;
export const STORAGE_KEY = 'birch-puppy-names-v1';

// Uniform x-height neutral glyphs (no ascenders or descenders) so blurred text
// looks organic without leaking any real letter shapes.
const MASK_GLYPHS = 'aoenmrusc';

export function createEmptyState() {
  const lists = {};
  for (const member of LISTS) lists[member.id] = [];
  return {
    version: 1,
    lists,
    revealed: false,
    favorites: [],
  };
}

export function isValidListId(listId) {
  return LISTS.some((m) => m.id === listId);
}

export function cleanName(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeKey(name) {
  return cleanName(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.`]/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/[^a-z0-9 ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function addName(state, listId, rawName) {
  if (!isValidListId(listId)) {
    return { ok: false, error: 'Unknown family list.' };
  }
  const cleaned = cleanName(rawName);
  if (!cleaned) {
    return { ok: false, error: 'Type a dog name first.' };
  }
  if (cleaned.length > MAX_NAME_LEN) {
    return { ok: false, error: `Keep names under ${MAX_NAME_LEN} characters.` };
  }
  const key = normalizeKey(cleaned);
  if (!key) {
    return { ok: false, error: 'Use letters or numbers for the name.' };
  }
  const current = state.lists[listId] || [];
  if (current.length >= MAX_NAMES) {
    return { ok: false, error: `This list already has all ${MAX_NAMES} names.` };
  }
  if (current.some((existing) => normalizeKey(existing) === key)) {
    return { ok: false, error: `"${cleaned}" is already on this list.` };
  }
  return {
    ok: true,
    added: cleaned,
    state: {
      ...state,
      lists: {
        ...state.lists,
        [listId]: [...current, cleaned],
      },
    },
  };
}

export function removeName(state, listId, index) {
  if (!isValidListId(listId)) return state;
  const current = state.lists[listId] || [];
  if (index < 0 || index >= current.length) return state;
  const nextList = current.filter((_, i) => i !== index);
  return {
    ...state,
    lists: {
      ...state.lists,
      [listId]: nextList,
    },
  };
}

export function toggleFavorite(state, key) {
  const cleanKey = normalizeKey(key);
  if (!cleanKey) return state;
  const has = state.favorites.includes(cleanKey);
  return {
    ...state,
    favorites: has
      ? state.favorites.filter((k) => k !== cleanKey)
      : [...state.favorites, cleanKey],
  };
}

/**
 * Generates a non-reversible obscured representation of a name that hints ONLY at
 * its word lengths (and slot position). It NEVER inspects the actual letters of
 * the name, so it is mathematically impossible to decrypt the real name from
 * either the rendered DOM or a screenshot.
 */
export function createObscuredHint(name, slotIndex = 0) {
  const cleaned = cleanName(name);
  if (!cleaned) return { text: '', widthCh: 0, wordLengths: [] };
  const wordLengths = cleaned
    .split(' ')
    .filter(Boolean)
    .map((w) => Math.max(1, Math.min(MAX_NAME_LEN, w.length)));

  const words = wordLengths.map((len, wIdx) => {
    let out = '';
    for (let i = 0; i < len; i += 1) {
      // Deterministic mix of slotIndex, wordIndex, wordLength, and char position only.
      const seed = (slotIndex + 1) * 31 + (wIdx + 1) * 17 + len * 13 + i * 7;
      out += MASK_GLYPHS[Math.abs(seed) % MASK_GLYPHS.length];
    }
    return out;
  });

  const totalChars = wordLengths.reduce((sum, n) => sum + n, 0);
  const gaps = Math.max(0, wordLengths.length - 1);
  const widthCh = Number(Math.max(3.2, Math.min(24, totalChars * 0.94 + gaps * 0.65)).toFixed(2));
  return {
    text: words.join(' '),
    widthCh,
    wordLengths,
  };
}

export function getListProgress(state) {
  let totalEntered = 0;
  let listsComplete = 0;
  let listsStarted = 0;
  const perList = {};
  for (const member of LISTS) {
    const count = (state.lists[member.id] || []).length;
    totalEntered += count;
    if (count > 0) listsStarted += 1;
    if (count >= MIN_NAMES) listsComplete += 1;
    perList[member.id] = {
      count,
      remaining: Math.max(0, MIN_NAMES - count),
      complete: count >= MIN_NAMES,
      started: count > 0,
    };
  }
  return {
    perList,
    totalEntered,
    totalTarget: LISTS.length * MIN_NAMES,
    listsStarted,
    listsComplete,
    allComplete: listsComplete === LISTS.length,
  };
}

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function isCloseNamePair(keyA, keyB) {
  if (!keyA || !keyB || keyA === keyB) return false;
  const a = keyA.replace(/\s+/g, '');
  const b = keyB.replace(/\s+/g, '');
  if (Math.min(a.length, b.length) < 3) return false;
  if (Math.abs(a.length - b.length) > 2) return false;
  if (Math.min(a.length, b.length) >= 4 && editDistance(a, b) === 1) return true;
  // Common dog-name diminutive pairs (e.g. Rose/Rosie, Bell/Bella, Gold/Goldie, Sun/Sunny)
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const stem = short.endsWith('e') && short.length >= 4 ? short.slice(0, -1) : short;
  if (stem.length >= 3 && long.startsWith(stem)) {
    const tail = long.slice(stem.length);
    if (['y', 'ie', 'ey', 'a', 'e', 'i'].includes(tail)) return true;
    // Doubled final consonant + y/ie (e.g. Sun -> Sunny, Pen -> Penny)
    if (tail.length >= 2 && tail[0] === stem[stem.length - 1] && ['y', 'ie'].includes(tail.slice(1))) return true;
  }
  return false;
}

export function analyzeOverlaps(listsMap) {
  const groups = new Map();

  for (const member of LISTS) {
    const names = listsMap[member.id] || [];
    for (const raw of names) {
      const cleaned = cleanName(raw);
      const key = normalizeKey(cleaned);
      if (!key) continue;
      let g = groups.get(key);
      if (!g) {
        g = { key, spellings: new Map(), pickedBy: [] };
        groups.set(key, g);
      }
      if (!g.pickedBy.includes(member.id)) {
        g.pickedBy.push(member.id);
      }
      g.spellings.set(cleaned, (g.spellings.get(cleaned) || 0) + 1);
    }
  }

  const byKey = {};
  const allEntries = [];
  for (const [key, g] of groups.entries()) {
    let bestSpelling = '';
    let bestVotes = -1;
    for (const [sp, votes] of g.spellings.entries()) {
      if (votes > bestVotes) {
        bestVotes = votes;
        bestSpelling = sp;
      }
    }
    const entry = {
      key,
      display: bestSpelling,
      pickedBy: g.pickedBy,
      count: g.pickedBy.length,
    };
    byKey[key] = entry;
    allEntries.push(entry);
  }

  const exact = allEntries
    .filter((e) => e.count >= 2)
    .sort((a, b) => b.count - a.count || a.display.localeCompare(b.display));

  const closeMatches = [];
  for (let i = 0; i < allEntries.length; i += 1) {
    for (let j = i + 1; j < allEntries.length; j += 1) {
      const a = allEntries[i];
      const b = allEntries[j];
      if (!isCloseNamePair(a.key, b.key)) continue;
      // Only surface close matches that bridge at least two different family members.
      const combined = new Set([...a.pickedBy, ...b.pickedBy]);
      if (combined.size < 2) continue;
      closeMatches.push({
        a,
        b,
        members: LISTS.map((m) => m.id).filter((id) => combined.has(id)),
      });
    }
  }

  return {
    exact,
    closeMatches,
    byKey,
    uniqueCount: allEntries.length,
    unanimousCount: exact.filter((e) => e.count === LISTS.length).length,
  };
}

export function buildShareText(state) {
  const analysis = analyzeOverlaps(state.lists);
  const labelFor = (id) => LISTS.find((m) => m.id === id)?.label || id;
  const lines = ['Golden Retriever Girl Puppy Names', '================================='];

  if (analysis.exact.length) {
    lines.push('', 'Overlaps:');
    for (const item of analysis.exact) {
      const who = item.pickedBy.map(labelFor).join(', ');
      lines.push(`- ${item.display} (${item.count}/4: ${who})`);
    }
  } else {
    lines.push('', 'Overlaps: None yet!');
  }

  if (analysis.closeMatches.length) {
    lines.push('', 'Close Sound-Alikes:');
    for (const pair of analysis.closeMatches) {
      lines.push(`- ${pair.a.display} & ${pair.b.display}`);
    }
  }

  if (state.favorites.length) {
    const favLabels = state.favorites
      .map((k) => analysis.byKey[k]?.display)
      .filter(Boolean);
    if (favLabels.length) {
      lines.push('', `Family Shortlist: ${favLabels.join(', ')}`);
    }
  }

  for (const member of LISTS) {
    const items = state.lists[member.id] || [];
    lines.push('', `${member.label} (${items.length}):`);
    if (!items.length) lines.push('  (none yet)');
    else items.forEach((name, idx) => lines.push(`  ${idx + 1}. ${name}`));
  }
  return lines.join('\n');
}

export function createDemoState() {
  return {
    version: 1,
    lists: {
      dad: ['Sunny', 'Maple', 'Willow', 'Honey', 'Clover', 'Sadie', 'Waffles', 'Georgia', 'Scout', 'Piper'],
      mom: ['Sunny', 'Daisy', 'Honey', 'Poppy', 'Rosie', 'Hazel', 'Winnie', 'Pearl', 'Olive', 'Juniper'],
      boy: ['Sunny', 'Maple', 'Biscuit', 'Peaches', 'Buttercup', 'Nugget', 'Bella', 'Mochi', 'Cookie', 'Ginger'],
      girl: ['Sunny', 'Honey', 'Daisy', 'Clover', 'Rose', 'Belle', 'Luna', 'Lily', 'Clementine', 'Marigold'],
    },
    revealed: false,
    favorites: [],
  };
}

// Lightweight UTF-8 base64 wrapper so localStorage isn't casually readable at a glance.
export function encodeStoragePayload(state) {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i] ^ 0x5a);
  }
  return `pn1:${btoa(bin)}`;
}

export function decodeStoragePayload(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    let json = raw;
    if (raw.startsWith('pn1:')) {
      const bin = atob(raw.slice(4));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i) ^ 0x5a;
      }
      json = new TextDecoder().decode(bytes);
    }
    const parsed = JSON.parse(json);
    return sanitizeState(parsed);
  } catch {
    return null;
  }
}

export function sanitizeState(raw) {
  const base = createEmptyState();
  if (!raw || typeof raw !== 'object') return base;
  if (raw.lists && typeof raw.lists === 'object') {
    for (const member of LISTS) {
      const arr = Array.isArray(raw.lists[member.id]) ? raw.lists[member.id] : [];
      const seen = new Set();
      const cleaned = [];
      for (const item of arr) {
        const c = cleanName(item).slice(0, MAX_NAME_LEN);
        const k = normalizeKey(c);
        if (!c || !k || seen.has(k)) continue;
        seen.add(k);
        cleaned.push(c);
        if (cleaned.length >= MAX_NAMES) break;
      }
      base.lists[member.id] = cleaned;
    }
  }
  base.revealed = Boolean(raw.revealed);
  if (Array.isArray(raw.favorites)) {
    base.favorites = [...new Set(raw.favorites.map(normalizeKey).filter(Boolean))];
  }
  return base;
}
