// Graphical SVG diagram builders for the Golden Puppy Names Couch Show:
//  - Act 1: Spoiler-free mystery constellation (central theme/nickname bridge + [???] paw cards)
//  - Act 3: Animated revealed connection web showing exact hops (e.g. Hazel -> Hazelnut -> Nut <- Butternut <- Buttercup)

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

function truncate(text, max) {
  const s = String(text || '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Layout satellite coordinates cleanly around center (380, 170) without overlaps. */
function nodePositions(count) {
  if (count <= 1) return [{ x: 380, y: 275 }];
  if (count === 2) {
    return [
      { x: 112, y: 170 },
      { x: 648, y: 170 },
    ];
  }
  if (count === 3) {
    return [
      { x: 140, y: 112 },
      { x: 620, y: 112 },
      { x: 380, y: 292 },
    ];
  }
  if (count === 4) {
    return [
      { x: 138, y: 84 },
      { x: 622, y: 84 },
      { x: 138, y: 256 },
      { x: 622, y: 256 },
    ];
  }
  if (count === 5) {
    return [
      { x: 124, y: 68 },
      { x: 636, y: 68 },
      { x: 100, y: 214 },
      { x: 660, y: 214 },
      { x: 380, y: 300 },
    ];
  }
  return [
    { x: 136, y: 68 },
    { x: 624, y: 68 },
    { x: 108, y: 172 },
    { x: 652, y: 172 },
    { x: 148, y: 276 },
    { x: 612, y: 276 },
  ];
}

function drawCenterHub(svg, cx, cy, emoji, label, accentClass) {
  const g = svgEl('g', { class: `graph-hub ${accentClass || ''}` });
  const text = truncate(label, 26);
  const w = Math.max(150, Math.min(246, text.length * 9 + 54));
  const h = 68;
  g.appendChild(svgEl('rect', {
    x: cx - w / 2,
    y: cy - h / 2,
    width: w,
    height: h,
    rx: 22,
    class: 'graph-hub-rect',
  }));
  g.appendChild(svgEl('text', {
    x: cx,
    y: cy - 6,
    'text-anchor': 'middle',
    class: 'graph-hub-emoji',
  }, emoji || '✨'));
  g.appendChild(svgEl('text', {
    x: cx,
    y: cy + 20,
    'text-anchor': 'middle',
    class: 'graph-hub-label',
  }, text));
  svg.appendChild(g);
}

/** Act 1 spoiler-free mystery diagram (zero real names!). */
export function renderMysteryDiagram(slide) {
  const svg = svgEl('svg', {
    viewBox: '0 0 760 280',
    class: 'show-svg mystery-svg',
    role: 'img',
    'aria-label': `Mystery clue visual for ${slide.bridgeLabel}`,
  });

  const cx = 380;
  const cy = 140;
  const count = slide.kind === 'welcome'
    ? 4
    : Math.max(2, Math.min(6, Number(slide.mysteryCount) || 2));

  const coords = nodePositions(count).map((p) => ({
    x: p.x,
    y: Math.round((p.y / 340) * 280),
  }));

  coords.forEach((pt, idx) => {
    const midX = (pt.x + cx) / 2;
    const midY = (pt.y + cy) / 2 - (pt.y <= cy ? 20 : -20);
    svg.appendChild(svgEl('path', {
      d: `M ${pt.x} ${pt.y} Q ${midX} ${midY} ${cx} ${cy}`,
      class: 'graph-arc is-mystery',
      style: `animation-delay: ${idx * 110}ms`,
    }));
  });

  coords.forEach((pt, idx) => {
    const g = svgEl('g', {
      class: 'graph-node is-mystery',
      style: `animation-delay: ${idx * 100 + 80}ms`,
    });
    g.appendChild(svgEl('rect', {
      x: pt.x - 58,
      y: pt.y - 24,
      width: 116,
      height: 48,
      rx: 16,
      class: 'graph-node-rect is-mystery',
    }));
    g.appendChild(svgEl('text', {
      x: pt.x,
      y: pt.y + 5,
      'text-anchor': 'middle',
      class: 'graph-mystery-q',
    }, '🐾 ? ? ?'));
    svg.appendChild(g);
  });

  drawCenterHub(svg, cx, cy, slide.emoji || '✨', slide.bridgeLabel || 'Mystery Clue', `kind-${slide.kind}`);
  return svg;
}

/** Act 3 animated revealed connection web showing every real name & hop! */
export function renderConnectionGraph(connection) {
  const svg = svgEl('svg', {
    viewBox: '0 0 760 340',
    class: 'show-svg revealed-svg',
    role: 'img',
    'aria-label': `Connection diagram for ${connection.bridgeLabel}`,
  });

  const cx = 380;
  const cy = 170;
  const nodes = (connection.nodes || []).slice(0, 6);
  const coords = nodePositions(nodes.length);

  // Curved glowing arcs from each dog name to the central bridge
  nodes.forEach((node, idx) => {
    const pt = coords[idx];
    const midX = (pt.x + cx) / 2;
    const curveLift = nodes.length === 2 ? -34 : (pt.y <= cy ? -22 : 22);
    const midY = (pt.y + cy) / 2 + curveLift;

    svg.appendChild(svgEl('path', {
      d: `M ${pt.x} ${pt.y} Q ${midX} ${midY} ${cx} ${cy}`,
      class: `graph-arc kind-${connection.kind}`,
      style: `animation-delay: ${idx * 120}ms`,
    }));

    // Hop pill badge along the connecting arc (skip for 'exact' since node already displays list count)
    if (connection.kind !== 'exact' && node.hop && node.hop !== connection.bridgeLabel) {
      const label = truncate(node.hop, 20);
      // Position slightly toward the satellite node (t = 0.43) so it never touches the center hub
      const u = 0.43;
      const omt = 1 - u;
      const bx = omt * omt * pt.x + 2 * omt * u * midX + u * u * cx;
      const by = omt * omt * pt.y + 2 * omt * u * midY + u * u * cy;
      const pillW = Math.max(76, label.length * 7.2 + 20);
      const hg = svgEl('g', {
        class: 'graph-hop',
        style: `animation-delay: ${idx * 120 + 180}ms`,
      });
      hg.appendChild(svgEl('rect', {
        x: bx - pillW / 2,
        y: by - 13,
        width: pillW,
        height: 26,
        rx: 13,
        class: 'graph-hop-rect',
      }));
      hg.appendChild(svgEl('text', {
        x: bx,
        y: by + 4,
        'text-anchor': 'middle',
        class: 'graph-hop-text',
      }, label));
      svg.appendChild(hg);
    }
  });

  // Real dog-name satellite cards
  nodes.forEach((node, idx) => {
    const pt = coords[idx];
    const label = truncate(node.name, 16);
    const cardW = Math.max(122, Math.min(182, label.length * 10 + 36));
    const cardH = node.count >= 2 ? 56 : 46;
    const g = svgEl('g', {
      class: `graph-node ${node.count >= 2 ? 'is-multi' : ''}`,
      style: `animation-delay: ${idx * 110 + 70}ms`,
    });
    g.appendChild(svgEl('rect', {
      x: pt.x - cardW / 2,
      y: pt.y - cardH / 2,
      width: cardW,
      height: cardH,
      rx: 16,
      class: 'graph-node-rect',
    }));
    g.appendChild(svgEl('text', {
      x: pt.x,
      y: node.count >= 2 ? pt.y - 2 : pt.y + 5,
      'text-anchor': 'middle',
      class: 'graph-node-name',
    }, label));
    if (node.count >= 2) {
      const total = Math.max(2, Number(node.totalLists) || 4);
      g.appendChild(svgEl('text', {
        x: pt.x,
        y: pt.y + 17,
        'text-anchor': 'middle',
        class: 'graph-node-sub',
      }, node.count >= total ? `🏆 All ${total} lists!` : `⭐ On ${node.count} lists`));
    }
    svg.appendChild(g);
  });

  drawCenterHub(svg, cx, cy, connection.emoji || '✨', connection.bridgeLabel || 'Connection', `kind-${connection.kind}`);
  return svg;
}
