// Pure logic for Puppy Names: core 4 + dynamic Special Guests, 10+ name readiness
// with per-list Ready Early override, non-reversible length hints, overlap &
// sound-alike matching, shortlist favorites, and safe persistence.

export const LISTS = [
  { id: 'dad', label: 'Dad', accent: 'pine', tag: 'Dad’s List', isGuest: false },
  { id: 'mom', label: 'Mom', accent: 'berry', tag: 'Mom’s List', isGuest: false },
  { id: 'boy', label: 'Boy', accent: 'sky', tag: 'Boy’s List', isGuest: false },
  { id: 'girl', label: 'Girl', accent: 'honey', tag: 'Girl’s List', isGuest: false },
];

export const GUEST_ACCENTS = ['plum', 'teal', 'coral', 'sage'];
export const MIN_NAMES = 10;
export const MAX_NAMES = 30;
export const MAX_NAME_LEN = 28;
export const MAX_GUESTS = 6;
export const MAX_GUEST_LABEL = 18;
export const STORAGE_KEY = 'birch-puppy-names-v1';

// Uniform x-height neutral glyphs (no ascenders or descenders) so blurred text
// looks organic without leaking any real letter shapes.
const MASK_GLYPHS = 'aoenmrusc';

export function createEmptyState() {
  const lists = {};
  for (const member of LISTS) lists[member.id] = [];
  return {
    version: 2,
    lists,
    guests: [],
    readyOverrides: {},
    revealed: false,
    favorites: [],
  };
}

export function getAllMembers(state) {
  const guests = Array.isArray(state?.guests) ? state.guests : [];
  return [...LISTS, ...guests];
}

export function isCoreListId(listId) {
  return LISTS.some((m) => m.id === listId);
}

export function isValidListId(listId, state = null) {
  if (state) return getAllMembers(state).some((m) => m.id === listId);
  return isCoreListId(listId);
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

export function addGuest(state, rawLabel) {
  const label = cleanName(rawLabel);
  if (!label) return { ok: false, error: 'Type a name for the special guest.' };
  if (label.length > MAX_GUEST_LABEL) {
    return { ok: false, error: `Keep guest labels under ${MAX_GUEST_LABEL} characters.` };
  }
  const key = normalizeKey(label);
  if (!key) return { ok: false, error: 'Use letters or numbers for the guest name.' };

  const currentGuests = Array.isArray(state.guests) ? state.guests : [];
  if (currentGuests.length >= MAX_GUESTS) {
    return { ok: false, error: `You can add up to ${MAX_GUESTS} special guests.` };
  }
  const all = getAllMembers(state);
  if (all.some((m) => normalizeKey(m.label) === key)) {
    return { ok: false, error: `"${label}" already has a list!` };
  }

  const slug = key.replace(/\s+/g, '-').slice(0, 14) || 'guest';
  let id = `guest-${slug}`;
  let suffix = 2;
  while (all.some((m) => m.id === id)) {
    id = `guest-${slug}-${suffix}`;
    suffix += 1;
  }

  const accent = GUEST_ACCENTS[currentGuests.length % GUEST_ACCENTS.length];
  const guest = { id, label, accent, tag: `${label}’s List`, isGuest: true };
  return {
    ok: true,
    guest,
    state: {
      ...state,
      guests: [...currentGuests, guest],
      lists: {
        ...state.lists,
        [id]: [],
      },
    },
  };
}

export function removeGuest(state, guestId) {
  if (isCoreListId(guestId)) return state;
  const currentGuests = Array.isArray(state.guests) ? state.guests : [];
  if (!currentGuests.some((g) => g.id === guestId)) return state;

  const nextLists = { ...state.lists };
  delete nextLists[guestId];
  const nextOverrides = { ...(state.readyOverrides || {}) };
  delete nextOverrides[guestId];

  return {
    ...state,
    guests: currentGuests.filter((g) => g.id !== guestId),
    lists: nextLists,
    readyOverrides: nextOverrides,
  };
}

export function setReadyOverride(state, listId, ready) {
  if (!isValidListId(listId, state)) {
    return { ok: false, error: 'Unknown family list.' };
  }
  const count = (state.lists[listId] || []).length;
  const nextOverrides = { ...(state.readyOverrides || {}) };
  if (ready) {
    if (count < 1) {
      return { ok: false, error: 'Add at least 1 name before marking this list ready.' };
    }
    nextOverrides[listId] = true;
  } else {
    delete nextOverrides[listId];
  }
  return {
    ok: true,
    state: {
      ...state,
      readyOverrides: nextOverrides,
    },
  };
}

export function addName(state, listId, rawName) {
  if (!isValidListId(listId, state)) {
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
    return { ok: false, error: `This list already has the maximum ${MAX_NAMES} names.` };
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
  if (!isValidListId(listId, state)) return state;
  const current = state.lists[listId] || [];
  if (index < 0 || index >= current.length) return state;
  const nextList = current.filter((_, i) => i !== index);
  const nextOverrides = { ...(state.readyOverrides || {}) };
  if (nextList.length === 0) delete nextOverrides[listId];
  return {
    ...state,
    lists: {
      ...state.lists,
      [listId]: nextList,
    },
    readyOverrides: nextOverrides,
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
  const members = getAllMembers(state);
  const overrides = state.readyOverrides || {};
  let totalEntered = 0;
  let listsComplete = 0;
  let listsStarted = 0;
  const perList = {};
  for (const member of members) {
    const count = (state.lists[member.id] || []).length;
    const overridden = count >= 1 && count < MIN_NAMES && Boolean(overrides[member.id]);
    const complete = count >= MIN_NAMES || overridden;
    totalEntered += count;
    if (count > 0) listsStarted += 1;
    if (complete) listsComplete += 1;
    perList[member.id] = {
      count,
      remaining: complete ? 0 : Math.max(0, MIN_NAMES - count),
      complete,
      overridden,
      started: count > 0,
    };
  }
  return {
    members,
    perList,
    totalEntered,
    totalTarget: members.length * MIN_NAMES,
    listsStarted,
    listsComplete,
    allComplete: members.length > 0 && listsComplete === members.length,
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
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const stem = short.endsWith('e') && short.length >= 4 ? short.slice(0, -1) : short;
  if (stem.length >= 3 && long.startsWith(stem)) {
    const tail = long.slice(stem.length);
    if (['y', 'ie', 'ey', 'a', 'e', 'i'].includes(tail)) return true;
    if (tail.length >= 2 && tail[0] === stem[stem.length - 1] && ['y', 'ie'].includes(tail.slice(1))) return true;
  }
  return false;
}

/**
 * Analyzes exact overlaps and close sound-alikes across all active family + guest lists.
 * Accepts either a plain `listsMap` (with optional `members` array) or a full `state` object.
 */
export function analyzeOverlaps(listsOrState, membersArg = null) {
  const isState = listsOrState && typeof listsOrState === 'object' && 'lists' in listsOrState;
  const listsMap = isState ? listsOrState.lists : (listsOrState || {});
  let members = membersArg || (isState ? getAllMembers(listsOrState) : null);
  if (!members) {
    const extraKeys = Object.keys(listsMap).filter((id) => !isCoreListId(id));
    members = [
      ...LISTS,
      ...extraKeys.map((id, i) => ({ id, label: id, accent: GUEST_ACCENTS[i % GUEST_ACCENTS.length], isGuest: true })),
    ];
  }

  const groups = new Map();

  for (const member of members) {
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

  const memberOrder = members.map((m) => m.id);
  const closeMatches = [];
  for (let i = 0; i < allEntries.length; i += 1) {
    for (let j = i + 1; j < allEntries.length; j += 1) {
      const a = allEntries[i];
      const b = allEntries[j];
      if (!isCloseNamePair(a.key, b.key)) continue;
      const combined = new Set([...a.pickedBy, ...b.pickedBy]);
      if (combined.size < 2) continue;
      closeMatches.push({
        a,
        b,
        members: memberOrder.filter((id) => combined.has(id)),
      });
    }
  }

  const totalLists = Math.max(1, members.length);
  return {
    exact,
    closeMatches,
    byKey,
    totalLists,
    uniqueCount: allEntries.length,
    unanimousCount: exact.filter((e) => e.count === totalLists).length,
  };
}

export function buildShareText(state) {
  const members = getAllMembers(state);
  const analysis = analyzeOverlaps(state);
  const labelFor = (id) => members.find((m) => m.id === id)?.label || id;
  const lines = ['Golden Retriever Girl Puppy Names', '================================='];

  if (analysis.exact.length) {
    lines.push('', 'Overlaps:');
    for (const item of analysis.exact) {
      const who = item.pickedBy.map(labelFor).join(', ');
      lines.push(`- ${item.display} (${item.count}/${members.length}: ${who})`);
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

  for (const member of members) {
    const items = state.lists[member.id] || [];
    lines.push('', `${member.label} (${items.length}):`);
    if (!items.length) lines.push('  (none yet)');
    else items.forEach((name, idx) => lines.push(`  ${idx + 1}. ${name}`));
  }
  return lines.join('\n');
}

export function createDemoState() {
  return {
    version: 2,
    lists: {
      dad: ['Sunny', 'Maple', 'Willow', 'Honey', 'Clover', 'Sadie', 'Waffles', 'Georgia', 'Scout', 'Piper'],
      mom: ['Sunny', 'Daisy', 'Honey', 'Poppy', 'Rosie', 'Hazel', 'Winnie', 'Pearl', 'Olive', 'Juniper'],
      boy: ['Sunny', 'Maple', 'Biscuit', 'Peaches', 'Buttercup', 'Nugget', 'Bella', 'Mochi', 'Cookie', 'Ginger'],
      girl: ['Sunny', 'Honey', 'Daisy', 'Clover', 'Rose', 'Belle', 'Luna', 'Lily', 'Clementine', 'Marigold'],
    },
    guests: [],
    readyOverrides: {},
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

// Reverses encodeStoragePayload without assuming the payload is a vault state (null if unreadable).
export function decodeRawPayload(raw) {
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
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function decodeStoragePayload(raw) {
  const parsed = decodeRawPayload(raw);
  return parsed === null ? null : sanitizeState(parsed);
}

export function sanitizeState(raw) {
  const base = createEmptyState();
  if (!raw || typeof raw !== 'object') return base;

  // Sanitize special guests first so we know which list IDs are valid
  if (Array.isArray(raw.guests)) {
    const usedIds = new Set(LISTS.map((m) => m.id));
    const usedLabels = new Set(LISTS.map((m) => normalizeKey(m.label)));
    for (const g of raw.guests) {
      if (base.guests.length >= MAX_GUESTS) break;
      const id = String(g?.id || '').trim();
      const label = cleanName(g?.label).slice(0, MAX_GUEST_LABEL);
      const labelKey = normalizeKey(label);
      if (!id || !label || !labelKey || usedIds.has(id) || usedLabels.has(labelKey)) continue;
      usedIds.add(id);
      usedLabels.add(labelKey);
      const accent = GUEST_ACCENTS.includes(g?.accent)
        ? g.accent
        : GUEST_ACCENTS[base.guests.length % GUEST_ACCENTS.length];
      base.guests.push({ id, label, accent, tag: `${label}’s List`, isGuest: true });
      base.lists[id] = [];
    }
  }

  const allMembers = getAllMembers(base);
  if (raw.lists && typeof raw.lists === 'object') {
    for (const member of allMembers) {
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

  if (raw.readyOverrides && typeof raw.readyOverrides === 'object') {
    for (const member of allMembers) {
      if (raw.readyOverrides[member.id] && (base.lists[member.id] || []).length >= 1) {
        base.readyOverrides[member.id] = true;
      }
    }
  }

  base.revealed = Boolean(raw.revealed);
  if (Array.isArray(raw.favorites)) {
    base.favorites = [...new Set(raw.favorites.map(normalizeKey).filter(Boolean))];
  }
  return base;
}
