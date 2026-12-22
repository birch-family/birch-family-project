// The "Story so far" page: everything a crawler has said to the AI Game Master and what came of it, to read
// back like a book. Used on the player's page (their own story) and the host's (anyone's).

import { h, btn } from '../ui.js';
import { isHighlight, mergeStory, storyKey, storyText } from './story.js';

const time = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (at) => new Date(at).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

/** Save text to the reader's computer. */
export function saveText(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

/**
 * fetchPage({ who, before }) → Promise<{ entries, more } | null>: older pages, or null if nobody answered.
 * recent(who): what's already on this device. roomName(id). redraw().
 */
export function createStory({ fetchPage, recent, roomName, redraw }) {
  let who = ''; let pages = []; let more = null; let busy = false; let quiet = false;
  let oldestFirst = false; let best = false;
  let drawn = { sig: '', el: null };

  const entries = () => {
    // Once the host has sent pages, only add what's newer than where they start: this device may have gaps further back.
    const mine = recent(who);
    return pages.length ? mergeStory(pages, mine.filter((e) => e.at >= pages[0].at)) : mine;
  };

  async function load(before) {
    if (busy) return false;
    const asked = who;
    busy = true; redraw();
    const got = await fetchPage({ who, before }).catch(() => null);
    if (asked !== who) return false;
    busy = false; quiet = !got;
    if (got) { pages = mergeStory(pages, got.entries); more = got.more; }
    redraw();
    return !!got;
  }
  const earlier = () => load(pages.length ? storyKey(pages[0]) : '');
  async function all() { while (more !== false) if (!(await earlier())) return false; return true; }

  function exchange(e) {
    const nat = e.roll?.nat;
    return h('article', { class: `wstory-x${nat ? ` nat${nat}` : ''}` },
      h('div', { class: 'wstory-when muted small' }, time(e.at), nat ? h('b', { class: 'wstory-nat' }, nat === 20 ? '★ Natural 20' : '✖ Natural 1') : e.roll?.longshot && e.roll.ok ? h('b', { class: 'wstory-nat' }, '★ Long shot') : null),
      e.said ? h('p', { class: 'wstory-said' }, e.said) : null,
      e.roll ? h('p', { class: `wstory-roll${e.roll.ok ? ' ok' : ''}` }, `🎲 ${e.roll.label}: rolled ${e.roll.total}${e.roll.longshot ? ', needing a natural 20' : ` against ${e.roll.dc}`}. ${e.roll.ok ? 'It worked.' : 'It didn’t work.'}`) : null,
      h('p', { class: 'wstory-reply' }, h('b', null, `${e.human ? '🎙️ ' : ''}${e.title}. `), e.reply),
      e.got ? h('div', { class: 'wf-chips' }, e.got.map((g) => h('span', { class: 'wf-chip' }, g))) : null);
  }

  function book(list) {
    const sig = [who, oldestFirst, best, list.length, list.length ? storyKey(list[0]) + storyKey(list.at(-1)) : ''].join('|');
    if (sig === drawn.sig) return drawn.el;
    const out = []; let today = ''; let room = null;
    for (const e of oldestFirst ? list : [...list].reverse()) {
      if (day(e.at) !== today) { today = day(e.at); room = null; out.push(h('h3', { class: 'wstory-day' }, today)); }
      if (e.big) { out.push(h('p', { class: 'wstory-big' }, e.big)); continue; }
      if (e.room && e.room !== room) { room = e.room; out.push(h('h4', { class: 'wstory-room' }, `📍 ${roomName(room)}`)); }
      out.push(exchange(e));
    }
    drawn = { sig, el: h('div', { class: 'wstory-book' }, out) };
    return drawn.el;
  }

  return {
    /** Point it at a crawler, and ask for their newest page. */
    open(id) {
      if (id !== who) { who = id; pages = []; more = null; busy = false; quiet = false; }
      if (id) load('');
    },
    get who() { return who; },
    /** Whatever changes how the page looks. */
    signature: () => { const l = who ? entries() : []; return [who, l.length, l.at(-1)?.id || '', busy, quiet, more, oldestFirst, best].join('~'); },
    render(name) {
      const every = entries(); const list = best ? every.filter(isHighlight) : every;
      const flip = async () => { if (!oldestFirst && !(await all())) return; oldestFirst = !oldestFirst; redraw(); };
      const older = more ? btn(busy ? 'Fetching…' : 'Show earlier', earlier, { class: 'ghost small wstory-older', disabled: busy }) : null;
      return h('section', { class: 'card wstory', id: 'worldStory', 'aria-label': 'Story so far' },
        h('div', { class: 'wstory-head' },
          h('h2', { class: 'world-section-title' }, `📖 ${name}: the story so far`),
          h('div', { class: 'row wrap', style: { gap: '6px' } },
            btn(oldestFirst ? 'Newest first' : 'From the beginning', flip, { class: 'ghost small', disabled: busy }),
            btn('★ Best moments', () => { best = !best; redraw(); }, { class: best ? 'small on' : 'ghost small', 'aria-pressed': String(best) }),
            btn('⬇️ Save as text', async () => { const whole = await all(); saveText(`${name.replace(/[^\w-]+/g, '-')}-story.txt`, storyText(name, entries(), { roomName })); if (!whole) redraw(); }, { class: 'ghost small', disabled: busy || !every.length }))),
        quiet ? h('div', { class: 'wstory-quiet small', role: 'status' }, h('span', null, 'The host didn’t answer, so this is only what’s on this device. Older pages need the host page to be open.'), btn('Try again', () => load(''), { class: 'ghost small' })) : null,
        list.length ? null : h('p', { class: 'muted small' }, busy ? 'Finding your story…' : best ? 'No natural 20s, natural 1s or big moments yet. Go and make some.' : 'Nothing yet. The first thing you say to the AI Game Master starts it.'),
        oldestFirst ? older : null, book(list), oldestFirst ? null : older);
    },
  };
}
