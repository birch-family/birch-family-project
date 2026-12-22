// The Notes card in Crawl World: a crawler's own notebook, and the marks other people have left in the room.
//
// These used to be one list of purple boxes. They're different things. "My notes" belong to the player: they
// write them or pin them from the feed, and the AI GM reads them too. "Marks" belong to the room: the GM
// leaves one when somebody changes a place for good, and every visitor sees it.

import { h, btn } from '../ui.js';
import { ROOM_BY_ID } from './map.js';
import { markKey } from './state.js';

const ago = (ms) => (ms < 90_000 ? 'just now' : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min ago` : ms < 129_600_000 ? `${Math.round(ms / 3_600_000)} h ago` : `${Math.round(ms / 86_400_000)} days ago`);
/** A line from the feed, as it's kept in a notebook: the way world/pin stores it. */
export const pinText = (text) => String(text || '').replace(/^\s*(?:💬 You: |[\p{Extended_Pictographic}\uFE0F\u200D]+\s*)/u, '').replace(/\s*\(sent to 24\/7 AI GM…\)$/, '').replace(/\s+/g, ' ').trim().slice(0, 240).trim();
export const pinFor = (me, text) => (me.pins || []).find((p) => p.text === pinText(text)) || null;

const SHOWN = 4;

/** send(action), ask(text): put words in the GM's box, walkTo(roomId), redraw(). */
export function createNotes({ send, ask, walkTo, redraw }) {
  let draft = ''; let all = false; let open = ''; let hiddenToo = false;
  const add = (box) => { const text = box.value.trim(); if (!text) { box.focus(); return; } draft = ''; box.value = ''; send({ type: 'world/pin', text }); };

  function mine(me) {
    const pins = [...(me.pins || [])].reverse(); const list = all ? pins : pins.slice(0, SHOWN);
    const box = h('input', { type: 'text', id: 'worldNote', maxlength: '240', enterkeyhint: 'done', dataset: { draft: '1' }, value: draft, placeholder: 'Write yourself a note…', 'aria-label': 'New note', oninput: (e) => { draft = e.target.value; } });
    return [
      h('form', { class: 'wnotes-add', onsubmit: (e) => { e.preventDefault(); add(box); } }, box, h('button', { type: 'submit', class: 'small' }, 'Add')),
      pins.length ? h('ul', { class: 'wnotes-list' }, list.map((p) => {
        const room = ROOM_BY_ID.get(p.roomId); const here = p.roomId === me.roomId; const near = room?.floor === ROOM_BY_ID.get(me.roomId)?.floor;
        return h('li', { class: 'wnote' },
          h('p', null, p.text),
          h('div', { class: 'wnote-acts' },
            !room ? null : here ? h('span', { class: 'muted small' }, '📍 Here') : near ? btn(`📍 ${room.title}`, () => walkTo(p.roomId), { class: 'ghost small', title: `Walk to ${room.title}` }) : h('span', { class: 'muted small' }, `📍 ${room.title}, upstairs`),
            btn('💬 Ask the GM', () => ask(`About my note “${p.text}”: `), { class: 'ghost small' }),
            btn('Unpin', () => send({ type: 'world/unpin', pinId: p.id }), { class: 'ghost small', 'aria-label': `Unpin: ${p.text.slice(0, 60)}` })));
      })) : h('p', { class: 'muted small' }, 'Nothing here yet. Write a note, or press 📌 on anything in your feed to keep it.'),
      pins.length > SHOWN ? btn(all ? 'Show fewer' : `Show all ${pins.length}`, () => { all = !all; redraw(); }, { class: 'ghost small' }) : null,
    ];
  }

  function marks(me, rt, now) {
    const list = (rt?.storyNotes || []); if (!list.length) return null;
    const gone = new Set(me.hiddenMarks || []); const isGone = (t) => gone.has(markKey(me.roomId, t));
    const away = list.filter(isGone).length; const show = hiddenToo ? list : list.filter((t) => !isGone(t));
    return h('section', { class: 'wmarks', 'aria-label': 'Marks left in this room' },
      h('h3', null, '✍️ Left in this room'),
      h('p', { class: 'muted small' }, 'Things somebody changed here for good. Everyone who visits sees them, and the GM remembers them.'),
      h('ul', { class: 'wnotes-list' }, [...show].reverse().map((text) => {
        const key = markKey(me.roomId, text); const info = (rt.storyInfo || []).find((x) => x.text === text); const isOpen = open === key;
        return h('li', { class: `wnote wmark${isGone(text) ? ' is-gone' : ''}` },
          btn(h('span', null, text), () => { open = isOpen ? '' : key; redraw(); }, { class: 'wmark-head', 'aria-expanded': String(isOpen) }),
          isOpen ? h('div', { class: 'wnote-more' },
            h('span', { class: 'muted small' }, info ? `${info.by === me.name ? 'You did this' : `Left by ${info.by}`}, ${ago(now - info.at)}.` : 'Nobody remembers who did this.'),
            h('div', { class: 'wnote-acts' },
              btn('💬 Do something with it', () => ask(`I go over to this: “${text}”. I `), { class: 'small' }),
              pinFor(me, text) ? h('span', { class: 'muted small' }, '📌 In your notes') : btn('📌 Keep in my notes', () => send({ type: 'world/pin', text: pinText(text) }), { class: 'ghost small' }),
              btn(isGone(text) ? 'Show again' : 'Hide for me', () => { open = ''; send({ type: 'world/hide-mark', roomId: me.roomId, text }); }, { class: 'ghost small' }))) : null);
      })),
      away ? btn(hiddenToo ? 'Hide them again' : `Show ${away} you’ve hidden`, () => { hiddenToo = !hiddenToo; redraw(); }, { class: 'ghost small' }) : null);
  }

  return {
    /** How many marks this crawler can see in the room. */
    shown: (me, rt) => { const gone = new Set(me.hiddenMarks || []); return (rt?.storyNotes || []).filter((t) => !gone.has(markKey(me.roomId, t))).length; },
    render: (me, rt, now) => h('section', { class: 'card wnotes', id: 'worldNotes', 'aria-label': 'Notes' },
      h('h2', { class: 'world-section-title' }, '📌 My notes', h('span', { class: 'muted small' }, 'Only you see these. The AI GM reads them too.')),
      mine(me), marks(me, rt, now)),
    /** What changes how the card looks, for the page's "has anything changed" check. */
    signature: (me, rt) => [(me.pins || []).map((p) => p.id).join(), (me.hiddenMarks || []).length, (rt?.storyNotes || []).join('¦')].join('~'),
  };
}
