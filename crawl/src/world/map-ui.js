// Shared Interactive Floor One World Map UI (SVG corridors + accessible HTML room nodes).
// Used by both the Player Client (with personal + party shared Fog-of-War) and the 24/7 World Host
// (god-view showing every crawler and active party live).

import { h } from '../ui.js';
import { WORLD_ROOMS, ROOM_BY_ID, effectiveFog, isCrawlerOnline } from './map.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  }
  return el;
}

const KIND_ICON = {
  entry: '🚪',
  corridor: '🟢',
  guild: '🏛️',
  loot: '📦',
  hub: '📋',
  danger: '☠️',
  saferoom: '🛡️',
  stairwell: '⬇️',
};

/**
 * Render the interactive Floor One World Map.
 * - `viewerId`: playerId for Fog-of-War mode, OR `null` for GM Host full-visibility mode.
 * - `goingTo`: a room the player asked to walk to, while the host hasn't answered yet.
 * - `onRoomClick(roomId)`: callback when user clicks a room (move if adjacent, or inspect).
 */
export function renderWorldMap({ world, viewerId = null, selectedRoomId = null, now = Date.now(), goingTo = null, onRoomClick = () => {} }) {
  const godView = !viewerId;
  const me = viewerId ? world?.crawlers?.[viewerId] : null;
  const myRoomId = me?.roomId || null;
  const myRoom = myRoomId ? ROOM_BY_ID.get(myRoomId) : null;
  const adjacentSet = new Set(myRoom?.exits || []);
  const { discovered, peekable } = godView
    ? { discovered: new Map(WORLD_ROOMS.map((r) => [r.id, { shared: false }])), peekable: new Set() }
    : effectiveFog(world, viewerId);

  const visibleIds = new Set([...discovered.keys(), ...peekable]);

  // Collect visible crawlers grouped by roomId
  const occupants = new Map();
  for (const c of Object.values(world?.crawlers || {})) {
    const online = isCrawlerOnline(c, now);
    const sameParty = !!me?.partyId && c.partyId === me.partyId;
    const visible = godView || c.id === viewerId || sameParty;
    if (!visible) continue;
    const list = occupants.get(c.roomId) || [];
    list.push({ id: c.id, name: c.name, online, isMe: c.id === viewerId, sameParty });
    occupants.set(c.roomId, list);
  }

  // Build SVG corridor lines (deduplicated undirected edges)
  const svg = svgEl('svg', { class: 'wmap-lines', viewBox: '0 0 1000 640', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const drawnEdges = new Set();
  for (const r of WORLD_ROOMS) {
    if (!visibleIds.has(r.id)) continue;
    for (const ex of r.exits || []) {
      if (!visibleIds.has(ex)) continue;
      const edgeKey = r.id < ex ? `${r.id}--${ex}` : `${ex}--${r.id}`;
      if (drawnEdges.has(edgeKey)) continue;
      drawnEdges.add(edgeKey);
      const dest = ROOM_BY_ID.get(ex);
      if (!dest) continue;
      const isDirectMove = myRoomId && ((r.id === myRoomId && adjacentSet.has(ex)) || (ex === myRoomId && adjacentSet.has(r.id)));
      const intoFog = !discovered.has(r.id) || !discovered.has(ex);
      svg.appendChild(svgEl('line', {
        x1: r.x,
        y1: r.y,
        x2: dest.x,
        y2: dest.y,
        class: `wmap-edge${isDirectMove ? ' can-move' : ''}${intoFog ? ' fog-edge' : ''}`,
      }));
    }
  }

  const nodes = [];
  for (const r of WORLD_ROOMS) {
    if (!visibleIds.has(r.id)) continue;
    const disc = discovered.get(r.id);
    const isFog = !disc;
    const isHere = myRoomId === r.id;
    const canMove = !godView && !isHere && adjacentSet.has(r.id);
    const isSelected = selectedRoomId === r.id;
    const roomMobs = (world?.rooms?.[r.id]?.mobs || []).filter((m) => !m.down);
    const people = occupants.get(r.id) || [];

    const cls = [
      'wmap-node',
      isFog ? 'is-fog' : `kind-${r.kind}`,
      isHere ? 'is-here' : '',
      canMove ? 'can-move' : '',
      disc?.shared ? 'is-shared' : '',
      isSelected ? 'is-selected' : '',
      goingTo === r.id && !isHere ? 'is-going' : '',
    ].filter(Boolean).join(' ');

    const labelText = isFog
      ? 'Unexplored Room — walk here to reveal'
      : `${r.title}${disc?.shared ? ` (Mapped by ${disc.byName})` : ''}${canMove ? ' — click to move here' : ''}`;

    const badgeRow = [];
    if (!isFog && r.saferoom) badgeRow.push(h('span', { class: 'wmap-tag safe' }, 'Safe'));
    if (!isFog && roomMobs.length) badgeRow.push(h('span', { class: 'wmap-tag mob' }, `⚔️ ${roomMobs.length}`));
    if (!isFog && disc?.shared) badgeRow.push(h('span', { class: 'wmap-tag shared', title: `Shared by party teammate ${disc.byName}` }, `🗺️ ${disc.byName}`));
    if (canMove) badgeRow.push(h('span', { class: 'wmap-tag go' }, goingTo === r.id ? 'Walking…' : 'Walk →'));

    const pins = people.length
      ? h('div', { class: 'wmap-pins' }, people.map((p) => h('span', {
          class: `wmap-pin${p.isMe ? ' me' : ''}${p.online ? ' online' : ' offline'}`,
          title: `${p.name} (${p.online ? 'Online' : 'Offline'})`,
        },
          h('span', { class: `wdot${p.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
          p.isMe ? 'You' : p.name.split(' ')[0])))
      : null;

    nodes.push(h('button', {
      type: 'button',
      class: cls,
      style: { left: `${(r.x / 10).toFixed(2)}%`, top: `${(r.y / 6.4).toFixed(2)}%` },
      'aria-label': labelText,
      onclick: () => onRoomClick(r.id, { canMove, isFog, isHere }),
    },
      h('div', { class: 'wmap-node-top' },
        h('span', { class: 'wmap-ico', 'aria-hidden': 'true' }, isFog ? '❓' : (KIND_ICON[r.kind] || '📍')),
        h('span', { class: 'wmap-title' }, isFog ? 'Unexplored' : r.title)),
      badgeRow.length ? h('div', { class: 'wmap-tags' }, badgeRow) : null,
      pins));
  }

  return h('div', { class: 'wmap-wrap', role: 'region', 'aria-label': 'Floor One Persistent World Map' },
    h('div', { class: 'wmap-scroll' }, h('div', { class: 'wmap-canvas' }, svg, nodes)),
    h('div', { class: 'wmap-legend small muted' },
      h('span', null, h('span', { class: 'wdot on' }), ' Online crawler'),
      !godView ? h('span', null, h('span', { class: 'wmap-swatch shared' }), ' Shared by Party') : null,
      !godView ? h('span', null, h('span', { class: 'wmap-swatch move' }), ' Adjacent (tap to walk)') : null,
      h('span', null, '🛡️ Safe Room (passive heal)'),
      h('span', null, '⬇️ Floor 1 Stairwell')));
}
