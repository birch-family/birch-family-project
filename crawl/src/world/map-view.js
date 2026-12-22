// The map of whichever floor you're on: a floor plan you can drag, zoom and tap.
//
// One map is made when the page opens and lives as long as the page does. The rest of the page is rebuilt
// on every update from the host, and a map that was rebuilt along with it lost taps. This one is only told
// what changed (update()), handles every tap itself, and answers it before anything goes to the host.
//
// Tap a place and your crawler walks there, however far it is. The rules for that are planRoute and
// world/move; this file only draws and asks.

import { isRestoring } from './keep-place.js';
import { jobMark } from './city-ui.js';
import { h, btn } from '../ui.js';
import {
  FLOORS, FLOOR_SIZE, ROOM_BY_ID, floorOf, hoodBox, hoodOf, effectiveFog, planRoute, nearestWhere, walkLine, mapLabel, placeAt, isStairwell, isCrawlerOnline,
} from './map.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, String(v));
  el.append(...kids.filter((x) => x !== null && x !== undefined));
  return el;
};
const KIND_ICON = { entry: '🚪', corridor: '🏮', guild: '🏛️', loot: '📦', hub: '💬', danger: '⚔️', saferoom: '🛡️', stairwell: '⬇️', street: '' };
const iconOf = (r) => (r.boss ? '☠️' : KIND_ICON[r.kind] ?? '');
const KIND_WORD = { saferoom: 'Safe room', guild: 'Safe room', stairwell: 'Way down', street: 'Street', hub: 'Meeting place', loot: 'Worth searching', danger: 'Dangerous' };
const kindWord = (r) => (r.boss ? 'Boss' : KIND_WORD[r.kind] || '');
const FAR = 0.5; // zoomed out past this, names don't fit and neighborhoods are what you tap
const [MIN_Z, MAX_Z] = [0.12, 1.9];
const stops = (n) => `${n} ${n === 1 ? 'stop' : 'stops'} away`;
const line = (pts) => pts.map((p) => p.join()).join(' ');
const alive = (world, id) => (world?.rooms?.[id]?.mobs || []).filter((m) => !m.down);

/**
 * onGo(roomId): the player wants to walk there. onPick(roomId): the host's map, where tapping selects.
 * Returns the element to put on the page, update(state) to call whenever anything changes, and note(text)
 * to say something under the map.
 */
export function createWorldMap({ onGo = () => {}, onPick = null, onLook = null } = {}) {
  const god = !!onPick;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const layer = Object.fromEntries(['hoods', 'ways', 'route', 'rooms', 'names', 'pins'].map((k) => [k, svg('g', { class: `wmap-${k}` })]));
  const cam = svg('g', { class: 'wmap-cam' }, ...Object.values(layer));
  const board = svg('svg', { class: 'wmap-svg', role: 'group' }, cam);
  const tool = (icon, label, fn, cls = '') => btn(icon, fn, { class: `wmap-tool${cls}`, 'aria-label': label, title: label });
  const tools = h('div', { class: 'wmap-tools' },
    tool('＋', 'Zoom in', () => zoomBy(1.45), ' zoom'), tool('−', 'Zoom out', () => zoomBy(1 / 1.45), ' zoom'),
    god ? null : tool('◎', 'Find me', () => showMe()), tool('⛶', 'Show the whole floor', () => showAll()));
  const view = h('div', { class: 'wmap-view' }, board, tools);
  const says = h('span', { class: 'wmap-says' });
  const act = h('span', { class: 'wmap-act' });
  const bar = h('div', { class: 'wmap-bar', role: 'status' }, says, act);
  const quick = h('div', { class: 'wmap-quick' });
  const listBody = h('div', { class: 'wmap-places' });
  const listHead = h('summary');
  const list = h('details', { class: 'wmap-list', ontoggle: () => drawList() }, listHead, listBody);
  const el = h('div', { class: 'wmap' }, view, bar, ...(god ? [] : [quick, list]));

  let F = null; // the floor being shown
  let state = null; // the last thing update() was told
  let fog = null;
  const roomEls = new Map(); const wayEls = new Map(); const hoodEls = new Map(); const pinEls = new Map();
  const size = { w: 0, h: 0 };
  let c = { x: 0, y: 0, z: 1 }; let placed = false;
  let walk = null; // { points, lens, total, t0, ms } while your pin is on its way
  let shownTrip; let goal = null; let asking = null; let why = ''; let hover = null; let flash = ''; let flashUntil = 0; let listSig = '';

  // ------------------------------------------------------------------ camera
  function aim(next) {
    c = { x: Math.max(0, Math.min(FLOOR_SIZE.w, next.x)), y: Math.max(0, Math.min(FLOOR_SIZE.h, next.y)), z: Math.max(MIN_Z, Math.min(MAX_Z, next.z)) };
    cam.setAttribute('transform', `translate(${size.w / 2} ${size.h / 2}) scale(${c.z}) translate(${-c.x} ${-c.y})`);
    board.classList.toggle('far', c.z < FAR);
    board.style.setProperty('--un', String(1 / c.z)); // text that keeps its size on screen
  }
  let glide = 0; let follow = false; // whether the view is keeping up with a walk
  /** The player is moving the map themselves: stop moving it for them. */
  const takeOver = () => { cancelAnimationFrame(glide); follow = false; };
  function glideTo(to, ms = 380) {
    takeOver();
    if (calm.matches || !size.w) { aim(to); return; }
    const from = { ...c }; let t0 = null;
    const step = (t) => { t0 ??= t; const k = Math.min(1, (t - t0) / ms); const e = 1 - (1 - k) ** 3; aim({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, z: from.z * (to.z / from.z) ** e }); if (k < 1) glide = requestAnimationFrame(step); };
    glide = requestAnimationFrame(step);
  }
  const closeUp = () => (size.w < 480 ? 0.98 : 1.08);
  const zoomBy = (f) => glideTo({ ...c, z: c.z * f }, 200);
  const me = () => (god ? null : state?.world?.crawlers?.[state.viewerId]);
  function showMe() { const r = ROOM_BY_ID.get(me()?.roomId); if (r) glideTo({ x: r.x, y: r.y, z: Math.max(c.z, closeUp()) }); }
  /** The view that shows all of a box, above the buttons along the bottom. */
  const fit = (b, pad = 24) => { const z = Math.min((size.w - pad) / b.w, (size.h - pad - 52) / b.h); return { x: b.x + b.w / 2, y: b.y + b.h / 2 + 26 / z, z }; };
  const showAll = () => glideTo(fit({ x: 0, y: 0, ...FLOOR_SIZE }));

  new ResizeObserver(([e]) => {
    const { width, height } = e.contentRect;
    if (width < 2) return;
    size.w = width; size.h = height;
    if (!placed) place(); else aim(c);
  }).observe(view);
  /** Where to look first: at yourself, or on the host's page at everything. */
  function place() {
    if (!size.w || !state) return;
    const r = ROOM_BY_ID.get(me()?.roomId);
    if (!god && !r) return;
    placed = true;
    aim(god ? fit({ x: 0, y: 0, ...FLOOR_SIZE }) : { x: r.x, y: r.y, z: closeUp() });
  }

  // ------------------------------------------------------------------ taps, drags and pinches
  const fingers = new Map(); let press = null;
  const local = (e, box) => ({ x: e.clientX - box.left, y: e.clientY - box.top });
  const toMap = (p) => ({ x: c.x + (p.x - size.w / 2) / c.z, y: c.y + (p.y - size.h / 2) / c.z });
  view.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('.wmap-tools')) return;
    takeOver();
    const box = view.getBoundingClientRect();
    fingers.set(e.pointerId, local(e, box));
    const spot = local(e, box);
    // What's being pressed is settled now: the map may still be moving when the finger lifts.
    press = { box, at: spot, on: toMap(spot), far: c.z < FAR, id: at(spot), cam: { ...c }, moved: fingers.size > 1, spread: 0 };
    if (fingers.size === 2) { const [a, b] = fingers.values(); press.spread = Math.hypot(a.x - b.x, a.y - b.y); press.mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
    view.setPointerCapture(e.pointerId);
    if (!press.moved) lit(press.id);
  });
  view.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) { if (e.pointerType === 'mouse' && !e.buttons) hoverAt(e); return; }
    fingers.set(e.pointerId, local(e, press.box));
    const [a, b] = fingers.values();
    if (b && press.spread) {
      const z = Math.max(MIN_Z, Math.min(MAX_Z, press.cam.z * (Math.hypot(a.x - b.x, a.y - b.y) / press.spread)));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const under = { x: press.cam.x + (press.mid.x - size.w / 2) / press.cam.z, y: press.cam.y + (press.mid.y - size.h / 2) / press.cam.z };
      aim({ x: under.x - (mid.x - size.w / 2) / z, y: under.y - (mid.y - size.h / 2) / z, z });
      return;
    }
    const dx = a.x - press.at.x; const dy = a.y - press.at.y;
    if (!press.moved && Math.hypot(dx, dy) < 10) return;
    if (!press.moved) { press.moved = true; lit(null); view.classList.add('dragging'); }
    aim({ ...press.cam, x: press.cam.x - dx / press.cam.z, y: press.cam.y - dy / press.cam.z });
  });
  const lift = (e, counts) => {
    if (!fingers.delete(e.pointerId)) return;
    const p = press;
    if (fingers.size) { const [a] = fingers.values(); press = { ...p, at: a, cam: { ...c }, moved: true, spread: 0 }; return; }
    view.classList.remove('dragging');
    lit(null);
    if (counts && !p.moved) tapped(p);
  };
  view.addEventListener('pointerup', (e) => lift(e, true));
  view.addEventListener('pointercancel', (e) => lift(e, false));
  view.addEventListener('pointerleave', () => { if (hover) { hover = null; drawBar(); } });
  // A plain wheel scrolls the page past the map, as people expect. Pinching a trackpad, or Ctrl, zooms.
  view.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    takeOver();
    const p = local(e, view.getBoundingClientRect()); const under = toMap(p);
    const z = Math.max(MIN_Z, Math.min(MAX_Z, c.z * Math.exp(-e.deltaY * 0.01)));
    aim({ x: under.x - (p.x - size.w / 2) / z, y: under.y - (p.y - size.h / 2) / z, z });
  }, { passive: false });
  board.addEventListener('keydown', (e) => {
    const id = e.target.closest?.('[data-room]')?.dataset.room;
    if (id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(id); }
  });
  board.addEventListener('focusin', (e) => {
    if (isRestoring()) return;
    const r = e.target.matches?.(':focus-visible') && ROOM_BY_ID.get(e.target.dataset?.room);
    if (r) { hover = r.id; drawBar(); glideTo({ x: r.x, y: r.y, z: Math.max(c.z, 0.8) }, 200); }
  });

  const at = (p) => { const m = toMap(p); return placeAt(m.x, m.y, roomEls.keys(), Math.max(8, 16 / c.z)); };
  const lit = (id) => { for (const [rid, r] of roomEls) r.el.classList.toggle('is-pressed', rid === id && c.z >= FAR); };
  function hoverAt(e) {
    const id = c.z < FAR ? null : e.target.closest?.('[data-room]')?.dataset.room || null;
    if (id !== hover) { hover = id; drawBar(); }
  }
  function tapped({ far, on: m, id }) {
    if (far) { const hood = F.hoods.find((q) => { const b = hoodBox(q); return m.x >= b.x && m.x <= b.x + b.w && m.y >= b.y && m.y <= b.y + b.h; }); const to = hood ? fit(hoodBox(hood), 8) : { ...m, z: 0.9 }; glideTo({ ...(to.z < 0.8 ? m : to), z: Math.max(0.8, to.z) }); return; }
    if (id) choose(id);
  }

  // ------------------------------------------------------------------ going places
  const say = (text) => { flash = text; flashUntil = performance.now() + 4500; drawBar(); setTimeout(() => { if (performance.now() >= flashUntil && flash) { flash = ''; drawBar(); } }, 4600); };
  function choose(id, sure = false) {
    const r = ROOM_BY_ID.get(id);
    if (!r || !state) return;
    if (god) { onPick(id); return; }
    const mine = me();
    asking = null; why = '';
    if (id === mine.roomId) { say(`You’re already in ${r.title}.`); return; }
    if (state.blocked) { say(state.blocked); return; }
    const route = planRoute(state.world, state.viewerId, id, fog);
    if (!route) { say('There’s no way there that you know of yet.'); return; }
    if (!sure) {
      if (state.engaged) why = '⚔️ You’re in a fight. Walk out now and they get a free hit at you. Brace first to leave safely.';
      else if (r.boss && nameKnown(id) && alive(state.world, id).length) why = r.sealed ? `☠️ ${r.title}: the door locks behind you, and stays locked until one of you is down.` : `☠️ ${r.title} is a boss’s room.`;
      if (why) { asking = id; flash = ''; drawBar(); return; }
    }
    goal = id; flash = '';
    drawRoute([mine.roomId, ...route]);
    drawBar();
    onGo(id);
  }
  const nameKnown = (id) => god || fog.discovered.has(id) || fog.charted.has(id);
  const nameOf = (id) => (nameKnown(id) ? ROOM_BY_ID.get(id).title : 'somewhere new');

  function drawRoute(ids) { layer.route.replaceChildren(...(ids ? [svg('polyline', { class: 'wmap-path', points: line(walkLine(ids)) }), svg('circle', { class: 'wmap-goal', cx: ROOM_BY_ID.get(ids.at(-1)).x, cy: ROOM_BY_ID.get(ids.at(-1)).y, r: 30 })] : [])); }

  const restAt = (r) => [r.x, r.box.y + 3];
  function startWalk(trip) {
    const points = walkLine(trip.path);
    if (points.length < 2) return;
    points[0] = restAt(ROOM_BY_ID.get(trip.path[0])); points[points.length - 1] = restAt(ROOM_BY_ID.get(trip.path.at(-1)));
    const lens = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
    const total = lens.reduce((n, x) => n + x, 0);
    const end = ROOM_BY_ID.get(trip.path.at(-1));
    if (calm.matches || document.hidden) { movePin(points.at(-1)); glideTo({ ...c, x: end.x, y: end.y }); drawRoute(null); return; }
    const mine = walk = { points, lens, total, ms: Math.min(2300, 320 + total * 1.05) };
    drawRoute(trip.path);
    takeOver(); follow = !fingers.size;
    const from = { ...c }; const z = Math.max(c.z, 0.8); let t0 = null;
    const step = (t) => {
      if (walk !== mine) return;
      t0 ??= t;
      const k = Math.min(1, (t - t0) / mine.ms);
      let d = k * total; let i = 0;
      while (i < lens.length - 1 && d > lens[i]) { d -= lens[i]; i += 1; }
      const f = lens[i] ? d / lens[i] : 1;
      const [a, b] = [points[i], points[i + 1]]; const p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      movePin(p);
      // The view catches up with the crawler, unless the player has moved the map since.
      if (follow) { const e = Math.min(1, k * 2.5); aim({ x: from.x + (p[0] - from.x) * e, y: from.y + (p[1] - from.y) * e, z: from.z + (z - from.z) * e }); }
      if (k < 1) { requestAnimationFrame(step); return; }
      walk = null; drawRoute(null); drawBar();
    };
    requestAnimationFrame(step);
  }
  const movePin = ([x, y]) => pinEls.get(state.viewerId)?.setAttribute('transform', `translate(${x} ${y})`);

  // ------------------------------------------------------------------ drawing what's known
  function drawHoods() {
    const hud = god || me()?.hudUnlocked;
    for (const hood of F.hoods) {
      const b = hoodBox(hood);
      const seen = hood.places.filter((p) => fog.discovered.has(p.id)).length;
      const known = god || seen > 0 || hood.places.some((p) => fog.charted.has(p.id));
      const sig = known ? `k${seen}` : hud ? 'dark' : '';
      if (hoodEls.get(hood.id)?.sig === sig) continue;
      hoodEls.get(hood.id)?.els.forEach((el) => el.remove());
      if (!sig) { hoodEls.set(hood.id, { sig, els: [] }); continue; }
      const mid = b.x + b.w / 2;
      const g = svg('g', { class: `wmap-hood${known ? '' : ' is-dark'}`, style: `--hue:${hood.hue}` },
        svg('rect', { x: b.x + 3, y: b.y + 3, width: b.w - 6, height: b.h - 6, rx: 26 }),
        known ? svg('text', { class: 'wmap-hood-name', x: b.x + 22, y: b.y + 13 }, `${hood.name.toUpperCase()}`) : null);
      const words = known ? hood.name.replace(/^The /, '').split(' ') : ['Unexplored'];
      // The big name, for when the whole floor is in view: over the rooms, or they'd cover it.
      const far = svg('g', { class: `wmap-hood-far${known ? '' : ' is-dark'}`, style: `--hue:${hood.hue};transform-origin:${mid}px ${b.y + b.h / 2}px` },
        svg('text', { class: 'ico', x: mid, y: b.y + b.h / 2 - 8 }, known ? hood.icon : '❔'),
        ...words.map((w, i) => svg('text', { x: mid, y: b.y + b.h / 2 + 8 + i * 12 }, w)),
        known && !god ? svg('text', { class: 'count', x: mid, y: b.y + b.h / 2 + 8 + words.length * 12 }, `${seen}/${hood.places.length}`) : null);
      layer.hoods.append(g); layer.names.append(far);
      hoodEls.set(hood.id, { sig, els: [g, far] });
    }
  }

  function drawWays() {
    F.corridors.forEach((w, i) => {
      const [a, b] = [nameKnown(w.a), nameKnown(w.b)];
      const walked = (id) => god || fog.discovered.has(id);
      const sig = !a && !b ? '' : !walked(w.a) && !walked(w.b) ? 'chart' : a && b ? 'open' : 'dim';
      if (wayEls.get(i)?.sig === sig) return;
      wayEls.get(i)?.el.remove();
      const g = svg('g', { class: `wmap-way is-${sig}` }, ...(sig ? [svg('polyline', { class: 'wall', points: line(w.points) }), svg('polyline', { class: 'floor', points: line(w.points) })] : []));
      layer.ways.append(g);
      wayEls.set(i, { sig, el: g });
    });
  }

  function drawRooms() {
    const mine = me();
    for (const r of F.rooms) {
      const how = god || fog.discovered.has(r.id) ? 'known' : fog.charted.has(r.id) ? 'charted' : fog.peekable.has(r.id) ? 'door' : '';
      const foes = how && how !== 'door' ? alive(state.world, r.id) : [];
      const here = r.id === mine?.roomId || (god && r.id === state.selectedId);
      const hinted = !!mine?.hints?.[r.id] && how !== '';
      const walker = foes.find((m) => m.roams); // a boss who has wandered in
      const mark = mine && !god && how === 'known' ? jobMark(mine, r.id) : '';
      const sig = [how, foes.length, here ? 1 : 0, hinted ? 1 : 0, walker ? 1 : 0, mark].join();
      const was = roomEls.get(r.id);
      if (!how) { if (was) { was.el.remove(); roomEls.delete(r.id); } continue; }
      if (was?.sig === sig) continue;
      const b = r.box; const lines = how === 'door' ? [] : mapLabel(r); const icon = walker ? walker.icon || '☠️' : mark || iconOf(r);
      const top = r.y - ((icon ? 17 : 0) + lines.length * 13) / 2 + (icon ? 15 : 10);
      const label = how === 'door' ? `Unexplored${hoodOf(r) ? '' : ' street'}` : [r.title, kindWord(r), walker ? `${walker.name} is here` : '', mark ? 'a job is waiting' : '', foes.length ? `${foes.length} ${foes.length === 1 ? 'enemy' : 'enemies'}` : '', here && !god ? 'you are here' : ''].filter(Boolean).join(', ');
      const kids = [
        svg('rect', { class: 'box', x: b.x, y: b.y, width: b.w, height: b.h, rx: r.kind === 'street' ? 20 : r.boss ? 4 : 11 }),
        ...(how === 'door' ? [svg('text', { class: 'ask', x: r.x, y: r.y + 8 }, hinted ? '🧭' : '?')]
          : [icon ? svg('text', { class: 'ico', x: r.x, y: top }, hinted ? '🧭' : icon) : null, ...lines.map((t, i) => svg('text', { class: 'name', x: r.x, y: top + (icon ? 15 : 0) + i * 13 }, t))]),
        foes.length ? svg('g', { class: 'foes' }, svg('circle', { cx: b.x + b.w - 3, cy: b.y + 4, r: 10 }), svg('text', { x: b.x + b.w - 3, y: b.y + 8 }, foes.length)) : null,
      ];
      const cls = `wmap-room kind-${r.kind} is-${how}${r.boss || walker ? ' is-boss' : ''}${here ? ' is-here' : ''}${hinted ? ' is-hinted' : ''}`;
      if (was) { // same element, new insides: whatever has the keyboard's focus keeps it
        was.el.setAttribute('class', cls); was.el.setAttribute('aria-label', label); was.el.replaceChildren(...kids.filter(Boolean)); was.sig = sig; continue;
      }
      const g = svg('g', { class: cls, 'data-room': r.id, role: 'button', tabindex: 0, 'aria-label': label, style: `--hue:${hoodOf(r)?.hue ?? 152}` }, ...kids);
      layer.rooms.append(g);
      roomEls.set(r.id, { el: g, sig });
    }
  }

  function drawPins() {
    const mine = me(); const here = new Map(); const keep = new Set();
    const crowd = Object.values(state.world.crawlers || {}).filter((q) => ROOM_BY_ID.get(q.roomId)?.floor === F.n && (god || q.id === state.viewerId || (mine?.partyId && q.partyId === mine.partyId)));
    crowd.sort((a, b) => (b.id === state.viewerId) - (a.id === state.viewerId));
    for (const q of crowd) {
      const r = ROOM_BY_ID.get(q.roomId); const isMe = q.id === state.viewerId; const n = here.get(r.id) || 0;
      here.set(r.id, n + 1); keep.add(q.id);
      let pin = pinEls.get(q.id);
      if (!pin) {
        pin = svg('g', { class: `wmap-pin${isMe ? ' me' : ''}` }, isMe ? svg('circle', { class: 'halo', r: 17 }) : null, svg('circle', { class: 'dot', r: isMe ? 13 : 10, style: q.avatarColor ? `fill:${q.avatarColor}` : null }), svg('text', { y: isMe ? 5 : 4 }, (q.name || '?').trim()[0]?.toUpperCase() || '?'), svg('title', {}, isMe ? `${q.name} (you)` : q.name));
        layer.pins.append(pin); pinEls.set(q.id, pin);
      }
      pin.classList.toggle('off', !isCrawlerOnline(q, state.now));
      if (isMe && walk) continue;
      const [x, y] = restAt(r); const off = !n ? 0 : Math.ceil(n / 2) * 22 * (n % 2 ? 1 : -1);
      pin.setAttribute('transform', `translate(${x + off} ${y})`);
    }
    for (const [id, pin] of pinEls) if (!keep.has(id)) { pin.remove(); pinEls.delete(id); }
    const own = pinEls.get(state.viewerId); if (own && layer.pins.lastChild !== own) layer.pins.append(own);
  }

  // ------------------------------------------------------------------ what's written under the map
  function drawBar() {
    if (!state || (!god && !me())) return;
    let text = ''; let button = null; let tone = '';
    const mine = me(); const room = ROOM_BY_ID.get(mine?.roomId || state.selectedId); const trip = mine?.trip;
    const cutShort = trip?.stop && trip.path.at(-1) === mine.roomId && trip.to !== mine.roomId && fog && planRoute(state.world, state.viewerId, trip.to, fog);
    if (asking) {
      text = why; tone = 'warn';
      const id = asking; button = [btn(state.engaged ? 'Leave' : 'Go in', () => choose(id, true), { class: 'primary small' }), btn(state.engaged ? 'Stay' : 'Not yet', () => { asking = null; drawBar(); }, { class: 'ghost small' })];
    } else if (flash) text = flash;
    else if (goal) text = `🚶 Walking to ${nameOf(goal)}…`;
    else if (walk) text = `🚶 Walking to ${nameOf(trip?.to || mine.roomId)}…`;
    else if (hover && hover !== mine?.roomId) {
      const r = ROOM_BY_ID.get(hover);
      const route = god ? null : planRoute(state.world, state.viewerId, hover, fog);
      text = [nameKnown(hover) ? r.title : 'Unexplored', nameKnown(hover) && kindWord(r), route ? stops(route.length) : ''].filter(Boolean).join(' · ');
    } else if (cutShort) {
      text = `${alive(state.world, mine.roomId).length ? '⚠️ Something’s in your way.' : '✓ The way is clear.'} You were going to ${nameOf(trip.to)}.`; tone = 'warn';
      button = [btn('Keep going', () => choose(trip.to), { class: 'primary small' })];
    } else if (room) {
      const hood = hoodOf(room);
      text = `📍 ${room.title} · ${hood ? `${hood.name}, danger ${hood.tier} of 5` : 'a street between neighborhoods'}`;
    }
    // On a phone the room is further down the page than the map: a way to get to it.
    if (onLook && mine && !asking && !goal && !walk) button = [...(button || []), btn(alive(state.world, mine.roomId).length ? '⚔️ Fight' : '👀 Look', onLook, { class: 'small wmap-look' })];
    if (says.textContent !== text) says.textContent = text;
    bar.classList.toggle('warn', tone === 'warn');
    const sig = button ? button.map((q) => q.textContent).join() + text : '';
    if (act.dataset.sig !== sig) { act.dataset.sig = sig; act.replaceChildren(...(button || [])); }
  }

  function drawQuick() {
    const mine = me();
    if (!mine) return;
    const through = (id) => nameKnown(id) && !ROOM_BY_ID.get(id).sealed;
    const find = (test) => nearestWhere(mine.roomId, (id) => test(id, ROOM_BY_ID.get(id)), through);
    const known = (id) => nameKnown(id);
    const picks = [
      ['🛡️', 'Safe room', find((id, r) => known(id) && r.saferoom && !isStairwell(id)), ROOM_BY_ID.get(mine.roomId).saferoom ? 'You’re in one' : 'None found yet'],
      ['❔', 'Unexplored', find((id, r) => !fog.discovered.has(id) && !(r.boss && known(id))), 'You’ve seen it all'],
      ['⬇️', 'Way down', find((id) => known(id) && isStairwell(id)), isStairwell(mine.roomId) ? 'You’re at one' : 'None found yet'],
    ];
    const sig = picks.map((p) => p[2]).join() + mine.roomId + fog.discovered.size + fog.charted.size;
    if (quick.dataset.sig === sig) return;
    quick.dataset.sig = sig;
    quick.replaceChildren(...picks.map(([icon, label, id, none]) => {
      const route = id && planRoute(state.world, state.viewerId, id, fog);
      const b = btn('', () => choose(id), { class: 'ghost', disabled: !route, 'aria-label': route ? `Walk to the nearest: ${label}, ${stops(route.length)}` : `${label}: ${none}` });
      b.replaceChildren(h('b', null, `${icon} ${label}`), h('small', null, route ? stops(route.length) : none));
      return b;
    }));
  }

  function drawList() {
    const mine = me();
    if (god || !mine) return;
    const known = F.rooms.filter((r) => nameKnown(r.id));
    listHead.textContent = `📋 Every place you know (${known.length})`;
    if (!list.open) return;
    const sig = `${mine.roomId}|${known.length}|${known.map((r) => alive(state.world, r.id).length).join('')}`;
    if (sig === listSig) return;
    listSig = sig;
    listBody.replaceChildren(...[...F.hoods, { id: null, name: 'Streets', icon: '🏮' }].map((hood) => {
      const rooms = known.filter((r) => r.hood === hood.id);
      return rooms.length ? h('div', { class: 'wmap-place-group' }, h('h4', null, `${hood.icon} ${hood.name}`), rooms.map((r) => {
        const route = r.id === mine.roomId ? null : planRoute(state.world, state.viewerId, r.id, fog);
        const n = alive(state.world, r.id).length;
        return btn(h('span', null, `${iconOf(r)} ${r.title}`, n ? h('em', null, ` ⚔️ ${n}`) : null, h('small', null, r.id === mine.roomId ? 'You’re here' : route ? stops(route.length) : 'No way yet')), () => { view.scrollIntoView({ block: 'nearest' }); choose(r.id); }, { class: 'ghost wmap-place', disabled: !route });
      })) : null;
    }).filter(Boolean));
  }

  /** Turn to another floor: nothing drawn for the last one is any use. */
  function showFloor(next) {
    F = next; walk = null; goal = null; asking = null; hover = null; flash = ''; placed = false; listSig = '';
    for (const g of Object.values(layer)) g.replaceChildren();
    for (const m of [roomEls, wayEls, hoodEls, pinEls]) m.clear();
    takeOver(); fingers.clear();
    board.setAttribute('aria-label', `Places on ${F.name}. Choose one to walk there.`);
  }

  /** state: { world, viewerId, now, floor (host), selectedId (host), pending (a move is waiting for the host), engaged (leaving would cost them a hit), blocked (why they can't walk now) } */
  function update(next) {
    const first = !state;
    state = next;
    if (!god && !me()) return;
    const floor = FLOORS[god ? state.floor || 1 : floorOf(me().roomId)]; const turned = floor !== F;
    if (turned) showFloor(floor);
    fog = god ? { discovered: new Map(F.rooms.map((r) => [r.id, {}])), charted: new Set(), peekable: new Set() } : effectiveFog(state.world, state.viewerId);
    const trip = me()?.trip;
    const walked = !first && !turned && trip && trip.id !== shownTrip && trip.path.at(-1) === me().roomId;
    if (walked) { goal = null; asking = null; }
    if (goal && !state.pending && !walked) { goal = null; if (!walk) drawRoute(null); } // the host said no, or it timed out
    drawHoods(); drawWays(); drawRooms(); drawPins();
    if (walked) startWalk(trip);
    else if (!first && !turned && !god && update.at && update.at !== me().roomId) { walk = null; drawRoute(null); drawPins(); showMe(); } // carried off to a safe room
    shownTrip = trip?.id; update.at = me()?.roomId;
    drawQuick(); drawList(); drawBar();
    if (!placed) place();
  }

  return { el, update, note: say };
}
