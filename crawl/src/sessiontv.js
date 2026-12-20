// The TV in Session Zero (src/campaign/session.js): the join code and the party board while
// crawlers are made, then the reveal, the System's announcement, the countdown, the stairs and the
// door. Each part is built once when it starts (so its animations play once) and only its live
// bits (who's ready, the votes, the seconds) are refilled after that.

import { h, fill, portrait } from './ui.js';
import { qrSvg } from './qr.js';
import { play } from './sound.js';

const STEP_COUNT = 8; // builder.js STEPS + the review
const STEP_INDEX = { identity: 1, backgrounds: 2, stats: 3, combat: 4, personal: 5, story: 6, kit: 7, review: 8 };
const STEP_WORDS = { identity: 'who they are', backgrounds: 'their old life', stats: 'stats', combat: 'how they fight', personal: 'what haunts them', story: 'the night it happened', kit: 'what they carried', review: 'final checks' };

/**
 * @param {HTMLElement} el the stage's middle (tv.html #mid)
 * @param {{ demo: boolean }} o demo: sample mode, no QR code (the phones are tabs here)
 */
export function createSessionTv(el, { demo = false } = {}) {
  let shown = ''; // the part on screen: rebuilt only when this changes
  let live = {}; // the bits refilled on every update
  let tick = null;
  let bannerTimer = null;
  let lastSecs = null;

  let lineTimer = null;
  function stopTick() { clearInterval(tick); tick = null; clearTimeout(lineTimer); lineTimer = null; }

  /**
   * Read-aloud lines that come in one at a time, each waiting about as long as the one before
   * takes to read out. The box has a fixed height and keeps the newest line at the bottom, so a
   * long announcement scrolls up instead of running off the TV. Timers, not a frame loop.
   */
  function linesIn(lines, { first = 800, min = 3200, perChar = 45 } = {}) {
    const ps = lines.map((l) => h('p', null, l));
    const body = h('div', { class: 'sz-tv-lines' }, ps);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let i = 0;
    const next = () => {
      const p = ps[i++];
      if (!p) return;
      p.classList.add('on');
      lineTimer = setTimeout(next, Math.max(min, p.textContent.length * perChar));
    };
    if (reduce) ps.forEach((p) => p.classList.add('on'));
    else lineTimer = setTimeout(next, first);
    return body;
  }

  function gather(v, cp) {
    const url = !demo && v.joinUrl ? v.joinUrl : '';
    live.board = h('div', { class: 'sz-tv-board' });
    live.count = h('p', { class: 'sz-tv-count' });
    return h('div', { class: 'sz-tv sz-tv-gather' },
      h('div', { class: 'sz-tv-join' },
        url ? h('div', { class: 'qr' }, qrSvg(url)) : h('div', { class: 'qr sz-tv-sample' }, 'Sample mode', h('br'), 'Open play.html in another tab'),
        h('h2', null, 'Join the crawl'),
        h('p', { class: 'steps' }, '1. Scan the code. 2. Tell us your name. 3. Build a crawler, or take a ready-made one.'),
        url && !v.joinAnywhere ? h('p', { class: 'url' }, url) : null),
      h('div', { class: 'sz-tv-side' },
        h('h1', { class: 'sz-tv-title' }, cp.title),
        cp.blurb ? h('p', { class: 'sz-tv-blurb' }, cp.blurb) : null,
        live.count,
        live.board));
  }
  function fillGather(v, cp) {
    const ps = cp.players;
    const ready = ps.filter((p) => p.ready).length;
    live.count.textContent = ps.length ? `${ready} of ${ps.length} ready` : 'Waiting for the first crawler…';
    fill(live.board, ps.map((p) => {
      const c = p.crawlerId ? v.crawlers.find((x) => x.id === p.crawlerId) : null;
      const step = STEP_INDEX[p.step] || 0;
      const what = p.ready && c ? (p.mode === 'pregen' ? 'ready-made' : 'built from scratch')
        : p.mode === 'build' ? `building: ${STEP_WORDS[p.step] || '…'}` : p.mode === 'pregen' ? 'choosing a ready-made crawler' : 'just joined';
      return h('div', { class: `sz-tv-player${p.ready ? ' ready' : ''}` },
        c ? portrait(v.assetBase, c.portrait, c.name) : h('span', { class: 'portrait portrait-initials sz-tv-q', 'aria-hidden': 'true' }, '?'),
        h('div', { class: 'info' },
          h('b', null, p.ready && c ? c.name : p.summary?.name || p.name || 'Someone'),
          h('small', null, `${p.name}${p.ready && c ? '' : ''} · ${what}`),
          p.mode === 'build' && !p.ready ? h('div', { class: 'sz-tv-progress', style: { '--p': `${Math.round((step / STEP_COUNT) * 100)}%` } }) : null,
          p.summary?.picks?.length && !p.ready ? h('small', { class: 'muted' }, p.summary.picks.join(' · ')) : null),
        h('span', { class: 'mark', 'aria-hidden': 'true' }, p.ready ? '✓' : ''));
    }));
  }

  function reveal(v, cp) {
    const by = new Map(cp.players.filter((p) => p.crawlerId).map((p) => [p.crawlerId, p.name]));
    live.seen = h('p', { class: 'sz-tv-count' });
    return h('div', { class: 'sz-tv sz-tv-reveal' },
      h('h2', { class: 'sz-tv-head' }, 'Meet the party'),
      h('div', { class: 'sz-tv-cards' }, v.crawlers.filter((c) => !c.absent).map((c, i) => h('div', { class: 'sz-tv-card', style: { '--i': String(i) } },
        portrait(v.assetBase, c.portrait, c.name, 'portrait big'),
        h('b', { class: 'nm' }, c.name),
        h('small', null, [c.race, c.pronouns].filter(Boolean).join(' · ')),
        c.crawlerNumber ? h('small', { class: 'num' }, `Crawler #${c.crawlerNumber}`) : null,
        h('div', { class: 'sz-tv-stats' }, c.stats.map((s) => h('span', null, h('small', null, s.key.toUpperCase()), h('b', null, String(s.enhanced ?? '?'))))),
        h('small', null, `❤️ ${c.maxHp} · 🔷 ${c.maxMana} · ${c.attacks.map((a) => a.name.replace(/\s*\(.*\)$/, '')).join(' · ')}`),
        by.get(c.id) ? h('small', { class: 'by' }, `played by ${by.get(c.id)}`) : null))),
      live.seen);
  }

  function announce(v, cp) {
    const a = cp.announcement;
    if (!a) return h('div');
    return h('div', { class: 'sz-tv sz-tv-announce' },
      h('div', { class: 'sz-terminal big' },
        h('div', { class: 'hd' }, a.terminal?.header || 'SYSTEM MESSAGE', a.terminal?.stamp ? h('span', null, a.terminal.stamp) : null),
        linesIn(a.lines)));
  }

  function countdown(v, cp) {
    live.secs = h('b', { class: 'secs' });
    return h('div', { class: 'sz-tv sz-tv-countdown' }, h('small', null, 'The doors open in'), live.secs, h('small', null, 'seconds'));
  }
  function paintSecs(cp) {
    const s = Math.max(0, Math.ceil((cp.countdown.until - Date.now()) / 1000));
    if (s === lastSecs) return;
    lastSecs = s;
    live.secs.textContent = String(s);
    live.secs.classList.toggle('low', s <= 5);
    if (s > 0 && s <= 5) play('step');
  }

  function stairs(v, cp) {
    const st = cp.stairs;
    if (!st) return h('div');
    return h('div', { class: 'sz-tv sz-tv-stairs' },
      h('div', { class: 'sz-tv-read' }, linesIn(st.lines, { first: 600, min: 5000, perChar: 55 })));
  }

  function door(v, cp) {
    const d = cp.door;
    live.votes = h('div', { class: 'sz-tv-votes' });
    live.teaser = h('div', { class: 'sz-tv-teaser' });
    return h('div', { class: 'sz-tv sz-tv-door' },
      h('h2', { class: 'sz-tv-question' }, d.question),
      d.text ? h('p', { class: 'sz-tv-blurb' }, d.text) : null,
      live.votes,
      live.teaser);
  }
  function fillDoor(v, cp) {
    const d = cp.door;
    const voters = v.crawlers.filter((c) => d.voted.includes(c.id) || d.missing.includes(c.id));
    fill(live.votes, d.options.map((o) => h('div', { class: `sz-tv-option${d.result && d.result.counts[o.id] === Math.max(...Object.values(d.result.counts)) && d.result.counts[o.id] ? ' lead' : ''}` },
      h('b', null, o.label),
      o.hint ? h('small', null, o.hint) : null,
      // before everyone has voted the TV shows how many have, not who chose what
      d.result ? h('div', { class: 'who' }, voters.filter((c) => d.result.votes[c.id] === o.id).map((c) => portrait(v.assetBase, c.portrait, c.name))) : null)),
      d.result ? null : h('p', { class: 'sz-tv-count' }, `${d.voted.length} of ${voters.length} have voted`));
    if (d.result && !live.teaser.firstChild) {
      if (d.teaser) {
        fill(live.teaser, h('div', { class: 'sz-tv-banner' }, h('b', null, d.teaser.title || 'To be continued…'), d.teaser.text ? h('small', null, d.teaser.text) : null));
        play('achievement');
      } else if (d.hasPlay) {
        fill(live.teaser, h('div', { class: 'sz-tv-banner' }, h('b', null, 'The door swings open…'), h('small', null, 'Welcome to Floor One.')));
        play('reveal');
      }
    }
  }

  const PARTS = { gather, reveal, announce, countdown, stairs, door };
  return {
    /** Draw Session Zero for this view (call on every update). */
    render(v) {
      const cp = v.campaign;
      if (cp.phase !== shown) {
        shown = cp.phase;
        live = {};
        lastSecs = null;
        stopTick();
        fill(el, (PARTS[cp.phase] || (() => h('div')))(v, cp), live.banner = h('div', { class: 'sz-tv-pop', role: 'status' }));
        if (cp.phase === 'countdown') tick = setInterval(() => { if (live.secs) paintSecs(cp); }, 250);
      }
      if (cp.phase === 'gather') fillGather(v, cp);
      if (cp.phase === 'reveal' || cp.phase === 'announce' || cp.phase === 'stairs') {
        if (live.seen) live.seen.textContent = cp.notSeen.length ? `Tap Continue on your phone · waiting for ${cp.notSeen.length}` : '';
      }
      if (cp.phase === 'countdown') { live.until = cp.countdown.until; paintSecs(cp); }
      if (cp.phase === 'door' && cp.door) fillDoor(v, cp);
    },
    /** A Session Zero moment (session.js fx): someone joined, someone's ready. */
    fx(f) {
      if (!live.banner) return;
      const text = f.kind === 'session-joined' ? `👋 ${f.name || 'Someone'} joined`
        : f.kind === 'session-ready' ? `✓ ${f.name} is ready` : f.kind === 'session-number' ? `${f.name}: crawler #${Number(f.number).toLocaleString('en-US')}` : '';
      if (!text) return;
      fill(live.banner, text);
      live.banner.classList.remove('on');
      requestAnimationFrame(() => live.banner.classList.add('on'));
      play(f.kind === 'session-ready' ? 'achievement' : 'ping');
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => live.banner?.classList.remove('on'), 3200);
    },
    /** Leaving Session Zero: forget what was drawn. */
    reset() { shown = ''; live = {}; stopTick(); },
  };
}
