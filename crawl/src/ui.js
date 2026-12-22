// Small DOM helpers shared by every screen. No innerHTML with content text: pack text is
// inserted as text nodes, never parsed as HTML.

/** h('div', { class: 'x', onclick: fn }, 'text', child, [more]) */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') {
        // custom properties (--x) need setProperty; Object.assign silently drops them
        for (const [sk, sv] of Object.entries(v)) if (sv !== undefined && sv !== null) (sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv));
      }
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** A <button type="button">. */
export const btn = (label, onclick, attrs = {}) => h('button', { type: 'button', ...attrs, onclick }, label);

/** Replace an element's children. */
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

/** Opened copies of the sealed adventure's files (vault.js), by pack path, for the base 'sealed:'. */
export const sealedAssets = new Map();

/** Resolve a pack image path ("img/x.png") against the content base, or '' if none. */
export const asset = (base, path) => (!path ? '' : /^(https?:|data:|blob:|\/)/.test(path) ? path : base === 'sealed:' ? sealedAssets.get(path) || '' : `${base}${path}`);

/** A portrait image, or a colored circle with initials when the pack has no picture. */
export function portrait(base, src, name, cls = 'portrait') {
  if (src) return h('img', { class: cls, src: asset(base, src), alt: '', loading: 'lazy', decoding: 'async' });
  const initials = String(name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  let hash = 0;
  for (const ch of String(name)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return h('span', { class: `${cls} portrait-initials`, style: { background: `hsl(${hash % 360} 55% 38%)` }, 'aria-hidden': 'true' }, initials);
}

/**
 * A health bar: one continuous bar, filled from the left, colored by how full it is (a red →
 * amber → green gradient across the whole track, so a low bar shows only red), with the numbers
 * written on top.
 *   healthBar({ hp: 23, max: 40, label })                  → "23 / 40"
 *   healthBar({ pct: 0.5, text: 'percent', label })        → "50%"
 * `text: 'none'` leaves the words off.
 */
export function healthBar({ hp = null, max = null, pct = null, text = 'numbers', label = 'Health' } = {}) {
  const raw = pct ?? (max > 0 ? hp / max : 0);
  const p = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
  const percent = Math.round(p * 100);
  const words = text === 'numbers' && max > 0 ? `${Math.max(0, hp)} / ${max}` : text === 'percent' ? `${percent}%` : '';
  return h('span', {
    class: 'hbar',
    role: 'meter',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': String(percent),
    'aria-valuetext': words ? (text === 'numbers' ? `${Math.max(0, hp)} of ${max} health` : `${percent}% health`) : `${percent}%`,
    'aria-label': label,
    style: { '--hb-empty': `${100 - percent}%` },
  }, h('span', { class: 'hb-empty', 'aria-hidden': 'true' }), words ? h('span', { class: 'hb-text', 'aria-hidden': 'true' }, words) : null);
}

/** Mana pips. A big pool (more than 10) shows as one pip and a number so it can't overflow a phone or TV card. */
export function manaPips(cur, max) {
  if (!max) return null;
  if (max > 10) return h('span', { class: 'mana mana-num', 'aria-label': `Mana ${cur} of ${max}` }, h('span', { class: `pip${cur > 0 ? ' on' : ''}` }), `${cur}/${max}`);
  const el = h('span', { class: 'mana', 'aria-label': `Mana ${cur} of ${max}` });
  for (let i = 0; i < max; i += 1) el.append(h('span', { class: `pip${i < cur ? ' on' : ''}` }));
  return el;
}

/** Coalesce many state updates into one render per frame. */
export function scheduler(render) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  };
}

/** mm:ss until `endsAt`. */
export function countdown(endsAt, now = Date.now()) {
  const s = Math.max(0, Math.round((endsAt - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const modText = (n) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : '+0');

/** Keep the screen on while the page is open (awake.js). */
export { stayAwake as keepAwake } from './awake.js';

/** Text with *a stressed word* in it, as the page should show it: the stars become italics. */
export const stressed = (text) => String(text ?? '').split(/(\*(?=\S)[^*\n]{1,60}?\S?\*(?!\w))/).filter(Boolean).map((s) => (/^\*[^*]+\*$/.test(s) ? h('em', null, s.slice(1, -1)) : s));
