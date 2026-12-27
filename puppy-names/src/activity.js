// Spoiler-free notes about what other devices changed: which list, how many names, what kind of
// device. Never the names themselves.

import { getAllMembers, normalizeKey } from './logic.js';
import { sameNames } from './history.js';

const plural = (n) => `${n} ${n === 1 ? 'name' : 'names'}`;

/** Lists that differ between the vault as this device last saw it and the vault now. */
export function diffVaults(before, after) {
  const ids = (state) => new Set(getAllMembers(state).map((m) => m.id));
  const oldIds = ids(before);
  const newIds = ids(after);
  const updates = [];
  for (const member of getAllMembers(after)) {
    const a = new Set((before.lists[member.id] || []).map(normalizeKey));
    const b = new Set((after.lists[member.id] || []).map(normalizeKey));
    const added = [...b].filter((k) => !a.has(k)).length;
    const removed = [...a].filter((k) => !b.has(k)).length;
    const isNew = !oldIds.has(member.id);
    if (added || removed || isNew) updates.push({ listId: member.id, label: member.label, added, removed, isNew });
  }
  for (const member of getAllMembers(before)) {
    if (!newIds.has(member.id)) updates.push({ listId: member.id, label: member.label, added: 0, removed: 0, isGone: true });
  }
  return updates;
}

/** The device that produced a list's current names, if the shared log already says so. */
export function findDevice(entries, listId, names = [], ownIds = new Set()) {
  const entry = entries.findLast((e) => e.listId === listId && e.kind !== 'device' && !ownIds.has(e.id));
  return entry && sameNames(entry.after, names) ? entry.device : '';
}

function describePlace(device, ownDevice) {
  const kind = String(device || '').replace(/ \(.*\)$/, '');
  if (!kind || kind === 'Unknown device') return 'on another device';
  if (kind === String(ownDevice || '').replace(/ \(.*\)$/, '')) return `on another ${kind}`;
  return `on ${/^[AEIOUaeiou]/.test(kind) ? 'an' : 'a'} ${kind}`;
}

export function describeUpdate({ label, added, removed, isNew, isGone, device }, ownDevice = '') {
  const where = describePlace(device, ownDevice);
  if (isGone) return `${label}’s list was removed ${where}.`;
  if (isNew) return `${label}’s list was created ${where}${added ? ` with ${plural(added)}` : ''}.`;
  const parts = [added && `${plural(added)} added`, removed && `${plural(removed)} removed`].filter(Boolean);
  return `${label}’s list was updated ${where}: ${parts.join(', ')}.`;
}
