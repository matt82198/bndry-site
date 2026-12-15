// Server and browser use the same geometry, including for older locally saved threads.
export function escapeText(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

const symbols = {
  branch: 'M6 8v8m0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 16c0-6 12 0 12-8',
  shield: 'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6',
  file: 'M5 2h10l5 5v15H5ZM14 2v6h6M9 12h7m-7 4h5',
  key: 'M14 14a6 6 0 1 0-4-4l-8 8v4h5v-3h3v-2ZM17 7h.01',
  check: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM7 12l3 3 7-7',
  box: 'M12 2 2 7v10l10 5 10-5V7ZM2 7l10 5 10-5M12 12v10',
  server: 'M2 3h20v7H2ZM2 14h20v7H2ZM6 6.5h1M6 17.5h1',
  network: 'M9 2h6v6H9ZM2 16h6v6H2Zm14 0h6v6h-6ZM5 16v-4h14v4M12 8v4',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20',
  lock: 'M4 10h16v12H4ZM7 10V7a5 5 0 0 1 10 0v3M12 15v2',
  stack: 'M2 7 12 2l10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  terminal: 'M2 4h20v16H2ZM6 9l3 3-3 3m6 0h5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 7 7',
};

export function icon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${symbols[name] || symbols.box}"/></svg>`;
}

// Three columns, with composed chains returning right-to-left on the second row.
function position(index, count, custom, compact) {
  if (compact) {
    // Keep the first three steps connected on a narrow canvas.
    const row = Math.floor(index / 2);
    const right = [1, 2, 4].includes(index);
    return { x: right ? 424 : 116, y: 80 + row * 194 };
  }
  const columns = count <= 3 ? count : index < 3 ? 3 : count - 3;
  const slot = index < 3 ? index : custom ? columns - 1 - (index - 3) : index - 3;
  const x = columns === 1 ? 400 : 122 + slot * 556 / (columns - 1);
  const y = count <= 3 ? 210 : index < 3 ? 108 : 318;
  return { x, y };
}

function route(a, b, edge, count, compact) {
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  if (compact && Math.abs(b.y - a.y) > 194) {
    // Run down the gutter, below any horizontal label on the middle row.
    const lane = 270;
    const offset = a.x < lane ? 42 : -42;
    return [`M${a.x + offset} ${a.y + dy * 55}v${dy * 38}H${lane}V${b.y - dy * 96}H${b.x}V${b.y - dy * 59}`, lane, midY + 63];
  }
  if (!dy && (compact || count === 2 || (count === 5 && a.y > 210) || Math.abs(b.x - a.x) <= 278)) {
    return [`M${a.x + dx * 100} ${a.y}H${b.x - dx * 104}`, midX, midY - 22];
  }
  if (!dy) {
    // Skip the middle node via the outer margin.
    const side = a.y > 210 ? 1 : -1;
    const lineY = a.y + side * 90;
    return [`M${a.x} ${a.y + side * 55}V${lineY}H${b.x}V${b.y + side * 59}`, midX, lineY];
  }
  if (!dx) {
    const x = a.x + (!compact && count === 5 && a.x === 678 ? 36 : 0);
    return [`M${x} ${a.y + dy * 55}V${b.y - dy * 59}`, x, midY];
  }
  const end = b.x - dx * 40;
  const start = a.x + dx * 40;
  const lane = midY + (edge.dashed ? -18 : 18);
  return [`M${start} ${a.y + dy * 55}V${lane}H${end}V${b.y - dy * 59}`, midX, lane];
}

function wrapLabel(label, narrow) {
  if (!narrow || label.length <= 9) return [label];
  const spaces = [...label.matchAll(/\s+/g)];
  const nearest = spaces.sort((a, b) =>
    Math.abs(a.index - label.length / 2) - Math.abs(b.index - label.length / 2))[0];
  if (!nearest) return [label];
  return [label.slice(0, nearest.index), label.slice(nearest.index).trim()];
}

function fitted(text, width) {
  return text.length > width ? ` textLength="${width * 8}" lengthAdjust="spacingAndGlyphs"` : '';
}

export function featuredThreads({ channels, threads }) {
  const publicRooms = new Set(channels.filter(c => c.visibility === 'public').map(c => c.id));
  return ['path-resolution-boundary', 'egress-allowlist', 'shell-after-edit-denial']
    .map(id => threads.find(t => t.id === id && publicRooms.has(t.channel) && t.nodes?.length))
    .filter(Boolean);
}

export function previewSelection(thread, nodeId) {
  const node = thread.nodes.find(n => n.id === nodeId);
  const href = '/channels?thread=' + encodeURIComponent(thread.id);
  return {
    href: node ? href + '&node=' + encodeURIComponent(node.id) : href,
    replies: node ? thread.replies.filter(r => r.pinNodeId === node.id) : thread.replies,
    label: node?.label ?? 'All nodes',
  };
}

export function diagram(thread, compact = false, prefix = '') {
  const scope = prefix ? prefix.replace(/[^a-zA-Z0-9_-]/g, '_') + '-' : '';
  const { nodes, replies } = thread;
  const points = new Map(nodes.map((n, i) => [n.id, position(i, nodes.length, thread.id.startsWith('custom-') || thread.id.startsWith('thread-'), compact)]));
  const labels = [];
  const edges = thread.edges.map(edge => {
    const from = points.get(edge.from);
    const to = points.get(edge.to);
    if (!from || !to) return '';
    const [d, x, y] = route(from, to, edge, nodes.length, compact);
    const arrow = scope + 'diag-arrow' + (edge.dashed ? '-risk' : '');
    const narrow = from.y === to.y && (compact || Math.abs(to.x - from.x) <= 278);
    const gutter = compact && Math.abs(to.y - from.y) > 194;
    const words = wrapLabel(edge.label, narrow || gutter);
    const label = words.map((word, i) => {
      const baseline = y + 5 - (words.length - i - 1) * 15;
      return `<text x="${x}" y="${baseline}"${fitted(word, narrow || gutter ? 9 : 22)}>${escapeText(word)}</text>`;
    }).join('');
    // Paint labels above all crossing paths.
    labels.push(`<g class="edge${edge.dashed ? ' risk' : ''}">${label}</g>`);
    return `<g class="edge${edge.dashed ? ' risk' : ''}"><path d="${d}" marker-end="url(#${arrow})"/></g>`;
  }).join('');

  const boxes = nodes.map(n => {
    const { x, y } = points.get(n.id);
    const pinned = replies.filter(r => r.pinNodeId === n.id);
    const risk = pinned.some(r => r.verdictTone === 'crimson') || thread.edges.some(e => e.to === n.id && e.dashed);
    const id = escapeText(n.id);
    const label = escapeText(n.label);
    return `<g class="diag-node${risk ? ' risk' : ''}" transform="translate(${x - 100} ${y - 55})"
      data-node-id="${id}" data-tone="${escapeText(n.tone || 'cyan')}" role="button" tabindex="0" aria-pressed="false"
      aria-label="${label}, ${pinned.length} ${pinned.length === 1 ? 'reply' : 'replies'}">
      <rect class="node-rect" width="200" height="110" rx="5"/>
      <g transform="translate(14 13)">${icon(n.icon, 25)}</g>
      <text x="14" y="65" class="node-title"${fitted(n.label, 21)}>${label}</text>
      <text x="14" y="89" class="node-sub"${fitted(n.sub, 21)}>${escapeText(n.sub)}</text>
      ${pinned.length ? `<g class="hotspot" transform="translate(161 -13)">
        <path d="M4 0h30q4 0 4 4v21q0 4-4 4H15l-8 7v-7H4q-4 0-4-4V4q0-4 4-4Z"/>
        <text x="19" y="20" text-anchor="middle">${pinned.length}</text></g>` : ''}
    </g>`;
  }).join('');
  return `<defs>
    ${['', '-risk'].map(suffix => `<marker id="${scope}diag-arrow${suffix}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path class="arrow${suffix}" d="M0 0 10 5 0 10Z"/></marker>`).join('')}
    </defs><g id="${scope}diagram-edges-layer">${edges}${labels.join('')}</g><g id="${scope}diagram-nodes-layer">${boxes}</g>`;
}

export function mermaid(thread) {
  const id = value => value.replace(/[^a-zA-Z0-9_]/g, '_');
  const quote = text => text.replace(/["<>#|&]/g, char => '#' + char.charCodeAt(0) + ';');
  return ['flowchart LR',
    ...thread.nodes.map(n => `  ${id(n.id)}["${quote(n.label)} (${quote(n.sub)})"]`),
    ...thread.edges.map(e => `  ${id(e.from)} ${e.dashed ? '-.->' : '-->'}${e.label ? `|"${quote(e.label)}"|` : ''} ${id(e.to)}`)
  ].join('\n');
}
