// The details card for an item named in the feed: hover it, tab to it, or tap it.
// One card for the whole page. It lives outside the app element, so a re-render doesn't close it.

import { h } from '../ui.js';
import { itemStatLine, slotLabel } from '../gear.js';
import { label, partsThatFit } from '../kit/kit.js';

export function createItemCard({ describe }) {
  const card = h('div', { class: 'witem-card', role: 'tooltip', id: 'worldItemCard' });
  card.hidden = true;
  document.body.append(card);
  let open = null; // { key, id, pinned }
  let syncedAt = 0;

  function place(anchor) {
    const a = anchor.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - c.width - 8, a.left));
    const above = a.bottom + 8 + c.height > window.innerHeight && a.top - 8 - c.height > 0;
    card.style.left = `${left}px`;
    card.style.top = `${above ? a.top - c.height - 8 : a.bottom + 8}px`;
  }
  function close() {
    if (!open) return;
    open = null;
    card.hidden = true;
    document.querySelectorAll('.witem-link[aria-expanded="true"]').forEach((el) => el.setAttribute('aria-expanded', 'false'));
  }
  /** What the Game Master could add to it, so players know to ask. */
  function takes(item) {
    const fits = partsThatFit(item).filter((p) => !item.parts?.includes(p)).map((p) => label(p).toLowerCase());
    return fits.length ? h('div', { class: 'witem-fits' }, `🔧 Ask the GM to add: ${fits.slice(0, 5).join(', ')}`) : null;
  }
  function show(anchor, id, pinned) {
    const d = describe(id);
    if (!d) return;
    close();
    // A pack item's own text already lists its numbers. An AI-made one's never does.
    const stats = d.item.custom ? itemStatLine(d.item) : (d.item.equippable ? slotLabel(d.item) : '');
    card.replaceChildren(
      h('div', { class: 'witem-head' }, h('b', null, `${d.item.icon || '📦'} ${d.item.name}`), h('span', { class: `witem-rarity r-${d.item.rarity || 'common'}` }, d.item.rarity || 'common')),
      ...[stats && h('div', { class: 'witem-stats' }, stats), d.use && h('div', { class: 'witem-stats' }, d.use), d.item.text && h('p', null, d.item.text), takes(d.item), h('div', { class: 'witem-own' }, d.own)].filter(Boolean));
    card.hidden = false;
    open = { key: anchor.dataset.itemKey, id, pinned };
    anchor.setAttribute('aria-expanded', 'true');
    place(anchor);
  }

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  document.addEventListener('pointerdown', (e) => { if (open && !e.target.closest?.('.witem-link, .witem-card')) close(); });
  window.addEventListener('scroll', () => { if (open && performance.now() - syncedAt > 150) close(); }, { passive: true, capture: true });

  return {
    /** A button that names an item. `key` tells two mentions of the same item apart. */
    link(id, name, key, rarity = 'common') {
      const el = h('button', {
        type: 'button', class: `witem-link r-${rarity}`, dataset: { itemKey: key }, 'aria-expanded': 'false', 'aria-describedby': 'worldItemCard',
        onpointerenter: (e) => { if (e.pointerType === 'mouse' && !open?.pinned) show(el, id, false); },
        onpointerleave: (e) => { if (e.pointerType === 'mouse' && !open?.pinned) close(); },
        onfocus: () => { if (!open && el.matches(':focus-visible')) show(el, id, false); },
        onblur: () => { if (!open?.pinned) close(); },
        onclick: () => { if (open?.pinned && open.key === key) close(); else show(el, id, true); },
      }, name);
      return el;
    },
    /** After a render: stay with the same item if it is still on the page. */
    sync(root) {
      if (!open) return;
      syncedAt = performance.now(); // putting the feed back where it was isn't the player scrolling
      const el = [...root.querySelectorAll('.witem-link')].find((x) => x.dataset.itemKey === open.key);
      if (!el) { close(); return; }
      el.setAttribute('aria-expanded', 'true');
      place(el);
    },
    close,
  };
}
