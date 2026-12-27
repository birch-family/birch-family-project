// Plain-language save status. "Saved" is only ever claimed when the names on screen match what
// Family Cloud itself last sent back, never just because the cloud was reachable.

import { getAllMembers, normalizeKey } from './logic.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Per list: how many names were added or removed here that the vault copy doesn't have yet. */
export function countUnsaved(vault, local) {
  const ids = new Set([...getAllMembers(vault), ...getAllMembers(local)].map((m) => m.id));
  const out = {};
  for (const id of ids) {
    const a = new Set((vault.lists[id] || []).map(normalizeKey));
    const b = new Set((local.lists[id] || []).map(normalizeKey));
    const count = [...a].filter((k) => !b.has(k)).length + [...b].filter((k) => !a.has(k)).length;
    if (count) out[id] = count;
  }
  return out;
}

/**
 * mode: 'cloud' | 'device' (cloud not in use here) | 'demo'
 * confirmedAt: when Family Cloud last confirmed its copy during this visit (0 = not yet)
 */
export function describeSaveStatus({ mode, unsaved = {}, otherUnsaved = false, busy = false, authRequired = false, failed = false, confirmedAt = 0, time = '' }) {
  if (mode === 'demo') return { tone: 'muted', title: 'Sample names', detail: 'Nothing here is saved.' };
  if (mode === 'device') return { tone: 'muted', title: 'Saved on this device only', detail: 'Family Cloud is off here, so other devices won’t see these lists.' };

  const count = Object.values(unsaved).reduce((sum, n) => sum + n, 0);
  const pending = count > 0 || otherUnsaved;
  if (authRequired) {
    return {
      tone: 'bad',
      title: 'Not connected to Family Cloud',
      detail: 'Names entered here stay on this device until you enter the family passcode.',
      action: 'passcode',
    };
  }
  if (!confirmedAt && !failed) return { tone: 'busy', title: 'Checking Family Cloud…', detail: 'Comparing this device with the saved lists.' };
  if (pending && busy) return { tone: 'busy', title: 'Saving to Family Cloud…', detail: 'Keep this page open for a moment.' };
  if (failed) {
    return pending || !confirmedAt
      ? {
        tone: 'bad',
        title: count ? `${plural(count, 'change')} not saved to the cloud` : 'Can’t confirm these lists are saved',
        detail: 'They’re still on this device. We’ll keep trying while this page is open.',
        action: 'retry',
      }
      : { tone: 'warn', title: 'Can’t reach Family Cloud right now', detail: `Everything here was saved as of ${time}.`, action: 'retry' };
  }
  if (pending) return { tone: 'warn', title: count ? `${plural(count, 'change')} not saved yet` : 'Changes not saved yet', detail: 'Tap Submit in the open list, or Save now.', action: 'save' };
  return { tone: 'good', title: 'All lists saved to Family Cloud', detail: `Confirmed at ${time}. Other devices get these same lists when they sync.` };
}

/** The short line on one list's card. */
export function describeListStatus(status, unsavedCount, nameCount, confirmed = false) {
  if (status.tone === 'muted') return null;
  if (unsavedCount) {
    return status.tone === 'busy'
      ? { tone: 'busy', text: 'Saving…' }
      : { tone: 'bad', text: `${plural(unsavedCount, 'change')} only on this device` };
  }
  if (!nameCount) return null;
  // One list failing to save says nothing bad about lists the vault already confirmed.
  if (confirmed) return { tone: 'good', text: `${plural(nameCount, 'name')} saved to cloud` };
  if (status.tone === 'busy') return { tone: 'busy', text: 'Checking…' };
  return { tone: 'bad', text: 'Not confirmed as saved' };
}
