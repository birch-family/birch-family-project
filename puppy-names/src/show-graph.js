// The Act 3 connection web: each name sits on its own row, and a strand of yarn runs from it to
// the idea they share. Rows appear one at a time as the host says each name.

const SVG_NS = 'http://www.w3.org/2000/svg';
const WIDTH = 400;
const ROW = 44;
const TRUNK_X = 374;

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== null) node.textContent = text;
  return node;
}

function truncate(text, max) {
  const s = String(text || '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function hopText(connection, node) {
  if (connection.kind === 'exact' && node.count >= 2) {
    return node.count >= (node.totalLists || Infinity) ? `on all ${node.count} lists` : `on ${node.count} lists`;
  }
  return node.hop && node.hop !== connection.bridgeLabel ? node.hop : '';
}

/** Returns { svg, reveal(i) }: rows stay hidden until revealed. */
export function renderConnectionGraph(connection) {
  const nodes = connection.nodes || [];
  const hubY = nodes.length * ROW + 14;
  const spoken = nodes.map((n) => `${n.name}: ${hopText(connection, n) || connection.bridgeLabel}`).join('. ');
  const svg = svgEl('svg', {
    viewBox: `0 0 ${WIDTH} ${hubY + 50}`,
    class: `show-svg revealed-svg kind-${connection.kind}`,
    preserveAspectRatio: 'xMinYMin meet',
    role: 'img',
    'aria-label': `How these names connect. ${spoken}`,
  });

  const rows = nodes.map((node, i) => {
    const y = i * ROW + 21;
    const g = svgEl('g', { class: 'graph-node' });
    const label = truncate(node.name, 18);
    const cardW = Math.min(196, Math.max(84, label.length * 10.4 + 30));
    g.appendChild(svgEl('path', {
      d: `M ${cardW} ${y + 9} H ${TRUNK_X - 16} Q ${TRUNK_X} ${y + 9} ${TRUNK_X} ${y + 25} V ${hubY}`,
      class: 'graph-arc',
      pathLength: 1,
    }));
    g.appendChild(svgEl('rect', { x: 2, y: y - 19, width: cardW, height: 38, rx: 19, class: 'graph-node-rect' }));
    g.appendChild(svgEl('text', { x: 2 + cardW / 2, y: y + 6, 'text-anchor': 'middle', class: 'graph-node-name' }, label));
    const hop = truncate(hopText(connection, node), 34);
    if (hop) {
      const room = TRUNK_X - 12 - (cardW + 10);
      g.appendChild(svgEl('text', {
        x: cardW + 12,
        y: y + 2,
        class: 'graph-hop-text',
        // Long hops shrink to stay clear of the yarn.
        style: `font-size: ${Math.min(14, (room / hop.length) * 1.85).toFixed(1)}px`,
      }, hop));
    }
    svg.appendChild(g);
    return g;
  });

  const hub = svgEl('g', { class: 'graph-hub' });
  const label = truncate(`${connection.emoji || '✨'} ${connection.bridgeLabel}`, 34);
  const hubW = Math.min(WIDTH - 4, Math.max(150, label.length * 9.6 + 36));
  hub.appendChild(svgEl('rect', { x: WIDTH - 2 - hubW, y: hubY, width: hubW, height: 42, rx: 14, class: 'graph-hub-rect' }));
  hub.appendChild(svgEl('text', { x: WIDTH - 2 - hubW / 2, y: hubY + 27, 'text-anchor': 'middle', class: 'graph-hub-label' }, label));
  svg.appendChild(hub);

  return { svg, reveal: (i) => rows[i]?.classList.add('is-in') };
}
